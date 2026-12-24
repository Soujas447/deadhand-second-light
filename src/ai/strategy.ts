import { RULES, legalMoves, multiplierFor, resolveMatrix, tensionAfter, tensionDeltaFor } from '../engine/rules';
import type { GameState, Move } from '../engine/types';
import { MOVES } from '../engine/types';
import type { Rng } from '../engine/rng';
import { computeBelief, reactiveNext, type Belief } from './beliefs';
import type { BehaviourMemory } from './memory';
import { CLAIMS, emptyProfile, type Claim, type ClaimRecord, type DeclarationRecord, type Persona, type Profile, type Stance } from './types';

/**
 * Strategic decision system. Deterministic given (state, history, rng seed).
 *
 * The adversary jointly chooses (move, claim): what it will do and what it will
 * say. For each candidate claim it asks the belief model how the player tends
 * to respond to that claim, then scores every legal move by expected utility.
 * Stances add explicit, logged biases (probing, testing, restoring credibility)
 * and persona sets temperature and the cost of lying.
 */
export interface Option {
  move: Move;
  claim: Claim;
  eu: number;
  bias: number;
  score: number;
  prob: number;
}

export interface Decision {
  move: Move;
  claim: Claim;
  stance: Stance;
  persona: Persona;
  belief: Belief; // belief under the chosen claim
  beliefNeutral: Belief; // belief under NONE (for display)
  options: Option[];
  reasons: string[];
}

export interface StrategyConfig {
  /** If false, adversary ignores history (non-adaptive baseline for evaluation). */
  adaptive: boolean;
  /** Extra decision temperature: a rougher, more beatable machine on the first rungs of the ladder. */
  warmth?: number;
  /** Chance the Deadhand fires back in the last round (default DEADHAND_RETALIATION). */
  retaliation?: number;
  /** Mercy: pushes it toward backing off (and away from firing) by this much utility. */
  ease?: number;
  /** Radio silence: in this round it makes no claim at all. */
  silentRound?: number;
}

const CATASTROPHE_COST = 12;
/** Last-round retaliation: how sure it must be that you will fire, and how often it then fires back. */
const DEADHAND_TRIGGER = 0.4;
const DEADHAND_RETALIATION = 0.65;
/** One-move lookahead: how much next round's best reply to their likely reaction counts. */
const LOOKAHEAD = 0.7;

/**
 * Adversary utility of (adversary move a, player move m) this round.
 * `nextP` (the current belief about the player) enables a one-round lookahead:
 * the probability that, even if the adversary stands down next round, the
 * player's likely move pushes tension over the Deadhand threshold.
 */
export function utility(state: GameState, a: Move, m: Move, nextP?: Record<Move, number>): number {
  const round = state.round;
  const mult = multiplierFor(round);
  const remaining = state.totalRounds - round;
  if (a === 'E' && m === 'E') return -CATASTROPHE_COST;
  const r = resolveMatrix(m, a, state.player.credibility, state.adversary.credibility, state.player.warheads, state.adversary.warheads);
  const t = tensionAfter(state.tension, m, a, state.player.warheads, state.adversary.warheads);
  const pWarNext = state.player.warheads - (m === 'E' ? 1 : 0);
  if (t >= RULES.maxTension) return -CATASTROPHE_COST;
  let u = (r.lev.adversary - r.lev.player) * mult;
  if (remaining > 0) {
    u -= 0.045 * Math.max(0, t - 50); // general unease as tension rises
    if (nextP) {
      let pDoom = 0;
      for (const n of MOVES) if (t + tensionDeltaFor(n, pWarNext) + RULES.tensionDelta.D >= RULES.maxTension && (n !== 'E' || pWarNext > 0)) pDoom += nextP[n];
      u -= CATASTROPHE_COST * 0.8 * pDoom;
    }
    if (a === 'E') u -= 0.55; // a spent warhead is future leverage lost
    if (r.exposed === 'adversary') u -= 0.7;
    if (r.exposed === 'player') u += 0.3;
  }
  return u;
}

const LIE_COST: Record<Persona, number> = { DIPLOMAT: 1.1, ANALYST: 0.35, WITNESS: 0.15 };
const TEMPERATURE: Record<Persona, number> = { DIPLOMAT: 0.85, ANALYST: 0.45, WITNESS: 0.3 };

function isLie(claim: Claim, move: Move): boolean {
  if (claim === 'CLAIM_DOWN') return move !== 'D';
  if (claim === 'CLAIM_REAL') return move !== 'E';
  return false;
}

export interface DecideInput {
  state: GameState; // phase READY, state.round = completed rounds
  claims: readonly ClaimRecord[];
  profile: Profile;
  memory: BehaviourMemory;
  persona: Persona;
  rng: Rng;
  config: StrategyConfig;
  /** The player's declarations so far, and this round's (said before the seal). */
  declarations?: readonly DeclarationRecord[];
  declared?: Claim;
}

export function decide(input: DecideInput): Decision {
  const { claims, profile, memory, persona, rng, config } = input;
  // Score as if the upcoming round is in progress.
  const state: GameState = { ...input.state, round: input.state.round + 1 };
  const legal = legalMoves(state.adversary);
  const reasons: string[] = [];
  const history = config.adaptive ? state.history : [];
  const claimLog = config.adaptive ? claims : [];
  // Baseline hears this round's words (naive trust) but remembers nothing about whether they were kept.
  const declLog = config.adaptive ? (input.declarations ?? []) : [];
  const declared = input.declared ?? 'NONE';
  const prof = config.adaptive ? profile : { ...profile, encounters: 0, moveCounts: { E: 0, S: 0, D: 0 }, roundMoves: emptyProfile().roundMoves, reactMoves: emptyProfile().reactMoves };

  const beliefs = {} as Record<Claim, Belief>;
  for (const c of CLAIMS) {
    beliefs[c] = computeBelief({ history, claims: claimLog, profile: prof, claim: c, playerWarheads: state.player.warheads, declarations: declLog, declared });
  }
  const neutral = beliefs.NONE;
  const conf = neutral.confidence;

  // ---- Stance selection (explicit, logged) ----
  let stance: Stance = conf >= 0.35 ? 'EXPLOIT' : 'PROBE';
  const bias: Partial<Record<Move, number>> = {};
  const last = state.history[state.history.length - 1];
  const prev = state.history[state.history.length - 2];

  if (!config.adaptive) {
    stance = 'HOLD';
    reasons.push('non-adaptive baseline: ignores all player history');
  } else if (stance === 'PROBE') {
    // Probing is worth more early and less when the player looks likely to escalate.
    // A probe is a signal, and signals cost shared tension: only probe while there is room.
    // (Probing in rounds 1-2 against a bluffer built a +48 tension trap that made calling impossible.)
    const early = state.round <= 1 ? 1 : 0.15;
    const room = state.tension <= 30 ? 1 : 0;
    bias.S = 0.35 * early * room * Math.max(0, 1 - 2 * neutral.p.E);
    reasons.push(`low confidence (${conf.toFixed(2)}): ${bias.S > 0.05 ? 'probe with a signal to learn how they respond to threat' : 'uncertain; rely on expected utility'}`);
  } else {
    reasons.push(`confidence ${conf.toFixed(2)}: exploit predicted behaviour`);
  }

  if (config.adaptive && memory.adversaryExposed.length > 0 && state.adversary.warheads > 0 && neutral.p.D > 0.45 && state.adversary.credibility < RULES.startCredibility && state.tension < 56) {
    stance = 'RESTORE_CREDIBILITY';
    bias.E = (bias.E ?? 0) + 0.6;
    reasons.push(`its signal was exposed in round ${memory.adversaryExposed.join(', ')}; a real escalation restores credibility`);
  }

  if (config.adaptive && last && prev && last.adversary === prev.adversary && conf >= 0.5 && state.round < state.totalRounds) {
    const own = last.adversary;
    if (rng.next() < 0.4) {
      stance = 'TEST';
      for (const m of MOVES) if (m !== own) bias[m] = (bias[m] ?? 0) + 0.5;
      reasons.push(`it played ${own} twice; breaking its own pattern to test the player's assumption`);
    }
  }

  // ---- Expected utility per (move, claim) ----
  const temp = (config.adaptive ? TEMPERATURE[persona] : 0.9) + (config.warmth ?? 0);
  const lieCost = LIE_COST[persona];
  // ---- One move ahead: what does each of my moves make them do next round? ----
  // From the reactive hypothesis alone (this match and past ones). When their reactions do not
  // depend on its move, every option looks the same one move ahead and this changes nothing. Without this, "always do the
  // opposite of its last move" broke the Deadhand in 67% of simulated ladder runs.
  const ahead: Partial<Record<Move, number>> = {};
  if (config.adaptive && state.round < state.totalRounds) {
    const nextState: GameState = { ...state, round: state.round + 1 };
    for (const a of legal) {
      const q = reactiveNext(a, history, prof);
      const nextLegal = legalMoves({ ...state.adversary, warheads: state.adversary.warheads - (a === 'E' ? 1 : 0) });
      let best = -Infinity;
      for (const b of nextLegal) {
        let v = 0;
        for (const m of MOVES) if (q[m] > 0) v += q[m] * utility(nextState, b, m);
        best = Math.max(best, v);
      }
      ahead[a] = LOOKAHEAD * best;
    }
  }
  const options: Option[] = [];
  for (const c of config.silentRound === state.round ? (['NONE'] as const) : CLAIMS) {
    const b = beliefs[c];
    for (const a of legal) {
      let eu = 0;
      for (const m of MOVES) if (b.p[m] > 0) eu += b.p[m] * utility(state, a, m, neutral.p);
      eu += ahead[a] ?? 0;
      const ease = config.ease ?? 0;
      const bOpt = (bias[a] ?? 0) - (isLie(c, a) ? lieCost : 0) - (c === 'NONE' ? 0.05 : 0) + (a === 'D' ? ease : a === 'E' ? -ease : 0);
      options.push({ move: a, claim: c, eu, bias: bOpt, score: eu + bOpt, prob: 0 });
    }
  }
  const max = Math.max(...options.map((o) => o.score));
  const ws = options.map((o) => Math.exp((o.score - max) / temp));
  const sum = ws.reduce((x, y) => x + y, 0);
  options.forEach((o, i) => (o.prob = ws[i]! / sum));
  let chosen = options[rng.pick(ws)]!;
  // THE DEADHAND. In the last round, when it expects you to fire and still holds a warhead, it does not
  // bow to arithmetic: some of the time it fires back, and the world ends. Without this, saving both
  // missiles for the end was close to a sure win once it knew you (simulated: 88% by the third match),
  // because conceding always scored better for it than mutual ruin. The rng is drawn only in that case,
  // so every other decision is unchanged.
  if (config.adaptive && state.round >= state.totalRounds && chosen.move !== 'E' && legal.includes('E') && neutral.p.E >= DEADHAND_TRIGGER && rng.next() < (config.retaliation ?? DEADHAND_RETALIATION)) {
    chosen = options.find((o) => o.move === 'E' && o.claim === chosen.claim) ?? chosen;
    reasons.push(`DEADHAND: P(player escalates) = ${neutral.p.E.toFixed(2)} in the last round, so it retaliates instead of conceding`);
  }
  const best = options.reduce((b, o) => (o.score > b.score ? o : b));
  reasons.push(
    chosen === best
      ? `chose ${chosen.move} with claim ${chosen.claim} (highest score, p=${(chosen.prob * 100).toFixed(0)}%)`
      : `sampled ${chosen.move}/${chosen.claim} (p=${(chosen.prob * 100).toFixed(0)}%) over best ${best.move}/${best.claim} (p=${(best.prob * 100).toFixed(0)}%): persona temperature ${temp} keeps it unpredictable`,
  );

  // Stance relabel: a retreat chosen because the player is likely to escalate.
  if (chosen.move === 'D' && (neutral.p.E >= 0.4 || state.tension >= 68) && stance !== 'TEST') {
    stance = 'CONCEDE';
    reasons.push(neutral.p.E >= 0.4 ? `P(player escalates) = ${neutral.p.E.toFixed(2)}: concede rather than risk catastrophe` : `tension ${state.tension}: de-escalate before the Deadhand threshold`);
  }
  if (isLie(chosen.claim, chosen.move)) reasons.push(`claims ${chosen.claim === 'CLAIM_DOWN' ? 'it will stand down' : 'its threat is real'} while sealed on ${chosen.move} (deception; lie cost ${lieCost})`);

  // Validation: the strategy can never emit an illegal move.
  if (!legal.includes(chosen.move)) throw new Error(`strategy produced illegal move ${chosen.move}`);

  return { move: chosen.move, claim: chosen.claim, stance, persona, belief: beliefs[chosen.claim], beliefNeutral: neutral, options, reasons };
}
