/**
 * 2D overlays for HEAT: the minimap, the high-contrast markers drawn over the picture, and speed lines.
 * Each function draws one canvas from a plain snapshot of the world. Nothing here changes game state.
 */
import * as THREE from 'three';
import { EXITS, SIZE, blocks, type Box, type Exit } from './city';

export interface Pos { x: number; z: number }
export interface Unit { car: Pos; wrecked: number }
export interface Block { exit: Exit; box: Box; broken: boolean; seen: boolean }

export interface MapState {
  phase: 'drive' | 'chase' | 'other';
  player: Pos & { a: number };
  cops: readonly Unit[];
  civs: readonly { car: Pos }[];
  barriers: readonly Block[];
  sent: readonly Exit[];
  bank: Pos;
  /** where the police think you are, when they have lost sight; null while they can see you */
  known: Pos | null;
  calmLights: boolean;
  now: number;
  /** the police's live odds for each exit during a chase; its favourite is drawn red on the map */
  odds?: readonly number[] | null;
  /** THE MIRROR: the car that drives as you */
  twin?: Pos | null;
  /** THE CROWD: the roads you have driven, the other yous, and which one the police are after */
  roads?: readonly (readonly number[])[];
  selves?: readonly (Pos & { prime: boolean })[];
}

const diamond = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r, y);
  g.closePath();
};

let blockCache: Box[] | null = null;

/** The minimap: city blocks, exits (with seen roadblocks), traffic, police diamonds, you. */
export function drawMap(cv: HTMLCanvasElement, s: MapState) {
  const g = cv.getContext('2d')!;
  const W = cv.width;
  const pad = 70;
  const sc = W / (SIZE + pad * 2);
  const X = (x: number) => (x + pad) * sc;
  g.clearRect(0, 0, W, W);
  g.fillStyle = 'rgba(6,8,10,0.88)';
  g.fillRect(0, 0, W, W);
  // streets read as lit lanes between dark blocks (not grey squares on black)
  g.fillStyle = 'rgba(84,92,106,0.75)';
  g.fillRect(X(0), X(0), SIZE * sc, SIZE * sc);
  g.fillStyle = 'rgba(12,14,18,0.96)';
  for (const b of (blockCache ??= blocks())) g.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * sc, (b.z1 - b.z0) * sc);
  for (const r of s.roads ?? []) {
    g.strokeStyle = 'rgba(255,200,112,0.55)';
    g.lineWidth = 3;
    g.beginPath();
    for (let i = 0; i < r.length; i += 4) g.lineTo(X(r[i]!), X(r[i + 1]!));
    g.stroke();
  }
  const odds = s.phase === 'chase' && s.odds ? s.odds : null;
  // its favourite is marked only when it really leads (a 25/25/25/25 guess has none)
  const top = odds ? Math.max(...odds) : 0;
  const fav = odds && odds.filter((o) => top - o < 0.04).length === 1 ? odds.indexOf(top) : -1;
  g.font = '600 9px Oswald, Arial';
  g.textAlign = 'center';
  for (const e of EXITS) {
    const blockedSeen = s.barriers.find((b) => b.exit === e.id && b.seen && !b.broken);
    const ex = X(e.gx + e.ox * 40);
    const ez = X(e.gz + e.oz * 40);
    const hunted = e.id === fav;
    g.strokeStyle = blockedSeen ? '#e0313a' : hunted ? '#ff3b48' : '#d8dde6';
    g.lineWidth = hunted ? 4 : 2.5;
    if (hunted) {
      g.shadowColor = '#ff2a3a';
      g.shadowBlur = 10;
    }
    g.beginPath();
    g.moveTo(X(e.gx), X(e.gz));
    g.lineTo(ex, ez);
    g.stroke();
    g.shadowBlur = 0;
    if (s.phase === 'chase') {
      const pct = odds ? ` ${Math.round(odds[e.id]! * 100)}%` : '';
      g.fillStyle = blockedSeen ? '#ff5a5a' : hunted ? '#ff6a72' : s.sent.includes(e.id) ? '#ffb070' : '#e9e3d6';
      // side exits are anchored inward so the label stays inside the round map
      g.textAlign = e.ox > 0 ? 'right' : e.ox < 0 ? 'left' : 'center';
      const tx = e.ox > 0 ? Math.min(W - 14, ex) : e.ox < 0 ? Math.max(14, ex) : Math.max(30, Math.min(W - 30, ex));
      // labels sit inside the round map: side exits above their line, top and bottom exits on the city side
      const ty = e.ox !== 0 ? ez - 6 : e.oz < 0 ? ez + 22 : ez - 14;
      const txc = e.ox === 0 ? (tx < W / 2 ? tx + 22 : tx - 22) : tx;
      g.fillText((blockedSeen ? '✕ ' + e.name : e.name) + (hunted ? pct : ''), txc, ty);
      g.textAlign = 'center';
    }
  }
  if (s.phase === 'drive') {
    g.fillStyle = '#ffc870';
    g.beginPath();
    g.arc(X(s.bank.x), X(s.bank.z), 5 + Math.sin(s.now / 150) * 1.5, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = 'rgba(160,168,180,0.6)';
  for (const c of s.civs) g.fillRect(X(c.car.x) - 1, X(c.car.z) - 1, 2, 2);
  // Police are a diamond with a light rim: they read by shape and brightness, not only by red/blue,
  // so they stay visible to colour-blind players. Calm lights: no blink.
  const flip = s.calmLights || Math.floor(s.now / 125) % 2 === 0;
  for (const c of s.cops) {
    diamond(g, X(c.car.x), X(c.car.z), 4.6);
    g.fillStyle = c.wrecked > 0 ? '#444' : flip ? '#ff3a4a' : '#4a6bff';
    g.fill();
    if (c.wrecked <= 0) {
      g.strokeStyle = '#f4efe4';
      g.lineWidth = 1.2;
      g.stroke();
    }
  }
  for (const o of s.selves ?? []) {
    g.fillStyle = o.prime ? '#ff3a4a' : '#ffffff';
    g.beginPath();
    g.arc(X(o.x), X(o.z), o.prime ? 4.5 : 3.2, 0, Math.PI * 2);
    g.fill();
  }
  if (s.twin) {
    g.fillStyle = '#ffc870';
    g.shadowColor = '#ffb347';
    g.shadowBlur = 10;
    g.beginPath();
    g.arc(X(s.twin.x), X(s.twin.z), 5 + Math.sin(s.now / 150), 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
  }
  if (s.phase === 'chase' && s.known) {
    // where the police think you are
    g.strokeStyle = '#ffb070';
    g.lineWidth = 1.5;
    g.setLineDash([3, 3]);
    g.beginPath();
    g.arc(X(s.known.x), X(s.known.z), 7 + Math.sin(s.now / 200) * 2, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#ffb070';
    g.fillText('?', X(s.known.x), X(s.known.z) + 3);
  }
  const p = s.player;
  g.save();
  g.translate(X(p.x), X(p.z));
  g.rotate(-p.a + Math.PI);
  g.shadowColor = 'rgba(255,255,255,0.9)';
  g.shadowBlur = 8;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(0, -6);
  g.lineTo(4, 5);
  g.lineTo(-4, 5);
  g.closePath();
  g.fill();
  g.restore();
}

export interface MarkState {
  player: Pos;
  cops: readonly Unit[];
  barriers: readonly Block[];
  goal: (Pos & { name: string }) | null;
}

const v = new THREE.Vector3();

/** High contrast: bold markers over the picture for police, known roadblocks and the goal. */
export function drawMarks(cv: HTMLCanvasElement, cam: THREE.Camera, s: MarkState | null) {
  const W = innerWidth, H = innerHeight;
  if (cv.width !== W || cv.height !== H) {
    cv.width = W;
    cv.height = H;
  }
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  if (!s) return;
  cam.updateMatrixWorld();
  const toScreen = (x: number, y: number, z: number) => {
    v.set(x, y, z).project(cam);
    return { x: (v.x + 1) * 0.5 * W, y: (1 - v.y) * 0.5 * H, front: v.z < 1 };
  };
  const p = s.player;
  g.lineJoin = 'round';
  // police: thick yellow diamonds with a black rim (yellow reads for every kind of colour blindness)
  for (const c of s.cops) {
    if (c.wrecked > 0) continue;
    const d = Math.hypot(c.car.x - p.x, c.car.z - p.z);
    if (d > 320) continue;
    const at = toScreen(c.car.x, 2.6, c.car.z);
    let r = Math.max(7, Math.min(16, 900 / d));
    if (!at.front) {
      // close behind you: a diamond on the bottom edge, on the side it is coming from
      if (d > 120) continue;
      at.x = Math.max(24, Math.min(W - 24, W - at.x));
      at.y = H - 24;
      r = 11;
    }
    diamond(g, at.x, at.y, r);
    g.fillStyle = '#ffd400';
    g.strokeStyle = '#000';
    g.lineWidth = 3;
    g.stroke();
    g.fill();
  }
  // roadblocks you have seen: a white X in a black box
  for (const b of s.barriers) {
    if (!b.seen || b.broken) continue;
    const at = toScreen((b.box.x0 + b.box.x1) / 2, 2, (b.box.z0 + b.box.z1) / 2);
    if (!at.front) continue;
    g.fillStyle = '#000';
    g.fillRect(at.x - 14, at.y - 14, 28, 28);
    g.strokeStyle = '#fff';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(at.x - 8, at.y - 8);
    g.lineTo(at.x + 8, at.y + 8);
    g.moveTo(at.x + 8, at.y - 8);
    g.lineTo(at.x - 8, at.y + 8);
    g.stroke();
  }
  // the goal: a cyan ring with its name and distance; held at the screen edge when off screen
  const goal = s.goal;
  if (goal) {
    const at = toScreen(goal.x, 3, goal.z);
    let { x, y } = at;
    const m = 40;
    if (!at.front) {
      x = W - x;
      y = H - m;
    }
    x = Math.max(m, Math.min(W - m, x));
    y = Math.max(m, Math.min(H - m - 60, y));
    g.lineWidth = 5;
    g.strokeStyle = '#000';
    g.beginPath();
    g.arc(x, y, 15, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 3;
    g.strokeStyle = '#3ff0ff';
    g.stroke();
    const label = `${goal.name} · ${Math.round(Math.hypot(goal.x - p.x, goal.z - p.z))} M`;
    g.font = '600 14px Oswald, "Arial Narrow", sans-serif';
    g.textAlign = 'center';
    const half = g.measureText(label).width / 2 + 8;
    const lx = Math.max(half, Math.min(W - half, x));
    g.lineWidth = 4;
    g.strokeStyle = '#000';
    g.strokeText(label, lx, y + 34);
    g.fillStyle = '#3ff0ff';
    g.fillText(label, lx, y + 34);
  }
}

/** Speed lines at the screen edge; intensity 0 clears them. */
export function drawLines(cv: HTMLCanvasElement, inten: number, rnd: () => number = Math.random) {
  const g = cv.getContext('2d')!;
  const W = cv.width;
  const H = cv.height;
  g.clearRect(0, 0, W, H);
  if (inten <= 0.02) return;
  g.strokeStyle = `rgba(220,230,255,${Math.min(0.35, inten * 0.22)})`;
  g.lineWidth = 1;
  g.beginPath();
  const n = Math.floor(18 + inten * 30);
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const r0 = (0.35 + rnd() * 0.25) * Math.max(W, H);
    const r1 = r0 + (40 + rnd() * 120) * (0.5 + inten);
    g.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0 * 0.6);
    g.lineTo(W / 2 + Math.cos(a) * r1, H / 2 + Math.sin(a) * r1 * 0.6);
  }
  g.stroke();
}
