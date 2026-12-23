import type { ClaimRecord } from '../ai/types';
import { RULES } from '../engine/rules';
import type { GameState } from '../engine/types';

/**
 * Psychological signals derived ONLY from revealed game state (what the player
 * has actually seen). They drive both the visual and audio directors, so the
 * world changes because of what happened, never randomly.
 */
export interface Signals {
  trust: number;
  suspicion: number;
  pressure: number;
  escalation: number;
}

export function computeSignals(state: GameState, claims: readonly ClaimRecord[]): Signals {
  let trust = 0;
  let suspicion = 0;
  const n = state.history.length;
  state.history.forEach((r, i) => {
    const recency = Math.pow(0.75, n - 1 - i);
    const c = claims.find((x) => x.round === r.round);
    if (r.kind === 'RESTRAINT') trust += 0.45 * recency;
    if (c?.truthful === true) trust += 0.25 * recency;
    if (c?.truthful === false) suspicion += 0.5 * recency;
    if (r.exposed) suspicion += 0.35 * recency;
    if (r.kind === 'STANDOFF') suspicion += 0.2 * recency;
    if (r.winner === 'adversary') trust -= 0.15 * recency;
  });
  const spent = 2 * RULES.startWarheads - state.player.warheads - state.adversary.warheads;
  const last = state.history[n - 1];
  const escalation = Math.min(1, spent / 3 + (last && (last.adversary === 'E' || last.player === 'E') ? 0.25 : 0));
  const pressure = Math.max(0, Math.min(1, (state.tension - 25) / 65));
  return {
    trust: clamp(trust - suspicion * 0.5),
    suspicion: clamp(suspicion),
    pressure,
    escalation,
  };
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
