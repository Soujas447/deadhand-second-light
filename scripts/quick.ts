/** Fast balance check: `npm run quick` (300 seeded matches per bot, adaptive). */
import { BOTS, adversaryScore, simulate } from '../src/sim/simulate';

const N = Number(process.argv[2] ?? 300);
const keys = process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(BOTS);
for (const k of keys) {
  let s = 0, cat = 0, win = 0;
  for (let i = 0; i < N; i++) {
    const r = await simulate(BOTS[k]!, 1000 + i);
    const sc = adversaryScore(r.state);
    s += sc;
    if (r.state.verdict === 'CATASTROPHE') cat++;
    if (sc > 0) win++;
  }
  console.log(`${k.padEnd(14)} score ${(s / N).toFixed(2).padStart(6)}  adv-wins ${((win / N) * 100).toFixed(0).padStart(3)}%  catastrophe ${((cat / N) * 100).toFixed(1)}%`);
}
