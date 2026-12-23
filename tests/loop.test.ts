import { describe, expect, it } from 'vitest';
import { Adversary } from '../src/ai/adversary';
import { emptyProfile } from '../src/ai/types';
import { verifyPrediction, verifySeal } from '../src/engine/commit';
import { advance, createGame, resolveRound, sealAdversary } from '../src/engine/engine';
import { nearMiss } from '../src/engine/preview';
import { Rng } from '../src/engine/rng';
import type { Move, PlayerDecision } from '../src/engine/types';
import { emptyCareer, recordMatch } from '../src/director/career';
import { BOTS, simulate } from '../src/sim/simulate';

const dec = (move: Move): PlayerDecision => ({ move, decisionMs: 1000, windowMs: 12000, timedOut: false, selectionChanges: 0 });

describe('the mind duel: its sealed guess of your move', () => {
  it('is committed before the player chooses and verifies at the reveal', async () => {
    const adv = new Adversary(emptyProfile(), new Rng(42));
    let s = createGame(42);
    for (const move of ['D', 'S', 'E', 'D', 'S'] as Move[]) {
      const prep = await adv.prepareRound(s); // the player's move does not exist yet
      const round = s.round + 1;
      expect(await verifyPrediction(prep.prediction.hash, prep.prediction.move, round, prep.prediction.nonce)).toBe(true);
      // Domain-separated from the move seal: one cannot be passed off as the other.
      expect(await verifySeal(prep.prediction.hash, prep.prediction.move, round, prep.prediction.nonce)).toBe(false);
      expect(prep.trace.predicted).toBe(prep.prediction.move);
      s = sealAdversary(s, prep.move, prep.nonce, prep.hash);
      const res = resolveRound(s, dec(move));
      s = res.state.phase === 'RESOLVED' ? advance(res.state) : res.state;
      if (s.phase === 'OVER') break;
    }
  });

  it('never guesses a move the player cannot make', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = await simulate(BOTS.hawk!, seed);
      for (const t of r.adversary.traces) {
        const before = r.state.history.filter((x) => x.round < t.round && x.player === 'E').length;
        if (before >= 2) expect(t.predicted).not.toBe('E');
      }
    }
  });

  it('reads predictable players and is near chance against random play', async () => {
    const rate = async (bot: keyof typeof BOTS) => {
      let hit = 0;
      let n = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const r = await simulate(BOTS[bot]!, seed * 7919);
        hit += r.adversary.readsOf(r.state.history).length;
        n += r.state.history.length;
      }
      return hit / n;
    };
    expect(await rate('dove')).toBeGreaterThan(0.9);
    expect(await rate('bluffer')).toBeGreaterThan(0.7);
    const random = await rate('random');
    expect(random).toBeGreaterThan(0.2);
    expect(random).toBeLessThan(0.5);
  });

  it('does not change its decisions or its tells (separate random stream)', async () => {
    // Two adversaries on the same seed must make identical moves; the guess is read-only.
    const a = await simulate(BOTS.truthTeller!, 99);
    const b = await simulate(BOTS.truthTeller!, 99);
    expect(a.adversary.traces.map((t) => [t.move, t.claim, t.tell.shown])).toEqual(b.adversary.traces.map((t) => [t.move, t.claim, t.tell.shown]));
  });
});

describe('difficulty: higher ranks leak less', () => {
  it('a lower tell scale shows fewer tells on lies', async () => {
    const leaks = async (tellScale: number) => {
      let shown = 0;
      let lies = 0;
      for (let seed = 1; seed <= 80; seed++) {
        const adv = new Adversary(emptyProfile(), new Rng(seed), { adaptive: true }, { tellScale });
        let s = createGame(seed);
        while (s.phase !== 'OVER') {
          const prep = await adv.prepareRound(s, 'CLAIM_DOWN');
          if (prep.trace.truthful === false) {
            lies++;
            if (prep.tell.shown) shown++;
          }
          s = sealAdversary(s, prep.move, prep.nonce, prep.hash);
          const res = resolveRound(s, dec('D'));
          adv.aftermath(res.record);
          s = res.state.phase === 'RESOLVED' ? advance(res.state) : res.state;
        }
      }
      return shown / Math.max(1, lies);
    };
    expect(await leaks(0.5)).toBeLessThan((await leaks(1)) - 0.15);
  });
});

describe('the ladder', () => {
  it('climbs on a win, falls on a loss, holds on a draw, and breaks the Deadhand past DEFCON 1', () => {
    let c = emptyCareer();
    expect(c.rank).toBe(5);
    const day = new Date('2027-01-10T12:00:00Z');
    c = recordMatch(c, 'PREVAILED', 2, 5, day).after;
    expect(c.rank).toBe(4);
    c = recordMatch(c, 'PARITY', 2, 5, day).after;
    expect(c.rank).toBe(4);
    c = recordMatch(c, 'YIELDED', 2, 5, day).after;
    expect(c.rank).toBe(5);
    c = recordMatch(c, 'CATASTROPHE', 2, 5, day).after;
    expect(c.rank).toBe(5); // floor
    for (let i = 0; i < 5; i++) c = recordMatch(c, 'PREVAILED', 1, 5, day).after;
    expect(c.rank).toBe(0);
    expect(c.best).toBe(0);
    expect(c.winStreak).toBe(5);
    c = recordMatch(c, 'YIELDED', 1, 5, day).after;
    expect(c.rank).toBe(0); // once broken, stays broken
    expect(c.winStreak).toBe(0);
    expect(c.reads).toBe(2 * 4 + 5 + 1);
  });

  it('counts consecutive days, not matches', () => {
    let c = emptyCareer();
    c = recordMatch(c, 'PREVAILED', 0, 5, new Date('2027-01-10T09:00:00Z')).after;
    c = recordMatch(c, 'PREVAILED', 0, 5, new Date('2027-01-10T23:00:00Z')).after;
    expect(c.dayStreak).toBe(1);
    c = recordMatch(c, 'YIELDED', 0, 5, new Date('2027-01-11T08:00:00Z')).after;
    expect(c.dayStreak).toBe(2);
    c = recordMatch(c, 'YIELDED', 0, 5, new Date('2027-01-13T08:00:00Z')).after;
    expect(c.dayStreak).toBe(1);
  });
});

describe('so close: the one move that would have won', () => {
  const play = (pairs: [Move, Move][]) => {
    let s = createGame(1);
    for (const [p, a] of pairs) {
      s = sealAdversary(s, a, 'n', 'h');
      s = resolveRound(s, dec(p)).state;
      if (s.phase === 'RESOLVED') s = advance(s);
    }
    return s;
  };

  it('finds a single swap that wins, verified by replaying the real engine', () => {
    const s = play([['D', 'S'], ['D', 'D'], ['S', 'S'], ['D', 'D'], ['D', 'S']]);
    expect(s.verdict).toBe('YIELDED');
    const m = nearMiss(s.history, 1)!;
    expect(m).not.toBeNull();
    const alt = play(s.history.map((r) => [r.round === m.round ? m.to : r.player, r.adversary]));
    expect(alt.verdict).toBe('PREVAILED');
    expect([alt.player.leverage, alt.adversary.leverage]).toEqual([m.you, m.it]);
  });

  it('says nothing after a win', () => {
    const s = play([['E', 'D'], ['D', 'D'], ['D', 'D'], ['D', 'D'], ['D', 'D']]);
    expect(s.verdict).toBe('PREVAILED');
    expect(nearMiss(s.history, 1)).toBeNull();
  });
});

describe('so close after a catastrophe', () => {
  it('names a real alternative: replaying it avoids the catastrophe (or wins)', () => {
    const run = (pairs: [Move, Move][]) => {
      let s = createGame(1);
      for (const [p, a] of pairs) {
        s = sealAdversary(s, a, 'n', 'h');
        s = resolveRound(s, dec(p)).state;
        if (s.phase === 'RESOLVED') s = advance(s);
        if (s.phase === 'OVER') break;
      }
      return s;
    };
    // Five mutual bluffs: danger 20 + 16 x 5 = 100, the Deadhand fires in round V.
    const pairs: [Move, Move][] = [['S', 'S'], ['S', 'S'], ['S', 'S'], ['S', 'S'], ['S', 'S']];
    const s = run(pairs);
    expect(s.verdict).toBe('CATASTROPHE');
    const m = nearMiss(s.history, 1)!;
    expect(m).not.toBeNull();
    const alt = run(pairs.map(([p, a], i) => [i + 1 === m.round ? m.to : p, a]));
    expect(alt.verdict).not.toBe('CATASTROPHE');
    if (m.kind === 'WIN') expect(alt.verdict).toBe('PREVAILED');
  });
});
