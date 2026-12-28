/**
 * Tonight's orders: three optional goals per night that pay a bonus. Most of them can only be done by
 * playing against the police AI (fake out its car, beat a bluff call, escape where it gave you no
 * chance), so they teach its systems by giving the player a reason to try them.
 * Pure: facts about each escape in, progress out. Tested in tests/orders.test.ts.
 */
import type { Exit } from './city';

/** What happened at one escape, as the orders see it. */
export interface EscapeFact {
  exit: Exit;
  /** the chance the sealed plan gave this exit */
  prior: number;
  /** its car went to another exit */
  baited: boolean;
  /** you bet on this exit and took it */
  calledIt: boolean;
  /** it called your bluff during this chase */
  bluffCalled: boolean;
  /** it called your bluff and you went where you were looking */
  doubleBluff: boolean;
  /** seconds from the alarm to the escape */
  chaseT: number;
  /** car condition when you got out, 0..100 */
  hp: number;
}

export type OrderId = 'bait' | 'bait2' | 'surprise' | 'beatCall' | 'doubleBluff' | 'callIt' | 'callIt2' | 'spread' | 'fast' | 'clean';

export interface Order {
  id: OrderId;
  text: string;
  reward: number;
  /** the order is about the police AI, not just driving */
  ai: boolean;
  /** how many escapes must count, and which ones do */
  need: number;
  counts: (f: EscapeFact) => boolean;
  /** orders about the whole night count something other than escapes */
  night?: (facts: readonly EscapeFact[]) => number;
}

export const ORDERS: readonly Order[] = [
  { id: 'bait', text: 'Fake out its car, then escape', reward: 15000, ai: true, need: 1, counts: (f) => f.baited },
  { id: 'bait2', text: 'Fake out its car on 2 banks', reward: 30000, ai: true, need: 2, counts: (f) => f.baited },
  { id: 'surprise', text: 'Escape by an exit it gave under 20%', reward: 20000, ai: true, need: 1, counts: (f) => f.prior < 0.2 },
  { id: 'beatCall', text: 'Escape after it calls your bluff', reward: 20000, ai: true, need: 1, counts: (f) => f.bluffCalled },
  { id: 'doubleBluff', text: 'Double bluff: it calls a fake, you go straight', reward: 30000, ai: true, need: 1, counts: (f) => f.doubleBluff },
  { id: 'callIt', text: 'Call your shot and escape there', reward: 10000, ai: false, need: 1, counts: (f) => f.calledIt },
  { id: 'callIt2', text: 'Call your shot right on 2 banks', reward: 25000, ai: false, need: 2, counts: (f) => f.calledIt },
  { id: 'spread', text: 'Use 3 different exits tonight', reward: 20000, ai: true, need: 3, counts: () => false, night: (fs) => new Set(fs.map((f) => f.exit)).size },
  { id: 'fast', text: 'Escape within 30 s of the alarm', reward: 10000, ai: false, need: 1, counts: (f) => f.chaseT <= 30 },
  { id: 'clean', text: 'Escape with the car above 80%', reward: 10000, ai: false, need: 1, counts: (f) => f.hp > 80 },
];

const BY_ID = new Map(ORDERS.map((o) => [o.id, o]));
export const order = (id: OrderId): Order => BY_ID.get(id)!;

/** Progress on one order: how many have counted so far (capped at need). */
export function progress(o: Order, facts: readonly EscapeFact[]): number {
  const n = o.night ? o.night(facts) : facts.filter(o.counts).length;
  return Math.min(o.need, n);
}

export const done = (o: Order, facts: readonly EscapeFact[]): boolean => progress(o, facts) >= o.need;

/**
 * Three orders for a night: at least two about the AI, never two versions of the same goal
 * (bait and bait2, callIt and callIt2). The bluff orders need a file that already shows fakes,
 * so a new player is not handed goals that cannot happen tonight.
 */
export function pickOrders(rng: () => number, bluffy: boolean): OrderId[] {
  const family = (id: OrderId) => id.replace(/2$/, '');
  const pool = ORDERS.filter((o) => bluffy || (o.id !== 'beatCall' && o.id !== 'doubleBluff'));
  const out: Order[] = [];
  const take = (from: Order[]) => {
    const ok = from.filter((o) => !out.some((x) => family(x.id) === family(o.id)));
    if (ok.length) out.push(ok[Math.floor(rng() * ok.length) % ok.length]!);
  };
  take(pool.filter((o) => o.ai));
  take(pool.filter((o) => o.ai));
  take(pool);
  return out.map((o) => o.id);
}

/** Orders that the newest escape just finished (were not done before it). */
export function newlyDone(ids: readonly OrderId[], before: readonly EscapeFact[], after: readonly EscapeFact[]): Order[] {
  return ids.map(order).filter((o) => !done(o, before) && done(o, after));
}
