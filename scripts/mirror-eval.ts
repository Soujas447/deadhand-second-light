/**
 * THE MIRROR, measured with SIMULATED players: npx tsx scripts/mirror-eval.ts
 * How often is the twin caught, by what, and how long is the chase? The pursuer here is the game's own police driver.
 */
import { copDrive, makeCop } from '../src/heat/cop';
import { bankSpots, blocks, exitOrder, walls, type Exit } from '../src/heat/city';
import { emptyMemory, learn, learnFeint, predict } from '../src/heat/brain';
import { dodge } from '../src/heat/streak';
import { MirrorRound, arrestHabit, planTwin } from '../src/heat/mirror';

let seed = 7;
const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const solid = [...blocks(), ...walls()];
const banks = bankSpots();
const DT = 1 / 60;
type P = 'habit' | 'nearest' | 'faker' | 'random';
const pick: Record<P, (o: Exit[]) => Exit> = { habit: () => (rng() < 0.85 ? 2 : (Math.floor(rng() * 4) as Exit)), nearest: (o) => o[0]!, faker: () => (rng() < 0.7 ? 0 : 1), random: () => Math.floor(rng() * 4) as Exit };

for (const escapes of [2, 8])
  for (const p of Object.keys(pick) as P[])
    for (const drives of [true, false]) {
      let block = 0, ram = 0, out = 0, hung = 0, t = 0, before = 0, after = 0;
      const ts: number[] = [];
      const N = 300;
      for (let n = 0; n < N; n++) {
        const mem = emptyMemory();
        for (let i = 0; i < escapes; i++) {
          const o = exitOrder(...(Object.values(banks[Math.floor(rng() * banks.length)]!) as [number, number]));
          const e = pick[p](o);
          learnFeint(mem, p === 'faker' ? (((e + 2) % 4) as Exit) : e, e);
          learn(mem, o, e);
        }
        const bank = banks[Math.floor(rng() * banks.length)]!;
        const plan = planTwin(mem, bank, rng);
        const r = new MirrorRound(plan, bank, solid);
        // the player knows their own rule and answers with it
        r.place(pick[p](exitOrder(bank.x, bank.z)));
        const bot = makeCop(1, r.me.x, r.me.z, r.me.a, r.me.maxSpeed);
        bot.car = r.me;
        while (!r.end && r.t < 90) {
          const c = r.twin.car;
          r.step(drives ? copDrive(bot, c.x, c.z, c.vx, c.vz, DT) : { throttle: 0, brake: 1, steer: 0, handbrake: false }, DT);
        }
        ts.push(r.t);
        t += r.t;
        if (r.end === 'roadblock') block++;
        else if (r.end === 'rammed') ram++;
        else if (r.end === 'escaped') out++;
        else hung++;
        const order = exitOrder(bank.x, bank.z);
        before += predict(mem, order)[plan.exit]!;
        arrestHabit(mem, plan.exit, order);
        after += predict(mem, order)[plan.exit]!;
      }
      ts.sort((a, b) => a - b);
      const pc = (x: number) => `${Math.round((100 * x) / N)}%`.padStart(4);
      console.log(`${String(escapes).padStart(2)} escapes ${p.padEnd(8)} ${drives ? 'drives ' : 'parked '} roadblock ${pc(block)} rammed ${pc(ram)} escaped ${pc(out)} hung ${hung} | ${(t / N).toFixed(1)}s (min ${ts[0]!.toFixed(1)}, max ${ts[N - 1]!.toFixed(1)}) | its odds on that exit ${pc(before)} -> ${pc(after)}`);
    }

// ---------------------------------------------------------------- the streak
// Does the twin really read your roadblocks? Hunters who always block the same kind of exit, against a twin that reads and one that does not.
console.log('\nSTREAK: how often the roadblock is at the exit the twin takes, rounds 3-10 (no driving)');
const docksFile = () => {
  const mem = emptyMemory();
  for (let i = 0; i < 8; i++) learn(mem, exitOrder(banks[i]!.x, banks[i]!.z), i % 4 === 3 ? 0 : 2);
  return mem;
};
const hunters: Record<string, (odds: number[], past: Exit[]) => Exit> = {
  'always blocks the habit': (o) => o.indexOf(Math.max(...o)) as Exit,
  'expects to be read': (o, past) => {
    const q = dodge(o as [number, number, number, number], past);
    return q.indexOf(Math.max(...q)) as Exit;
  },
  'random': () => Math.floor(rng() * 4) as Exit,
};
for (const [name, h] of Object.entries(hunters)) {
  const hit = [0, 0];
  let n = 0;
  for (let run = 0; run < 1500; run++) {
    const mem = docksFile();
    for (const reads of [0, 1]) {
      const past: Exit[] = [];
      for (let k = 0; k < 10; k++) {
        const bank = banks[Math.floor(rng() * banks.length)]!;
        const plan = planTwin(mem, bank, rng, reads ? past : []);
        const b = h(predict(mem, exitOrder(bank.x, bank.z)), past);
        if (k >= 2) {
          if (b === plan.exit) hit[reads]!++;
          if (!reads) n++;
        }
        past.push(b);
      }
    }
  }
  console.log(`${name.padEnd(24)} twin that does not read you ${Math.round((100 * hit[0]!) / n)}%   twin that does ${Math.round((100 * hit[1]!) / n)}%`);
}
const lens: number[] = [];
for (let run = 0; run < 120; run++) {
  const mem = docksFile();
  const past: Exit[] = [];
  let n = 0;
  for (; n < 40; n++) {
    const bank = banks[Math.floor(rng() * banks.length)]!;
    const r = new MirrorRound(planTwin(mem, bank, rng, past), bank, solid, n);
    const b = hunters['expects to be read']!(predict(mem, exitOrder(bank.x, bank.z)), past);
    r.place(b);
    past.push(b);
    const bot = makeCop(1, r.me.x, r.me.z, r.me.a, r.me.maxSpeed);
    bot.car = r.me;
    while (!r.end && r.t < 90) r.step(copDrive(bot, r.twin.car.x, r.twin.car.z, r.twin.car.vx, r.twin.car.vz, DT), DT);
    if (r.end === 'escaped' || !r.end) break;
  }
  lens.push(n);
}
lens.sort((a, b) => a - b);
console.log(`streak length with the police driver at the wheel: median ${lens[60]}, top tenth ${lens[108]}, longest ${lens[119]}`);
