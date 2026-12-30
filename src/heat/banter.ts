/**
 * What the police voice chooses to say, from its file on you and tonight's record.
 * Pure: no sound, no screen. heat.ts plays the line it returns.
 */
import { bluffRate, leadingIdea, type HeatMemory } from './brain';
import { RADIO } from './radio';

/** One chase tonight: the exit you took (-1 if caught) and the sealed prediction. */
export interface ChaseLog { exit: number; prior: readonly number[] }

/** Escapes so far tonight, and how many its sealed top guess got right. */
export function tonightScore(log: readonly ChaseLog[]): { n: number; right: number } {
  const got = log.filter((l) => l.exit >= 0);
  return { n: got.length, right: got.filter((l) => l.prior.indexOf(Math.max(...l.prior)) === l.exit).length };
}

/** The voice across a night: smug while it keeps reading you, rattled when it never does, and a last-bank warning. */
export function moodLine(log: readonly ChaseLog[], job: number, jobs: number): string | null {
  const { n, right } = tonightScore(log);
  if (n >= 2 && right === n) return RADIO.smug[Math.min(RADIO.smug.length - 1, n - 2)]!;
  if (n >= 2 && right === 0) return RADIO.rattled[Math.min(RADIO.rattled.length - 1, n - 2)]!;
  if (job === jobs) return RADIO.lastBank;
  return null;
}

/** Names the habit it really bets on (the idea it trusts most, as the file box shows), or nothing if it has none. */
export function habitTaunt(m: HeatMemory): string | null {
  const n = m.tally.reduce((a, b) => a + b, 0);
  if (n < 3) return null;
  const lead = leadingIdea(m);
  const fav = m.exits.indexOf(Math.max(...m.exits));
  if (lead === 1) return RADIO.habitExit[fav]!;
  if (lead === 2) return RADIO.habitRepeat;
  if (lead === 3 && m.ranks.indexOf(Math.max(...m.ranks)) === 0) return RADIO.habitNearest;
  if ((m.feintChances ?? 0) >= 2.5 && bluffRate(m) >= 0.5) return RADIO.habitBluff;
  if (lead !== 0) return null;
  const top = Math.max(...m.tally);
  if (top / n >= 0.5) return null; // it stopped trusting the old favourite: do not taunt with it
  if (m.nearestTaken / n >= 0.6) return RADIO.habitNearest;
  if (m.repeatChances >= 3 && m.repeats / m.repeatChances >= 0.6) return RADIO.habitRepeat;
  if ((m.feintChances ?? 0) >= 2.5 && bluffRate(m) >= 0.5) return RADIO.habitBluff;
  return null;
}
