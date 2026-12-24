import { describe, expect, it } from 'vitest';
import { Adversary } from '../src/ai/adversary';
import { CLAIMS, emptyProfile, type Claim } from '../src/ai/types';
import { advance, createGame, playerLegalMoves, resolveRound, sealAdversary } from '../src/engine/engine';
import { Rng } from '../src/engine/rng';
import type { Move, PlayerDecision } from '../src/engine/types';
import { emptyCareer, recordOrders } from '../src/director/career';
import { FILES, ORDERS, completed, filesUnlocked, openOrders, type OrderCtx } from '../src/director/orders';

const dec = (move: Move): PlayerDecision => ({ move, decisionMs: 1000, windowMs: 12000, timedOut: false, selectionChanges: 0 });

/** One full match with random moves and random words, returning the order context after every round. */
async function playRandom(seed: number): Promise<{ mid: OrderCtx[]; end: OrderCtx; adv: Adversary }> {
  const pick = new Rng(seed ^ 0x51f0);
  const adv = new Adversary(emptyProfile(), new Rng(seed));
  adv.introLines();
  let s = createGame(seed);
  const declarations: Claim[] = [];
  const mid: OrderCtx[] = [];
  const ctx = (): OrderCtx => ({ history: s.history, declarations, reads: adv.readsOf(s.history), tellsCaught: adv.caughtTells(s.history), verdict: s.verdict, player: s.player, adversary: s.adversary });
  while (s.phase !== 'OVER') {
    const said = CLAIMS[Math.floor(pick.next() * 3)]!;
    declarations.push(said);
    const prep = await adv.prepareRound(s, said);
    s = sealAdversary(s, prep.move, prep.nonce, prep.hash);
    const legal = playerLegalMoves(s);
    const res = resolveRound(s, dec(legal[Math.floor(pick.next() * legal.length)]!));
    adv.aftermath(res.record);
    s = res.state.phase === 'RESOLVED' ? advance(res.state) : res.state;
    if (s.phase !== 'OVER') mid.push(ctx());
  }
  return { mid, end: ctx(), adv };
}

describe('orders and files', () => {
  it('has one file per order, and offers the first three not yet done', () => {
    expect(FILES.length).toBe(ORDERS.length);
    expect(new Set(ORDERS.map((o) => o.id)).size).toBe(ORDERS.length);
    expect(openOrders([]).map((o) => o.id)).toEqual(ORDERS.slice(0, 3).map((o) => o.id));
    expect(openOrders([ORDERS[1]!.id]).map((o) => o.id)).toEqual([ORDERS[0]!.id, ORDERS[2]!.id, ORDERS[3]!.id]);
    expect(openOrders(ORDERS.map((o) => o.id))).toEqual([]);
  });

  it('unlocks files in story order and never twice for the same order', () => {
    let c = emptyCareer();
    let r = recordOrders(c, ['fool1', 'word']);
    expect(r.fresh).toEqual(['fool1', 'word']);
    c = r.career;
    r = recordOrders(c, ['word', 'finish']);
    expect(r.fresh).toEqual(['finish']);
    expect(filesUnlocked(r.career.orders)).toBe(3);
    expect(filesUnlocked(['not-an-order'])).toBe(0);
  });

  it('every order can really be completed in play, and match-result orders never tick mid-match', async () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 600 && seen.size < ORDERS.length; seed++) {
      const { mid, end, adv } = await playRandom(seed);
      for (const c of mid) {
        expect(c.verdict).toBeNull();
        for (const id of completed(ORDERS, c)) {
          expect(['finish', 'win', 'peace', 'honest', 'clean', 'ghost']).not.toContain(id);
        }
      }
      for (const id of completed(ORDERS, end)) seen.add(id);
      // The live tally of caught tells is a subset of the full one (which includes the last round).
      for (const r of adv.tellsCaught) expect(end.tellsCaught).toContain(r);
    }
    expect([...ORDERS.map((o) => o.id)].filter((id) => !seen.has(id))).toEqual([]);
  }, 60000);
});
