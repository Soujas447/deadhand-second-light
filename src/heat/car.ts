import type { Box } from './city';

/**
 * Arcade car physics in 2D (x, z). Heading a: forward = (sin a, cos a).
 * Increasing a turns LEFT from the driver's view.
 */
export interface Car {
  x: number;
  z: number;
  a: number;
  vx: number;
  vz: number;
  hp: number;
  r: number;
  maxSpeed: number;
  accel: number;
  grip: number;
  /** extra yaw rate (rad/s) from a hit, e.g. a PIT; decays */
  spin?: number;
}

export interface Drive {
  throttle: number; // 0..1
  brake: number; // 0..1 (brakes, then reverses)
  steer: number; // -1 right .. +1 left
  handbrake: boolean;
}

export function makeCar(x: number, z: number, a: number, maxSpeed = 46, accel = 26): Car {
  return { x, z, a, vx: 0, vz: 0, hp: 100, r: 2, maxSpeed, accel, grip: 7 };
}

export function forwardSpeed(c: Car): number {
  return c.vx * Math.sin(c.a) + c.vz * Math.cos(c.a);
}

export function speed(c: Car): number {
  return Math.hypot(c.vx, c.vz);
}

/** Advance one step. Returns sideways slip speed (for skids and smoke). */
export function stepCar(c: Car, d: Drive, dt: number): number {
  const fx = Math.sin(c.a);
  const fz = Math.cos(c.a);
  const rx = Math.cos(c.a);
  const rz = -Math.sin(c.a);
  let fwd = c.vx * fx + c.vz * fz;
  let lat = c.vx * rx + c.vz * rz;

  if (d.throttle > 0) fwd += d.throttle * c.accel * Math.max(0, 1 - fwd / c.maxSpeed) * dt;
  if (d.brake > 0) {
    if (fwd > 1) fwd = Math.max(0, fwd - d.brake * 48 * dt);
    else fwd = Math.max(-14, fwd - d.brake * 16 * dt);
  }
  if (d.handbrake) fwd *= 1 - 1.1 * dt;
  fwd *= 1 - 0.12 * dt; // drag
  if (d.throttle === 0 && d.brake === 0) fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), 4 * dt);

  // Steering: strongest at moderate speed, reversed when reversing.
  const sp = Math.abs(fwd);
  const yaw = d.steer * 2.5 * Math.min(1, sp / 7) * (1 / (1 + sp / 55)) * (d.handbrake ? 1.45 : 1);
  c.a += yaw * Math.sign(fwd || 1) * dt;

  let grip = d.handbrake ? 1.3 : c.grip;
  if (c.spin) {
    c.a += c.spin * dt;
    c.spin *= Math.exp(-2.4 * dt);
    if (Math.abs(c.spin) > 0.8) grip = Math.min(grip, 1.6);
    if (Math.abs(c.spin) < 0.05) c.spin = 0;
  }
  lat *= Math.exp(-grip * dt);

  const nfx = Math.sin(c.a);
  const nfz = Math.cos(c.a);
  const nrx = Math.cos(c.a);
  const nrz = -Math.sin(c.a);
  c.vx = nfx * fwd + nrx * lat;
  c.vz = nfz * fwd + nrz * lat;
  c.x += c.vx * dt;
  c.z += c.vz * dt;
  return Math.abs(lat);
}

export interface Hit {
  speed: number; // impact speed into the surface
  x: number;
  z: number;
  nx: number;
  nz: number;
  box: Box;
}

/** Push the car out of boxes; bounce. Returns the hardest hit this step. */
export function collideBoxes(c: Car, boxes: readonly Box[]): Hit | null {
  let worst: Hit | null = null;
  for (const b of boxes) {
    if (c.x < b.x0 - c.r || c.x > b.x1 + c.r || c.z < b.z0 - c.r || c.z > b.z1 + c.r) continue;
    const px = Math.max(b.x0, Math.min(c.x, b.x1));
    const pz = Math.max(b.z0, Math.min(c.z, b.z1));
    let nx = c.x - px;
    let nz = c.z - pz;
    let d = Math.hypot(nx, nz);
    if (d >= c.r) continue;
    if (d < 1e-6) {
      // centre inside the box: push out along the shallowest side
      const opts = [
        [c.x - b.x0, -1, 0],
        [b.x1 - c.x, 1, 0],
        [c.z - b.z0, 0, -1],
        [b.z1 - c.z, 0, 1],
      ] as const;
      const m = [...opts].sort((p, q) => p[0] - q[0])[0]!;
      nx = m[1];
      nz = m[2];
      c.x += nx * (m[0] + c.r);
      c.z += nz * (m[0] + c.r);
    } else {
      nx /= d;
      nz /= d;
      c.x += nx * (c.r - d);
      c.z += nz * (c.r - d);
    }
    const vn = c.vx * nx + c.vz * nz;
    if (vn < 0) {
      c.vx -= 1.35 * vn * nx;
      c.vz -= 1.35 * vn * nz;
      c.vx *= 0.82;
      c.vz *= 0.82;
      if (!worst || -vn > worst.speed) worst = { speed: -vn, x: px, z: pz, nx, nz, box: b };
    }
  }
  return worst;
}

/** Car-vs-car: equal-mass push and bounce. Returns closing speed (0 if none). */
export function collideCars(a: Car, b: Car): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d = Math.hypot(dx, dz);
  const min = a.r + b.r;
  if (d >= min || d < 1e-6) return 0;
  const nx = dx / d;
  const nz = dz / d;
  const push = (min - d) / 2;
  a.x -= nx * push;
  a.z -= nz * push;
  b.x += nx * push;
  b.z += nz * push;
  const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (rel <= 0) return 0;
  const j = rel * 0.9;
  a.vx -= j * nx;
  a.vz -= j * nz;
  b.vx += j * nx;
  b.vz += j * nz;
  return rel;
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
