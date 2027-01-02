import { EXITS, EXIT_NAMES, type Exit } from './city';

/**
 * The police brain. Before each chase it predicts which of the four exits you
 * will use and places roadblocks there. It learns only from your real
 * getaways and keeps four simple ideas about you, weighting each by how well
 * it has predicted you so far (scored before it saw the answer):
 *
 *   uniform   - you are unpredictable
 *   favourite - you have a favourite exit
 *   repeat    - you go the same way you went last time
 *   nearest   - you take the closest (or 2nd, 3rd...) exit from the bank
 *   sequence  - after exit X you tend to go to exit Y (catches rotations)
 *
 * During the chase a second, live read uses the direction you are driving.
 *
 * A third layer models bluffing (a second level of reasoning: "it predicts
 * your fake"). It remembers which exit you SEEMED to head for during each
 * chase and which one you really took. From that it learns how often you
 * fake (the bluff rate) and where you double back to. Once you look committed
 * to an exit, it weighs "this is a bluff" by that rate. Honest drivers keep a
 * low rate and get the plain read; habitual fakers get read one level deeper,
 * and a double bluff (going where you look) beats it.
 */
export type Dist4 = [number, number, number, number];

export interface HeatMemory {
  v: 1;
  runs: number;
  best: number;
  getaways: number;
  /** decayed counts per exit */
  exits: Dist4;
  /** decayed counts per distance rank (0 = nearest exit) */
  ranks: Dist4;
  repeats: number;
  repeatChances: number;
  last: Exit | -1;
  /** forgetting log-score per idea: uniform, favourite, repeat, nearest, sequence */
  score: number[];
  /** decayed transition counts: next[last][exit] */
  next: number[][];
  /** raw counts for the debrief (not decayed) */
  tally: Dist4;
  nearestTaken: number;
  /** decayed: chases where you looked committed to an exit (bluff model) */
  feintChances?: number;
  /** decayed: of those, the ones where you left by another exit */
  feints?: number;
  /** decayed counts: swap[looked][took], only when they differ */
  swap?: number[][];
  /** decayed counts of the turn, (took - looked) mod 4: 1 = next exit round, 2 = opposite, 3 = previous */
  offs?: number[];
  /** the exit whose evidence you wiped by catching your twin (mirror.ts); cleared by your next escape */
  arrested?: Exit;
  /** per night: how many exits it called and how many it got right (last 8 nights, see rivalry.ts) */
  nights?: { calls: number; right: number }[];
}

export const IDEAS = ['UNPREDICTABLE', 'FAVOURITE EXIT', 'SAME AS LAST TIME', 'NEAREST EXIT', 'A PATTERN'] as const;
const DECAY = 0.88;
const FORGET = 0.8;

export function emptyMemory(): HeatMemory {
  return { v: 1, runs: 0, best: 0, getaways: 0, exits: [0, 0, 0, 0], ranks: [0, 0, 0, 0], repeats: 0, repeatChances: 0, last: -1, score: [0, 0, 0, 0, 0], next: [0, 1, 2, 3].map(() => [0, 0, 0, 0]), tally: [0, 0, 0, 0], nearestTaken: 0 };
}

const nums = (a: unknown, n: number) => Array.isArray(a) && a.length === n && a.every((x) => typeof x === 'number' && Number.isFinite(x));

/** A saved file is only used if every number the brain reads is really there (an old or edited save starts a fresh file instead of breaking learn()). */
export function isMemory(v: unknown): v is HeatMemory {
  const m = v as HeatMemory;
  if (!m || m.v !== 1) return false;
  if (!nums(m.exits, 4) || !nums(m.ranks, 4) || !nums(m.tally, 4) || !nums(m.score, IDEAS.length)) return false;
  if (!Array.isArray(m.next) || m.next.length !== 4 || !m.next.every((r) => nums(r, 4))) return false;
  if (![m.runs, m.best, m.getaways, m.repeats, m.repeatChances, m.nearestTaken].every((x) => typeof x === 'number' && Number.isFinite(x))) return false;
  if (!(m.last === -1 || [0, 1, 2, 3].includes(m.last))) return false;
  if (m.swap !== undefined && !(Array.isArray(m.swap) && m.swap.length === 4 && m.swap.every((r) => nums(r, 4)))) return false;
  if (m.offs !== undefined && !nums(m.offs, 4)) return false;
  if (m.arrested !== undefined && ![0, 1, 2, 3].includes(m.arrested)) delete m.arrested;
  if (m.nights !== undefined && !Array.isArray(m.nights)) m.nights = [];
  return true;
}

function norm(p: number[]): Dist4 {
  const s = p.reduce((a, b) => a + b, 0) || 1;
  return p.map((x) => x / s) as Dist4;
}

/** order: exits nearest-first from the bank. */
export function ideas(mem: HeatMemory, order: Exit[]): Dist4[] {
  const n = mem.exits.reduce((a, b) => a + b, 0);
  const uniform: Dist4 = [0.25, 0.25, 0.25, 0.25];
  const fav = norm(mem.exits.map((c) => c + 0.5));
  let rep: Dist4 = uniform;
  if (mem.last >= 0) {
    const r = (mem.repeats + 1) / (mem.repeatChances + 2);
    rep = [0, 1, 2, 3].map((i) => (i === mem.last ? r : (1 - r) / 3)) as Dist4;
  }
  const rr = mem.ranks.map((c) => (c + 0.5) / (n + 2));
  const near: Dist4 = [0, 0, 0, 0];
  order.forEach((e, k) => (near[e] = rr[k]!));
  let seq: Dist4 = uniform;
  if (mem.last >= 0) seq = norm(mem.next[mem.last]!.map((c) => c + 0.4));
  return [uniform, fav, rep, norm(near), seq];
}

export function weights(mem: HeatMemory): number[] {
  const top = Math.max(...mem.score);
  const w = mem.score.map((s) => Math.exp(s - top));
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / sum);
}

/** Where it thinks you will go, before you move. */
export function predict(mem: HeatMemory, order: Exit[]): Dist4 {
  const hs = ideas(mem, order);
  const w = weights(mem);
  const out: Dist4 = [0, 0, 0, 0];
  for (let h = 0; h < hs.length; h++) for (let i = 0; i < 4; i++) out[i] += w[h]! * hs[h]![i]!;
  return norm(out);
}

/** Which idea it trusts most right now. */
export function leadingIdea(mem: HeatMemory): number {
  const w = weights(mem);
  return w.indexOf(Math.max(...w));
}

/**
 * Choose k exits to block, sampled from the prediction sharpened by 1/temp.
 * Sampling (not argmax) keeps it from being trivially gamed.
 */
export function placeRoadblocks(p: Dist4, k: number, rng: () => number, temp = 0.55): Exit[] {
  const pool = p.map((x, i) => ({ i: i as Exit, w: Math.pow(Math.max(x, 1e-6), 1 / temp) }));
  const out: Exit[] = [];
  for (let n = 0; n < Math.min(k, 3); n++) {
    const sum = pool.reduce((a, b) => a + b.w, 0);
    let r = rng() * sum;
    let pick = pool.length - 1;
    for (let j = 0; j < pool.length; j++) {
      r -= pool[j]!.w;
      if (r <= 0) {
        pick = j;
        break;
      }
    }
    out.push(pool[pick]!.i);
    pool.splice(pick, 1);
  }
  return out;
}

/** From here up, its top exit is a real prediction: the voice says it, the slam shows it and a roadblock stands there. */
export const CONFIDENT = 0.4;

/**
 * The roadblocks the game really places. When it is confident, the first one
 * always stands at the exit it names (so "IT PREDICTS THE DOCKS" never comes
 * with an open Docks); any others are sampled from the rest. When it is
 * guessing, all of them are sampled.
 */
export function planRoadblocks(p: Dist4, k: number, rng: () => number): Exit[] {
  const top = p.indexOf(Math.max(...p)) as Exit;
  if (p[top]! < CONFIDENT) return placeRoadblocks(p, k, rng);
  if (k <= 1) return [top];
  const rest = p.map((x, i) => (i === top ? 0 : x)) as Dist4;
  return [top, ...placeRoadblocks(rest, k - 1, rng)];
}

/** Learn from a real getaway. Ideas are scored on what they said BEFORE the update. */
export function learn(mem: HeatMemory, order: Exit[], exit: Exit): void {
  const hs = ideas(mem, order);
  for (let h = 0; h < hs.length; h++) mem.score[h] = FORGET * mem.score[h]! + Math.log(Math.max(1e-4, hs[h]![exit]!));
  for (let i = 0; i < 4; i++) {
    mem.exits[i] *= DECAY;
    mem.ranks[i] *= DECAY;
  }
  mem.exits[exit] += 1;
  const rank = order.indexOf(exit);
  mem.ranks[rank] += 1;
  if (rank === 0) mem.nearestTaken++;
  if (mem.last >= 0) {
    const row = mem.next[mem.last]!;
    for (let i = 0; i < 4; i++) row[i] *= DECAY;
    row[exit] += 1;
    mem.repeatChances++;
    if (exit === mem.last) mem.repeats++;
  }
  mem.last = exit;
  delete mem.arrested;
  mem.tally[exit]++;
  mem.getaways++;
}

/**
 * Live read during the chase: the pre-chase prediction, pulled toward the
 * exits you are driving at. Plain geometry, no cheating: it sees what a
 * helicopter would see (your position and heading).
 */
export function liveRead(prior: Dist4, x: number, z: number, vx: number, vz: number): Dist4 {
  const sp = Math.hypot(vx, vz);
  const commit = Math.min(1, sp / 25);
  return norm(
    EXITS.map((e) => {
      const dx = e.gx - x;
      const dz = e.gz - z;
      const d = Math.hypot(dx, dz) || 1;
      const cos = sp > 1 ? (dx * vx + dz * vz) / (d * sp) : 0;
      return Math.sqrt(prior[e.id]) * Math.exp(2.6 * cos * commit) * (1 / (1 + d / 260));
    }),
  );
}

// ------------------------------------------------------------------ bluff model

/**
 * How likely you are to be faking once you look committed. Starts at 0.2 with
 * no evidence and is slow to believe you bluff: a quicker version caught
 * pattern fakers sooner but misread honest double-bluffers (scripts/bluff-eval.ts).
 */
export function bluffRate(mem: HeatMemory): number {
  return ((mem.feints ?? 0) + 0.4) / ((mem.feintChances ?? 0) + 2);
}

/** If you are faking the exit you look committed to, where you will really go. */
export function doubleBack(mem: HeatMemory, looked: Exit): Dist4 {
  const row = mem.swap?.[looked] ?? [0, 0, 0, 0];
  const offs = mem.offs ?? [0, 0, 0, 0];
  // the exact pair (faked X, took Y) plus the turn pattern (e.g. always the opposite exit), which every chase teaches
  return norm(row.map((c, i) => (i === looked ? 0 : c + offs[(i - looked + 4) % 4]! + 0.3)));
}

/**
 * The live read, one level deeper. geo is the plain heading read; looked is
 * the exit you looked committed to (-1 before you commit). Mixes in "this is
 * a bluff" weighted by your bluff rate.
 */
export function readBluff(geo: Dist4, mem: HeatMemory, looked: Exit | -1): Dist4 {
  if (looked === -1) return geo;
  const b = bluffRate(mem);
  const back = doubleBack(mem, looked);
  // "honest" means going where the heading points: sharpen the soft heading read
  const honest = norm(geo.map((g) => g ** 4));
  return norm(honest.map((h, i) => (1 - b) * h + b * back[i]!));
}

/** Learn from a chase: the exit you looked committed to, and the one you took. */
export function learnFeint(mem: HeatMemory, looked: Exit, took: Exit): void {
  mem.feintChances = (mem.feintChances ?? 0) * DECAY + 1;
  mem.feints = (mem.feints ?? 0) * DECAY + (took !== looked ? 1 : 0);
  if (!mem.swap) mem.swap = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
  if (!mem.offs) mem.offs = [0, 0, 0, 0];
  for (const row of mem.swap) for (let i = 0; i < 4; i++) row[i] *= DECAY;
  for (let i = 0; i < 4; i++) mem.offs[i] *= DECAY;
  if (took !== looked) {
    mem.swap[looked]![took] += 1;
    mem.offs[(took - looked + 4) % 4] += 1;
  }
}

/**
 * Why it thinks what it thinks: the idea it trusts most, how much, and the
 * evidence for it in plain words. Shown before each bank and kept in the
 * night's log, so the player can watch its reasoning change.
 */
export function explain(mem: HeatMemory): { idea: string; trust: number; evidence: string } {
  const w = weights(mem);
  const i = leadingIdea(mem);
  const n = mem.tally.reduce((a, b) => a + b, 0);
  // the distance idea learns WHICH rank you take (nearest, 2nd, 3rd...), so say which
  const rank = mem.ranks.indexOf(Math.max(...mem.ranks));
  const ORD = ['NEAREST', '2ND-NEAREST', '3RD-NEAREST', 'FARTHEST'];
  const idea = i === 3 ? `${ORD[rank]} EXIT` : IDEAS[i]!;
  const trust = w[i]!;
  if (n === 0) return { idea: 'NO FILE YET', trust: 0, evidence: 'It has never seen you escape. This getaway starts your file.' };
  const top = Math.max(...mem.tally);
  const fav = mem.tally.indexOf(top);
  if (i === 0 && mem.arrested !== undefined) return { idea, trust, evidence: `You arrested your ${EXIT_NAMES[mem.arrested]} habit. It lost that evidence and is starting again.` };
  const ev = [
    // a lifetime favourite can still lose to a coin toss when your recent runs broke it: say so, so the two lines never contradict
    n >= 5 && top / n >= 0.5 ? `You took the ${EXIT_NAMES[fav]} ${top} of ${n} times, but lately you broke the habit, so it stopped betting on it.` : 'None of its ideas has beaten a coin toss on you yet.',
    `You escaped by the ${EXIT_NAMES[fav]} ${top} of ${n} times.`,
    `You repeated your last exit ${mem.repeats} of ${mem.repeatChances} times.`,
    rank === 0 ? `You took the nearest exit ${mem.nearestTaken} of ${n} times.` : `You keep taking the ${ORD[rank]!.toLowerCase()} exit from the bank.`,
    mem.last !== -1 ? `It has seen where you go after the ${EXIT_NAMES[mem.last]}.` : 'It is looking for a pattern.',
  ];
  return { idea, trust, evidence: ev[i]! };
}

/** Plain-words lines about your habits, only when the evidence is strong. */
export function habitLines(mem: HeatMemory): string[] {
  const n = mem.tally.reduce((a, b) => a + b, 0);
  const out: string[] = [];
  if (n < 3) return out;
  const top = Math.max(...mem.tally);
  const fav = mem.tally.indexOf(top);
  if (top / n >= 0.5) out.push(`You escaped by the <b>${EXIT_NAMES[fav]}</b> ${top} of ${n} times.`);
  if (mem.nearestTaken / n >= 0.6) out.push(`You take the <b>nearest exit</b> ${Math.round((100 * mem.nearestTaken) / n)}% of the time.`);
  if (mem.repeatChances >= 3 && mem.repeats / mem.repeatChances >= 0.6) out.push(`You repeat your last getaway <b>${Math.round((100 * mem.repeats) / mem.repeatChances)}%</b> of the time.`);
  if ((mem.feintChances ?? 0) >= 2.5 && bluffRate(mem) >= 0.5) out.push(`You fake one exit and take another <b>${Math.round(100 * bluffRate(mem))}%</b> of the time.`);
  if (!out.length && n >= 5) out.push(`No clear habit yet. It trusts <b>${IDEAS[leadingIdea(mem)]!.toLowerCase()}</b> most.`);
  return out;
}
