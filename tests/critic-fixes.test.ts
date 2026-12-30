import { describe, expect, it } from 'vitest';
import { CONFIDENT, emptyMemory, explain, isMemory, learn, planRoadblocks, type Dist4 } from '../src/heat/brain';
import { RADIO, allRadioLines } from '../src/heat/radio';
import { EXITS, S, bankSpots } from '../src/heat/city';
import { fakeWords, recordNight } from '../src/heat/rivalry';

describe('fixes from the SIMULATED critic pass', () => {
  it('no bank is a 3-second getaway: every bank is at least 2.4 blocks from every exit', () => {
    const spots = bankSpots();
    expect(spots.length).toBeGreaterThanOrEqual(20);
    for (const b of spots) for (const e of EXITS) expect(Math.hypot(e.gx - b.x, e.gz - b.z)).toBeGreaterThanOrEqual(2.4 * S);
  });

  it('an old or damaged save starts a fresh file instead of breaking learn()', () => {
    const good = emptyMemory();
    expect(isMemory(JSON.parse(JSON.stringify(good)))).toBe(true);
    const noRanks = { ...good, ranks: undefined };
    const nan = { ...good, tally: [0, 0, null, 0] };
    const badRow = { ...good, next: [[0, 0, 0, 0], [0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] };
    const badLast = { ...good, last: 9 };
    for (const m of [noRanks, nan, badRow, badLast, null, 'x', { v: 2 }]) expect(isMemory(m)).toBe(false);
    const oddNights = { ...good, nights: 'oops' };
    expect(isMemory(oddNights)).toBe(true);
    expect(oddNights.nights).toEqual([]);
    expect(recordNight([{ calls: 2, right: 5 }, null as never, { calls: 3, right: 1 }], 0, 0)).toEqual([{ calls: 3, right: 1 }]);
  });

  it('a lifetime favourite that recent runs broke is explained without contradicting itself', () => {
    const m = emptyMemory();
    for (let i = 0; i < 8; i++) learn(m, [0, 1, 2, 3], 3);
    for (let i = 0; i < 6; i++) learn(m, [0, 1, 2, 3], (i % 3) as 0 | 1 | 2);
    const e = explain(m);
    if (e.idea === 'UNPREDICTABLE') expect(e.evidence).toMatch(/broke the habit/);
    expect(e.evidence).not.toMatch(/coin toss.*\d+ of \d+/);
  });

  it('fake rates are said in words, not as a certainty', () => {
    expect(fakeWords(0.75)).toBe('3 RUNS IN 4');
    expect(fakeWords(0.25)).toBe('1 RUN IN 4');
    expect(fakeWords(0.05)).toBe('ALMOST NEVER');
    expect(fakeWords(0.95)).toBe('ALMOST EVERY RUN');
  });

  it('a confident call always has a roadblock at the exit it names; a guess stays sampled', () => {
    let r = 1;
    const rng = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    const sure: Dist4 = [0.1, 0.15, 0.6, 0.15];
    for (let i = 0; i < 200; i++) {
      for (const k of [1, 2]) {
        const b = planRoadblocks(sure, k, rng);
        expect(b[0]).toBe(2);
        expect(new Set(b).size).toBe(k);
      }
    }
    const unsure: Dist4 = [0.3, 0.25, 0.25, 0.2];
    expect(Math.max(...unsure)).toBeLessThan(CONFIDENT);
    const firsts = new Set(Array.from({ length: 200 }, () => planRoadblocks(unsure, 1, rng)[0]));
    expect(firsts.size).toBeGreaterThan(1);
  });

  it('the new mood lines are in the voice catalog, so they can be rendered', () => {
    const all = allRadioLines();
    for (const l of [...RADIO.smug, ...RADIO.rattled, RADIO.lastBank]) expect(all).toContain(l);
  });
});
