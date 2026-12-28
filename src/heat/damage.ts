import * as THREE from "three";

/**
 * Crash damage that you can see. A hit pushes a dent into the car's own mesh
 * where it was struck: deeper and wider the harder the hit, with crumple noise
 * so the metal creases, and the normals bent so the dent catches reflections.
 * The paint scrapes to bare metal in the dent and goes black with soot when a
 * spot is hit again and again. Damage adds up; a repair pulls part of it back.
 */

interface Part {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  /** mesh-space position and normal, live and as built */
  pos: Float32Array;
  nrm: Float32Array;
  pos0: Float32Array;
  nrm0: Float32Array;
  /** car-space position and normal, live and as built */
  lp: Float32Array;
  ln: Float32Array;
  lp0: Float32Array;
  dmg: THREE.BufferAttribute;
  /** car space -> mesh space, linear part (rotation and uniform scale) */
  back: THREE.Matrix3;
  scale: number;
  /** vertex indices binned by built position on a CELL grid in x/z, so a hit only visits what is near it */
  cells: Map<number, Int32Array>;
  /** the shared geometry this part replaced, to give back in dispose() */
  shared: THREE.BufferGeometry | null;
}

const CELL = 0.5;
const cellKey = (ix: number, iz: number) => (ix + 512) * 1024 + (iz + 512);

/** Most a point of the body can be pushed in, in metres. */
const MAX_PUSH = 0.42;

export class CarDamage {
  private parts: Part[] = [];
  /** body box in car space */
  readonly box = new THREE.Box3();
  /** 0..1, how much of the car is wrecked (for smoke, fire) */
  level = 0;

  /**
   * car: the object whose local space is the car's (x across, y up, z forward).
   * pick: which meshes deform. own: clone shared geometry first.
   */
  constructor(
    car: THREE.Object3D,
    pick: (m: THREE.Mesh) => boolean,
    own: boolean,
  ) {
    car.updateMatrixWorld(true);
    const inv = car.matrixWorld.clone().invert();
    car.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !pick(o)) return;
      const shared = own ? (o.geometry as THREE.BufferGeometry) : null;
      if (own) o.geometry = (o.geometry as THREE.BufferGeometry).clone();
      const geo = o.geometry as THREE.BufferGeometry;
      const pa = geo.getAttribute("position") as THREE.BufferAttribute;
      if (!geo.getAttribute("normal")) geo.computeVertexNormals();
      const na = geo.getAttribute("normal") as THREE.BufferAttribute;
      const n = pa.count;
      let dmg = geo.getAttribute("dmg") as THREE.BufferAttribute | undefined;
      if (!dmg) {
        dmg = new THREE.BufferAttribute(new Float32Array(n), 1);
        geo.setAttribute("dmg", dmg);
      }
      const toCar = inv.clone().multiply(o.matrixWorld);
      const lin = new THREE.Matrix3().setFromMatrix4(toCar);
      const scale = new THREE.Vector3().setFromMatrixScale(toCar).x;
      const pos = pa.array as Float32Array;
      const nrm = na.array as Float32Array;
      const lp = new Float32Array(n * 3);
      const ln = new Float32Array(n * 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        v.fromArray(pos, i * 3)
          .applyMatrix4(toCar)
          .toArray(lp, i * 3);
        this.box.expandByPoint(v);
        v.fromArray(nrm, i * 3)
          .applyMatrix3(lin)
          .normalize()
          .toArray(ln, i * 3);
      }
      const bins = new Map<number, number[]>();
      for (let i = 0; i < n; i++) {
        const k = cellKey(
          Math.floor(lp[i * 3]! / CELL),
          Math.floor(lp[i * 3 + 2]! / CELL),
        );
        let list = bins.get(k);
        if (!list) bins.set(k, (list = []));
        list.push(i);
      }
      const cells = new Map<number, Int32Array>();
      for (const [k, list] of bins) cells.set(k, Int32Array.from(list));
      this.parts.push({
        mesh: o,
        geo,
        pos,
        nrm,
        pos0: pos.slice(),
        nrm0: nrm.slice(),
        lp,
        ln,
        lp0: lp.slice(),
        dmg,
        back: lin.clone().invert(),
        scale,
        cells,
        shared,
      });
    });
  }

  /** mesh units per metre (the scrape pattern is sized in metres) */
  get unitsPerMetre(): number {
    return 1 / (this.parts[0]?.scale ?? 1);
  }

  get ready(): boolean {
    return this.parts.length > 0;
  }

  /**
   * A hit. dx, dz: the direction of the blow in car space (pointing into the
   * car). sev 0..1: a light scrape at 0, a door-deep crumple at 1.
   */
  hit(dx: number, dz: number, sev: number, seed = Math.random()) {
    if (!this.parts.length || sev <= 0) return;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    // where the blow lands: from the middle of the body, against the direction, out to its skin
    const b = this.box;
    const cx = (b.min.x + b.max.x) / 2;
    const cz = (b.min.z + b.max.z) / 2;
    const hx = (b.max.x - b.min.x) / 2;
    const hz = (b.max.z - b.min.z) / 2;
    const t = Math.min(
      Math.abs(dx) > 1e-4 ? hx / Math.abs(dx) : 1e9,
      Math.abs(dz) > 1e-4 ? hz / Math.abs(dz) : 1e9,
    );
    const px = cx - dx * t;
    const pz = cz - dz * t;
    // bumper and door height, a little random
    const py = b.min.y + (b.max.y - b.min.y) * (0.36 + (seed - 0.5) * 0.18);
    const R = 0.5 + sev * 1.05;
    const R2 = R * R;
    const depth = 0.035 + sev * 0.3;
    const s1 = seed * 91.7;
    for (const p of this.parts) {
      const { lp, ln, lp0 } = p;
      const dm = p.dmg.array as Float32Array;
      let touched = false;
      // a vertex can have moved MAX_PUSH from where it was binned
      const reach = R + MAX_PUSH;
      const x0 = Math.floor((px - reach) / CELL);
      const x1 = Math.floor((px + reach) / CELL);
      const z0 = Math.floor((pz - reach) / CELL);
      const z1 = Math.floor((pz + reach) / CELL);
      for (let ix = x0; ix <= x1; ix++)
        for (let iz = z0; iz <= z1; iz++) {
          const cell = p.cells.get(cellKey(ix, iz));
          if (!cell) continue;
          for (let c = 0; c < cell.length; c++) {
            const i = cell[c]!;
            const o = i * 3;
            const ex = lp[o]! - px;
            const ey = (lp[o + 1]! - py) * 1.25;
            const ez = lp[o + 2]! - pz;
            const r2 = ex * ex + ey * ey + ez * ez;
            if (r2 >= R2) continue;
            touched = true;
            const q = 1 - r2 / R2;
            const w = q * q;
            // crumple: a fixed per-point noise, so creases stay where they formed
            // folds: smooth waves across the panel, so the metal buckles rather than spikes
            const h1 =
              Math.sin(lp0[o]! * 7.3 + s1) *
              Math.sin(lp0[o + 1]! * 9.1 + s1 * 0.7) *
              Math.sin(lp0[o + 2]! * 6.1 + s1 * 1.3) *
              2.2;
            const h2 =
              Math.sin(lp0[o]! * 4.7 - s1) *
              Math.sin(lp0[o + 2]! * 5.3 + s1 * 0.4);
            const push = depth * w * (1 + 0.45 * h1);
            let nx = lp[o]! + dx * push;
            let ny = lp[o + 1]! - push * (0.18 + 0.22 * h2);
            let nz = lp[o + 2]! + dz * push;
            // never further in than MAX_PUSH from where it was built
            const ox = nx - lp0[o]!;
            const oy = ny - lp0[o + 1]!;
            const oz = nz - lp0[o + 2]!;
            const od = Math.hypot(ox, oy, oz);
            if (od > MAX_PUSH) {
              const k = MAX_PUSH / od;
              nx = lp0[o]! + ox * k;
              ny = lp0[o + 1]! + oy * k;
              nz = lp0[o + 2]! + oz * k;
            }
            lp[o] = nx;
            lp[o + 1] = ny;
            lp[o + 2] = nz;
            // the dent's walls lean toward its centre; creases jitter the rest
            const along = ex * dx + ez * dz;
            let rx = ex - dx * along;
            let ry = ey / 1.25;
            let rz = ez - dz * along;
            const rl = Math.hypot(rx, ry, rz) || 1;
            rx /= rl;
            ry /= rl;
            rz /= rl;
            const tilt = ((depth * 4 * Math.sqrt(r2) * q) / R2) * 2.2;
            const j = sev * 0.55 * w;
            let mx = ln[o]! - rx * tilt + h1 * j;
            let my = ln[o + 1]! - ry * tilt + h2 * j;
            let mz = ln[o + 2]! - rz * tilt + (h1 - h2) * 0.5 * j;
            const ml = Math.hypot(mx, my, mz) || 1;
            mx /= ml;
            my /= ml;
            mz /= ml;
            ln[o] = mx;
            ln[o + 1] = my;
            ln[o + 2] = mz;
            dm[i] = Math.min(1, dm[i]! + w * w * (0.12 + sev * 0.85));
            this.write(p, i);
          }
        }
      if (touched) this.flag(p);
    }
    this.level = Math.min(1, this.level + sev * 0.18);
  }

  /** Pull a share of the damage back out (a repair). 1 = as new. */
  repair(share: number) {
    const k = Math.max(0, Math.min(1, share));
    for (const p of this.parts) {
      const dm = p.dmg.array as Float32Array;
      const { lp, lp0, ln } = p;
      const v = new THREE.Vector3();
      const lin = p.back.clone().invert();
      for (let i = 0; i < dm.length; i++) {
        if (dm[i] === 0 && k < 1) continue;
        const o = i * 3;
        for (let a = 0; a < 3; a++)
          lp[o + a] = lp[o + a]! + (lp0[o + a]! - lp[o + a]!) * k;
        v.fromArray(p.nrm0, o).applyMatrix3(lin).normalize();
        ln[o] = ln[o]! + (v.x - ln[o]!) * k;
        ln[o + 1] = ln[o + 1]! + (v.y - ln[o + 1]!) * k;
        ln[o + 2] = ln[o + 2]! + (v.z - ln[o + 2]!) * k;
        dm[i] = k >= 1 ? 0 : dm[i]! * (1 - k);
        this.write(p, i);
      }
      this.flag(p);
    }
    this.level *= 1 - k;
  }

  reset() {
    if (this.level === 0) return;
    for (const p of this.parts) {
      p.pos.set(p.pos0);
      p.nrm.set(p.nrm0);
      p.lp.set(p.lp0);
      const lin = p.back.clone().invert();
      const v = new THREE.Vector3();
      for (let i = 0; i < p.lp.length / 3; i++)
        v.fromArray(p.nrm0, i * 3)
          .applyMatrix3(lin)
          .normalize()
          .toArray(p.ln, i * 3);
      (p.dmg.array as Float32Array).fill(0);
      this.flag(p);
    }
    this.level = 0;
  }

  /** Give the shared geometry back (for a car that is recycled). */
  dispose() {
    for (const p of this.parts) {
      if (!p.shared) continue;
      p.mesh.geometry = p.shared;
      p.geo.dispose();
    }
    this.parts = [];
    this.level = 0;
  }

  /** car space -> mesh space for one vertex */
  private write(p: Part, i: number) {
    const o = i * 3;
    const e = p.back.elements;
    const dx = p.lp[o]! - p.lp0[o]!;
    const dy = p.lp[o + 1]! - p.lp0[o + 1]!;
    const dz = p.lp[o + 2]! - p.lp0[o + 2]!;
    p.pos[o] = p.pos0[o]! + e[0]! * dx + e[3]! * dy + e[6]! * dz;
    p.pos[o + 1] = p.pos0[o + 1]! + e[1]! * dx + e[4]! * dy + e[7]! * dz;
    p.pos[o + 2] = p.pos0[o + 2]! + e[2]! * dx + e[5]! * dy + e[8]! * dz;
    const x = p.ln[o]!;
    const y = p.ln[o + 1]!;
    const z = p.ln[o + 2]!;
    let nx = e[0]! * x + e[3]! * y + e[6]! * z;
    let ny = e[1]! * x + e[4]! * y + e[7]! * z;
    let nz = e[2]! * x + e[5]! * y + e[8]! * z;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    p.nrm[o] = nx;
    p.nrm[o + 1] = ny;
    p.nrm[o + 2] = nz;
  }

  private flag(p: Part) {
    p.geo.getAttribute("position").needsUpdate = true;
    p.geo.getAttribute("normal").needsUpdate = true;
    p.dmg.needsUpdate = true;
  }
}

/**
 * Paint that scrapes. Adds a per-vertex `dmg` input: where it rises the paint
 * gives way in patches to dark primer and bare metal, loses its gloss, and
 * where it is near 1 it goes black with soot. `metres`: mesh units per metre,
 * so the scrape pattern is the same size on every car.
 */
const SCUFFED = new WeakSet<THREE.Material>();

export function scuffable(mat: THREE.Material, metres = 1) {
  if (SCUFFED.has(mat)) return;
  SCUFFED.add(mat);
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float dmg;\nvarying float vDmg;\nvarying vec3 vDp;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\nvDmg = dmg;\nvDp = position * ${(1 / metres).toFixed(6)};`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vDmg;
        varying vec3 vDp;
        float dmgHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float dmgNoise(vec3 p) {
          vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(dmgHash(i), dmgHash(i + vec3(1,0,0)), f.x), mix(dmgHash(i + vec3(0,1,0)), dmgHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(dmgHash(i + vec3(0,0,1)), dmgHash(i + vec3(1,0,1)), f.x), mix(dmgHash(i + vec3(0,1,1)), dmgHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // scratches run along the car: noise stretched lengthways (z), fine across (y)
        float scN = dmgNoise(vDp * vec3(9.0, 34.0, 2.2));
        float scS = dmgNoise(vDp * vec3(30.0, 120.0, 3.0));
        float sc = smoothstep(0.55, 0.85, vDmg * 0.9 + scN * 0.45);
        float bare = smoothstep(0.62, 0.8, scS) * smoothstep(0.35, 0.8, vDmg);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.06, 0.065), sc * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.5, 0.52), bare * 0.55);
        sc = max(sc, bare);
        diffuseColor.rgb *= 1.0 - smoothstep(0.85, 1.0, vDmg) * 0.6;`,
      );
    if (sh.fragmentShader.includes("#include <roughnessmap_fragment>"))
      sh.fragmentShader = sh.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.62, sc);",
      );
    if (sh.fragmentShader.includes("#include <lights_physical_fragment>"))
      sh.fragmentShader = sh.fragmentShader.replace(
        "#include <lights_physical_fragment>",
        "#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - sc;\n#endif",
      );
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + "|scuff";
  mat.needsUpdate = true;
}
