/** THE CROWD with SIMULATED players: npx tsx scripts/crowd-eval.ts. Is the best disguise really to drive like yourself? */
import { bankSpots, blocks, exitOrder, walls } from '../src/heat/city';
import { emptyMemory, learn } from '../src/heat/brain';
import { Crowd, STEP, atGate, imagineRoute, type Route } from '../src/heat/crowd';

let seed = 11;
const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const solid = [...blocks(), ...walls()];
const banks = bankSpots();
type Style = { name: string; pace: number; nitro: number; known: boolean; crash: number; hold: number };
const styles: Style[] = [
  { name: 'old route, brakes as usual', pace: 1, nitro: 0, known: true, crash: 0.02, hold: 0 },
  { name: 'old route, holds half', pace: 1, nitro: 0, known: true, crash: 0.02, hold: 0.5 },
  { name: 'old route, never flinches', pace: 1, nitro: 0, known: true, crash: 0.02, hold: 1 },
  { name: 'old route, hits things', pace: 1, nitro: 0, known: true, crash: 0.15, hold: 0.5 },
  { name: 'old route, nitro all the way', pace: 1.3, nitro: 1, known: true, crash: 0.05, hold: 0 },
  { name: 'new route, calmly', pace: 1, nitro: 0, known: false, crash: 0.02, hold: 0.5 },
  { name: 'new route, nitro', pace: 1.3, nitro: 1, known: false, crash: 0.05, hold: 0 },
];
for (const st of styles) {
  let held = 0, flinched = 0, open = 0, wanted = 0, steps = 0;
  const N = 50;
  for (let n = 0; n < N; n++) {
    const mem = emptyMemory();
    const routes: Route[] = [];
    for (let i = 0; i < 4; i++) {
      const b = banks[Math.floor(rng() * banks.length)]!;
      const r = { ...imagineRoute(mem, b, solid, rng), real: true };
      routes.push(r);
      learn(mem, exitOrder(b.x, b.z), r.exit);
    }
    const bank = routes[3]!.bank;
    const c = new Crowd(routes, mem, bank, solid, rng);
    let mine = routes[3]!;
    if (!st.known) for (let k = 0; k < 20 && c.selves.some((s) => s.route.exit === mine.exit); k++) mine = imagineRoute(emptyMemory(), bank, solid, rng);
    const p = mine.pts;
    let brave = true;
    for (let t = 0; ; t += 0.05) {
      const k = Math.floor((Math.max(0, t - 1) * st.pace) / STEP) * 2;
      if (k + 3 >= p.length) break;
      const x = p[k]!, z = p[k + 1]!;
      if (atGate(x, z)) break;
      // it brakes where the recorded drive lost speed, unless it is holding its line in the light
      const v = (j: number) => Math.hypot(p[j + 2]! - p[j]!, p[j + 3]! - p[j + 1]!) / STEP;
      const brakes = k > 1 && v(k) < v(k - 2) - 1.2;
      c.step(0.05, { x, z, speed: 30, nitro: rng() < st.nitro, sliding: false, braking: brakes && !(c.light === 'on' && brave), crashed: rng() < st.crash * 0.05 }, []);
      if (c.event === 'coming') brave = rng() < st.hold;
      if (c.event === 'held') held++;
      if (c.event === 'flinched') flinched++;
      steps++;
      if (c.wanted) wanted++;
    }
    if (!c.wanted) open++;
  }
  console.log(`${st.name.padEnd(30)} gate open ${String(Math.round((100 * open) / N)).padStart(3)}%   prime suspect ${String(Math.round((100 * wanted) / steps)).padStart(3)}% of the time   lights held ${(held / N).toFixed(1)}, flinched ${(flinched / N).toFixed(1)}   ${((steps * 0.05) / N).toFixed(0)} s`);
}
