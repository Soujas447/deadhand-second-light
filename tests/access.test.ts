import { describe, expect, it } from 'vitest';
import { cycle, defaultAccess, padKey, SPEEDS, TEXTS } from '../src/heat/access';

describe('heat accessibility', () => {
  it('starts calm when the system asks for reduced motion', () => {
    expect(defaultAccess(true)).toMatchObject({ calmLights: true, calmMotion: true, speed: 1, text: 1 });
    expect(defaultAccess(false)).toMatchObject({ calmLights: false, calmMotion: false });
  });
  it('cycles settings both ways and wraps', () => {
    expect(cycle(SPEEDS, 1, 1)).toBe(0.85);
    expect(cycle(SPEEDS, 1, -1)).toBe(0.55);
    expect(cycle(TEXTS, 1.4, 1)).toBe(1);
  });
  it('maps controller buttons to the keys the game knows, by context', () => {
    expect(padKey(0, true)).toBe('Enter');
    expect(padKey(0, false)).toBe('Space');
    expect(padKey(9, false)).toBe('Escape');
    expect(padKey(12, false)).toBe('Digit1');
    expect(padKey(12, true)).toBe('ArrowUp');
    expect(padKey(7, false)).toBeNull(); // triggers are analog, read directly
  });
});
