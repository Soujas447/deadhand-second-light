import { G, S } from './city';
import { makeCar, type Car } from './car';

/**
 * Civilian traffic. Each car drives in the right-hand lane from intersection
 * to intersection and picks a new direction at each one (no U-turns). When
 * something hits it, it turns into a loose physics car for a few seconds.
 */
export const LANE = 3.4;

export interface Civ {
  i: number;
  j: number;
  di: number;
  dj: number;
  t: number;
  speed: number;
  car: Car;
  /** seconds left as a loose (hit) physics car; 0 = driving */
  loose: number;
  /** smoothed display position/heading */
  sx: number;
  sz: number;
  sa: number;
  color: number;
}

const DIRS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function inside(i: number, j: number) {
  return i >= 0 && j >= 0 && i <= G && j <= G;
}

export function choose(i: number, j: number, di: number, dj: number, r: () => number): [number, number] {
  const opts = DIRS.filter(([a, b]) => !(a === -di && b === -dj) && inside(i + a, j + b));
  if (!opts.length) return [-di, -dj];
  const straight = opts.find(([a, b]) => a === di && b === dj);
  if (straight && r() < 0.5) return straight;
  return opts[Math.floor(r() * opts.length)]!;
}

/** Lane position for a car at node (i,j) moving (di,dj), t metres along. */
export function lanePos(i: number, j: number, di: number, dj: number, t: number): [number, number] {
  // right of travel = (-dz, dx)
  return [i * S + di * t - dj * LANE, j * S + dj * t + di * LANE];
}

export function spawnCiv(r: () => number, avoid: { x: number; z: number }, minDist: number, color: number): Civ {
  let i = 0;
  let j = 0;
  for (let k = 0; k < 40; k++) {
    i = Math.floor(r() * (G + 1));
    j = Math.floor(r() * (G + 1));
    if (Math.hypot(i * S - avoid.x, j * S - avoid.z) > minDist) break;
  }
  const opts = DIRS.filter(([a, b]) => inside(i + a, j + b));
  const [di, dj] = opts[Math.floor(r() * opts.length)]!;
  const t = r() * S * 0.8;
  const [x, z] = lanePos(i, j, di, dj, t);
  const a = Math.atan2(di, dj);
  const car = makeCar(x, z, a, 30, 12);
  const speed = 11 + r() * 6;
  car.vx = di * speed;
  car.vz = dj * speed;
  return { i, j, di, dj, t, speed, car, loose: 0, sx: x, sz: z, sa: a, color };
}

/** Advance a driving civilian along its lane. */
export function driveCiv(c: Civ, dt: number, r: () => number): void {
  c.t += c.speed * dt;
  while (c.t >= S) {
    c.t -= S;
    c.i += c.di;
    c.j += c.dj;
    [c.di, c.dj] = choose(c.i, c.j, c.di, c.dj, r);
  }
  const [x, z] = lanePos(c.i, c.j, c.di, c.dj, c.t);
  c.car.x = x;
  c.car.z = z;
  c.car.a = Math.atan2(c.di, c.dj);
  c.car.vx = c.di * c.speed;
  c.car.vz = c.dj * c.speed;
  // smooth what is drawn so corners do not snap
  const k = Math.min(1, dt * 6);
  c.sx += (x - c.sx) * k;
  c.sz += (z - c.sz) * k;
  let da = c.car.a - c.sa;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  c.sa += da * k;
}
