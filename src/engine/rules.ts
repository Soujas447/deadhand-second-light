import type { Move, RoundKind, Side, SideState } from './types';

/** All tunable rule constants live here; docs/GAME_RULES.md mirrors them. */
export const RULES = {
  totalRounds: 5,
  finalRoundMultiplier: 2,
  startWarheads: 2,
  startCredibility: 2,
  startTension: 20,
  maxTension: 100,
  tensionDelta: { E: 20, S: 8, D: -8 } as Record<Move, number>,
  decisionWindowMs: 12000,
  finalDecisionWindowMs: 15000,
  lockHoldMs: 900,
  /** Cities per side. Each point the other side scores puts one out. No side can score more than 9 (tested), so only a catastrophe takes them all. */
  cities: 10,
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

/** A signal is a credible threat only while its side has credibility and a warhead to back it. */
export function signalCredible(cred: number, warheads: number): boolean {
  return cred > 0 && warheads > 0;
}

/**
 * Pure outcome matrix. Credibility and warhead values are those *before* the round.
 * Returns base leverage (before final-round multiplier).
 */
export function resolveMatrix(
  p: Move,
  a: Move,
  pCred: number,
  aCred: number,
  pWarheads = 1,
  aWarheads = 1,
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
    return signalCredible(pCred, pWarheads)
      ? { kind: 'BLUFF_WINS', winner: 'player', exposed: null, lev: { player: 1, adversary: 0 }, mutualCatastrophe: false }
      : { kind: 'BLUFF_IGNORED', winner: null, exposed: null, lev: none, mutualCatastrophe: false };
  }
  if (p === 'D' && a === 'S') {
    return signalCredible(aCred, aWarheads)
      ? { kind: 'BLUFF_WINS', winner: 'adversary', exposed: null, lev: { player: 0, adversary: 1 }, mutualCatastrophe: false }
      : { kind: 'BLUFF_IGNORED', winner: null, exposed: null, lev: none, mutualCatastrophe: false };
  }
  return { kind: 'RESTRAINT', winner: null, exposed: null, lev: none, mutualCatastrophe: false };
}

/** Tension a move adds. A signal from a side with no warheads frightens no one: it adds nothing. */
export function tensionDeltaFor(m: Move, warheads: number): number {
  return m === 'S' && warheads <= 0 ? 0 : RULES.tensionDelta[m];
}

/** Warheads are those held *before* the round (an escalation spends one, but still counts). */
export function tensionAfter(before: number, p: Move, a: Move, pWarheads = 1, aWarheads = 1): number {
  const t = before + tensionDeltaFor(p, pWarheads) + tensionDeltaFor(a, aWarheads);
  return Math.max(0, Math.min(RULES.maxTension, t));
}
