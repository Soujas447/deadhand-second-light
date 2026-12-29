/**
 * The city: a G×G grid of blocks with roads between them, walled at the edge
 * except for four exits. Pure data + geometry helpers, no rendering.
 *
 * Coordinates: x to the east, z to the south (north is -z), metres.
 */
export const G = 8; // blocks per side
export const S = 48; // distance between road centre lines
export const HALF = 7; // half road width
export const SIZE = G * S; // 384
export const ESCAPE_DIST = 40; // how far past the city edge counts as gone
export const BLOCK_DIST = 22; // where a roadblock sits past the edge

export type Exit = 0 | 1 | 2 | 3;
export const EXIT_NAMES = ['BRIDGE', 'TUNNEL', 'DOCKS', 'HIGHWAY'] as const;

export interface ExitDef {
  id: Exit;
  name: (typeof EXIT_NAMES)[number];
  /** gate point on the edge road */
  gx: number;
  gz: number;
  /** outward direction */
  ox: number;
  oz: number;
}

export const EXITS: readonly ExitDef[] = [
  { id: 0, name: 'BRIDGE', gx: 2 * S, gz: 0, ox: 0, oz: -1 },
  { id: 1, name: 'TUNNEL', gx: SIZE, gz: 5 * S, ox: 1, oz: 0 },
  { id: 2, name: 'DOCKS', gx: 6 * S, gz: SIZE, ox: 0, oz: 1 },
  { id: 3, name: 'HIGHWAY', gx: 0, gz: 3 * S, ox: -1, oz: 0 },
];

export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Solid city blocks (kerb included). */
export function blocks(): Box[] {
  const out: Box[] = [];
  for (let i = 0; i < G; i++)
    for (let j = 0; j < G; j++) out.push({ x0: i * S + HALF, x1: (i + 1) * S - HALF, z0: j * S + HALF, z1: (j + 1) * S - HALF });
  return out;
}

/** The city edge: thick walls with a road-wide gap at each exit. */
export function walls(): Box[] {
  const T = 140;
  const lo = -HALF - T;
  const hi = SIZE + HALF + T;
  const split = (a0: number, a1: number, gap: number): [number, number][] => [
    [a0, gap - HALF],
    [gap + HALF, a1],
  ];
  const out: Box[] = [];
  for (const [x0, x1] of split(lo, hi, EXITS[0]!.gx)) out.push({ x0, x1, z0: lo, z1: -HALF });
  for (const [x0, x1] of split(lo, hi, EXITS[2]!.gx)) out.push({ x0, x1, z0: SIZE + HALF, z1: hi });
  for (const [z0, z1] of split(-HALF, SIZE + HALF, EXITS[3]!.gz)) out.push({ x0: lo, x1: -HALF, z0, z1 });
  for (const [z0, z1] of split(-HALF, SIZE + HALF, EXITS[1]!.gz)) out.push({ x0: SIZE + HALF, x1: hi, z0, z1 });
  return out;
}

/** A barrier across an exit road, BLOCK_DIST past the edge. */
export function barrierBox(e: ExitDef): Box {
  const cx = e.gx + e.ox * BLOCK_DIST;
  const cz = e.gz + e.oz * BLOCK_DIST;
  const along = 1.2;
  return e.ox !== 0
    ? { x0: cx - along, x1: cx + along, z0: cz - HALF, z1: cz + HALF }
    : { x0: cx - HALF, x1: cx + HALF, z0: cz - along, z1: cz + along };
}

/** Which exit (if any) the point has escaped through. */
export function escapedVia(x: number, z: number): Exit | -1 {
  for (const e of EXITS) if ((x - e.gx) * e.ox + (z - e.gz) * e.oz > ESCAPE_DIST) return e.id;
  return -1;
}

export function clampNode(v: number): number {
  return Math.max(0, Math.min(G, Math.round(v / S)));
}

/** Nearest road intersection, as grid indices. */
export function nodeOf(x: number, z: number): [number, number] {
  return [clampNode(x), clampNode(z)];
}

/** Bank spots: the middle of interior east-west road segments. */
export function bankSpots(): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let i = 1; i <= 6; i++) for (let j = 2; j <= 6; j++) out.push({ x: i * S + S / 2, z: j * S });
  // a bank under 2.4 blocks from an exit was a 3-second getaway, gone before the police mind could read you
  return out.filter((b) => Math.min(...EXITS.map((e) => Math.hypot(e.gx - b.x, e.gz - b.z))) >= 2.4 * S);
}

/** Exits ordered nearest-first from a point (straight-line distance to the gate). */
export function exitOrder(x: number, z: number): Exit[] {
  return [...EXITS]
    .sort((a, b) => Math.hypot(a.gx - x, a.gz - z) - Math.hypot(b.gx - x, b.gz - z))
    .map((e) => e.id);
}

/** Is a point on a road (not inside a block), inside the city? */
export function onRoad(x: number, z: number): boolean {
  if (x < -HALF || z < -HALF || x > SIZE + HALF || z > SIZE + HALF) return false;
  const mx = ((x % S) + S) % S;
  const mz = ((z % S) + S) % S;
  return mx <= HALF || mx >= S - HALF || mz <= HALF || mz >= S - HALF;
}
