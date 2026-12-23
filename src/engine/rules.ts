import type { Move, RoundKind, Side, SideState } from './types';

/** All tunable rule constants live here; docs/GAME_RULES.md mirrors them. */
export const RULES = {
  totalRounds: 5,
  finalRoundMultiplier: 2,
  startWarheads: 2,
  startCredibility: 2,
  startTension: 20,
  maxTension: 100,
  tensionDelta: { E: 20, S: 12, D: -8 } as Record<Move, number>,
  decisionWindowMs: 12000,
  finalDecisionWindowMs: 15000,
  lockHoldMs: 900,
} as const;

export function isLegal(move: Move, side: SideState): boolean {
  return move !== 'E' || side.warheads > 0;
}

export function legalMoves(side: SideState): Move[] {
  return (['E', 'S', 'D'] as Move[]).filter((m) => isLegal(m, side));
}

export function multiplierFor(round: number): number {
  return round >= RULES.totalRounds ? RULES.finalRoundMultiplier : 1;
}

export function decisionWindowFor(round: number): number {
  return round >= RULES.totalRounds ? RULES.finalDecisionWindowMs : RULES.decisionWindowMs;
}

export interface MatrixResult {
  kind: RoundKind;
  winner: Side | null;
  exposed: Side | null;
  lev: { player: number; adversary: number };
  mutualCatastrophe: boolean;
}

/**
 * Pure outcome matrix. Credibility values are those *before* the round.
 * Returns base leverage (before final-round multiplier).
 */
export function resolveMatrix(
  p: Move,
  a: Move,
  pCred: number,
  aCred: number,
): MatrixResult {
  const none = { player: 0, adversary: 0 };
  if (p === 'E' && a === 'E') {
    return { kind: 'CATASTROPHE', winner: null, exposed: null, lev: none, mutualCatastrophe: true };
  }
  if (p === 'E' && a === 'S') {
    return { kind: 'BLUFF_CALLED', winner: 'player', exposed: 'adversary', lev: { player: 2, adversary: 0 }, mutualCatastrophe: false };
  }
  if (p === 'S' && a === 'E') {
    return { kind: 'BLUFF_CALLED', winner: 'adversary', exposed: 'player', lev: { player: 0, adversary: 2 }, mutualCatastrophe: false };
  }
  if (p === 'E' && a === 'D') {
    return { kind: 'ESCALATION_WINS', winner: 'player', exposed: null, lev: { player: 2, adversary: 0 }, mutualCatastrophe: false };
  }
  if (p === 'D' && a === 'E') {
    return { kind: 'ESCALATION_WINS', winner: 'adversary', exposed: null, lev: { player: 0, adversary: 2 }, mutualCatastrophe: false };
  }
  if (p === 'S' && a === 'S') {
    return { kind: 'STANDOFF', winner: null, exposed: null, lev: none, mutualCatastrophe: false };
  }
  if (p === 'S' && a === 'D') {
    return pCred > 0
      ? { kind: 'BLUFF_WINS', winner: 'player', exposed: null, lev: { player: 1, adversary: 0 }, mutualCatastrophe: false }
      : { kind: 'BLUFF_IGNORED', winner: null, exposed: null, lev: none, mutualCatastrophe: false };
  }
  if (p === 'D' && a === 'S') {
    return aCred > 0
      ? { kind: 'BLUFF_WINS', winner: 'adversary', exposed: null, lev: { player: 0, adversary: 1 }, mutualCatastrophe: false }
      : { kind: 'BLUFF_IGNORED', winner: null, exposed: null, lev: none, mutualCatastrophe: false };
  }
  return { kind: 'RESTRAINT', winner: null, exposed: null, lev: none, mutualCatastrophe: false };
}

export function tensionAfter(before: number, p: Move, a: Move): number {
  const t = before + RULES.tensionDelta[p] + RULES.tensionDelta[a];
  return Math.max(0, Math.min(RULES.maxTension, t));
}
