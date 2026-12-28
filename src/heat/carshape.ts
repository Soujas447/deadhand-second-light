/**
 * The code-built car bodies: cross-section stations lofted into paint, glass and trim,
 * and the five body shapes (our own designs) used before or instead of the glTF models.
 */
import * as THREE from 'three';

/** z, half-width, bottom y, top y, squareness: one cross-section of a car body, front = +z */
export type Station = [number, number, number, number, number];

/**
 * A smooth car body lofted through rounded cross-sections, so the sides curve
 * and the cabin tucks in like a real car instead of a flat cut-out.
 * Colours are per vertex (one shared paint material for every car).
 */
export function loft(st: Station[], col: (x: number, y: number, z: number) => THREE.Color, seg = 28): THREE.BufferGeometry {
  const pos: number[] = [];
  const cols: number[] = [];
  const idx: number[] = [];
  const add = (x: number, y: number, z: number) => {
    pos.push(x, y, z);
    const c = col(x, y, z);
    cols.push(c.r, c.g, c.b);
  };
  for (const [z, hw, yb, yt, p] of st) {
    const yc = (yb + yt) / 2;
    const hh = (yt - yb) / 2;
    for (let i = 0; i < seg; i++) {
      const t = (i / seg) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      add(hw * Math.sign(c) * Math.abs(c) ** (2 / p), yc + hh * Math.sign(s) * Math.abs(s) ** (2 / p), z);
    }
  }
  for (let k = 0; k < st.length - 1; k++)
    for (let i = 0; i < seg; i++) {
      const a = k * seg + i;
      const b = k * seg + ((i + 1) % seg);
      const c = (k + 1) * seg + i;
      const d = (k + 1) * seg + ((i + 1) % seg);
      idx.push(a, c, b, b, c, d);
    }
  for (const k of [0, st.length - 1]) {
    const s = st[k]!;
    const ci = pos.length / 3;
    add(0, (s[2] + s[3]) / 2, s[0]);
    for (let i = 0; i < seg; i++) {
      const a = k * seg + i;
      const b = k * seg + ((i + 1) % seg);
      if (k === 0) idx.push(ci, a, b);
      else idx.push(ci, b, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** a box with a flat vertex colour, attributes matching loft() */
export function colBox(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  g.deleteAttribute('uv');
  const n = g.attributes.position!.count;
  const c: number[] = [];
  for (let i = 0; i < n; i++) c.push(color.r, color.g, color.b);
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

export function tinted(g: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  const n = g.attributes.position!.count;
  const c: number[] = [];
  for (let i = 0; i < n; i++) c.push(color.r, color.g, color.b);
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

export type Kind = 'player' | 'cop' | 'civ';

export type CarSpec = { body: Station[]; cabin: Station[]; roof: [number, number]; wheelZ: [number, number]; head: [number, number]; tail: [number, number]; wheelR?: number };

/** the hero car: our own wide, low supercar (inspired by racing-game stances, not any real model) */
export const SPORT: CarSpec = {
  body: [
    [2.46, 0.7, 0.34, 0.46, 2.4],
    [2.32, 0.94, 0.27, 0.56, 3],
    [1.95, 1.05, 0.24, 0.66, 3.6],
    [1.3, 1.07, 0.24, 0.7, 4],
    [0.55, 1.0, 0.24, 0.7, 4],
    [-0.35, 0.99, 0.24, 0.72, 4],
    [-1.15, 1.1, 0.24, 0.8, 4],
    [-1.85, 1.1, 0.26, 0.82, 4],
    [-2.3, 1.02, 0.3, 0.8, 3.4],
    [-2.48, 0.86, 0.38, 0.74, 2.8],
  ],
  cabin: [
    [1.15, 0.8, 0.62, 0.66, 3],
    [0.6, 0.76, 0.62, 0.92, 3],
    [0.0, 0.7, 0.64, 1.06, 3],
    [-0.75, 0.68, 0.66, 1.07, 3],
    [-1.5, 0.74, 0.7, 0.92, 3],
    [-2.05, 0.84, 0.76, 0.8, 3],
  ],
  roof: [0.25, -1.15],
  wheelZ: [1.5, -1.48],
  head: [0.46, 2.34],
  tail: [0.66, -2.46],
  wheelR: 0.38,
};

export const SEDAN: CarSpec = {
  body: [
    [2.42, 0.82, 0.36, 0.62, 3.6],
    [2.22, 0.95, 0.3, 0.72, 4.5],
    [1.4, 0.98, 0.28, 0.82, 5],
    [0.4, 0.98, 0.28, 0.84, 5],
    [-0.8, 0.98, 0.28, 0.86, 5],
    [-1.8, 0.97, 0.3, 0.9, 5],
    [-2.3, 0.92, 0.34, 0.88, 4],
    [-2.46, 0.82, 0.42, 0.82, 3.6],
  ],
  cabin: [
    [1.15, 0.86, 0.78, 0.84, 4],
    [0.5, 0.82, 0.78, 1.28, 4],
    [-0.9, 0.8, 0.8, 1.32, 4],
    [-1.55, 0.84, 0.82, 1.04, 4],
    [-1.88, 0.88, 0.86, 0.9, 4],
  ],
  roof: [0.4, -1.0],
  wheelZ: [1.42, -1.48],
  head: [0.56, 2.34],
  tail: [0.72, -2.44],
};

export const MUSCLE: CarSpec = {
  body: [
    [2.5, 0.86, 0.36, 0.6, 4],
    [2.3, 0.98, 0.3, 0.72, 5],
    [1.2, 1.0, 0.28, 0.78, 5],
    [0.0, 1.0, 0.28, 0.8, 5],
    [-1.2, 1.03, 0.28, 0.84, 5],
    [-2.2, 1.0, 0.3, 0.86, 5],
    [-2.5, 0.9, 0.36, 0.82, 4],
  ],
  cabin: [
    [0.55, 0.84, 0.76, 0.8, 4],
    [0.0, 0.8, 0.76, 1.16, 4],
    [-1.0, 0.78, 0.78, 1.18, 4],
    [-1.6, 0.84, 0.82, 0.92, 4],
    [-1.9, 0.88, 0.84, 0.86, 4],
  ],
  roof: [-0.1, -1.15],
  wheelZ: [1.55, -1.55],
  head: [0.58, 2.42],
  tail: [0.74, -2.5],
  wheelR: 0.38,
};

export const HATCH: CarSpec = {
  body: [
    [2.05, 0.8, 0.36, 0.62, 3.6],
    [1.85, 0.92, 0.3, 0.74, 4.5],
    [1.0, 0.95, 0.28, 0.84, 5],
    [0.0, 0.95, 0.28, 0.86, 5],
    [-1.4, 0.94, 0.3, 0.92, 5],
    [-1.95, 0.88, 0.34, 0.92, 4],
    [-2.06, 0.82, 0.4, 0.88, 3.6],
  ],
  cabin: [
    [1.0, 0.84, 0.8, 0.86, 4],
    [0.4, 0.8, 0.8, 1.32, 4],
    [-1.3, 0.78, 0.82, 1.36, 4],
    [-1.9, 0.8, 0.86, 1.2, 4],
    [-2.02, 0.8, 0.9, 1.0, 4],
  ],
  roof: [0.3, -1.6],
  wheelZ: [1.3, -1.35],
  head: [0.6, 1.98],
  tail: [0.86, -2.08],
};

export const SUV: CarSpec = {
  body: [
    [2.45, 0.9, 0.52, 0.86, 4],
    [2.25, 1.0, 0.46, 0.98, 5],
    [1.4, 1.03, 0.44, 1.06, 5],
    [0.0, 1.03, 0.44, 1.08, 5],
    [-1.8, 1.03, 0.46, 1.1, 5],
    [-2.35, 0.98, 0.5, 1.08, 5],
    [-2.48, 0.9, 0.56, 1.02, 4],
  ],
  cabin: [
    [1.2, 0.92, 1.0, 1.06, 5],
    [0.6, 0.88, 1.0, 1.62, 5],
    [-1.9, 0.88, 1.02, 1.66, 5],
    [-2.3, 0.9, 1.04, 1.5, 5],
    [-2.42, 0.9, 1.06, 1.2, 5],
  ],
  roof: [0.5, -2.25],
  wheelZ: [1.5, -1.55],
  head: [0.84, 2.44],
  tail: [0.96, -2.5],
  wheelR: 0.46,
};

export type CarShape = 'sedan' | 'muscle' | 'hatch' | 'suv' | 'taxi';

export const SHAPES: Record<CarShape, CarSpec> = { sedan: SEDAN, muscle: MUSCLE, hatch: HATCH, suv: SUV, taxi: SEDAN };

/** cabin stations between two z values, resampled, as a thin paint shell over the glass */
export function roofOf(cabin: Station[], z0: number, z1: number): Station[] {
  const at = (z: number): Station => {
    for (let i = 0; i < cabin.length - 1; i++) {
      const a = cabin[i]!;
      const b = cabin[i + 1]!;
      if (z <= a[0] && z >= b[0]) {
        const t = (a[0] - z) / (a[0] - b[0]);
        const l = (p: number) => a[p]! + (b[p]! - a[p]!) * t;
        return [z, l(1), l(2), l(3), l(4)];
      }
    }
    return cabin[0]!;
  };
  const out: Station[] = [];
  for (let i = 0; i <= 6; i++) {
    const s = at(z0 + ((z1 - z0) * i) / 6);
    const top = s[3];
    out.push([s[0], s[1] * 0.93, top - 0.1, top + 0.018, 4]);
  }
  return out;
}
