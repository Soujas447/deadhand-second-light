import { describe, expect, it } from 'vitest';
import { ORDERS, done, newlyDone, order, pickOrders, progress, type EscapeFact } from '../src/heat/orders';

const fact = (over: Partial<EscapeFact> = {}): EscapeFact => ({ exit: 0, prior: 0.4, baited: false, calledIt: false, bluffCalled: false, doubleBluff: false, chaseT: 50, hp: 60, ...over });

const rngOf = (seed: number) => {
  let x = seed;
  return () => ((x = (x * 16807) % 2147483647) / 2147483647);
};

describe('heat orders', () => {
  it('gives three orders, at least two about the AI, never two versions of one goal', () => {
    for (let s = 1; s < 200; s++) {
      const ids = pickOrders(rngOf(s), s % 2 === 0);
      expect(ids).toHaveLength(3);
      expect(new Set(ids).size).toBe(3);
      expect(ids.filter((id) => order(id).ai).length).toBeGreaterThanOrEqual(2);
      const fam = ids.map((id) => id.replace(/2$/, ''));
      expect(new Set(fam).size).toBe(3);
    }
  });

  it('a new player never gets bluff orders that cannot happen yet', () => {
    for (let s = 1; s < 200; s++) {
      const ids = pickOrders(rngOf(s), false);
      expect(ids).not.toContain('beatCall');
      expect(ids).not.toContain('doubleBluff');
    }
  });

  it('counts escapes, and the night-wide order counts different exits', () => {
    const f = [fact({ baited: true, exit: 0 }), fact({ exit: 0 }), fact({ baited: true, exit: 2 })];
    expect(progress(order('bait2'), f.slice(0, 1))).toBe(1);
    expect(done(order('bait2'), f)).toBe(true);
    expect(progress(order('spread'), f)).toBe(2);
    expect(done(order('spread'), [...f, fact({ exit: 3 })])).toBe(true);
    expect(done(order('surprise'), [fact({ prior: 0.19 })])).toBe(true);
    expect(done(order('surprise'), [fact({ prior: 0.2 })])).toBe(false);
  });

  it('pays each order once, on the escape that finishes it', () => {
    const ids = ['bait', 'callIt2', 'clean'] as const;
    const a = [fact({ baited: true, hp: 90 })];
    expect(newlyDone(ids, [], a).map((o) => o.id)).toEqual(['bait', 'clean']);
    const b = [...a, fact({ baited: true, calledIt: true })];
    expect(newlyDone(ids, a, b)).toEqual([]);
    const c = [...b, fact({ calledIt: true })];
    expect(newlyDone(ids, b, c).map((o) => o.id)).toEqual(['callIt2']);
  });

  it('every order has plain text and a reward', () => {
    for (const o of ORDERS) {
      expect(o.text.length).toBeGreaterThan(10);
      expect(o.text.length).toBeLessThan(50);
      expect(o.reward).toBeGreaterThan(0);
    }
  });
});
