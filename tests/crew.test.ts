import { describe, expect, it } from 'vitest';
import { CREW, mods, offer } from '../src/heat/crew';
import { emptyMemory, learn, learnFeint } from '../src/heat/brain';
import { PoliceMind } from '../src/heat/mind';
import { S, SIZE } from '../src/heat/city';

const seq = (xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length]!;
};

describe('heat crew', () => {
  it('offers three different specialists you have not hired, at least one that works on the AI', () => {
    for (let s = 0; s < 50; s++) {
      let x = s + 1;
      const rng = () => ((x = (x * 16807) % 2147483647) / 2147483647);
      const o = offer(['shadow', 'tank'], rng);
      expect(o).toHaveLength(3);
      expect(new Set(o.map((c) => c.id)).size).toBe(3);
      expect(o.some((c) => c.id === 'shadow' || c.id === 'tank')).toBe(false);
      expect(o.some((c) => c.ai)).toBe(true);
    }
  });

  it('runs out gracefully when everyone is hired', () => {
    expect(offer(CREW.map((c) => c.id), seq([0.5]))).toEqual([]);
  });

  it('changes only what each specialist promises', () => {
    const base = mods([]);
    expect(base).toMatchObject({ sightLost: 2.5, spot: 105, armor: 1, repair: 40, nitro: 1, bait: 1.5, settle: 0, leak: false, blindBluff: false });
    expect(mods(['shadow']).sightLost).toBe(1.5);
    expect(mods(['liar', 'mechanic'])).toMatchObject({ bait: 2.5, armor: 0.7, repair: 60, sightLost: 2.5 });
  });

  it('STATIC wipes the bluff file: a habitual faker gets the plain read', () => {
    const m = emptyMemory();
    for (let i = 0; i < 6; i++) {
      learn(m, [0, 1, 2, 3], 3);
      learnFeint(m, 1, 3);
    }
    const run = (blind: boolean) => {
      const mind = new PoliceMind(m, [0.25, 0.25, 0.25, 0.25], { blindBluff: blind });
      const p = { x: SIZE - 4 * S, z: 5 * S };
      for (let t = 0; t < 6; t += 0.1) {
        p.x += 3;
        mind.update(0.1, { ...p, vx: 30, vz: 0 }, t, 1, p);
      }
      return mind.sent;
    };
    expect(run(false)).toEqual([3]); // calls the bluff
    expect(run(true)).toEqual([1]); // cannot: trusts your heading
  });

  it('GHOSTWIRE delays its read: no decision before the extra seconds', () => {
    const mind = new PoliceMind(emptyMemory(), [0.25, 0.25, 0.25, 0.25], { settle: 3 });
    const p = { x: SIZE - 6 * S, z: 5 * S };
    const evs = [];
    for (let t = 0; t < 5.8; t += 0.1) {
      p.x += 1.5;
      evs.push(...mind.update(0.1, { ...p, vx: 15, vz: 0 }, t, 1, p));
    }
    expect(evs).toEqual([]);
    expect(mind.looked).toBe(-1);
  });
});
