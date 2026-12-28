/**
 * Accessibility settings for HEAT, kept between visits.
 *
 * - volume: one master level for music, effects and the voice
 * - calmLights: photosensitivity. Police bars blink slowly (1.5 Hz instead of
 *   8 Hz), and lightning and impact flashes are off. Thunder still plays.
 * - calmMotion: no camera shake, speed blur, speed lines, field-of-view kick or
 *   film grain
 * - speed: the whole game runs slower (cars, police, timers), for slower
 *   reactions or one-handed play
 * - text: HUD and menu text size
 *
 * If the system asks for reduced motion, the calm options start on.
 */
/** actions that can be rebound, and the key the game logic listens for */
export const ACTIONS = ['left', 'right', 'up', 'down', 'drift', 'nitro', 'ghost', 'reset', 'mute'] as const;
export type Action = (typeof ACTIONS)[number];
export const CANON: Record<Action, string> = { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', drift: 'Space', nitro: 'ShiftLeft', ghost: 'KeyE', reset: 'KeyR', mute: 'KeyM' };
export const ACTION_NAME: Record<Action, string> = { left: 'Steer left', right: 'Steer right', up: 'Throttle', down: 'Brake / reverse', drift: 'Drift', nitro: 'Nitro · full bar: shockwave', ghost: 'Ghost (once a bank)', reset: 'Reset car', mute: 'Mute' };
/** never rebindable: menus, pause and the exit bet always work */
export const RESERVED = new Set(['Escape', 'Enter', 'NumpadEnter', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyP', 'KeyO', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'ShiftRight']);

export function keyLabel(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  const named: Record<string, string> = { Space: 'SPACE', ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT', ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL', AltLeft: 'L-ALT', AltRight: 'R-ALT', CapsLock: 'CAPS', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\' };
  return named[code] ?? code.replace(/^Numpad/, 'NUM ').toUpperCase();
}

/**
 * Physical key to the key the game logic expects. A bound key becomes its
 * action's default; a default key whose action moved elsewhere does nothing;
 * everything else passes through. null means swallow.
 */
export function mapKey(code: string, binds: Record<Action, string>): string | null {
  if (RESERVED.has(code)) return code;
  for (const a of ACTIONS) if (binds[a] === code) return CANON[a];
  for (const a of ACTIONS) if (CANON[a] === code) return null;
  return code;
}

/** Bind a key to an action; if another action had it, the two swap. */
export function bindKey(binds: Record<Action, string>, action: Action, code: string): Record<Action, string> {
  const next = { ...binds };
  const other = ACTIONS.find((a) => a !== action && next[a] === code);
  if (other) next[other] = next[action];
  next[action] = code;
  return next;
}

export interface Access {
  binds: Record<Action, string>;
  volume: number;
  /** music, effects and the police radio voice, each 0..1 under the main volume */
  music: number;
  effects: number;
  voice: number;
  /** a soft ping, panned toward where to drive: the bank, then the nearest open exit */
  guide: boolean;
  /** high contrast: the city greys out, police, roadblocks and the goal get bold markers */
  contrast: boolean;
  /** the car drives itself forward; you only steer (brake still works) */
  autoGas: boolean;
  calmLights: boolean;
  calmMotion: boolean;
  speed: number;
  text: number;
}

const KEY = 'deadhand.access.v1';
export const SPEEDS = [1, 0.85, 0.7, 0.55] as const;
export const TEXTS = [1, 1.2, 1.4] as const;

export function defaultAccess(reduceMotion: boolean): Access {
  return { binds: { ...CANON }, volume: 0.8, music: 1, effects: 1, voice: 1, guide: false, contrast: false, autoGas: false, calmLights: reduceMotion, calmMotion: reduceMotion, speed: 1, text: 1 };
}

/** a saved 0..1 level, rounded to tenths; anything else falls back */
function level(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(0, Math.min(1, v)) * 10) / 10 : fallback;
}

/** one step of a 0..1 level, in tenths */
export function stepLevel(v: number, dir: number): number {
  return Math.round(Math.max(0, Math.min(1, v + dir * 0.1)) * 10) / 10;
}

export function loadAccess(): Access {
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const base = defaultAccess(reduce);
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Access> | null;
    if (!v || typeof v !== 'object') return base;
    const binds = { ...CANON };
    if (v.binds && typeof v.binds === 'object') for (const a of ACTIONS) if (typeof (v.binds as Record<string, unknown>)[a] === 'string') binds[a] = (v.binds as Record<string, string>)[a]!;
    return {
      binds,
      volume: level(v.volume, base.volume),
      music: level(v.music, 1),
      effects: level(v.effects, 1),
      voice: level(v.voice, 1),
      guide: typeof v.guide === 'boolean' ? v.guide : false,
      contrast: typeof v.contrast === 'boolean' ? v.contrast : false,
      autoGas: typeof v.autoGas === 'boolean' ? v.autoGas : false,
      calmLights: typeof v.calmLights === 'boolean' ? v.calmLights : base.calmLights,
      calmMotion: typeof v.calmMotion === 'boolean' ? v.calmMotion : base.calmMotion,
      speed: (SPEEDS as readonly number[]).includes(v.speed as number) ? (v.speed as number) : 1,
      text: (TEXTS as readonly number[]).includes(v.text as number) ? (v.text as number) : 1,
    };
  } catch {
    return base;
  }
}

export function saveAccess(a: Access) {
  try {
    localStorage.setItem(KEY, JSON.stringify(a));
  } catch {
    /* private mode: settings last for this visit */
  }
}

/** next value in a list, wrapping; dir -1 goes back */
export function cycle<T>(list: readonly T[], now: T, dir = 1): T {
  const i = list.indexOf(now);
  return list[(i + dir + list.length) % list.length]!;
}

/** Gamepad buttons (standard mapping) to the keys the game already understands. */
export function padKey(button: number, inMenu: boolean): string | null {
  switch (button) {
    case 0: return inMenu ? 'Enter' : 'Space'; // A: confirm / handbrake drift
    case 1: return inMenu ? 'Escape' : 'KeyR'; // B: back / reset
    case 2: return 'ShiftLeft'; // X: nitro
    case 5: return 'ShiftLeft'; // RB: nitro
    case 3: return 'KeyE'; // Y: ghost
    case 9: return 'Escape'; // Start: pause
    case 12: return inMenu ? 'ArrowUp' : 'Digit1';
    case 15: return inMenu ? 'ArrowRight' : 'Digit2';
    case 13: return inMenu ? 'ArrowDown' : 'Digit3';
    case 14: return inMenu ? 'ArrowLeft' : 'Digit4';
    default: return null;
  }
}
