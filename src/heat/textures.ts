/**
 * Every texture the city draws in code: facades, shopfronts, sign atlas, ads, road paint,
 * puddles, glows, and the Poly Haven photo loader. Each takes a seeded random source.
 */
import * as THREE from 'three';

export function rand(seed: number) {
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
export const TEX = `${import.meta.env.BASE_URL}textures/`;

export const texLoader = new THREE.TextureLoader();

export function photo(name: string, srgb: boolean, repeat: number): THREE.Texture {
  const t = texLoader.load(TEX + name);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export const PX = 32;

export type FacadeStyle = 'glass' | 'office' | 'concrete' | 'brick';

export function canvas2d(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export function tileTex(c: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export const LIT: Record<string, string[]> = {
  warm: ['#e89a52', '#f0ad68', '#d98b48', '#f3bb7e'],
  neutral: ['#efd2a8', '#f6dfbd', '#e4c294'],
  cool: ['#c6dcf2', '#b4cde8', '#d8e8f8'],
};

export function shade(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, from: number, to: number) {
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
export function facade(r: () => number, style: FacadeStyle): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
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

export const SHOP_NAMES = ['NOODLES', '24H', 'PHARMACY', 'BAR', 'HOTEL', 'LAUNDRY', 'PAWN', 'DINER', 'CAFE', 'LIQUOR', 'ARCADE', 'TATTOO', 'PIZZA', 'MOTEL', 'CHECKS CASHED'];

export const SHOP_LIGHT = ['#e0a868', '#c4d4e4', '#9ed2b6', '#e49a4c', '#d6c4a2'];

export const SHOP_GLOW = [0xffd9a0, 0xe8f2ff, 0xbff5d8, 0xffc070];

export const SHOP_NEON = ['#ff3048', '#ff8a2a', '#38a0ff', '#e8e0d0', '#ff4fb0', '#46f0a0'];

/**
 * Four in-world adverts in one 2x2 texture. All invented for this city: the bank
 * you rob, and DEADHAND selling its own predictive policing.
 */
export function adsTexture(): THREE.CanvasTexture {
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
export function shopfronts(r: () => number): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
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
export const SIGN_NAMES = ['DELI', 'NOODLES', 'PHARMACY', 'BAR', 'LAUNDRY', 'PAWN', 'DINER', 'CAFE', 'LIQUOR', 'TATTOO', 'PIZZA', 'BODEGA', 'RAMEN', 'BOOKS', 'HARDWARE', 'DRY CLEAN', 'BARBER', 'DONUTS', 'GROCERY', 'KEYS CUT'];

export const SIGN_CELLS = 20;

export function signAtlas(r: () => number): THREE.CanvasTexture {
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

export function textTexture(text: string, fg: string, bg: string, w = 512, h = 128): THREE.CanvasTexture {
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
export function wornPaint(): THREE.CanvasTexture {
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

export function glowTexture(): THREE.CanvasTexture {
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
export function puddleTexture(r: () => number): THREE.CanvasTexture {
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

/** which facade styles get a real wall photo behind their windows, and how many metres one photo covers */
export const WALL_PHOTO: Partial<Record<string, { file: string; metres: number; tint: number }>> = {
  concrete: { file: 'concrete_wall_008', metres: 3, tint: 1.0 },
  office: { file: 'concrete_wall_008', metres: 4, tint: 0.7 },
  brick: { file: 'red_brick_03', metres: 2.6, tint: 1.1 },
};

/** metres covered by one facade texture tile, and texture pixels per metre */
export const TILE = 32;
