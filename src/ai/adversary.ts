import { seal } from '../engine/commit';
import type { Rng } from '../engine/rng';
import type { GameState, Move, RoundRecord } from '../engine/types';
import type { Belief } from './beliefs';
import { buildMemory, type BehaviourMemory } from './memory';
import { deriveObservations, selectObservation, type Observation } from './observations';
import { evolvePersona } from './persona';
import { CLAIM_LINES, CLOSING, FINAL_ROUND_OPENER, INTRO_FIRST, INTRO_RETURNING, OBS, RESPONSE, VERDICT_LINES, aftermathLines, playerLedger, trustLedger } from './phrases';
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
}

export interface PreparedRound {
  move: Move;
  nonce: string;
  hash: string;
  transmission: Line[];
  trace: RoundTrace;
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

  constructor(
    readonly profile: Profile,
    private readonly rng: Rng,
    private readonly config: StrategyConfig = { adaptive: true },
  ) {}

  memory(state: GameState): BehaviourMemory {
    return buildMemory(state.history, this.claims, this.profile, this.declarations);
  }

  introLines(): Line[] {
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
    };
    this.traces.push(trace);
    return { move: d.move, nonce, hash, transmission, trace };
  }

  aftermath(record: RoundRecord): Line[] {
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
function forkRng(rng: Rng): Rng {
  const Ctor = rng.constructor as new (seed: number) => Rng;
  return new Ctor(rng.state ^ 0x5bd1e995);
}

/** Helper for tests / evaluation. */
export function intentOf(claim: Claim): string {
  return claim === 'CLAIM_DOWN' ? 'reassure' : claim === 'CLAIM_REAL' ? 'threaten' : 'observe';
}
