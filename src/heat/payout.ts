/**
 * The money rules of one escape, in one place and without side effects.
 * heat.ts feeds in what happened; the result screen, the voice and the stats read the answer.
 */
import type { Exit } from './city';

/** Calling your exit pays x2 where the police gave it under 35%, x1.5 where they expected it. */
export const callMult = (prior: number) => (prior < 0.35 ? 2 : 1.5);

/** An exit the police gave under 20% is a surprise, once they have seen you escape twice. */
export const SURPRISE_BELOW = 0.2;
export const SURPRISE_X = 1.5;
/** A call is a real bet: escape by another exit and you lose a quarter of the bag. */
export const MISS_X = 0.75;

export interface EscapeInput {
  exit: Exit;
  /** the sealed prediction: the chance it gave each exit before you moved */
  prior: readonly number[];
  /** escapes in its file before this one */
  getaways: number;
  /** exits it sent cars to during the chase */
  sent: readonly Exit[];
  /** the bait multiplier (crew can raise it) */
  bait: number;
  /** the exit you called, or -1 */
  called: Exit | -1;
  bag: number;
}

export interface EscapePay {
  outsmart: boolean;
  baited: boolean;
  calledIt: boolean;
  /** you called one exit and left by another */
  missed: boolean;
  /** the call multiplier that applied, or 1 */
  callX: number;
  mult: number;
  payout: number;
}

export function escapePay(i: EscapeInput): EscapePay {
  const p = i.prior[i.exit] ?? 0.25;
  const outsmart = p < SURPRISE_BELOW && i.getaways >= 2;
  const baited = i.sent.length > 0 && !i.sent.includes(i.exit);
  const calledIt = i.called === i.exit;
  const missed = i.called !== -1 && !calledIt;
  const callX = calledIt ? callMult(p) : missed ? MISS_X : 1;
  const mult = (outsmart ? SURPRISE_X : 1) * (baited ? i.bait : 1) * callX;
  return { outsmart, baited, calledIt, missed, callX, mult, payout: Math.round(i.bag * mult) };
}
