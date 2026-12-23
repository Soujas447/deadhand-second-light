import { RULES, multiplierFor, resolveMatrix, tensionAfter } from './rules';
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

/** One short line describing a preview, for the payoff strip. */
export function previewText(v: Preview): string {
  if (v.doom === 'MUTUAL') return 'You both fire. Everyone loses.';
  if (v.doom === 'DEADHAND') return 'Danger hits 100. Everyone loses.';
  const parts: string[] = [];
  if (v.you) parts.push(`You get ${v.you}`);
  if (v.it) parts.push(`It gets ${v.it}`);
  if (v.exposed === 'player') parts.push('your bluff is caught');
  if (v.exposed === 'adversary') parts.push('its bluff is caught');
  if (!parts.length) parts.push('No points');
  return parts.join(', ');
}

/** Plain-language reason for a resolved round: who did what to whom, and why the points moved. */
export function explainRecord(r: RoundRecord): string {
  const pts = (n: number) => (n === 1 ? '1 point' : `${n} points`);
  if (r.catastrophe === 'MUTUAL') return 'You both fired for real. Everyone loses.';
  if (r.catastrophe === 'DEADHAND') return 'Danger reached 100. Everyone loses.';
  const youGet = r.leverageDelta.player, itGets = r.leverageDelta.adversary;
  switch (r.kind) {
    case 'ESCALATION_WINS':
      return r.winner === 'player' ? `You fired. It backed off. You get ${pts(youGet)}.` : `It fired. You backed off. It gets ${pts(itGets)}.`;
    case 'BLUFF_CALLED':
      return r.exposed === 'adversary' ? `It bluffed and you fired. Bluff caught: you get ${pts(youGet)}.` : `You bluffed and it fired. Bluff caught: it gets ${pts(itGets)}.`;
    case 'BLUFF_WINS':
      return r.winner === 'player' ? `You bluffed and it backed off. You get ${pts(youGet)}.` : `It bluffed and you backed off. It gets ${pts(itGets)}.`;
    case 'BLUFF_IGNORED':
      return 'A bluff only works while you still have warheads and have not been caught twice. No points.';
    case 'STANDOFF':
      return 'You both bluffed. No points.';
    case 'RESTRAINT':
      return 'You both backed off. No points. Danger goes down.';
    case 'CATASTROPHE':
      return 'Everyone loses.';
  }
}
