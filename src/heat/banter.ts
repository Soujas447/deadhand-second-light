/**
 * What the police voice chooses to say, from its file on you and tonight's record.
 * Pure: no sound, no screen. heat.ts plays the line it returns.
 */
import { bluffRate, leadingIdea, type HeatMemory } from './brain';
import { RADIO } from './radio';
import { EXIT_NAMES } from './city';

/**
 * How to beat it at the next bank: the counter to the idea it trusts most, in one
 * plain sentence. Only once that idea has real weight (the same file the police use).
 */
export function counterTip(m: HeatMemory): string | null {
  if (m.getaways < 2) return null;
  const lead = leadingIdea(m);
  const fav = m.exits.indexOf(Math.max(...m.exits));
  const b = bluffRate(m);
  if ((m.feintChances ?? 0) >= 2.5 && b >= 0.5) return 'It expects you to fake now. Drive straight for the exit you want: that is the one move it will not believe.';
  if (lead === 1) return `It bets on your favourite, the ${EXIT_NAMES[fav]}. Drive toward the ${EXIT_NAMES[fav]} until it sends a car there, then take another exit.`;
  const last = m.last;
  if (lead === 2 && last !== -1) return `It expects you to repeat the ${EXIT_NAMES[last]}. Any other exit surprises it, and a fake toward the ${EXIT_NAMES[last]} pulls its car there.`;
  if (lead === 3) return m.ranks.indexOf(Math.max(...m.ranks)) === 0 ? 'It expects the exit nearest the bank. Go the long way round.' : 'It has learned how far from the bank you like to run. Pick a different distance.';
  if (lead === 4) return 'It has spotted the order you take exits in. Break the pattern this bank.';
  return null;
}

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
