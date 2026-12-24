import type { KV } from '../ai/profile';
import type { Verdict } from '../engine/types';

/**
 * The ladder. DEFCON 5 (start) climbs to DEFCON 1; winning at DEFCON 1 breaks
 * the Deadhand (rank 0). Built to be forgiving:
 *  - a win moves you up one and gives you a shield;
 *  - a draw or peace earns a star; two stars move you up one;
 *  - a loss breaks your shield if you have one (rank kept), otherwise moves you down one. Higher ranks face a machine whose lies
 * leak less (see TELL_SCALE). Stored locally; nothing leaves the browser.
 */
export interface Career {
  v: 1;
  /** 5..1 = DEFCON level; 0 = the Deadhand is broken. */
  rank: number;
  best: number;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
  bestWinStreak: number;
  /** Consecutive calendar days with at least one finished match. */
  dayStreak: number;
  lastDay: string | null;
  /** Rounds it guessed right / rounds played, across all matches. */
  reads: number;
  rounds: number;
  /** The last daily machine played, and how it went. */
  daily: DailyResult | null;
  /** Consecutive daily numbers played. */
  dailyStreak: number;
  /** Ids of orders done (see orders.ts); each one unlocked a file. */
  orders: string[];
  /** Draws/peace toward the next rank (two = climb). */
  stars: number;
  /** A fresh rank is protected: the first loss there breaks this instead of the rank. */
  shield: boolean;
  /** Losses in a row (for the tip after a rough run). */
  lossStreak: number;
}

export interface DailyResult {
  num: number;
  verdict: Verdict;
  you: number;
  it: number;
  reads: number;
  rounds: number;
}

/** Daily #1 is 23 Dec 2026 (UTC). Everyone gets the same machine on the same day. */
const DAILY_EPOCH = Date.UTC(2026, 11, 23);
export function dailyNumber(now = new Date()): number {
  const d = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.floor((d - DAILY_EPOCH) / 86400000) + 1;
}
/** A fixed seed per daily number (an integer hash, so neighbouring days differ completely). */
export function dailySeed(num: number): number {
  let h = (num * 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}
/** Tell visibility on the daily machine: the same for everyone, a little harder than DEFCON 5. */
export const DAILY_TELL_SCALE = 0.8;

export function recordDaily(c: Career, r: DailyResult): Career {
  const streak = c.daily && c.daily.num === r.num - 1 ? c.dailyStreak + 1 : c.daily && c.daily.num === r.num ? c.dailyStreak : 1;
  return { ...c, daily: r, dailyStreak: streak, reads: c.reads + r.reads, rounds: c.rounds + r.rounds };
}

export function playedToday(c: Career, now = new Date()): boolean {
  return c.daily?.num === dailyNumber(now);
}

const KEY = 'deadhand.career.v1';

export function emptyCareer(): Career {
  return { v: 1, rank: 5, best: 5, wins: 0, losses: 0, draws: 0, winStreak: 0, bestWinStreak: 0, dayStreak: 0, lastDay: null, reads: 0, rounds: 0, daily: null, dailyStreak: 0, orders: [], stars: 0, shield: false, lossStreak: 0 };
}

/** Add the orders this match completed; returns the new career and how many files it unlocked. */
export function recordOrders(c: Career, ids: readonly string[]): { career: Career; fresh: string[] } {
  const fresh = ids.filter((id) => !c.orders.includes(id));
  return { career: fresh.length ? { ...c, orders: [...c.orders, ...fresh] } : c, fresh };
}

/** How readable its lies are at each rank (multiplies the tell-on-lie rate). */
export const TELL_SCALE: Record<number, number> = { 5: 1, 4: 0.9, 3: 0.8, 2: 0.65, 1: 0.5, 0: 0.5 };

/** Extra randomness in its choices at each rank: at DEFCON 5 it is still finding its feet. */
export const WARMTH: Record<number, number> = { 5: 0.6, 4: 0.3, 3: 0.1, 2: 0, 1: 0, 0: 0 };

/**
 * Mercy: after losses in a row, the next ladder match it leans toward backing off (and away from
 * firing): 1.2 utility per loss, up to two losses, scaled down as you climb so the top stays hard.
 * A win or a draw ends it. Never used by the daily.
 *
 * Why this and not more randomness: a simulated 20-persona ladder playtest (scripts/ladder-playtest.ts)
 * found most styles hit four losses in a row within ten matches. Extra randomness helped a little but
 * also made it fire more (more world-ends); leaning it toward backing off removed most cold runs.
 */
export const MERCY_PER_LOSS = 1.2;
export const MERCY_SCALE: Record<number, number> = { 5: 1, 4: 1, 3: 0.5, 2: 0, 1: 0, 0: 0 };
export function mercyFor(c: Pick<Career, 'lossStreak' | 'rank'>): number {
  return MERCY_PER_LOSS * Math.min(2, c.lossStreak) * (MERCY_SCALE[c.rank] ?? 0);
}

/**
 * Each rank adds one real twist, so climbing feels like meeting a new opponent. They stack.
 * DEFCON 4: fake glitches · 3: radio silence · 2: its lies barely leak (TELL_SCALE) · 1: the Deadhand is awake.
 */
export const RANK_TWIST: Record<number, { name: string; text: string }> = {
  5: { name: 'IT IS STILL LEARNING YOU', text: 'When it lies, it often glitches. Watch for it.' },
  4: { name: 'NEW · FAKE GLITCHES', text: 'Now it can glitch when it tells the truth. A glitch is a clue, not proof.' },
  3: { name: 'NEW · RADIO SILENCE', text: 'Once a match it will not say what it plays. You only have its habits.' },
  2: { name: 'NEW · A COLD LIAR', text: 'Its lies barely glitch now. Trust your read of it.' },
  1: { name: 'NEW · THE DEADHAND IS AWAKE', text: 'If it thinks you will fire in the last round, it almost always fires back.' },
  0: { name: 'YOU BROKE THE DEADHAND', text: 'It still plays at full strength. Every twist is on.' },
};
/** Share of truthful claims that glitch anyway, from DEFCON 4 up. */
export const FEINTS: Record<number, number> = { 5: 0, 4: 0.25, 3: 0.25, 2: 0.25, 1: 0.25, 0: 0.25 };
/** The Deadhand's last-round retaliation chance (strategy default 0.65). */
export const RETALIATION: Record<number, number | undefined> = { 1: 0.9, 0: 0.9 };
/** Radio silence (DEFCON 3 up): which round it stays quiet, 2..4, fixed by the match seed. */
export function silentRoundFor(rank: number, seed: number): number | undefined {
  return rank <= 3 ? 2 + (seed % 3) : undefined;
}

export function rankName(rank: number): string {
  return rank <= 0 ? 'DEADHAND BROKEN' : `DEFCON ${rank}`;
}

export function loadCareer(store: KV | null): Career {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return emptyCareer();
    const c = JSON.parse(raw) as Career;
    if (c.v !== 1 || typeof c.rank !== 'number') return emptyCareer();
    return { ...emptyCareer(), ...c };
  } catch {
    return emptyCareer();
  }
}

export function saveCareer(store: KV | null, c: Career): void {
  try {
    store?.setItem(KEY, JSON.stringify(c));
  } catch {
    /* storage disabled: the ladder is a bonus, never a failure */
  }
}

export function clearCareer(store: KV | null): void {
  try {
    store?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export type Outcome = 'WIN' | 'LOSS' | 'HOLD';

export function outcomeOf(v: Verdict): Outcome {
  return v === 'PREVAILED' ? 'WIN' : v === 'YIELDED' || v === 'CATASTROPHE' ? 'LOSS' : 'HOLD';
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** Stars needed to climb on draws alone. */
export const STARS_TO_CLIMB = 2;

/** What happened to your rank, in one word. */
export type RankMove = 'UP' | 'DOWN' | 'SAVED' | 'STAR' | 'HELD';

export interface CareerUpdate {
  before: Career;
  after: Career;
  outcome: Outcome;
  move: RankMove;
}

export function recordMatch(c: Career, verdict: Verdict, reads: number, rounds: number, now = new Date()): CareerUpdate {
  const outcome = outcomeOf(verdict);
  let { rank, stars, shield } = c;
  let move: RankMove = 'HELD';
  if (outcome === 'WIN') {
    if (rank > 0) {
      rank -= 1;
      move = 'UP';
    }
    stars = 0;
    shield = rank > 0;
  } else if (outcome === 'HOLD') {
    if (rank > 0) {
      stars += 1;
      move = 'STAR';
      if (stars >= STARS_TO_CLIMB) {
        rank -= 1;
        stars = 0;
        shield = rank > 0;
        move = 'UP';
      }
    }
  } else if (rank > 0 && rank < 5) {
    if (shield) {
      shield = false;
      move = 'SAVED';
    } else {
      rank += 1;
      stars = 0;
      move = 'DOWN';
    }
  }
  const today = dayOf(now);
  const yesterday = dayOf(new Date(now.getTime() - 86400000));
  const dayStreak = c.lastDay === today ? c.dayStreak : c.lastDay === yesterday ? c.dayStreak + 1 : 1;
  const winStreak = outcome === 'WIN' ? c.winStreak + 1 : outcome === 'LOSS' ? 0 : c.winStreak;
  const after: Career = {
    ...c,
    rank,
    stars,
    shield,
    lossStreak: outcome === 'LOSS' ? c.lossStreak + 1 : 0,
    best: Math.min(c.best, rank),
    wins: c.wins + (outcome === 'WIN' ? 1 : 0),
    losses: c.losses + (outcome === 'LOSS' ? 1 : 0),
    draws: c.draws + (outcome === 'HOLD' ? 1 : 0),
    winStreak,
    bestWinStreak: Math.max(c.bestWinStreak, winStreak),
    dayStreak,
    lastDay: today,
    reads: c.reads + reads,
    rounds: c.rounds + rounds,
  };
  return { before: c, after, outcome, move };
}
