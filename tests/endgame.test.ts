import { describe, expect, it } from 'vitest';
import { computeBelief } from '../src/ai/beliefs';
import { loadProfile, recordEncounter } from '../src/ai/profile';
import { emptyProfile } from '../src/ai/types';
import { legalMoves } from '../src/engine/rules';
import type { Move } from '../src/engine/types';
import { simulateCampaign, type Bot, type BotView } from '../src/sim/simulate';

const legal = (v: BotView, m: Move): Move => (legalMoves(v.state.player).includes(m) ? m : 'S');
/** Found by the simulated playtest: hold both missiles, fire them in rounds 4 and 5. */
const hoarder: Bot = { name: 'hoarder', play: (v) => (v.round >= 4 ? legal(v, 'E') : legal(v, v.rng.next() < 0.5 ? 'S' : 'D')) };

describe('timing memory', () => {
  it('records what the player did in each round number', async () => {
    const [m1] = await simulateCampaign(hoarder, 3, 1);
    const p = recordEncounter(emptyProfile(), m1!.state);
    const total = p.roundMoves.reduce((s, d) => s + d.E + d.S + d.D, 0);
    expect(total).toBe(m1!.state.history.length);
    expect(p.roundMoves[3]!.E + p.roundMoves[4]!.E).toBeGreaterThan(0);
  });

  it('old saved profiles without it still load', () => {
    const old = { version: 1, encounters: 2, moveCounts: { E: 1, S: 4, D: 5 }, finalMoves: ['E'], lastVerdict: null, lateEscalations: 0, lastSeen: null };
    const store = { getItem: () => JSON.stringify(old), setItem: () => {}, removeItem: () => {} };
    const p = loadProfile(store);
    expect(p.encounters).toBe(2);
    expect(p.roundMoves).toHaveLength(5);
  });

  it('expects a late fire from someone who always fires late', () => {
    const prof = { ...emptyProfile(), encounters: 3, moveCounts: { E: 6, S: 5, D: 4 } };
    prof.roundMoves[4] = { E: 3, S: 0, D: 0 };
    const history = [1, 2, 3, 4].map((round) => ({
      round, player: (round % 2 ? 'S' : 'D') as Move, adversary: 'S' as Move, kind: 'RESTRAINT' as const, winner: null, exposed: null,
      leverageDelta: { player: 0, adversary: 0 }, tensionBefore: 20, tensionAfter: 20, catastrophe: null, decisionMs: 6000, windowMs: 12000, timedOut: false, selectionChanges: 0, seal: { hash: 'h', nonce: 'n' },
    }));
    const withTiming = computeBelief({ history, claims: [], profile: prof, claim: 'NONE', playerWarheads: 2 });
    const without = computeBelief({ history, claims: [], profile: { ...prof, roundMoves: emptyProfile().roundMoves }, claim: 'NONE', playerWarheads: 2 });
    expect(withTiming.p.E).toBeGreaterThan(without.p.E);
  });
});

describe('the Deadhand', () => {
  it('does not simply give in to a player who saves both missiles for the end', async () => {
    let wins = 0, ruin = 0;
    const N = 60;
    for (let i = 0; i < N; i++) {
      const s = (await simulateCampaign(hoarder, 7000 + i, 3))[2]!.state;
      if (s.verdict === 'PREVAILED') wins++;
      if (s.verdict === 'CATASTROPHE') ruin++;
    }
    // Before the fix it caved: the hoarder won 88-97% of third matches.
    expect(wins / N).toBeLessThan(0.7);
    expect(ruin / N).toBeGreaterThan(0.25);
  }, 60_000);
});
