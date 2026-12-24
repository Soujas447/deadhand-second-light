import { seal, sealPrediction } from '../engine/commit';
import type { Rng } from '../engine/rng';
import { legalMoves } from '../engine/rules';
import type { GameState, Move, RoundRecord } from '../engine/types';
import type { Belief } from './beliefs';
import { buildMemory, type BehaviourMemory } from './memory';
import { deriveObservations, selectObservation, type Observation } from './observations';
import { evolvePersona } from './persona';
import { CLAIM_LINES, CLOSING, FINAL_ROUND_OPENER, INTRO_DAILY, INTRO_FIRST, INTRO_RETURNING, OBS, RESPONSE, TELLS, TELL_FEINT, TELL_REVEAL, VERDICT_LINES, aftermathLines, playerLedger, readHit, readLedger, readMiss, tellCaught, trustLedger, type TellChannel } from './phrases';
import { decide, type Decision, type StrategyConfig } from './strategy';
import type { Claim, ClaimRecord, DeclarationRecord, Persona, Profile, Stance } from './types';

export type LineKind = 'INTRO' | 'OPENER' | 'RESPONSE' | 'OBSERVATION' | 'CLAIM' | 'AFTERMATH' | 'VERDICT' | 'LEDGER' | 'CLOSING';

export interface Line {
  text: string;
  kind: LineKind;
  persona: Persona;
  /** Rounds of recorded play that justify this line (observations only). */
  evidence?: number[];
}

/** Full trace of one round's adversary reasoning, for the developer overlay. */
export interface RoundTrace {
  round: number;
  persona: Persona;
  personaReason: string;
  stance: Stance;
  move: Move;
  claim: Claim;
  truthful: boolean | null;
  /** What the player declared before this seal. */
  declared: Claim;
  hash: string;
  belief: Belief;
  beliefNeutral: Belief;
  reasons: string[];
  options: Decision['options'];
  observation: Observation | null;
  transmission: Line[];
  tell: Tell;
  /** Its sealed guess of the player's move (argmax of the belief it acted on). */
  predicted: Move;
}

/**
 * Its sealed guess of what the player will do. Committed (hashed) before the
 * player chooses and revealed with the round, so "it read you" is provable.
 */
export interface Prediction {
  move: Move;
  nonce: string;
  hash: string;
}

/**
 * Its lies leak. One hidden channel per encounter; shown on most lies and some
 * truths (so it is a read, not a certainty). As WITNESS it hides them better.
 * Once the player has twice acted against a lie it leaked, it starts faking the
 * tell on truths, and says so.
 */
export interface Tell {
  channel: TellChannel;
  shown: boolean;
  /** True when this tell is a deliberate fake on a truthful claim. */
  feint: boolean;
}

const TELL_ON_LIE: Record<Persona, number> = { DIPLOMAT: 0.85, ANALYST: 0.75, WITNESS: 0.5 };
const TELL_ON_TRUTH = 0.12;
const TELL_FEINT_RATE = 0.55;

export interface PreparedRound {
  move: Move;
  nonce: string;
  hash: string;
  transmission: Line[];
  trace: RoundTrace;
  tell: Tell;
  prediction: Prediction;
}

export interface AdversaryOptions {
  /** Scales how often a lie leaks its tell (1 = default; lower = harder to read). */
  tellScale?: number;
  /** The shared daily machine: greets everyone the same way. */
  daily?: boolean;
  /** Fake tells from the first round (a rank twist): this share of truthful claims glitch too. */
  feints?: number;
}

/**
 * The adversary. Owns only its own knowledge: its claims, its sealed moves and
 * its memory of *completed* rounds. It never receives the player's pending move.
 */
export class Adversary {
  persona: Persona = 'DIPLOMAT';
  readonly claims: ClaimRecord[] = [];
  /** The player's declarations (heard before each seal). */
  readonly declarations: DeclarationRecord[] = [];
  readonly traces: RoundTrace[] = [];
  private used = new Set<string>();
  private lineVariant = 0;
  /** Separate stream: tells never perturb decisions, so evaluation and replay stay comparable. */
  private readonly tellRng: Rng;
  readonly tellChannel: TellChannel;
  /** Rounds where a real tell leaked on a lie and the player acted against the claim. */
  readonly tellsCaught: number[] = [];
  private feinting = false;
  private feintAnnounced = false;
  /** Rank twist: fake tells from the start, at this rate on truthful claims. */
  private readonly feintRate: number;
  private readonly readRounds = new Set<number>();
  /** Separate stream for prediction nonces, so they never perturb decisions or tells. */
  private readonly predRng: Rng;
  private readonly tellScale: number;
  private readonly daily: boolean;

  constructor(
    readonly profile: Profile,
    private readonly rng: Rng,
    private readonly config: StrategyConfig = { adaptive: true },
    opts: AdversaryOptions = {},
  ) {
    this.tellScale = Math.max(0, Math.min(1, opts.tellScale ?? 1));
    this.daily = !!opts.daily;
    this.feintRate = opts.feints ?? 0;
    this.predRng = forkRng(rng, 0x9e3d);
    this.tellRng = forkRng(rng, 0x7e11);
    this.tellChannel = TELLS[Math.floor(this.tellRng.next() * TELLS.length)]!;
  }

  memory(state: GameState): BehaviourMemory {
    return buildMemory(state.history, this.claims, this.profile, this.declarations);
  }

  introLines(): Line[] {
    if (this.daily) return INTRO_DAILY.map((text) => ({ text, kind: 'INTRO' as const, persona: 'DIPLOMAT' as const }));
    const lines = this.profile.encounters > 0 ? INTRO_RETURNING : INTRO_FIRST;
    const out: Line[] = lines.map((text) => ({ text, kind: 'INTRO' as const, persona: 'DIPLOMAT' as const }));
    if (this.profile.encounters > 0) {
      const mem = buildMemory([], [], this.profile);
      const prev = deriveObservations(mem, []).find((o) => o.kind === 'PREVIOUS');
      if (prev) {
        this.used.add(prev.id);
        out.splice(1, 0, { text: prev.text, kind: 'OBSERVATION', persona: 'DIPLOMAT', evidence: [] });
      }
    }
    return out;
  }

  /**
   * `declared` is what the player said before the seal. The adversary hears it,
   * weighs it against the player's record, then commits.
   */
  async prepareRound(state: GameState, declared: Claim = 'NONE'): Promise<PreparedRound> {
    if (state.phase !== 'READY') throw new Error('adversary.prepareRound requires READY state');
    const round = state.round + 1;
    const mem = this.memory(state);
    const declarations = [...this.declarations];
    this.declarations.push({ round, claim: declared });
    const streak = mem.streak?.length ?? 0;
    // Persona uses neutral confidence from a quick pass (the decision recomputes beliefs per claim).
    const pre = decide({ state, claims: this.claims, profile: this.profile, memory: mem, persona: this.persona, rng: forkRng(this.rng), config: this.config, declarations, declared });
    const evo = evolvePersona({ state: { ...state, round }, confidence: pre.beliefNeutral.confidence, previous: this.persona, streak });
    this.persona = evo.persona;
    const d = decide({ state, claims: this.claims, profile: this.profile, memory: mem, persona: this.persona, rng: this.rng, config: this.config, declarations, declared });

    const nonce = this.rng.hex(16);
    const hash = await seal(d.move, round, nonce);
    const truthful = d.claim === 'NONE' ? null : d.claim === 'CLAIM_DOWN' ? d.move === 'D' : d.move === 'E';
    this.claims.push({ round, claim: d.claim, truthful });
    // Its guess of your move: the most likely legal move under the belief it just acted on.
    const legalP = legalMoves(state.player);
    const predicted = legalP.reduce((best, m) => (d.belief.p[m] > d.belief.p[best] ? m : best), legalP[legalP.length - 1]!);
    const pNonce = this.predRng.hex(16);
    const prediction: Prediction = { move: predicted, nonce: pNonce, hash: await sealPrediction(predicted, round, pNonce) };

    // ---- Transmission: [final opener] [grounded observation] [claim line]
    const transmission: Line[] = [];
    if (round >= state.totalRounds) transmission.push({ text: FINAL_ROUND_OPENER[0]!, kind: 'OPENER', persona: this.persona });
    // Answer the player's words with the player's record.
    const resp = responseTo(declared, mem);
    if (resp) {
      transmission.push({ text: resp.text, kind: 'RESPONSE', persona: this.persona, evidence: resp.evidence });
      this.used.add(resp.text);
    }
    const observations = deriveObservations(mem, state.history);
    const wantsObs = this.persona === 'DIPLOMAT' ? round >= 2 && this.rng.next() < 0.5 : this.persona === 'ANALYST' ? this.rng.next() < 0.85 : true;
    const obs = wantsObs ? selectObservation(observations, this.persona, this.used) : null;
    if (obs) {
      this.used.add(obs.id).add(obs.text);
      transmission.push({ text: obs.text, kind: 'OBSERVATION', persona: this.persona, evidence: obs.evidence });
    }
    // ---- The tell (decided after the seal; it can only leak what is already committed)
    let tell: Tell = { channel: this.tellChannel, shown: false, feint: false };
    if (d.claim !== 'NONE') {
      if (truthful === false) tell = { ...tell, shown: this.tellRng.next() < TELL_ON_LIE[this.persona] * this.tellScale };
      else if (this.feinting) tell = { ...tell, shown: this.tellRng.next() < TELL_FEINT_RATE, feint: true };
      else if (this.feintRate > 0) tell = { ...tell, shown: this.tellRng.next() < this.feintRate, feint: true };
      else tell = { ...tell, shown: this.tellRng.next() < TELL_ON_TRUTH };
      if (!tell.shown) tell.feint = false;
    }
    if (this.feinting && !this.feintAnnounced && d.claim !== 'NONE') {
      this.feintAnnounced = true;
      transmission.push({ text: TELL_FEINT[this.tellChannel], kind: 'RESPONSE', persona: this.persona, evidence: [...this.tellsCaught] });
    }
    const pool = CLAIM_LINES[this.persona][d.claim];
    transmission.push({ text: pool[this.lineVariant++ % pool.length]!, kind: 'CLAIM', persona: this.persona });

    const trace: RoundTrace = {
      round,
      persona: this.persona,
      personaReason: evo.reason,
      stance: d.stance,
      move: d.move,
      claim: d.claim,
      truthful,
      declared,
      hash,
      belief: d.belief,
      beliefNeutral: d.beliefNeutral,
      reasons: d.reasons,
      options: d.options,
      observation: obs,
      transmission,
      tell,
      predicted,
    };
    this.traces.push(trace);
    return { move: d.move, nonce, hash, transmission, trace, tell, prediction };
  }

  /** Rounds in which its sealed guess matched the player's move. */
  readsOf(history: readonly RoundRecord[]): number[] {
    return history.filter((r) => this.traces.find((t) => t.round === r.round)?.predicted === r.player).map((r) => r.round);
  }

  /** Rounds where its lie leaked a real tell and the player did not back off (final round included). */
  caughtTells(history: readonly RoundRecord[]): number[] {
    return history
      .filter((r) => {
        const t = this.traces.find((x) => x.round === r.round);
        return !!t && t.tell.shown && !t.tell.feint && t.truthful === false && r.player !== 'D';
      })
      .map((r) => r.round);
  }

  aftermath(record: RoundRecord): Line[] {
    // Did the player read a leaked lie? (acted against the claim: did not back off)
    const t = this.traces.find((x) => x.round === record.round);
    if (t && t.tell.shown && !t.tell.feint && t.truthful === false && record.player !== 'D') {
      this.tellsCaught.push(record.round);
      if (this.tellsCaught.length >= 2) this.feinting = true;
    }
    // The mind duel: it answers its own guess. Gloats when it read you, admits it when it did not.
    if (t) {
      const hit = t.predicted === record.player;
      if (hit) this.readRounds.add(record.round);
      const reads = this.readRounds.size;
      const text = hit ? readHit(reads) : readMiss(record.round - reads);
      return [{ text, kind: 'AFTERMATH', persona: this.persona, evidence: [record.round] }];
    }
    const pool = aftermathLines(record.kind, record.winner, record.exposed);
    if (!pool.length) return [];
    return [{ text: pool[record.round % pool.length]!, kind: 'AFTERMATH', persona: this.persona }];
  }

  epilogue(state: GameState): Line[] {
    const out: Line[] = [];
    const persona: Persona = 'WITNESS';
    if (state.verdict) out.push({ text: VERDICT_LINES[state.verdict], kind: 'VERDICT', persona });
    const mem = this.memory(state);
    const lies = mem.trust.adversaryLies.length;
    const spoke = mem.trust.claimedDown.length + mem.trust.claimedReal.length;
    if (spoke >= 2) {
      // "believed" = player acted as if the claim were true: D after CLAIM_DOWN, D after CLAIM_REAL.
      const believed = mem.trust.trustedDown.length + mem.trust.retreatedFromThreat.length;
      out.push({ text: trustLedger(lies, believed), kind: 'LEDGER', persona, evidence: [...mem.trust.claimedDown, ...mem.trust.claimedReal].sort() });
    } else {
      const obs = selectObservation(deriveObservations(mem, state.history), 'WITNESS', this.used) ?? selectObservation(deriveObservations(mem, state.history), 'ANALYST', this.used);
      if (obs) out.push({ text: obs.text, kind: 'OBSERVATION', persona, evidence: obs.evidence });
      else if (mem.counts.D === mem.rounds && mem.rounds > 0) out.push({ text: OBS.repeat('D', mem.rounds), kind: 'OBSERVATION', persona, evidence: state.history.map((r) => r.round) });
    }
    // How often it read you (its sealed guesses, opened every round).
    const reads = this.readsOf(state.history);
    if (state.history.length >= 2) out.push({ text: readLedger(reads.length), kind: 'LEDGER', persona, evidence: reads });
    // Reveal its tell, so the next encounter can be played better.
    const leaked = this.traces.filter((x) => x.tell.shown && !x.tell.feint && x.truthful === false);
    if (leaked.length) {
      out.push({ text: TELL_REVEAL[this.tellChannel], kind: 'LEDGER', persona, evidence: leaked.map((x) => x.round) });
      out.push({ text: tellCaught(Math.min(5, this.tellsCaught.length)), kind: 'LEDGER', persona, evidence: [...this.tellsCaught] });
    }
    const h = mem.honesty;
    const said = h.saidDown.length + h.saidReal.length;
    if (said >= 2) {
      const lies = h.brokeDown.length + h.bluffedReal.length;
      const kept = h.keptDown.length + h.keptReal.length;
      out.push({ text: playerLedger(lies, kept), kind: 'LEDGER', persona, evidence: [...h.saidDown, ...h.saidReal].sort() });
    }
    out.push({ text: CLOSING, kind: 'CLOSING', persona });
    return out;
  }
}

/** The adversary's reply to a declaration, grounded in the player's record of keeping their word. */
function responseTo(declared: Claim, mem: BehaviourMemory): { text: string; evidence: number[] } | null {
  const h = mem.honesty;
  if (declared === 'CLAIM_DOWN') {
    const broke = h.brokeDown[h.brokeDown.length - 1];
    if (broke) return { text: RESPONSE.downBroken(broke), evidence: [broke] };
    if (h.keptDown.length) return { text: RESPONSE.downKept, evidence: h.keptDown };
    return { text: RESPONSE.downFirst, evidence: [] };
  }
  if (declared === 'CLAIM_REAL') {
    const fake = h.bluffedReal[h.bluffedReal.length - 1];
    if (fake) return { text: RESPONSE.realBluffed(fake), evidence: [fake] };
    if (h.keptReal.length) return { text: RESPONSE.realKept, evidence: h.keptReal };
    return { text: RESPONSE.realFirst, evidence: [] };
  }
  const last = mem.rounds;
  if (last > 0 && (h.saidDown.includes(last) || h.saidReal.includes(last))) return { text: RESPONSE.silentAfterWords, evidence: [last] };
  return null;
}

/** Independent RNG stream for the persona pre-pass so it does not perturb the main stream. */
function forkRng(rng: Rng, salt = 0x5bd1e995): Rng {
  const Ctor = rng.constructor as new (seed: number) => Rng;
  return new Ctor(rng.state ^ salt);
}

/** Helper for tests / evaluation. */
export function intentOf(claim: Claim): string {
  return claim === 'CLAIM_DOWN' ? 'reassure' : claim === 'CLAIM_REAL' ? 'threaten' : 'observe';
}
