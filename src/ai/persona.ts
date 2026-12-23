import type { GameState } from '../engine/types';
import type { Persona } from './types';

/**
 * Character evolution is a monotonic function of game state:
 * DIPLOMAT -> ANALYST -> WITNESS. It never regresses within an encounter.
 *
 *  ANALYST when: the belief model has real confidence, OR round >= 3,
 *                OR the player exposed the adversary's bluff (trust is over).
 *  WITNESS when: final round, OR tension >= 72, OR the player has repeated
 *                themselves enough that the adversary "has seen enough" (streak >= 3).
 */
export interface PersonaInput {
  state: GameState;
  confidence: number;
  previous: Persona;
  streak: number;
}

const ORDER: Persona[] = ['DIPLOMAT', 'ANALYST', 'WITNESS'];

export function evolvePersona({ state, confidence, previous, streak }: PersonaInput): { persona: Persona; reason: string } {
  const round = state.round; // the round being played (already sealed or about to be)
  let target: Persona = 'DIPLOMAT';
  let reason = 'early contact; establishing trust';
  const exposed = state.history.some((r) => r.exposed === 'adversary');
  if (confidence >= 0.42) {
    target = 'ANALYST';
    reason = `belief confidence ${confidence.toFixed(2)} >= 0.42`;
  } else if (round >= 3) {
    target = 'ANALYST';
    reason = 'mid-encounter';
  } else if (exposed) {
    target = 'ANALYST';
    reason = 'its bluff was exposed; diplomacy failed';
  }
  if (round >= state.totalRounds) {
    target = 'WITNESS';
    reason = 'final commitment';
  } else if (state.tension >= 72) {
    target = 'WITNESS';
    reason = `tension ${state.tension} >= 72`;
  } else if (streak >= 3) {
    target = 'WITNESS';
    reason = `player repeated a move ${streak} times`;
  }
  const persona = ORDER.indexOf(target) >= ORDER.indexOf(previous) ? target : previous;
  return { persona, reason: persona === target ? reason : `holds ${previous} (no regression)` };
}
