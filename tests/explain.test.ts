import { describe, expect, it } from 'vitest';
import { emptyMemory, explain, learn } from '../src/heat/brain';
import type { Exit } from '../src/heat/city';

describe('heat police brain explains itself', () => {
  it('says plainly when it has no file on you', () => {
    const e = explain(emptyMemory());
    expect(e.idea).toBe('NO FILE YET');
    expect(e.trust).toBe(0);
  });

  it('names the habit it trusts, with the evidence counted from your escapes', () => {
    const mem = emptyMemory();
    // nearest-first order is [2, 0, 1, 3]: the Docks is nearest, and this driver always takes it
    for (let i = 0; i < 6; i++) learn(mem, [2, 0, 1, 3] as Exit[], 2);
    const e = explain(mem);
    expect(['FAVOURITE EXIT', 'NEAREST EXIT', 'SAME AS LAST TIME']).toContain(e.idea);
    expect(e.trust).toBeGreaterThan(0.25);
    expect(e.evidence).toMatch(/6 of 6|5 of 5/);
  });

  it('names the distance rank it learned, never "nearest" for a 3rd-nearest habit', () => {
    const mem = emptyMemory();
    // order [0,1,2,3] with exit 2 every time: always the 3rd-nearest, never the nearest
    for (let i = 0; i < 6; i++) learn(mem, [0, 1, 2, 3] as Exit[], 2);
    const e = explain(mem);
    if (e.idea.endsWith('NEAREST EXIT')) {
      expect(e.idea).toBe('3RD-NEAREST EXIT');
      expect(e.evidence).not.toMatch(/nearest exit 0 of/);
    }
  });

  it('trusts no habit against a driver who spreads escapes evenly', () => {
    const mem = emptyMemory();
    const order = [0, 1, 2, 3] as Exit[];
    for (const x of [0, 2, 1, 3, 2, 0, 3, 1] as Exit[]) learn(mem, order, x);
    const e = explain(mem);
    expect(e.trust).toBeLessThan(0.6);
    expect(e.evidence.length).toBeGreaterThan(10);
  });
});
