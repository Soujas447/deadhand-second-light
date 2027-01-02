import { G, S, blocks, nodeOf } from './city';
import { forwardSpeed, makeCar, speed, wrapAngle, type Car, type Drive } from './car';

/**
 * Police driving. Cops follow the road grid intersection by intersection
 * toward a goal; when they can see you down a straight road (or are close)
 * they drive straight at where you are going to be.
 */
export interface Cop {
  id: number;
  car: Car;
  /** next intersection (grid indices) */
  wp: [number, number];
  /** intersection we came from, to avoid U-turns */
  prev: [number, number];
  /** a fixed place to go (interceptor), else chase the player */
  goal: { x: number; z: number } | null;
  stuck: number;
  reverse: number;
  /** seconds until it is back in the chase after a wreck; 0 = active */
  wrecked: number;
  parked: boolean;
  /** pack tactic: chase = tail you, pit = go for your rear corner, cut = block the crossing ahead */
  role: 'chase' | 'pit' | 'cut';
}

export function makeCop(id: number, x: number, z: number, a: number, top: number): Cop {
  const car = makeCar(x, z, a, top, 24);
  car.grip = 8;
  const n = nodeOf(x, z);
  return { id, car, wp: n, prev: n, goal: null, stuck: 0, reverse: 0, wrecked: 0, parked: false, role: 'chase' };
}

const BLOCKS = blocks();

/** Does the straight line from a to b clear every block (with a car-width margin)? */
export function lineClear(ax: number, az: number, bx: number, bz: number, margin = 1.8): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  for (const b of BLOCKS) {
    let t0 = 0;
    let t1 = 1;
    const x0 = b.x0 - margin, x1 = b.x1 + margin, z0 = b.z0 - margin, z1 = b.z1 + margin;
    if (Math.abs(dx) < 1e-9) {
      if (ax < x0 || ax > x1) continue;
    } else {
      let ta = (x0 - ax) / dx;
      let tb = (x1 - ax) / dx;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) continue;
    }
    if (Math.abs(dz) < 1e-9) {
      if (az < z0 || az > z1) continue;
    } else {
      let ta = (z0 - az) / dz;
      let tb = (z1 - az) / dz;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) continue;
    }
    return false;
  }
  return true;
}

function sees(c: Car, px: number, pz: number): boolean {
  const d = Math.hypot(px - c.x, pz - c.z);
  if (d > 170) return false;
  return lineClear(c.x, c.z, px, pz);
}

/** Pick the next intersection one step closer to the target node. */
function nextNode(cop: Cop, ti: number, tj: number): [number, number] {
  const [ci, cj] = cop.wp;
  const di = Math.sign(ti - ci);
  const dj = Math.sign(tj - cj);
  const opts: [number, number][] = [];
  const iFirst = Math.abs(ti - ci) > Math.abs(tj - cj) || (Math.abs(ti - ci) === Math.abs(tj - cj) && cop.id % 2 === 0);
  if (iFirst) {
    if (di) opts.push([ci + di, cj]);
    if (dj) opts.push([ci, cj + dj]);
  } else {
    if (dj) opts.push([ci, cj + dj]);
    if (di) opts.push([ci + di, cj]);
  }
  const ok = opts.filter(([i, j]) => !(i === cop.prev[0] && j === cop.prev[1]) && i >= 0 && j >= 0 && i <= G && j <= G);
  if (ok[0]) return ok[0];
  if (cop.goal && opts[0]) {
    // the only way there is straight back: go round the block, a U-turn in a street ends on a wall
    const side: [number, number][] = opts[0][0] === ci ? [[ci + 1, cj], [ci - 1, cj]] : [[ci, cj + 1], [ci, cj - 1]];
    const mid = (n: [number, number]) => Math.hypot(n[0] - G / 2, n[1] - G / 2);
    return side.filter(([i, j]) => i >= 0 && j >= 0 && i <= G && j <= G).sort((p, q) => mid(p) - mid(q))[0] ?? opts[0];
  }
  return opts[0] ?? [ci, cj];
}

/**
 * Decide this frame's controls. px/pz/pvx/pvz: the player.
 * Returns the controls; mutates the cop's route state.
 */
export function copDrive(cop: Cop, px: number, pz: number, pvx: number, pvz: number, dt: number): Drive {
  const c = cop.car;
  if (cop.parked) return { throttle: 0, brake: 1, steer: 0, handbrake: false };
  let tx: number;
  let tz: number;
  const chasing = !cop.goal;
  if (chasing && sees(c, px, pz)) {
    const d = Math.hypot(px - c.x, pz - c.z);
    const lead = Math.min(0.9, d / 50);
    tx = px + pvx * lead;
    tz = pz + pvz * lead;
    const ps = Math.hypot(pvx, pvz);
    if (cop.role === 'pit' && d < 18 && ps > 8) {
      // PIT: line up on your rear corner (the side it is already on) and steer into it
      const fx = pvx / ps;
      const fz = pvz / ps;
      const lat = (c.x - px) * fz - (c.z - pz) * fx;
      const side = lat >= 0 ? 1 : -1;
      const along = (c.x - px) * fx + (c.z - pz) * fz;
      const inward = along > -3 ? 0.6 : 1.7; // alongside: tuck in; behind: line up first
      tx = px + pvx * 0.25 - fx * 1.6 + fz * side * inward;
      tz = pz + pvz * 0.25 - fz * 1.6 - fx * side * inward;
    }
    cop.wp = nodeOf(c.x, c.z);
  } else {
    const gx = cop.goal ? cop.goal.x : px;
    const gz = cop.goal ? cop.goal.z : pz;
    const [ti, tj] = nodeOf(gx, gz);
    let wx = cop.wp[0] * S;
    let wz = cop.wp[1] * S;
    if (Math.hypot(wx - c.x, wz - c.z) < 9) {
      if (cop.wp[0] === ti && cop.wp[1] === tj) {
        // at the goal's intersection: drive to the goal itself
        wx = gx;
        wz = gz;
      } else {
        const nn = nextNode(cop, ti, tj);
        cop.prev = cop.wp;
        cop.wp = nn;
        wx = nn[0] * S;
        wz = nn[1] * S;
      }
    }
    tx = wx;
    tz = wz;
    if (cop.goal && Math.hypot(cop.goal.x - c.x, cop.goal.z - c.z) < 10) {
      // interceptor in place: wait, then join the chase when the player is near
      if (Math.hypot(px - c.x, pz - c.z) < 70) cop.goal = null;
      else return { throttle: 0, brake: 1, steer: 0, handbrake: false };
    }
  }

  const want = Math.atan2(tx - c.x, tz - c.z);
  const diff = wrapAngle(want - c.a);
  const sp = speed(c);
  if (cop.reverse > 0) {
    cop.reverse -= dt;
    return { throttle: 0, brake: 1, steer: -Math.sign(diff), handbrake: false };
  }
  const fwd = forwardSpeed(c);
  if (fwd < 1.5) cop.stuck += dt;
  else cop.stuck = Math.max(0, cop.stuck - dt * 2);
  if (cop.stuck > 1.1) {
    cop.stuck = 0;
    cop.reverse = 0.8;
  }
  const ad = Math.abs(diff);
  const steer = Math.max(-1, Math.min(1, diff * 2.4));
  const corner = ad > 0.55 && sp > 19;
  return {
    throttle: corner ? 0 : ad < 0.5 ? 1 : 0.55,
    brake: corner ? 0.7 : 0,
    steer,
    handbrake: ad > 1.1 && sp > 14,
  };
}
