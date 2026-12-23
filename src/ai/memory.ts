import type { Move, RoundRecord } from '../engine/types';
import type { ClaimRecord, DeclarationRecord, Dist, Profile } from './types';

/**
 * Structured behavioural memory. Derived purely from completed rounds plus the
 * adversary's own claim log, so it can never contain information about the
 * player's *current* hidden decision.
 */
export interface BehaviourMemory {
  rounds: number;
  moves: Move[];
  counts: Dist;
  /** Round numbers by behavioural feature. */
  lateDecisions: number[]; // locked after >= 75% of the window
  fastDecisions: number[]; // locked within 20% of the window
  timeouts: number[];
  hesitations: number[]; // >= 3 selection changes
  meanDecisionFraction: number | null;
  /** Rounds where the player's threat (S) was exposed by adversary E. */
  playerExposed: number[];
  /** Rounds where the player exposed the adversary's signal (player E vs adv S). */
  adversaryExposed: number[];
  /** Responses to the adversary's verbal claims. */
  trust: {
    claimedDown: number[];
    trustedDown: number[]; // player D after CLAIM_DOWN
    exploitedDown: number[]; // player E/S after CLAIM_DOWN
    claimedReal: number[];
    retreatedFromThreat: number[]; // player D after CLAIM_REAL
    defiedThreat: number[]; // player E/S after CLAIM_REAL
    adversaryLies: number[]; // rounds where the adversary's claim was false
  };
  /** The player's own words: what they declared before the seal, and what they then did. */
  honesty: {
    saidDown: number[];
    keptDown: number[]; // D after declaring D
    brokeDown: number[]; // E/S after declaring D
    saidReal: number[];
    keptReal: number[]; // E after declaring real
    bluffedReal: number[]; // S/D after declaring real
  };
  /** Player threats (E or S) while tension >= 50, out of rounds at that tension. */
  pressure: { roundsUnderPressure: number[]; threatsUnderPressure: number[]; retreatsUnderPressure: number[] };
  /** Detected behaviour change: first round of the new regime, or null. */
  strategyShift: { atRound: number; from: Move; to: Move } | null;
  /** Longest current streak of identical moves (move, length). */
  streak: { move: Move; length: number } | null;
  profile: Profile;
}

export function buildMemory(history: readonly RoundRecord[], claims: readonly ClaimRecord[], profile: Profile, declarations: readonly DeclarationRecord[] = []): BehaviourMemory {
  const counts: Dist = { E: 0, S: 0, D: 0 };
  const mem: BehaviourMemory = {
    rounds: history.length,
    moves: history.map((r) => r.player),
    counts,
    lateDecisions: [],
    fastDecisions: [],
    timeouts: [],
    hesitations: [],
    meanDecisionFraction: null,
    playerExposed: [],
    adversaryExposed: [],
    trust: { claimedDown: [], trustedDown: [], exploitedDown: [], claimedReal: [], retreatedFromThreat: [], defiedThreat: [], adversaryLies: [] },
    honesty: { saidDown: [], keptDown: [], brokeDown: [], saidReal: [], keptReal: [], bluffedReal: [] },
    pressure: { roundsUnderPressure: [], threatsUnderPressure: [], retreatsUnderPressure: [] },
    strategyShift: null,
    streak: null,
    profile,
  };
  let fracSum = 0;
  let fracN = 0;
  for (const r of history) {
    counts[r.player] += 1;
    if (r.timedOut) mem.timeouts.push(r.round);
    else {
      const f = r.windowMs > 0 ? r.decisionMs / r.windowMs : 0;
      fracSum += f;
      fracN += 1;
      if (f >= 0.75) mem.lateDecisions.push(r.round);
      if (f <= 0.2) mem.fastDecisions.push(r.round);
    }
    if (r.selectionChanges >= 3) mem.hesitations.push(r.round);
    if (r.exposed === 'player') mem.playerExposed.push(r.round);
    if (r.exposed === 'adversary') mem.adversaryExposed.push(r.round);
    const c = claims.find((x) => x.round === r.round);
    if (c) {
      if (c.truthful === false) mem.trust.adversaryLies.push(r.round);
      if (c.claim === 'CLAIM_DOWN') {
        mem.trust.claimedDown.push(r.round);
        (r.player === 'D' ? mem.trust.trustedDown : mem.trust.exploitedDown).push(r.round);
      } else if (c.claim === 'CLAIM_REAL') {
        mem.trust.claimedReal.push(r.round);
        (r.player === 'D' ? mem.trust.retreatedFromThreat : mem.trust.defiedThreat).push(r.round);
      }
    }
    const dcl = declarations.find((x) => x.round === r.round);
    if (dcl?.claim === 'CLAIM_DOWN') {
      mem.honesty.saidDown.push(r.round);
      (r.player === 'D' ? mem.honesty.keptDown : mem.honesty.brokeDown).push(r.round);
    } else if (dcl?.claim === 'CLAIM_REAL') {
      mem.honesty.saidReal.push(r.round);
      (r.player === 'E' ? mem.honesty.keptReal : mem.honesty.bluffedReal).push(r.round);
    }
    if (r.tensionBefore >= 50) {
      mem.pressure.roundsUnderPressure.push(r.round);
      (r.player === 'D' ? mem.pressure.retreatsUnderPressure : mem.pressure.threatsUnderPressure).push(r.round);
    }
  }
  mem.meanDecisionFraction = fracN ? fracSum / fracN : null;
  mem.strategyShift = detectShift(mem.moves);
  mem.streak = currentStreak(mem.moves);
  return mem;
}

/**
 * A shift is a run of >= 2 identical moves following a run of >= 2 identical,
 * different moves (e.g. D D E E). Deliberately conservative: only claims a
 * change when the evidence is unambiguous.
 */
export function detectShift(moves: readonly Move[]): BehaviourMemory['strategyShift'] {
  for (let i = moves.length - 2; i >= 2; i--) {
    const to = moves[i]!;
    if (moves[i + 1] !== to) continue;
    const from = moves[i - 1]!;
    if (from === to || moves[i - 2] !== from) continue;
    return { atRound: i + 1, from, to };
  }
  return null;
}

function currentStreak(moves: readonly Move[]): BehaviourMemory['streak'] {
  if (!moves.length) return null;
  const last = moves[moves.length - 1]!;
  let n = 0;
  for (let i = moves.length - 1; i >= 0 && moves[i] === last; i--) n++;
  return { move: last, length: n };
}
