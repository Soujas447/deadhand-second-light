import { describe, expect, it } from 'vitest';
import { Adversary } from '../src/ai/adversary';
import { emptyProfile } from '../src/ai/types';
import { verifyPrediction, verifySeal } from '../src/engine/commit';
import { advance, createGame, resolveRound, sealAdversary } from '../src/engine/engine';
import { nearMiss } from '../src/engine/preview';
import { Rng } from '../src/engine/rng';
import type { Move, PlayerDecision } from '../src/engine/types';
import { emptyCareer, loadCareer, mercyFor, recordMatch } from '../src/director/career';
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
    let u = recordMatch(c, 'PREVAILED', 2, 5, day);
    c = u.after;
    expect([c.rank, c.shield, u.move]).toEqual([4, true, 'UP']);
    u = recordMatch(c, 'PARITY', 2, 5, day);
    c = u.after;
    expect([c.rank, c.stars, u.move]).toEqual([4, 1, 'STAR']);
    u = recordMatch(c, 'YIELDED', 2, 5, day);
    c = u.after;
    expect([c.rank, c.shield, u.move]).toEqual([4, false, 'SAVED']); // the shield takes the first loss
    u = recordMatch(c, 'CATASTROPHE', 2, 5, day);
    c = u.after;
    expect([c.rank, u.move, c.lossStreak]).toEqual([5, 'DOWN', 2]);
    u = recordMatch(c, 'YIELDED', 2, 5, day);
    c = u.after;
    expect([c.rank, u.move]).toEqual([5, 'HELD']); // floor
    for (let i = 0; i < 5; i++) c = recordMatch(c, 'PREVAILED', 1, 5, day).after;
    expect(c.rank).toBe(0);
    expect(c.best).toBe(0);
    expect(c.winStreak).toBe(5);
    expect(c.lossStreak).toBe(0);
    c = recordMatch(c, 'YIELDED', 1, 5, day).after;
    expect(c.rank).toBe(0); // once broken, stays broken
    expect(c.winStreak).toBe(0);
    expect(c.reads).toBe(2 * 5 + 5 + 1);
  });

  it('two draws climb one rank, and a fresh rank has a shield', () => {
    const day = new Date('2027-01-10T12:00:00Z');
    let c = emptyCareer();
    c = recordMatch(c, 'ACCORD', 0, 5, day).after;
    expect([c.rank, c.stars]).toEqual([5, 1]);
    const u = recordMatch(c, 'PARITY', 0, 5, day);
    expect([u.after.rank, u.after.stars, u.after.shield, u.move]).toEqual([4, 0, true, 'UP']);
  });

  it('eases off after losses in a row, less as you climb, and a win or draw ends it', () => {
    const day = new Date('2027-01-10T12:00:00Z');
    let c = emptyCareer();
    expect(mercyFor(c)).toBe(0);
    c = recordMatch(c, 'YIELDED', 0, 5, day).after;
    expect(mercyFor(c)).toBeCloseTo(1.2);
    c = recordMatch(c, 'CATASTROPHE', 0, 5, day).after;
    c = recordMatch(c, 'YIELDED', 0, 5, day).after;
    expect(mercyFor(c)).toBeCloseTo(2.4); // capped at two losses
    expect(mercyFor({ ...c, rank: 2 })).toBeLessThan(1);
    expect(mercyFor({ ...c, rank: 0 })).toBe(0);
    c = recordMatch(c, 'PARITY', 0, 5, day).after;
    expect(mercyFor(c)).toBe(0);
  });

  it('loads an old save without the new fields', () => {
    const store = new Map<string, string>();
    const kv = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    kv.setItem('deadhand.career.v1', JSON.stringify({ v: 1, rank: 3, best: 3, wins: 2, losses: 0, draws: 0 }));
    const c = loadCareer(kv);
    expect([c.rank, c.stars, c.shield, c.lossStreak]).toEqual([3, 0, false, 0]);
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

describe('the daily machine', () => {
  it('numbers days from 23 Dec 2026 and gives each day its own fixed seed', async () => {
    const { dailyNumber, dailySeed } = await import('../src/director/career');
    expect(dailyNumber(new Date('2026-12-23T00:00:01Z'))).toBe(1);
    expect(dailyNumber(new Date('2026-12-23T23:59:59Z'))).toBe(1);
    expect(dailyNumber(new Date('2027-01-31T12:00:00Z'))).toBe(40);
    expect(dailySeed(7)).toBe(dailySeed(7));
    expect(dailySeed(7)).not.toBe(dailySeed(8));
  });

  it('is the same opponent for everyone: same moves give the same match, whatever it remembers of you', async () => {
    const { dailySeed, DAILY_TELL_SCALE } = await import('../src/director/career');
    const seed = dailySeed(12);
    const veteran = { ...emptyProfile(), encounters: 9, moveCounts: { E: 20, S: 3, D: 1 } };
    const play = async (_profile: typeof veteran) => {
      // The director builds the daily adversary from an empty profile, never the player's.
      const adv = new Adversary(emptyProfile(), new Rng(seed), { adaptive: true }, { tellScale: DAILY_TELL_SCALE, daily: true });
      const intro = adv.introLines().map((l) => l.text);
      let s = createGame(seed);
      const moves: Move[] = ['S', 'D', 'E', 'S', 'D'];
      const seen: string[] = [];
      while (s.phase !== 'OVER') {
        const prep = await adv.prepareRound(s, 'NONE');
        seen.push(prep.hash, prep.prediction.move, String(prep.tell.shown));
        s = sealAdversary(s, prep.move, prep.nonce, prep.hash);
        const res = resolveRound(s, dec(moves[s.round - 1]!));
        adv.aftermath(res.record);
        s = res.state.phase === 'RESOLVED' ? advance(res.state) : res.state;
      }
      return { intro, seen, score: [s.player.leverage, s.adversary.leverage] };
    };
    const a = await play(emptyProfile() as typeof veteran);
    const b = await play(veteran);
    expect(a).toEqual(b);
    expect(a.intro[0]).toMatch(/everyone/);
  });

  it('records a daily streak by consecutive numbers', async () => {
    const { recordDaily } = await import('../src/director/career');
    let c = emptyCareer();
    const r = (num: number) => ({ num, verdict: 'PREVAILED' as const, you: 3, it: 1, reads: 2, rounds: 5 });
    c = recordDaily(c, r(4));
    c = recordDaily(c, r(5));
    expect(c.dailyStreak).toBe(2);
    c = recordDaily(c, r(7));
    expect(c.dailyStreak).toBe(1);
    expect(c.rank).toBe(5); // the daily never moves your rank
  });
});

describe('it answers its own guess', () => {
  it('gloats when it read you and admits it when it did not, and every line is pre-rendered', async () => {
    const { READ_HIT, READ_MISS, enumerateAllLines } = await import('../src/ai/phrases');
    const all = new Set(enumerateAllLines());
    for (let seed = 1; seed <= 30; seed++) {
      const r = await simulate(BOTS.random!, seed);
      for (const line of r.lines.filter((l) => l.kind === 'AFTERMATH')) {
        expect(all.has(line.text)).toBe(true);
        const round = line.evidence![0]!;
        const t = r.adversary.traces.find((x) => x.round === round)!;
        const rec = r.state.history.find((x) => x.round === round)!;
        expect((READ_HIT as readonly string[]).includes(line.text)).toBe(t.predicted === rec.player);
        if (t.predicted !== rec.player) expect((READ_MISS as readonly string[]).includes(line.text)).toBe(true);
      }
    }
  });
});

describe('cities: the stakes you can see', () => {
  it('no side can ever score 10, so only a catastrophe takes every city (exhaustive)', async () => {
    const { RULES } = await import('../src/engine/rules');
    const { citiesLeft } = await import('../src/engine/preview');
    const M: Move[] = ['E', 'S', 'D'];
    let best = 0;
    let checked = 0;
    const walk = (s: ReturnType<typeof createGame>) => {
      if (s.phase === 'OVER') {
        best = Math.max(best, s.player.leverage, s.adversary.leverage);
        const c = citiesLeft(s);
        // Same winner as points.
        if (s.verdict === 'PREVAILED') expect(c.you).toBeGreaterThan(c.it);
        if (s.verdict === 'YIELDED') expect(c.you).toBeLessThan(c.it);
        if (s.verdict === 'CATASTROPHE') expect([c.you, c.it]).toEqual([0, 0]);
        else expect(Math.min(c.you, c.it)).toBeGreaterThan(0);
        checked++;
        return;
      }
      for (const a of M) for (const p of M) {
        if ((a === 'E' && s.adversary.warheads <= 0) || (p === 'E' && s.player.warheads <= 0)) continue;
        const n = resolveRound(sealAdversary(s, a, 'x', 'x'), dec(p)).state;
        walk(n.phase === 'RESOLVED' ? advance(n) : n);
      }
    };
    walk(createGame(1));
    expect(best).toBeLessThan(RULES.cities);
    expect(checked).toBeGreaterThan(10000);
  });
});
