import { RULES, multiplierFor, resolveMatrix, tensionAfter } from './rules';
import { advance, createGame, resolveRound, sealAdversary } from './engine';
import type { GameState, Move, RoundRecord } from './types';

/**
 * Pure "what happens if" previews, used to teach the rules in the decision UI.
 * They use the same functions as the engine, so the preview can never disagree
 * with the real resolution.
 */
export interface Preview {
  you: number;
  it: number;
  doom: 'MUTUAL' | 'DEADHAND' | null;
  exposed: 'player' | 'adversary' | null;
  tension: number;
}

export function previewOutcome(s: GameState, p: Move, a: Move): Preview {
  const round = s.phase === 'SEALED' ? s.round : s.round + 1;
  const mult = multiplierFor(round);
  if (p === 'E' && a === 'E') return { you: 0, it: 0, doom: 'MUTUAL', exposed: null, tension: RULES.maxTension };
  const m = resolveMatrix(p, a, s.player.credibility, s.adversary.credibility, s.player.warheads, s.adversary.warheads);
  const t = tensionAfter(s.tension, p, a, s.player.warheads, s.adversary.warheads);
  if (t >= RULES.maxTension) return { you: 0, it: 0, doom: 'DEADHAND', exposed: null, tension: t };
  return { you: m.lev.player * mult, it: m.lev.adversary * mult, doom: null, exposed: m.exposed, tension: t };
}

/** Cities still lit: each point the other side scored put one of yours out. Ordering is the same as points. */
export function citiesLeft(s: Pick<GameState, 'player' | 'adversary' | 'catastrophe'>): { you: number; it: number } {
  if (s.catastrophe) return { you: 0, it: 0 };
  return { you: Math.max(0, RULES.cities - s.adversary.leverage), it: Math.max(0, RULES.cities - s.player.leverage) };
}

export const cityWord = (n: number) => (n === 1 ? '1 city' : `${n} cities`);

/** One short line describing a preview, for the payoff strip. */
export function previewText(v: Preview): string {
  if (v.doom === 'MUTUAL') return 'You both fire. Everyone loses.';
  if (v.doom === 'DEADHAND') return 'Danger hits 100. Everyone loses.';
  const parts: string[] = [];
  if (v.you) parts.push(`It loses ${cityWord(v.you)}`);
  if (v.it) parts.push(`You lose ${cityWord(v.it)}`);
  if (v.exposed === 'player') parts.push('your bluff is caught');
  if (v.exposed === 'adversary') parts.push('its bluff is caught');
  if (!parts.length) parts.push('No cities lost');
  return parts.join(', ');
}

/** Plain-language reason for a resolved round: who did what to whom, and which cities went dark. */
export function explainRecord(r: RoundRecord): string {
  const its = (n: number) => (n === 1 ? '1 of its cities goes dark' : `${n} of its cities go dark`);
  const yours = (n: number) => (n === 1 ? '1 of your cities goes dark' : `${n} of your cities go dark`);
  if (r.catastrophe === 'MUTUAL') return 'You both fired for real. Everyone loses.';
  if (r.catastrophe === 'DEADHAND') return 'Danger reached 100. Everyone loses.';
  const youGet = r.leverageDelta.player, itGets = r.leverageDelta.adversary;
  switch (r.kind) {
    case 'ESCALATION_WINS':
      return r.winner === 'player' ? `You fired. It backed off. ${cap(its(youGet))}.` : `It fired. You backed off. ${cap(yours(itGets))}.`;
    case 'BLUFF_CALLED':
      return r.exposed === 'adversary' ? `It bluffed and you fired. Bluff caught: ${its(youGet)}.` : `You bluffed and it fired. Bluff caught: ${yours(itGets)}.`;
    case 'BLUFF_WINS':
      return r.winner === 'player' ? `You bluffed and it backed off. ${cap(its(youGet))}.` : `It bluffed and you backed off. ${cap(yours(itGets))}.`;
    case 'BLUFF_IGNORED':
      return 'A bluff only works while you still have missiles and have not been caught twice. No cities lost.';
    case 'STANDOFF':
      return 'You both bluffed. No cities lost.';
    case 'RESTRAINT':
      return 'You both backed off. No cities lost. Danger goes down.';
    case 'CATASTROPHE':
      return 'Everyone loses.';
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * "So close": the one change of your move, holding its moves fixed, that would
 * have turned a non-win into a win. Replayed through the real engine. It is a
 * what-if: the machine adapts, so it might not have played the same.
 */
export interface NearMiss {
  round: number;
  from: Move;
  to: Move;
  you: number;
  it: number;
  /** WIN: this change wins. SURVIVE: after a catastrophe, this change keeps the world alive (no win found). */
  kind: 'WIN' | 'SURVIVE';
}

export function nearMiss(history: readonly RoundRecord[], seed = 0): NearMiss | null {
  const replay = (swap: number, to: Move) => {
    let s = createGame(seed);
    for (const r of history) {
      s = sealAdversary(s, r.adversary, 'x', 'x');
      const move = r.round === swap ? to : r.player;
      if (move === 'E' && s.player.warheads <= 0) return null;
      s = resolveRound(s, { move, decisionMs: 0, windowMs: 1, timedOut: false, selectionChanges: 0 }).state;
      if (s.phase === 'OVER') return s.history.length === history.length ? s : s.verdict === 'CATASTROPHE' ? s : null;
      s = advance(s);
    }
    return null;
  };
  const actual = replay(-1, 'D');
  if (!actual || actual.verdict === 'PREVAILED') return null;
  let best: NearMiss | null = null;
  let save: NearMiss | null = null;
  for (const r of history) {
    for (const to of ['E', 'S', 'D'] as Move[]) {
      if (to === r.player) continue;
      const s = replay(r.round, to);
      if (s && actual.verdict === 'CATASTROPHE' && s.verdict !== 'CATASTROPHE' && (!save || r.round > save.round)) {
        save = { round: r.round, from: r.player, to, you: s.player.leverage, it: s.adversary.leverage, kind: 'SURVIVE' };
      }
      if (!s || s.verdict !== 'PREVAILED') continue;
      const cand: NearMiss = { round: r.round, from: r.player, to, you: s.player.leverage, it: s.adversary.leverage, kind: 'WIN' };
      // Prefer the latest round (it feels closest), then the bigger margin.
      if (!best || cand.round > best.round || (cand.round === best.round && cand.you - cand.it > best.you - best.it)) best = cand;
    }
  }
  return best ?? save;
}
