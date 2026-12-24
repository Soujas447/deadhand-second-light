import type { Move, RoundRecord } from '../engine/types';
import { MOVES } from '../engine/types';
import type { Claim, ClaimRecord, DeclarationRecord, Dist, Profile } from './types';

/**
 * Probabilistic belief model of the player's next move.
 *
 * Six competing hypotheses about *how* the player decides, each a Dirichlet
 * posterior over {E,S,D}:
 *   - marginal   : "they have a preferred move"         (recency-weighted counts)
 *   - reactive   : "they respond to what I did last"    (conditioned on adversary's previous move)
 *   - habit      : "they repeat or alternate themselves" (conditioned on own previous move)
 *   - words      : "they respond to what I say"          (conditioned on adversary's claim this round)
 *   - declared   : "they do (or don't do) what they say"  (conditioned on the player's own declaration;
 *                  starts from naive trust, so it must *earn* any suspicion)
 *   - timing     : "they play by the clock"               (what they did in this same round number in
 *                  past encounters: the player who always fires at the end)
 *
 * Hypotheses are combined by Bayesian model averaging: each model's weight is
 * proportional to (tempered) likelihood of the player's actual past moves under
 * that model's *out-of-sample* predictions. So a model gains influence only by
 * having predicted the player correctly before seeing the answer.
 */
export type ModelId = 'marginal' | 'reactive' | 'habit' | 'words' | 'declared' | 'timing';
export const MODEL_IDS: readonly ModelId[] = ['marginal', 'reactive', 'habit', 'words', 'declared', 'timing'];

export interface Belief {
  p: Dist;
  /** Approx. 1-sigma uncertainty per move (from Dirichlet concentration). */
  sd: Dist;
  /** 0..1; low when few observations or near-uniform prediction. */
  confidence: number;
  entropy: number; // normalised 0..1
  weights: Record<ModelId, number>;
  components: Record<ModelId, Dist>;
  /** Given the player threatens, probability it is a bluff (S vs E). */
  bluffProb: number;
  /** Fraction of out-of-sample predictions whose argmax matched the player. */
  accuracy: number | null;
  /** Number of observed rounds. */
  n: number;
}

const DECAY = 0.85;
const TEMPER = 0.8;

interface Ctx {
  prevAdv: Move | null;
  prevSelf: Move | null;
  claim: Claim;
  declared: Claim;
  /** Round number being predicted (1..5). */
  round: number;
}

export function priorAlpha(profile: Profile): Dist {
  const base: Dist = { E: 0.5, S: 0.5, D: 0.5 };
  const total = profile.moveCounts.E + profile.moveCounts.S + profile.moveCounts.D;
  if (total > 0 && profile.encounters > 0) {
    const strength = Math.min(profile.encounters, 3) * 0.7;
    for (const m of MOVES) base[m] += (profile.moveCounts[m] / total) * strength * 3;
  }
  return base;
}

function normalise(a: Dist): Dist {
  const s = a.E + a.S + a.D;
  return s > 0 ? { E: a.E / s, S: a.S / s, D: a.D / s } : { E: 1 / 3, S: 1 / 3, D: 1 / 3 };
}

function alphaFor(model: ModelId, ctx: Ctx, data: readonly RoundRecord[], claims: readonly ClaimRecord[], prior: Dist, decls: readonly DeclarationRecord[] = [], profile?: Profile): Dist {
  const a: Dist = { ...prior };
  if (model === 'timing') {
    // Only past encounters inform it: within one match each round number happens once.
    for (const m of MOVES) a[m] = prior[m] * 0.6;
    const slot = profile?.roundMoves?.[ctx.round - 1];
    if (slot) for (const m of MOVES) a[m] += slot[m] * 1.5;
    return a;
  }
  if (model === 'marginal') {
    data.forEach((r, i) => {
      a[r.player] += Math.pow(DECAY, data.length - 1 - i);
    });
    return a;
  }
  // Conditional models use a softer prior so evidence dominates quickly.
  for (const m of MOVES) a[m] = prior[m] * 0.6;
  if (model === 'declared') {
    // Naive trust: someone who says "I will stand down" probably will, until shown otherwise.
    if (ctx.declared === 'CLAIM_DOWN') a.D += 1.5;
    if (ctx.declared === 'CLAIM_REAL') a.E += 1.0;
  }
  if (model === 'reactive' && ctx.prevAdv && profile?.reactMoves) {
    // Across encounters too: what they did right after this move of mine, in past matches.
    const past = profile.reactMoves[ctx.prevAdv];
    for (const m of MOVES) a[m] += past[m];
  }
  for (let j = 0; j < data.length; j++) {
    const r = data[j]!;
    let match = false;
    if (model === 'reactive') match = j > 0 && ctx.prevAdv !== null && data[j - 1]!.adversary === ctx.prevAdv;
    else if (model === 'habit') match = j > 0 && ctx.prevSelf !== null && data[j - 1]!.player === ctx.prevSelf;
    else if (model === 'words') match = (claims.find((c) => c.round === r.round)?.claim ?? 'NONE') === ctx.claim;
    else if (model === 'declared') match = (decls.find((d) => d.round === r.round)?.claim ?? 'NONE') === ctx.declared;
    if (match) a[r.player] += 1;
  }
  return a;
}

function ctxAt(history: readonly RoundRecord[], j: number, claim: Claim, declared: Claim): Ctx {
  return {
    prevAdv: j > 0 ? history[j - 1]!.adversary : null,
    prevSelf: j > 0 ? history[j - 1]!.player : null,
    claim,
    declared,
    round: j + 1,
  };
}

export interface BeliefInput {
  history: readonly RoundRecord[];
  claims: readonly ClaimRecord[];
  profile: Profile;
  /** The claim the adversary is considering making this round. */
  claim: Claim;
  playerWarheads: number;
  /** The player's past declarations, and what they declared this round. */
  declarations?: readonly DeclarationRecord[];
  declared?: Claim;
}

export function computeBelief(input: BeliefInput): Belief {
  const { history, claims, profile } = input;
  const decls = input.declarations ?? [];
  const prior = priorAlpha(profile);
  const logW: Record<ModelId, number> = { marginal: 0, reactive: 0, habit: 0, words: 0, declared: 0, timing: 0 };
  let correct = 0;
  let scored = 0;

  // Out-of-sample scoring: predict round j from rounds < j.
  for (let j = 1; j < history.length; j++) {
    const data = history.slice(0, j);
    const claimJ = claims.find((c) => c.round === history[j]!.round)?.claim ?? 'NONE';
    const declJ = decls.find((d) => d.round === history[j]!.round)?.claim ?? 'NONE';
    const ctx = ctxAt(history, j, claimJ, declJ);
    const actual = history[j]!.player;
    const mix: Dist = { E: 0, S: 0, D: 0 };
    const w = softmaxWeights(logW);
    for (const id of MODEL_IDS) {
      const pk = normalise(alphaFor(id, ctx, data, claims, prior, decls, profile));
      logW[id] += TEMPER * Math.log(Math.max(1e-6, pk[actual]));
      for (const m of MOVES) mix[m] += w[id] * pk[m];
    }
    scored++;
    if (argmax(mix) === actual) correct++;
  }

  const ctx = ctxAt(history, history.length, input.claim, input.declared ?? 'NONE');
  const weights = softmaxWeights(logW);
  const components = {} as Record<ModelId, Dist>;
  const p: Dist = { E: 0, S: 0, D: 0 };
  let concentration = 0;
  for (const id of MODEL_IDS) {
    const alpha = alphaFor(id, ctx, history, claims, prior, decls, profile);
    const pk = normalise(alpha);
    components[id] = pk;
    concentration += weights[id] * (alpha.E + alpha.S + alpha.D);
    for (const m of MOVES) p[m] += weights[id] * pk[m];
  }
  // Hard constraint from public inventory.
  if (input.playerWarheads <= 0) p.E = 0;
  const pn = normalise(p);
  const sd: Dist = { E: 0, S: 0, D: 0 };
  for (const m of MOVES) sd[m] = Math.sqrt((pn[m] * (1 - pn[m])) / (concentration + 1));

  const entropy = -MOVES.reduce((s, m) => s + (pn[m] > 0 ? pn[m] * Math.log(pn[m]) : 0), 0) / Math.log(3);
  const n = history.length;
  // Confidence = how much evidence x (sharpness of prediction + demonstrated out-of-sample accuracy).
  const evidence = 1 - 1 / (1 + n * 0.6);
  const accuracy = scored ? correct / scored : 1 / 3;
  const confidence = Math.max(0, Math.min(1, evidence * (0.5 * (1 - entropy) + 0.5 * accuracy)));
  const threat = pn.E + pn.S;
  return {
    p: pn,
    sd,
    confidence,
    entropy,
    weights,
    components,
    bluffProb: threat > 1e-9 ? pn.S / threat : 0.5,
    accuracy: scored ? correct / scored : null,
    n,
  };
}

function softmaxWeights(logW: Record<ModelId, number>): Record<ModelId, number> {
  const max = Math.max(...MODEL_IDS.map((k) => logW[k]));
  const e = MODEL_IDS.map((k) => Math.exp(logW[k] - max));
  const s = e.reduce((a, b) => a + b, 0);
  const out = {} as Record<ModelId, number>;
  MODEL_IDS.forEach((k, i) => (out[k] = e[i]! / s));
  return out;
}

export function argmax(d: Dist): Move {
  return MOVES.reduce((best, m) => (d[m] > d[best] ? m : best), 'D' as Move);
}

/**
 * "If I play `mine` now, what will they do next round?": the reactive hypothesis alone, from this
 * match and past ones. Used for the adversary's one-move lookahead.
 */
export function reactiveNext(mine: Move, history: readonly RoundRecord[], profile: Profile): Dist {
  const ctx: Ctx = { prevAdv: mine, prevSelf: null, claim: 'NONE', declared: 'NONE', round: history.length + 2 };
  return normalise(alphaFor('reactive', ctx, history, [], priorAlpha(profile), [], profile));
}
