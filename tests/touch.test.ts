import { describe, expect, it } from 'vitest';
import { steerAt } from '../src/heat/touch';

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
