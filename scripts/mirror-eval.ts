/**
 * THE MIRROR, measured with SIMULATED players: npx tsx scripts/mirror-eval.ts
 * How often is the twin caught, by what, and how long is the chase? The pursuer here is the game's own police driver.
 */
import { copDrive, makeCop } from '../src/heat/cop';
import { bankSpots, blocks, exitOrder, walls, type Exit } from '../src/heat/city';
import { emptyMemory, learn, learnFeint, predict } from '../src/heat/brain';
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
