/**
 * Does the arcade machine really learn? Scripted players play runs against the learning machine
 * and against one that aims and shields at random (same rules). The learning machine should hold
 * patterned players to fewer waves, and do no better than random against a random player.
 * Not human data.  Run: npx tsx scripts/arcade-eval.ts
 */
import { Rng } from '../src/engine/rng';
import { emptyMemory, remember, type Lane } from '../src/arcade/brain';
import { newRun, resolveAttack, resolveDefence, simulateRun, type LaneBot } from '../src/arcade/run';

const RUNS = Number(process.env.RUNS ?? 60);
const rnd = (rng: { next(): number }) => Math.floor(rng.next() * 3) as Lane;
const last = (rs: readonly { block: Lane | null }[]) => rs[rs.length - 1]?.block ?? null;
const notLast = (rs: readonly { block: Lane | null }[], rng: { next(): number }): Lane => {
  const l = last(rs);
  const opts = ([0, 1, 2] as Lane[]).filter((x) => x !== l);
  return opts[Math.floor(rng.next() * opts.length)]!;
};

export const BOTS: Record<string, LaneBot> = {
  'Favourite lane (left, 70%)': (v) => (v.rng.next() < 0.7 ? 0 : rnd(v.rng)),
  'Rotates L-M-R': (v) => (((v.turn === 'DEFEND' ? v.defence.length : v.attack.length) % 3) as Lane),
  'Follows the glitch': (v) => (v.turn === 'DEFEND' ? v.tell : rnd(v.rng)),
  'Never repeats': (v) => notLast(v.turn === 'DEFEND' ? v.defence : v.attack, v.rng),
  'Repeats after a success': (v) => {
    const rs = v.turn === 'DEFEND' ? v.defence : v.attack;
    const r = rs[rs.length - 1];
    if (!r || r.block === null) return rnd(v.rng);
    const ok = v.turn === 'DEFEND' ? r.block === r.target : r.block !== r.target;
    return ok ? r.block : rnd(v.rng);
  },
  'Random (control)': (v) => rnd(v.rng),
};

function randomMachine(bot: LaneBot, seed: number) {
  const rng = new Rng(seed), botRng = new Rng(seed ^ 0xabc);
  const s = newRun();
  while (!s.over && s.turns < 400) {
    if (s.turn === 'DEFEND') {
      const target = rnd(rng);
      const tell = rng.next() < 0.5 ? target : rnd(rng);
      resolveDefence(s, { target, tell, guess: 0, pBlocked: 0, reason: '' }, bot({ turn: 'DEFEND', tell, defence: s.defence, attack: s.attack, rng: botRng }));
    } else resolveAttack(s, rnd(rng), bot({ turn: 'ATTACK', tell: 1, defence: s.defence, attack: s.attack, rng: botRng }));
  }
  return s;
}

const isMain = process.argv[1]?.includes('arcade-eval');
if (isMain) {
  console.log(`Arcade evaluation · ${RUNS} runs per player · learning machine vs random machine · not human data\n`);
  console.log('| Player | Waves cleared (random) | Waves cleared (learning) | Turns survived (random) | Turns survived (learning) | It read you (learning) | 3rd run vs 1st, turns |');
  console.log('|---|---|---|---|---|---|---|');
  for (const [name, bot] of Object.entries(BOTS)) {
    let wR = 0, tR = 0, wL = 0, tL = 0, rd = 0, first = 0, third = 0;
    for (let i = 0; i < RUNS; i++) {
      const r = randomMachine(bot, 100 + i);
      wR += r.wave - 1; tR += r.turns;
      let mem = emptyMemory();
      for (let k = 0; k < 3; k++) {
        const s = simulateRun(bot, mem, new Rng(500 + i * 13 + k), new Rng(900 + i * 7 + k));
        if (k === 0) { wL += s.wave - 1; tL += s.turns; rd += s.reads / Math.max(1, s.turns); first += s.turns; }
        if (k === 2) third += s.turns;
        mem = remember(mem, s.defence, s.attack, s.score);
      }
    }
    console.log(`| ${name} | ${(wR / RUNS).toFixed(2)} | ${(wL / RUNS).toFixed(2)} | ${(tR / RUNS).toFixed(1)} | ${(tL / RUNS).toFixed(1)} | ${Math.round((100 * rd) / RUNS)}% | ${(third / RUNS).toFixed(1)} vs ${(first / RUNS).toFixed(1)} |`);
  }
}
