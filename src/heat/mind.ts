import { emptyMemory, liveRead, readBluff, type Dist4, type HeatMemory } from './brain';
import { EXITS, type Exit } from './city';

/**
 * The police mind during one chase: every decision it makes live, and nothing
 * else. No rendering, no sound, no DOM: it takes what the police can see and
 * returns events. The game turns those into slams, radio lines and police
 * cars, so the whole decision loop can be tested headless (tests/mind.test.ts).
 *
 * Three levels, each fed by the one before:
 *   1. prior    - where it predicted you would go, sealed before you moved (brain.predict)
 *   2. heading  - where you are driving now, from position and velocity (brain.liveRead)
 *   3. bluff    - once you look committed to an exit, whether that is a fake (brain.readBluff)
 */
export type MindEvent =
  /** it has decided your run at `looked` is a fake and is watching `watch` instead */
  | { kind: 'callBluff'; looked: Exit; watch: Exit }
  /** its interceptor is committed to the wrong exit: your fake worked */
  | { kind: 'bit'; exit: Exit }
  /** it sends a car to cut you off at `exit`; `bluff` if it went there because it called your bluff */
  | { kind: 'send'; exit: Exit; bluff: boolean };

/** What the police can see: your position and velocity (or your last known move when they lost you). */
export interface Sight {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/** How often it re-reads you, in seconds. */
export const READ_EVERY = 0.4;
/** It does nothing for the first seconds of a chase: the alarm has just gone off. */
export const SETTLE = 3;
/** Holding a line at one exit this long (above COMMIT) means you "look committed". */
export const COMMIT_TIME = 1.2;
export const COMMIT = 0.55;
/** It sends a car once its read of one exit passes this, and only if it can still get there first. */
export const SEND = 0.5;
/** Closer than this to the gate, a car sent now would arrive too late. */
export const TOO_LATE = 45;

export class PoliceMind {
  /** the read shown on screen: all three levels, smoothed */
  live: Dist4;
  /** the plain heading read, smoothed (level 2 only) */
  geo: Dist4 = [0.25, 0.25, 0.25, 0.25];
  /** the exit you looked committed to (-1: not yet) */
  looked: Exit | -1 = -1;
  bluffCall = false;
  bit = false;
  sent: Exit[] = [];
  private lookT = 0;
  private t = 0;
  /** seconds after the alarm before it reads you (your crew can delay it) */
  private readonly settle: number;
  /** what its bluff read draws on: your file, or nothing when your crew wiped it */
  private readonly bluffMem: HeatMemory;

  constructor(
    readonly mem: HeatMemory,
    readonly prior: Dist4,
    opts: { settle?: number; blindBluff?: boolean } = {},
  ) {
    this.live = [...prior] as Dist4;
    this.settle = SETTLE + (opts.settle ?? 0);
    this.bluffMem = opts.blindBluff ? emptyMemory() : mem;
  }

  /** Between chases: no read, nothing sent. */
  static idle(mem: HeatMemory): PoliceMind {
    return new PoliceMind(mem, [0.25, 0.25, 0.25, 0.25]);
  }

  /**
   * Advance by dt. chaseT: seconds since the alarm. units: how many cars it may
   * send this chase. you: where you really are (to judge whether a car can
   * still cut you off).
   */
  update(dt: number, sight: Sight, chaseT: number, units: number, you: { x: number; z: number }): MindEvent[] {
    this.t -= dt;
    if (this.t > 0) return [];
    this.t = READ_EVERY;
    const out: MindEvent[] = [];
    const geo = liveRead(this.prior, sight.x, sight.z, sight.vx, sight.vz);
    this.geo = this.geo.map((v, i) => v * 0.6 + geo[i]! * 0.4) as Dist4;
    const gTop = this.geo.indexOf(Math.max(...this.geo)) as Exit;
    if (this.looked === -1 && chaseT >= this.settle) {
      this.lookT = this.geo[gTop]! > COMMIT ? this.lookT + READ_EVERY : 0;
      if (this.lookT >= COMMIT_TIME) this.looked = gTop;
    }
    const fresh = readBluff(this.geo, this.bluffMem, this.looked);
    // smoothed for the screen only, so the panel reads like a mind changing, not flicker.
    // Decisions use the belief itself: deciding on the smoothed copy lags a step, and once sent a
    // car to the exit it was about to call a bluff on, then "bit" on its own change of mind.
    this.live = this.live.map((v, i) => v * 0.6 + fresh[i]! * 0.4) as Dist4;
    if (chaseT < this.settle) {
      // not reading you yet: the panel holds its sealed plan
      this.live = [...this.prior] as Dist4;
      return out;
    }

    const top = fresh.indexOf(Math.max(...fresh)) as Exit;
    const L = this.looked;
    const callsBluff = L !== -1 && top !== L && gTop === L;
    if (L !== -1 && callsBluff && !this.bluffCall) {
      this.bluffCall = true;
      out.push({ kind: 'callBluff', looked: L, watch: top });
    }
    if (!this.bit && this.sent.length > 0 && !this.sent.includes(top) && fresh[top]! > 0.45) {
      this.bit = true;
      out.push({ kind: 'bit', exit: this.sent[0]! });
    }
    // no car goes out until you look committed: that is when it decides whether you are bluffing
    if (L !== -1 && fresh[top]! > SEND && !this.sent.includes(top) && this.sent.length < units) {
      const e = EXITS[top]!;
      if (Math.hypot(e.gx - e.ox * 2 - you.x, e.gz - e.oz * 2 - you.z) >= TOO_LATE) {
        this.sent.push(top);
        out.push({ kind: 'send', exit: top, bluff: callsBluff });
      }
    }
    return out;
  }
}
