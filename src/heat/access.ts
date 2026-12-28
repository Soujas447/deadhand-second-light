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
export interface Access {
  volume: number;
  calmLights: boolean;
  calmMotion: boolean;
  speed: number;
  text: number;
}

const KEY = 'deadhand.access.v1';
export const SPEEDS = [1, 0.85, 0.7, 0.55] as const;
export const TEXTS = [1, 1.2, 1.4] as const;

export function defaultAccess(reduceMotion: boolean): Access {
  return { volume: 0.8, calmLights: reduceMotion, calmMotion: reduceMotion, speed: 1, text: 1 };
}

export function loadAccess(): Access {
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const base = defaultAccess(reduce);
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Access> | null;
    if (!v || typeof v !== 'object') return base;
    return {
      volume: typeof v.volume === 'number' ? Math.max(0, Math.min(1, v.volume)) : base.volume,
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
