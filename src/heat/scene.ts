import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BLOCK_DIST, ESCAPE_DIST, EXITS, G, HALF, S, SIZE, blocks } from './city';

/**
 * HEAT visuals: a neon coastal city at dusk-into-night. Rain, wet roads that
 * mirror the neon, palms, lit towers, and police light bars. All geometry is
 * generated in code (no downloaded models or textures).
 */
const NEON = [0xff2a8a, 0x00e5ff, 0xb04dff, 0xffb000, 0x39ff88];

function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function windowTexture(r: () => number, tint: string[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#07080f';
  g.fillRect(0, 0, 128, 256);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 8; x++) {
      const lit = r() < 0.38;
      g.fillStyle = lit ? tint[Math.floor(r() * tint.length)]! : r() < 0.5 ? '#121828' : '#0c1020';
      g.fillRect(x * 16 + 3, y * 16 + 4, 10, 9);
    }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function textTexture(text: string, fg: string, bg: string, w = 512, h = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 6;
  g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = fg;
  g.font = `700 ${Math.floor(h * 0.5)}px Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Box with UVs scaled to world metres so window textures tile at a fixed size. */
function buildingGeometry(w: number, h: number, d: number, cell: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(0, h / 2, 0);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const faces: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [fu, fv] = faces[f]!;
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(fu / (cell * 4))), uv.getY(i) * Math.max(1, Math.round(fv / (cell * 12))));
    }
  }
  return geo;
}

export interface CarMesh {
  group: THREE.Group;
  body: THREE.Mesh;
  red?: THREE.MeshBasicMaterial;
  blue?: THREE.MeshBasicMaterial;
  brake: THREE.MeshBasicMaterial;
  wheels: THREE.Mesh[];
}

export class HeatScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(64, 1, 0.5, 1600);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private scale = 1;
  readonly player: CarMesh;
  readonly headlight: THREE.SpotLight;
  private copMeshes: CarMesh[] = [];
  private copLights: THREE.PointLight[] = [];
  private roadblocks: THREE.Group[] = [];
  private barriers: THREE.Mesh[] = [];
  private bank: THREE.Group;
  private exitBeams: THREE.Mesh[] = [];
  private rain: THREE.LineSegments;
  private rainPos: Float32Array;
  private sparks: THREE.Points;
  private sparkPos: Float32Array;
  private sparkCol: Float32Array;
  private sparkVel: Float32Array;
  private sparkLife: Float32Array;
  private sparkNext = 0;
  private glow = glowTexture();
  private time = 0;
  private underglow: THREE.Mesh;
  private arrow: THREE.Mesh;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const sc = this.scene;
    sc.background = new THREE.Color(0x0a0616);
    sc.fog = new THREE.FogExp2(0x1b0c2c, 0.0042);
    this.buildSky();
    this.buildEnv();

    sc.add(new THREE.HemisphereLight(0x6a4cff, 0x0a0410, 0.35));
    const moon = new THREE.DirectionalLight(0x9fc0ff, 0.25);
    moon.position.set(-200, 300, -100);
    sc.add(moon);

    this.buildGround();
    this.buildCity();
    this.buildLamps();
    this.buildPalms();
    this.buildExits();

    this.player = this.makeCar(0xff1f6e, false);
    sc.add(this.player.group);
    this.underglow = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 6.5),
      new THREE.MeshBasicMaterial({ map: this.glow, color: 0x00e5ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.underglow.rotation.x = -Math.PI / 2;
    this.underglow.position.y = 0.06;
    this.player.group.add(this.underglow);

    this.headlight = new THREE.SpotLight(0xfff0d8, 900, 110, 0.5, 0.55, 1.6);
    this.headlight.position.set(0, 1.2, 1.8);
    this.headlight.target.position.set(0, 0, 22);
    this.player.group.add(this.headlight, this.headlight.target);
    const tail = new THREE.PointLight(0xff2030, 6, 8, 2);
    tail.position.set(0, 0.8, -3);
    this.player.group.add(tail);

    // objective arrow above the car
    const ag = new THREE.ConeGeometry(0.45, 1.3, 3);
    ag.rotateX(Math.PI / 2);
    this.arrow = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: new THREE.Color(0x39ff88).multiplyScalar(2.5) }));
    this.arrow.position.y = 3.2;
    sc.add(this.arrow);

    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(i ? 0x2a5bff : 0xff1a2a, 0, 45, 1.6);
      sc.add(l);
      this.copLights.push(l);
    }

    this.bank = this.buildBank();
    sc.add(this.bank);

    // rain
    const N = 2600;
    this.rainPos = new Float32Array(N * 6);
    for (let i = 0; i < N; i++) {
      const x = (Math.random() - 0.5) * 160;
      const y = Math.random() * 70;
      const z = (Math.random() - 0.5) * 160;
      this.rainPos.set([x, y, z, x + 0.15, y + 1.6, z + 0.05], i * 6);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0x9fb8ff, transparent: true, opacity: 0.28 }));
    this.rain.frustumCulled = false;
    sc.add(this.rain);

    // sparks
    const M = 500;
    this.sparkPos = new Float32Array(M * 3).fill(-999);
    this.sparkCol = new Float32Array(M * 3);
    this.sparkVel = new Float32Array(M * 3);
    this.sparkLife = new Float32Array(M);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(this.sparkCol, 3));
    this.sparks = new THREE.Points(
      sg,
      new THREE.PointsMaterial({ size: 0.5, map: this.glow, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.sparks.frustumCulled = false;
    sc.add(this.sparks);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(sc, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.5, 0.9);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
  }

  // ------------------------------------------------------------------ build
  private buildSky() {
    const geo = new THREE.SphereGeometry(1200, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {},
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vP;
        void main(){
          float h = vP.y;
          vec3 top = vec3(0.02,0.012,0.06);
          vec3 mid = vec3(0.12,0.04,0.22);
          vec3 hor = vec3(1.0,0.22,0.42);
          vec3 low = vec3(1.0,0.5,0.18);
          float sunDir = max(0.0, dot(normalize(vec2(vP.x, vP.z)), normalize(vec2(-0.6, 1.0))));
          vec3 c = mix(mid, top, smoothstep(0.05, 0.6, h));
          float band = exp(-max(h,0.0)*14.0);
          c += mix(hor*0.55, low*0.9, pow(sunDir,6.0)) * band * (0.45 + 0.8*pow(sunDir,3.0));
          c = mix(vec3(0.05,0.02,0.07), c, smoothstep(-0.08, 0.0, h));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.scene.add(new THREE.Mesh(geo, mat));
    // a few stars
    const sp = new Float32Array(600 * 3);
    for (let i = 0; i < 600; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = 0.25 + Math.random() * 1.1;
      sp.set([Math.cos(th) * Math.cos(ph) * 1100, Math.sin(ph) * 1100, Math.sin(th) * Math.cos(ph) * 1100], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.6, color: 0xbfc8ff, fog: false, sizeAttenuation: false, transparent: true, opacity: 0.7 })));
  }

  /** A small neon "room" baked to an environment map, so wet roads and paint reflect neon. */
  private buildEnv() {
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x0a0518);
    const add = (color: number, x: number, y: number, z: number, w: number, h: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    add(0xff2a8a, 10, 2, 0, 3, 6);
    add(0x00e5ff, -10, 3, 3, 4, 3);
    add(0xb04dff, 0, 2, 10, 6, 2);
    add(0xff7a30, 2, 1, -10, 8, 2);
    add(0x3040ff, 0, 10, 0, 12, 12);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(env, 0.02).texture;
    this.scene.environmentIntensity = 0.55;
    pm.dispose();
  }

  private buildGround() {
    // sea
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 4000),
      new THREE.MeshStandardMaterial({ color: 0x050816, roughness: 0.08, metalness: 0.9 }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -2.5;
    this.scene.add(sea);
    // land (city + a margin), with an extra strip east and west for the tunnel and highway
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x0e0d14, roughness: 0.22, metalness: 0.55 });
    const land = new THREE.Mesh(new THREE.PlaneGeometry(SIZE + 60, SIZE + 30), asphalt);
    land.rotation.x = -Math.PI / 2;
    land.position.set(SIZE / 2, 0, SIZE / 2);
    this.scene.add(land);
    const ew = new THREE.Mesh(new THREE.PlaneGeometry(SIZE + 400, SIZE - 80), new THREE.MeshStandardMaterial({ color: 0x0b0a10, roughness: 0.6, metalness: 0.2 }));
    ew.rotation.x = -Math.PI / 2;
    ew.position.set(SIZE / 2, -0.05, SIZE / 2 + 20);
    this.scene.add(ew);
    // sea wall lights along north and south shore
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1a1820, roughness: 0.8 });
    for (const z of [-HALF - 8, SIZE + HALF + 8]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(SIZE + 60, 3, 2), wallMat);
      w.position.set(SIZE / 2, -1, z);
      this.scene.add(w);
    }

    // centre line dashes, instanced
    const dash = new THREE.PlaneGeometry(0.3, 3);
    dash.rotateX(-Math.PI / 2);
    const dashMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc23a).multiplyScalar(0.9) });
    const count = (G + 1) * G * 6 * 2;
    const inst = new THREE.InstancedMesh(dash, dashMat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    const one = new THREE.Vector3(1, 1, 1);
    let n = 0;
    for (let l = 0; l <= G; l++)
      for (let b = 0; b < G; b++)
        for (let k = 0; k < 6; k++) {
          const t = b * S + HALF + 3 + k * 6.2;
          m.compose(new THREE.Vector3(l * S, 0.02, t), q, one);
          inst.setMatrixAt(n++, m);
          m.compose(new THREE.Vector3(t, 0.02, l * S), yRot, one);
          inst.setMatrixAt(n++, m);
        }
    inst.count = n;
    this.scene.add(inst);
  }

  private buildCity() {
    const r = rand(7);
    const mats = [
      ['#ffd9a0', '#ffe9c8', '#ffcf7a'],
      ['#9fd8ff', '#d6f1ff', '#7fc4ff'],
      ['#ffb0e0', '#ffd9a0', '#c8b8ff'],
    ].map(
      (tint) =>
        new THREE.MeshStandardMaterial({
          map: windowTexture(r, tint),
          emissiveMap: windowTexture(r, tint),
          emissive: 0xffffff,
          emissiveIntensity: 0.6,
          roughness: 0.4,
          metalness: 0.6,
          color: 0x4a4f60,
        }),
    );
    // emissive map should match the colour map
    for (const mm of mats) mm.emissiveMap = mm.map;
    const roof = new THREE.MeshStandardMaterial({ color: 0x0c0c12, roughness: 0.9 });
    const kerb = new THREE.MeshStandardMaterial({ color: 0x24222c, roughness: 0.7, metalness: 0.1 });
    const neonMats = NEON.map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.6) }));

    const cx = SIZE / 2;
    for (const b of blocks()) {
      const w = b.x1 - b.x0;
      const d = b.z1 - b.z0;
      const k = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), kerb);
      k.position.set((b.x0 + b.x1) / 2, 0.15, (b.z0 + b.z1) / 2);
      this.scene.add(k);

      const inset = 3;
      const ax0 = b.x0 + inset;
      const az0 = b.z0 + inset;
      const aw = w - inset * 2;
      const ad = d - inset * 2;
      const split = r();
      const lots: [number, number, number, number][] =
        split < 0.3
          ? [[ax0, az0, aw, ad]]
          : split < 0.6
            ? [
                [ax0, az0, aw / 2 - 0.6, ad],
                [ax0 + aw / 2 + 0.6, az0, aw / 2 - 0.6, ad],
              ]
            : [
                [ax0, az0, aw / 2 - 0.6, ad / 2 - 0.6],
                [ax0 + aw / 2 + 0.6, az0, aw / 2 - 0.6, ad / 2 - 0.6],
                [ax0, az0 + ad / 2 + 0.6, aw / 2 - 0.6, ad / 2 - 0.6],
                [ax0 + aw / 2 + 0.6, az0 + ad / 2 + 0.6, aw / 2 - 0.6, ad / 2 - 0.6],
              ];
      const mx = (b.x0 + b.x1) / 2;
      const mz = (b.z0 + b.z1) / 2;
      const centrality = 1 - Math.min(1, Math.hypot(mx - cx, mz - cx * 0.9) / 260);
      for (const [lx, lz, lw, ld] of lots) {
        let h = 10 + r() * 18 + centrality * centrality * (30 + r() * 90);
        if (r() < 0.06) h += 60;
        const mat = mats[Math.floor(r() * mats.length)]!;
        const geo = buildingGeometry(lw, h, ld, 4);
        const mesh = new THREE.Mesh(geo, [mat, mat, roof, roof, mat, mat]);
        mesh.position.set(lx + lw / 2, 0.3, lz + ld / 2);
        this.scene.add(mesh);
        // neon roof edge on taller buildings
        if (h > 40 && r() < 0.65) {
          const nm = neonMats[Math.floor(r() * neonMats.length)]!;
          const edge = new THREE.Mesh(new THREE.BoxGeometry(lw + 0.4, 0.5, ld + 0.4), nm);
          edge.position.set(lx + lw / 2, h + 0.3, lz + ld / 2);
          this.scene.add(edge);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(lw - 0.2, 0.3, ld - 0.2), roof);
          cap.position.set(lx + lw / 2, h + 0.45, lz + ld / 2);
          this.scene.add(cap);
        }
        // vertical neon sign on a street-facing side
        if (r() < 0.45) {
          const nm = neonMats[Math.floor(r() * neonMats.length)]!;
          const sh = 4 + r() * 8;
          const sign = new THREE.Mesh(new THREE.BoxGeometry(0.4, sh, 1.4), nm);
          const side = r() < 0.5 ? -1 : 1;
          sign.position.set(side < 0 ? lx - 0.3 : lx + lw + 0.3, 5 + r() * 6 + sh / 2, lz + ld * (0.2 + r() * 0.6));
          this.scene.add(sign);
        }
        // awning glow strip at street level
        if (r() < 0.5) {
          const nm = neonMats[Math.floor(r() * neonMats.length)]!;
          const strip = new THREE.Mesh(new THREE.BoxGeometry(lw * 0.8, 0.25, 0.25), nm);
          strip.position.set(lx + lw / 2, 3.6, r() < 0.5 ? lz - 0.2 : lz + ld + 0.2);
          this.scene.add(strip);
        }
      }
    }
  }

  private buildLamps() {
    const nodes: [number, number][] = [];
    for (let i = 0; i <= G; i++) for (let j = 0; j <= G; j++) nodes.push([i * S + HALF + 1.2, j * S + HALF + 1.2]);
    const pole = new THREE.CylinderGeometry(0.12, 0.16, 8, 6);
    pole.translate(0, 4, 0);
    const poles = new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ color: 0x2a2a33, metalness: 0.8, roughness: 0.4 }), nodes.length);
    const head = new THREE.BoxGeometry(1.4, 0.25, 0.5);
    const heads = new THREE.InstancedMesh(head, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb46a).multiplyScalar(3) }), nodes.length);
    const pool = new THREE.PlaneGeometry(22, 22);
    pool.rotateX(-Math.PI / 2);
    const pools = new THREE.InstancedMesh(
      pool,
      new THREE.MeshBasicMaterial({ map: this.glow, color: 0xff9a4a, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }),
      nodes.length,
    );
    const m = new THREE.Matrix4();
    nodes.forEach(([x, z], i) => {
      m.makeTranslation(x, 0.3, z);
      poles.setMatrixAt(i, m);
      m.makeTranslation(x - 0.6, 8.1, z - 0.6);
      heads.setMatrixAt(i, m);
      m.makeTranslation(x - 3, 0.04, z - 3);
      pools.setMatrixAt(i, m);
    });
    this.scene.add(poles, heads, pools);
  }

  private buildPalms() {
    const r = rand(42);
    const spots: [number, number][] = [];
    // along the outer ring and the main avenue
    for (let k = 0; k < G; k++) {
      for (const t of [0.3, 0.7]) {
        const a = k * S + S * t;
        spots.push([a, HALF + 1.6], [a, SIZE - HALF - 1.6], [HALF + 1.6, a], [SIZE - HALF - 1.6, a]);
        spots.push([4 * S - HALF - 1.6, a], [4 * S + HALF + 1.6, a]);
      }
    }
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 10, 6);
    trunkGeo.translate(0, 5, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.9 }), spots.length);
    const frondGeo = new THREE.BoxGeometry(0.9, 0.08, 4.2);
    frondGeo.translate(0, 0, 2.1);
    const FR = 8;
    const fronds = new THREE.InstancedMesh(frondGeo, new THREE.MeshStandardMaterial({ color: 0x0f3a24, roughness: 0.8, emissive: 0x04140c }), spots.length * FR);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    spots.forEach(([x, z], i) => {
      const lean = (r() - 0.5) * 0.25;
      e.set(lean, 0, (r() - 0.5) * 0.25);
      q.setFromEuler(e);
      const h = 0.85 + r() * 0.35;
      m.compose(new THREE.Vector3(x, 0.3, z), q, new THREE.Vector3(1, h, 1));
      trunks.setMatrixAt(i, m);
      const top = new THREE.Vector3(0, 10 * h, 0).applyQuaternion(q).add(new THREE.Vector3(x, 0.3, z));
      for (let f = 0; f < FR; f++) {
        e.set(0.35 + r() * 0.3, (f / FR) * Math.PI * 2 + r() * 0.3, 0, 'YXZ');
        q.setFromEuler(e);
        m.compose(top, q, one);
        fronds.setMatrixAt(i * FR + f, m);
      }
    });
    this.scene.add(trunks, fronds);
  }

  private buildExits() {
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x0e0d14, roughness: 0.25, metalness: 0.5 });
    const railMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x00e5ff).multiplyScalar(1.6) });
    const beamMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    for (const e of EXITS) {
      const g = new THREE.Group();
      g.position.set(e.gx, 0, e.gz);
      g.rotation.y = Math.atan2(e.ox, e.oz);
      // road out of town (local +z is outward)
      const road = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + 2, 0.4, 220), roadMat);
      road.position.set(0, e.id === 0 || e.id === 2 ? -0.2 : -0.18, 110 + HALF);
      g.add(road);
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 220), railMat);
        rail.position.set(s * (HALF + 0.8), 1, 110 + HALF);
        g.add(rail);
      }
      // overhead sign gantry
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(12, 3),
        new THREE.MeshBasicMaterial({ map: textTexture(`${e.name} →`, '#ffffff', '#0b6b3a'), side: THREE.DoubleSide }),
      );
      sign.position.set(0, 8.5, 10);
      sign.rotation.y = Math.PI;
      g.add(sign);
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 10, 0.4), new THREE.MeshStandardMaterial({ color: 0x444455, metalness: 0.7 }));
        post.position.set(s * (HALF + 1), 5, 10);
        g.add(post);
      }
      // tunnel mouth for the tunnel exit
      if (e.id === 1) {
        const arch = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + 10, 14, 6), new THREE.MeshStandardMaterial({ color: 0x2a2630, roughness: 0.9 }));
        arch.position.set(0, 7, ESCAPE_DIST + 6);
        g.add(arch);
        const hole = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa040).multiplyScalar(1.4) }));
        hole.position.set(0, 4, ESCAPE_DIST + 2.9);
        hole.rotation.y = Math.PI;
        g.add(hole);
      }
      // escape beam
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 160, 20, 1, true), beamMat.clone());
      beam.position.set(0, 80, ESCAPE_DIST);
      g.add(beam);
      this.exitBeams.push(beam);
      // the (hidden) roadblock
      const rb = new THREE.Group();
      rb.position.set(0, 0, BLOCK_DIST);
      const stripe = document.createElement('canvas');
      stripe.width = 128;
      stripe.height = 16;
      const sg = stripe.getContext('2d')!;
      for (let i = 0; i < 8; i++) {
        sg.fillStyle = i % 2 ? '#ffffff' : '#ff3a1a';
        sg.fillRect(i * 16, 0, 16, 16);
      }
      const st = new THREE.CanvasTexture(stripe);
      st.colorSpace = THREE.SRGBColorSpace;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2, 1.1, 0.5), new THREE.MeshBasicMaterial({ map: st, color: new THREE.Color(1.6, 1.6, 1.6) }));
      bar.position.y = 1.1;
      rb.add(bar);
      this.barriers.push(bar);
      for (const s of [-1, 1]) {
        const cm = this.makeCar(0x0a0a10, true);
        cm.group.position.set(s * 3.6, 0, 3.5);
        cm.group.rotation.y = s * 1.1;
        rb.add(cm.group);
        this.copMeshes.push(cm); // flashes with the rest
      }
      rb.visible = false;
      g.add(rb);
      this.roadblocks.push(rb);
      this.scene.add(g);
    }
  }

  private buildBank(): THREE.Group {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5, 0.35, 8, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x39ff88).multiplyScalar(2.5) }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.3;
    g.add(ring);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(4.5, 4.5, 200, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x39ff88, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    beam.position.y = 100;
    g.add(beam);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 2.5),
      new THREE.MeshBasicMaterial({ map: textTexture('$ BANK $', '#ffd76a', '#140c02'), color: new THREE.Color(1.8, 1.8, 1.8), side: THREE.DoubleSide }),
    );
    sign.position.set(0, 9, -HALF - 3.5);
    g.add(sign);
    return g;
  }

  makeCar(color: number, cop: boolean): CarMesh {
    const g = new THREE.Group();
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.7, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.62, 4.5), paint);
    body.position.y = 0.62;
    g.add(body);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.3, 1.2), paint);
    nose.position.set(0, 0.98, 1.55);
    g.add(nose);
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x05060a, metalness: 0.9, roughness: 0.05, clearcoat: 1 });
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 2.1), glass);
    cab.position.set(0, 1.2, -0.35);
    g.add(cab);
    if (cop) {
      const white = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.4, 2.0), new THREE.MeshStandardMaterial({ color: 0xe8e8ee, roughness: 0.4 }));
      white.position.set(0, 0.62, -0.2);
      g.add(white);
    }
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 0.4), paint);
    spoiler.position.set(0, 1.25, -2.1);
    if (!cop) g.add(spoiler);
    const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.32, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const tyre = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.8 });
    const wheels: THREE.Mesh[] = [];
    for (const [x, z] of [
      [-0.98, 1.45],
      [0.98, 1.45],
      [-0.98, -1.45],
      [0.98, -1.45],
    ] as const) {
      const w = new THREE.Mesh(wheelGeo, tyre);
      w.position.set(x, 0.4, z);
      g.add(w);
      wheels.push(w);
    }
    const head = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff4dc).multiplyScalar(4) });
    for (const x of [-0.7, 0.7]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.05), head);
      h.position.set(x, 0.75, 2.26);
      g.add(h);
    }
    const brake = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1020).multiplyScalar(1.6) });
    const tl = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 0.05), brake);
    tl.position.set(0, 0.8, -2.26);
    g.add(tl);
    const out: CarMesh = { group: g, body, brake, wheels };
    if (cop) {
      out.red = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1a2a).multiplyScalar(4) });
      out.blue = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2a5bff).multiplyScalar(4) });
      const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.35), out.red);
      l1.position.set(-0.4, 1.56, -0.3);
      const l2 = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.35), out.blue);
      l2.position.set(0.4, 1.56, -0.3);
      g.add(l1, l2);
    }
    return out;
  }

  // ------------------------------------------------------------------ runtime
  /** Get (creating if needed) the n-th chase cop mesh. Roadblock cops are separate. */
  private chase: CarMesh[] = [];
  copMesh(i: number): CarMesh {
    while (this.chase.length <= i) {
      const cm = this.makeCar(0x0a0a10, true);
      this.scene.add(cm.group);
      this.chase.push(cm);
      this.copMeshes.push(cm);
    }
    return this.chase[i]!;
  }
  hideCops(from: number) {
    for (let i = from; i < this.chase.length; i++) this.chase[i]!.group.visible = false;
  }

  setRoadblocks(exits: number[]) {
    this.roadblocks.forEach((g, i) => (g.visible = exits.includes(i)));
    this.barriers.forEach((b) => (b.visible = true));
  }
  breakBarrier(exit: number) {
    this.barriers[exit]!.visible = false;
  }

  setBank(x: number, z: number, visible: boolean) {
    this.bank.position.set(x, 0, z);
    this.bank.visible = visible;
  }

  /** Point the objective arrow from the car toward a target (null hides it). */
  setArrow(x: number, z: number, target: { x: number; z: number } | null, color: number) {
    this.arrow.visible = !!target;
    if (!target) return;
    this.arrow.position.set(x, 3.2 + Math.sin(this.time * 4) * 0.15, z);
    this.arrow.rotation.y = Math.atan2(target.x - x, target.z - z);
    (this.arrow.material as THREE.MeshBasicMaterial).color.set(color).multiplyScalar(1.3);
  }

  setExitBeams(on: boolean) {
    this.exitBeams.forEach((b) => (b.visible = on));
  }

  placeCar(cm: CarMesh, x: number, z: number, a: number, v: number, roll = 0) {
    cm.group.position.set(x, 0, z);
    cm.group.rotation.set(0, a, roll);
    for (const w of cm.wheels) w.rotation.x += v * 0.04;
  }

  /** Light the two coloured point lights at the nearest cops. */
  setCopLights(near: { x: number; z: number }[]) {
    const flip = Math.floor(this.time * 8) % 2 === 0;
    this.copLights.forEach((l, i) => {
      const c = near[i] ?? near[0];
      if (!c) {
        l.intensity = 0;
        return;
      }
      l.position.set(c.x + (i ? 1 : -1), 2.4, c.z);
      l.intensity = (i === 0) === flip ? 260 : 30;
    });
  }

  burst(x: number, y: number, z: number, n: number, color: THREE.Color, power = 1) {
    for (let k = 0; k < n; k++) {
      const i = this.sparkNext;
      this.sparkNext = (this.sparkNext + 1) % this.sparkLife.length;
      this.sparkPos.set([x, y, z], i * 3);
      const a = Math.random() * Math.PI * 2;
      const s = (4 + Math.random() * 12) * power;
      this.sparkVel.set([Math.cos(a) * s, 3 + Math.random() * 9 * power, Math.sin(a) * s], i * 3);
      this.sparkCol.set([color.r, color.g, color.b], i * 3);
      this.sparkLife[i] = 0.4 + Math.random() * 0.5;
    }
  }

  update(dt: number) {
    this.time += dt;
    // police flashers
    const flip = Math.floor(this.time * 8) % 2 === 0;
    for (const cm of this.copMeshes) {
      cm.red!.color.setRGB(flip ? 4 : 0.2, flip ? 0.4 : 0.02, flip ? 0.5 : 0.02);
      cm.blue!.color.setRGB(!flip ? 0.5 : 0.02, !flip ? 1.2 : 0.05, !flip ? 4 : 0.2);
    }
    this.bank.rotation.y += dt * 0.6;
    (this.underglow.material as THREE.MeshBasicMaterial).opacity = 0.7 + Math.sin(this.time * 3) * 0.15;
    // rain follows the camera
    const cp = this.camera.position;
    const p = this.rainPos;
    for (let i = 0; i < p.length; i += 6) {
      p[i + 1] -= 55 * dt;
      p[i + 4] -= 55 * dt;
      if (p[i + 1]! < 0) {
        const x = cp.x + (Math.random() - 0.5) * 160;
        const z = cp.z + (Math.random() - 0.5) * 160;
        const y = 50 + Math.random() * 25;
        p[i] = x;
        p[i + 1] = y;
        p[i + 2] = z;
        p[i + 3] = x + 0.15;
        p[i + 4] = y + 1.6;
        p[i + 5] = z + 0.05;
      }
    }
    this.rain.geometry.attributes.position!.needsUpdate = true;
    // sparks
    for (let i = 0; i < this.sparkLife.length; i++) {
      if (this.sparkLife[i]! <= 0) continue;
      this.sparkLife[i] -= dt;
      const o = i * 3;
      this.sparkVel[o + 1] -= 30 * dt;
      this.sparkPos[o] += this.sparkVel[o]! * dt;
      this.sparkPos[o + 1] = Math.max(0.05, this.sparkPos[o + 1]! + this.sparkVel[o + 1]! * dt);
      this.sparkPos[o + 2] += this.sparkVel[o + 2]! * dt;
      const fade = Math.max(0, this.sparkLife[i]! * 2);
      this.sparkCol[o] *= 0.96 + 0.04 * fade;
      this.sparkCol[o + 1] *= 0.92;
      this.sparkCol[o + 2] *= 0.9;
      if (this.sparkLife[i]! <= 0) this.sparkPos[o + 1] = -999;
    }
    this.sparks.geometry.attributes.position!.needsUpdate = true;
    this.sparks.geometry.attributes.color!.needsUpdate = true;
  }

  render() {
    this.composer.render();
  }

  setResolutionScale(s: number) {
    this.scale = s;
    this.resize();
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * this.scale);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * this.scale);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
