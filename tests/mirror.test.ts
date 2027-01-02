import { describe, expect, it } from 'vitest';
import { emptyMemory, explain, isMemory, learn, learnFeint, predict } from '../src/heat/brain';
import { bankSpots, blocks, exitOrder, walls, type Exit } from '../src/heat/city';
import { MirrorRound, arrestHabit, mirrorLine, planTwin } from '../src/heat/mirror';

const mulberry32 = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const solid = [...blocks(), ...walls()];
const park = { throttle: 0, brake: 1, steer: 0, handbrake: false };
const banks = bankSpots();
const fileOf = (exits: Exit[], looked?: Exit) => {
  const m = emptyMemory();
  exits.forEach((e, i) => {
    const b = banks[i % banks.length]!;
    learnFeint(m, looked ?? e, e);
    learn(m, exitOrder(b.x, b.z), e);
  });
  return m;
};
const play = (r: MirrorRound) => {
  while (!r.end && r.t < 90) r.step(park, 1 / 60);
  return r.end;
};

describe('the mirror', () => {
  it('drives by your habit: a docks driver gets a docks twin far more often than chance', () => {
    const mem = fileOf([2, 2, 2, 2, 2, 2]);
    const rng = mulberry32(3);
    const n = banks.flatMap((b) => Array.from({ length: 10 }, () => planTwin(mem, b, rng))).filter((p) => p.exit === 2).length;
    expect(n / (banks.length * 10)).toBeGreaterThan(0.6);
  });

  it('only fakes when your file says you fake, and never fakes its real exit', () => {
    const honest = fileOf([2, 2, 1, 2]);
    const liar = fileOf([2, 2, 2, 2, 2, 2], 0);
    const rng = mulberry32(5);
    const plans = (m: typeof honest) => banks.map((b) => planTwin(m, b, rng));
    expect(plans(honest).every((p) => p.fake === -1)).toBe(true);
    const lies = plans(liar).filter((p) => p.fake !== -1);
    expect(lies.length).toBeGreaterThan(banks.length * 0.4);
    expect(lies.every((p) => p.fake !== p.exit)).toBe(true);
  });

  it('from every bank to every exit, straight or faked, it runs into the right roadblock and escapes a wrong one', () => {
    const base = planTwin(emptyMemory(), banks[0]!, mulberry32(1));
    for (const bank of banks)
      for (const exit of [0, 1, 2, 3] as Exit[])
        for (const fake of [-1, ((exit + 2) % 4) as Exit, ((exit + 1) % 4) as Exit] as const) {
          const plan = { ...base, exit, fake };
          const right = new MirrorRound(plan, bank, solid);
          right.place(exit);
          expect(play(right), `bank ${bank.x},${bank.z} exit ${exit} fake ${fake}`).toBe('roadblock');
          const wrong = new MirrorRound(plan, bank, solid);
          wrong.place(((exit + 1) % 4) as Exit);
          expect(play(wrong), `wrong block, bank ${bank.x},${bank.z} exit ${exit} fake ${fake}`).toBe('escaped');
        }
  }, 60000);

  it('arresting a habit makes the police read you worse there, until you teach it again', () => {
    const mem = fileOf([2, 2, 2, 2]);
    const o = exitOrder(banks[3]!.x, banks[3]!.z);
    const before = predict(mem, o)[2]!;
    arrestHabit(mem, 2, o);
    expect(before).toBeGreaterThan(0.4);
    expect(predict(mem, o)[2]!).toBeLessThan(0.25);
    expect(mem.tally[2]).toBe(4); // the true record is kept
    expect(explain(mem).evidence).toContain('arrested your DOCKS habit');
    expect(isMemory(JSON.parse(JSON.stringify(mem)))).toBe(true);
    learn(mem, o, 1);
    expect(mem.arrested).toBeUndefined();
  });

  it('says plainly who was right', () => {
    const plan = { ...planTwin(fileOf([2, 2]), banks[0]!, mulberry32(1)), exit: 2 as Exit };
    expect(mirrorLine('roadblock', plan, 2)).toContain('So did it');
    expect(mirrorLine('escaped', plan, 0)).toBe('You said you would run for the BRIDGE. Its file on you said the DOCKS.');
    expect(mirrorLine('escaped', plan, -1)).toContain('You placed no roadblock');
  });
});
