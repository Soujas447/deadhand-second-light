import { describe, expect, it } from 'vitest';
import { emptyMemory, learn, learnFeint, predict, type Dist4 } from '../src/heat/brain';
import { bankSpots, exitOrder, type Exit } from '../src/heat/city';
import { dareHash, readDare } from '../src/heat/dare';
import { PAINTS, cyclePaint, dodge, earned, holdTime, isStreakSave, nextPaint, twinTop } from '../src/heat/streak';

const odds: Dist4 = [0.1, 0.1, 0.7, 0.1];

describe('the streak', () => {
  it('the twin ignores your roadblocks for two rounds, then leans away from them', () => {
    expect(dodge(odds, [2])).toEqual(odds);
    const after = dodge(odds, [2, 2, 2]);
    expect(after[2]).toBeLessThan(0.5);
    expect(after.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(dodge(odds, [0, 1, 3, -1])[2]).toBeGreaterThan(0.7); // never blocked: it goes there all the more
  });
  it('gets faster and harder to stop, but never faster than you', () => {
    expect(twinTop(3)).toBeGreaterThan(twinTop(0));
    expect(twinTop(50)).toBeLessThan(48);
    expect(holdTime(50)).toBeLessThanOrEqual(13);
  });
  it('paints are earned in order, and a save cannot hold one you have not earned', () => {
    expect(earned(0)).toHaveLength(1);
    expect(nextPaint(0)!.need).toBe(2);
    expect(nextPaint(99)).toBeNull();
    expect(cyclePaint(PAINTS.length - 1, 99)).toBe(0);
    expect(isStreakSave({ best: 2, paint: 1 })).toBe(true);
    expect(isStreakSave({ best: 0, paint: 4 })).toBe(false);
    expect(isStreakSave(null)).toBe(false);
  });
});

describe('dare links', () => {
  const mem = emptyMemory();
  bankSpots().slice(0, 9).forEach((b, i) => {
    const e = (i % 3 ? 2 : 1) as Exit;
    learnFeint(mem, 0, e);
    learn(mem, exitOrder(b.x, b.z), e);
  });
  it('carry the same predictions to a friend, in a link short enough to send', () => {
    const hash = dareHash(mem);
    const back = readDare(hash)!;
    expect(hash.length).toBeLessThan(600);
    for (const b of bankSpots()) predict(back, exitOrder(b.x, b.z)).forEach((p, i) => expect(p).toBeCloseTo(predict(mem, exitOrder(b.x, b.z))[i]!, 1));
    expect(back.tally).toEqual(mem.tally);
  });
  it('anything else is refused', () => {
    const pack = (a: unknown) => '#dare=' + btoa(JSON.stringify(a));
    const good = JSON.parse(atob(dareHash(mem).slice(6).replace(/-/g, '+').replace(/_/g, '/'))) as number[];
    const put = (i: number, v: number) => good.map((n, j) => (j === i ? v : n));
    expect(readDare(pack(good))).not.toBeNull();
    for (const bad of ['', '#x', '#dare=', '#dare=%%%', pack({}), pack([1, 2]), pack(good.map(String)), pack(put(1, 1e9)), pack(put(2, 7)), pack(put(9, -1)), pack(put(1, 1)), '#dare=' + 'A'.repeat(5000)]) expect(readDare(bad), bad.slice(0, 30)).toBeNull();
  });
});
