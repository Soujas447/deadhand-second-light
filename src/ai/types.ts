import type { Move } from '../engine/types';

/** What the adversary *said* about its sealed move before the player decided. */
export type Claim = 'CLAIM_DOWN' | 'CLAIM_REAL' | 'NONE';
export const CLAIMS: readonly Claim[] = ['CLAIM_DOWN', 'CLAIM_REAL', 'NONE'] as const;

export type Persona = 'DIPLOMAT' | 'ANALYST' | 'WITNESS';

export type Stance = 'PROBE' | 'EXPLOIT' | 'CONCEDE' | 'TEST' | 'RESTORE_CREDIBILITY' | 'HOLD';

export type Dist = Record<Move, number>;

/** Adversary-side log entry per round (the adversary's own knowledge). */
export interface ClaimRecord {
  round: number;
  claim: Claim;
  /** True if the claim matched the sealed move; null for NONE. */
  truthful: boolean | null;
}

/** What the *player* declared before the adversary sealed (talk only; no rule effect). */
export interface DeclarationRecord {
  round: number;
  claim: Claim;
}

/** Persistent cross-encounter profile (localStorage). */
export interface Profile {
  version: 1;
  encounters: number;
  moveCounts: Dist;
  finalMoves: Move[];
  lastVerdict: string | null;
  lateEscalations: number;
  lastSeen: string | null;
  /** What the player did in each round number (1..5), summed over past encounters. */
  roundMoves: Dist[];
  /** What the player did right after each of its moves (keyed by its previous move), over past encounters. */
  reactMoves: Record<Move, Dist>;
}

export function emptyProfile(): Profile {
  return { version: 1, encounters: 0, moveCounts: { E: 0, S: 0, D: 0 }, finalMoves: [], lastVerdict: null, lateEscalations: 0, lastSeen: null, roundMoves: Array.from({ length: 5 }, () => ({ E: 0, S: 0, D: 0 })), reactMoves: { E: { E: 0, S: 0, D: 0 }, S: { E: 0, S: 0, D: 0 }, D: { E: 0, S: 0, D: 0 } } };
}
