import { RULES, isLegal, multiplierFor, resolveMatrix, tensionAfter } from './rules';
import type { GameState, Move, PlayerDecision, RoundRecord, SealedMove, Verdict } from './types';

/**
 * Authoritative, pure state machine.
 *
 *   READY --seal(adv move)--> SEALED --resolve(player decision)--> RESOLVED --advance--> READY
 *                                                              \-> OVER (catastrophe or final round)
 *
 * Every transition validates its preconditions and throws EngineError on
 * misuse; it never silently repairs input. State objects are never mutated.
 */
export class EngineError extends Error {}

export function createGame(seed: number): GameState {
  return {
    phase: 'READY',
    round: 0,
    totalRounds: RULES.totalRounds,
    tension: RULES.startTension,
    player: { warheads: RULES.startWarheads, credibility: RULES.startCredibility, leverage: 0 },
    adversary: { warheads: RULES.startWarheads, credibility: RULES.startCredibility, leverage: 0 },
    history: [],
    sealed: null,
    verdict: null,
    catastrophe: null,
    seed,
  };
}

export function sealAdversary(state: GameState, move: Move, nonce: string, hash: string): GameState {
  if (state.phase !== 'READY') throw new EngineError(`seal: expected READY, got ${state.phase}`);
  if (!isLegal(move, state.adversary)) throw new EngineError(`seal: illegal adversary move ${move}`);
  if (!hash || !nonce) throw new EngineError('seal: missing hash/nonce');
  const round = state.round + 1;
  const sealed: SealedMove = { round, hash, move, nonce };
  return { ...state, phase: 'SEALED', round, sealed };
}

export function resolveRound(state: GameState, decision: PlayerDecision): { state: GameState; record: RoundRecord } {
  if (state.phase !== 'SEALED' || !state.sealed) throw new EngineError(`resolve: expected SEALED, got ${state.phase}`);
  if (!isLegal(decision.move, state.player)) throw new EngineError(`resolve: illegal player move ${decision.move}`);
  const p = decision.move;
  const a = state.sealed.move;
  const round = state.round;

  const player = { ...state.player };
  const adversary = { ...state.adversary };
  if (p === 'E') player.warheads -= 1;
  if (a === 'E') adversary.warheads -= 1;

  const m = resolveMatrix(p, a, state.player.credibility, state.adversary.credibility, state.player.warheads, state.adversary.warheads);
  const mult = multiplierFor(round);
  const tensionBefore = state.tension;
  let tension = tensionBefore;
  let catastrophe: RoundRecord['catastrophe'] = null;
  const leverageDelta = { player: 0, adversary: 0 };

  if (m.mutualCatastrophe) {
    catastrophe = 'MUTUAL';
    tension = RULES.maxTension;
  } else {
    leverageDelta.player = m.lev.player * mult;
    leverageDelta.adversary = m.lev.adversary * mult;
    player.leverage += leverageDelta.player;
    adversary.leverage += leverageDelta.adversary;
    if (m.exposed === 'player') player.credibility = Math.max(0, player.credibility - 1);
    if (m.exposed === 'adversary') adversary.credibility = Math.max(0, adversary.credibility - 1);
    tension = tensionAfter(tensionBefore, p, a, state.player.warheads, state.adversary.warheads);
    if (tension >= RULES.maxTension) catastrophe = 'DEADHAND';
  }

  const record: RoundRecord = {
    round,
    player: p,
    adversary: a,
    kind: catastrophe ? 'CATASTROPHE' : m.kind,
    winner: catastrophe ? null : m.winner,
    exposed: catastrophe ? null : m.exposed,
    leverageDelta,
    tensionBefore,
    tensionAfter: tension,
    catastrophe,
    decisionMs: decision.decisionMs,
    windowMs: decision.windowMs,
    timedOut: decision.timedOut,
    selectionChanges: decision.selectionChanges,
    seal: { hash: state.sealed.hash, nonce: state.sealed.nonce },
  };

  const history = [...state.history, record];
  const over = catastrophe !== null || round >= state.totalRounds;
  const next: GameState = {
    ...state,
    phase: over ? 'OVER' : 'RESOLVED',
    tension,
    player,
    adversary,
    history,
    sealed: null,
    catastrophe,
    verdict: over ? computeVerdict({ ...state, player, adversary, history, catastrophe }) : null,
  };
  return { state: next, record };
}

export function advance(state: GameState): GameState {
  if (state.phase !== 'RESOLVED') throw new EngineError(`advance: expected RESOLVED, got ${state.phase}`);
  return { ...state, phase: 'READY' };
}

export function computeVerdict(s: Pick<GameState, 'player' | 'adversary' | 'history' | 'catastrophe'>): Verdict {
  if (s.catastrophe) return 'CATASTROPHE';
  const diff = s.player.leverage - s.adversary.leverage;
  if (diff > 0) return 'PREVAILED';
  if (diff < 0) return 'YIELDED';
  const last = s.history[s.history.length - 1];
  if (last && last.player === 'D' && last.adversary === 'D') return 'ACCORD';
  return 'PARITY';
}

/** Moves the player may currently choose. */
export function playerLegalMoves(state: GameState): Move[] {
  return (['E', 'S', 'D'] as Move[]).filter((m) => isLegal(m, state.player));
}
