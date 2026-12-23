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
  if (v.doom === 'MUTUAL') return 'Both real. Everything ends.';
  if (v.doom === 'DEADHAND') return 'Tension hits 100. The Deadhand fires.';
  const parts: string[] = [];
  if (v.you) parts.push(`You +${v.you}`);
  if (v.it) parts.push(`It +${v.it}`);
  if (v.exposed === 'player') parts.push('your bluff exposed');
  if (v.exposed === 'adversary') parts.push('its bluff exposed');
  if (!parts.length) parts.push('Nothing changes hands');
  return parts.join(', ');
}

/** Plain-language reason for a resolved round: who did what to whom, and why the points moved. */
export function explainRecord(r: RoundRecord): string {
  const you = { E: 'escalated', S: 'bluffed', D: 'stood down' }[r.player];
  const it = { E: 'escalated', S: 'bluffed', D: 'stood down' }[r.adversary];
  if (r.catastrophe === 'MUTUAL') return 'You both committed real warheads.';
  if (r.catastrophe === 'DEADHAND') return 'Neither of you fired first. Tension did it for you.';
  switch (r.kind) {
    case 'ESCALATION_WINS':
      return r.winner === 'player' ? `You escalated. It stood down. A real threat against restraint wins.` : `It escalated. You stood down. A real threat against restraint wins.`;
    case 'BLUFF_CALLED':
      return r.exposed === 'adversary' ? `It bluffed. You escalated for real. Its bluff is exposed: it loses credibility.` : `You bluffed. It escalated for real. Your bluff is exposed: you lose credibility.`;
    case 'BLUFF_WINS':
      return r.winner === 'player' ? `You bluffed and it stood down. A credible bluff wins a little.` : `It bluffed and you stood down. A credible bluff wins a little.`;
    case 'BLUFF_IGNORED':
      return `A bluff with no credibility or no warhead behind it is worth nothing.`;
    case 'STANDOFF':
      return `You ${you}. It ${it}. Two empty threats cancel out.`;
    case 'RESTRAINT':
      return `You both stood down. Tension falls.`;
    case 'CATASTROPHE':
      return 'Everything ends.';
  }
}
