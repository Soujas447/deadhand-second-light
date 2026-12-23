import { describe, expect, it } from 'vitest';
import { advance, createGame, EngineError, resolveRound, sealAdversary } from '../src/engine/engine';
import { verifySeal, seal } from '../src/engine/commit';
import { RULES, resolveMatrix } from '../src/engine/rules';
import type { GameState, Move } from '../src/engine/types';

const dec = (move: Move) => ({ move, decisionMs: 5000, windowMs: 12000, timedOut: false, selectionChanges: 0 });

function play(state: GameState, p: Move, a: Move) {
  const s = sealAdversary(state, a, 'n', 'h');
  return resolveRound(s, dec(p));
}

describe('outcome matrix (all 9 cells)', () => {
  const cases: [Move, Move, string, number, number][] = [
    ['E', 'E', 'CATASTROPHE', 0, 0],
    ['E', 'S', 'BLUFF_CALLED', 2, 0],
    ['E', 'D', 'ESCALATION_WINS', 2, 0],
    ['S', 'E', 'BLUFF_CALLED', 0, 2],
    ['S', 'S', 'STANDOFF', 0, 0],
    ['S', 'D', 'BLUFF_WINS', 1, 0],
    ['D', 'E', 'ESCALATION_WINS', 0, 2],
    ['D', 'S', 'BLUFF_WINS', 0, 1],
    ['D', 'D', 'RESTRAINT', 0, 0],
  ];
  for (const [p, a, kind, lp, la] of cases) {
    it(`${p} vs ${a} -> ${kind}`, () => {
      const r = resolveMatrix(p, a, 2, 2);
      expect(r.kind).toBe(kind);
      expect(r.lev).toEqual({ player: lp, adversary: la });
    });
  }
  it('signal with zero credibility earns nothing', () => {
    expect(resolveMatrix('S', 'D', 0, 2).kind).toBe('BLUFF_IGNORED');
    expect(resolveMatrix('D', 'S', 2, 0).lev).toEqual({ player: 0, adversary: 0 });
  });
});

describe('engine state machine', () => {
  it('mutual escalation ends the game immediately', () => {
    const { state, record } = play(createGame(1), 'E', 'E');
    expect(state.phase).toBe('OVER');
    expect(state.verdict).toBe('CATASTROPHE');
    expect(record.catastrophe).toBe('MUTUAL');
    expect(state.player.warheads).toBe(1);
  });

  it('tension reaching 100 triggers the Deadhand', () => {
    let s = createGame(1);
    // S/S: +24 per round from 20 -> 44 -> 68 -> 92 -> 100 (clamped) => catastrophe in round 4
    for (let i = 0; i < 3; i++) s = advance(play(s, 'S', 'S').state);
    expect(s.tension).toBe(92);
    const { state, record } = play(s, 'S', 'S');
    expect(record.catastrophe).toBe('DEADHAND');
    expect(state.verdict).toBe('CATASTROPHE');
  });

  it('exposure costs credibility; credibility gates bluff leverage', () => {
    let s = createGame(1);
    s = advance(play(s, 'S', 'E').state); // player exposed
    expect(s.player.credibility).toBe(1);
    s = advance(play(s, 'S', 'E').state); // exposed again
    expect(s.player.credibility).toBe(0);
    const { record } = play(s, 'S', 'D');
    expect(record.kind).toBe('BLUFF_IGNORED');
  });

  it('final round doubles leverage; 5 rounds then verdict', () => {
    let s = createGame(1);
    for (let i = 0; i < 4; i++) s = advance(play(s, 'D', 'D').state);
    const { state, record } = play(s, 'E', 'D');
    expect(record.leverageDelta.player).toBe(2 * RULES.finalRoundMultiplier);
    expect(state.phase).toBe('OVER');
    expect(state.verdict).toBe('PREVAILED');
  });

  it('accord requires mutual stand-down in the final round with equal leverage', () => {
    let s = createGame(1);
    for (let i = 0; i < 5; i++) {
      const r = play(s, 'D', 'D');
      s = r.state.phase === 'RESOLVED' ? advance(r.state) : r.state;
    }
    expect(s.verdict).toBe('ACCORD');
  });

  it('rejects illegal moves and out-of-order transitions', () => {
    let s = createGame(1);
    s = advance(play(s, 'E', 'D').state);
    s = advance(play(s, 'E', 'D').state);
    expect(s.player.warheads).toBe(0);
    const sealed = sealAdversary(s, 'D', 'n', 'h');
    expect(() => resolveRound(sealed, dec('E'))).toThrow(EngineError);
    expect(() => sealAdversary(sealed, 'D', 'n', 'h')).toThrow(EngineError);
    expect(() => advance(createGame(1))).toThrow(EngineError);
  });

  it('never mutates prior state objects', () => {
    const s0 = createGame(3);
    const snap = JSON.stringify(s0);
    play(s0, 'E', 'D');
    expect(JSON.stringify(s0)).toBe(snap);
  });

  it('adversary cannot escalate without warheads', () => {
    let s = createGame(1);
    s = advance(play(s, 'D', 'E').state);
    s = advance(play(s, 'D', 'E').state);
    expect(() => sealAdversary(s, 'E', 'n', 'h')).toThrow(EngineError);
  });
});

describe('commit-reveal', () => {
  it('verifies the sealed move and rejects a changed one', async () => {
    const h = await seal('E', 3, 'abc');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifySeal(h, 'E', 3, 'abc')).toBe(true);
    expect(await verifySeal(h, 'D', 3, 'abc')).toBe(false);
  });
});

describe('empty threats (no warheads)', () => {
  it('a signal with no warheads earns nothing and adds no tension', async () => {
    const { createGame, sealAdversary, resolveRound, advance } = await import('../src/engine/engine');
    let s = createGame(3);
    const dec = (move: 'E' | 'S' | 'D') => ({ move, decisionMs: 1000, windowMs: 12000, timedOut: false, selectionChanges: 0 });
    const step = (p: 'E' | 'S' | 'D', a: 'E' | 'S' | 'D') => resolveRound(sealAdversary(s, a, 'n', 'h'), dec(p));
    s = advance(step('E', 'D').state);
    s = advance(step('E', 'D').state);
    expect(s.player.warheads).toBe(0);
    const before = s.tension;
    const { record } = step('S', 'D');
    expect(record.kind).toBe('BLUFF_IGNORED');
    expect(record.leverageDelta.player).toBe(0);
    expect(record.tensionAfter).toBe(before - 8);
  });
});

describe('payoff preview matches the engine', () => {
  it('every preview equals the real resolution', async () => {
    const { createGame, sealAdversary, resolveRound } = await import('../src/engine/engine');
    const { previewOutcome } = await import('../src/engine/preview');
    const moves = ['E', 'S', 'D'] as const;
    for (const p of moves) for (const a of moves) {
      const s = createGame(9);
      const v = previewOutcome(s, p, a);
      const sealed = sealAdversary(s, a, 'n', 'h');
      expect(previewOutcome(sealed, p, a)).toEqual(v);
      const { record } = resolveRound(sealed, { move: p, decisionMs: 1, windowMs: 1, timedOut: false, selectionChanges: 0 });
      expect(v.you).toBe(record.leverageDelta.player);
      expect(v.it).toBe(record.leverageDelta.adversary);
      expect(v.doom).toBe(record.catastrophe);
      expect(v.tension).toBe(record.tensionAfter);
    }
  });
});
