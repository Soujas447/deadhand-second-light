import { describe, expect, it } from 'vitest';
import { emptyMemory, learn, learnFeint } from '../src/heat/brain';
import { KEEP, nextNight, recordNight, trend } from '../src/heat/rivalry';
import type { Exit } from '../src/heat/city';

describe('rivalry record', () => {
  it('keeps only real reads, clamped, and only the last nights', () => {
    let ns = recordNight(undefined, 0, 0);
    expect(ns).toEqual([]);
    ns = recordNight(ns, 3, 5);
    expect(ns).toEqual([{ calls: 3, right: 3 }]);
    for (let i = 0; i < 20; i++) ns = recordNight(ns, 5, i % 5);
    expect(ns.length).toBe(KEEP);
    expect(ns.at(-1)).toEqual({ calls: 5, right: 19 % 5 });
  });

  it('says too early under 4 nights, then compares the last 3 with before', () => {
    expect(trend([{ calls: 5, right: 1 }]).word).toBe('TOO EARLY');
    const learning = [1, 1, 1, 3, 4, 4].map((right) => ({ calls: 5, right }));
    const t = trend(learning);
    expect(t.word).toBe('LEARNING YOU');
    expect(t.then).toBeCloseTo(0.2);
    expect(t.now).toBeCloseTo(11 / 15);
    expect(trend([4, 4, 4, 1, 0, 1].map((right) => ({ calls: 5, right }))).word).toBe('LOSING YOU');
    expect(trend([2, 1, 2, 1, 2, 1].map((right) => ({ calls: 5, right }))).word).toBe('EVEN');
  });
});

describe('next night challenge', () => {
  it('has nothing to say about a new driver', () => {
    const n = nextNight(emptyMemory());
    expect(n.bet).toMatch(/NOTHING/);
    expect(n.bluff).toBe('');
  });

  it('names the habit it caught, from the real file', () => {
    const m = emptyMemory();
    const order: Exit[] = [0, 1, 2, 3];
    for (let i = 0; i < 8; i++) learn(m, order, 2);
    const n = nextNight(m);
    expect(n.bet).toMatch(/^IT WILL BET ON .+ · \d+% OF ITS WEIGHT$/);
    expect(n.bet).not.toMatch(/UNPREDICTABLE/);
    expect(n.why.length).toBeGreaterThan(10);
  });

  it('only talks about fakes once it has seen you commit, and hints at the double bluff for fakers', () => {
    const m = emptyMemory();
    learn(m, [0, 1, 2, 3], 1);
    expect(nextNight(m).bluff).toBe('');
    for (let i = 0; i < 6; i++) learnFeint(m, 0, 2);
    expect(nextNight(m).bluff).toMatch(/fake (\d run|almost).*\. Going where you look/);
    // no exit habit, so the bet it names is the fake itself
    expect(nextNight(m).bet).toMatch(/FAKING · YOU FAKE|BET ON/);
    expect(nextNight(m).bet).not.toMatch(/UNPREDICTABLE/);
  });
});
