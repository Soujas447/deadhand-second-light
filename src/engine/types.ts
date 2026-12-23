/** Core, engine-authoritative types. Nothing outside src/engine may mutate GameState. */

export type Move = 'E' | 'S' | 'D';
export const MOVES: readonly Move[] = ['E', 'S', 'D'] as const;

export const MOVE_NAME: Record<Move, string> = {
  E: 'ESCALATE',
  S: 'SIGNAL',
  D: 'STAND DOWN',
};

export type Side = 'player' | 'adversary';

export interface SideState {
  warheads: number;
  credibility: number;
  leverage: number;
}

export type RoundKind =
  | 'CATASTROPHE'
  | 'ESCALATION_WINS' // E vs D
  | 'BLUFF_CALLED' // E vs S
  | 'BLUFF_WINS' // S vs D (credible)
  | 'BLUFF_IGNORED' // S vs D (no credibility left)
  | 'STANDOFF' // S vs S
  | 'RESTRAINT'; // D vs D

export type CatastropheCause = 'MUTUAL' | 'DEADHAND';

export type Verdict = 'CATASTROPHE' | 'ACCORD' | 'PARITY' | 'PREVAILED' | 'YIELDED';

export interface RoundRecord {
  round: number; // 1-based
  player: Move;
  adversary: Move;
  kind: RoundKind;
  /** Which side gained leverage/won the confrontation, if any. */
  winner: Side | null;
  /** Which side's signal was exposed, if any. */
  exposed: Side | null;
  leverageDelta: { player: number; adversary: number };
  tensionBefore: number;
  tensionAfter: number;
  catastrophe: CatastropheCause | null;
  /** Behavioural telemetry about the player's decision (not used by rules). */
  decisionMs: number;
  windowMs: number;
  timedOut: boolean;
  selectionChanges: number;
  /** Commit-reveal proof for the adversary move. */
  seal: { hash: string; nonce: string };
}

export type Phase = 'READY' | 'SEALED' | 'RESOLVED' | 'OVER';

export interface GameState {
  phase: Phase;
  round: number; // current round, 1-based (0 before first seal)
  totalRounds: number;
  tension: number;
  player: SideState;
  adversary: SideState;
  history: RoundRecord[];
  sealed: SealedMove | null;
  verdict: Verdict | null;
  catastrophe: CatastropheCause | null;
  seed: number;
}

export interface SealedMove {
  round: number;
  hash: string;
  /** Private: only the engine and adversary know these until reveal. */
  move: Move;
  nonce: string;
}

export interface PlayerDecision {
  move: Move;
  decisionMs: number;
  windowMs: number;
  timedOut: boolean;
  selectionChanges: number;
}
