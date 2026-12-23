import * as THREE from 'three';

/**
 * Physical consequences on the horizon. Each side owns a stretch of the far
 * horizon behind the monolith: yours to the left, its to the right.
 *
 *   ESCALATE  a vermilion pillar erupts from that side's horizon and keeps
 *             burning for the rest of the encounter (one per spent warhead).
 *   SIGNAL    an amber flare climbs, hangs and dies: a threat with nothing
 *             behind it. An exposed signal is snuffed out abruptly.
 *
 * Pure presentation: driven by the director from resolved RoundRecords only.
 * Everything is additive HDR so the existing bloom does the rest.
 */
export type StrikeSide = 'player' | 'adversary';

interface Pillar {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  glow: THREE.Sprite;
  age: number;
  kind: 'E' | 'S';
  snuff: boolean;
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uRise;   // 0..1 fraction of full height lit
uniform float uTime;
uniform float uSeed;
varying vec2 vUv;
void main() {
  float x = (vUv.x - 0.5) * 2.0;
  float core = exp(-x * x * 40.0);
  float halo = exp(-x * x * 4.0) * 0.35;
  float h = vUv.y;
  float lit = smoothstep(uRise + 0.02, uRise - 0.06, h);       // the climbing front
  float head = exp(-pow((h - uRise) * 22.0, 2.0)) * 2.5;        // bright leading edge
  float base = exp(-h * 6.0) * 1.6;                              // hot root at the horizon
  float flick = 0.86 + 0.14 * sin(uTime * 11.0 + h * 40.0 + uSeed * 7.0) * sin(uTime * 3.7 + uSeed);
  float v = (core + halo) * (lit * (0.55 + base) + head * step(h, uRise + 0.05)) * flick;
  v *= smoothstep(1.0, 0.7, h);                                  // dissolve into the sky
  gl_FragColor = vec4(uColor * v * uIntensity, 1.0);
}`;

const ORIGIN: Record<StrikeSide, THREE.Vector3> = {
  player: new THREE.Vector3(-1900, -10, -4600),
  adversary: new THREE.Vector3(3000, -10, -4700),
};

export class Strikes {
  readonly group = new THREE.Group();
  private pillars: Pillar[] = [];
  private time = 0;
  private dot: THREE.Texture;
  private count: Record<StrikeSide, number> = { player: 0, adversary: 0 };
  /** 0..1 global dimmer (the director sets this from darkness/silence). */
  visibility = 1;

  constructor(dot: THREE.Texture) {
    this.dot = dot;
  }

  launch(side: StrikeSide, kind: 'E' | 'S', exposed = false, age = 0) {
    const i = this.count[side]++;
    const color = kind === 'E' ? new THREE.Color(1.0, 0.22, 0.08) : new THREE.Color(1.0, 0.62, 0.24);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uColor: { value: color },
        uIntensity: { value: 0 },
        uRise: { value: 0 },
        uTime: { value: 0 },
        uSeed: { value: Math.random() * 10 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const height = kind === 'E' ? 2600 : 2100;
    const width = kind === 'E' ? 150 : 110;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.translate(0, 0.5, 0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.set(width, height, 1);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    const spread = side === 'player' ? -1 : 1;
    mesh.position.copy(ORIGIN[side]).add(new THREE.Vector3(spread * i * 520 + (kind === 'S' ? spread * 260 : 0), 0, -i * 300));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: color.clone().multiplyScalar(kind === 'E' ? 6 : 3), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    glow.scale.set(kind === 'E' ? 1400 : 900, kind === 'E' ? 420 : 300, 1);
    glow.position.copy(mesh.position).add(new THREE.Vector3(0, 40, 0));
    this.group.add(mesh, glow);
    this.pillars.push({ mesh, mat, glow, age, kind, snuff: exposed });
  }

  /** Remove everything (new encounter). */
  clear() {
    for (const p of this.pillars) {
      this.group.remove(p.mesh, p.glow);
      p.mesh.geometry.dispose();
      p.mat.dispose();
      (p.glow.material as THREE.SpriteMaterial).dispose();
    }
    this.pillars = [];
    this.count = { player: 0, adversary: 0 };
  }

  update(dt: number, camera: THREE.Camera) {
    this.time += dt;
    for (const p of this.pillars) {
      p.age += dt;
      const a = p.age;
      let rise: number, inten: number;
      if (p.kind === 'E') {
        // Erupts in ~1.4 s, flares, then settles into a permanent burn.
        rise = 1 - Math.pow(1 - Math.min(1, a / 1.4), 3);
        inten = a < 1.6 ? 4 + 10 * Math.min(1, a / 0.25) : 1.8 + 9 * Math.exp(-(a - 1.6) * 0.9);
      } else {
        // A flare: climbs slowly, hangs, dies. Exposed: snuffed out at the top.
        rise = Math.min(1, a / 2.6) * 0.8;
        const fade = p.snuff ? (a < 2.2 ? 1 : Math.max(0, 1 - (a - 2.2) * 3.5)) : a < 3.4 ? 1 : Math.max(0, 1 - (a - 3.4) / 3);
        inten = (4.5 + 4 * Math.sin(Math.min(1, a / 2.6) * Math.PI)) * fade;
      }
      p.mat.uniforms.uRise!.value = rise;
      p.mat.uniforms.uIntensity!.value = inten * this.visibility;
      p.mat.uniforms.uTime!.value = this.time;
      (p.glow.material as THREE.SpriteMaterial).opacity = Math.min(1, inten / 6) * this.visibility;
      // Cylindrical billboard: face the camera around the vertical axis.
      const dx = camera.position.x - p.mesh.position.x, dz = camera.position.z - p.mesh.position.z;
      p.mesh.rotation.y = Math.atan2(dx, dz);
      p.mesh.visible = p.glow.visible = inten > 0.01;
    }
  }
}
