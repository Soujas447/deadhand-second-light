import { EXIT_NAMES, type Exit } from './city';

/**
 * DEADHAND speaks. The police AI is a character you can hear thinking: calm and
 * sure of itself while it is right, rattled when you fool it. Every line is a
 * fixed string so the whole set can be pre-rendered with ElevenLabs
 * (npm run voice:render -- --heat --yes) into public/voice/heat/.
 * If a recording is missing, the line still shows as text.
 */
const nice = (e: Exit) => EXIT_NAMES[e][0] + EXIT_NAMES[e].slice(1).toLowerCase();
const per = (f: (x: string) => string) => [0, 1, 2, 3].map((e) => f(nice(e as Exit))) as [string, string, string, string];

export const RADIO = {
  newDriver: 'New driver. No file on you. I will learn how you run.',
  returning: 'You are back. I remember how you run.',
  /** alarm, with a confident guess */
  alarm: per((x) => `Alarm. My projection: the ${x}. Roadblock placed.`),
  alarmNoFile: 'Alarm. I do not know you yet. My roadblocks are a guess.',
  alarmUnsure: 'Alarm. You are hard to read. My roadblocks are a guess.',
  /** live read: a car sent to cut you off */
  sent: per((x) => `You are heading for the ${x}. Sending a car to cut you off.`),
  /** you faked them out */
  bit: per((x) => `Not the ${x}... Recalculating. All units, turn around!`),
  heat: ['More units joining the chase.', 'You stayed too long. More units.', 'Every unit in the city. Now.'],
  ghost: 'Signal lost. Where did it go?',
  /** line of sight */
  lostVisual: 'Lost visual. Projecting your route.',
  spotted: 'Visual reacquired. All units, converge.',
  gone: per((x) => `Suspect lost. Units to the ${x}. That is where you will go.`),
  copDown: 'Unit down.',
  escPredicted: 'Predicted. Next time I will be waiting there.',
  escSurprise: 'That exit was under twenty percent. Noted.',
  escBaited: 'You lied to me. I will not fall for it twice.',
  escGeneric: 'Another escape in your file. I am learning you.',
  busted: 'Driver stopped. Bag recovered.',
  wrecked: 'Vehicle destroyed. Case closed.',
  clean: 'Five banks. I never caught you. Your file stays open.',
  /** habit taunts at the start of a job, only when the evidence is strong */
  habitExit: per((x) => `You always run for the ${x}.`),
  habitNearest: 'You always take the nearest exit.',
  habitRepeat: 'You repeat your last escape. I know.',
  habitBluff: 'You fake one way and run the other. I have seen it.',
  /** the bluff read: it thinks the exit you are heading for is a fake */
  readBluff: per((x) => `That run at the ${x} is a fake. I have seen it before.`),
  /** its mood across a night: it read you on every escape so far (2, 3, 4 in a row) */
  smug: ['Two for two. You are easy tonight.', 'Three for three. I know this route better than you do.', 'Four out of four. You are not even trying.'],
  /** it has not read you once tonight */
  rattled: ['Two escapes and I have nothing. That will not last.', 'Three banks and I still cannot read you. Rewriting your file.', 'Four escapes. Nothing. Who taught you to drive like this?'],
  lastBank: 'Last bank of the night. Everything I learned is waiting for you.',
  /** you went straight where you looked, and it had bet on a bluff */
  /** THE MIRROR: it drives as you, you hunt it */
  mirrorIn: 'Tonight I drive. I will run the way you run. Stop me, if you know yourself.',
  mirrorCaught: 'You arrested your own habit. I have lost that part of you.',
  mirrorOut: 'I got away as you. I know you better than you do.',
  /** THE CROWD: every getaway you drove is on the road at once */
  crowdIn: 'Every you I have on file is on the road tonight. One of them is real. I will find it.',
  crowdWrong: 'Wrong one. That was only a memory of you.',
  crowdFound: 'There. That one does not drive like you. So that one is you.',
  crowdLight: 'Light on them. Only the real one will flinch.',
  crowdFlinch: 'It flinched. A memory does not flinch.',
  crowdOut: 'Which one got away? Which one was it?',
  escDoubleBluff: 'You went where you were looking. I expected a lie.',
} as const;

/** Every line, for the renderer and for preloading. */
export function allRadioLines(): string[] {
  const out: string[] = [];
  for (const v of Object.values(RADIO)) out.push(...(Array.isArray(v) ? v : [v as string]));
  return [...new Set(out)];
}
