import type { Rng } from '../engine/rng';
import { argmax, plan, predict, type Dist3, type Lane, type LaneMemory, type ShotPlan, type ShotRecord } from './brain';

/**
 * The rules of one arcade run, with no timing or drawing in them (the controller owns those).
 *
 * A run is a string of waves. In each wave you and the machine each have 9 cities and take turns:
 *   DEFEND  it fires down one of 3 lanes; you raise your one shield on a lane. The missile only
 *           swerves into its lane at the last moment and your shield takes longer than that to
 *           rise, so you cannot react: you read it. Before launch it glitches over a lane (a tell
 *           that is sometimes true, sometimes a fake).
 *   ATTACK  you fire down a lane before the timer runs out; it sealed its shield lane before you
 *           pressed anything (its guess of you).
 * A missile that gets through destroys a city. Empty its cities to clear the wave; lose all of
 * yours and the run ends. Each wave is faster and it plays colder. Score: +10 × combo for every
 * block and every hit (combo +1 per success in a row, up to ×5), +100 × wave for clearing a wave.
 */
export const CITIES = 9;
export const MAX_COMBO = 5;

export type Turn = 'DEFEND' | 'ATTACK';

export interface RunState {
  wave: number;
  you: number;
  it: number;
  score: number;
  combo: number;
  bestCombo: number;
  /** Your shields when it fired, and your missiles when you fired (block = the lane you chose). */
  defence: ShotRecord[];
  attack: ShotRecord[];
  /** Turns where its sealed guess matched the lane you picked. */
  reads: number;
  turns: number;
  turn: Turn;
  over: boolean;
}

export function newRun(): RunState {
  return { wave: 1, you: CITIES, it: CITIES, score: 0, combo: 0, bestCombo: 0, defence: [], attack: [], reads: 0, turns: 0, turn: 'DEFEND', over: false };
}

/** Missile fall time on defence (ms): starts at 1700, ×0.93 per wave, floor 650. */
export function fallMs(wave: number): number {
  return Math.max(650, 1700 * Math.pow(0.93, wave - 1));
}
/** Time you have to fire on attack (ms). */
export function attackWindowMs(wave: number): number {
  return Math.max(700, 1900 * Math.pow(0.92, wave - 1));
}
/** The swerve into its lane happens this long before impact; the shield needs longer to rise. */
export const SWERVE_MS = 260;
export const SHIELD_RISE_MS = 300;

/** How random its choices are: warm in wave 1, colder each wave and as it knows you. */
export function temperatureFor(wave: number, runs: number): number {
  return Math.max(0.06, 0.4 * Math.pow(0.8, wave - 1) - Math.min(0.1, runs * 0.02));
}

const ALL: Lane[] = [0, 1, 2];

/** Its plan when it fires at you. */
export function defencePlan(s: RunState, mem: LaneMemory, rng: Rng): ShotPlan {
  return plan(s.defence, mem.defence, ALL, rng, temperatureFor(s.wave, mem.runs));
}

/** Its shield when you fire: a lane sampled toward where it expects your missile. */
export function attackShield(s: RunState, mem: LaneMemory, rng: Rng): { shield: Lane; p: Dist3 } {
  const pred = predict(s.attack, mem.attack, 1, false);
  const t = temperatureFor(s.wave, mem.runs);
  const ws = pred.p.map((p) => Math.exp((p - Math.max(...pred.p)) / Math.max(0.02, t)));
  const shield = rng.pick(ws) as Lane;
  return { shield, p: pred.p };
}

export interface TurnResult {
  success: boolean;
  read: boolean;
  gained: number;
  waveCleared: boolean;
}

function success(s: RunState): number {
  s.combo = Math.min(MAX_COMBO, s.combo + 1);
  s.bestCombo = Math.max(s.bestCombo, s.combo);
  const g = 10 * s.combo;
  s.score += g;
  return g;
}

/** Resolve a defence turn. `block` = your shield lane, or null if none rose in time. */
export function resolveDefence(s: RunState, p: ShotPlan, block: Lane | null): TurnResult {
  s.defence.push({ target: p.target, tell: p.tell, block });
  s.turns++;
  const read = block !== null && p.guess === block;
  if (read) s.reads++;
  const ok = block === p.target;
  let gained = 0;
  if (ok) gained = success(s);
  else {
    s.combo = 0;
    s.you = Math.max(0, s.you - 1);
  }
  s.over = s.you === 0;
  s.turn = 'ATTACK';
  return { success: ok, read, gained, waveCleared: false };
}

/** Resolve an attack turn. `fire` = your lane, or null if you did not fire in time (a miss). */
export function resolveAttack(s: RunState, shield: Lane, fire: Lane | null): TurnResult {
  // Recorded so the brain learns where you fire: `block` holds your lane, `target` its shield.
  s.attack.push({ target: shield, tell: 1, block: fire });
  s.turns++;
  const read = fire !== null && shield === fire;
  if (read) s.reads++;
  const ok = fire !== null && fire !== shield;
  let gained = 0;
  let waveCleared = false;
  if (ok) {
    gained = success(s);
    s.it = Math.max(0, s.it - 1);
    if (s.it === 0) {
      waveCleared = true;
      const bonus = 100 * s.wave;
      s.score += bonus;
      gained += bonus;
      s.wave++;
      s.it = CITIES;
      s.you = Math.min(CITIES, s.you + 2); // a breather: two cities rebuilt
    }
  } else s.combo = 0;
  s.turn = 'DEFEND';
  return { success: ok, read, gained, waveCleared };
}

// ---------------------------------------------------------------- simulation
export interface BotView {
  turn: Turn;
  /** Its glitch lane (defence only). */
  tell: Lane;
  defence: readonly ShotRecord[];
  attack: readonly ShotRecord[];
  rng: Rng;
}
/** A scripted player: sees the glitch and its own past, never the target or its shield. */
export type LaneBot = (v: BotView) => Lane | null;

export function simulateRun(bot: LaneBot, mem: LaneMemory, rng: Rng, botRng: Rng, maxTurns = 400): RunState {
  const s = newRun();
  while (!s.over && s.turns < maxTurns) {
    if (s.turn === 'DEFEND') {
      const p = defencePlan(s, mem, rng);
      resolveDefence(s, p, bot({ turn: 'DEFEND', tell: p.tell, defence: s.defence, attack: s.attack, rng: botRng }));
    } else {
      const { shield } = attackShield(s, mem, rng);
      resolveAttack(s, shield, bot({ turn: 'ATTACK', tell: 1, defence: s.defence, attack: s.attack, rng: botRng }));
    }
  }
  return s;
}
export { argmax };
