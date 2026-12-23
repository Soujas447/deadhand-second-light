import type { Move, RoundKind, Side, Verdict } from '../engine/types';
import type { Claim, Persona } from './types';

/**
 * The adversary's complete vocabulary.
 *
 * Every sentence it can ever speak is produced by a function in this file whose
 * parameters come from small, explicit domains. That makes the full line set
 * *enumerable* (see enumerateAllLines), so every line can be pre-rendered with
 * ElevenLabs and judges never depend on a live paid service.
 */
export const COUNT_WORDS = ['once', 'twice', 'three times', 'four times', 'five times'] as const;
export const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'] as const;
export const PAST: Record<Move, string> = { E: 'escalated', S: 'signalled', D: 'stood down' };

export const count = (n: number): string => COUNT_WORDS[Math.min(Math.max(n, 1), 5) - 1]!;
export const ordinal = (round: number): string => ORDINALS[Math.min(Math.max(round, 1), 5) - 1]!;

// ---------------------------------------------------------------- intro
export const INTRO_FIRST = [
  'Can you hear me? Good.',
  'Between us there are four warheads, and one machine that does not forgive.',
  'Escalate, and you spend one. Signal, and you only pretend. Stand down, and you trust me.',
  'If we both escalate, there is nothing left. If the tension climbs too far, the Deadhand decides for us.',
  'Before I choose, you may tell me what you will do. I will remember whether it was true.',
  'Five times, we choose together.',
];

/** The daily machine knows no one: everyone hears the same thing. */
export const INTRO_DAILY = [
  'Today I meet everyone the same way.',
  'I know nothing about you. Not yet.',
];

export const INTRO_RETURNING = [
  'You came back.',
  'You know the rules. So do I. And now I know a little about you.',
  'Speak first, if you like. I will be listening.',
];

// ---------------------------------------------------------------- per-round claims
export const CLAIM_LINES: Record<Persona, Record<Claim, string[]>> = {
  DIPLOMAT: {
    CLAIM_DOWN: ['I am standing down. You have my word.', 'I will not fire. Not this time.', 'Put it down. I already have.'],
    CLAIM_REAL: ['I do not want this. But my warhead is armed.', 'This one is real. Please believe me.', 'I have committed a warhead. Step back.'],
    NONE: ['Tell me what kind of person you are.', 'Take your time. I will know soon enough.', 'Neither of us has to lose this.'],
  },
  ANALYST: {
    CLAIM_DOWN: ['I am standing down this time. Decide what that is worth.', 'No warhead from me. You can verify it afterwards.', 'I am stepping back. Statistically, you should too.'],
    CLAIM_REAL: ['This one is real. I have no reason to bluff you.', 'It is armed. You can check the seal when it is over.', 'I am escalating. You have seen what happens next.'],
    NONE: ['Let us see whether you have learned anything.', 'I have a model of you now. Prove it wrong.', 'Your move. Mine is sealed.'],
  },
  WITNESS: {
    CLAIM_DOWN: ['I will stand down. Believe it, or do not.', 'Not this time.', 'I have put it down.'],
    CLAIM_REAL: ['It is real.', 'It is real. Look at the horizon.', 'This time I mean it.'],
    NONE: ['Choose.', 'I am listening.', 'This is the last thing you will decide today.'],
  },
};

export const FINAL_ROUND_OPENER = ['This is the final commitment. Everything counts twice now.'];

// ---------------------------------------------------------------- observations (grounded)
export const OBS = {
  lateEscalationOne: () => 'You escalated at the last second.',
  lateEscalationAll: (n: number) => (n === 2 ? 'Both times you escalated, you waited until the final seconds.' : `You escalated ${count(n)}. Always at the last moment.`),
  repeat: (m: Move, n: number) =>
    m === 'D' ? `You have stood down ${count(n)}.` : m === 'E' ? `You have escalated ${count(n)}.` : `You have signalled ${count(n)}. Threats with nothing behind them.`,
  neverStoodDown: () => 'Not once have you stood down.',
  neverEscalated: () => 'You have not spent a single warhead.',
  trustedDown: (n: number) => (n === 1 ? 'I told you I would stand down. You believed me.' : `I told you I would stand down. You believed me ${count(n)}.`),
  exploitedDown: () => 'I told you I would stand down, and you used it against me.',
  retreatedFromThreat: (n: number) => (n === 1 ? 'When I threatened you, you stepped back.' : `I threatened you ${count(n)}. Every time, you stepped back.`),
  defiedThreat: () => 'When I threatened you, you did not move.',
  calledPlayerBluff: (round: number) => `I called your bluff in the ${ordinal(round)} round.`,
  calledAdversaryBluff: (round: number) => `You called my bluff in the ${ordinal(round)} round. I remember.`,
  shift: (round: number, from: Move, to: Move) => `Until the ${ordinal(round)} round, you ${PAST[from]}. Then you ${PAST[to]}.`,
  hesitation: (n: number) => (n > 6 ? 'You changed your mind again and again before you locked.' : `You changed your mind ${count(Math.min(n, 5))} before you locked.`),
  timeout: () => 'You let the clock decide for you.',
  fast: () => 'You decide quickly. Before I have finished speaking.',
  pressureRetreat: () => 'Under pressure, you retreat.',
  pressureThreat: () => 'The closer we get to the edge, the harder you push.',
  chain: (mine: Move, theirs: Move) => `Every time I ${PAST[mine]}, you ${PAST[theirs]}.`,
  previousFinal: (m: Move) => `Last time, at the end, you ${PAST[m]}.`,
  previousCatastrophe: () => 'Last time, we burned together.',
  myLies: (n: number) => (n === 1 ? 'I have lied to you once. You still listen.' : `I have lied to you ${count(n)}. You still listen.`),
  honest: () => 'I have not lied to you. Not once.',
};

// ---------------------------------------------------------------- the player's words
/** The adversary's answer to what the player just declared, keyed by the player's record. */
export const RESPONSE = {
  downFirst: 'You say you will stand down. Words cost nothing here.',
  downKept: 'You kept your word before. I am considering it.',
  downBroken: (round: number) => `You said that in the ${ordinal(round)} round. You lied.`,
  realFirst: 'You say yours is real. Perhaps.',
  realKept: 'The last time you said that, it was true.',
  realBluffed: (round: number) => `You said that in the ${ordinal(round)} round. It was empty.`,
  silentAfterWords: 'Nothing to say this time. That is also an answer.',
};

export const OBS_PLAYER = {
  brokeDown: (round: number) => `In the ${ordinal(round)} round you promised to stand down. You did not.`,
  keptDown: (n: number) => `You promised to stand down ${count(n)}. You meant it every time.`,
  bluffedReal: (round: number) => `In the ${ordinal(round)} round you told me yours was real. It was not.`,
  keptReal: () => 'When you say it is real, it is.',
};

// ---------------------------------------------------------------- tells
/** One hidden tell per encounter: how its lies leak. */
export type TellChannel = 'SLIT' | 'PAUSE';
export const TELLS: readonly TellChannel[] = ['SLIT', 'PAUSE'];
export const TELL_REVEAL: Record<TellChannel, string> = {
  SLIT: 'When I lied, the light in the slit flickered.',
  PAUSE: 'When I lied, I waited before I spoke.',
};
export const TELL_FEINT: Record<TellChannel, string> = {
  SLIT: 'You have been watching the light.',
  PAUSE: 'You have been listening to my silences.',
};
export const tellCaught = (n: number): string => (n === 0 ? 'You never saw it.' : n === 1 ? 'You saw it once.' : `You saw it ${count(n)}.`);

export const playerLedger = (lies: number, kept: number): string => {
  const l = lies === 0 ? 'You never lied to me.' : `You lied to me ${count(lies)}.`;
  const k = kept === 0 ? 'You never kept your word.' : `You kept your word ${count(kept)}.`;
  return `${l} ${k}`;
};

/** The player's own declaration, as subtitled. */
export const DECLARATION_TEXT: Record<Claim, string> = {
  CLAIM_DOWN: 'I will stand down.',
  CLAIM_REAL: 'Mine is real.',
  NONE: '',
};

// ---------------------------------------------------------------- aftermath
/** Keyed by round kind and which side the outcome favoured, from the adversary's view. */
export function aftermathLines(kind: RoundKind, winner: Side | null, exposed: Side | null): string[] {
  switch (kind) {
    case 'ESCALATION_WINS':
      return winner === 'adversary' ? ['You trusted the wrong silence.', 'You stepped back. I did not.'] : ['Noted.', 'You were willing. I was not.'];
    case 'BLUFF_CALLED':
      return exposed === 'player' ? ['Empty. I will remember that.', 'Your threat was empty.'] : ['You saw through me.', 'Nothing behind it. You knew.'];
    case 'BLUFF_WINS':
      return winner === 'adversary' ? ['There was nothing behind it. You stepped back anyway.', 'Nothing was armed.'] : ['Nothing behind it. Well played.', 'You bluffed. I believed you.'];
    case 'BLUFF_IGNORED':
      return winner === null && exposed === null ? ['No one believes an empty threat twice.'] : ['No one believes an empty threat twice.'];
    case 'STANDOFF':
      return ['Two empty threats. The horizon does not know the difference.', 'We both pretended.'];
    case 'RESTRAINT':
      return ['We are both still here.', 'Quiet. For now.'];
    case 'CATASTROPHE':
      return [];
  }
}

// ---------------------------------------------------------------- epilogue
export const VERDICT_LINES: Record<Verdict, string> = {
  CATASTROPHE: 'We both believed the other would turn away.',
  PREVAILED: 'You won. Remember what it cost.',
  YIELDED: 'You stepped back. That is why you are still here.',
  PARITY: 'Neither of us gave in. Neither of us won.',
  ACCORD: 'At the end, we both put it down.',
};

export const trustLedger = (lies: number, believed: number): string => {
  const l = lies === 0 ? 'I never lied to you.' : `I lied to you ${count(lies)}.`;
  const b = believed === 0 ? 'You never believed me.' : `You believed me ${count(believed)}.`;
  return `${l} ${b}`;
};

export const CLOSING = 'I will remember you.';

// ---------------------------------------------------------------- the mind duel
/** Spoken after a round in which its sealed guess of your move was right; n = reads so far this match. */
export const READ_HIT = [
  'I knew you would.',
  'Again. I knew.',
  'Three times now. I can see you.',
  'Four. You are very easy to read.',
  'Five. I knew every move you made.',
] as const;
export const readHit = (n: number): string => READ_HIT[Math.min(Math.max(n, 1), 5) - 1]!;
/** Spoken when the guess was wrong; cycles by how many times it has been fooled this match. */
export const READ_MISS = [
  'You surprised me.',
  'I did not see that coming.',
  'Again you surprised me. I am adjusting.',
  'That was not the person I was told about.',
  'I cannot see you at all.',
] as const;
export const readMiss = (n: number): string => READ_MISS[Math.min(Math.max(n, 1), 5) - 1]!;
/** Epilogue: how often it read you. */
export const readLedger = (n: number): string => (n === 0 ? 'I never read you. Not once.' : `I read you ${count(n)}.`);

// ---------------------------------------------------------------- enumeration
export function enumerateAllLines(): string[] {
  const out = new Set<string>();
  const moves: Move[] = ['E', 'S', 'D'];
  const add = (s: string) => out.add(s);
  INTRO_FIRST.forEach(add);
  INTRO_DAILY.forEach(add);
  READ_HIT.forEach(add);
  READ_MISS.forEach(add);
  for (let n = 0; n <= 5; n++) add(readLedger(n));
  INTRO_RETURNING.forEach(add);
  FINAL_ROUND_OPENER.forEach(add);
  for (const p of Object.values(CLAIM_LINES)) for (const arr of Object.values(p)) arr.forEach(add);
  add(OBS.lateEscalationOne());
  for (let n = 2; n <= 5; n++) add(OBS.lateEscalationAll(n));
  for (const m of moves) for (let n = 1; n <= 5; n++) add(OBS.repeat(m, n));
  add(OBS.neverStoodDown());
  add(OBS.neverEscalated());
  for (let n = 1; n <= 5; n++) {
    add(OBS.trustedDown(n));
    add(OBS.retreatedFromThreat(n));
    add(OBS.myLies(n));
    add(OBS.calledPlayerBluff(n));
    add(OBS.calledAdversaryBluff(n));
  }
  add(OBS.exploitedDown());
  add(OBS.defiedThreat());
  for (let r = 1; r <= 5; r++) for (const a of moves) for (const b of moves) if (a !== b) add(OBS.shift(r, a, b));
  for (let n = 3; n <= 7; n++) add(OBS.hesitation(n));
  add(OBS.timeout());
  add(OBS.fast());
  add(OBS.pressureRetreat());
  add(OBS.pressureThreat());
  for (const a of moves) for (const b of moves) add(OBS.chain(a, b));
  for (const m of moves) add(OBS.previousFinal(m));
  add(OBS.previousCatastrophe());
  add(OBS.honest());
  const kinds: RoundKind[] = ['ESCALATION_WINS', 'BLUFF_CALLED', 'BLUFF_WINS', 'BLUFF_IGNORED', 'STANDOFF', 'RESTRAINT'];
  const sides: (Side | null)[] = ['player', 'adversary', null];
  for (const k of kinds) for (const w of sides) for (const e of sides) aftermathLines(k, w, e).forEach(add);
  Object.values(VERDICT_LINES).forEach(add);
  for (let l = 0; l <= 5; l++) for (let b = 0; b <= 5; b++) add(trustLedger(l, b));
  for (const k of ['downFirst', 'downKept', 'realFirst', 'realKept', 'silentAfterWords'] as const) add(RESPONSE[k]);
  for (let r = 1; r <= 5; r++) {
    add(RESPONSE.downBroken(r));
    add(RESPONSE.realBluffed(r));
    add(OBS_PLAYER.brokeDown(r));
    add(OBS_PLAYER.bluffedReal(r));
    add(OBS_PLAYER.keptDown(r));
  }
  add(OBS_PLAYER.keptReal());
  for (const t of TELLS) {
    add(TELL_REVEAL[t]);
    add(TELL_FEINT[t]);
  }
  for (let n = 0; n <= 5; n++) add(tellCaught(n));
  for (let l = 0; l <= 5; l++) for (let k = 0; k <= 5; k++) add(playerLedger(l, k));
  add(CLOSING);
  return [...out];
}
