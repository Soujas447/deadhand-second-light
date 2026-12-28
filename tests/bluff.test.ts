import { describe, expect, it } from 'vitest';
import { bluffRate, doubleBack, emptyMemory, habitLines, learn, learnFeint, readBluff, type Dist4 } from '../src/heat/brain';
import type { Exit } from '../src/heat/city';

const geo = (looked: Exit): Dist4 => [0, 1, 2, 3].map((i) => (i === looked ? 0.8 : 0.2 / 3)) as Dist4;
const top = (p: Dist4) => p.indexOf(Math.max(...p));

describe('heat bluff model (it predicts your fake)', () => {
  it('trusts your heading when it knows nothing about you', () => {
    const mem = emptyMemory();
    expect(bluffRate(mem)).toBeCloseTo(0.2);
    expect(top(readBluff(geo(1), mem, 1))).toBe(1);
  });

  it('gives the plain read before you look committed', () => {
    const g = geo(2);
    expect(readBluff(g, emptyMemory(), -1)).toBe(g);
  });

  it('keeps trusting honest drivers', () => {
    const mem = emptyMemory();
    for (let i = 0; i < 8; i++) learnFeint(mem, (i % 4) as Exit, (i % 4) as Exit);
    expect(bluffRate(mem)).toBeLessThan(0.1);
    for (const e of [0, 1, 2, 3] as Exit[]) expect(top(readBluff(geo(e), mem, e))).toBe(e);
  });

  it('learns a habitual fake and where you double back to', () => {
    const mem = emptyMemory();
    // always looks at one exit, then takes the opposite one
    for (let i = 0; i < 8; i++) {
      const took = ((i + 2) % 4) as Exit;
      learn(mem, [0, 1, 2, 3], took); // every escape also goes in the main file
      learnFeint(mem, (i % 4) as Exit, took);
    }
    expect(bluffRate(mem)).toBeGreaterThan(0.6);
    expect(top(doubleBack(mem, 1))).toBe(3);
    // looking at the TUNNEL now reads as a run for the HIGHWAY
    expect(top(readBluff(geo(1), mem, 1))).toBe(3);
    expect(habitLines(mem).join(' ')).toContain('fake one exit');
  });

  it('can be beaten: going straight through teaches it to trust you again', () => {
    const mem = emptyMemory();
    for (let i = 0; i < 6; i++) learnFeint(mem, 0, 2);
    expect(top(readBluff(geo(0), mem, 0))).toBe(2);
    for (let i = 0; i < 6; i++) learnFeint(mem, 0, 0);
    expect(top(readBluff(geo(0), mem, 0))).toBe(0);
  });

  it('never predicts the exit you look at as your double-back', () => {
    const mem = emptyMemory();
    for (let i = 0; i < 5; i++) learnFeint(mem, 3, 1);
    expect(doubleBack(mem, 3)[3]).toBe(0);
  });
});
