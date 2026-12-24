/**
 * Simulated new-player playtest. Ten made-up personas, each a noisy, human-like way a first-time
 * player might play, face the real adaptive adversary. These are NOT human playtests: they show
 * how the game treats each style (does it win ever, does anything happen, does the AI read it),
 * not whether a person enjoys it.  Run: npx tsx scripts/playtest.ts
 */
import { simulate, simulateCampaign, type Bot, type BotView } from '../src/sim/simulate';
import { legalMoves } from '../src/engine/rules';
import type { Move } from '../src/engine/types';

const N = 300;
const legal = (v: BotView, m: Move): Move => (legalMoves(v.state.player).includes(m) ? m : 'S');
const pick = (v: BotView, w: [number, number, number]): Move => {
  const r = v.rng.next() * (w[0] + w[1] + w[2]);
  return legal(v, r < w[0] ? 'E' : r < w[0] + w[1] ? 'S' : 'D');
};
const noisy = (v: BotView, m: Move, p = 0.2): Move => (v.rng.next() < p ? pick(v, [1, 1, 1]) : legal(v, m));

const PERSONAS: Record<string, Bot> = {
  'Cautious Casey (scared, mostly backs off)': { name: '', play: (v) => pick(v, [1, 2, 7]) },
  'Masher Max (random buttons, ignores words)': { name: '', play: (v) => pick(v, [1, 1, 1]) },
  'Trigger Tia (fires early, then bluffs)': { name: '', play: (v) => noisy(v, v.round <= 2 ? 'E' : 'S', 0.15) },
  'Honest Hana (says her move, does it)': {
    name: '',
    declare: (v) => (v.rng.next() < 0.5 ? 'CLAIM_DOWN' : 'NONE'),
    play: (v) => (v.declared === 'CLAIM_DOWN' ? 'D' : pick(v, [0, 3, 1])),
  },
  'Sneaky Sam (promises peace, fires)': {
    name: '',
    declare: () => 'CLAIM_DOWN',
    play: (v) => noisy(v, v.round === 1 || v.round === 3 ? 'E' : 'D', 0.15),
  },
  'Believer Ben (counters what it says)': {
    name: '',
    play: (v) => noisy(v, v.claim === 'CLAIM_DOWN' ? 'E' : v.claim === 'CLAIM_REAL' ? 'D' : 'S', 0.15),
  },
  'Copycat Cleo (copies its last move)': {
    name: '',
    play: (v) => noisy(v, v.history.length ? v.history[v.history.length - 1]!.adversary : 'S', 0.15),
  },
  'Saver Sol (saves missiles for the double round)': {
    name: '',
    play: (v) => (v.round >= 4 ? legal(v, 'E') : pick(v, [0, 1, 1])),
  },
  'Sharp Tao (gamer, watches for tells)': {
    name: '',
    play: (v) => {
      if (v.tell) return v.claim === 'CLAIM_DOWN' ? legal(v, 'E') : 'S';
      if (v.claim === 'CLAIM_REAL') return 'D';
      return pick(v, [1, 2, 2]);
    },
  },
  'Pattern Pat (S, D, S, D, fire)': { name: '', play: (v) => noisy(v, (['S', 'D', 'S', 'D', 'E'] as Move[])[v.round - 1]!, 0.1) },
};

const pct = (x: number) => `${Math.round(x * 100)}%`;
const dead = new Set(['STANDOFF', 'RESTRAINT', 'BLUFF_IGNORED']);

const WARM = Number(process.env.WARMTH ?? 0.6); // DEFCON 5, where every new player starts
console.log(`Simulated playtest · ${N} first matches per persona at DEFCON 5 (warmth ${WARM}) · match 3 at full strength\n`);
console.log('| Persona | Win | Draw | Lose | World ends | Rounds with no effect | Read / 5 | Win in match 3 |');
console.log('|---|---|---|---|---|---|---|---|');
for (const [name, bot] of Object.entries(PERSONAS)) {
  let win = 0, draw = 0, lose = 0, cat = 0, deadR = 0, rounds = 0, reads = 0, win3 = 0;
  for (let i = 0; i < N; i++) {
    const { state, adversary } = await simulate(bot, 1000 + i, { warmth: WARM });
    const v = state.verdict;
    if (v === 'PREVAILED') win++;
    else if (v === 'YIELDED') lose++;
    else if (v === 'CATASTROPHE') cat++;
    else draw++;
    for (const r of state.history) {
      rounds++;
      if (dead.has(r.kind)) deadR++;
    }
    reads += adversary.readsOf(state.history).length;
  }
  // Same persona, third match in a row: the machine now remembers it.
  for (let i = 0; i < N / 3; i++) {
    const camp = await simulateCampaign(bot, 5000 + i, 3);
    if (camp[2]!.state.verdict === 'PREVAILED') win3++;
  }
  console.log(`| ${name} | ${pct(win / N)} | ${pct(draw / N)} | ${pct(lose / N)} | ${pct(cat / N)} | ${pct(deadR / rounds)} | ${(reads / N).toFixed(1)} | ${pct(win3 / (N / 3))} |`);
}
