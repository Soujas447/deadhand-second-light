import { describe, expect, it } from 'vitest';
import { Rng } from '../src/engine/rng';
import { emptyMemory, habitLines, predict, remember, type Lane } from '../src/arcade/brain';
import { CITIES, attackWindowMs, fallMs, newRun, resolveAttack, resolveDefence, simulateRun, SHIELD_RISE_MS, SWERVE_MS, type LaneBot } from '../src/arcade/run';

const rnd = (r: { next(): number }) => Math.floor(r.next() * 3) as Lane;

describe('arcade rules', () => {
  it('a block scores with combo, a miss costs a city, turns alternate', () => {
    const s = newRun();
    resolveDefence(s, { target: 2, tell: 0, guess: 1, pBlocked: 0, reason: '' }, 2);
    expect([s.score, s.combo, s.you, s.turn]).toEqual([10, 1, CITIES, 'ATTACK']);
    resolveAttack(s, 0, 1);
    expect([s.score, s.combo, s.it, s.turn]).toEqual([30, 2, CITIES - 1, 'DEFEND']);
    resolveDefence(s, { target: 0, tell: 0, guess: 0, pBlocked: 0, reason: '' }, 1);
    expect([s.combo, s.you]).toEqual([0, CITIES - 1]);
  });

  it('clearing its cities starts a faster wave and rebuilds two of yours', () => {
    const s = newRun();
    s.it = 1;
    s.you = 5;
    const r = resolveAttack(s, 0, 2);
    expect(r.waveCleared).toBe(true);
    expect([s.wave, s.it, s.you]).toEqual([2, CITIES, 7]);
    expect(fallMs(2)).toBeLessThan(fallMs(1));
    expect(attackWindowMs(2)).toBeLessThan(attackWindowMs(1));
  });

  it('you cannot just react: the swerve is quicker than the shield', () => {
    expect(SHIELD_RISE_MS).toBeGreaterThan(SWERVE_MS);
  });
});

describe('the arcade machine learns', () => {
  it('finds a favourite lane', () => {
    const hist = Array.from({ length: 12 }, () => ({ target: 1 as Lane, tell: 1 as Lane, block: 0 as Lane }));
    expect(predict(hist, emptyMemory().defence, 1).p[0]).toBeGreaterThan(0.6);
  });

  it('holds a patterned player to fewer waves than a random machine would, and remembers between runs', () => {
    const rotate: LaneBot = (v) => (((v.turn === 'DEFEND' ? v.defence.length : v.attack.length) % 3) as Lane);
    let learned = 0;
    let mem = emptyMemory();
    for (let i = 0; i < 20; i++) {
      const s = simulateRun(rotate, mem, new Rng(10 + i), new Rng(99 + i));
      learned += s.wave - 1;
      if (i < 2) mem = remember(mem, s.defence, s.attack, s.score);
    }
    expect(mem.runs).toBe(2);
    expect(mem.defence.fav.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(learned / 20).toBeLessThan(0.3); // a random machine lets this player clear about 0.5 waves
  });

  it('does not fake skill against a random player', () => {
    const rand: LaneBot = (v) => rnd(v.rng);
    let reads = 0, turns = 0;
    for (let i = 0; i < 20; i++) {
      const s = simulateRun(rand, emptyMemory(), new Rng(300 + i), new Rng(700 + i));
      reads += s.reads; turns += s.turns;
    }
    expect(reads / turns).toBeLessThan(0.45);
    expect(reads / turns).toBeGreaterThan(0.22);
  });

  it('explains what it learned in plain words', () => {
    const s = simulateRun((v) => (v.turn === 'DEFEND' ? v.tell : 0), emptyMemory(), new Rng(5), new Rng(6));
    const lines = habitLines(s.defence, s.attack);
    expect(lines.join(' ')).toMatch(/glitch|LEFT/);
  });
});
