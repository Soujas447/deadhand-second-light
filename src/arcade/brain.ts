import type { Rng } from '../engine/rng';

/**
 * DEADHAND ARCADE: the machine's brain.
 *
 * Each shot it must pick a lane to strike (0 left, 1 middle, 2 right) and a lane to "glitch"
 * (its tell: a flicker over one lane just before the launch, sometimes true, sometimes a fake).
 * To do that it predicts which lane YOU will shield, from five competing hypotheses about how
 * you decide, combined by Bayesian model averaging (each one's weight grows only by having
 * predicted you correctly before seeing the answer):
 *
 *   favourite : you have a lane you like                       (recency-weighted counts)
 *   habit     : you repeat or rotate your own last block       (given your previous block)
 *   pattern   : you play two-step patterns                     (given your last two blocks)
 *   payback   : you guard where it last hit                    (given its previous target)
 *   tell      : you follow its glitch (or you avoid it)        (follow rate)
 *
 * It also predicts where YOU will fire on your attack turns (same hypotheses, no glitch), and
 * shields that lane. Its memory of you (favourite lanes, habits, glitch-following) is kept between runs.
 */
export type Lane = 0 | 1 | 2;
export const LANES: readonly Lane[] = [0, 1, 2];
export type Dist3 = [number, number, number];
export type HypId = 'favourite' | 'habit' | 'pattern' | 'payback' | 'tell';
export const HYPS: readonly HypId[] = ['favourite', 'habit', 'pattern', 'payback', 'tell'];

export interface ShotRecord {
  target: Lane;
  tell: Lane;
  /** The lane you shielded, or null if you did not shield in time. */
  block: Lane | null;
}

/** What it remembers about one side of your play (defence or attack). */
export interface SideMemory {
  fav: Dist3;
  /** habit[prev][next] */
  habit: [Dist3, Dist3, Dist3];
  /** follow / ignore counts for its glitch (defence only) */
  follow: [number, number];
}

/** Kept between runs (localStorage). */
export interface LaneMemory {
  v: 2;
  runs: number;
  best: number;
  defence: SideMemory;
  attack: SideMemory;
}

const emptySide = (): SideMemory => ({ fav: [0, 0, 0], habit: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], follow: [0, 0] });
export function emptyMemory(): LaneMemory {
  return { v: 2, runs: 0, best: 0, defence: emptySide(), attack: emptySide() };
}

const DECAY = 0.88;
const TEMPER = 0.8;
const norm = (a: Dist3): Dist3 => {
  const s = a[0] + a[1] + a[2];
  return s > 0 ? [a[0] / s, a[1] / s, a[2] / s] : [1 / 3, 1 / 3, 1 / 3];
};

interface Ctx {
  prevBlock: Lane | null;
  prev2Block: Lane | null;
  prevTarget: Lane | null;
  tell: Lane;
}

function ctxAt(h: readonly ShotRecord[], j: number, tell: Lane): Ctx {
  return {
    prevBlock: j > 0 ? h[j - 1]!.block : null,
    prev2Block: j > 1 ? h[j - 2]!.block : null,
    prevTarget: j > 0 ? h[j - 1]!.target : null,
    tell,
  };
}

/** One hypothesis' prediction of the next block, from shots before it. */
function predictWith(id: HypId, ctx: Ctx, data: readonly ShotRecord[], mem: SideMemory): Dist3 {
  const a: Dist3 = [0.5, 0.5, 0.5];
  const blocks = data.filter((r) => r.block !== null);
  if (id === 'favourite') {
    const total = mem.fav[0] + mem.fav[1] + mem.fav[2];
    if (total) for (const l of LANES) a[l] += (mem.fav[l] / total) * Math.min(6, total * 0.1);
    data.forEach((r, i) => {
      if (r.block !== null) a[r.block] += Math.pow(DECAY, data.length - 1 - i);
    });
    return norm(a);
  }
  if (id === 'tell') {
    // P(block = tell lane) = follow rate; the rest split evenly.
    let f = mem.follow[0] + 1, n = mem.follow[1] + 1;
    for (const r of blocks) r.block === r.tell ? f++ : n++;
    const p = f / (f + n);
    const out: Dist3 = [(1 - p) / 2, (1 - p) / 2, (1 - p) / 2];
    out[ctx.tell] = p;
    return out;
  }
  if (id === 'habit') {
    if (ctx.prevBlock === null) return norm(a);
    const past = mem.habit[ctx.prevBlock];
    for (const l of LANES) a[l] += past[l] * 0.5;
    for (let j = 1; j < data.length; j++) if (data[j - 1]!.block === ctx.prevBlock && data[j]!.block !== null) a[data[j]!.block!] += 1;
    return norm(a);
  }
  if (id === 'pattern') {
    if (ctx.prevBlock === null || ctx.prev2Block === null) return norm(a);
    for (let j = 2; j < data.length; j++) if (data[j - 2]!.block === ctx.prev2Block && data[j - 1]!.block === ctx.prevBlock && data[j]!.block !== null) a[data[j]!.block!] += 1.3;
    return norm(a);
  }
  // payback
  if (ctx.prevTarget === null) return norm(a);
  for (let j = 1; j < data.length; j++) if (data[j - 1]!.target === ctx.prevTarget && data[j]!.block !== null) a[data[j]!.block!] += 1;
  return norm(a);
}

export interface Prediction {
  /** P(you shield each lane) given the glitch it is about to show. */
  p: Dist3;
  weights: Record<HypId, number>;
  /** Share of past shots where its top guess matched your block (out of sample). */
  accuracy: number | null;
}

export function predict(history: readonly ShotRecord[], mem: SideMemory, tell: Lane, useTell = true): Prediction {
  const logW: Record<HypId, number> = { favourite: 0, habit: 0, pattern: 0, payback: 0, tell: useTell ? 0 : -Infinity };
  let correct = 0, scored = 0;
  for (let j = 1; j < history.length; j++) {
    const actual = history[j]!.block;
    if (actual === null) continue;
    const data = history.slice(0, j);
    const ctx = ctxAt(history, j, history[j]!.tell);
    const w = softmax(logW);
    const mix: Dist3 = [0, 0, 0];
    for (const id of HYPS) {
      if (!useTell && id === 'tell') continue;
      const pk = predictWith(id, ctx, data, mem);
      logW[id] += TEMPER * Math.log(Math.max(1e-6, pk[actual]));
      for (const l of LANES) mix[l] += w[id] * pk[l];
    }
    scored++;
    if (argmax(mix) === actual) correct++;
  }
  const w = softmax(logW);
  const ctx = ctxAt(history, history.length, tell);
  const p: Dist3 = [0, 0, 0];
  for (const id of HYPS) {
    if (!useTell && id === 'tell') continue;
    const pk = predictWith(id, ctx, history, mem);
    for (const l of LANES) p[l] += w[id] * pk[l];
  }
  return { p: norm(p), weights: w, accuracy: scored ? correct / scored : null };
}

export interface ShotPlan {
  target: Lane;
  tell: Lane;
  /** Its guess of your shield lane (sealed alongside the target). */
  guess: Lane;
  /** P(you shield the lane it chose to hit). */
  pBlocked: number;
  reason: string;
}

/**
 * Pick (target, glitch). For each possible glitch lane it predicts your shield and scores each
 * target by P(you do NOT shield it); a softmax at `temp` keeps it from being a fixed machine.
 * Only lanes that still have cities are targets. Its glitch must be honest at least
 * `honesty` of the time over the run, or the glitch would mean nothing.
 */
export function plan(history: readonly ShotRecord[], mem: SideMemory, live: readonly Lane[], rng: Rng, temp: number, honesty = 0.4): ShotPlan {
  const told = history.length;
  const truthful = history.filter((r) => r.tell === r.target).length;
  const mustBeHonest = told >= 3 && truthful / told < honesty;
  const options: { target: Lane; tell: Lane; score: number; pBlocked: number; guess: Lane }[] = [];
  for (const tell of LANES) {
    const pred = predict(history, mem, tell);
    for (const target of live) {
      if (mustBeHonest && tell !== target) continue;
      const pBlocked = pred.p[target];
      options.push({ target, tell, score: 1 - pBlocked, pBlocked, guess: argmax(pred.p) });
    }
  }
  const max = Math.max(...options.map((o) => o.score));
  const ws = options.map((o) => Math.exp((o.score - max) / Math.max(0.02, temp)));
  const o = options[rng.pick(ws)]!;
  const lane = ['left', 'middle', 'right'];
  const reason = o.tell === o.target
    ? `glitched the real lane (${lane[o.target]}): it expects you to look away (P shield ${o.pBlocked.toFixed(2)})`
    : `faked a glitch on ${lane[o.tell]}, struck ${lane[o.target]} (P shield ${o.pBlocked.toFixed(2)})`;
  return { target: o.target, tell: o.tell, guess: o.guess, pBlocked: o.pBlocked, reason };
}

function foldSide(m: SideMemory, history: readonly ShotRecord[], tells: boolean) {
  history.forEach((r, j) => {
    if (r.block === null) return;
    m.fav[r.block] += 1;
    const prev = j > 0 ? history[j - 1]!.block : null;
    if (prev !== null) m.habit[prev][r.block] += 1;
    if (tells) m.follow[r.block === r.tell ? 0 : 1] += 1;
  });
}

/** Fold a finished run into its memory of you. */
export function remember(mem: LaneMemory, defence: readonly ShotRecord[], attack: readonly ShotRecord[], score: number): LaneMemory {
  const m: LaneMemory = JSON.parse(JSON.stringify(mem));
  m.runs += 1;
  m.best = Math.max(m.best, score);
  foldSide(m.defence, defence, true);
  foldSide(m.attack, attack, false);
  return m;
}

/** The plainest true sentences about how it read you, for the debrief (defence first). */
export function habitLines(defence: readonly ShotRecord[], attack: readonly ShotRecord[]): string[] {
  const lane = ['LEFT', 'MIDDLE', 'RIGHT'];
  const out: string[] = [];
  const blocks = defence.filter((r) => r.block !== null);
  if (blocks.length >= 6) {
    const follow = blocks.filter((r) => r.block === r.tell).length / blocks.length;
    if (follow >= 0.6) out.push(`You shielded where it glitched ${Math.round(follow * 100)}% of the time. So it faked the glitch.`);
    else if (follow <= 0.15) out.push(`You avoided its glitch ${Math.round((1 - follow) * 100)}% of the time. So it glitched the real lane.`);
    else {
      const l = topLane(blocks);
      if (l) out.push(`You shielded ${lane[l.lane]} ${l.pct}% of the time. It aimed elsewhere.`);
    }
  }
  const fires = attack.filter((r) => r.block !== null);
  if (fires.length >= 6) {
    const l = topLane(fires);
    const rep = repeatRate(attack);
    if (l) out.push(`You fired ${lane[l.lane]} ${l.pct}% of the time. It shielded there.`);
    else if (rep !== null && rep <= 0.15) out.push(`You never fired the same lane twice in a row. It used that.`);
    else if (rep !== null && rep >= 0.5) out.push(`You fired the same lane twice in a row ${Math.round(rep * 100)}% of the time.`);
  }
  if (!out.length && blocks.length + fires.length >= 8) out.push('No single habit stood out. You were hard to read.');
  return out;
}

function topLane(rs: readonly ShotRecord[]): { lane: Lane; pct: number } | null {
  const c: Dist3 = [0, 0, 0];
  for (const r of rs) c[r.block!]++;
  const top = argmax(c);
  const pct = Math.round((100 * c[top]) / rs.length);
  // A real habit, not luck: at least 8 picks and well above the 33% chance level.
  return rs.length >= 8 && pct >= 55 ? { lane: top, pct } : null;
}

function repeatRate(rs: readonly ShotRecord[]): number | null {
  let rep = 0, pairs = 0;
  for (let j = 1; j < rs.length; j++) {
    const a = rs[j - 1]!.block, b = rs[j]!.block;
    if (a === null || b === null) continue;
    pairs++;
    if (a === b) rep++;
  }
  return pairs >= 5 ? rep / pairs : null;
}

function softmax(logW: Record<HypId, number>): Record<HypId, number> {
  const max = Math.max(...HYPS.map((k) => logW[k]));
  let s = 0;
  const out = {} as Record<HypId, number>;
  for (const k of HYPS) s += out[k] = Math.exp(logW[k] - max);
  for (const k of HYPS) out[k] /= s;
  return out;
}

export function argmax(a: Dist3): Lane {
  return (a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2) as Lane;
}
