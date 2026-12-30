import { describe, expect, it } from 'vitest';
import { callMult, escapePay } from '../src/heat/payout';

const base = { exit: 2 as const, prior: [0.25, 0.25, 0.25, 0.25], getaways: 0, sent: [] as (0 | 1 | 2 | 3)[], bait: 2, called: -1 as const, bag: 10000 };

describe('escape payout', () => {
  it('pays the bag when nothing special happened', () => {
    expect(escapePay(base)).toMatchObject({ outsmart: false, baited: false, calledIt: false, mult: 1, payout: 10000 });
  });
  it('a call pays x2 only where the police did not expect you', () => {
    expect(callMult(0.34)).toBe(2);
    expect(callMult(0.35)).toBe(1.5);
    expect(escapePay({ ...base, called: 2 }).payout).toBe(20000);
    expect(escapePay({ ...base, called: 2, prior: [0.1, 0.1, 0.7, 0.1] }).payout).toBe(15000);
    expect(escapePay({ ...base, called: 1 }).calledIt).toBe(false);
  });
  it('a missed call costs a quarter of the bag, so calling is a real bet', () => {
    expect(escapePay({ ...base, called: 1 })).toMatchObject({ missed: true, callX: 0.75, payout: 7500 });
    expect(escapePay(base).missed).toBe(false);
  });
  it('a surprise exit needs two escapes in its file first', () => {
    const prior = [0.4, 0.4, 0.1, 0.1];
    expect(escapePay({ ...base, prior }).outsmart).toBe(false);
    expect(escapePay({ ...base, prior, getaways: 2 })).toMatchObject({ outsmart: true, mult: 1.5 });
  });
  it('faking them out pays the bait multiplier only if it sent cars elsewhere', () => {
    expect(escapePay({ ...base, sent: [] }).baited).toBe(false);
    expect(escapePay({ ...base, sent: [2] }).baited).toBe(false);
    expect(escapePay({ ...base, sent: [0], bait: 2.5 })).toMatchObject({ baited: true, mult: 2.5 });
  });
  it('all three stack', () => {
    const r = escapePay({ ...base, prior: [0.45, 0.45, 0.05, 0.05], getaways: 3, sent: [0], called: 2, bait: 2 });
    expect(r.mult).toBe(1.5 * 2 * 2);
    expect(r.payout).toBe(60000);
  });
});
