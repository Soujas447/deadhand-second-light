import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * Every model ships meshopt-compressed with WebP textures (about a quarter of the original download).
 * Meshopt stores vertices as small integers; the game bakes transforms into geometry, merges it and
 * dents it on crashes, all of which need plain floats, so every attribute is unpacked once on load.
 */
class ModelLoader {
  private gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  async loadAsync(url: string) {
    const gltf = await this.gl.loadAsync(url);
    const done = new Set<THREE.BufferGeometry>();
    for (const root of gltf.scenes)
      root.traverse((o) => {
        const g = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry : null;
        if (!g || done.has(g)) return;
        done.add(g);
        for (const [name, a] of Object.entries(g.attributes)) unpack(g, name, a);
      });
    return gltf;
  }
}

/** Replace a packed (integer, normalized or interleaved) attribute with a plain Float32 copy. */
export function unpack(g: THREE.BufferGeometry, name: string, a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const plain = !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized;
  if (plain) return;
  const k = a.itemSize;
  const f = new Float32Array(a.count * k);
  for (let i = 0; i < a.count; i++) {
    f[i * k] = a.getX(i);
    if (k > 1) f[i * k + 1] = a.getY(i);
    if (k > 2) f[i * k + 2] = a.getZ(i);
    if (k > 3) f[i * k + 3] = a.getW(i);
  }
  g.setAttribute(name, new THREE.BufferAttribute(f, k));
}

function gltfLoader(): ModelLoader {
  return new ModelLoader();
}
import { CarDamage, scuffable } from './damage';
import { BLOCK_DIST, ESCAPE_DIST, EXITS, G, HALF, S, SIZE, blocks } from './city';

/**
 * HEAT visuals, graded like a film: a storm-lit coastal city at night.
 * Sodium and fluorescent light, rain, wet asphalt with puddles, clouds lit
 * from below by the city, lightning, a police helicopter searchlight. A final
 * grade pass does bleach-bypass contrast, teal/orange split toning, anamorphic
 * streaks, lens fringing, grain, vignette and letterbox.
 * All geometry and textures are generated in code.
 */
const NEON = [0xd01030, 0xe8e0d0, 0x2a7fff, 0xff8a2a];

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

/** Photo-scanned CC0 materials from Poly Haven (polyhaven.com), served from public/textures. */
const TEX = `${import.meta.env.BASE_URL}textures/`;
const texLoader = new THREE.TextureLoader();
function photo(name: string, srgb: boolean, repeat: number): THREE.Texture {
  const t = texLoader.load(TEX + name);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
/** which facade styles get a real wall photo behind their windows, and how many metres one photo covers */
const WALL_PHOTO: Partial<Record<string, { file: string; metres: number; tint: number }>> = {
  concrete: { file: 'concrete_wall_008', metres: 3, tint: 1.0 },
  office: { file: 'concrete_wall_008', metres: 4, tint: 0.7 },
  brick: { file: 'red_brick_03', metres: 2.6, tint: 1.1 },
};

/** metres covered by one facade texture tile, and texture pixels per metre */
const TILE = 32;
/** layer 1: main view only (ground decals, full-detail buildings); layer 2: mirror pass only (baked stand-ins) */
const NO_MIRROR = 1;
const MIRROR_ONLY = 2;
const noMirror = (...o: THREE.Object3D[]) => o.forEach((x) => x.layers.set(NO_MIRROR));

/**
 * The quality ladder. Step 0 is the full picture. Each step down gives up the
 * thing that costs most for the least you would notice: first detail in the
 * road mirror (fewer cars, lower resolution), then the mirror itself, and only
 * then screen resolution. The governor in main.ts walks it both ways.
 */
export const TIERS = [
  { pr: 1.5, mirror: 0.4, mirrorCars: 90, detail: 60 },
  { pr: 1.25, mirror: 0.34, mirrorCars: 60, detail: 45 },
  { pr: 1.0, mirror: 0.3, mirrorCars: 40, detail: 38 },
  { pr: 1.0, mirror: 0.24, mirrorCars: 22, detail: 30 },
  { pr: 0.85, mirror: 0.2, mirrorCars: 0, detail: 26 },
  { pr: 0.85, mirror: 0, mirrorCars: 0, detail: 24 },
  { pr: 0.72, mirror: 0, mirrorCars: 0, detail: 22 },
  { pr: 0.6, mirror: 0, mirrorCars: 0, detail: 20 },
  { pr: 0.5, mirror: 0, mirrorCars: 0, detail: 18 },
] as const;
/** small car parts nobody can see from a chase camera at range: hidden on far cars */
const CAR_DETAIL = /Interior|Numberplates|Carbadges|BOTTOM/i;
const PX = 32;
type FacadeStyle = 'glass' | 'office' | 'concrete' | 'brick';

function canvas2d(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function tileTex(c: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const LIT: Record<string, string[]> = {
  warm: ['#e89a52', '#f0ad68', '#d98b48', '#f3bb7e'],
  neutral: ['#efd2a8', '#f6dfbd', '#e4c294'],
  cool: ['#c6dcf2', '#b4cde8', '#d8e8f8'],
};

function shade(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, from: number, to: number) {
  const grd = g.createLinearGradient(0, y, 0, y + h);
  grd.addColorStop(0, `rgba(0,0,0,${from})`);
  grd.addColorStop(1, `rgba(0,0,0,${to})`);
  g.fillStyle = grd;
  g.fillRect(x, y, w, h);
}

/**
 * One facade tile (32 m square): colour, light (emissive) and roughness maps.
 * Ideas taken from night-city rendering write-ups: each style has its own window
 * shape and lit density; lights come on in runs along a floor (one office working
 * late); dark shapes inside lit windows read as furniture and people; "dark"
 * windows keep a faint leak of light from rooms further in.
 */
function facade(r: () => number, style: FacadeStyle): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const N = TILE * PX;
  const [mc, m] = canvas2d(N, N);
  const [ec, e] = canvas2d(N, N);
  const RS = 256;
  const k = RS / N;
  const [rc, rg] = canvas2d(RS, RS);
  const sp = {
    glass: { wall: '#161a20', glass: ['#1a2633', '#0a0f15'], bay: 2, wx: 0.06, wb: 0.05, wt: 0.93, rough: [120, 10], occ: 0.5, run: 8, fam: ['cool', 'neutral', 'cool'] },
    office: { wall: '#2c2d30', glass: ['#18212b', '#0b0f14'], bay: 2, wx: 0.1, wb: 0.3, wt: 0.86, rough: [200, 18], occ: 0.42, run: 6, fam: ['cool', 'neutral'] },
    concrete: { wall: '#36342f', glass: ['#191c21', '#0c0e11'], bay: 4, wx: 0.28, wb: 0.28, wt: 0.82, rough: [225, 30], occ: 0.38, run: 2, fam: ['warm', 'neutral', 'warm'] },
    brick: { wall: '#43291f', glass: ['#1b1c1f', '#0c0d0f'], bay: 4, wx: 0.31, wb: 0.26, wt: 0.84, rough: [235, 30], occ: 0.34, run: 1, fam: ['warm', 'warm', 'neutral'] },
  }[style];
  // walls
  // walls with a photo stay transparent here: the shader puts the real wall behind the windows
  const photoWall = !!WALL_PHOTO[style];
  if (!photoWall) {
    m.fillStyle = sp.wall;
    m.fillRect(0, 0, N, N);
  }
  e.fillStyle = '#000';
  e.fillRect(0, 0, N, N);
  rg.fillStyle = `rgb(${sp.rough[0]},${sp.rough[0]},${sp.rough[0]})`;
  rg.fillRect(0, 0, RS, RS);
  for (let i = 0; i < 900; i++) {
    // rain streaks and stains
    const v = r() < 0.5 ? 0 : 255;
    m.fillStyle = `rgba(${v},${v},${v},${0.02 + r() * 0.04})`;
    const sx = r() * N;
    const sy = r() * N;
    const sw = 1 + r() * 3;
    const sh = 10 + r() * 90;
    if (!photoWall) m.fillRect(sx, sy, sw, sh);
  }
  if (style === 'brick' && !photoWall) {
    for (let y = 0; y < N; y += 8) {
      m.fillStyle = 'rgba(0,0,0,0.22)';
      m.fillRect(0, y, N, 1.5);
      for (let x = (y / 8) % 2 ? 0 : 8; x < N; x += 16) m.fillRect(x, y, 1.5, 8);
    }
  }
  const floorPx = 4 * PX;
  const bayPx = sp.bay * PX;
  const fam = LIT[sp.fam[Math.floor(r() * sp.fam.length)]!]!;
  for (let f = 0; f < TILE / 4; f++) {
    const fy = N - (f + 1) * floorPx;
    // slab line / spandrel
    m.fillStyle = 'rgba(0,0,0,0.35)';
    m.fillRect(0, fy + floorPx - 3, N, 3);
    if (style === 'office') {
      m.fillStyle = 'rgba(255,255,255,0.04)';
      m.fillRect(0, fy + floorPx * sp.wt, N, floorPx * (1 - sp.wt + sp.wb));
    }
    const occ = r() < 0.35 ? r() * 0.12 : sp.occ * (0.5 + r());
    let runLeft = 0;
    const floorTone = fam[Math.floor(r() * fam.length)]!;
    for (let b = 0; b < N / bayPx; b++) {
      if (runLeft <= 0 && r() < occ / Math.max(1, sp.run * 0.5)) runLeft = 1 + Math.floor(r() * sp.run);
      const lit = runLeft > 0;
      runLeft--;
      const x = b * bayPx + bayPx * sp.wx;
      const w = bayPx * (1 - sp.wx * 2);
      const y = fy + floorPx * (1 - sp.wt);
      const h = floorPx * (sp.wt - sp.wb);
      rg.fillStyle = `rgb(${sp.rough[1]},${sp.rough[1]},${sp.rough[1]})`;
      rg.fillRect(x * k, y * k, w * k, h * k);
      if (style === 'concrete' || style === 'brick') {
        // recess shadow and sill
        m.fillStyle = 'rgba(0,0,0,0.5)';
        m.fillRect(x - 3, y - 3, w + 6, h + 6);
        m.fillStyle = 'rgba(200,190,170,0.18)';
        m.fillRect(x - 5, y + h + 3, w + 10, 4);
      }
      if (!lit) {
        const grd = m.createLinearGradient(0, y, 0, y + h);
        grd.addColorStop(0, sp.glass[0]!);
        grd.addColorStop(1, sp.glass[1]!);
        m.fillStyle = grd;
        m.fillRect(x, y, w, h);
        const leak = r() < 0.3 ? 14 + r() * 16 : 3 + r() * 6;
        e.fillStyle = `rgb(${leak * 1.1},${leak},${leak * 0.85})`;
        e.fillRect(x, y, w, h);
        shade(e, x, y, w, h, 0.6, 0);
      } else {
        const c = r() < 0.75 ? floorTone : fam[Math.floor(r() * fam.length)]!;
        for (const g of [m, e]) {
          g.fillStyle = c;
          g.fillRect(x, y, w, h);
          // room depth: bright ceiling, darker floor
          shade(g, x, y, w, h, 0, 0.55);
          // ceiling strip light
          if (sp.fam[0] === 'cool' || r() < 0.3) {
            g.fillStyle = 'rgba(255,255,255,0.55)';
            g.fillRect(x + w * 0.15, y + 3, w * 0.7, 2);
          }
        }
        // furniture and people: dark shapes in the lower part
        const shapes = 2 + Math.floor(r() * 4);
        for (let s = 0; s < shapes; s++) {
          const sw = w * (0.08 + r() * 0.3);
          const sh = h * (0.15 + r() * 0.35);
          const sx = x + r() * (w - sw);
          const a = 0.45 + r() * 0.4;
          for (const g of [m, e]) {
            g.fillStyle = `rgba(0,0,0,${a})`;
            g.fillRect(sx, y + h - sh, sw, sh);
          }
        }
        if (r() < 0.18) {
          // a person standing at the window
          const px = x + w * (0.2 + r() * 0.6);
          for (const g of [m, e]) {
            g.fillStyle = 'rgba(0,0,0,0.8)';
            g.fillRect(px - 4, y + h * 0.42, 9, h * 0.58);
            g.beginPath();
            g.arc(px, y + h * 0.36, 5, 0, Math.PI * 2);
            g.fill();
          }
        }
        if (r() < 0.3) {
          // blinds pulled part way
          const bh = h * (0.2 + r() * 0.6);
          for (const g of [m, e]) {
            g.fillStyle = 'rgba(0,0,0,0.25)';
            g.fillRect(x, y, w, bh);
            for (let yy = y; yy < y + bh; yy += 4) {
              g.fillStyle = 'rgba(0,0,0,0.35)';
              g.fillRect(x, yy, w, 1.5);
            }
          }
        } else if ((style === 'concrete' || style === 'brick') && r() < 0.5) {
          // curtains at the sides
          const cw = w * (0.15 + r() * 0.2);
          for (const g of [m, e]) {
            g.fillStyle = 'rgba(60,20,10,0.55)';
            g.fillRect(x, y, cw, h);
            g.fillRect(x + w - cw, y, cw, h);
          }
        }
      }
      // window frame
      m.strokeStyle = 'rgba(10,11,13,0.9)';
      m.lineWidth = 2;
      m.strokeRect(x, y, w, h);
      if (sp.bay === 4) {
        m.fillStyle = 'rgba(10,11,13,0.9)';
        m.fillRect(x + w / 2 - 1, y, 2, h);
      }
    }
  }
  if (style === 'glass') {
    // mullions run unbroken up a curtain wall
    m.fillStyle = 'rgba(40,46,54,0.9)';
    for (let x = 0; x < N; x += bayPx) m.fillRect(x - 1.5, 0, 3, N);
  }
  return { map: tileTex(mc, true), emissive: tileTex(ec, true), rough: tileTex(rc, false) };
}

const SHOP_NAMES = ['NOODLES', '24H', 'PHARMACY', 'BAR', 'HOTEL', 'LAUNDRY', 'PAWN', 'DINER', 'CAFE', 'LIQUOR', 'ARCADE', 'TATTOO', 'PIZZA', 'MOTEL', 'CHECKS CASHED'];
const SHOP_LIGHT = ['#e0a868', '#c4d4e4', '#9ed2b6', '#e49a4c', '#d6c4a2'];
const SHOP_GLOW = [0xffd9a0, 0xe8f2ff, 0xbff5d8, 0xffc070];
const SHOP_NEON = ['#ff3048', '#ff8a2a', '#38a0ff', '#e8e0d0', '#ff4fb0', '#46f0a0'];

/**
 * Four in-world adverts in one 2x2 texture. All invented for this city: the bank
 * you rob, and DEADHAND selling its own predictive policing.
 */
function adsTexture(): THREE.CanvasTexture {
  const [c, g] = canvas2d(1024, 512);
  const ads: [string, string, string, string, string][] = [
    ['FIRST HARBOR BANK', 'YOUR MONEY IS SAFE WITH US', '#0c1a33', '#16335f', '#d9b779'],
    ['DEADHAND', 'PREDICTIVE POLICING · CRIME ENDS BEFORE IT STARTS', '#07080a', '#2a0a0e', '#e4313f'],
    ['NIGHT NOODLES', 'PIER 9 · OPEN TILL 5 AM', '#4a0a0c', '#a3161c', '#ffe7c2'],
    ['HARBOR AIR', 'FLY OUT TONIGHT', '#062a30', '#0f6470', '#e9f7f7'],
  ];
  ads.forEach(([title, sub, a, b, fg], i) => {
    const x = (i % 2) * 512;
    const y = Math.floor(i / 2) * 256;
    const grd = g.createLinearGradient(x, y, x + 512, y + 256);
    grd.addColorStop(0, a);
    grd.addColorStop(1, b);
    g.fillStyle = grd;
    g.fillRect(x, y, 512, 256);
    g.strokeStyle = fg;
    g.globalAlpha = 0.5;
    g.lineWidth = 3;
    g.strokeRect(x + 14, y + 14, 484, 228);
    g.globalAlpha = 1;
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${title.length > 12 ? 50 : 64}px Georgia, serif`;
    g.fillText(title, x + 256, y + 112);
    g.font = '600 19px Arial, sans-serif';
    g.fillText(sub, x + 256, y + 178);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A 32 m x 8 m strip of street-level shops: lit fronts, signs, shutters. */
function shopfronts(r: () => number): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const W = TILE * PX;
  const H = 8 * PX;
  const [mc, m] = canvas2d(W, H);
  const [ec, e] = canvas2d(W, H);
  m.fillStyle = '#17181b';
  m.fillRect(0, 0, W, H);
  e.fillStyle = '#000';
  e.fillRect(0, 0, W, H);
  const yOf = (metres: number) => H - metres * PX;
  let x = 0;
  while (x < W - 8) {
    let w = Math.round((4 + r() * 6) * PX);
    if (x + w > W - 3 * PX) w = W - x;
    const pil = 0.5 * PX;
    m.fillStyle = '#26272b';
    m.fillRect(x, 0, pil, H);
    const gx = x + pil;
    const gw = w - pil;
    const gy = yOf(3.3);
    const gh = yOf(0.3) - gy;
    const open = r() < 0.7;
    if (open) {
      const c = SHOP_LIGHT[Math.floor(r() * SHOP_LIGHT.length)]!;
      for (const g of [m, e]) {
        g.fillStyle = c;
        g.fillRect(gx, gy, gw, gh);
        shade(g, gx, gy, gw, gh, 0.15, 0.7);
        // depth: the back of the shop is darker than the glass
        const dg = g.createRadialGradient(gx + gw / 2, gy + gh * 0.2, 4, gx + gw / 2, gy + gh * 0.4, gw * 0.7);
        dg.addColorStop(0, 'rgba(0,0,0,0)');
        dg.addColorStop(1, 'rgba(0,0,0,0.55)');
        g.fillStyle = dg;
        g.fillRect(gx, gy, gw, gh);
        // ceiling light tubes
        g.fillStyle = 'rgba(255,250,235,0.9)';
        for (let lx = gx + 14; lx < gx + gw - 20; lx += 42) g.fillRect(lx, gy + 5, 22, 2);
        // shelves with stock on them
        const st = rand(Math.floor(gx * 13 + gw));
        for (let s = 0; s < 3; s++) {
          const sy = gy + gh * (0.35 + s * 0.2);
          for (let ix = gx + 6; ix < gx + gw - 8; ix += 3 + st() * 5) {
            const ih = 3 + st() * 8;
            const hue = Math.floor(st() * 360);
            g.fillStyle = `hsla(${hue},${25 + st() * 35}%,${18 + st() * 30}%,0.85)`;
            g.fillRect(ix, sy - ih, 2 + st() * 4, ih);
          }
          g.fillStyle = 'rgba(0,0,0,0.55)';
          g.fillRect(gx + 6, sy, gw - 12, 3);
        }
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(gx + gw * 0.1, gy + gh * 0.7, gw * 0.5, gh * 0.3);
      }
      const people = Math.floor(r() * 3);
      for (let p = 0; p < people; p++) {
        const px = gx + 10 + r() * (gw - 20);
        for (const g of [m, e]) {
          g.fillStyle = 'rgba(0,0,0,0.85)';
          g.fillRect(px - 6, gy + gh * 0.35, 13, gh * 0.65);
          g.beginPath();
          g.arc(px, gy + gh * 0.28, 7, 0, Math.PI * 2);
          g.fill();
        }
      }
      // door
      m.fillStyle = 'rgba(0,0,0,0.35)';
      m.fillRect(gx + gw - 40, gy + 6, 30, gh - 6);
      // mullions
      m.fillStyle = '#0c0d0f';
      for (let mx = gx; mx < gx + gw; mx += 48) m.fillRect(mx, gy, 3, gh);
      m.fillRect(gx, gy, gw, 4);
    } else {
      // roller shutter
      m.fillStyle = '#2a2c30';
      m.fillRect(gx, gy, gw, gh);
      for (let yy = gy; yy < gy + gh; yy += 4) {
        m.fillStyle = 'rgba(0,0,0,0.3)';
        m.fillRect(gx, yy, gw, 1.5);
      }
      for (let s = 0; s < 8; s++) {
        m.fillStyle = `rgba(${150 + r() * 100},${80 + r() * 80},${60 + r() * 120},0.25)`;
        m.fillRect(gx + r() * gw, gy + r() * gh, 10 + r() * 40, 3 + r() * 14);
      }
    }
    // sign board above the window
    const sy = yOf(4.5);
    const sh = PX;
    m.fillStyle = '#0d0e10';
    m.fillRect(gx + 6, sy, gw - 12, sh);
    const name = SHOP_NAMES[Math.floor(r() * SHOP_NAMES.length)]!;
    const neon = SHOP_NEON[Math.floor(r() * SHOP_NEON.length)]!;
    const fs = Math.min(24, Math.floor(((gw - 24) / name.length) * 1.5));
    for (const g of [m, e]) {
      g.font = `700 ${fs}px Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = open || r() < 0.4 ? neon : 'rgba(90,90,90,0.6)';
      g.fillText(name, gx + gw / 2, sy + sh / 2 + 1);
    }
    x += w;
  }
  // band above the shops
  m.fillStyle = 'rgba(0,0,0,0.4)';
  m.fillRect(0, 0, W, yOf(4.7));
  return { map: tileTex(mc, true), emissive: tileTex(ec, true) };
}

/** 20 shop sign boards (512 x 96 px each, 2 columns): neon letters, light boxes, a few dark. */
const SIGN_NAMES = ['DELI', 'NOODLES', 'PHARMACY', 'BAR', 'LAUNDRY', 'PAWN', 'DINER', 'CAFE', 'LIQUOR', 'TATTOO', 'PIZZA', 'BODEGA', 'RAMEN', 'BOOKS', 'HARDWARE', 'DRY CLEAN', 'BARBER', 'DONUTS', 'GROCERY', 'KEYS CUT'];
const SIGN_CELLS = 20;
function signAtlas(r: () => number): THREE.CanvasTexture {
  const CW = 512;
  const CH = 96;
  const [c, g] = canvas2d(CW * 2, 1024);
  g.fillStyle = '#000';
  g.fillRect(0, 0, CW * 2, 1024);
  for (let i = 0; i < SIGN_CELLS; i++) {
    const x = (i % 2) * CW;
    const y = Math.floor(i / 2) * CH;
    const name = SIGN_NAMES[i]!;
    const kind = r();
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (kind < 0.5) {
      // neon letters on a dark board
      g.fillStyle = '#0b0c0e';
      g.fillRect(x + 4, y + 6, CW - 8, CH - 12);
      const col = SHOP_NEON[Math.floor(r() * SHOP_NEON.length)]!;
      g.font = `700 ${r() < 0.5 ? 'italic ' : ''}58px Georgia, serif`;
      g.shadowColor = col;
      g.shadowBlur = 18;
      g.fillStyle = col;
      g.fillText(name, x + CW / 2, y + CH / 2 + 2);
      g.shadowBlur = 0;
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillText(name, x + CW / 2, y + CH / 2 + 2);
    } else if (kind < 0.85) {
      // backlit light box
      const boards = [['#a8a294', '#141414'], ['#9c7e1e', '#121212'], ['#7a181e', '#e8e0cc'], ['#163c6c', '#e8e0cc'], ['#185436', '#e8e0cc']];
      const [bg, fg] = boards[Math.floor(r() * boards.length)]!;
      g.fillStyle = bg!;
      g.fillRect(x + 4, y + 6, CW - 8, CH - 12);
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.lineWidth = 4;
      g.strokeRect(x + 6, y + 8, CW - 12, CH - 16);
      g.font = '800 54px Arial, sans-serif';
      g.fillStyle = fg!;
      g.fillText(name, x + CW / 2, y + CH / 2 + 2);
    } else {
      // closed: painted letters, no light
      g.fillStyle = '#16171a';
      g.fillRect(x + 4, y + 6, CW - 8, CH - 12);
      g.font = '700 52px Arial, sans-serif';
      g.fillStyle = '#3a3a3e';
      g.fillText(name, x + CW / 2, y + CH / 2 + 2);
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A sign board quad facing (nx, nz), showing atlas cell i; a blade sign turns the text upright. */
function signGeo(x: number, y: number, z: number, nx: number, nz: number, w: number, h: number, i: number, blade: boolean): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const u0 = (i % 2) * 0.5 + 0.004;
  const u1 = u0 + 0.5 - 0.008;
  const v1 = 1 - (Math.floor(i / 2) * 96) / 1024 - 0.006;
  const v0 = v1 - 96 / 1024 + 0.012;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) {
    const a = uv.getX(k);
    const b = uv.getY(k);
    // blade signs read top to bottom
    if (blade) uv.setXY(k, u0 + (1 - b) * (u1 - u0), v0 + a * (v1 - v0));
    else uv.setXY(k, u0 + a * (u1 - u0), v0 + b * (v1 - v0));
  }
  g.rotateY(Math.atan2(nx, nz));
  g.translate(x, y, z);
  return g.toNonIndexed();
}

/** Four walls of a box as one non-indexed geometry, UVs in metres / tile so textures stay to scale. */
function wallsGeo(x0: number, z0: number, w: number, d: number, y0: number, y1: number, u0: number, tw: number, th: number): THREE.BufferGeometry {
  const x1 = x0 + w;
  const z1 = z0 + d;
  const faces: [number, number, number, number, number, number][] = [
    // ax, az, bx, bz, nx, nz : a is the left edge seen from outside
    [x1, z0, x0, z0, 0, -1],
    [x1, z1, x1, z0, 1, 0],
    [x0, z1, x1, z1, 0, 1],
    [x0, z0, x0, z1, -1, 0],
  ];
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  let u = u0;
  for (const [ax, az, bx, bz, nx, nz] of faces) {
    const len = Math.hypot(bx - ax, bz - az);
    const ua = u / tw;
    const ub = (u + len) / tw;
    const va = 0;
    const vb = (y1 - y0) / th;
    const quad: [number, number, number, number, number][] = [
      [ax, y0, az, ua, va],
      [bx, y0, bz, ub, va],
      [bx, y1, bz, ub, vb],
      [ax, y1, az, ua, vb],
    ];
    // check winding against the outward normal
    const e1 = [bx - ax, 0, bz - az];
    const e2 = [0, y1 - y0, 0];
    const cx = e1[1]! * e2[2]! - e1[2]! * e2[1]!;
    const cz = e1[0]! * e2[1]! - e1[1]! * e2[0]!;
    const order = cx * nx + cz * nz >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of order) {
      const q = quad[i]!;
      pos.push(q[0], q[1], q[2]);
      nor.push(nx, 0, nz);
      uv.push(q[3], q[4]);
    }
    u += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** A soft light shaft: bright where you look across it, fading at the edges and toward its far end. */
function softBeamMat(color: THREE.Color, strength: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { col: { value: color }, strength: { value: strength } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 col; uniform float strength; varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ float face = abs(dot(normalize(vN), normalize(vV)));
        float a = strength * pow(face, 2.5) * (1.0 - smoothstep(0.35, 1.0, vY)) * smoothstep(0.0, 0.04, vY);
        gl_FragColor = vec4(col * a, 1.0); }`,
  });
}

function boxAt(cx: number, cy: number, cz: number, w: number, h: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(cx, cy, cz).toNonIndexed();
}

function textTexture(text: string, fg: string, bg: string, w = 512, h = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 5;
  g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = fg;
  g.font = `700 ${Math.floor(h * 0.46)}px Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Road paint that has been driven over for years: speckled, scuffed, with gaps. */
function wornPaint(): THREE.CanvasTexture {
  const r = rand(4242);
  const [c, g] = canvas2d(128, 256);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 2600; i++) {
    const v = Math.floor(r() * 120);
    g.fillStyle = `rgba(${v},${v},${v},${0.15 + r() * 0.5})`;
    g.fillRect(r() * 128, r() * 256, 1 + r() * 3, 1 + r() * 3);
  }
  for (let i = 0; i < 14; i++) {
    // tyre scuffs and missing chunks
    g.fillStyle = `rgba(0,0,0,${0.35 + r() * 0.5})`;
    g.beginPath();
    g.ellipse(r() * 128, r() * 256, 6 + r() * 26, 3 + r() * 14, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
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

/** Wet asphalt: blotchy roughness so puddles mirror the lights and dry patches do not. */
function puddleTexture(r: () => number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgb(175,175,175)';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) {
    const x = r() * 256;
    const y = r() * 256;
    const rad = 8 + r() * 40;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, 'rgba(70,70,70,0.8)');
    grd.addColorStop(1, 'rgba(70,70,70,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 3000; i++) {
    const v = 100 + Math.floor(r() * 120);
    g.fillStyle = `rgba(${v},${v},${v},0.25)`;
    g.fillRect(r() * 256, r() * 256, 1.5, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(36, 36);
  return t;
}

/** z, half-width, bottom y, top y, squareness: one cross-section of a car body, front = +z */
type Station = [number, number, number, number, number];

/**
 * A smooth car body lofted through rounded cross-sections, so the sides curve
 * and the cabin tucks in like a real car instead of a flat cut-out.
 * Colours are per vertex (one shared paint material for every car).
 */
function loft(st: Station[], col: (x: number, y: number, z: number) => THREE.Color, seg = 28): THREE.BufferGeometry {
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
function colBox(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  g.deleteAttribute('uv');
  const n = g.attributes.position!.count;
  const c: number[] = [];
  for (let i = 0; i < n; i++) c.push(color.r, color.g, color.b);
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

function tinted(g: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  const n = g.attributes.position!.count;
  const c: number[] = [];
  for (let i = 0; i < n; i++) c.push(color.r, color.g, color.b);
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

type Kind = 'player' | 'cop' | 'civ';
type CarSpec = { body: Station[]; cabin: Station[]; roof: [number, number]; wheelZ: [number, number]; head: [number, number]; tail: [number, number]; wheelR?: number };
/** the hero car: our own wide, low supercar (inspired by racing-game stances, not any real model) */
const SPORT: CarSpec = {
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
const SEDAN: CarSpec = {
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

const MUSCLE: CarSpec = {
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
const HATCH: CarSpec = {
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
const SUV: CarSpec = {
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
const SHAPES: Record<CarShape, CarSpec> = { sedan: SEDAN, muscle: MUSCLE, hatch: HATCH, suv: SUV, taxi: SEDAN };

/** cabin stations between two z values, resampled, as a thin paint shell over the glass */
function roofOf(cabin: Station[], z0: number, z1: number): Station[] {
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

const geoCache = new Map<string, { paint: THREE.BufferGeometry; glass: THREE.BufferGeometry; wheel: THREE.BufferGeometry; trim: THREE.BufferGeometry; head: THREE.BufferGeometry; tail: THREE.BufferGeometry }>();

export interface CarMesh {
  group: THREE.Group;
  red?: THREE.MeshBasicMaterial;
  blue?: THREE.MeshBasicMaterial;
  brake: THREE.MeshBasicMaterial;
  wheels: THREE.Object3D[];
  flame?: THREE.Mesh;
  /** visible crash damage, once its model is in */
  dmg?: CarDamage;
}

const GRADE = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    time: { value: 0 },
    flash: { value: 0 },
    sat: { value: 0.85 },
    hc: { value: 0 },
    letterbox: { value: 0 },
    aberr: { value: 0.0012 },
    grain: { value: 0.035 },
    fade: { value: 0 },
    red: { value: 0 },
    aspect: { value: 1.7 },
    blur: { value: 0 },
    /** 0 on the cheaper tiers: skips the 14-tap light streaks and the colour fringe */
    rich: { value: 1 },
    /** the grade does the tone mapping itself (it used to be a separate full-screen pass) */
    exposure: { value: 1.45 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float time, flash, sat, hc, letterbox, aberr, grain, fade, red, aspect, blur, rich, exposure;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + time*7.0) * 43758.5453); }
    // three.js ACES filmic + sRGB, the same maths its OutputPass ran as a pass of its own
    vec3 dhFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
    vec3 dhDisplay(vec3 c){
      const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      c = clamp(outM * dhFit(inM * (c * exposure / 0.6)), 0.0, 1.0);
      return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
    }
    // a cheap one-channel version, only to find the brightest pixels for the streaks
    float dhDisplay1(float x){ x *= exposure / 0.6; float t = clamp((x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081), 0.0, 1.0); return pow(t, 0.41666) * 1.055 - 0.055; }
    void main(){
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec2 off = d * aberr * (0.4 + r2 * 3.0);
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (rich > 0.5) c = vec3(texture2D(tDiffuse, vUv + off).r, c.g, texture2D(tDiffuse, vUv - off).b);
      // radial speed blur, strongest at the edges (racing-game rush)
      if (blur > 0.01) {
        vec3 acc = c;
        float edge = smoothstep(0.05, 0.6, length(d * vec2(aspect, 1.0)));
        for (int i = 1; i <= 8; i++) {
          acc += texture2D(tDiffuse, vUv - d * float(i) * 0.012 * blur * edge).rgb;
        }
        c = acc / 9.0;
      }
      c = dhDisplay(c);
      // anamorphic streaks from the brightest pixels
      vec3 streak = vec3(0.0);
      if (rich > 0.5) for (int i = 1; i <= 7; i++) {
        float o = float(i * i) * 0.0044;
        float a = dhDisplay1(dot(texture2D(tDiffuse, vUv + vec2(o, 0.0)).rgb, vec3(0.3333)));
        float b = dhDisplay1(dot(texture2D(tDiffuse, vUv - vec2(o, 0.0)).rgb, vec3(0.3333)));
        vec3 br = vec3(max(a - 0.82, 0.0) + max(b - 0.82, 0.0));
        streak += br * (1.0 - float(i) / 8.0) * 2.0;
      }
      c += dot(streak, vec3(0.33)) * vec3(0.35, 0.62, 1.0) * 0.08;
      // bleach bypass: overlay the image with its own luminance
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 lum = vec3(l);
      vec3 ov = mix(2.0 * c * lum, 1.0 - 2.0 * (1.0 - c) * (1.0 - lum), step(0.5, lum));
      c = mix(c, ov, 0.2);
      // split toning: teal shadows, warm highlights
      l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c += vec3(-0.025, 0.012, 0.05) * (1.0 - smoothstep(0.0, 0.5, l));
      c += vec3(0.035, 0.018, -0.015) * smoothstep(0.5, 1.0, l);
      // contrast curve with crushed blacks
      c = clamp(c, 0.0, 1.0);
      c = smoothstep(0.012, 1.0, c) * 0.55 + c * 0.45;
      c = pow(c, vec3(1.1));
      // desaturate (lower when busted)
      l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float beacon = smoothstep(0.08, 0.3, c.r - max(c.g, c.b));
      c = mix(vec3(l), c, mix(sat, 1.15, beacon));
      // high contrast: the city goes grey and dim so the bold markers on top stand out (police lights stay red)
      c = mix(c, vec3(l) * 0.62, hc * 0.9 * (1.0 - beacon));
      c = mix(c, vec3(l, l * 0.25, l * 0.2) * 1.4, red);
      c += flash * (0.25 + l) * vec3(0.75, 0.82, 1.0);
      vec2 vd = d * vec2(aspect / 1.6, 1.0);
      c *= 1.0 - smoothstep(0.3, 1.0, length(vd)) * 0.55;
      c += (hash(vUv * vec2(1920.0, 1080.0)) - 0.5) * grain;
      c = mix(c, vec3(0.0), fade);
      // letterbox to 2.39:1
      float bar = letterbox * max(0.0, 0.5 - (1.0 / 2.39) * aspect * 0.5);
      if (vUv.y < bar || vUv.y > 1.0 - bar) c = vec3(0.0);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export class HeatScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = (() => {
    const c = new THREE.PerspectiveCamera(60, 1, 0.5, 1800);
    c.layers.enable(NO_MIRROR);
    return c;
  })();
  private composer: EffectComposer;
  private reflector!: Reflector;
  /** reflection resolution, as a fraction of the screen */
  private reflScale = 0.4;
  /** objects hidden from the mirror (fake streaks, decals on the road) */
  readonly reflectHide: THREE.Object3D[] = [];
  /** cheap stand-ins drawn only in the mirror pass (baked pictures of every building) */
  private readonly reflectShow: THREE.Object3D[] = [];
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private scale = 1;
  /** where on the quality ladder we are (see TIERS) */
  private tier = 0;
  private reflStrength: { value: number } | null = null;
  /** the hero's tail lamp in view space, for the road shader */
  private tailView = { value: new THREE.Vector3(0, -999, 0) };
  private tailTmp = new THREE.Vector3();
  private lodT = 0;
  /** photosensitivity: slow police strobes, no lightning or impact flashes */
  calmLights = false;
  /** light-bar changes per second (8 is a real bar; calm is 1.5) */
  get strobe(): number {
    return this.calmLights ? 1.5 : 8;
  }
  /** motion comfort: no film grain */
  /** accessibility: grey, dimmer city under the HUD's bold markers */
  setContrast(on: boolean) {
    this.grade.uniforms.hc!.value = on ? 1 : 0;
  }
  setCalmMotion(on: boolean) {
    this.grade.uniforms.grain!.value = on ? 0 : 0.035;
    this.grade.uniforms.aberr!.value = on ? 0 : 0.0012;
  }
  readonly player: CarMesh;
  readonly headlight: THREE.SpotLight;
  private copMeshes: CarMesh[] = [];
  private chase: CarMesh[] = [];
  private civs: CarMesh[] = [];
  private copLights: THREE.PointLight[] = [];
  private roadblocks: THREE.Group[] = [];
  private barriers: THREE.Mesh[] = [];
  private bank: THREE.Group;
  private exitBeams: THREE.Mesh[] = [];
  private rain: THREE.Mesh;
  private rainMat: THREE.ShaderMaterial;
  private sparks: THREE.Points;
  private sparkPos: Float32Array;
  private sparkCol: Float32Array;
  private sparkVel: Float32Array;
  private sparkLife: Float32Array;
  private sparkNext = 0;
  private smoke: THREE.Points;
  private smokePos: Float32Array;
  private smokeCol: Float32Array;
  private smokeLife: Float32Array;
  private soot: THREE.Points;
  private sootPos: Float32Array;
  private sootCol: Float32Array;
  private sootLife: Float32Array;
  private sootAge: Float32Array;
  private sootMat: THREE.ShaderMaterial;
  private sootNext = 0;
  private debris: THREE.InstancedMesh;
  private debrisSt: { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; s: THREE.Vector3; life: number }[];
  private debrisNext = 0;
  private dentAt = new WeakMap<CarMesh, number>();
  private dentedCivs: CarMesh[] = [];
  private smokeNext = 0;
  private skids: THREE.InstancedMesh;
  private skidNext = 0;
  private glow = glowTexture();
  private time = 0;
  private arrow: THREE.Mesh;
  private sky: THREE.ShaderMaterial;
  private moon: THREE.DirectionalLight;
  private heli: THREE.Group;
  private rotor: THREE.Group;
  private heliSpot: THREE.SpotLight;
  private heliCone: THREE.Mesh;
  private heliPool: THREE.Mesh;
  private heliNav: THREE.MeshBasicMaterial[] = [];
  private rings: { m: THREE.Mesh; t: number; dur: number; r: number }[] = [];
  private bolt = 6;
  private flashT = 0;
  /** called with a delay (s) when lightning strikes, for thunder */
  onThunder: ((delay: number, power: number) => void) | null = null;
  // grade controls (eased toward)
  letterbox = 0;
  sat = 0.85;
  red = 0;
  fade = 0;
  blur = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.45;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const sc = this.scene;
    sc.background = new THREE.Color(0x07090c);
    sc.fog = new THREE.FogExp2(0x161c24, 0.0058);
    this.sky = this.buildSky();
    this.buildEnv();

    sc.add(new THREE.HemisphereLight(0x5a6e88, 0x14100c, 0.95));
    this.moon = new THREE.DirectionalLight(0xb8ccff, 0.15);
    this.moon.position.set(-200, 300, -100);
    sc.add(this.moon);

    this.buildGround();
    this.buildCity();
    this.buildLamps();
    this.buildIntersections();
    this.buildTrees();
    this.buildExits();
    this.buildReflections();

    this.player = this.makeCar(0x8a0f1c, 'player');
    sc.add(this.player.group);
    void this.loadHero();
    void this.loadTraffic();
    void this.loadRealBuildings();
    void this.loadKit();
    // neon underglow: a soft pool of light on the road under the car
    const under = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 6.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.glow, color: new THREE.Color(0x2a9dff).multiplyScalar(0.55), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    under.position.y = 0.07;
    noMirror(under);
    this.player.group.add(under);
    const tube = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4ab4ff).multiplyScalar(1.3) });
    for (const sx of [-0.9, 0.9]) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 3.4), tube);
      t.position.set(sx, 0.22, 0);
      this.player.group.add(t);
    }

    this.headlight = new THREE.SpotLight(0xfff0d8, 130, 120, 0.42, 0.75, 1.0);
    this.headlight.position.set(0, 0.9, 2.0);
    this.headlight.target.position.set(0, 0, 24);
    this.player.group.add(this.headlight, this.headlight.target);
    // The tail light's red shine on the wet road is lit in the road shader only
    // (see buildGround): as a scene light, every building pixel paid for a 7 m lamp.

    const ag = new THREE.ConeGeometry(0.26, 0.8, 3);
    ag.rotateX(Math.PI / 2);
    this.arrow = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: 0xffe2b0, transparent: true, opacity: 0.55 }));
    sc.add(this.arrow);

    // one light for the police bar, switching red/blue with it (two lights cost every lit pixel twice)
    {
      const l = new THREE.PointLight(0xff1a2a, 0, 40, 1.6);
      sc.add(l);
      this.copLights.push(l);
    }

    this.bank = this.buildBank();
    sc.add(this.bank);

    const h = this.buildHeli();
    this.heli = h.g;
    this.rotor = h.rotor;
    this.heliSpot = new THREE.SpotLight(0xe8f0ff, 1600, 160, 0.16, 0.5, 1.2);
    this.heliSpot.position.set(0, -1.2, 0.6);
    this.heli.add(this.heliSpot);
    sc.add(this.heliSpot.target);
    const coneGeo = new THREE.CylinderGeometry(0.15, 1, 1, 28, 1, true);
    coneGeo.translate(0, -0.5, 0);
    // volumetric beam: soft at the edges, fading out toward the ground, so it never shows a hard rim
    this.heliCone = new THREE.Mesh(
      coneGeo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { strength: { value: 0.12 } },
        vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
          void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform float strength; varying vec3 vN; varying vec3 vV; varying float vY;
          void main(){ float rim = 1.0 - abs(dot(normalize(vN), normalize(vV))); float a = strength * pow(1.0 - rim, 2.0) * smoothstep(0.15, 0.85, vY);
            gl_FragColor = vec4(vec3(0.82, 0.88, 1.0) * a, 1.0); }`,
      }),
    );
    sc.add(this.heliCone);
    const pg = new THREE.PlaneGeometry(1, 1);
    pg.rotateX(-Math.PI / 2);
    this.heliPool = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: this.glow, color: 0x9fb4d8, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
    noMirror(this.heliPool);
    sc.add(this.heliPool);
    sc.add(this.heli);
    this.setHeli(false, 0, 0, 0, 0);

    // rain: soft camera-facing streaks animated on the GPU, fading toward the
    // tips and with distance, so it reads as falling water, not scratches
    const N = 9000;
    const rq = new THREE.PlaneGeometry(1, 1);
    rq.translate(0, 0.5, 0);
    const rg = new THREE.InstancedBufferGeometry();
    rg.index = rq.index;
    rg.setAttribute('position', rq.getAttribute('position'));
    rg.setAttribute('uv', rq.getAttribute('uv'));
    const seeds = new Float32Array(N * 4);
    for (let i = 0; i < N * 4; i++) seeds[i] = Math.random();
    rg.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
    rg.instanceCount = N;
    this.rainMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, cam: { value: new THREE.Vector3() }, flash: { value: 0 } },
      vertexShader: `attribute vec4 seed; uniform float time, flash; uniform vec3 cam; varying vec2 vUv; varying float vA;
        void main(){
          const float B = 64.0; const float H = 36.0;
          float speed = 24.0 + seed.w * 10.0;
          vec3 c = vec3(seed.x * B, 0.0, seed.z * B);
          c.xz = cam.xz + mod(c.xz - cam.xz + time * vec2(2.2, 0.6), B) - B * 0.5;
          c.y = cam.y - 8.0 + mod(seed.y * H - time * speed, H);
          vec3 dir = normalize(vec3(0.09, -1.0, 0.025));
          float len = 0.55 + seed.w * 0.6;
          vec3 toCam = normalize(cam - c);
          vec3 side = normalize(cross(dir, toCam));
          float d = distance(cam, c);
          float w = 0.016 + d * 0.0012;
          vec3 p = c + side * position.x * w - dir * position.y * len;
          vUv = uv;
          vA = smoothstep(2.5, 7.0, d) * (1.0 - smoothstep(18.0, 34.0, d)) * (0.55 + seed.w * 0.45) * (1.0 + flash * 3.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `varying vec2 vUv; varying float vA;
        void main(){
          float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
          float along = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
          float a = across * across * along * vA * 0.42;
          gl_FragColor = vec4(vec3(0.62, 0.7, 0.82) * a, 1.0);
        }`,
    });
    this.rain = new THREE.Mesh(rg, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 5;
    noMirror(this.rain);
    sc.add(this.rain);

    const M = 500;
    this.sparkPos = new Float32Array(M * 3).fill(-999);
    this.sparkCol = new Float32Array(M * 3);
    this.sparkVel = new Float32Array(M * 3);
    this.sparkLife = new Float32Array(M);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(this.sparkCol, 3));
    this.sparks = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.45, map: this.glow, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sparks.frustumCulled = false;
    noMirror(this.sparks);
    sc.add(this.sparks);

    const SM = 260;
    this.smokePos = new Float32Array(SM * 3).fill(-999);
    this.smokeCol = new Float32Array(SM * 3);
    this.smokeLife = new Float32Array(SM);
    const smg = new THREE.BufferGeometry();
    smg.setAttribute('position', new THREE.BufferAttribute(this.smokePos, 3));
    smg.setAttribute('color', new THREE.BufferAttribute(this.smokeCol, 3));
    this.smoke = new THREE.Points(smg, new THREE.PointsMaterial({ size: 5, map: this.glow, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.smoke.frustumCulled = false;
    noMirror(this.smoke);
    sc.add(this.smoke);

    // dark engine smoke: normal blending so it can be black, alpha per puff
    const SO = 160;
    this.sootPos = new Float32Array(SO * 3).fill(-999);
    this.sootCol = new Float32Array(SO * 4);
    this.sootLife = new Float32Array(SO);
    const sog = new THREE.BufferGeometry();
    sog.setAttribute('position', new THREE.BufferAttribute(this.sootPos, 3));
    sog.setAttribute('color', new THREE.BufferAttribute(this.sootCol, 4));
    this.sootAge = new Float32Array(SO);
    sog.setAttribute('age', new THREE.BufferAttribute(this.sootAge, 1));
    this.sootMat = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 500 } },
      vertexShader: /* glsl */ `
        attribute vec4 color; attribute float age; uniform float scale;
        varying vec4 vC; varying float vAge;
        void main() {
          vC = color; vAge = age;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          // a puff leaves the bonnet small and swells as it climbs
          gl_PointSize = (1.2 + age * 3.4) * scale / max(0.5, -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vC; varying float vAge;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d) * 2.0;
          // lumpy edge so puffs read as smoke, not discs
          float a = atan(d.y, d.x);
          float edge = 0.78 + 0.12 * sin(a * 5.0 + vAge * 3.0) + 0.08 * sin(a * 9.0 - vAge * 5.0);
          float m = 1.0 - smoothstep(edge * 0.45, edge, r);
          gl_FragColor = vec4(vC.rgb * (0.85 + 0.3 * (1.0 - r)), vC.a * m);
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.soot = new THREE.Points(sog, this.sootMat);
    this.soot.frustumCulled = false;
    noMirror(this.soot);
    sc.add(this.soot);

    // debris: bits of bumper, trim and glass that come off in a hard crash
    const DB = 120;
    this.debris = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.35, envMapIntensity: 1.6 }), DB);
    this.debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debris.frustumCulled = false;
    const z0 = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < DB; i++) {
      this.debris.setMatrixAt(i, z0);
      this.debris.setColorAt(i, new THREE.Color(0));
    }
    this.debrisSt = Array.from({ length: DB }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: new THREE.Vector3(), life: 0 }));
    sc.add(this.debris);

    const sk = new THREE.PlaneGeometry(0.32, 1);
    sk.rotateX(-Math.PI / 2);
    this.skids = new THREE.InstancedMesh(
      sk,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      900,
    );
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < 900; i++) this.skids.setMatrixAt(i, zero);
    this.skids.frustumCulled = false;
    noMirror(this.skids);
    sc.add(this.skids);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(sc, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.22, 0.9);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
    this.resize();
  }

  // ------------------------------------------------------------------ build
  private buildSky(): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { time: { value: 0 }, flash: { value: 0 } },
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `varying vec3 vP; uniform float time, flash;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a*noise(p); p *= 2.03; a *= 0.5; } return v; }
        void main(){
          vec3 d = normalize(vP); float h = d.y;
          vec3 c = mix(vec3(0.05,0.055,0.065), vec3(0.012,0.014,0.02), smoothstep(0.0, 0.5, h));
          c += vec3(0.42,0.2,0.07) * exp(-abs(h - 0.07) * 9.0) * 0.55;
          if (h > 0.0) {
            vec2 uv = d.xz / (h + 0.1) * 0.8 + vec2(time * 0.012, time * 0.005);
            float a = fbm(uv);
            float b = fbm(uv * 2.4 + 7.0);
            float cl = smoothstep(0.32, 0.8, a * 0.7 + b * 0.45);
            vec3 under = mix(vec3(0.3,0.15,0.06), vec3(0.06,0.07,0.085), smoothstep(0.0, 0.4, h));
            c = mix(c, under * (0.5 + 0.7 * b), cl * 0.92);
            c += flash * vec3(0.6,0.68,0.85) * (0.25 + cl * 1.4) * (0.5 + b);
          }
          // melt into the haze at the horizon so the sea edge never shows a seam
          vec3 haze = vec3(0.008, 0.011, 0.016);
          c = mix(haze, c, smoothstep(-0.02, 0.09, h));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(1400, 32, 16), mat));
    return mat;
  }

  private buildEnv() {
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x07080a);
    const add = (color: number, x: number, y: number, z: number, w: number, h: number, k = 2.5) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    add(0xff9a40, 10, 2, 0, 4, 5);
    add(0xcfe0ff, -10, 3, 3, 5, 3);
    add(0xd01030, 0, 2, 10, 4, 1.5);
    add(0xff8a30, 2, 1, -10, 8, 2);
    add(0x2a3442, 0, 10, 0, 14, 14, 1);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(env, 0.02).texture;
    this.scene.environmentIntensity = 0.6;
    pm.dispose();
    // then swap in a real night-city light probe (CC0 photo) for reflections in paint and glass
    new HDRLoader().load(
      TEX + 'potsdamer_platz_1k.hdr',
      (hdr) => {
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        const gen = new THREE.PMREMGenerator(this.renderer);
        const old = this.scene.environment;
        this.scene.environment = gen.fromEquirectangular(hdr).texture;
        this.scene.environmentIntensity = 0.28;
        hdr.dispose();
        gen.dispose();
        old?.dispose();
      },
      undefined,
      () => {},
    );
  }

  private buildGround() {
    const r = rand(3);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: 0x030507, roughness: 0.06, metalness: 0.9 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -2.5;
    this.scene.add(sea);
    // real scanned asphalt, with blotchy wet patches that mirror the lights
    const asphalt = new THREE.MeshStandardMaterial({
      color: 0x8a8c92,
      map: photo('asphalt_02_diff_1k.jpg', true, 80),
      normalMap: photo('asphalt_02_nor_gl_1k.jpg', false, 80),
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.8,
      roughnessMap: puddleTexture(r),
      metalness: 0.2,
      envMapIntensity: 0.8,
    });
    const landGeo = new THREE.PlaneGeometry(SIZE + 60, SIZE + 30);
    const land = new THREE.Mesh(landGeo, asphalt);
    land.rotation.x = -Math.PI / 2;
    land.position.set(SIZE / 2, 0, SIZE / 2);
    this.scene.add(land);

    // Real wet-road reflections: the scene is rendered again from a mirrored
    // camera (at reduced resolution) and blended into the asphalt: sharp in
    // puddles, blurred on dry patches, stronger at grazing angles.
    const k = this.reflScale;
    const refl = new Reflector(landGeo, { textureWidth: Math.max(2, Math.round(innerWidth * k)), textureHeight: Math.max(2, Math.round(innerHeight * k)), clipBias: 0.003, multisample: 0 });
    refl.rotation.x = -Math.PI / 2;
    refl.position.copy(land.position);
    refl.renderOrder = -100; // render the mirror before the road samples it
    const rm = refl.material as THREE.ShaderMaterial;
    rm.colorWrite = false;
    rm.depthWrite = false;
    const run = refl.onBeforeRender.bind(refl);
    refl.onBeforeRender = (...a: Parameters<THREE.Object3D['onBeforeRender']>) => {
      // the road must not draw into the texture it reads from
      // The mirror is blurred and seen at a glancing angle: it skips ground decals and
      // full-detail buildings (layer 1) and draws baked stand-ins instead (layer 2).
      const rc = refl.getReflectionCamera(a[2] as THREE.Camera);
      rc.layers.mask = (1 << 0) | (1 << MIRROR_ONLY);
      land.visible = false;
      this.reflectHide.forEach((o) => (o.visible = false));
      run(...a);
      land.visible = true;
      this.reflectHide.forEach((o) => (o.visible = true));
    };
    this.scene.add(refl);
    this.reflector = refl;
    const reflUniforms = { reflMap: { value: refl.getRenderTarget().texture }, reflMatrix: rm.uniforms.textureMatrix!, reflStrength: { value: 1.0 }, tailView: this.tailView, tailCol: { value: new THREE.Color(0xff1020).multiplyScalar(3) } };
    this.reflStrength = reflUniforms.reflStrength;
    asphalt.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, reflUniforms);
      sh.vertexShader = 'uniform mat4 reflMatrix;\nvarying vec4 vReflUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vReflUv = reflMatrix * vec4(position, 1.0);');
      sh.fragmentShader = 'uniform sampler2D reflMap;\nuniform float reflStrength;\nuniform vec3 tailView, tailCol;\nvarying vec4 vReflUv;\n' + sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          // the hero's tail light, on the road only (same maths as a three.js point light)
          vec3 lv = tailView - geometryPosition;
          float ld = length(lv);
          if (ld < 7.0) {
            vec3 ldir = lv / ld;
            vec3 irr = saturate(dot(normal, ldir)) * tailCol * getDistanceAttenuation(ld, 7.0, 2.0);
            outgoingLight += irr * (BRDF_Lambert(material.diffuseColor) + BRDF_GGX(ldir, geometryViewDir, normal, material));
          }
        }
        if (reflStrength > 0.0) {
          vec2 ruv = vReflUv.xy / vReflUv.w + normal.xy * 0.035;
          float wet = 1.0 - smoothstep(0.18, 0.75, roughnessFactor);
          float spread = mix(0.012, 0.0025, wet);
          vec3 rc = texture2D(reflMap, ruv).rgb * 0.36;
          rc += texture2D(reflMap, ruv + vec2(spread, 0.0)).rgb * 0.16;
          rc += texture2D(reflMap, ruv - vec2(spread, 0.0)).rgb * 0.16;
          rc += texture2D(reflMap, ruv + vec2(0.0, spread * 2.5)).rgb * 0.16;
          rc += texture2D(reflMap, ruv - vec2(0.0, spread * 2.5)).rgb * 0.16;
          float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
          float amt = clamp(fres * mix(0.22, 1.0, wet) * reflStrength, 0.0, 0.9);
          outgoingLight = outgoingLight * (1.0 - amt * 0.5) + rc * amt;
        }
        #include <opaque_fragment>`,
      );
    };
    asphalt.customProgramCacheKey = () => 'asphalt-refl';
    const ew = new THREE.Mesh(new THREE.PlaneGeometry(SIZE + 400, SIZE - 80), new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: 0.7, metalness: 0.2 }));
    ew.rotation.x = -Math.PI / 2;
    ew.position.set(SIZE / 2, -0.05, SIZE / 2 + 20);
    this.scene.add(ew);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.8 });
    for (const z of [-HALF - 8, SIZE + HALF + 8]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(SIZE + 60, 3, 2), wallMat);
      w.position.set(SIZE / 2, -1, z);
      this.scene.add(w);
    }
    const dash = new THREE.PlaneGeometry(0.25, 3);
    dash.rotateX(-Math.PI / 2);
    const wornD = wornPaint();
    const dashMat = new THREE.MeshStandardMaterial({ color: 0x7a6a38, map: wornD, alphaMap: wornD, transparent: true, depthWrite: false, roughness: 0.65 });
    const count = (G + 1) * G * 6 * 2;
    const inst = new THREE.InstancedMesh(dash, dashMat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    const one = new THREE.Vector3(1, 1, 1);
    let n = 0;
    for (let l = 0; l <= G; l++)
      for (let b = 0; b < G; b++)
        for (let k = 0; k < 5; k++) {
          const t = b * S + HALF + 5 + k * 5.8;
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
    const styleList: FacadeStyle[] = ['glass', 'glass', 'office', 'office', 'concrete', 'brick'];
    const facades = styleList.map((s) => {
      const f = facade(r, s);
      const mat = new THREE.MeshStandardMaterial({
        map: f.map,
        emissiveMap: f.emissive,
        emissive: 0xffffff,
        color: 0x9a9a9a,
        emissiveIntensity: 0.42,
        roughnessMap: f.rough,
        roughness: 1,
        metalness: s === 'glass' ? 0.45 : 0.05,
        envMapIntensity: s === 'glass' ? 1.6 : 0.5,
      });
      const w = WALL_PHOTO[s];
      const repeat = w ? TILE / w.metres : 1;
      const wallMap = w ? photo(`${w.file}_diff_1k.jpg`, true, 1) : null;
      if (w) mat.normalMap = photo(`${w.file}_nor_gl_1k.jpg`, false, repeat);
      mat.onBeforeCompile = (sh) => {
        // INTERIOR MAPPING: every window looks into a real 3D room (back wall, floor, ceiling,
        // side walls) that shifts with perspective as you drive past. Rooms are 4 m x 4 m like
        // the painted window grid, and 3-6 m deep. Silhouettes and blinds stay at the glass.
        sh.uniforms.roomW = { value: 4 };
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNor;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNor = normalize(mat3(modelMatrix) * objectNormal);');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNor; uniform float roomW;')
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
            {
              float rgh = texture2D( roughnessMap, vRoughnessMapUv ).g;
              float win = 1.0 - smoothstep( 0.12, 0.3, rgh );
              if ( win > 0.01 ) {
                vec3 Nw = normalize( vec3( vWNor.x, 0.0, vWNor.z ) );
                vec3 Uw = vec3( 0.0, 1.0, 0.0 );
                vec3 Tw = normalize( cross( Uw, Nw ) );
                vec3 V = normalize( vWPos - cameraPosition );
                vec3 d = vec3( dot( V, Tw ), dot( V, Uw ), max( -dot( V, Nw ), 0.02 ) );
                vec2 mm = vMapUv * ${TILE.toFixed(1)};
                vec2 cell = floor( vec2( mm.x / roomW, mm.y / 4.0 ) );
                float hsh = fract( sin( dot( cell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
                vec3 p = vec3( fract( mm.x / roomW ), fract( mm.y / 4.0 ), 0.0 );
                vec3 dd = vec3( d.x / roomW, d.y / 4.0, d.z / ( 3.0 + hsh * 3.0 ) );
                float sx = abs( dd.x ) < 1e-4 ? 1e-4 : dd.x;
                float sy = abs( dd.y ) < 1e-4 ? 1e-4 : dd.y;
                float tx = ( step( 0.0, sx ) - p.x ) / sx;
                float ty = ( step( 0.0, sy ) - p.y ) / sy;
                float tz = 1.0 / dd.z;
                float t = min( min( tx, ty ), tz );
                vec3 hp = p + dd * t;
                float sh2;
                if ( t == tz ) {
                  // back wall: brighter near the ceiling light, a dark skirting at the floor
                  sh2 = 0.75 + 0.25 * hp.y - 0.35 * step( hp.y, 0.08 );
                } else if ( t == ty ) {
                  if ( sy > 0.0 ) {
                    // ceiling with a light panel in the middle of the room
                    vec2 c = vec2( hp.x - 0.5, hp.z - 0.45 );
                    sh2 = 0.7 + 1.6 * smoothstep( 0.22, 0.05, length( c * vec2( 1.0, 1.6 ) ) );
                  } else {
                    // floor, darker toward the back
                    sh2 = 0.32 - 0.12 * hp.z;
                  }
                } else {
                  // side walls
                  sh2 = 0.5 + 0.2 * hp.y - 0.2 * hp.z;
                }
                sh2 *= 1.0 - 0.35 * hp.z;
                vec3 tint = mix( vec3( 1.0 ), vec3( 1.0 + hsh * 0.15, 1.0, 1.0 - hsh * 0.12 ), 0.8 );
                vec3 room = totalEmissiveRadiance * sh2 * tint * 1.25;
                // unlit rooms still show a faint shape from the street glow
                room += vec3( 0.006, 0.007, 0.009 ) * sh2;
                totalEmissiveRadiance = mix( totalEmissiveRadiance, room, win );
              }
            }`,
          );
        if (!w) return;
        sh.uniforms.wallMap = { value: wallMap };
        sh.uniforms.wallRepeat = { value: repeat };
        sh.uniforms.wallTint = { value: w.tint };
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform sampler2D wallMap; uniform float wallRepeat; uniform float wallTint; float winMask = 1.0; vec3 wallColG = vec3(0.0);')
            .replace(
              '#include <map_fragment>',
              `#ifdef USE_MAP
                vec4 sampledDiffuseColor = texture2D( map, vMapUv );
                winMask = sampledDiffuseColor.a;
                vec3 wallCol = texture2D( wallMap, vMapUv * wallRepeat ).rgb * wallTint;
                wallColG = wallCol;
                diffuseColor.rgb *= mix( wallCol, sampledDiffuseColor.rgb, sampledDiffuseColor.a );
              #endif`,
            )
            .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize( mix( normal, nonPerturbedNormal, winMask ) );')
            // warm street light bouncing up the wall, fading with height (uv.y is in 32 m tiles above the shops)
            .replace(
              '#include <emissivemap_fragment>',
              '#include <emissivemap_fragment>\ntotalEmissiveRadiance += (1.0 - winMask) * wallColG * (0.05 + 0.32 * exp(-vMapUv.y * 32.0 / 9.0)) * vec3(1.0, 0.72, 0.48);',
            );
      };
      mat.customProgramCacheKey = () => `wall-${s}`;
      return mat;
    });
    const shop = shopfronts(r);
    const signMat = new THREE.MeshBasicMaterial({ map: signAtlas(rand(31)), color: new THREE.Color(1.35, 1.35, 1.35) });
    const flushSigns = () => {
      for (const g of this.kitSigns) put(signMat, signGeo(g.x, g.y, g.z, g.nx, g.nz, g.w, g.h, g.i, g.blade));
      this.kitSigns.length = 0;
    };
    const shopMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, map: shop.map, emissiveMap: shop.emissive, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.35, metalness: 0.1 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x202126, roughness: 0.75, metalness: 0.3 });
    const clutter = new THREE.MeshStandardMaterial({ color: 0x34363c, roughness: 0.6, metalness: 0.5 });
    const kerb = new THREE.MeshStandardMaterial({ color: 0x1c1d21, roughness: 0.6, metalness: 0.2 });
    const neonMats = NEON.map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.8) }));
    const crownMats = [new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd8e6ff).multiplyScalar(1.6) }), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc47a).multiplyScalar(1.6) })];
    const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2020).multiplyScalar(3) });
    const dr = rand(99);
    const slab = new THREE.MeshStandardMaterial({ color: 0x4a4844, roughness: 0.85 });
    // pale dressed stone for ledges, columns and cornices on old buildings
    const stone = new THREE.MeshStandardMaterial({ color: 0xa49c8c, roughness: 0.9, metalness: 0 });
    const rail = new THREE.MeshStandardMaterial({ color: 0x1a232b, roughness: 0.15, metalness: 0.6 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x18191c, roughness: 0.5, metalness: 0.7 });
    const acMat = new THREE.MeshStandardMaterial({ color: 0x8a8c8e, roughness: 0.6, metalness: 0.4 });
    const adMat = new THREE.MeshBasicMaterial({ map: adsTexture(), color: new THREE.Color(1.25, 1.25, 1.25) });
    const shelterGlass = new THREE.MeshStandardMaterial({ color: 0x24303a, roughness: 0.08, metalness: 0.5 });
    const binMat = new THREE.MeshStandardMaterial({ color: 0x1f2a24, roughness: 0.55, metalness: 0.4 });
    const hydrant = new THREE.MeshStandardMaterial({ color: 0x8a1c12, roughness: 0.45, metalness: 0.3 });
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.7 });
    const newsMats = [0x1c3f8a, 0xa01e1e, 0xc8a020].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.3 }));
    // everything is merged per material: a few dozen draw calls for the whole city
    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const put = (mat: THREE.Material, g: THREE.BufferGeometry) => {
      let a = buckets.get(mat);
      if (!a) buckets.set(mat, (a = []));
      a.push(g);
    };
    const cx = SIZE / 2;
    const PODIUM = 5;
    const BASE = 0.3;
    for (const b of blocks()) {
      const w = b.x1 - b.x0;
      const d = b.z1 - b.z0;
      put(kerb, boxAt((b.x0 + b.x1) / 2, 0.15, (b.z0 + b.z1) / 2, w, 0.3, d));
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
      for (const [lx0, lz0, lw0, ld0] of lots) {
        // whole 4 m bays so windows never get cut at the corners
        const lw = Math.max(8, Math.floor(lw0 / 4) * 4);
        const ld = Math.max(8, Math.floor(ld0 / 4) * 4);
        const lx = lx0 + (lw0 - lw) / 2;
        const lz = lz0 + (ld0 - ld) / 2;
        let h = 12 + r() * 18 + centrality * centrality * (40 + r() * 110);
        if (r() < 0.07) h += 70;
        h = Math.max(12, Math.round(h / 4) * 4);
        const pick = r() < centrality * 1.2 ? Math.floor(r() * 4) : 2 + Math.floor(r() * 4);
        const fm = facades[Math.min(facades.length - 1, pick)]!;
        const lotStyle = styleList[Math.min(facades.length - 1, pick)]!;
        // Low-rise brick/concrete lots get real modelled buildings (Quaternius, CC0),
        // a row along each street edge. Downtown towers stay code-built for the skyline.
        if (lotStyle !== 'glass' && h <= 64 && this.planRealLot(lx, lz, lw, ld, az0, az0 + ad, dr)) continue;
        // Everything else up to mid-rise is assembled from the kit's modular pieces
        // (brick, pale brick, metal or painted fronts with real shopfronts), so the
        // streets stop being code boxes. The tallest towers stay code-built.
        if (lotStyle !== 'glass' ? h <= 64 : h <= 40) {
          const street = {
            s: Math.abs(lz - az0) < 2.5,
            n: Math.abs(lz + ld - (az0 + ad)) < 2.5,
            w: Math.abs(lx - ax0) < 2.5,
            e: Math.abs(lx + lw - (ax0 + aw)) < 2.5,
          };
          const kitTop = this.planKitLot(lx, lz, lw, ld, lotStyle, h, street, dr);
          flushSigns();
          put(slab, boxAt(lx + lw / 2, (BASE + kitTop) / 2, lz + ld / 2, lw - 0.5, kitTop - BASE, ld - 0.5));
          put(trim, boxAt(lx + lw / 2, kitTop + 0.12, lz + ld / 2, lw - 0.3, 0.24, ld - 0.3));
          const units = 1 + Math.floor(r() * 3);
          for (let u = 0; u < units; u++) {
            const uw = 1.6 + r() * 1.6;
            put(clutter, boxAt(lx + lw / 2 + (r() - 0.5) * (lw - 4), kitTop + 0.85, lz + ld / 2 + (r() - 0.5) * (ld - 4), uw, 1.2, uw * 0.7));
          }
          for (const [on, fx, fz, along] of [[street.s, lx, lz - 0.3, 'x'], [street.n, lx, lz + ld + 0.3, 'x'], [street.w, lx - 0.3, lz, 'z'], [street.e, lx + lw + 0.3, lz, 'z']] as const) {
            if (!on) continue;
            const span = along === 'x' ? lw : ld;
            for (let t = 3; t < span - 2; t += 6 + r() * 5) {
              if (r() < 0.45) continue;
              const tone = SHOP_GLOW[Math.floor(r() * SHOP_GLOW.length)]!;
              this.reflectSpots.push({ x: along === 'x' ? fx + t : fx, z: along === 'z' ? fz + t : fz, color: new THREE.Color(tone).multiplyScalar(0.16), w: 3.5, l: 12 });
            }
          }
          continue;
        }
        const u0 = Math.floor(r() * 8) * 4;
        // street level: kit shopfronts with signs under the tower, and a canopy slab
        void shopMat;
        {
          const street = {
            s: Math.abs(lz - az0) < 2.5,
            n: Math.abs(lz + ld - (az0 + ad)) < 2.5,
            w: Math.abs(lx - ax0) < 2.5,
            e: Math.abs(lx + lw - (ax0 + aw)) < 2.5,
          };
          this.planKitLot(lx, lz, lw, ld, 'office', 0, street, dr, true);
          flushSigns();
          put(slab, boxAt(lx + lw / 2, BASE + PODIUM / 2, lz + ld / 2, lw - 0.5, PODIUM, ld - 0.5));
          r();
        }
        for (const [fx, fz, along] of [[lx, lz - 0.2, 'x'], [lx, lz + ld + 0.2, 'x'], [lx - 0.2, lz, 'z'], [lx + lw + 0.2, lz, 'z']] as const) {
          const span = along === 'x' ? lw : ld;
          for (let t = 3; t < span - 2; t += 6 + r() * 5) {
            if (r() < 0.4) continue;
            const tone = SHOP_GLOW[Math.floor(r() * SHOP_GLOW.length)]!;
            this.reflectSpots.push({ x: along === 'x' ? fx + t : fx, z: along === 'z' ? fz + t : fz, color: new THREE.Color(tone).multiplyScalar(0.22), w: 3.5, l: 14 });
          }
        }
        put(trim, boxAt(lx + lw / 2, BASE + PODIUM + 0.2, lz + ld / 2, lw + 1.2, 0.4, ld + 1.2));
        if (r() < 0.55) {
          // glowing neon tube along the canopy edge, all the way round
          const nm = neonMats[Math.floor(r() * neonMats.length)]!;
          const y = BASE + PODIUM - 0.02;
          const cxl = lx + lw / 2;
          const czl = lz + ld / 2;
          put(nm, boxAt(cxl, y, lz - 0.62, lw + 1.24, 0.09, 0.09));
          put(nm, boxAt(cxl, y, lz + ld + 0.62, lw + 1.24, 0.09, 0.09));
          put(nm, boxAt(lx - 0.62, y, czl, 0.09, 0.09, ld + 1.24));
          put(nm, boxAt(lx + lw + 0.62, y, czl, 0.09, 0.09, ld + 1.24));
          for (let t = 4; t < lw - 2; t += 9) this.reflectSpots.push({ x: lx + t, z: lz - 0.6, color: nm.color.clone().multiplyScalar(0.3), w: 3, l: 16 });
        }
        const tiers: [number, number, number][] = [[0, BASE + PODIUM + 0.4, BASE + PODIUM + h]];
        if (h > 48 && lw >= 16 && ld >= 16 && r() < 0.65) {
          const cut = BASE + PODIUM + Math.round((h * (0.5 + r() * 0.2)) / 4) * 4;
          tiers[0]![2] = cut;
          tiers.push([4, cut + 0.5, BASE + PODIUM + h]);
        }
        let top = 0;
        let tw = lw;
        let td = ld;
        // some glass high-rises are round towers
        const round = lotStyle === 'glass' && h > 80 && lw >= 16 && ld >= 16 && dr() < 0.4;
        if (round) tiers.length = 1;
        for (const [ins, y0, y1] of tiers) {
          tw = lw - ins * 2;
          td = ld - ins * 2;
          if (round) {
            const rad = Math.min(lw, ld) / 2 - 0.5;
            const cyl = new THREE.CylinderGeometry(rad, rad, y1 - y0, 28, 1, true);
            const uv = cyl.attributes.uv as THREE.BufferAttribute;
            const us = (Math.round((Math.PI * 2 * rad) / 2) * 2) / TILE;
            for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * us, uv.getY(i) * ((y1 - y0) / TILE));
            put(fm, cyl.translate(lx + lw / 2, (y0 + y1) / 2, lz + ld / 2).toNonIndexed());
            put(trim, new THREE.CylinderGeometry(rad + 0.3, rad + 0.3, 0.5, 28).translate(lx + lw / 2, y1 + 0.25, lz + ld / 2).toNonIndexed());
            tw = td = rad * 1.4;
            top = y1 + 0.5;
            continue;
          }
          put(fm, wallsGeo(lx + ins, lz + ins, tw, td, y0, y1, u0, TILE, TILE));
          // cornice / roof slab
          put(trim, boxAt(lx + lw / 2, y1 + 0.25, lz + ld / 2, tw + 0.5, 0.5, td + 0.5));
          // real depth, lined up with the painted 4 m floors and 4 m bays:
          // a ledge at every floor, columns between the windows, a cornice and parapet on the roof
          {
            const bx0 = lx + ins;
            const bz0 = lz + ins;
            const ccx = bx0 + tw / 2;
            const ccz = bz0 + td / 2;
            const masonry = lotStyle === 'brick' || lotStyle === 'concrete';
            const glass = lotStyle === 'glass';
            const lip = masonry ? 0.22 : glass ? 0.09 : 0.14;
            const lh = masonry ? 0.26 : glass ? 0.1 : 0.18;
            const lm = masonry ? stone : glass ? rail : trim;
            for (let y = y0 + 4; y < y1 - 1; y += glass ? 8 : 4) put(lm, boxAt(ccx, y, ccz, tw + lip * 2, lh, td + lip * 2));
            if (masonry) {
              const hh = y1 - y0;
              const my = (y0 + y1) / 2;
              for (let t = 0; t <= tw + 0.01; t += 4) {
                put(stone, boxAt(bx0 + t, my, bz0 - 0.05, 0.46, hh, 0.26));
                put(stone, boxAt(bx0 + t, my, bz0 + td + 0.05, 0.46, hh, 0.26));
              }
              for (let t = 0; t <= td + 0.01; t += 4) {
                put(stone, boxAt(bx0 - 0.05, my, bz0 + t, 0.26, hh, 0.46));
                put(stone, boxAt(bx0 + tw + 0.05, my, bz0 + t, 0.26, hh, 0.46));
              }
              // heavy cornice just under the roof line
              put(stone, boxAt(ccx, y1 - 0.35, ccz, tw + 1.3, 0.45, td + 1.3));
              put(stone, boxAt(ccx, y1 - 0.75, ccz, tw + 0.8, 0.3, td + 0.8));
            }
            if (!glass) {
              // parapet wall round the roof
              const py = y1 + 0.5 + 0.55;
              put(lm, boxAt(ccx, py, bz0 + 0.15, tw, 1.1, 0.3));
              put(lm, boxAt(ccx, py, bz0 + td - 0.15, tw, 1.1, 0.3));
              put(lm, boxAt(bx0 + 0.15, py, ccz, 0.3, 1.1, td));
              put(lm, boxAt(bx0 + tw - 0.15, py, ccz, 0.3, 1.1, td));
            }
          }
          if (lotStyle === 'glass') {
            // vertical fins up a glass tower, every 4 m
            for (const [fx0, fz0, fx1, fz1, nx, nz] of [
              [lx + ins, lz + ins, lx + ins + tw, lz + ins, 0, -1],
              [lx + ins, lz + ins + td, lx + ins + tw, lz + ins + td, 0, 1],
              [lx + ins, lz + ins, lx + ins, lz + ins + td, -1, 0],
              [lx + ins + tw, lz + ins, lx + ins + tw, lz + ins + td, 1, 0],
            ] as const) {
              const len = Math.hypot(fx1 - fx0, fz1 - fz0);
              for (let t = 0; t <= len + 0.01; t += 4) {
                const fx = fx0 + ((fx1 - fx0) / len) * t + nx * 0.25;
                const fz = fz0 + ((fz1 - fz0) / len) * t + nz * 0.25;
                put(rail, boxAt(fx, (y0 + y1) / 2, fz, nx === 0 ? 0.16 : 0.5, y1 - y0, nx === 0 ? 0.5 : 0.16));
              }
            }
          }
          top = y1 + 0.5;
        }
        const tcx = lx + lw / 2;
        const tcz = lz + ld / 2;
        if (!round && (lotStyle === 'glass' || lotStyle === 'office') && h > 90 && dr() < 0.65) {
          // stepped crown with lit corners and a spire, like the landmark towers of a big skyline
          let ins = (lw - tw) / 2;
          for (const [step, dh] of [
            [2.5, 6],
            [2.5, 5],
          ] as const) {
            ins += step;
            const w2 = lw - ins * 2;
            const d2 = ld - ins * 2;
            if (w2 < 5 || d2 < 5) break;
            put(fm, wallsGeo(lx + ins, lz + ins, w2, d2, top, top + dh, u0, TILE, TILE));
            put(trim, boxAt(tcx, top + dh + 0.25, tcz, w2 + 0.5, 0.5, d2 + 0.5));
            for (const [sx, sz] of [
              [-1, -1],
              [1, -1],
              [-1, 1],
              [1, 1],
            ] as const)
              put(crownMats[0]!, boxAt(tcx + (sx * w2) / 2, top + dh / 2, tcz + (sz * d2) / 2, 0.14, dh, 0.14));
            top += dh + 0.5;
            tw = w2;
            td = d2;
          }
          put(clutter, new THREE.CylinderGeometry(0.08, 0.7, 16, 8).translate(tcx, top + 8, tcz).toNonIndexed());
          put(red, new THREE.SphereGeometry(0.35, 8, 6).translate(tcx, top + 16.2, tcz).toNonIndexed());
        }
        if (h > 70) {
          // light band around the crown, like lit tops of real towers
          put(crownMats[r() < 0.6 ? 0 : 1]!, boxAt(tcx, top - 1.6, tcz, tw + 0.08, 0.22, td + 0.08));
          const mast = 6 + r() * 10;
          put(clutter, boxAt(tcx, top + mast / 2, tcz, 0.35, mast, 0.35));
          put(red, new THREE.SphereGeometry(0.4, 8, 6).translate(tcx, top + mast + 0.3, tcz).toNonIndexed());
        }
        // rooftop clutter: air-con units and the odd water tank
        const units = 1 + Math.floor(r() * 3);
        for (let u = 0; u < units; u++) {
          const uw = 1.6 + r() * 1.6;
          put(clutter, boxAt(tcx + (r() - 0.5) * (tw - 4), top + 0.6, tcz + (r() - 0.5) * (td - 4), uw, 1.2, uw * 0.7));
        }
        if (h < 60 && r() < 0.35) {
          const tx = tcx + (r() - 0.5) * (tw - 5);
          const tz = tcz + (r() - 0.5) * (td - 5);
          put(clutter, new THREE.CylinderGeometry(1.3, 1.3, 2.6, 12).translate(tx, top + 2.6, tz).toNonIndexed());
          put(clutter, new THREE.ConeGeometry(1.4, 0.8, 12).translate(tx, top + 4.3, tz).toNonIndexed());
          for (const [sx, sz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]] as const) put(clutter, boxAt(tx + sx, top + 0.65, tz + sz, 0.15, 1.3, 0.15));
        }
        // ---- facade details: balconies, fire escapes, window air-con, rooftop billboards
        const style = styleList[Math.min(facades.length - 1, pick)]!;
        const fy0 = BASE + PODIUM + 0.4;
        const baseTop = tiers[0]![2];
        const floors = Math.floor((baseTop - fy0) / 4);
        const faces: [number, number, number, number, number, number][] = [
          [lx, lz, lx + lw, lz, 0, -1],
          [lx, lz + ld, lx + lw, lz + ld, 0, 1],
          [lx, lz, lx, lz + ld, -1, 0],
          [lx + lw, lz, lx + lw, lz + ld, 1, 0],
        ];
        const along = (nx: number) => nx === 0; // face runs along x
        const box = (mat: THREE.Material, px: number, y: number, pz: number, nx: number, wAlong: number, h: number, depth: number) =>
          put(mat, boxAt(px, y, pz, along(nx) ? wAlong : depth, h, along(nx) ? depth : wAlong));
        const bayAt = (f: (typeof faces)[number], t: number): [number, number] => {
          const len = Math.hypot(f[2] - f[0], f[3] - f[1]);
          return [f[0] + ((f[2] - f[0]) / len) * t, f[1] + ((f[3] - f[1]) / len) * t];
        };
        if (style === 'concrete' && floors > 1) {
          for (const f of faces) {
            const len = Math.hypot(f[2] - f[0], f[3] - f[1]);
            for (let bay = 0; bay < Math.floor(len / 4); bay++) {
              if (dr() < 0.45) continue;
              const [px, pz] = bayAt(f, bay * 4 + 2);
              const [, , , , nx, nz] = f;
              for (let fl = 1; fl < floors; fl++) {
                const y = fy0 + fl * 4;
                box(slab, px + nx * 0.6, y + 0.06, pz + nz * 0.6, nx, 3.4, 0.16, 1.2);
                box(rail, px + nx * 1.17, y + 0.6, pz + nz * 1.17, nx, 3.4, 1.0, 0.05);
              }
            }
          }
        }
        if (style === 'brick' && floors > 2) {
          // fire escape zig-zagging up one face
          const f = faces[Math.floor(dr() * 4)]!;
          const len = Math.hypot(f[2] - f[0], f[3] - f[1]);
          const [, , , , nx, nz] = f;
          const [px, pz] = bayAt(f, Math.floor(dr() * Math.max(1, Math.floor(len / 4) - 1)) * 4 + 4);
          for (let fl = 1; fl < floors; fl++) {
            const y = fy0 + fl * 4;
            box(iron, px + nx * 0.6, y, pz + nz * 0.6, nx, 4.6, 0.08, 1.1);
            box(iron, px + nx * 1.12, y + 0.5, pz + nz * 1.12, nx, 4.6, 0.05, 0.05);
            box(iron, px + nx * 1.12, y + 1.0, pz + nz * 1.12, nx, 4.6, 0.05, 0.05);
            if (fl < floors - 1) {
              // stairs to the next platform, alternating direction
              const g = new THREE.BoxGeometry(along(nx) ? 5 : 0.7, 0.07, along(nx) ? 0.7 : 5);
              const ang = Math.atan2(4, 3) * (fl % 2 ? 1 : -1);
              if (along(nx)) g.rotateZ(ang);
              else g.rotateX(-ang);
              put(iron, g.translate(px + nx * 0.6, y + 2, pz + nz * 0.6).toNonIndexed());
            }
          }
        }
        if ((style === 'concrete' || style === 'brick') && floors > 1) {
          // window air-con units
          for (const f of faces) {
            const len = Math.hypot(f[2] - f[0], f[3] - f[1]);
            const [, , , , nx, nz] = f;
            for (let bay = 0; bay < Math.floor(len / 4); bay++)
              for (let fl = 1; fl < floors; fl++) {
                if (dr() > 0.12) continue;
                const [px, pz] = bayAt(f, bay * 4 + 2 + (dr() - 0.5) * 0.8);
                box(acMat, px + nx * 0.3, fy0 + fl * 4 + 0.9, pz + nz * 0.3, nx, 0.8, 0.5, 0.55);
              }
          }
        }
        if (h < 44 && tiers.length === 1 && dr() < 0.3) {
          // lit billboard on the roof, facing a street
          const f = faces[Math.floor(dr() * 4)]!;
          const [, , , , nx, nz] = f;
          const [px, pz] = bayAt(f, Math.hypot(f[2] - f[0], f[3] - f[1]) / 2);
          const bx = px - nx * 1.5;
          const bz = pz - nz * 1.5;
          const panel = new THREE.PlaneGeometry(10, 4);
          const q = Math.floor(dr() * 4);
          const uv = panel.attributes.uv as THREE.BufferAttribute;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, (q % 2) * 0.5 + uv.getX(i) * 0.5, (1 - Math.floor(q / 2)) * 0.5 + uv.getY(i) * 0.5);
          panel.rotateY(Math.atan2(nx, nz));
          panel.translate(bx + nx * 0.16, top + 5, bz + nz * 0.16);
          put(adMat, panel.toNonIndexed());
          box(iron, bx, top + 5, bz, nx, 10.4, 4.4, 0.25);
          for (const s of [-3, 3]) {
            const ox = along(nx) ? s : 0;
            const oz = along(nx) ? 0 : s;
            put(iron, boxAt(bx + ox, top + 1.4, bz + oz, 0.2, 2.8, 0.2));
          }
          // a lamp bar lighting the ad from below
          box(crownMats[1]!, bx + nx * 0.9, top + 2.7, bz + nz * 0.9, nx, 9, 0.12, 0.12);
        }
        if (r() < 0.25) {
          // vertical blade sign on the lower floors
          const nm = neonMats[Math.floor(r() * neonMats.length)]!;
          const sh = 4 + r() * 7;
          const side = r() < 0.5 ? -1 : 1;
          const sx = side < 0 ? lx - 0.4 : lx + lw + 0.4;
          const sz = lz + ld * (0.2 + r() * 0.6);
          put(nm, boxAt(sx, BASE + PODIUM + 1.5 + sh / 2, sz, 0.3, sh, 1.2));
          this.reflectSpots.push({ x: sx, z: sz, color: nm.color.clone().multiplyScalar(0.6), w: 1.4, l: 22 });
        }
      }
      // ---- sidewalk life: bins, hydrants, news boxes, benches, bus stops with lit ads
      const edges: [number, number, number, number, number, number][] = [
        [b.x0, b.z0, b.x1, b.z0, 0, -1],
        [b.x0, b.z1, b.x1, b.z1, 0, 1],
        [b.x0, b.z0, b.x0, b.z1, -1, 0],
        [b.x1, b.z0, b.x1, b.z1, 1, 0],
      ];
      for (const [ax, az, bx, bz, nx, nz] of edges) {
        const len = Math.hypot(bx - ax, bz - az);
        const ux = (bx - ax) / len;
        const uz = (bz - az) / len;
        const at = (t: number, inset: number): [number, number] => [ax + ux * t - nx * inset, az + uz * t - nz * inset];
        const alongX = nz !== 0;
        const pbox = (mat: THREE.Material, t: number, inset: number, y: number, wAlong: number, h: number, depth: number) => {
          const [px, pz] = at(t, inset);
          put(mat, boxAt(px, y, pz, alongX ? wAlong : depth, h, alongX ? depth : wAlong));
        };
        let busStop = dr() < 0.18;
        for (let t = 6 + dr() * 4; t < len - 6; t += 7 + dr() * 9) {
          const k = dr();
          if (busStop && t > len * 0.35) {
            busStop = false;
            // shelter: roof, back wall, side wall, and a lit ad panel at one end
            pbox(iron, t, 1.9, 2.75, 3.2, 0.1, 1.5);
            pbox(shelterGlass, t, 2.55, 1.5, 3.2, 2.3, 0.06);
            pbox(iron, t - 1.55, 1.9, 1.5, 0.08, 2.4, 1.4);
            pbox(iron, t, 2.2, 0.75, 2.4, 0.08, 0.4);
            const [px, pz] = at(t + 1.6, 1.9);
            const ad = new THREE.PlaneGeometry(1.3, 1.9);
            const q = Math.floor(dr() * 4);
            const uv = ad.attributes.uv as THREE.BufferAttribute;
            for (let i = 0; i < uv.count; i++) uv.setXY(i, (q % 2) * 0.5 + uv.getX(i) * 0.5, (1 - Math.floor(q / 2)) * 0.5 + uv.getY(i) * 0.5);
            ad.rotateY(Math.atan2(ux, uz));
            put(adMat, ad.translate(px, 1.5, pz).toNonIndexed());
            this.reflectSpots.push({ x: px + nx * 1.9, z: pz + nz * 1.9, color: new THREE.Color(0.35, 0.4, 0.5), w: 2.2, l: 12 });
            t += 3;
          } else if (k < 0.32) {
            const [px, pz] = at(t, 1.1);
            put(binMat, new THREE.CylinderGeometry(0.3, 0.27, 0.95, 10).translate(px, 0.78, pz).toNonIndexed());
          } else if (k < 0.48) {
            const [px, pz] = at(t, 0.8);
            put(hydrant, new THREE.CylinderGeometry(0.17, 0.2, 0.65, 8).translate(px, 0.62, pz).toNonIndexed());
            put(hydrant, new THREE.SphereGeometry(0.17, 8, 5).translate(px, 0.95, pz).toNonIndexed());
            put(hydrant, boxAt(px, 0.7, pz, 0.48, 0.1, 0.1));
          } else if (k < 0.64) {
            const col = newsMats[Math.floor(dr() * newsMats.length)]!;
            pbox(col, t, 1.2, 0.8, 0.5, 1.0, 0.45);
            pbox(col, t + 0.6, 1.2, 0.8, 0.5, 1.0, 0.45);
          } else if (k < 0.8) {
            pbox(benchMat, t, 2.0, 0.75, 1.8, 0.08, 0.5);
            pbox(benchMat, t, 2.22, 1.05, 1.8, 0.45, 0.06);
            pbox(iron, t - 0.8, 2.0, 0.55, 0.06, 0.45, 0.5);
            pbox(iron, t + 0.8, 2.0, 0.55, 0.06, 0.45, 0.5);
          } else {
            // a row of bollards
            for (let s = 0; s < 3; s++) {
              const [px, pz] = at(t + s * 1.4, 0.6);
              put(iron, new THREE.CylinderGeometry(0.1, 0.12, 0.9, 8).translate(px, 0.75, pz).toNonIndexed());
            }
          }
        }
      }
    }
    for (const [mat, geos] of buckets) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (merged) this.scene.add(new THREE.Mesh(merged, mat));
    }
  }

  /** light sources that streak across the wet road toward the camera */
  private reflectSpots: { x: number; z: number; color: THREE.Color; w: number; l: number }[] = [];

  /**
   * Wet-road reflections, the cheap way: every lamp, sign and shop window gets a
   * soft streak on the asphalt that always points from the light toward the
   * camera, the way real lights smear across a rain-soaked street.
   */
  private buildReflections() {
    const spots = this.reflectSpots;
    const geo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { strength: { value: 0.3 } }, // real reflections now carry most of the look
      vertexShader: /* glsl */ `
        attribute vec3 icolor; attribute vec2 isize;
        varying vec2 vUv; varying vec3 vCol; varying float vFade;
        void main(){
          vec3 c = (instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
          vec2 d = cameraPosition.xz - c.xz;
          float dist = length(d);
          vec2 toCam = d / max(dist, 0.001);
          vec2 side = vec2(-toCam.y, toCam.x);
          float len = min(isize.y, dist * 0.8);
          vec2 p = c.xz + side * position.x * isize.x + toCam * position.y * len;
          vUv = uv; vCol = icolor;
          vFade = 1.0 - smoothstep(120.0, 220.0, dist);
          gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 0.07, p.y, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float strength;
        varying vec2 vUv; varying vec3 vCol; varying float vFade;
        void main(){
          float x = 1.0 - abs(vUv.x * 2.0 - 1.0);
          float a = x * x * x;
          float l = smoothstep(0.0, 0.08, vUv.y) * pow(1.0 - vUv.y, 1.6);
          gl_FragColor = vec4(vCol * a * l * strength * vFade, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const inst = new THREE.InstancedMesh(geo, mat, spots.length);
    noMirror(inst);
    const col = new Float32Array(spots.length * 3);
    const size = new Float32Array(spots.length * 2);
    const m = new THREE.Matrix4();
    spots.forEach((s, i) => {
      m.makeTranslation(s.x, 0, s.z);
      inst.setMatrixAt(i, m);
      col.set([s.color.r, s.color.g, s.color.b], i * 3);
      size.set([s.w, s.l], i * 2);
    });
    geo.setAttribute('icolor', new THREE.InstancedBufferAttribute(col, 3));
    geo.setAttribute('isize', new THREE.InstancedBufferAttribute(size, 2));
    inst.frustumCulled = false;
    this.scene.add(inst);
  }

  /**
   * Intersections: zebra crossings on every approach, and traffic signals on a
   * pole with two arms. The lit lamp glows red one way and green the other.
   */
  private buildIntersections() {
    const stripe = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const worn = wornPaint();
    const zebraMat = new THREE.MeshStandardMaterial({ color: 0x8e8c86, map: worn, alphaMap: worn, transparent: true, depthWrite: false, roughness: 0.7, metalness: 0 });
    const max = (G + 1) * (G + 1) * 4 * 14;
    const zebra = new THREE.InstancedMesh(stripe, zebraMat, max);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    let n = 0;
    const put = (x: number, z: number, sx: number, sz: number) => {
      m.compose(new THREE.Vector3(x, 0.03, z), q, new THREE.Vector3(sx, 1, sz));
      zebra.setMatrixAt(n++, m);
    };
    for (let i = 0; i <= G; i++)
      for (let j = 0; j <= G; j++) {
        const x = i * S;
        const z = j * S;
        const off = HALF + 1.8;
        for (let s = -HALF + 1; s <= HALF - 1; s += 1.15) {
          if (i < G) put(x + off, z + s, 3, 0.55);
          if (i > 0) put(x - off, z + s, 3, 0.55);
          if (j < G) put(x + s, z + off, 0.55, 3);
          if (j > 0) put(x + s, z - off, 0.55, 3);
        }
      }
    zebra.count = n;
    this.scene.add(zebra);

    const iron = new THREE.MeshStandardMaterial({ color: 0x1c1d21, metalness: 0.7, roughness: 0.45 });
    const redLit = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a1a).multiplyScalar(1.5) });
    const greenLit = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2affa0).multiplyScalar(1.2) });
    const geos: THREE.BufferGeometry[] = [];
    const reds: THREE.BufferGeometry[] = [];
    const greens: THREE.BufferGeometry[] = [];
    for (let i = 1; i < G; i++)
      for (let j = 1; j < G; j++) {
        const px = i * S - HALF - 0.8;
        const pz = j * S - HALF - 0.8;
        geos.push(new THREE.CylinderGeometry(0.13, 0.16, 6.4, 8).translate(px, 3.5, pz).toNonIndexed());
        geos.push(boxAt(px + 2.8, 6.4, pz, 5.6, 0.14, 0.14));
        geos.push(boxAt(px, 6.4, pz + 2.8, 0.14, 0.14, 5.6));
        const xRed = (i + j) % 2 === 0;
        // head on the x arm faces traffic along z; head on the z arm faces traffic along x
        for (const [hx, hz, red] of [
          [px + 5.2, pz, xRed],
          [px, pz + 5.2, !xRed],
        ] as const) {
          geos.push(boxAt(hx, 5.75, hz, 0.42, 1.15, 0.42));
          const lamp = boxAt(hx, red ? 6.1 : 5.4, hz, 0.3, 0.22, 0.3);
          (red ? reds : greens).push(lamp);
          this.reflectSpots.push({ x: hx, z: hz, color: new THREE.Color(red ? 0xff2a1a : 0x2affa0).multiplyScalar(0.5), w: 1.4, l: 24 });
        }
      }
    for (const [mat, list] of [
      [iron, geos],
      [redLit, reds],
      [greenLit, greens],
    ] as const) {
      const merged = mergeGeometries(list as THREE.BufferGeometry[], false);
      if (merged) this.scene.add(new THREE.Mesh(merged, mat));
    }
  }

  private buildLamps() {
    const nodes: [number, number][] = [];
    for (let i = 0; i <= G; i++) for (let j = 0; j <= G; j++) nodes.push([i * S + HALF + 1.2, j * S + HALF + 1.2]);
    const pole = new THREE.CylinderGeometry(0.12, 0.16, 9, 6);
    pole.translate(0, 4.5, 0);
    const poles = new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ color: 0x1f2024, metalness: 0.8, roughness: 0.4 }), nodes.length);
    const head = new THREE.BoxGeometry(1.4, 0.22, 0.5);
    const heads = new THREE.InstancedMesh(head, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb070).multiplyScalar(1.9) }), nodes.length);
    const pool = new THREE.PlaneGeometry(20, 20);
    pool.rotateX(-Math.PI / 2);
    const pools = new THREE.InstancedMesh(pool, new THREE.MeshBasicMaterial({ map: this.glow, color: 0xff8a3a, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }), nodes.length);
    const cone = new THREE.CylinderGeometry(0.3, 4.5, 9, 16, 1, true);
    cone.translate(0, -4.5, 0);
    const cones = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ color: 0xff9a50, transparent: true, opacity: 0.03, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide }), nodes.length);
    const m = new THREE.Matrix4();
    nodes.forEach(([x, z], i) => {
      this.reflectSpots.push({ x: x - 0.6, z: z - 0.6, color: new THREE.Color(0xff9a48), w: 2.2, l: 26 });
      m.makeTranslation(x, 0.3, z);
      poles.setMatrixAt(i, m);
      m.makeTranslation(x - 0.6, 9.1, z - 0.6);
      heads.setMatrixAt(i, m);
      m.makeTranslation(x - 3, 0.04, z - 3);
      pools.setMatrixAt(i, m);
      m.makeTranslation(x - 0.8, 9, z - 0.8);
      cones.setMatrixAt(i, m);
    });
    noMirror(pools, cones);
    this.scene.add(poles, heads, pools, cones);
  }

  private buildTrees() {
    const r = rand(42);
    const spots: [number, number][] = [];
    for (let k = 0; k < G; k++) {
      for (const t of [0.3, 0.7]) {
        const a = k * S + S * t;
        spots.push([a, HALF + 1.6], [a, SIZE - HALF - 1.6], [HALF + 1.6, a], [SIZE - HALF - 1.6, a]);
        spots.push([4 * S - HALF - 1.6, a], [4 * S + HALF + 1.6, a]);
      }
    }
    // Street trees (London plane style): a trunk that forks into three limbs, a crown of
    // crossed leaf cards cut out by a code-drawn leaf texture, an iron grate at the foot.
    const wood = new THREE.MeshStandardMaterial({ color: 0x3a2e26, roughness: 0.95 });
    const limb = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number) => {
      const a = new THREE.Vector3(x0, y0, z0);
      const b = new THREE.Vector3(x1, y1, z1);
      const g = new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), 6, 1, true).translate(0, a.distanceTo(b) / 2, 0);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
      return g.translate(x0, y0, z0);
    };
    const trunkGeo = mergeGeometries([
      limb(0, 0, 0, 0, 3.4, 0, 0.2, 0.15),
      limb(0, 3.3, 0, 1.3, 5.6, 0.4, 0.13, 0.06),
      limb(0, 3.3, 0, -1.1, 5.8, 0.6, 0.12, 0.06),
      limb(0, 3.3, 0, 0.1, 6.2, -1.2, 0.12, 0.05),
      new THREE.BoxGeometry(1.4, 0.04, 1.4).translate(0, 0.02, 0),
    ].map((g) => g.toNonIndexed()), false)!;
    const trunks = new THREE.InstancedMesh(trunkGeo, wood, spots.length);
    // leaf texture: hundreds of small leaves, dense in the middle, ragged at the edge
    const [lc, lg] = canvas2d(256, 256);
    const lr = rand(77);
    for (let n = 0; n < 900; n++) {
      const ang = lr() * Math.PI * 2;
      const rad = Math.sqrt(lr()) * 118;
      const x = 128 + Math.cos(ang) * rad;
      const y = 128 + Math.sin(ang) * rad;
      const g = 70 + Math.floor(lr() * 60);
      lg.fillStyle = `rgb(${Math.floor(g * 0.55)},${g},${Math.floor(g * 0.45)})`;
      lg.beginPath();
      lg.ellipse(x, y, 4 + lr() * 4, 2 + lr() * 2, lr() * Math.PI, 0, Math.PI * 2);
      lg.fill();
    }
    const leafTex = new THREE.CanvasTexture(lc);
    leafTex.colorSpace = THREE.SRGBColorSpace;
    const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, color: 0x6f8a60, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
    const cards: THREE.BufferGeometry[] = [];
    for (let n = 0; n < 18; n++) {
      const sz = 2.2 + lr() * 1.6;
      const g = new THREE.PlaneGeometry(sz, sz);
      g.rotateX(lr() * Math.PI);
      g.rotateY(lr() * Math.PI);
      const ang = lr() * Math.PI * 2;
      const rad = lr() * 1.7;
      g.translate(Math.cos(ang) * rad, 6.2 + (lr() - 0.4) * 2.2, Math.sin(ang) * rad);
      cards.push(g.toNonIndexed());
    }
    const crowns = new THREE.InstancedMesh(mergeGeometries(cards, false)!, leafMat, spots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    spots.forEach(([x, z], i) => {
      q.setFromAxisAngle(up, r() * Math.PI * 2);
      const h = 0.85 + r() * 0.3;
      m.compose(new THREE.Vector3(x, 0.3, z), q, new THREE.Vector3(h, h, h));
      trunks.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
    });
    this.scene.add(trunks, crowns);
  }

  private buildExits() {
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.25, metalness: 0.5 });
    const railMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa050).multiplyScalar(1.4) });
    for (const e of EXITS) {
      const g = new THREE.Group();
      g.position.set(e.gx, 0, e.gz);
      g.rotation.y = Math.atan2(e.ox, e.oz);
      const road = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + 2, 0.4, 220), roadMat);
      road.position.set(0, -0.2, 110 + HALF);
      g.add(road);
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 220), railMat);
        rail.position.set(s * (HALF + 0.8), 1, 110 + HALF);
        g.add(rail);
      }
      if (e.id === 0) {
        for (const s of [-1, 1]) {
          const tower = new THREE.Mesh(new THREE.BoxGeometry(1.6, 60, 1.6), new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.6, roughness: 0.5 }));
          tower.position.set(s * (HALF + 3), 30, 90);
          g.add(tower);
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2020).multiplyScalar(3) }));
          tip.position.set(s * (HALF + 3), 61, 90);
          g.add(tip);
        }
      }
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), new THREE.MeshBasicMaterial({ map: textTexture(e.name, '#e9e3d6', '#0f3a26'), side: THREE.DoubleSide }));
      sign.position.set(0, 8.5, 10);
      sign.rotation.y = Math.PI;
      g.add(sign);
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 10, 0.4), new THREE.MeshStandardMaterial({ color: 0x3a3d44, metalness: 0.7 }));
        post.position.set(s * (HALF + 1), 5, 10);
        g.add(post);
      }
      if (e.id === 1) {
        const arch = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + 10, 14, 6), new THREE.MeshStandardMaterial({ color: 0x1e1d20, roughness: 0.9 }));
        arch.position.set(0, 7, ESCAPE_DIST + 6);
        g.add(arch);
        const hole = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa040).multiplyScalar(1.3) }));
        hole.position.set(0, 4, ESCAPE_DIST + 2.9);
        hole.rotation.y = Math.PI;
        g.add(hole);
      }
      if (e.id === 2) {
        for (const s of [-1, 1]) {
          const cm = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, metalness: 0.5 });
          const leg = new THREE.Mesh(new THREE.BoxGeometry(1, 34, 1), cm);
          leg.position.set(s * 16, 17, 70);
          const arm = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 40), cm);
          arm.position.set(s * 16, 34, 60);
          g.add(leg, arm);
        }
      }
      // a soft shaft of light over each exit while you are being chased
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(7, 2.2, 160, 20, 1, true).translate(0, 80, 0), softBeamMat(new THREE.Color(0.8, 0.88, 1.0), 0.12));
      beam.position.set(0, 0, ESCAPE_DIST);
      beam.visible = false;
      g.add(beam);
      this.exitBeams.push(beam);
      const rb = new THREE.Group();
      rb.position.set(0, 0, BLOCK_DIST);
      const stripe = document.createElement('canvas');
      stripe.width = 128;
      stripe.height = 16;
      const sg = stripe.getContext('2d')!;
      for (let i = 0; i < 8; i++) {
        sg.fillStyle = i % 2 ? '#ffffff' : '#c81818';
        sg.fillRect(i * 16, 0, 16, 16);
      }
      const st = new THREE.CanvasTexture(stripe);
      st.colorSpace = THREE.SRGBColorSpace;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2, 1.1, 0.5), new THREE.MeshBasicMaterial({ map: st, color: new THREE.Color(1.4, 1.4, 1.4) }));
      bar.position.y = 1.1;
      rb.add(bar);
      this.barriers.push(bar);
      for (const s of [-1, 1]) {
        const cm = this.makeCar(0x0a0a0c, 'cop');
        cm.group.position.set(s * 3.6, 0, 3.5);
        cm.group.rotation.y = s * 1.1;
        rb.add(cm.group);
        this.copMeshes.push(cm);
      }
      rb.visible = false;
      g.add(rb);
      this.roadblocks.push(rb);
      this.scene.add(g);
    }
  }

  private bankBeams: THREE.Group[] = [];
  private buildBank(): THREE.Group {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5, 0.22, 8, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc870).multiplyScalar(2.2) }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.3;
    g.add(ring);
    // two searchlights crossing over the bank: thin at the lamp, widening and
    // fading into the clouds, soft at the edges (no hard cylinder)
    const beamGeo = new THREE.CylinderGeometry(5.5, 0.35, 190, 24, 1, true).translate(0, 95, 0);
    const beamMat = softBeamMat(new THREE.Color(1.0, 0.86, 0.62), 0.16);
    for (const [tilt, turn] of [[0.3, 0], [0.3, Math.PI]] as const) {
      const pivot = new THREE.Group();
      pivot.rotation.y = turn;
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.rotation.z = tilt;
      beam.position.y = 1.2;
      pivot.add(beam);
      g.add(pivot);
      this.bankBeams.push(pivot);
    }
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 1.2, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe0a8).multiplyScalar(2) }));
    lamp.position.y = 0.9;
    g.add(lamp);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 2.2),
      new THREE.MeshBasicMaterial({ map: textTexture('FIRST HARBOR BANK', '#e8c98a', '#0b0906', 768, 128), color: new THREE.Color(1.6, 1.6, 1.6), side: THREE.DoubleSide }),
    );
    sign.position.set(0, 9, -HALF - 3.5);
    g.add(sign);
    return g;
  }

  private buildHeli(): { g: THREE.Group; rotor: THREE.Group } {
    const g = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.6, roughness: 0.4 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 12), dark);
    body.scale.set(1, 0.85, 2.1);
    g.add(body);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 5.5), dark);
    boom.position.set(0, 0.3, -4.8);
    g.add(boom);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.6, 0.9), dark);
    fin.position.set(0, 1, -7.3);
    g.add(fin);
    for (const s of [-1, 1]) {
      const skid = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 4), dark);
      skid.position.set(s * 1.2, -1.6, 0);
      g.add(skid);
    }
    const rotor = new THREE.Group();
    for (const a of [0, Math.PI / 2]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 12), dark);
      blade.rotation.y = a;
      rotor.add(blade);
    }
    rotor.position.y = 1.6;
    g.add(rotor);
    for (const [x, c] of [
      [-1.6, 0xff2020],
      [1.6, 0x20ff60],
    ] as const) {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(3) });
      const nav = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4), m);
      nav.position.set(x, 0, 0);
      g.add(nav);
      this.heliNav.push(m);
    }
    return { g, rotor };
  }

  private carPaint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, metalness: 0.45, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 3.4 });
  private carGlass = new THREE.MeshPhysicalMaterial({ color: 0x07090c, metalness: 0.2, roughness: 0.02, clearcoat: 1, envMapIntensity: 4.5 });
  private carWheel = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: 0.75, roughness: 0.32, envMapIntensity: 2.2 });
  private carTrim = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: 0.4, roughness: 0.5 });
  private carShadow: THREE.MeshBasicMaterial | null = null;
  private carGlowRed: THREE.MeshBasicMaterial | null = null;
  private carGlowWhite: THREE.MeshBasicMaterial | null = null;

  private ghostMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4a90ff).multiplyScalar(0.4), transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });

  /** GHOST: the player's car turns to see-through blue light */
  setGhost(on: boolean) {
    this.player.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.renderOrder === -1) return;
      if (on && !o.userData.mat) {
        o.userData.mat = o.material;
        o.material = this.ghostMat;
      } else if (!on && o.userData.mat) {
        o.material = o.userData.mat as THREE.Material;
        delete o.userData.mat;
      }
    });
  }

  makeCar(color: number, kind: Kind, shape: CarShape = 'sedan'): CarMesh {
    const g = new THREE.Group();
    const sport = kind === 'player';
    const spec = sport ? SPORT : SHAPES[shape];
    const wr = spec.wheelR ?? 0.36;
    const key = `${kind}:${color}:${shape}`;
    let geo = geoCache.get(key);
    if (!geo) {
      const base = new THREE.Color(color);
      const white = new THREE.Color(0xdcdde2);
      const paintCol = (x: number, y: number, z: number) => (kind === 'cop' && Math.abs(z) < 1.05 && y < 0.8 && Math.abs(x) > 0.45 ? white : base);
      const roofCol = sport ? new THREE.Color(0x0a0a0c) : base; // two-tone: black roof on the hero car
      const parts = [loft(spec.body, paintCol, sport ? 44 : 28), loft(roofOf(spec.cabin, spec.roof[0], spec.roof[1]), () => roofCol, sport ? 44 : 28)];
      if (sport) {
        // low ducktail spoiler
        // small lip on the boot; the big wing is carbon trim below
        parts.push(colBox(1.8, 0.04, 0.2, 0, 0.83, -2.3, base));
      }
      const paint = mergeGeometries(parts, false)!;
      const glass = loft(spec.cabin, () => base);
      const dark = new THREE.Color(0x060607);
      const tyreCol = new THREE.Color(0x0b0b0c);
      const rimCol = new THREE.Color(kind === "cop" ? 0x2a2b2e : sport ? 0x70747c : 0x9a9ea6);
      const tyre = tinted(new THREE.CylinderGeometry(wr, wr, 0.27, 24).rotateZ(Math.PI / 2), tyreCol);
      const wheelParts = [tyre, tinted(new THREE.CylinderGeometry(0.06, 0.06, 0.29, 8).rotateZ(Math.PI / 2), rimCol)];
      const discCol = new THREE.Color(0x4a4c50);
      for (const sx of [-1, 1]) {
        // rounded sidewall so the tyre is not a flat drum
        wheelParts.push(tinted(new THREE.TorusGeometry(wr - 0.05, 0.05, 6, 28).rotateY(Math.PI / 2).translate(sx * 0.12, 0, 0), tyreCol));
        // brake disc behind the spokes, and a dark dish so the rim has depth
        wheelParts.push(tinted(new THREE.CylinderGeometry(wr * 0.62, wr * 0.62, 0.02, 24).rotateZ(Math.PI / 2).translate(sx * 0.07, 0, 0), discCol));
        wheelParts.push(tinted(new THREE.CylinderGeometry(wr * 0.74, wr * 0.74, 0.01, 24).rotateZ(Math.PI / 2).translate(sx * 0.115, 0, 0), dark));
        // centre cap
        wheelParts.push(tinted(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 12).rotateZ(Math.PI / 2).translate(sx * 0.15, 0, 0), sport ? new THREE.Color(0x15161a) : rimCol));
        for (let i = 0; i < 10; i++) {
          // five twin spokes
          const sp = colBox(0.022, wr * 0.62, 0.045, sx * 0.14, wr * 0.36, 0, rimCol);
          sp.rotateX((Math.floor(i / 2) / 5) * Math.PI * 2 + (i % 2 ? 0.13 : -0.13));
          wheelParts.push(sp);
        }
      }
      if (sport) for (const sx of [-0.09, 0.09]) wheelParts.push(colBox(0.05, 0.2, 0.18, sx, wr * 0.32, 0, new THREE.Color(0xc01822))); // red brake calipers
      wheelParts.push(tinted(new THREE.TorusGeometry(wr * 0.74, 0.026, 6, 28).rotateY(Math.PI / 2).translate(0.14, 0, 0), rimCol));
      wheelParts.push(tinted(new THREE.TorusGeometry(wr * 0.74, 0.026, 6, 28).rotateY(Math.PI / 2).translate(-0.14, 0, 0), rimCol));
      const wheel = mergeGeometries(wheelParts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
      const mirrorY = spec.cabin[1]![2] + 0.12;
      const plate = new THREE.Color(0.75, 0.74, 0.68);
      const trimParts = [
        colBox(0.95, 0.14, 0.05, 0, spec.head[0] - 0.14, spec.head[1] + 0.06, dark), // grille
        colBox(1.4, 0.1, 0.05, 0, 0.42, spec.tail[1] + 0.06, dark), // rear diffuser
        colBox(0.2, 0.1, 0.12, 0.92, mirrorY, 0.75, dark),
        colBox(0.2, 0.1, 0.12, -0.92, mirrorY, 0.75, dark),
        ...[-1, 1].map((sx) => colBox(0.52, 0.16, 0.08, sx * 0.62, spec.head[0] - 0.01, spec.head[1] - 0.02, new THREE.Color(0x14161a))), // headlight housings
        ...[-1, 1].map((sx) => colBox(0.5, 0.14, 0.08, sx * 0.66, spec.tail[0] - 0.01, spec.tail[1] + 0.0, new THREE.Color(0x1a0608))), // smoked tail-lamp units
        colBox(0.52, 0.12, 0.03, 0, spec.head[0] - 0.2, spec.head[1] + 0.1, plate), // number plates
        colBox(0.52, 0.12, 0.03, 0, spec.tail[0] - 0.22, spec.tail[1] - 0.04, plate),
      ];
      if (sport) {
        const carbon = new THREE.Color(0x101113);
        trimParts.push(colBox(1.82, 0.035, 0.2, 0, 0.3, 2.22, carbon)); // front splitter, tucked under the nose
        for (const s of [-1, 1]) {
          trimParts.push(colBox(0.06, 0.2, 0.62, s * 1.04, 0.52, -0.78, new THREE.Color(0x040405))); // side air intake
          trimParts.push(colBox(0.03, 0.03, 0.62, s * 1.07, 0.63, -0.78, carbon)); // intake lip
          trimParts.push(tinted(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 12).rotateX(Math.PI / 2).translate(s * 0.32, 0.4, -2.5), new THREE.Color(0x8a8d94))); // exhaust tips
        }
        for (const s of [-1, 1]) trimParts.push(colBox(0.09, 0.1, 2.1, s * 1.04, 0.3, 0.02, carbon)); // side skirts
        for (const x of [-0.45, -0.15, 0.15, 0.45]) trimParts.push(colBox(0.03, 0.16, 0.5, x, 0.32, -2.3, carbon)); // diffuser fins
        trimParts.push(colBox(2.0, 0.05, 0.38, 0, 1.12, -2.1, carbon)); // GT wing
        for (const s of [-1, 1]) {
          trimParts.push(colBox(0.04, 0.22, 0.44, s * 1.0, 1.08, -2.1, carbon)); // end plates
          trimParts.push(colBox(0.05, 0.3, 0.1, s * 0.55, 0.96, -2.12, carbon)); // wing posts
        }
      }
      if (shape === 'taxi') trimParts.push(colBox(0.9, 0.06, 0.4, 0, spec.cabin[2]![3] + 0.03, -0.3, dark));
      if (kind === 'cop') {
        trimParts.push(colBox(1.25, 0.08, 0.36, 0, 1.36, -0.3, dark));
        trimParts.push(colBox(1.7, 0.42, 0.08, 0, 0.5, spec.head[1] + 0.12, new THREE.Color(0x111214))); // push bar
      }
      const trimG = mergeGeometries(trimParts, false)!;
      const head = mergeGeometries(
        [
          ...[-1, 1].flatMap((s) => [colBox(0.44, 0.05, 0.05, s * 0.6, spec.head[0], spec.head[1], white), colBox(0.06, 0.12, 0.05, s * 0.8, spec.head[0] - 0.04, spec.head[1] - 0.04, white)]),
          ...(sport ? [colBox(1.1, 0.02, 0.04, 0, spec.head[0] + 0.05, spec.head[1] - 0.06, white)] : []), // LED strip across the nose
          ...[-1, 1].flatMap((s) => [colBox(0.07, 0.07, 0.04, s * 0.5, spec.head[0] - 0.05, spec.head[1] + 0.03, white), colBox(0.07, 0.07, 0.04, s * 0.68, spec.head[0] - 0.05, spec.head[1] + 0.03, white)]), // projector lamps
        ],
        false,
      )!;
      const tail = mergeGeometries([colBox(1.5, 0.06, 0.05, 0, spec.tail[0], spec.tail[1], white), ...(sport ? [colBox(1.6, 0.02, 0.05, 0, spec.tail[0] - 0.12, spec.tail[1] + 0.02, white)] : []), colBox(0.08, 0.14, 0.05, 0.74, spec.tail[0] - 0.03, spec.tail[1] + 0.02, white), colBox(0.08, 0.14, 0.05, -0.74, spec.tail[0] - 0.03, spec.tail[1] + 0.02, white)], false)!;
      geo = { paint, glass, wheel, trim: trimG, head, tail };
      geoCache.set(key, geo);
    }
    if (!this.carShadow) this.carShadow = new THREE.MeshBasicMaterial({ color: 0x000000, map: this.glow, transparent: true, opacity: 0.85, depthWrite: false });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 6.6).rotateX(-Math.PI / 2), this.carShadow);
    shadow.position.y = 0.05;
    shadow.renderOrder = -1;
    noMirror(shadow);
    g.add(shadow);
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 4.9).rotateX(-Math.PI / 2), this.carShadow);
    contact.position.y = 0.055;
    contact.renderOrder = -1;
    noMirror(contact);
    g.add(contact);
    g.add(new THREE.Mesh(geo.paint, this.carPaint));
    g.add(new THREE.Mesh(geo.glass, this.carGlass));
    g.add(new THREE.Mesh(geo.trim, this.carTrim));
    const wheels: THREE.Mesh[] = [];
    for (const [x, z] of [
      [-(sport ? 0.92 : 0.86), spec.wheelZ[0]],
      [sport ? 0.92 : 0.86, spec.wheelZ[0]],
      [-(sport ? 0.94 : 0.86), spec.wheelZ[1]],
      [sport ? 0.94 : 0.86, spec.wheelZ[1]],
    ] as const) {
      const w = new THREE.Mesh(geo.wheel, this.carWheel);
      w.position.set(x, wr, z);
      g.add(w);
      wheels.push(w);
    }
    const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff4e0).multiplyScalar(2.2) });
    g.add(new THREE.Mesh(geo.head, headMat));
    const brake = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1020).multiplyScalar(1.4) });
    g.add(new THREE.Mesh(geo.tail, brake));
    // everything so far is the code-built body: a loaded model can replace it
    for (const c of g.children) c.userData.body = true;
    // light on the wet road: red behind, a soft white pool ahead
    if (!this.carGlowRed) {
      this.carGlowRed = new THREE.MeshBasicMaterial({ map: this.glow, color: new THREE.Color(0xff1a24).multiplyScalar(0.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      this.carGlowWhite = new THREE.MeshBasicMaterial({ map: this.glow, color: new THREE.Color(0xfff0d8).multiplyScalar(0.14), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    }
    const redPool = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.8).rotateX(-Math.PI / 2), this.carGlowRed);
    redPool.position.set(0, 0.06, spec.tail[1] - 1.4);
    redPool.renderOrder = -1;
    noMirror(redPool);
    g.add(redPool);
    if (!sport) {
      const whitePool = new THREE.Mesh(new THREE.PlaneGeometry(4, 9).rotateX(-Math.PI / 2), this.carGlowWhite!);
      whitePool.position.set(0, 0.06, spec.head[1] + 5);
      whitePool.renderOrder = -1;
      noMirror(whitePool);
      g.add(whitePool);
    }
    if (shape === 'taxi') {
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.28), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc838).multiplyScalar(1.1) }));
      sign.position.set(0, spec.cabin[2]![3] + 0.17, -0.3);
      g.add(sign);
    }
    const out: CarMesh = { group: g, brake, wheels };
    g.userData.spec = { kind, shape, color };
    if (kind === 'cop') {
      out.red = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1a2a).multiplyScalar(4) });
      out.blue = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2a5bff).multiplyScalar(4) });
      const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.12, 0.28), out.red);
      l1.position.set(-0.32, 1.46, -0.3);
      const l2 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.12, 0.28), out.blue);
      l2.position.set(0.32, 1.46, -0.3);
      g.add(l1, l2);
    }
    if (sport) {
      const fg = new THREE.ConeGeometry(0.14, 1.1, 8);
      fg.rotateX(-Math.PI / 2);
      fg.translate(0, 0, -0.55);
      const fm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x6aa8ff).multiplyScalar(4), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
      const flame = new THREE.Mesh(fg, fm);
      flame.position.set(0.42, 0.42, -2.46);
      const f2 = new THREE.Mesh(fg, fm);
      f2.position.set(-0.84, 0, 0);
      flame.add(f2);
      flame.visible = false;
      g.add(flame);
      out.flame = flame;
    }
    return out;
  }

  /**
   * The hero car: "Fictional supercar - V12 Goblin" by ollitei (Sketchfab, CC BY 4.0).
   * Loaded after start; until it arrives (or if it fails) the code-built car is shown.
   */
  private async loadHero() {
    let gltf;
    try {
      gltf = await gltfLoader().loadAsync(`${import.meta.env.BASE_URL}models/goblin.glb`);
    } catch {
      return;
    }
    const model = gltf.scene;
    const hero = new THREE.Group();
    const turn = new THREE.Group();
    turn.add(model);
    hero.add(turn);
    hero.updateMatrixWorld(true);
    const at = (n: string) => model.getObjectByName(n)?.getWorldPosition(new THREE.Vector3());
    const fl = at('car_wheel_FL');
    const bl = at('car_wheel_BL');
    if (!fl || !bl) return;
    // face +z like the rest of the game, at its real size (the file is in odd units)
    turn.rotation.y = -Math.atan2(fl.x - bl.x, fl.z - bl.z);
    hero.updateMatrixWorld(true);
    const raw = new THREE.Box3();
    model.traverse((o) => {
      if (o instanceof THREE.Mesh && /car_body_car_body/.test(o.name)) raw.expandByObject(o);
    });
    const rs = raw.getSize(new THREE.Vector3());
    turn.scale.setScalar(4.78 / Math.max(rs.x, rs.z));
    hero.updateMatrixWorld(true);
    // centre between the axles, tyres on the road
    const tyres = new THREE.Box3();
    const body = new THREE.Box3();
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (/tire/.test(o.name)) tyres.expandByObject(o);
      if (/car_body_car_body|clearcoat/.test(o.name)) body.expandByObject(o);
    });
    const c = new THREE.Vector3();
    body.getCenter(c);
    turn.position.set(-c.x, -tyres.min.y, -c.z);
    hero.updateMatrixWorld(true);
    // wheels spin round their own centre on the car's x axis
    const wheels: THREE.Object3D[] = [];
    for (const k of ['FL', 'FR', 'BL', 'BR']) {
      const w = model.getObjectByName(`car_wheel_${k}`);
      if (!w) continue;
      const centre = new THREE.Box3().setFromObject(w).getCenter(new THREE.Vector3());
      const pivot = new THREE.Group();
      pivot.position.copy(centre);
      hero.add(pivot);
      pivot.updateMatrixWorld(true);
      pivot.attach(w);
      wheels.push(pivot);
    }
    // The file uses the old specular-glossiness materials, which three.js no longer reads,
    // so rebuild them from the file's own textures.
    // Textures are found by material name and slot, never by position: compressing the file renumbers them.
    type Json = { [k: string]: unknown };
    const find = (o: unknown, slot: string): number | null => {
      if (!o || typeof o !== 'object') return null;
      for (const [k, v] of Object.entries(o as Json)) {
        if (k === slot && v && typeof (v as Json).index === 'number') return (v as Json).index as number;
        const got = find(v, slot);
        if (got !== null) return got;
      }
      return null;
    };
    const mats0 = (gltf.parser.json as { materials?: Json[] }).materials ?? [];
    const tex = async (mat: string, slot: string, srgb = false) => {
      const i = find(mats0.find((m) => m.name === mat), slot);
      if (i === null) return null;
      const t = (await gltf.parser.getDependency('texture', i)) as THREE.Texture;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const [tyreN, tyreAO, bodyMap, bodyAO, shadowMap] = await Promise.all([
      tex('car_tire', 'normalTexture'),
      tex('car_tire', 'occlusionTexture'),
      tex('car_body', 'diffuseTexture', true),
      tex('car_body', 'occlusionTexture'),
      tex('car_shadow', 'diffuseTexture', true),
    ]);
    const mats: Record<string, THREE.Material> = {
      car_tire: new THREE.MeshStandardMaterial({ name: 'tyre', color: 0x161616, roughness: 0.85, normalMap: tyreN, aoMap: tyreAO }),
      car_body: new THREE.MeshPhysicalMaterial({ name: 'detail', color: 0xa8a8a8, map: bodyMap, aoMap: bodyAO, metalness: 0.35, roughness: 0.38, clearcoat: 0.5, envMapIntensity: 2.4 }),
      car_glass: new THREE.MeshPhysicalMaterial({ name: 'glass', color: 0x030607, metalness: 0.3, roughness: 0.03, clearcoat: 1, transparent: true, opacity: 0.82, envMapIntensity: 4.5 }),
      // the gloss shell is the paint: ours is deep crimson
      clearcoat: new THREE.MeshPhysicalMaterial({ name: 'paint', color: 0x7a0a16, aoMap: bodyAO, metalness: 0.55, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 3.2 }),
      car_shadow: new THREE.MeshBasicMaterial({ name: 'shadow', color: 0x000000, map: shadowMap, transparent: true, depthWrite: false }),
    };
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const old = o.material as THREE.Material;
      const m = mats[old.name];
      if (m) {
        o.material = m;
        old.dispose();
      }
      if (/shadow/.test(o.name)) o.renderOrder = -1;
    });
    // swap: hide the code-built body, keep lights, underglow and flames
    const g = this.player.group;
    for (const ch of g.children) if (ch.userData.body) ch.visible = false;
    g.add(hero);
    this.player.wheels = wheels;
    this.heroModel = model;
    const dmg = new CarDamage(g, (m) => /clearcoat|car_body_car_body|car_glass/.test(m.name), false);
    for (const m of [mats.clearcoat, mats.car_body, mats.car_glass]) scuffable(m!, dmg.unitsPerMetre);
    this.player.dmg = dmg;
  }
  heroModel: THREE.Object3D | null = null;

  // ------------------------------------------------------------------ runtime
  copMesh(i: number): CarMesh {
    while (this.chase.length <= i) {
      const cm = this.makeCar(0x0a0a0c, 'cop');
      this.dressCar(cm);
      this.scene.add(cm.group);
      this.chase.push(cm);
      this.copMeshes.push(cm);
    }
    return this.chase[i]!;
  }
  hideCops(from: number) {
    for (let i = from; i < this.chase.length; i++) this.chase[i]!.group.visible = false;
  }
  civMesh(i: number, color: number): CarMesh {
    while (this.civs.length <= i) {
      const k = this.civs.length;
      const shape: CarShape = k % 6 === 2 ? 'taxi' : (['sedan', 'muscle', 'hatch', 'suv', 'sedan'] as const)[k % 5]!;
      const cm = this.makeCar(shape === 'taxi' ? 0xd8a420 : color, 'civ', shape);
      this.dressCar(cm);
      this.scene.add(cm.group);
      this.civs.push(cm);
    }
    return this.civs[i]!;
  }

  // ------------------------------------------------------------------ real car models for police and traffic
  /**
   * Police and traffic cars by Daniel Zhabotinsky (Sketchfab, CC BY 4.0):
   * Negotiator '80 Cop Cruiser, Negotiator '80, Fairheaven LT '80 and its Taxi.
   * Each is merged into one mesh per material and shared by every car of that kind.
   */
  private templates = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material; body: boolean }[]>();
  private lightTop = new Map<string, THREE.Vector3>();
  private paintCache = new Map<string, THREE.Material>();

  // ------------------------------------------------------------------ modular kit buildings
  /**
   * Pieces in public/models/city-kit.glb, in scene order (Quaternius Downtown City
   * MegaKit, CC0). Each is a 2 m or 4 m wide, 3 m (or 1 m) tall slice of facade
   * whose front sits at local z = 0, facing +z.
   */
  private static readonly KIT = [
    'Brick_Plain_3', 'Brick_Window_Trim_Single', 'Brick_Window_Square_Single', 'Brick_RedWhite_DoubleWindow', 'Brick_TopTrim',
    'Brick_Inset', 'Brick_Inset_Window', 'Brick_Inset_Window_Curved_Small',
    'Metal_Plain_3', 'Metal_FullWindow', 'Metal_Window_Half', 'Metal_Window',
    'Trim_Plain_3', 'Trim_Window',
    'Metal_FirstFloor_Window', 'Metal_FirstFloor_Wall', 'Trim_FirstFloor_Window_001', 'Trim_FirstFloor_Wall', 'DoorFrame_Metal_Single', 'Door_2',
    'Metal_Plain_1', 'Brick_Plain_1',
    'Cornice_Brick_Center', 'Cornice_Metal_Center', 'Cornice_Trim_Center',
    'Brick_Column_Small', 'Metal_Column_Small_Center', 'Trim_Column_Center', 'Prop_ACUnit',
  ] as const;
  /** width x height of each piece's front, for the far-away picture cards (0 = no card) */
  private static kitSize(name: string): [number, number] {
    if (/Column|Door_2|ACUnit/.test(name)) return [0, 0];
    if (/Cornice|_1$/.test(name)) return [2, 1];
    if (/DoubleWindow|^Brick_Inset|^Metal_Window$/.test(name)) return [4, 3];
    return [2, 3];
  }
  /** facade styles: what each floor is made of */
  private static readonly KIT_STYLES = [
    { wall: 'Brick_Plain_3', win: ['Brick_Window_Trim_Single', 'Brick_Window_Square_Single'], win4: ['Brick_RedWhite_DoubleWindow'], cornice: 'Cornice_Brick_Center', col: 'Brick_Column_Small', shop: 'Trim_FirstFloor_Window_001', shopWall: 'Trim_FirstFloor_Wall', fascia: 'Brick_Plain_1', pilasters: true },
    { wall: '', win: [], win4: ['Brick_Inset_Window', 'Brick_Inset_Window_Curved_Small'], wall4: 'Brick_Inset', cornice: 'Cornice_Trim_Center', col: 'Trim_Column_Center', shop: 'Metal_FirstFloor_Window', shopWall: 'Metal_FirstFloor_Wall', fascia: 'Metal_Plain_1', pilasters: false },
    { wall: 'Metal_Plain_3', win: ['Metal_FullWindow', 'Metal_Window_Half'], win4: ['Metal_Window'], cornice: 'Cornice_Metal_Center', col: 'Metal_Column_Small_Center', shop: 'Metal_FirstFloor_Window', shopWall: 'Metal_FirstFloor_Wall', fascia: 'Metal_Plain_1', pilasters: false },
    { wall: 'Trim_Plain_3', win: ['Trim_Window'], win4: [], cornice: 'Cornice_Trim_Center', col: 'Trim_Column_Center', shop: 'Trim_FirstFloor_Window_001', shopWall: 'Trim_FirstFloor_Wall', fascia: 'Brick_Plain_1', pilasters: false },
  ] as { wall: string; win: string[]; win4: string[]; wall4?: string; cornice: string; col: string; shop: string; shopWall: string; fascia: string; pilasters: boolean }[];

  /** planned kit buildings: per building, its pieces; street faces can go full detail */
  private kitChunks: { x: number; z: number; r: number; farOnly: boolean; items: { p: number; m: THREE.Matrix4 }[] }[] = [];

  /** Lay out one lot's facades from kit pieces. Returns the roof height. */
  /** shop signs planned with the kit lots, built into the city geometry right after */
  kitSigns: { x: number; y: number; z: number; nx: number; nz: number; w: number; h: number; i: number; blade: boolean }[] = [];

  private planKitLot(lx: number, lz: number, lw: number, ld: number, lotStyle: FacadeStyle, h: number, street: { s: boolean; n: boolean; w: boolean; e: boolean }, r: () => number, podium = false): number {
    const K = HeatScene.KIT as readonly string[];
    const idx = (n: string) => K.indexOf(n);
    const st = HeatScene.KIT_STYLES[lotStyle === 'brick' ? (r() < 0.75 ? 0 : 3) : lotStyle === 'concrete' ? (r() < 0.6 ? 1 : 0) : lotStyle === 'office' ? (r() < 0.5 ? 2 : 1) : 2]!;
    const floors = podium ? 0 : Math.min(12, Math.max(2, Math.round(h / 4)));
    const y0 = 0.3;
    const top = podium ? y0 + 5 : y0 + 4 + floors * 3;
    // one bay rhythm for the whole building so windows line up floor to floor
    const pattern = Math.floor(r() * 4);
    const win = st.win.length ? st.win[Math.floor(r() * st.win.length)]! : '';
    const win4 = st.win4.length ? st.win4[Math.floor(r() * st.win4.length)]! : '';
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const faces = [
      { on: street.s, ax: lx, az: lz, dx: 1, dz: 0, len: lw, nx: 0, nz: -1 },
      { on: street.n, ax: lx, az: lz + ld, dx: 1, dz: 0, len: lw, nx: 0, nz: 1 },
      { on: street.w, ax: lx, az: lz, dx: 0, dz: 1, len: ld, nx: -1, nz: 0 },
      { on: street.e, ax: lx + lw, az: lz, dx: 0, dz: 1, len: ld, nx: 1, nz: 0 },
    ];
    const near: { p: number; m: THREE.Matrix4 }[] = [];
    const far: { p: number; m: THREE.Matrix4 }[] = [];
    for (const f of faces) {
      const out = f.on ? near : far;
      q.setFromAxisAngle(up, Math.atan2(f.nx, f.nz));
      const at = (name: string, t: number, y: number, push = 0) => {
        const p = idx(name);
        if (p < 0) return;
        out.push({ p, m: new THREE.Matrix4().compose(new THREE.Vector3(f.ax + f.dx * t + f.nx * push, y, f.az + f.dz * t + f.nz * push), q, one) });
      };
      const bays = Math.round(f.len / 4);
      const doorBay = Math.floor(r() * bays);
      for (let b = 0; b < bays; b++) {
        const t0 = b * 4;
        // ground floor: shop windows, a door now and then, a sign band above
        if (b === doorBay || (bays > 4 && r() < 0.12)) {
          at('DoorFrame_Metal_Single', t0 + 1, y0);
          at('Door_2', t0 + 1.5, y0, -0.1);
          at(r() < 0.3 ? st.shopWall : st.shop, t0 + 3, y0);
        } else {
          at(r() < 0.12 ? st.shopWall : st.shop, t0 + 1, y0);
          at(r() < 0.12 ? st.shopWall : st.shop, t0 + 3, y0);
        }
        at(st.fascia, t0 + 1, y0 + 3);
        at(st.fascia, t0 + 3, y0 + 3);
        if (podium) {
          at(st.fascia, t0 + 1, y0 + 4);
          at(st.fascia, t0 + 3, y0 + 4);
        }
        if (f.on) {
          const cx = f.ax + f.dx * (t0 + 2) + f.nx * 0.07;
          const cz = f.az + f.dz * (t0 + 2) + f.nz * 0.07;
          if (r() < 0.8) this.kitSigns.push({ x: cx, y: y0 + 3.5, z: cz, nx: f.nx, nz: f.nz, w: 3.7, h: 0.7, i: Math.floor(r() * SIGN_CELLS), blade: false });
          if (r() < 0.14) {
            // blade sign sticking out from the wall, readable down the street
            const bx = f.ax + f.dx * t0 + f.nx * 0.55;
            const bz = f.az + f.dz * t0 + f.nz * 0.55;
            const cell = Math.floor(r() * SIGN_CELLS);
            for (const sd of [1, -1]) this.kitSigns.push({ x: bx, y: y0 + 5.2, z: bz, nx: f.dx * sd, nz: f.dz * sd, w: 0.62, h: 2.6, i: cell, blade: true });
          }
        }
        // upper floors, same column layout on every floor
        const end = b === 0 || b === bays - 1;
        for (let fl = 0; fl < floors; fl++) {
          const y = y0 + 4 + fl * 3;
          const use4 = win4 && (pattern === 0 || (pattern === 1 && !end) || !win);
          if (use4) {
            at(st.wall4 && pattern === 2 && end ? st.wall4 : win4, t0 + 2, y);
          } else {
            const a = pattern === 3 && end && b === 0 ? st.wall : win;
            const c = pattern === 3 && end && b === bays - 1 ? st.wall : win;
            at(a || st.wall4 || '', t0 + 1, y);
            at(c || st.wall4 || '', t0 + 3, y);
          }
          if (f.on && r() < 0.07) at('Prop_ACUnit', t0 + 1 + Math.floor(r() * 2) * 2, y + 0.55);
        }
        if (st.pilasters && b > 0) for (let fl = 0; fl < floors; fl++) at(st.col, t0, y0 + 4 + fl * 3);
        if (!podium) {
          at(st.cornice, t0 + 1, top - 1 + 0.01);
          at(st.cornice, t0 + 3, top - 1 + 0.01);
        }
      }
      // a column up each corner hides the seam where two faces meet
      for (let fl = 0; fl < floors + 1; fl++) {
        at(st.col, 0, y0 + fl * 3);
        at(st.col, f.len, y0 + fl * 3);
      }
    }
    const cx = lx + lw / 2;
    const cz = lz + ld / 2;
    const rad = Math.hypot(lw, ld) / 2;
    if (near.length) this.kitChunks.push({ x: cx, z: cz, r: rad, farOnly: false, items: near });
    if (far.length) this.kitChunks.push({ x: cx, z: cz, r: rad, farOnly: true, items: far });
    return top;
  }

  private kitMats = new Map<THREE.Material, THREE.Material>();
  /** Night look for the kit's materials: lit rooms behind the glass, glossy glass. */
  private fixKitMat(m: THREE.Material): THREE.Material {
    let out = this.kitMats.get(m);
    if (out) return out;
    const sm = m as THREE.MeshStandardMaterial;
    sm.vertexColors = false; // the kit stores a wear mask there, not colour
    sm.side = THREE.FrontSide;
    const n = sm.name ?? '';
    out = sm;
    if (/FakeInterior/i.test(n)) out = this.roomMaterial();
    if (/Glass/i.test(n)) {
      // clear glass: a little reflection at grazing angles, the room shows through
      const pm = sm as THREE.MeshPhysicalMaterial;
      if (pm.isMeshPhysicalMaterial) {
        pm.transmission = 0; // the kit's glass is "transmissive": that pass renders black here
        pm.thickness = 0;
      }
      sm.color.set(0x9aa6b4);
      sm.roughness = 0.04;
      sm.metalness = 0;
      sm.envMapIntensity = 1.2;
      sm.transparent = true;
      sm.opacity = 0.22;
      sm.depthWrite = false;
    }
    if (/Brick|Trim|Concrete/i.test(n)) sm.envMapIntensity = 0.5;
    this.kitMats.set(m, out);
    return out;
  }

  private roomMat: THREE.MeshBasicMaterial | null = null;
  /**
   * INTERIOR MAPPING for the kit's windows: a ray from the camera is traced into
   * a 2.9 m x 2.8 m x 3.5 m box behind the glass, and the hit point is looked up
   * in a one-point-perspective picture of a room (the kit's own room images).
   * So each window shows a room with depth that shifts as you drive past.
   * Rooms vary per window: two lit rooms, a dark one, brightness and warmth.
   */
  private roomMaterial(): THREE.MeshBasicMaterial {
    if (this.roomMat) return this.roomMat;
    const tl = new THREE.TextureLoader();
    const load = (f: string) => {
      const t = tl.load(`${import.meta.env.BASE_URL}models/rooms/${f}.jpg`);
      t.flipY = false; // glTF uv: v = 0 at the top of the picture
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const lit1 = load('lit1');
    const lit2 = load('lit2');
    const dark = load('dark');
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.room1 = { value: lit1 };
      sh.uniforms.room2 = { value: lit2 };
      sh.uniforms.room3 = { value: dark };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vT; varying vec3 vN; varying vec3 vSeed; varying vec2 vRUv;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          mat4 rm = modelMatrix;
          #ifdef USE_INSTANCING
            rm = modelMatrix * instanceMatrix;
          #endif
          vWPos = (rm * vec4(transformed, 1.0)).xyz;
          vT = normalize(mat3(rm) * vec3(1.0, 0.0, 0.0));
          vN = normalize(mat3(rm) * vec3(0.0, 0.0, 1.0));
          vSeed = rm[3].xyz;
          vRUv = uv;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D room1, room2, room3; varying vec3 vWPos; varying vec3 vT; varying vec3 vN; varying vec3 vSeed; varying vec2 vRUv;')
        .replace(
          '#include <map_fragment>',
          `{
            vec3 V = normalize(vWPos - cameraPosition);
            vec3 d = vec3(dot(V, vT) / 2.86, -V.y / 2.78, max(-dot(V, vN), 0.03) / 3.5);
            vec3 p = vec3(vRUv, 0.0);
            float tx = ((d.x > 0.0 ? 1.0 : 0.0) - p.x) / (abs(d.x) < 1e-4 ? 1e-4 : d.x);
            float ty = ((d.y > 0.0 ? 1.0 : 0.0) - p.y) / (abs(d.y) < 1e-4 ? 1e-4 : d.y);
            float tz = 1.0 / d.z;
            vec3 hp = p + d * min(min(tx, ty), tz);
            // the pictures are one-point perspective: the back wall fills the middle 58%
            float k = 1.0 / (1.0 + clamp(hp.z, 0.0, 1.0) * (1.0 / 0.586 - 1.0));
            vec2 iuv = 0.5 + (hp.xy - 0.5) * k;
            // one room per window: pick it from where the window is
            float h = fract(sin(dot(floor(vSeed + 0.5), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            // about four in ten rooms have the lights on at this hour
            // (shops at street level are mostly still open)
            float on = vSeed.y < 3.0 ? 0.8 : 0.42;
            vec3 rc = h < on * 0.5 ? texture2D(room1, iuv).rgb : h < on ? texture2D(room2, iuv).rgb : texture2D(room3, iuv).rgb;
            float lit = h < on ? 0.6 + 0.4 * fract(h * 7.31) : 0.12 + 0.22 * fract(h * 5.17);
            vec3 warm = mix(vec3(1.05, 0.9, 0.72), vec3(0.85, 0.95, 1.08), step(0.6, fract(h * 3.7)));
            diffuseColor.rgb = rc * lit * warm;
          }`,
        );
    };
    mat.customProgramCacheKey = () => 'kit-room';
    this.roomMat = mat;
    return mat;
  }

  private kitNearMeshes: THREE.InstancedMesh[][] = [];
  private kitCards: THREE.InstancedMesh | null = null;
  private kitCardRect: THREE.InstancedBufferAttribute | null = null;
  private kitRects: (THREE.Vector4 | null)[] = [];
  private kitNearKey = '';
  private kitLodT = 0;
  private kitNear = 60;

  /** Load the kit, bake a picture of every piece for far away, and instance it all. */
  private async loadKit() {
    if (!this.kitChunks.length) return;
    let gltf;
    try {
      gltf = await gltfLoader().loadAsync(`${import.meta.env.BASE_URL}models/city-kit.glb`);
    } catch (e) {
      console.warn('city kit failed to load', e);
      return;
    }
    const K = HeatScene.KIT;
    const counts = new Array<number>(K.length).fill(0);
    let cards = 0;
    for (const c of this.kitChunks)
      for (const it of c.items) {
        counts[it.p]!++;
        if (HeatScene.kitSize(K[it.p]!)[0]) cards++;
      }
    // atlas of piece pictures: 64 px per metre, shelf-packed
    const PX = 64;
    const AW = 2048;
    const AH = 1024;
    const rt = new THREE.WebGLRenderTarget(AW, AH, { type: THREE.HalfFloatType, samples: 4 });
    rt.texture.generateMipmaps = true;
    rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    const R = this.renderer;
    const prevT = R.getRenderTarget();
    const prevClear = R.getClearColor(new THREE.Color());
    const prevAlpha = R.getClearAlpha();
    R.setRenderTarget(rt);
    R.setClearColor(0x000000, 1);
    R.clear();
    const bake = new THREE.Scene();
    bake.add(new THREE.HemisphereLight(0x8a96b4, 0x2a2420, 1.1));
    const key = new THREE.DirectionalLight(0xffc890, 1.2);
    key.position.set(0, 2, 6);
    bake.add(key);
    let sx = 0;
    let sy = 0;
    let rowH = 0;
    const PAD = 6;
    gltf.scenes.slice(0, K.length).forEach((root, p) => {
      root.updateMatrixWorld(true);
      const parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        geo.deleteAttribute('color');
        const ms = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        if (ms.length === 1) parts.push({ geo, mat: this.fixKitMat(ms[0]!) });
        else
          for (const g of geo.groups) {
            const sub = geo.clone();
            sub.setIndex(Array.from(geo.index!.array as ArrayLike<number>).slice(g.start, g.start + g.count));
            sub.clearGroups();
            parts.push({ geo: sub, mat: this.fixKitMat(ms[g.materialIndex ?? 0]!) });
          }
      });
      const nearMeshes = parts.map((pt) => {
        const im = new THREE.InstancedMesh(pt.geo, pt.mat, Math.max(1, counts[p]!));
        im.count = 0;
        im.visible = false;
        noMirror(im);
        this.scene.add(im);
        return im;
      });
      this.kitNearMeshes.push(nearMeshes);
      // FAR: render the piece's front into its cell of the atlas
      const [w, hh] = HeatScene.kitSize(K[p]!);
      if (!w) {
        this.kitRects.push(null);
        return;
      }
      const cw = w * PX;
      const ch = hh * PX;
      if (sx + cw > AW) {
        sx = 0;
        sy += rowH + PAD;
        rowH = 0;
      }
      const tmp = parts.map((pt) => new THREE.Mesh(pt.geo, pt.mat));
      bake.add(...tmp);
      const cam = new THREE.OrthographicCamera(-w / 2, w / 2, hh, 0, 0.1, 20);
      cam.position.set(0, 0, 10);
      cam.lookAt(0, 0, 0);
      rt.viewport.set(sx, sy, cw, ch);
      rt.scissor.set(sx, sy, cw, ch);
      rt.scissorTest = true;
      R.setRenderTarget(rt);
      R.render(bake, cam);
      bake.remove(...tmp);
      this.kitRects.push(new THREE.Vector4(sx / AW, sy / AH, cw / AW, ch / AH));
      sx += cw + PAD;
      rowH = Math.max(rowH, ch);
    });
    rt.scissorTest = false;
    rt.viewport.set(0, 0, AW, AH);
    rt.scissor.set(0, 0, AW, AH);
    R.setRenderTarget(prevT);
    R.setClearColor(prevClear, prevAlpha);
    // one instanced quad for every far piece; each instance picks its cell of the atlas
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0.02);
    this.kitCardRect = new THREE.InstancedBufferAttribute(new Float32Array(cards * 4), 4);
    quad.setAttribute('uvRect', this.kitCardRect);
    const cardMat = new THREE.MeshBasicMaterial({ map: rt.texture });
    cardMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 uvRect;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = uvRect.xy + uv * uvRect.zw;');
    };
    cardMat.customProgramCacheKey = () => 'kit-card';
    this.kitCards = new THREE.InstancedMesh(quad, cardMat, Math.max(1, cards));
    this.kitCards.count = 0;
    noMirror(this.kitCards);
    this.scene.add(this.kitCards);
    {
      // every piece as a card, for the mirror pass only
      const q2 = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0.02);
      const rects = new THREE.InstancedBufferAttribute(new Float32Array(cards * 4), 4);
      q2.setAttribute('uvRect', rects);
      const all = new THREE.InstancedMesh(q2, cardMat, Math.max(1, cards));
      const sc = new THREE.Matrix4();
      const tm = new THREE.Matrix4();
      let k = 0;
      for (const c of this.kitChunks)
        for (const it of c.items) {
          const rc = this.kitRects[it.p];
          if (!rc) continue;
          const [w, h] = HeatScene.kitSize(K[it.p]!);
          all.setMatrixAt(k, tm.multiplyMatrices(it.m, sc.makeScale(w, h, 1)));
          rects.setXYZW(k, rc.x, rc.y, rc.z, rc.w);
          k++;
        }
      all.count = k;
      all.computeBoundingSphere();
      all.layers.set(MIRROR_ONLY);
      this.scene.add(all);
      this.reflectShow.push(all);
    }
    this.kitNearKey = '-';
    this.kitLodT = 0;
  }

  /** Street faces near the camera get full pieces; everything else is a picture card. */
  private updateKitLod(dt: number) {
    if (!this.kitCards) return;
    this.kitLodT -= dt;
    if (this.kitLodT > 0) return;
    this.kitLodT = 0.25;
    const cp = this.camera.position;
    const nearSet: number[] = [];
    this.kitChunks.forEach((c, i) => {
      if (!c.farOnly && Math.hypot(c.x - cp.x, c.z - cp.z) - c.r < this.kitNear) nearSet.push(i);
    });
    const keyNow = nearSet.join(',');
    if (keyNow === this.kitNearKey) return;
    this.kitNearKey = keyNow;
    const isNear = new Set(nearSet);
    const K = HeatScene.KIT;
    const n = new Array<number>(K.length).fill(0);
    const scale = new THREE.Matrix4();
    const tmp = new THREE.Matrix4();
    let fi = 0;
    const rect = this.kitCardRect!;
    this.kitChunks.forEach((c, i) => {
      const nearC = isNear.has(i);
      for (const it of c.items) {
        if (nearC) {
          for (const im of this.kitNearMeshes[it.p]!) im.setMatrixAt(n[it.p]!, it.m);
          n[it.p]!++;
        } else {
          const rc = this.kitRects[it.p];
          if (!rc) continue;
          const [w, h] = HeatScene.kitSize(K[it.p]!);
          scale.makeScale(w, h, 1);
          this.kitCards!.setMatrixAt(fi, tmp.multiplyMatrices(it.m, scale));
          rect.setXYZW(fi, rc.x, rc.y, rc.z, rc.w);
          fi++;
        }
      }
    });
    this.kitNearMeshes.forEach((ms, p) => {
      for (const im of ms) {
        im.count = n[p]!;
        im.visible = n[p]! > 0;
        im.instanceMatrix.needsUpdate = true;
        if (n[p]) im.computeBoundingSphere();
      }
    });
    this.kitCards.count = fi;
    this.kitCards.instanceMatrix.needsUpdate = true;
    rect.needsUpdate = true;
    this.kitCards.computeBoundingSphere();
  }

  /** slots for real buildings: type 0 large, 1 medium, 2 small; x,z of the front-centre; rot; sx scale */
  private realSlots: { type: number; x: number; z: number; rot: number; sx: number; sz: number; s: number }[] = [];
  /** footprint of each model: width along the street, depth into the lot */
  private static readonly REAL_W = [20.6, 15.1, 12.5];
  private static readonly REAL_D = [16.6, 13.1, 14.5];

  /** Plan rows of real buildings along the lot's street edges. Returns false if nothing fits. */
  private planRealLot(lx: number, lz: number, lw: number, ld: number, blockZ0: number, blockZ1: number, r: () => number): boolean {
    const sides: (-1 | 1)[] = [];
    if (Math.abs(lz - blockZ0) < 2.5) sides.push(-1);
    if (Math.abs(lz + ld - blockZ1) < 2.5) sides.push(1);
    if (!sides.length || lw < 11) return false;
    const depth = sides.length === 2 ? ld / 2 - 0.4 : ld - 0.4;
    const planned: typeof this.realSlots = [];
    for (const side of sides) {
      const row: number[] = [];
      let left = lw;
      while (left >= 11) {
        const fit = [0, 1, 2].filter((t) => HeatScene.REAL_W[t]! <= left * 1.18);
        if (!fit.length) break;
        const t = fit[Math.floor(r() * fit.length)]!;
        row.push(t);
        left -= HeatScene.REAL_W[t]!;
      }
      if (!row.length) continue;
      const sum = row.reduce((a, t) => a + HeatScene.REAL_W[t]!, 0);
      const sx = Math.min(1.25, Math.max(0.82, lw / sum));
      let x = lx + (lw - sum * sx) / 2;
      for (const t of row) {
        const w = HeatScene.REAL_W[t]! * sx;
        const s = 0.95 + r() * 0.25; // a little height variety
        const sz = Math.min(1.1, depth / HeatScene.REAL_D[t]!);
        // the model's front is at local z = 0 and it extends toward -z
        planned.push({ type: t, x: x + w / 2, z: side === -1 ? lz : lz + ld, rot: side === -1 ? Math.PI : 0, sx, sz, s });
        x += w;
      }
    }
    if (!planned.length) return false;
    this.realSlots.push(...planned);
    return true;
  }

  /** Load the real buildings and instance them into every planned slot. */
  private async loadRealBuildings() {
    if (!this.realSlots.length) return;
    let gltf;
    try {
      gltf = await gltfLoader().loadAsync(`${import.meta.env.BASE_URL}models/city-buildings.glb`);
    } catch (e) {
      console.warn('city buildings failed to load', e);
      return;
    }
    const mats = new Map<THREE.Material, THREE.Material>();
    const fixMat = (m: THREE.Material): THREE.Material => {
      let out = mats.get(m);
      if (out) return out;
      const sm = m as THREE.MeshStandardMaterial;
      sm.vertexColors = false; // the kit stores a wear mask there, not colour
      sm.side = THREE.FrontSide;
      const n = sm.name ?? '';
      if (/FakeInterior/i.test(n) && sm.map) {
        // lit rooms behind the glass glow at night (one in four stays dark)
        sm.emissiveMap = sm.map;
        sm.emissive = new THREE.Color(1, 0.86, 0.68);
        sm.emissiveIntensity = /_4/.test(n) ? 0.08 : 0.9;
      }
      if (/Glass/i.test(n)) {
        sm.roughness = 0.05;
        sm.metalness = 0.9;
        sm.envMapIntensity = 1.4;
      }
      if (/Brick|Trim|Concrete/i.test(n)) sm.envMapIntensity = 0.5;
      out = sm;
      mats.set(m, out);
      return out;
    };
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const R = this.renderer;
    const prevClear = R.getClearColor(new THREE.Color());
    const prevAlpha = R.getClearAlpha();
    gltf.scenes.slice(0, 3).forEach((root, type) => {
      root.updateMatrixWorld(true);
      const parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        geo.deleteAttribute('color');
        const ms = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        if (ms.length === 1) parts.push({ geo, mat: fixMat(ms[0]!) });
        else for (const g of geo.groups) {
          const sub = geo.clone();
          sub.setIndex(Array.from((geo.index!.array as ArrayLike<number>)).slice(g.start, g.start + g.count));
          sub.clearGroups();
          parts.push({ geo: sub, mat: fixMat(ms[g.materialIndex ?? 0]!) });
        }
      });
      // centre on x, base on y = 0, front face at z = 0 (the kit's origin varies)
      const box = new THREE.Box3();
      parts.forEach((p) => { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox!); });
      parts.forEach((p) => p.geo.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -box.max.z));
      const W = box.max.x - box.min.x;
      const H = box.max.y - box.min.y;
      const D = box.max.z - box.min.z;

      // FAR: bake a picture of the front at load time and paste it on a plain box
      const bakeScene = new THREE.Scene();
      bakeScene.add(new THREE.HemisphereLight(0x8a96b4, 0x2a2420, 1.1));
      const key = new THREE.DirectionalLight(0xffc890, 1.2);
      key.position.set(0, 2, 6);
      bakeScene.add(key);
      for (const p of parts) bakeScene.add(new THREE.Mesh(p.geo, p.mat));
      const tw = 512;
      const th = Math.round((512 * H) / W / 4) * 4;
      const rt = new THREE.WebGLRenderTarget(tw, th, { type: THREE.HalfFloatType, samples: 4 });
      rt.texture.generateMipmaps = true;
      rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
      const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H, 0, 0.1, D + 20);
      cam.position.set(0, 0, 10);
      cam.lookAt(0, 0, 0);
      const prevT = R.getRenderTarget();
      R.setRenderTarget(rt);
      R.setClearColor(0x000000, 1);
      R.clear();
      R.render(bakeScene, cam);
      R.setRenderTarget(prevT);
      R.setClearColor(prevClear, prevAlpha);
      const faceMat = new THREE.MeshBasicMaterial({ map: rt.texture, color: new THREE.Color(1, 1, 1) });
      const roofMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.9 });
      const farGeo = new THREE.BoxGeometry(W, H, D).translate(0, H / 2, -D / 2);
      // box face order: +x, -x, +y, -y, +z, -z
      const far = new THREE.InstancedMesh(farGeo, [faceMat, faceMat, roofMat, roofMat, faceMat, faceMat], this.realSlots.length);
      far.count = 0;
      noMirror(far);
      this.scene.add(far);

      // NEAR: the full model, one instanced mesh per material
      const near = parts.map((p) => {
        const im = new THREE.InstancedMesh(p.geo, p.mat, this.realSlots.length);
        im.count = 0;
        noMirror(im);
        this.scene.add(im);
        return im;
      });
      const slots = this.realSlots.filter((sl) => sl.type === type);
      const mats = slots.map((sl) => {
        q.setFromAxisAngle(up, sl.rot);
        return new THREE.Matrix4().compose(new THREE.Vector3(sl.x, 0.3, sl.z), q, new THREE.Vector3(sl.sx, sl.s * sl.sx, sl.sz));
      });
      const farAll = new THREE.InstancedMesh(farGeo, far.material, Math.max(1, slots.length));
      mats.forEach((mm, i) => farAll.setMatrixAt(i, mm));
      farAll.count = slots.length;
      farAll.computeBoundingSphere();
      farAll.layers.set(MIRROR_ONLY);
      this.scene.add(farAll);
      this.reflectShow.push(farAll);
      this.realLod.push({ slots, mats, near, far });
    });
    this.realLodT = 0;
  }

  /** per type: its slots, their matrices, the near (full) meshes and the far (baked box) mesh */
  private realLod: { slots: { x: number; z: number }[]; mats: THREE.Matrix4[]; near: THREE.InstancedMesh[]; far: THREE.InstancedMesh }[] = [];
  private realLodT = 0;
  /** full detail within this many metres of the camera */
  private realNear = 70;

  /** Swap buildings between full detail (near) and the baked box (far). */
  private updateRealLod(dt: number) {
    if (!this.realLod.length) return;
    this.realLodT -= dt;
    if (this.realLodT > 0) return;
    this.realLodT = 0.25;
    const cp = this.camera.position;
    const n2 = this.realNear * this.realNear;
    for (const L of this.realLod) {
      let ni = 0;
      let fi = 0;
      L.slots.forEach((sl, i) => {
        const d2 = (sl.x - cp.x) ** 2 + (sl.z - cp.z) ** 2;
        if (d2 < n2) {
          for (const im of L.near) im.setMatrixAt(ni, L.mats[i]!);
          ni++;
        } else L.far.setMatrixAt(fi++, L.mats[i]!);
      });
      for (const im of L.near) {
        im.count = ni;
        im.instanceMatrix.needsUpdate = true;
        if (ni) im.computeBoundingSphere();
      }
      L.far.count = fi;
      L.far.instanceMatrix.needsUpdate = true;
      L.far.computeBoundingSphere();
    }
  }

  private async loadTraffic() {
    const loader = gltfLoader();
    const files = ['cop', 'negotiator', 'fairheaven', 'taxi'];
    await Promise.all(
      files.map(async (f) => {
        try {
          const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${f}.glb`);
          this.templates.set(f, this.prepareModel(f, gltf.scene, f === 'cop' ? 5.1 : 4.95));
        } catch {
          /* keep the code-built car for this kind */
        }
      }),
    );
    for (const cm of [...this.civs, ...this.copMeshes]) this.dressCar(cm);
  }

  /** Face +z, real length, centred, wheels on the road, merged per material. */
  private prepareModel(key: string, scene: THREE.Object3D, length: number) {
    scene.updateMatrixWorld(true);
    const parts: { g: THREE.BufferGeometry; mat: THREE.Material; name: string }[] = [];
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const g = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld);
      parts.push({ g, mat: o.material as THREE.Material, name: o.name });
    });
    const box = (list: typeof parts) => {
      const b = new THREE.Box3();
      for (const p of list) {
        p.g.computeBoundingBox();
        b.union(p.g.boundingBox!);
      }
      return b;
    };
    const all = box(parts);
    const size = all.getSize(new THREE.Vector3());
    const mid = all.getCenter(new THREE.Vector3());
    const head = box(parts.filter((p) => /Headlights/i.test(p.name))).getCenter(new THREE.Vector3());
    let turn = 0;
    if (size.x > size.z) turn = head.x > mid.x ? -Math.PI / 2 : Math.PI / 2;
    else turn = head.z > mid.z ? 0 : Math.PI;
    const rot = new THREE.Matrix4().makeRotationY(turn);
    for (const p of parts) p.g.applyMatrix4(rot);
    const b2 = box(parts);
    const s2 = b2.getSize(new THREE.Vector3());
    const c2 = b2.getCenter(new THREE.Vector3());
    const k = length / s2.z;
    const fit = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-c2.x, -b2.min.y, -c2.z));
    for (const p of parts) p.g.applyMatrix4(fit);
    const bar = parts.filter((p) => /Lightbar/i.test(p.name));
    if (bar.length) {
      const bb = box(bar);
      this.lightTop.set(key, new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2));
    }
    // merge by material, keeping only position / normal / uv so everything merges
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const p of parts) {
      let g = p.g.index ? p.g.toNonIndexed() : p.g;
      const clean = new THREE.BufferGeometry();
      clean.setAttribute('position', g.getAttribute('position'));
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      clean.setAttribute('normal', g.getAttribute('normal'));
      const n = g.getAttribute('position').count;
      clean.setAttribute('uv', g.getAttribute('uv') ?? new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      g = clean;
      const list = byMat.get(p.mat) ?? [];
      list.push(g);
      byMat.set(p.mat, list);
    }
    const out: { geo: THREE.BufferGeometry; mat: THREE.Material; body: boolean }[] = [];
    for (const [mat, list] of byMat) {
      const geo = mergeGeometries(list, false);
      if (!geo) continue;
      geo.setAttribute('dmg', new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count), 1));
      if (!/tire|interior/i.test(mat.name)) scuffable(mat);
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.envMapIntensity = 1.8;
        // lamps glow in their own colours: white heads, red tails, amber blinkers
        if (/Lights_and_Glass$/.test(mat.name) && mat.map) {
          mat.emissiveMap = mat.map;
          mat.emissive.setScalar(1);
          mat.emissiveIntensity = 0.9;
        }
      }
      out.push({ geo, mat, body: /Bodymat/.test(mat.name) });
    }
    return out;
  }

  /** Swap a code-built car for its real model (keeps the shadow, light pools and police lights). */
  private dressCar(cm: CarMesh) {
    const spec = cm.group.userData.spec as { kind: Kind; shape: CarShape; color: number } | undefined;
    if (!spec || cm.group.userData.dressed || spec.kind === 'player') return;
    const key = spec.kind === 'cop' ? 'cop' : spec.shape === 'taxi' ? 'taxi' : spec.shape === 'muscle' || spec.shape === 'suv' ? 'negotiator' : 'fairheaven';
    const parts = this.templates.get(key);
    if (!parts) return;
    const model = new THREE.Group();
    for (const p of parts) {
      let mat = p.mat;
      if (p.body && spec.kind === 'civ' && key !== 'taxi' && !(p.mat as THREE.MeshStandardMaterial).map) {
        const ck = `${key}:${spec.color}`;
        let m = this.paintCache.get(ck);
        if (!m) {
          m = (p.mat as THREE.MeshStandardMaterial).clone();
          (m as THREE.MeshStandardMaterial).color.setHex(spec.color);
          scuffable(m);
          this.paintCache.set(ck, m);
        }
        mat = m;
      }
      const part = new THREE.Mesh(p.geo, mat);
      part.userData.detail = CAR_DETAIL.test(p.mat.name);
      model.add(part);
    }
    for (const ch of cm.group.children) if (ch.userData.body && !(ch instanceof THREE.Mesh && ch.material === this.carShadow)) ch.visible = false;
    cm.group.add(model);
    cm.group.userData.model = model;
    cm.wheels = [];
    if (spec.kind === 'cop') {
      // each cop gets its own copy of the body so dents stay on that car
      cm.dmg = new CarDamage(model, (m) => !/tire|interior/i.test((m.material as THREE.Material).name), true);
    }
    const top = this.lightTop.get(key);
    if (top && cm.red && cm.blue) {
      for (const ch of cm.group.children) {
        if (ch instanceof THREE.Mesh && (ch.material === cm.red || ch.material === cm.blue)) {
          ch.position.y = top.y - 0.02;
          ch.position.z = top.z;
          ch.scale.set(0.8, 0.9, 0.8);
        }
      }
    }
    cm.group.userData.dressed = true;
  }
  hideCivs(from: number) {
    for (let i = from; i < this.civs.length; i++) this.civs[i]!.group.visible = false;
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

  setArrow(x: number, z: number, target: { x: number; z: number } | null) {
    this.arrow.visible = !!target;
    if (!target) return;
    this.arrow.position.set(x, 3.0 + Math.sin(this.time * 4) * 0.12, z);
    this.arrow.rotation.y = Math.atan2(target.x - x, target.z - z);
  }

  setExitBeams(on: boolean) {
    this.exitBeams.forEach((b) => (b.visible = on));
  }

  placeCar(cm: CarMesh, x: number, z: number, a: number, v: number, roll = 0) {
    cm.group.position.set(x, 0, z);
    cm.group.rotation.set(0, a, roll);
    for (const w of cm.wheels) w.rotation.x += v * 0.04;
  }

  setBoost(on: boolean) {
    const f = this.player.flame!;
    f.visible = on;
    if (on) f.scale.set(1, 1, 0.7 + Math.random() * 0.6);
  }

  private heliPos = new THREE.Vector3(0, 50, 0);
  /** Police helicopter: drifts toward (x,z), searchlight on (tx,tz). */
  setHeli(on: boolean, x: number, z: number, tx: number, tz: number, dt = 0) {
    this.heli.visible = this.heliCone.visible = this.heliPool.visible = on;
    this.heliSpot.intensity = on ? 1600 : 0;
    if (!on) {
      this.heliPos.set(x, 50, z);
      return;
    }
    const k = Math.min(1, dt * 0.9);
    this.heliPos.x += (x - this.heliPos.x) * k;
    this.heliPos.z += (z - this.heliPos.z) * k;
    this.heliPos.y = 46 + Math.sin(this.time * 0.7) * 1.5;
    this.heli.position.copy(this.heliPos);
    this.heli.lookAt(tx, this.heliPos.y - 8, tz);
    this.heliSpot.target.position.set(tx, 0, tz);
    const from = this.heliPos.clone().add(new THREE.Vector3(0, -1.2, 0));
    const dir = new THREE.Vector3(tx, 0, tz).sub(from);
    const L = dir.length();
    dir.normalize();
    this.heliCone.position.copy(from);
    this.heliCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    const R = Math.tan(0.16) * L;
    this.heliCone.scale.set(R, L, R);
    this.heliPool.position.set(tx, 0.06, tz);
    this.heliPool.scale.set(R * 2.6, 1, R * 2.6);
    this.rotor.rotation.y += dt * 40;
  }

  skid(x: number, z: number, a: number, len: number) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0.03, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a),
      new THREE.Vector3(1, 1, Math.max(0.05, len)),
    );
    this.skids.setMatrixAt(this.skidNext, m);
    this.skidNext = (this.skidNext + 1) % 900;
    this.skids.instanceMatrix.needsUpdate = true;
  }

  puff(x: number, z: number, amount = 1) {
    const i = this.smokeNext;
    this.smokeNext = (this.smokeNext + 1) % this.smokeLife.length;
    this.smokePos.set([x + (Math.random() - 0.5), 0.5, z + (Math.random() - 0.5)], i * 3);
    const v = 0.1 * amount;
    this.smokeCol.set([v, v * 1.02, v * 1.08], i * 3);
    this.smokeLife[i] = 1.4;
  }

  /**
   * A crash on one car. (bx, bz): the direction of the blow in the world,
   * pointing into the car. sev 0..1. Light hits scrape and dent; hard ones
   * crumple the panel and throw off debris.
   */
  dent(cm: CarMesh, bx: number, bz: number, sev: number) {
    if (!cm.dmg && sev > 0.05 && this.civs.includes(cm) && cm.group.userData.model) {
      // traffic gets its own copy of the body only once it is hit; the oldest wrecks are given back
      cm.dmg = new CarDamage(cm.group.userData.model as THREE.Object3D, (m) => !/tire|interior/i.test((m.material as THREE.Material).name), true);
      this.dentedCivs.push(cm);
      if (this.dentedCivs.length > 8) {
        const old = this.dentedCivs.shift()!;
        old.dmg?.dispose();
        old.dmg = undefined;
      }
    }
    const d = cm.dmg;
    if (!d?.ready || sev <= 0.02) return;
    const last = this.dentAt.get(cm) ?? -9;
    if (this.time - last < 0.15) return;
    this.dentAt.set(cm, this.time);
    const a = cm.group.rotation.y;
    const lx = bx * Math.cos(a) - bz * Math.sin(a);
    const lz = bx * Math.sin(a) + bz * Math.cos(a);
    d.hit(lx, lz, Math.min(1, sev));
    if (sev > 0.3) {
      // the bits come off the struck side
      const bl = Math.hypot(bx, bz) || 1;
      const x = cm.group.position.x - (bx / bl) * 1.3;
      const z = cm.group.position.z - (bz / bl) * 1.3;
      const paint = cm === this.player ? new THREE.Color(0x5a0810) : new THREE.Color(0x0c0c0e);
      this.shatter(x, z, -bx / bl, -bz / bl, Math.round(4 + sev * 14), paint, sev);
    }
  }

  /** Debris flying off a crash: painted panel shards, black trim, glass. */
  shatter(x: number, z: number, dx: number, dz: number, n: number, paint: THREE.Color, sev: number) {
    const m = new THREE.Matrix4();
    const glass = new THREE.Color(0.55, 0.62, 0.7);
    const trim = new THREE.Color(0.02, 0.02, 0.022);
    for (let k = 0; k < n; k++) {
      const i = this.debrisNext;
      this.debrisNext = (this.debrisNext + 1) % this.debrisSt.length;
      const st = this.debrisSt[i]!;
      st.p.set(x + (Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.6, z + (Math.random() - 0.5) * 1.2);
      const sp = 3 + Math.random() * 9 * sev;
      st.v.set(dx * sp + (Math.random() - 0.5) * 6, 2 + Math.random() * 5 * sev, dz * sp + (Math.random() - 0.5) * 6);
      st.q.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      st.w.set((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
      const r = Math.random();
      const big = r < 0.35;
      // panel shards are thin and wide; trim and glass are small chips
      if (big) st.s.set(0.18 + Math.random() * 0.35 * sev, 0.02, 0.12 + Math.random() * 0.25 * sev);
      else st.s.set(0.05 + Math.random() * 0.1, 0.02 + Math.random() * 0.03, 0.05 + Math.random() * 0.1);
      st.life = 7 + Math.random() * 4;
      this.debris.setColorAt(i, big ? paint : r < 0.7 ? trim : glass);
      this.debris.setMatrixAt(i, m.compose(st.p, st.q, st.s));
    }
    this.debris.instanceColor!.needsUpdate = true;
    this.debris.instanceMatrix.needsUpdate = true;
  }

  /** Smoke from a damaged engine at (x, y, z). dark 0 = steam-grey, 1 = black oil smoke. */
  engineSmoke(x: number, y: number, z: number, dark: number) {
    const i = this.sootNext;
    this.sootNext = (this.sootNext + 1) % this.sootLife.length;
    this.sootPos.set([x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4], i * 3);
    const g = 0.34 * (1 - dark) + 0.06;
    this.sootCol.set([g * 1.05, g, g * 0.96, 0.5 + dark * 0.3], i * 4);
    this.sootLife[i] = 1.8 + dark;
    this.sootAge[i] = 0;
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

  setCopLights(near: { x: number; z: number }[]) {
    const flip = Math.floor(this.time * this.strobe) % 2 === 0;
    const l = this.copLights[0]!;
    const c = near[0];
    if (!c) {
      l.intensity = 0;
      return;
    }
    l.position.set(c.x + (flip ? -1 : 1), 2.4, c.z);
    l.color.setHex(flip ? 0xff1a2a : 0x2a5bff);
    l.intensity = 110;
  }

  /** An expanding ground ring (shockwave, big moments). */
  ring(x: number, z: number, color: number, radius: number, dur = 0.6) {
    let slot = this.rings.find((q) => q.t >= q.dur);
    if (!slot) {
      const g = new THREE.RingGeometry(0.82, 1, 72);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      this.scene.add(m);
      slot = { m, t: 0, dur, r: radius };
      this.rings.push(slot);
    }
    slot.t = 0;
    slot.dur = dur;
    slot.r = radius;
    (slot.m.material as THREE.MeshBasicMaterial).color.set(color).multiplyScalar(1.1);
    slot.m.position.set(x, 0.4, z);
    slot.m.visible = true;
  }

  /** A lightning strike now (also used for dramatic beats). */
  strike(power = 1) {
    this.flashT = this.calmLights ? 0 : 0.55 * power;
    this.bolt = 9 + Math.random() * 14;
    this.onThunder?.(0.3 + Math.random() * 1.2, power);
  }

  /**
   * Car level of detail, a few times a second. Far cars drop the parts you
   * cannot see from behind at range (underbody, interior, plates, badges), and
   * cars beyond the tier's mirror range are left out of the road reflection.
   * Each traffic car is ~20k triangles and 8 draws, so this is where the
   * geometry goes in a busy street.
   */
  private updateCarLod(dt: number) {
    this.lodT -= dt;
    if (this.lodT > 0) return;
    this.lodT = 0.2;
    const T = TIERS[this.tier]!;
    const cp = this.camera.position;
    for (const cm of [...this.civs, ...this.copMeshes]) {
      const model = cm.group.userData.model as THREE.Object3D | undefined;
      if (!model || !cm.group.visible) continue;
      const d = Math.hypot(cm.group.position.x - cp.x, cm.group.position.z - cp.z);
      const near = d < T.detail;
      const mirror = d < T.mirrorCars;
      for (const ch of model.children) {
        if (ch.userData.detail) ch.visible = near;
        if (mirror) ch.layers.set(0);
        else ch.layers.set(NO_MIRROR);
      }
    }
  }

  get quality(): number {
    return this.tier;
  }
  /** Move on the quality ladder. Returns false at either end. */
  setTier(t: number): boolean {
    const n = Math.max(0, Math.min(TIERS.length - 1, t));
    if (n === this.tier) return false;
    this.tier = n;
    this.lodT = 0;
    this.resize();
    return true;
  }

  update(dt: number) {
    this.updateRealLod(dt);
    this.updateKitLod(dt);
    this.updateCarLod(dt);
    this.time += dt;
    const flip = Math.floor(this.time * this.strobe) % 2 === 0;
    for (const cm of this.copMeshes) {
      // close to the lens the bar is dimmed so bloom doesn't flood the frame
      const k = 0.3 + 0.7 * Math.min(1, Math.max(0, (cm.group.position.distanceTo(this.camera.position) - 5) / 30));
      cm.red!.color.setRGB(flip ? 3 * k : 0.15, flip ? 0.2 * k : 0.02, flip ? 0.3 * k : 0.02);
      cm.blue!.color.setRGB(!flip ? 0.3 * k : 0.02, !flip ? 0.8 * k : 0.05, !flip ? 3 * k : 0.15);
    }
    this.heliNav.forEach((m, i) => m.color.setScalar(Math.floor(this.time * 1.5 + i * 0.5) % 2 ? 3 : 0.1).multiply(new THREE.Color(i ? 0x20ff60 : 0xff2020)));
    this.bankBeams.forEach((b, i) => (b.rotation.y += dt * (i ? 0.31 : -0.23)));

    this.bolt -= dt;
    if (this.bolt <= 0) this.strike(0.6 + Math.random() * 0.6);
    let flash = 0;
    if (this.flashT > 0) {
      this.flashT -= dt;
      const t = this.flashT;
      flash = Math.max(0, t) * (Math.sin(t * 60) > 0 ? 1.6 : 0.5);
    }
    this.sky.uniforms.time!.value = this.time;
    this.sky.uniforms.flash!.value = flash * 2.2;
    this.moon.intensity = 0.15 + flash * 2.2;

    this.rainMat.uniforms.time!.value = this.time;
    this.rainMat.uniforms.cam!.value.copy(this.camera.position);
    this.rainMat.uniforms.flash!.value = Math.min(1, flash);

    for (let i = 0; i < this.sparkLife.length; i++) {
      if (this.sparkLife[i]! <= 0) continue;
      this.sparkLife[i] -= dt;
      const o = i * 3;
      this.sparkVel[o + 1] -= 30 * dt;
      this.sparkPos[o] += this.sparkVel[o]! * dt;
      this.sparkPos[o + 1] = Math.max(0.05, this.sparkPos[o + 1]! + this.sparkVel[o + 1]! * dt);
      this.sparkPos[o + 2] += this.sparkVel[o + 2]! * dt;
      this.sparkCol[o] *= 0.97;
      this.sparkCol[o + 1] *= 0.92;
      this.sparkCol[o + 2] *= 0.88;
      if (this.sparkLife[i]! <= 0) this.sparkPos[o + 1] = -999;
    }
    this.sparks.geometry.attributes.position!.needsUpdate = true;
    this.sparks.geometry.attributes.color!.needsUpdate = true;

    for (let i = 0; i < this.smokeLife.length; i++) {
      if (this.smokeLife[i]! <= 0) continue;
      this.smokeLife[i] -= dt;
      const o = i * 3;
      this.smokePos[o + 1] += dt * 1.6;
      this.smokeCol[o] *= 0.975;
      this.smokeCol[o + 1] *= 0.975;
      this.smokeCol[o + 2] *= 0.975;
      if (this.smokeLife[i]! <= 0) this.smokePos[o + 1] = -999;
    }
    this.smoke.geometry.attributes.position!.needsUpdate = true;
    this.smoke.geometry.attributes.color!.needsUpdate = true;

    for (let i = 0; i < this.sootLife.length; i++) {
      if (this.sootLife[i]! <= 0) continue;
      this.sootLife[i] -= dt;
      this.sootAge[i] += dt;
      const o = i * 3;
      this.sootPos[o + 1] += dt * 2.1;
      this.sootPos[o] += dt * 0.6; // a light wind
      this.sootCol[i * 4 + 3] *= 1 - dt * 0.4;
      if (this.sootLife[i]! <= 0) this.sootPos[o + 1] = -999;
    }
    this.soot.geometry.attributes.position!.needsUpdate = true;
    this.soot.geometry.attributes.color!.needsUpdate = true;
    this.soot.geometry.attributes.age!.needsUpdate = true;
    this.sootMat.uniforms.scale!.value = this.renderer.domElement.height * 0.5;

    {
      const m = new THREE.Matrix4();
      const dq = new THREE.Quaternion();
      const e = new THREE.Euler();
      let any = false;
      for (let i = 0; i < this.debrisSt.length; i++) {
        const st = this.debrisSt[i]!;
        if (st.life <= 0) continue;
        any = true;
        st.life -= dt;
        const air = st.p.y > st.s.y * 0.5 + 0.03 || st.v.y > 0.5;
        if (air) {
          st.v.y -= 19 * dt;
          st.p.addScaledVector(st.v, dt);
          dq.setFromEuler(e.set(st.w.x * dt, st.w.y * dt, st.w.z * dt));
          st.q.multiply(dq);
          if (st.p.y < st.s.y * 0.5 + 0.02) {
            // bounce, lose most of it, then settle flat
            st.p.y = st.s.y * 0.5 + 0.02;
            st.v.y = Math.abs(st.v.y) > 2.5 ? -st.v.y * 0.3 : 0;
            st.v.x *= 0.55;
            st.v.z *= 0.55;
            st.w.multiplyScalar(0.5);
            if (st.v.y === 0) {
              const yaw = new THREE.Euler().setFromQuaternion(st.q, 'YXZ').y;
              st.q.setFromEuler(e.set(0, yaw, 0));
            }
          }
        } else {
          st.v.multiplyScalar(Math.max(0, 1 - 5 * dt));
          st.p.addScaledVector(st.v, dt);
        }
        const k = st.life < 1 ? Math.max(0, st.life) : 1;
        m.compose(st.p, st.q, k < 1 ? st.s.clone().multiplyScalar(k) : st.s);
        this.debris.setMatrixAt(i, m);
      }
      if (any) this.debris.instanceMatrix.needsUpdate = true;
    }

    for (const q of this.rings) {
      if (q.t >= q.dur) continue;
      q.t += dt;
      const k = Math.min(1, q.t / q.dur);
      const e = 1 - Math.pow(1 - k, 3);
      q.m.scale.setScalar(1 + e * q.r);
      (q.m.material as THREE.MeshBasicMaterial).opacity = 1 - k;
      if (k >= 1) q.m.visible = false;
    }
    const u = this.grade.uniforms;
    u.time!.value = this.time;
    u.flash!.value = flash * 0.12;
    u.letterbox!.value += (this.letterbox - u.letterbox!.value) * Math.min(1, dt * 3);
    u.sat!.value += (this.sat - u.sat!.value) * Math.min(1, dt * 2);
    u.red!.value += (this.red - u.red!.value) * Math.min(1, dt * 3);
    u.fade!.value += (this.fade - u.fade!.value) * Math.min(1, dt * 2.5);
    u.blur!.value += (this.blur - u.blur!.value) * Math.min(1, dt * 6);
  }

  render() {
    this.camera.updateMatrixWorld();
    this.player.group.updateMatrixWorld();
    this.tailTmp.set(0, 0.45, -3.7);
    this.player.group.localToWorld(this.tailTmp);
    this.tailView.value.copy(this.tailTmp).applyMatrix4(this.camera.matrixWorldInverse);
    this.composer.render();
  }

  setResolutionScale(s: number) {
    this.scale = s;
    this.resize();
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    const T = TIERS[this.tier]!;
    const pr = Math.min(devicePixelRatio, T.pr) * this.scale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    // the mirror: its own resolution per tier, or off (the road keeps its sheen from the sky map)
    this.reflScale = T.mirror;
    if (this.reflector) {
      this.reflector.visible = T.mirror > 0;
      if (this.reflStrength) this.reflStrength.value = T.mirror > 0 ? 1 : 0;
    }
    this.grade.uniforms.rich!.value = this.tier <= 3 ? 1 : 0;
    if (this.reflector) {
      if (T.mirror > 0) this.reflector.getRenderTarget().setSize(Math.max(2, Math.round(w * T.mirror * this.scale)), Math.max(2, Math.round(h * T.mirror * this.scale)));
    }
    this.grade.uniforms.aspect!.value = w / h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
