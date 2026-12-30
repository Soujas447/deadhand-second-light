import { describe, expect, it } from 'vitest';
import { ChaseRecorder, leader, summary, summaryLine } from '../src/heat/replay';

const at = (t: number, odds: number[]) => ({ t, x: 0, z: 0, odds, seen: true });

describe('replay of its mind', () => {
  it('samples five times a second, not every frame', () => {
    const r = new ChaseRecorder();
    for (let t = 0; t < 2; t += 1 / 60) r.sample(t, 0, 0, [0.25, 0.25, 0.25, 0.25], true);
    expect(r.samples.length).toBeGreaterThanOrEqual(9);
    expect(r.samples.length).toBeLessThanOrEqual(11);
    r.reset();
    expect(r.samples.length).toBe(0);
  });
  it('a tie has no leader', () => {
    expect(leader([0.25, 0.25, 0.25, 0.25])).toBe(-1);
    expect(leader([0.4, 0.2, 0.2, 0.2])).toBe(0);
  });
  it('counts how long it was right, how often it changed its mind, and its surest moment', () => {
    const s = summary([at(0, [0.25, 0.25, 0.25, 0.25]), at(1, [0.6, 0.2, 0.1, 0.1]), at(2, [0.2, 0.5, 0.2, 0.1]), at(3, [0.1, 0.8, 0.05, 0.05])], 1);
    expect(s.rightShare).toBe(0.5);
    expect(s.flips).toBe(1);
    expect(s.peak).toEqual({ t: 3, exit: 1, p: 0.8 });
    expect(summaryLine(s, 1)).toContain('At its surest it gave your exit, the TUNNEL, 80%');
  });
  it('says when it was never sure', () => {
    const s = summary([at(0, [0.3, 0.3, 0.2, 0.2]), at(1, [0.35, 0.25, 0.2, 0.2])], 2);
    expect(summaryLine(s, 2)).toContain('never more than 40% sure');
  });
  it('names the wrong bet when it was sure of another exit', () => {
    const s = summary([at(0, [0.1, 0.1, 0.7, 0.1])], 0);
    expect(summaryLine(s, 0)).toContain('it bet 70% on the DOCKS');
    expect(summaryLine(s, 0)).toContain('You took the BRIDGE');
  });
});

import { caughtLine } from '../src/heat/replay';
describe('caught line', () => {
  it('says what it believed at the end of a chase with no exit', () => {
    const s = (t: number, odds: number[]) => ({ t, x: 0, z: 0, odds, seen: true });
    expect(caughtLine([])).toMatch(/before it had to guess/);
    expect(caughtLine([s(0, [0.7, 0.1, 0.1, 0.1]), s(1, [0.1, 0.6, 0.2, 0.1])])).toBe('It changed its mind 1 time. At the end it was betting 60% on the TUNNEL.');
    expect(caughtLine([s(0, [0.25, 0.25, 0.25, 0.25])])).toMatch(/could not tell/);
  });
});
