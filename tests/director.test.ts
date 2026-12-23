import { describe, expect, it } from 'vitest';
import { Adversary } from '../src/ai/adversary';
import { emptyProfile } from '../src/ai/types';
import { lineId, speechSeconds } from '../src/audio/voice';
import { computeSignals } from '../src/director/signals';
import { advance, createGame, resolveRound, sealAdversary } from '../src/engine/engine';
import { Rng } from '../src/engine/rng';
import type { GameState, PlayerDecision } from '../src/engine/types';
import { BOTS, simulate } from '../src/sim/simulate';
import { catalog } from '../scripts/voice-catalog';

async function replay(seed: number, decisions: PlayerDecision[]) {
  const adv = new Adversary(emptyProfile(), new Rng(seed));
  adv.introLines();
  let s: GameState = createGame(seed);
  const hashes: string[] = [];
  for (const d of decisions) {
    const prep = await adv.prepareRound(s);
    hashes.push(prep.hash);
    s = sealAdversary(s, prep.move, prep.nonce, prep.hash);
    const r = resolveRound(s, d);
    adv.aftermath(r.record);
    s = r.state.phase === 'RESOLVED' ? advance(r.state) : r.state;
    if (s.phase === 'OVER') break;
  }
  // The sealed move for the *next* round (what a refresh would show).
  const next = s.phase === 'READY' ? (await adv.prepareRound(s)).hash : null;
  return { hashes, next, state: s };
}

describe('refresh recovery (deterministic replay)', () => {
  it('replaying the same decisions reproduces every seal, including the round in progress', async () => {
    const { state } = await simulate(BOTS.random!, 77);
    const decisions = state.history.map((r) => ({ move: r.player, decisionMs: r.decisionMs, windowMs: r.windowMs, timedOut: r.timedOut, selectionChanges: r.selectionChanges }));
    for (let k = 1; k < decisions.length; k++) {
      const a = await replay(77, decisions.slice(0, k));
      const b = await replay(77, decisions.slice(0, k));
      expect(a.hashes).toEqual(b.hashes);
      expect(a.next).toEqual(b.next); // a reload cannot re-roll the pending sealed move
    }
  });
});

describe('psychological signals', () => {
  it('are calm at the start and respond to real events only', async () => {
    const s0 = computeSignals(createGame(1), []);
    expect(s0).toEqual({ trust: 0, suspicion: 0, pressure: 0, escalation: 0 });
    const { state, adversary } = await simulate(BOTS.dove!, 5);
    const s = computeSignals(state, adversary.claims);
    for (const v of Object.values(s)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
  it('lies the player has seen raise suspicion', () => {
    let g = createGame(1);
    g = advance(resolveRound(sealAdversary(g, 'E', 'n', 'h'), { move: 'D', decisionMs: 1, windowMs: 12000, timedOut: false, selectionChanges: 0 }).state);
    const honest = computeSignals(g, [{ round: 1, claim: 'CLAIM_REAL', truthful: true }]);
    const lied = computeSignals(g, [{ round: 1, claim: 'CLAIM_DOWN', truthful: false }]);
    expect(lied.suspicion).toBeGreaterThan(honest.suspicion);
    expect(honest.trust).toBeGreaterThan(lied.trust);
  });
});

describe('voice catalog', () => {
  it('has stable, collision-free ids for every line', () => {
    const c = catalog();
    expect(new Set(c.map((e) => e.id)).size).toBe(c.length);
    expect(lineId('Choose.')).toBe(lineId('Choose.'));
    expect(lineId('Choose.')).not.toBe(lineId('Choose'));
  });
  it('paces subtitle-only lines like speech', () => {
    expect(speechSeconds('Choose.')).toBeGreaterThanOrEqual(1.6);
    expect(speechSeconds('If we both escalate, there is nothing left. If the tension climbs too far, the Deadhand decides for us.')).toBeGreaterThan(6);
  });
});

describe('declarations survive refresh', () => {
  it('replay with the same declarations reproduces every seal', async () => {
    const { Adversary } = await import('../src/ai/adversary');
    const { emptyProfile } = await import('../src/ai/types');
    const { Rng } = await import('../src/engine/rng');
    const { createGame, sealAdversary, resolveRound, advance } = await import('../src/engine/engine');
    const run = async (decl: ('CLAIM_DOWN' | 'CLAIM_REAL' | 'NONE')[]) => {
      const adv = new Adversary(emptyProfile(), new Rng(4242));
      adv.introLines();
      let s = createGame(4242);
      const hashes: string[] = [];
      for (let i = 0; i < 4; i++) {
        const prep = await adv.prepareRound(s, decl[i]!);
        hashes.push(prep.hash);
        s = sealAdversary(s, prep.move, prep.nonce, prep.hash);
        const res = resolveRound(s, { move: 'D', decisionMs: 5000, windowMs: 12000, timedOut: false, selectionChanges: 0 });
        s = res.state.phase === 'RESOLVED' ? advance(res.state) : res.state;
        if (s.phase === 'OVER') break;
      }
      return hashes;
    };
    const a = await run(['CLAIM_DOWN', 'NONE', 'CLAIM_REAL', 'CLAIM_DOWN']);
    const b = await run(['CLAIM_DOWN', 'NONE', 'CLAIM_REAL', 'CLAIM_DOWN']);
    expect(b).toEqual(a);
  });
});
