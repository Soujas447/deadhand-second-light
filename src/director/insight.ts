import type { Profile } from '../ai/types';
import type { Move, RoundRecord } from '../engine/types';

/** Plain verbs for the debrief. */
const VERB: Record<Move, string> = { E: 'fire', S: 'bluff', D: 'back off' };
const VERB_ING: Record<Move, string> = { E: 'fired', S: 'bluffed', D: 'backed off' };
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

export interface Insight {
  /** The round its sealed guess hurt you most, in one sentence. */
  key: string | null;
  /** One habit it has on you, from its memory across matches. */
  habit: string | null;
}

/**
 * "How it played you": grounded only in what happened. The key round is a round it guessed right,
 * with the biggest swing for it; the habit comes from the saved profile (this match included).
 */
export function howItPlayedYou(history: readonly RoundRecord[], readRounds: readonly number[], guesses: ReadonlyMap<number, Move>, profile: Profile): Insight {
  let key: string | null = null;
  let best = -Infinity;
  for (const r of history) {
    if (!readRounds.includes(r.round)) continue;
    const swing = r.leverageDelta.adversary - r.leverageDelta.player;
    if (swing > best) {
      best = swing;
      const g = guesses.get(r.round) ?? r.player;
      const tail = swing > 0 ? ` It took ${swing === 1 ? 'a city' : `${swing} cities`}.` : '';
      key = `Round ${ROMAN[r.round - 1]}: it guessed you would ${VERB[g]}, so it chose to ${VERB[r.adversary]}.${tail}`;
    }
  }
  if (!key && history.length) key = 'It never guessed you right this match. You were hard to read.';

  let habit: string | null = null;
  const n = profile.encounters;
  if (n >= 2) {
    let top = { share: 0, round: 0, move: 'D' as Move, count: 0 };
    profile.roundMoves.forEach((d, i) => {
      const total = d.E + d.S + d.D;
      for (const m of ['E', 'S', 'D'] as Move[]) {
        const share = total ? d[m] / total : 0;
        if (total >= 2 && share > top.share) top = { share, round: i + 1, move: m, count: d[m] };
      }
    });
    if (top.share >= 0.6) habit = `It knows: in round ${ROMAN[top.round - 1]} you ${VERB_ING[top.move]} in ${top.count} of ${n} matches.`;
  }
  if (!habit) {
    const c = profile.moveCounts;
    const total = c.E + c.S + c.D;
    if (total >= 5) {
      const m = (['E', 'S', 'D'] as Move[]).reduce((a, b) => (c[b] > c[a] ? b : a));
      habit = `It knows: you ${VERB[m]} ${Math.round((100 * c[m]) / total)}% of the time.`;
    }
  }
  return { key, habit };
}
