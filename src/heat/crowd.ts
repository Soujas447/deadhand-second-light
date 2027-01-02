import { EXITS, type Box, type Exit } from './city';
import type { HeatMemory } from './brain';
import { MirrorRound, planTwin } from './mirror';

/**
 * THE CROWD. Bank 3: every getaway you have really driven is on the road again, at once, in a car
 * exactly like yours. The police know one of them is you, and not which. The rule of the night turns over:
 * until now a habit got you caught, and now your habits are your disguise. Drive roads you have driven,
 * the way you drove them, close to another you, and you are one more memory. Race, slide, crash or take a
 * street you never took, and you are the one that is real.
 *
 * THE LIGHT. A recording cannot react, so the police test for that: every few seconds the helicopter puts its
 * light on you. Brake, use nitro, slide or crash in it and they know. Hold your line and they believe you, for a
 * payment that grows each time while the tests get longer and closer together. So: leave now, or stay for one more?
 *
 * The other cars are recordings of your own escapes (Recorder). If there are too few, the rest are drives
 * the police model makes up from your file, and the screen says so. No rendering here.
 */
export const STEP = 0.25; // seconds between recorded points
const MAX_POINTS = 240; // one minute
const KEEP = 6;
export const CROWD_SIZE = 7;

export interface Route {
  /** x, z, x, z... every STEP seconds */
  pts: number[];
  exit: Exit;
  bank: { x: number; z: number };
  /** true: you drove this. false: the police model imagined it */
  real: boolean;
}

/** Writes down where you drive during a chase. */
export class Recorder {
  private pts: number[] = [];
  private next = 0;
  reset() {
    this.pts = [];
    this.next = 0;
  }
  sample(t: number, x: number, z: number) {
    if (t < this.next || this.pts.length >= MAX_POINTS * 2) return;
    this.next = t + STEP;
    this.pts.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10);
  }
  /** The finished drive, or null if it is too short, or too long to have been kept whole. */
  take(exit: Exit, bank: { x: number; z: number }): Route | null {
    if (this.pts.length < 32 || this.pts.length >= MAX_POINTS * 2) return null;
    return { pts: [...this.pts], exit, bank: { ...bank }, real: true };
  }
}

export const keepRoute = (list: readonly Route[], r: Route | null): Route[] => (r ? [...list, r].slice(-KEEP) : [...list]);

export function isRoutes(v: unknown): v is Route[] {
  const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 2000;
  return (
    Array.isArray(v) &&
    v.length <= KEEP &&
    v.every((r: Route) => !!r && Array.isArray(r.pts) && r.pts.length >= 32 && r.pts.length <= MAX_POINTS * 2 && r.pts.length % 2 === 0 && r.pts.every(num) && [0, 1, 2, 3].includes(r.exit) && !!r.bank && num(r.bank.x) && num(r.bank.z))
  );
}

/** A getaway the police model imagines for you, driven once without drawing it. */
export function imagineRoute(mem: HeatMemory, bank: { x: number; z: number }, solid: readonly Box[], rng: () => number): Route {
  const plan = planTwin(mem, bank, rng);
  const r = new MirrorRound(plan, bank, solid);
  r.me.x = r.me.z = -5000; // nobody is chasing it
  const pts: number[] = [];
  const park = { throttle: 0, brake: 1, steer: 0, handbrake: false };
  while (!r.end && pts.length < MAX_POINTS * 2) {
    pts.push(r.twin.car.x, r.twin.car.z);
    for (let i = 0; i < 8; i++) r.step(park, STEP / 8);
  }
  if (r.end === 'escaped') pts.push(r.twin.car.x, r.twin.car.z); // all the way out, not short of the gate
  return { pts, exit: plan.exit, bank, real: false };
}

export interface Self {
  route: Route;
  /** seconds after the alarm before it sets off */
  delay: number;
  /** metres to the side of the recorded line, so cars that leave together do not overlap */
  lane: number;
  x: number;
  z: number;
  a: number;
  vx: number;
  vz: number;
  state: 'waiting' | 'driving' | 'gone' | 'arrested';
  /** suspicion, on the same scale as yours */
  heat: number;
  held: number;
}

export interface YouNow {
  x: number;
  z: number;
  speed: number;
  nitro: boolean;
  sliding: boolean;
  braking: boolean;
  /** you hit something this step */
  crashed: boolean;
}

const FAMILIAR = 15; // metres from a road you drove
const CLOSE = 24; // metres at which two of you blur together
const ARREST = 1.5;
const COMING = 1.8; // seconds of warning before the light is on you
/** Seconds the light stays, and seconds until the next one, after you have held your line n times. */
export const lightLen = (n: number) => Math.min(5, 2.4 + n * 0.45);
export const lightGap = (n: number) => Math.max(4, 7 - n * 0.6);
/** What holding your line for the nth time pays. */
export const heldPay = (n: number) => Math.min(10000, 2500 * n);
const AGAIN = 6; // seconds before a self that got away sets off again

export class Crowd {
  readonly selves: Self[];
  /** your suspicion before it is compared with the others */
  heat = -0.4;
  /** chance, in the police's eyes, that each car is the real one: [you, ...selves] */
  belief: number[] = [];
  /** who they are after: -1 you, else an index into selves, -2 nobody yet */
  prime = -2;
  why = '';
  familiar = true;
  close = false;
  wrong = 0;
  t = 0;
  light: '' | 'coming' | 'on' = '';
  /** seconds left of this state of the light */
  lightT = 6;
  /** times you held your line in the light */
  held = 0;
  /** what the light did in this step */
  event: '' | 'coming' | 'held' | 'flinched' = '';

  constructor(routes: readonly Route[], mem: HeatMemory, bank: { x: number; z: number }, solid: readonly Box[], rng: () => number) {
    const real = [...routes].reverse().slice(0, 4);
    const made = Array.from({ length: CROWD_SIZE - real.length }, () => imagineRoute(mem, bank, solid, rng));
    // three burst out of this bank with you; the rest follow in ones, so there is always another you to hide behind
    const DELAYS = [0, 0.5, 1.1, 5, 9, 14, 19];
    const LANES = [3.1, -3.1, 0, 2, -2, 0, 2];
    let here = 0;
    this.selves = [...real, ...made].map((route) => {
      const near = Math.hypot(route.bank.x - bank.x, route.bank.z - bank.z) < 5;
      return { route, delay: near ? DELAYS[here]! : 0, lane: near ? LANES[here++]! : 0, x: route.pts[0]!, z: route.pts[1]!, a: 0, vx: 0, vz: 0, state: 'waiting' as const, heat: 0, held: 0 };
    });
  }

  /** Other yous the police have not arrested. */
  get left() {
    return this.selves.filter((s) => s.state !== 'arrested').length;
  }

  /** Nearest point of any of your roads: how far, and a spot a little further along it (where the arrow points). */
  road(x: number, z: number): { d: number; x: number; z: number } {
    let best = { d: Infinity, x, z };
    for (const s of this.selves) {
      const p = s.route.pts;
      for (let i = 0; i < p.length; i += 2) {
        const d = Math.hypot(p[i]! - x, p[i + 1]! - z);
        if (d < best.d) {
          let j = i;
          while (j + 2 < p.length && Math.hypot(p[j]! - x, p[j + 1]! - z) < 30) j += 2;
          best = { d, x: p[j]!, z: p[j + 1]! };
        }
      }
    }
    return best;
  }

  /** cops: positions of working police cars. Returns the self they just arrested by mistake, or null. */
  step(dt: number, you: YouNow, cops: readonly { x: number; z: number }[]): Self | null {
    this.t += dt;
    this.selves.forEach((s, i) => this.drive(s, i, dt));
    this.familiar = this.road(you.x, you.z).d < FAMILIAR;
    this.close = this.selves.some((s) => s.state === 'driving' && Math.hypot(s.x - you.x, s.z - you.z) < CLOSE);
    let up = 0;
    const why: [number, string][] = [];
    const add = (rate: number, text: string) => {
      up += rate;
      why.push([rate, text]);
    };
    if (you.nitro) add(1.1, 'NITRO');
    if (!this.familiar) add(0.55, 'YOU NEVER DROVE THIS STREET');
    if (you.sliding) add(0.5, 'SLIDING');
    if (you.speed < 4 && this.t > 3) add(0.45, 'STOPPED');
    if (you.crashed) {
      this.heat += 0.45;
      why.push([2, 'CRASH']);
    }
    // alone on the road you slowly stand out; next to another you, you blur
    this.heat += (up || (this.close ? -0.8 : 0.14)) * dt;
    this.heat = Math.max(-0.6, Math.min(3, this.heat));
    this.why = why.sort((a, b) => b[0] - a[0])[0]?.[1] ?? (this.close ? 'BLENDING IN' : 'ALONE · GET NEAR ANOTHER YOU');
    this.shine(dt, you);
    this.judge();
    const s = this.selves[this.prime];
    if (s) {
      s.held = cops.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < 11) ? s.held + dt : Math.max(0, s.held - dt * 0.5);
      if (s.held > ARREST) {
        s.state = 'arrested';
        s.vx = s.vz = 0;
        this.wrong++;
        this.judge();
        return s;
      }
    }
    return null;
  }

  private shine(dt: number, you: YouNow) {
    this.event = '';
    if (!this.left) {
      this.light = '';
      return;
    }
    this.lightT -= dt;
    if (this.light === 'on') {
      const flinch = you.braking ? 'YOU BRAKED' : you.nitro ? 'YOU USED NITRO' : you.sliding ? 'YOU SLID' : you.crashed ? 'YOU CRASHED' : you.speed < 8 ? 'YOU STOPPED' : '';
      if (flinch) {
        this.heat = Math.max(1.7, this.heat + 0.8);
        this.prime = -1;
        this.why = flinch;
        this.event = 'flinched';
      } else if (this.lightT <= 0) {
        this.held++;
        this.heat = -0.6;
        this.event = 'held';
        // the next best suspect takes the blame
        const o = this.selves.filter((s) => s.state === 'driving').sort((a, b) => b.heat - a.heat)[0];
        if (o) o.heat = Math.min(1.6, o.heat + 0.9);
      } else return;
      this.light = '';
      this.lightT = lightGap(this.held);
    } else if (this.lightT <= 0) {
      if (this.light === 'coming') {
        this.light = 'on';
        this.lightT = lightLen(this.held);
      } else if (!atGate(you.x, you.z)) {
        this.light = 'coming';
        this.lightT = COMING;
        this.event = 'coming';
      }
    }
  }

  private drive(s: Self, i: number, dt: number) {
    if (s.state === 'arrested') return;
    const t = this.t - s.delay;
    if (t < 0) return;
    if (s.state === 'gone') s.heat = s.held = 0;
    s.state = 'driving';
    const p = s.route.pts;
    const u = t / STEP;
    const k = Math.floor(u);
    if (k * 2 + 3 >= p.length) {
      // it got out. A while later the same memory sets off again, so a slow player is never left alone for good
      s.state = 'gone';
      s.delay = this.t + AGAIN;
      return;
    }
    const f = u - k;
    const at = (j: number) => p[k * 2 + j]!;
    s.x = at(0) + (at(2) - at(0)) * f;
    s.z = at(1) + (at(3) - at(1)) * f;
    s.vx = (at(2) - at(0)) / STEP;
    s.vz = (at(3) - at(1)) / STEP;
    const sp = Math.hypot(s.vx, s.vz);
    if (sp > 2) {
      const want = Math.atan2(s.vx, s.vz);
      const d = Math.atan2(Math.sin(want - s.a), Math.cos(want - s.a));
      s.a = t < 0.3 ? want : s.a + d * Math.min(1, dt * 9);
    }
    // judged on how you really drove: the nights you used nitro look guilty, the slow ones innocent
    s.x += Math.cos(s.a) * s.lane;
    s.z -= Math.sin(s.a) * s.lane;
    s.heat += (sp > 47 ? 0.5 : sp < 4 ? 0.2 : -0.3) * dt;
    s.heat = Math.max(-0.4, Math.min(1.6, s.heat + Math.sin(this.t * (0.5 + i * 0.13) + i * 2.1) * 0.5 * dt));
  }

  private judge() {
    if (!this.left) {
      // they have arrested every other you, and believe the real one is among them
      this.belief = this.belief.map(() => 0);
      this.prime = -2;
      return;
    }
    const on = (s: Self) => s.state === 'driving';
    const w = [Math.exp(this.heat * 1.6), ...this.selves.map((s) => (on(s) ? Math.exp(s.heat * 1.6) : 0))];
    const sum = w.reduce((a, b) => a + b, 0);
    this.belief = w.map((x) => x / sum);
    const top = this.belief.indexOf(Math.max(...this.belief)) - 1;
    const was = this.prime >= -1 ? this.belief[this.prime + 1]! : 0;
    // they stay on a car until another is clearly more suspicious
    if (top !== this.prime && this.belief[top + 1]! > was + 0.04) this.prime = top;
  }

  /** The gates shut only on the prime suspect. */
  get wanted() {
    return this.prime === -1;
  }
}

/** Which gate you are at, if any: from here the gates no longer change (so none can close on top of you). */
export function atGate(x: number, z: number): boolean {
  return EXITS.some((e) => Math.hypot(e.gx - x, e.gz - z) < 12 || (x - e.gx) * e.ox + (z - e.gz) * e.oz > 2);
}
