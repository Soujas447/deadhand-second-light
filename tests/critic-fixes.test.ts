import { describe, expect, it } from 'vitest';
import { emptyMemory, explain, isMemory, learn } from '../src/heat/brain';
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
});
