import { describe, expect, it } from 'vitest';
import { computeBelief } from '../src/ai/beliefs';
import { enumerateAllLines } from '../src/ai/phrases';
import { emptyProfile } from '../src/ai/types';
import { verifySeal } from '../src/engine/commit';
import type { Move, RoundRecord } from '../src/engine/types';
import { BOTS, adversaryScore, simulate, simulateCampaign } from '../src/sim/simulate';

const rec = (round: number, player: Move, adversary: Move): RoundRecord => ({
  round, player, adversary, kind: 'RESTRAINT', winner: null, exposed: null, leverageDelta: { player: 0, adversary: 0 },
  tensionBefore: 20, tensionAfter: 20, catastrophe: null, decisionMs: 6000, windowMs: 12000, timedOut: false, selectionChanges: 0, seal: { hash: 'h', nonce: 'n' },
});

describe('belief model', () => {
  it('starts uniform with low confidence', () => {
    const b = computeBelief({ history: [], claims: [], profile: emptyProfile(), claim: 'NONE', playerWarheads: 2 });
    expect(b.p.E).toBeCloseTo(1 / 3, 5);
    expect(b.confidence).toBeLessThan(0.2);
  });

  it('becomes confident a repeat stand-down player will stand down', () => {
    const h = [1, 2, 3, 4].map((r) => rec(r, 'D', 'S'));
    const b = computeBelief({ history: h, claims: [], profile: emptyProfile(), claim: 'NONE', playerWarheads: 2 });
    expect(b.p.D).toBeGreaterThan(0.6);
    expect(b.confidence).toBeGreaterThan(0.4);
  });

  it('assigns zero probability to escalation when the player has no warheads', () => {
    const h = [rec(1, 'E', 'D'), rec(2, 'E', 'D')];
    const b = computeBelief({ history: h, claims: [], profile: emptyProfile(), claim: 'NONE', playerWarheads: 0 });
    expect(b.p.E).toBe(0);
  });

  it('learns claim-conditional behaviour (the words model)', () => {
    const h = [rec(1, 'D', 'D'), rec(2, 'E', 'D'), rec(3, 'D', 'D'), rec(4, 'E', 'D')];
    const claims = [
      { round: 1, claim: 'CLAIM_REAL' as const, truthful: false },
      { round: 2, claim: 'CLAIM_DOWN' as const, truthful: true },
      { round: 3, claim: 'CLAIM_REAL' as const, truthful: false },
      { round: 4, claim: 'CLAIM_DOWN' as const, truthful: true },
    ];
    const ifReal = computeBelief({ history: h, claims, profile: emptyProfile(), claim: 'CLAIM_REAL', playerWarheads: 2 });
    const ifDown = computeBelief({ history: h, claims, profile: emptyProfile(), claim: 'CLAIM_DOWN', playerWarheads: 2 });
    expect(ifReal.p.D).toBeGreaterThan(ifDown.p.D);
    expect(ifDown.p.E).toBeGreaterThan(ifReal.p.E);
    expect(ifReal.weights.words).toBeGreaterThan(0.3);
  });
});

describe('adversary integrity', () => {
  it('every sealed move verifies at reveal, and every spoken line is in the enumerable catalog', async () => {
    const catalog = new Set(enumerateAllLines());
    for (const bot of Object.values(BOTS)) {
      for (let seed = 1; seed <= 15; seed++) {
        const { state, adversary, lines } = await simulate(bot, seed);
        for (const r of state.history) expect(await verifySeal(r.seal.hash, r.adversary, r.round, r.seal.nonce)).toBe(true);
        for (const l of lines) expect(catalog.has(l.text), `missing line: ${l.text}`).toBe(true);
        // Persona never regresses
        const order = ['DIPLOMAT', 'ANALYST', 'WITNESS'];
        const ps = adversary.traces.map((t) => order.indexOf(t.persona));
        expect([...ps].sort((a, b) => a - b)).toEqual(ps);
      }
    }
  });

  it('observations cite only rounds that support them', async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { state, adversary } = await simulate(BOTS.random!, seed);
      for (const t of adversary.traces) {
        if (!t.observation) continue;
        for (const r of t.observation.evidence) {
          expect(r).toBeLessThan(t.round); // only completed rounds
          expect(state.history.some((h) => h.round === r)).toBe(true);
        }
      }
    }
  });

  it('deterministic for a given seed', async () => {
    const a = await simulate(BOTS.random!, 42);
    const b = await simulate(BOTS.random!, 42);
    expect(a.state.history.map((r) => r.adversary)).toEqual(b.state.history.map((r) => r.adversary));
    expect(a.lines.map((l) => l.text)).toEqual(b.lines.map((l) => l.text));
  });
});

describe('adaptation (measured, not asserted by design)', () => {
  async function mean(bot: keyof typeof BOTS, adaptive: boolean, n = 200) {
    let s = 0;
    for (let i = 1; i <= n; i++) s += adversaryScore((await simulate(BOTS[bot]!, i, { adaptive })).state);
    return s / n;
  }
  it('adaptive adversary beats the non-adaptive baseline against predictable players', async () => {
    for (const bot of ['dove', 'bluffer', 'believer'] as const) {
      const adaptive = await mean(bot, true);
      const baseline = await mean(bot, false);
      expect(adaptive, bot).toBeGreaterThan(baseline);
    }
  });

  it('cross-encounter memory: later encounters exploit a repeat player harder', async () => {
    const camp = await simulateCampaign(BOTS.dove!, 9, 4);
    const firstRoundE = camp.map((r) => r.state.history[0]!.adversary !== 'D');
    // By the 4th encounter, the adversary threatens from round 1 against a known dove.
    expect(firstRoundE[3]).toBe(true);
  });
});
