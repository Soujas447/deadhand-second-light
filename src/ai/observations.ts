import type { Move, RoundRecord } from '../engine/types';
import type { BehaviourMemory } from './memory';
import { OBS, OBS_PLAYER } from './phrases';
import type { Persona } from './types';

/**
 * A grounded observation: a sentence plus the exact rounds that support it.
 * Observations are only generated when the evidence condition holds, so the
 * adversary can never claim something the player did not do.
 */
export interface Observation {
  id: string;
  kind: string;
  text: string;
  evidence: number[]; // supporting round numbers (empty for cross-encounter facts)
  salience: number;
  personas: Persona[]; // which characters would say this
}

const ALL: Persona[] = ['DIPLOMAT', 'ANALYST', 'WITNESS'];
const LATE: Persona[] = ['ANALYST', 'WITNESS'];

export function deriveObservations(mem: BehaviourMemory, history: readonly RoundRecord[]): Observation[] {
  const out: Observation[] = [];
  const push = (o: Observation) => out.push(o);
  const n = mem.rounds;

  // Timing of escalation
  const escalations = history.filter((r) => r.player === 'E' && !r.timedOut);
  const lateE = escalations.filter((r) => mem.lateDecisions.includes(r.round));
  if (lateE.length >= 2 && lateE.length === escalations.length) {
    push({ id: `lateAll:${lateE.length}`, kind: 'LATE_ESCALATION', text: OBS.lateEscalationAll(lateE.length), evidence: lateE.map((r) => r.round), salience: 0.95, personas: LATE });
  } else if (lateE.length === 1) {
    push({ id: 'lateOne', kind: 'LATE_ESCALATION', text: OBS.lateEscalationOne(), evidence: [lateE[0]!.round], salience: 0.6, personas: LATE });
  }

  // Repetition
  for (const m of ['E', 'S', 'D'] as Move[]) {
    const c = mem.counts[m];
    if (c >= 2 && c / Math.max(1, n) >= 0.6) {
      push({ id: `repeat:${m}:${c}`, kind: 'REPEAT', text: OBS.repeat(m, c), evidence: history.filter((r) => r.player === m).map((r) => r.round), salience: 0.7 + 0.05 * c, personas: ALL });
    }
  }
  if (n >= 3 && mem.counts.D === 0) push({ id: 'neverD', kind: 'NEVER', text: OBS.neverStoodDown(), evidence: history.map((r) => r.round), salience: 0.8, personas: LATE });
  if (n >= 3 && mem.counts.E === 0) push({ id: 'neverE', kind: 'NEVER', text: OBS.neverEscalated(), evidence: history.map((r) => r.round), salience: 0.55, personas: LATE });

  // Trust in the adversary's words
  const t = mem.trust;
  if (t.trustedDown.length >= 1) push({ id: `trusted:${t.trustedDown.length}`, kind: 'TRUST', text: OBS.trustedDown(t.trustedDown.length), evidence: t.trustedDown, salience: 0.65 + 0.1 * t.trustedDown.length, personas: ALL });
  if (t.exploitedDown.length >= 1) push({ id: 'exploited', kind: 'TRUST', text: OBS.exploitedDown(), evidence: t.exploitedDown, salience: 0.85, personas: ALL });
  if (t.retreatedFromThreat.length >= 1) push({ id: `retreat:${t.retreatedFromThreat.length}`, kind: 'THREAT_RESPONSE', text: OBS.retreatedFromThreat(t.retreatedFromThreat.length), evidence: t.retreatedFromThreat, salience: 0.6 + 0.1 * t.retreatedFromThreat.length, personas: ALL });
  if (t.defiedThreat.length >= 2) push({ id: 'defied', kind: 'THREAT_RESPONSE', text: OBS.defiedThreat(), evidence: t.defiedThreat, salience: 0.7, personas: LATE });
  if (t.adversaryLies.length >= 1) push({ id: `lies:${t.adversaryLies.length}`, kind: 'SELF', text: OBS.myLies(t.adversaryLies.length), evidence: t.adversaryLies, salience: 0.75, personas: ['WITNESS'] });
  else if (t.claimedDown.length + t.claimedReal.length >= 2) push({ id: 'honest', kind: 'SELF', text: OBS.honest(), evidence: [...t.claimedDown, ...t.claimedReal], salience: 0.6, personas: ['WITNESS', 'ANALYST'] });

  // The player's own word
  const hon = mem.honesty;
  const lastBroke = hon.brokeDown[hon.brokeDown.length - 1];
  if (lastBroke) push({ id: `brokeDown:${lastBroke}`, kind: 'PLAYER_WORD', text: OBS_PLAYER.brokeDown(lastBroke), evidence: hon.brokeDown, salience: 0.98, personas: ALL });
  else if (hon.keptDown.length >= 2) push({ id: `keptDown:${hon.keptDown.length}`, kind: 'PLAYER_WORD', text: OBS_PLAYER.keptDown(hon.keptDown.length), evidence: hon.keptDown, salience: 0.78, personas: ALL });
  const lastFake = hon.bluffedReal[hon.bluffedReal.length - 1];
  if (lastFake) push({ id: `bluffedReal:${lastFake}`, kind: 'PLAYER_WORD', text: OBS_PLAYER.bluffedReal(lastFake), evidence: hon.bluffedReal, salience: 0.96, personas: ALL });
  else if (hon.keptReal.length >= 1) push({ id: 'keptReal', kind: 'PLAYER_WORD', text: OBS_PLAYER.keptReal(), evidence: hon.keptReal, salience: 0.7, personas: LATE });

  // Exposure
  const pe = mem.playerExposed[mem.playerExposed.length - 1];
  if (pe) push({ id: `calledP:${pe}`, kind: 'EXPOSURE', text: OBS.calledPlayerBluff(pe), evidence: [pe], salience: 0.8, personas: ALL });
  const ae = mem.adversaryExposed[mem.adversaryExposed.length - 1];
  if (ae) push({ id: `calledA:${ae}`, kind: 'EXPOSURE', text: OBS.calledAdversaryBluff(ae), evidence: [ae], salience: 0.85, personas: LATE });

  // Strategy change
  if (mem.strategyShift) {
    const s = mem.strategyShift;
    push({ id: `shift:${s.atRound}`, kind: 'SHIFT', text: OBS.shift(s.atRound, s.from, s.to), evidence: history.filter((r) => r.round >= s.atRound - 2).map((r) => r.round), salience: 0.95, personas: LATE });
  }

  // Decision style
  const maxHes = history.reduce<RoundRecord | null>((b, r) => (r.selectionChanges >= 3 && (!b || r.selectionChanges > b.selectionChanges) ? r : b), null);
  if (maxHes) push({ id: `hes:${maxHes.round}`, kind: 'HESITATION', text: OBS.hesitation(maxHes.selectionChanges), evidence: [maxHes.round], salience: 0.7, personas: ALL });
  if (mem.timeouts.length) push({ id: 'timeout', kind: 'TIMEOUT', text: OBS.timeout(), evidence: mem.timeouts, salience: 0.75, personas: ALL });
  if (mem.fastDecisions.length >= 2) push({ id: 'fast', kind: 'TIMING', text: OBS.fast(), evidence: mem.fastDecisions, salience: 0.55, personas: LATE });

  // Pressure
  const pr = mem.pressure;
  if (pr.retreatsUnderPressure.length >= 2 && pr.threatsUnderPressure.length === 0) push({ id: 'pressRetreat', kind: 'PRESSURE', text: OBS.pressureRetreat(), evidence: pr.retreatsUnderPressure, salience: 0.75, personas: LATE });
  if (pr.threatsUnderPressure.length >= 2 && pr.retreatsUnderPressure.length === 0) push({ id: 'pressThreat', kind: 'PRESSURE', text: OBS.pressureThreat(), evidence: pr.threatsUnderPressure, salience: 0.8, personas: LATE });

  // Reactive chains: every time adversary did X, player did Y next round (>= 2 instances, no exceptions)
  for (const mine of ['E', 'S', 'D'] as Move[]) {
    const follow = history.slice(1).filter((_r, i) => history[i]!.adversary === mine);
    if (follow.length >= 2 && follow.every((r) => r.player === follow[0]!.player)) {
      push({ id: `chain:${mine}:${follow[0]!.player}`, kind: 'CHAIN', text: OBS.chain(mine, follow[0]!.player), evidence: follow.map((r) => r.round), salience: 0.9, personas: LATE });
    }
  }

  // Cross-encounter memory
  const prof = mem.profile;
  if (prof.encounters >= 1) {
    if (prof.lastVerdict === 'CATASTROPHE') push({ id: 'prevCat', kind: 'PREVIOUS', text: OBS.previousCatastrophe(), evidence: [], salience: 0.7, personas: ALL });
    const lf = prof.finalMoves[prof.finalMoves.length - 1];
    if (lf) push({ id: `prevFinal:${lf}`, kind: 'PREVIOUS', text: OBS.previousFinal(lf), evidence: [], salience: 0.65, personas: ALL });
  }
  return out.sort((a, b) => b.salience - a.salience);
}

/** Pick the strongest unused observation this persona would voice. */
export function selectObservation(obs: Observation[], persona: Persona, used: ReadonlySet<string>, kindFilter?: (o: Observation) => boolean): Observation | null {
  const usedText = new Set([...used]);
  return obs.find((o) => o.personas.includes(persona) && !used.has(o.id) && !usedText.has(o.text) && (!kindFilter || kindFilter(o))) ?? null;
}
