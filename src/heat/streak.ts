import type { Exit } from './city';
import type { Dist4 } from './brain';

/**
 * CATCH YOURSELF, the streak: twin after twin from your own police file, until one gets away.
 * Each twin is faster and takes longer to stop. From the third on, it also reads YOU, the hunter:
 * it knows where you have put your roadblocks and leans away from there. So you must know where you
 * run, and also where you think you run.
 */
export const READS_FROM = 2;

/** The twin's odds after it has read your roadblocks (recent ones count more). Unchanged for the first rounds. */
export function dodge(odds: Dist4, blocks: readonly (Exit | -1)[]): Dist4 {
  if (blocks.length < READS_FROM) return odds;
  const seen = [0.5, 0.5, 0.5, 0.5];
  blocks.forEach((b, i) => {
    if (b !== -1) seen[b]! += 0.8 ** (blocks.length - 1 - i);
  });
  const all = seen.reduce((a, b) => a + b, 0);
  const out = odds.map((o, i) => o * (1 - seen[i]! / all));
  const sum = out.reduce((a, b) => a + b, 0);
  return out.map((o) => o / sum) as Dist4;
}

/** Level 0 is the twin you meet in the night. */
export const twinTop = (level: number) => Math.min(47.5, 43 + 0.6 * level);
export const holdTime = (level: number) => Math.min(13, 8 + 0.6 * level);

export interface Paint {
  name: string;
  color: number;
  /** the best streak that earns it */
  need: number;
}
export const PAINTS: readonly Paint[] = [
  { name: 'CRIMSON', color: 0x7a0a16, need: 0 },
  { name: 'MIDNIGHT', color: 0x0a2a8a, need: 2 },
  { name: 'VENOM', color: 0x14701f, need: 4 },
  { name: 'BONE', color: 0xb8b0a0, need: 7 },
  { name: 'GOLD', color: 0xa87410, need: 10 },
];
export const earned = (best: number) => PAINTS.filter((p) => best >= p.need);
export const nextPaint = (best: number) => PAINTS.find((p) => best < p.need) ?? null;
/** The next paint you own, for the title button. */
export const cyclePaint = (paint: number, best: number) => (paint + 1) % earned(best).length;

export interface StreakSave {
  best: number;
  paint: number;
}
export function isStreakSave(v: unknown): v is StreakSave {
  const s = v as StreakSave;
  return !!s && Number.isInteger(s.best) && s.best >= 0 && Number.isInteger(s.paint) && s.paint >= 0 && s.paint < earned(s.best).length;
}
