import * as THREE from 'three';

/**
 * Procedural, fully original textures generated at boot (no external assets).
 * All are tileable.
 */

function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise on an integer lattice of `period` cells. */
function vnoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const p = (a: number) => ((a % period) + period) % period;
  const a = hash2(p(xi), p(yi), seed), b = hash2(p(xi + 1), p(yi), seed);
  const c = hash2(p(xi), p(yi + 1), seed), d = hash2(p(xi + 1), p(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, period: number, seed: number, oct = 4): number {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(x * f, y * f, period * f, seed + i * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return s / norm;
}

function heightToNormal(h: Float32Array, w: number, ht: number, strength: number): Uint8Array {
  const out = new Uint8Array(w * ht * 4);
  for (let y = 0; y < ht; y++) {
    for (let x = 0; x < w; x++) {
      const l = h[y * w + ((x - 1 + w) % w)]!, r = h[y * w + ((x + 1) % w)]!;
      const d = h[((y - 1 + ht) % ht) * w + x]!, u = h[((y + 1) % ht) * w + x]!;
      let nx = (l - r) * strength, ny = (d - u) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * w + x) * 4;
      out[i] = (nx * 0.5 + 0.5) * 255;
      out[i + 1] = (ny * 0.5 + 0.5) * 255;
      out[i + 2] = (nz * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

function dataTex(data: Uint8Array, w: number, h: number, srgb = false): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Wind ripples: warped parallel crests with fine grain. */
export function sandRippleNormal(size = 512): THREE.DataTexture {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const warp = fbm(u * 6, v * 6, 6, 3) * 2.2;
      const crest = Math.sin((v * 22 + warp) * Math.PI * 2);
      // asymmetric ripple profile: gentle windward slope, steep lee
      const ripple = Math.pow(crest * 0.5 + 0.5, 1.8);
      const grain = hash2(x, y, 9) * 0.12;
      h[y * size + x] = ripple * 0.8 + grain + fbm(u * 24, v * 24, 24, 5) * 0.25;
    }
  }
  return dataTex(heightToNormal(h, size, size, 2.4), size, size);
}

/**
 * Obsidian surface: tall panels separated by recessed seams, with vertical
 * striations (as if cut by an impossible blade) and broad low-frequency waviness.
 * Returns the normal map plus a seam mask (for vermilion emissive inlays).
 */
export function monolithMaps(w = 256, h = 1024): { normal: THREE.DataTexture; seams: THREE.DataTexture; rough: THREE.DataTexture } {
  const height = new Float32Array(w * h);
  const seam = new Uint8Array(w * h * 4);
  const rough = new Uint8Array(w * h * 4);
  const panelsY = 9;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      const py = (v * panelsY) % 1;
      const seamY = Math.min(py, 1 - py) * panelsY * h; // px distance to horizontal seam
      const px = (u * 2) % 1;
      const seamX = Math.min(px, 1 - px) * 2 * w;
      const dSeam = Math.min(seamY, seamX);
      const groove = dSeam < 2.2 ? -1 + dSeam / 2.2 : 0;
      const striation = (hash2(x, 0, 21) - 0.5) * 0.06 + Math.sin(u * 900) * 0.01;
      const wave = fbm(u * 3, v * 12, 3, 7) * 0.35;
      height[y * w + x] = groove * 0.9 + striation + wave;
      const i = (y * w + x) * 4;
      // seams glow only on a subset: thin inlay lines every other horizontal seam
      const inlay = seamY < 1.2 && Math.floor(v * panelsY) % 2 === 0 ? 255 : 0;
      seam[i] = seam[i + 1] = seam[i + 2] = inlay;
      seam[i + 3] = 255;
      const r = 40 + fbm(u * 8, v * 32, 8, 13) * 70 + (dSeam < 2.2 ? 120 : 0);
      rough[i] = rough[i + 1] = rough[i + 2] = Math.min(255, r);
      rough[i + 3] = 255;
    }
  }
  return { normal: dataTex(heightToNormal(height, w, h, 3.5), w, h), seams: dataTex(seam, w, h), rough: dataTex(rough, w, h) };
}

/** Soft round sprite for dust. */
export function softDot(size = 64): THREE.DataTexture {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5) / size - 0.5, dy = (y + 0.5) / size - 0.5;
    const a = Math.max(0, 1 - Math.hypot(dx, dy) * 2);
    const i = (y * size + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = 255;
    d[i + 3] = Math.pow(a, 2.2) * 255;
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.needsUpdate = true;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  return t;
}
