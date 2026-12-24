import { describe, expect, it } from 'vitest';
import { simulate, BOTS } from '../src/sim/simulate';
import { howItPlayedYou } from '../src/director/insight';
import { recordEncounter } from '../src/ai/profile';
import { emptyProfile } from '../src/ai/types';
import { FEINTS, RANK_TWIST, silentRoundFor } from '../src/director/career';
import type { Move } from '../src/engine/types';

describe('rank twists', () => {
  it('every rank names its twist', () => {
    for (const r of [5, 4, 3, 2, 1, 0]) expect(RANK_TWIST[r]?.text).toBeTruthy();
  });

  it('radio silence: in that round it makes no claim', async () => {
    for (let seed = 1; seed <= 12; seed++) {
      const silent = silentRoundFor(3, seed)!;
      expect(silent).toBeGreaterThanOrEqual(2);
      expect(silent).toBeLessThanOrEqual(4);
      const { adversary } = await simulate(BOTS.random!, seed, { silentRound: silent });
      expect(adversary.claims.find((c) => c.round === silent)!.claim).toBe('NONE');
    }
    expect(silentRoundFor(4, 1)).toBeUndefined();
  });

  it('fake glitches: from DEFCON 4 it can glitch on a true claim', async () => {
    expect(FEINTS[5]).toBe(0);
    let fakes = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { adversary } = await simulate(BOTS.random!, seed, { feints: FEINTS[4] });
      fakes += adversary.traces.filter((t) => t.tell.shown && t.truthful === true).length;
    }
    expect(fakes).toBeGreaterThan(0);
  });
});

describe('how it played you', () => {
  it('names the read round with the biggest swing, and a habit from memory', async () => {
    let profile = emptyProfile();
    let last;
    for (let i = 0; i < 3; i++) {
      last = await simulate(BOTS.hawk!, 50 + i, { profile });
      profile = recordEncounter(profile, last.state);
    }
    const { state, adversary } = last!;
    const reads = adversary.readsOf(state.history);
    const guesses = new Map<number, Move>(state.history.map((r) => [r.round, r.player]));
    const ins = howItPlayedYou(state.history, reads, guesses, profile);
    if (reads.length) expect(ins.key).toMatch(/^Round [IV]+: it guessed you would/);
    else expect(ins.key).toMatch(/never guessed you right/);
    expect(ins.habit).toMatch(/^It knows: /);
  });

  it('says so when it never read you', () => {
    const ins = howItPlayedYou([{ round: 1, player: 'E', adversary: 'D', leverageDelta: { player: 2, adversary: 0 } } as never], [], new Map(), emptyProfile());
    expect(ins.key).toMatch(/never guessed you right/);
    expect(ins.habit).toBeNull();
  });
});
