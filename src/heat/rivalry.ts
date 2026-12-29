/**
 * The rivalry between you and the police AI, night after night.
 *
 * Two things, both pure and both built only from numbers the game really
 * stored (nothing here is made up for show):
 *  - the record: how often its sealed top guess matched the exit you took,
 *    for each of your last nights, so you can see it getting better (or worse) at you;
 *  - the challenge: what it will bet on next night, from its current file.
 */
import { bluffRate, explain, type HeatMemory } from './brain';

export interface Night {
  calls: number;
  right: number;
}

export const KEEP = 8;

/** Add tonight to the record (nights with no escapes are not a read, so they are skipped). */
export function recordNight(nights: Night[] | undefined, calls: number, right: number): Night[] {
  const list = (Array.isArray(nights) ? nights : []).filter((n) => !!n && Number.isFinite(n.calls) && Number.isFinite(n.right) && n.calls > 0 && n.right >= 0 && n.right <= n.calls);
  if (calls > 0) list.push({ calls, right: Math.max(0, Math.min(calls, right)) });
  return list.slice(-KEEP);
}

const rate = (ns: Night[]) => {
  const c = ns.reduce((a, n) => a + n.calls, 0);
  return c ? ns.reduce((a, n) => a + n.right, 0) / c : 0;
};

/**
 * Is it getting better at you? Compares the last 3 nights with the nights
 * before them. Needs at least 4 nights; a coin toss on 4 exits is 25%.
 */
export function trend(nights: Night[]): { word: 'LEARNING YOU' | 'LOSING YOU' | 'EVEN' | 'TOO EARLY'; then: number; now: number } {
  if (nights.length < 4) return { word: 'TOO EARLY', then: 0, now: rate(nights) };
  const now = rate(nights.slice(-3));
  const then = rate(nights.slice(0, -3));
  const d = now - then;
  return { word: d > 0.1 ? 'LEARNING YOU' : d < -0.1 ? 'LOSING YOU' : 'EVEN', then, now };
}

/** 0.75 -> '3 RUNS IN 4': a rate in words, not a fake 'certainty' */
export function fakeWords(b: number): string {
  const k = Math.round(b * 4);
  return k <= 0 ? 'ALMOST NEVER' : k >= 4 ? 'ALMOST EVERY RUN' : `${k} RUN${k > 1 ? 'S' : ''} IN 4`;
}

/** What it will bet on next night, in plain words, from its real file. */
export function nextNight(mem: HeatMemory): { bet: string; why: string; bluff: string } {
  const e = explain(mem);
  if (e.trust === 0) return { bet: 'IT HAS NOTHING ON YOU YET', why: 'Escape once and it starts a file.', bluff: '' };
  const b = bluffRate(mem);
  const seen = (mem.feintChances ?? 0) >= 1;
  // no habit beats a coin toss: its real weapon is then the bluff read, if you fake enough
  const blind = e.idea === 'UNPREDICTABLE';
  return {
    bet: blind
      ? seen && b >= 0.35
        ? `IT WILL BET YOU ARE FAKING · YOU FAKE ${fakeWords(b)}`
        : 'IT CANNOT PIN YOUR EXIT DOWN · YET'
      : `IT WILL BET ON ${e.idea} · ${Math.round(e.trust * 100)}% OF ITS WEIGHT`,
    why: e.evidence,
    bluff: seen ? `It expects you to fake ${fakeWords(b).toLowerCase()}.${b >= 0.35 ? ' Going where you look may beat it.' : ''}` : '',
  };
}
