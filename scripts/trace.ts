/** npm run trace -- <botKey> [seeds]  — one-line trace per seeded match. */
import { BOTS, simulate } from '../src/sim/simulate';
const key = process.argv[2] ?? 'hawk';
const seeds = Number(process.argv[3] ?? 8);
for (let s = 1; s <= seeds; s++) {
  const { state, adversary } = await simulate(BOTS[key]!, s);
  console.log(
    String(s).padStart(2), (state.verdict ?? '').padEnd(11),
    state.history.map((r) => `${r.round}:${r.player}${r.adversary} t${r.tensionAfter}${r.catastrophe ? '!' + r.catastrophe : ''}`).join(' '),
    '|', adversary.traces.map((t) => `${t.stance}:pE${t.belief.p.E.toFixed(2)}`).join(' '),
  );
}
