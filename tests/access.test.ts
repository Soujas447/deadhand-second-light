import { describe, expect, it } from 'vitest';
import { bindKey, CANON, cycle, defaultAccess, keyLabel, mapKey, padKey, SPEEDS, stepLevel, TEXTS } from '../src/heat/access';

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
  it('remaps keys: the new key acts, the old one goes quiet, others pass through', () => {
    const binds = bindKey(CANON, 'nitro', 'KeyF');
    expect(mapKey('KeyF', binds)).toBe('ShiftLeft');
    expect(mapKey('ShiftLeft', binds)).toBeNull();
    expect(mapKey('KeyW', binds)).toBe('KeyW');
    expect(mapKey('Escape', binds)).toBe('Escape');
    expect(mapKey('KeyZ', binds)).toBe('KeyZ');
  });
  it('swaps two actions when a key is already taken', () => {
    const binds = bindKey(CANON, 'drift', 'KeyE');
    expect(binds.drift).toBe('KeyE');
    expect(binds.ghost).toBe('Space');
    expect(mapKey('KeyE', binds)).toBe('Space');
    expect(mapKey('Space', binds)).toBe('KeyE');
    expect(new Set(Object.values(binds)).size).toBe(Object.keys(binds).length);
  });
  it('names keys the way a player reads them', () => {
    expect(keyLabel('KeyF')).toBe('F');
    expect(keyLabel('ShiftLeft')).toBe('L-SHIFT');
    expect(keyLabel('Digit7')).toBe('7');
    expect(keyLabel('Numpad5')).toBe('NUM 5');
  });
  it('starts with every sound at full, the extra aids off', () => {
    expect(defaultAccess(false)).toMatchObject({ music: 1, effects: 1, voice: 1, guide: false, contrast: false, autoGas: false });
  });
  it('steps sound levels in tenths and stops at the ends', () => {
    expect(stepLevel(0.8, 1)).toBe(0.9);
    expect(stepLevel(1, 1)).toBe(1);
    expect(stepLevel(0.1, -1)).toBe(0);
    expect(stepLevel(0, -1)).toBe(0);
    expect(stepLevel(0.3, -1)).toBe(0.2);
  });
});
