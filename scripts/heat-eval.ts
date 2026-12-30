/**
 * HEAT evaluation (SIMULATED players, not humans).
 *
 * Each simulated player does 12 getaways. Before each one the police place one
 * roadblock. We count how often the player's chosen exit was the blocked one:
 *   - LEARNING police: roadblock sampled from the brain's prediction
 *   - RANDOM police:   roadblock at a random exit (25% by chance)
 * Same player choices, same bank locations, so the only difference is the brain.
 *
 *   npx tsx scripts/heat-eval.ts
 */
import { writeFileSync } from 'node:fs';
import { emptyMemory, learn, placeRoadblocks, predict } from '../src/heat/brain';
import { EXIT_NAMES, bankSpots, exitOrder, type Exit } from '../src/heat/city';

function seeded(seed: number) {
  let s = seed >>> 0; // mulberry32
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Policy = (i: number, order: Exit[], last: Exit | -1, r: () => number, p: number[]) => Exit;
const lowest = (p: number[]) => p.indexOf(Math.min(...p)) as Exit;
const any = (r: () => number) => Math.floor(r() * 4) as Exit;

const PLAYERS: [string, Policy][] = [
  ['Favourite exit (Docks 80%)', (_i, _o, _l, r) => (r() < 0.8 ? 2 : any(r))],
  ['Always the nearest exit', (_i, o) => o[0]!],
  ['Nearest or 2nd nearest', (_i, o, _l, r) => (r() < 0.5 ? o[0]! : o[1]!)],
  ['Same as last time (75%)', (_i, _o, l, r) => (l !== -1 && r() < 0.75 ? l : any(r))],
  ['Rotates Bridge→Tunnel→Docks→Highway', (i) => (i % 4) as Exit],
  ['Avoids last exit, else random', (_i, _o, l, r) => {
    let e = any(r);
    while (e === l) e = any(r);
    return e;
  }],
  ['Reads its odds, takes the lowest', (_i, _o, _l, _r, p) => lowest(p)],
  ['Takes the lowest 70%, else random', (_i, _o, _l, r, p) => (r() < 0.7 ? lowest(p) : any(r))],
  ['Random (control)', (_i, _o, _l, r) => any(r)],
];

const SEEDS = 400;
const JOBS = 12;
const spots = bankSpots();
const rows: string[] = [];
console.log('SIMULATED players. Blocked = the exit they chose had the roadblock.\n');
for (const [name, policy] of PLAYERS) {
  let learnHit = 0;
  let randHit = 0;
  let n = 0;
  for (let s = 0; s < SEEDS; s++) {
    const r = seeded(1000 + s);
    const rb = seeded(9000 + s * 7919);
    const rr = seeded(50000 + s * 104729);
    const mem = emptyMemory();
    let last: Exit | -1 = -1;
    for (let i = 0; i < JOBS; i++) {
      const b = spots[Math.floor(r() * spots.length)]!;
      const order = exitOrder(b.x, b.z);
      const pred = predict(mem, order);
      const choice = policy(i, order, last, r, pred);
      const block = placeRoadblocks(pred, 1, rb);
      if (block.includes(choice)) learnHit++;
      if (Math.floor(rr() * 4) === choice) randHit++;
      n++;
      learn(mem, order, choice);
      last = choice;
    }
  }
  const L = (100 * learnHit) / n;
  const R = (100 * randHit) / n;
  rows.push(`| ${name} | ${R.toFixed(0)}% | **${L.toFixed(0)}%** | ${(L / R).toFixed(1)}× |`);
  console.log(`${name.padEnd(40)} random ${R.toFixed(0).padStart(3)}%   learning ${L.toFixed(0).padStart(3)}%`);
}

const md = `# HEAT: does the police brain learn? (SIMULATED players)

These are **simulated players, not humans**. Each one does ${JOBS} getaways, ${SEEDS} times over.
Before each getaway the police put up **one** roadblock (the real game uses 1 at jobs 1–2, 2 from job 3).
"Blocked" means the exit the player chose had the roadblock on it.

| Simulated player | Random police | Learning police | Lift |
|---|---|---|---|
${rows.join('\n')}

How to read it: random roadblocks hit any player 25% of the time. The learning
police hit habitual players far more often, and stay near chance against the
random control, so it is reading habits, not cheating. Exits used: ${EXIT_NAMES.join(', ')}.

Regenerate: \`npx tsx scripts/heat-eval.ts\`
`;
writeFileSync('docs/HEAT_EVAL.md', md);
console.log('\nwrote docs/HEAT_EVAL.md');
