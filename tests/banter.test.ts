import { describe, expect, it } from 'vitest';
import { counterTip, habitTaunt, moodLine, tonightScore } from '../src/heat/banter';
import { emptyMemory, learn } from '../src/heat/brain';
import { RADIO } from '../src/heat/radio';

const right = (exit: number) => ({ exit, prior: [0.1, 0.1, 0.1, 0.1].map((p, i) => (i === exit ? 0.7 : p)) });
const wrong = (exit: number) => ({ exit, prior: [0.1, 0.1, 0.1, 0.1].map((p, i) => (i === (exit + 1) % 4 ? 0.7 : p)) });

describe('police banter', () => {
  it('counts only escapes, and how many its top guess got right', () => {
    expect(tonightScore([right(0), wrong(1), { exit: -1, prior: [0.25, 0.25, 0.25, 0.25] }])).toEqual({ n: 2, right: 1 });
  });
  it('is smug while it reads every escape, rattled when it reads none', () => {
    expect(moodLine([right(0), right(1)], 3, 5)).toBe(RADIO.smug[0]);
    expect(moodLine([right(0), right(1), right(2)], 4, 5)).toBe(RADIO.smug[1]);
    expect(moodLine([wrong(0), wrong(1)], 3, 5)).toBe(RADIO.rattled[0]);
  });
  it('warns on the last bank when the night is mixed, and stays quiet otherwise', () => {
    expect(moodLine([right(0), wrong(1)], 5, 5)).toBe(RADIO.lastBank);
    expect(moodLine([right(0), wrong(1)], 3, 5)).toBeNull();
    expect(moodLine([], 1, 5)).toBeNull();
  });
  it('says nothing about habits before three escapes', () => {
    const m = emptyMemory();
    learn(m, [0, 1, 2, 3], 2);
    learn(m, [0, 1, 2, 3], 2);
    expect(habitTaunt(m)).toBeNull();
  });
  it('names the favourite exit once that is the idea it trusts', () => {
    const m = emptyMemory();
    for (let i = 0; i < 8; i++) learn(m, [3, 1, 0, 2], 2);
    const line = habitTaunt(m);
    expect(line === RADIO.habitExit[2] || line === RADIO.habitRepeat).toBe(true);
  });
});

describe('counter tip', () => {
  it('says nothing before two escapes', () => {
    expect(counterTip(emptyMemory())).toBeNull();
  });
  it('names the counter to the habit it trusts most', () => {
    const m = emptyMemory();
    for (let i = 0; i < 6; i++) learn(m, [0, 1, 2, 3], 2);
    expect(counterTip(m)).toMatch(/DOCKS/);
  });
  it('tells a habitual faker to go straight', () => {
    const m = { ...emptyMemory(), getaways: 4, feintChances: 4, feints: 3.5 };
    expect(counterTip(m)).toMatch(/Drive straight/);
  });
});
