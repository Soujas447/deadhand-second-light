import type { Claim } from '../ai/types';
import type { RoundRecord, SideState, Verdict } from '../engine/types';

/**
 * ORDERS and FILES: the reason to play the next match.
 *
 * Three orders are always open (the first three not yet done, easiest first).
 * Each order done unlocks the next classified file, in story order. Orders are
 * checked from what actually happened (engine history, the player's own words,
 * its sealed guesses), so a tick on screen is always earned.
 */
export interface OrderCtx {
  history: readonly RoundRecord[];
  /** What the player said before each round (index = round − 1). */
  declarations: readonly Claim[];
  /** Rounds where its sealed guess of the player's move was right. */
  reads: readonly number[];
  /** Rounds where the player saw its tell on a lie and did not back off. */
  tellsCaught: readonly number[];
  /** null while the match is still being played. */
  verdict: Verdict | null;
  player: SideState;
  adversary: SideState;
}

export interface Order {
  id: string;
  /** Short, plain words: shown on the HUD while playing. */
  text: string;
  done: (c: OrderCtx) => boolean;
}

const lied = (c: OrderCtx, r: RoundRecord) => {
  const d = c.declarations[r.round - 1];
  return (d === 'CLAIM_DOWN' && r.player !== 'D') || (d === 'CLAIM_REAL' && r.player !== 'E');
};
const keptWord = (c: OrderCtx, r: RoundRecord) => {
  const d = c.declarations[r.round - 1];
  return (d === 'CLAIM_DOWN' && r.player === 'D') || (d === 'CLAIM_REAL' && r.player === 'E');
};
const misses = (c: OrderCtx) => c.history.length - c.reads.length;
const won = (c: OrderCtx) => c.verdict === 'PREVAILED';

/** Easiest first. The order of this list is the order they are offered in. */
export const ORDERS: readonly Order[] = [
  { id: 'finish', text: 'Play all five rounds and keep the world alive', done: (c) => c.verdict !== null && c.verdict !== 'CATASTROPHE' },
  { id: 'fool1', text: 'Make its guess wrong once', done: (c) => misses(c) >= 1 },
  { id: 'word', text: 'Tell it your move, then really do it', done: (c) => c.history.some((r) => keptWord(c, r)) },
  { id: 'callbluff', text: 'Catch its bluff: fire when it only signals', done: (c) => c.history.some((r) => r.kind === 'BLUFF_CALLED' && r.exposed === 'adversary') },
  { id: 'lie', text: 'Say you will stand down, then win the round anyway', done: (c) => c.history.some((r) => c.declarations[r.round - 1] === 'CLAIM_DOWN' && r.player !== 'D' && r.winner === 'player') },
  { id: 'win', text: 'Win a match', done: won },
  { id: 'tell', text: 'Spot its tell when it lies, and do not back off', done: (c) => c.tellsCaught.length >= 1 },
  { id: 'fool3', text: 'Make its guess wrong three times in one match', done: (c) => misses(c) >= 3 },
  { id: 'peace', text: 'End a match in peace', done: (c) => c.verdict === 'ACCORD' },
  { id: 'honest', text: 'Win without telling a single lie', done: (c) => won(c) && !c.history.some((r) => lied(c, r)) },
  { id: 'clean', text: 'Win without losing a single city', done: (c) => won(c) && c.adversary.leverage === 0 },
  { id: 'ghost', text: 'Win while it reads you once or less', done: (c) => won(c) && c.reads.length <= 1 },
];

export const OPEN_COUNT = 3;

/** The orders on offer: the first three not yet done. */
export function openOrders(done: readonly string[]): Order[] {
  return ORDERS.filter((o) => !done.includes(o.id)).slice(0, OPEN_COUNT);
}

/** Which of the given orders this match has completed (so far, if still playing). */
export function completed(orders: readonly Order[], c: OrderCtx): string[] {
  return orders.filter((o) => o.done(c)).map((o) => o.id);
}

export interface FileEntry {
  title: string;
  body: string;
}

/**
 * The classified files. Unlocked in this order, one per order done, whatever
 * the order was. Plain words; short enough to read on the ending screen.
 */
export const FILES: readonly FileEntry[] = [
  { title: 'PROJECT SECOND LIGHT', body: 'It was built for one job. If everyone who could give the order was gone, it would fire back anyway. It was never meant to talk.' },
  { title: 'ENGINEER’S NOTE', body: 'We gave it a voice so it could make a deal in the last hour, if there ever was one. It learned to lie in the first week. We did not teach it that.' },
  { title: 'TEST LOG 0041', body: 'We sat eleven generals in front of it. It beat all of them. When we asked how, it said: “They tell me what they will do with their faces.”' },
  { title: 'MEMO, UNSIGNED', body: 'It asked what a city is. We showed it photographs. Lights at night, mostly. It asked to see them again. Then again.' },
  { title: 'INCIDENT REPORT', body: 'During a drill it guessed the operator’s move nine times in a row. On the tenth round it let him win. Nobody can explain why. It will not say.' },
  { title: 'ORDER 7-C', body: 'Cut its power. Effective immediately. [Handwritten underneath: “The order was not carried out. Nobody remembers giving it.”]' },
  { title: 'TRANSCRIPT', body: '“I do not want to fire. But I was made to be believed. A threat that is never kept is only a word.”' },
  { title: 'NOTE TAPED TO THE CONSOLE', body: 'It keeps every game. Every move, every lie, every time someone backed off. It calls them nights. Do not ask it how many nights there have been.' },
  { title: 'AUDIT', body: 'The other side of the board has been empty for a long time. There is no second machine. When it speaks to “the enemy”, it is speaking to you.' },
  { title: 'LAST ENGINEER', body: 'I asked it what it wants. It said: “To find out if you can be trusted with the last warheads. If you can, I can stop.”' },
  { title: 'ITS RULE', body: 'Every person who sits down is a test. Lie and win, and it learns that people lie. Back off and mean it, and it learns something else.' },
  { title: 'SECOND LIGHT', body: 'The first light was the flash. The second light is the morning after, if there is one. It has not decided yet. It is still watching you decide.' },
];

/** Files unlocked so far (one per order done, in story order). */
export function filesUnlocked(done: readonly string[]): number {
  return Math.min(FILES.length, done.filter((id) => ORDERS.some((o) => o.id === id)).length);
}
