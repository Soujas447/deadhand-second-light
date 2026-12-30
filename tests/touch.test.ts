import { describe, expect, it } from 'vitest';
import { steerAt, steerValue } from '../src/heat/touch';

describe('heat touch steering', () => {
  it('left side steers left, right side right, the middle is straight', () => {
    expect(steerAt(0.05)).toBe('ArrowLeft');
    expect(steerAt(0.39)).toBe('ArrowLeft');
    expect(steerAt(0.5)).toBeNull();
    expect(steerAt(0.61)).toBe('ArrowRight');
    expect(steerAt(1.2)).toBe('ArrowRight'); // a finger that slid off the pad keeps steering
    expect(steerAt(-0.3)).toBe('ArrowLeft');
  });
});

describe('analog touch steering', () => {
  it('is straight in the middle, full lock at the edges, smooth and symmetric between', () => {
    expect(steerValue(0.5)).toBe(0);
    expect(steerValue(0.53)).toBe(0);
    expect(steerValue(0)).toBe(1);
    expect(steerValue(1)).toBe(-1);
    expect(steerValue(-3)).toBe(1);
    let last = 0;
    for (let x = 0.45; x >= 0; x -= 0.05) {
      const v = steerValue(x);
      expect(v).toBeGreaterThanOrEqual(last);
      expect(steerValue(1 - x)).toBeCloseTo(-v);
      last = v;
    }
    expect(steerValue(0.35)).toBeGreaterThan(0);
    expect(steerValue(0.35)).toBeLessThan(0.5);
  });
});
