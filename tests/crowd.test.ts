import { describe, expect, it } from 'vitest';
import { emptyMemory, learn } from '../src/heat/brain';
import { bankSpots, blocks, exitOrder, walls } from '../src/heat/city';
import { CROWD_SIZE, Crowd, Recorder, STEP, atGate, heldPay, imagineRoute, isRoutes, keepRoute, lightGap, lightLen, type Route, type YouNow } from '../src/heat/crowd';

const solid = [...blocks(), ...walls()];
let s = 5;
const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
const banks = bankSpots();
const mem = emptyMemory();
const routes: Route[] = [0, 7, 12].map((i) => {
  const r = { ...imagineRoute(mem, banks[i]!, solid, rng), real: true };
  learn(mem, exitOrder(banks[i]!.x, banks[i]!.z), r.exit);
  return r;
});
const crowd = () => new Crowd(routes, mem, routes[2]!.bank, solid, rng);
const you = (o: Partial<YouNow> = {}): YouNow => ({ x: routes[2]!.pts[0]!, z: routes[2]!.pts[1]!, speed: 30, nitro: false, sliding: false, braking: false, crashed: false, ...o });
const run = (c: Crowd, y: YouNow, sec: number, cops: { x: number; z: number }[] = []) => {
  for (let t = 0; t < sec; t += 0.05) c.step(0.05, y, cops);
};

describe('the crowd', () => {
  it('is made of your real drives first, and says which ones it made up', () => {
    const c = crowd();
    expect(c.selves).toHaveLength(CROWD_SIZE);
    expect(c.selves.filter((o) => o.route.real)).toHaveLength(3);
  });
  it('racing makes you the prime suspect, driving your own road does not', () => {
    const calm = crowd();
    run(calm, you(), 6);
    expect(calm.familiar).toBe(true);
    expect(calm.wanted).toBe(false);
    const loud = crowd();
    run(loud, you({ nitro: true }), 6);
    expect(loud.wanted).toBe(true);
    expect(loud.why).toBe('NITRO');
  });
  it('a street you never drove gives you away', () => {
    const c = crowd();
    run(c, you({ x: -900, z: -900 }), 3);
    expect(c.why).toBe('YOU NEVER DROVE THIS STREET');
    expect(c.heat).toBeGreaterThan(0.8);
  });
  it('the police can arrest the wrong you, and then that one is off the road', () => {
    const c = crowd();
    let got = null;
    for (let t = 0; t < 25 && !got; t += 0.05) {
      const p = c.selves[c.prime];
      got = c.step(0.05, you(), p ? [{ x: p.x, z: p.z }] : []);
    }
    expect(got!.state).toBe('arrested');
    expect(c.wrong).toBe(1);
    expect(c.belief[c.selves.indexOf(got!) + 1]).toBe(0);
    expect(c.belief.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
  it('records a drive, and refuses one that is too short or a broken save', () => {
    const r = new Recorder();
    for (let t = 0; t < 10; t += 0.05) r.sample(t, t * 20, 48);
    const got = r.take(1, banks[0]!)!;
    expect(got.pts.length / 2).toBeCloseTo(10 / STEP, -1);
    expect(isRoutes(JSON.parse(JSON.stringify([got])))).toBe(true);
    r.reset();
    r.sample(0, 1, 1);
    expect(r.take(1, banks[0]!)).toBeNull();
    expect(isRoutes([{ ...got, pts: [1, 2, 'x'] }])).toBe(false);
    expect(isRoutes([{ ...got, exit: 9 }])).toBe(false);
    expect(keepRoute(Array<Route>(6).fill(got), got)).toHaveLength(6);
  });
  it('the gates stop changing once you are in one', () => {
    expect(atGate(96, -20)).toBe(true);
    expect(atGate(200, 200)).toBe(false);
  });
});

describe('nobody gets stuck in the crowd', () => {
  const rng = () => 0.4;
  const you = { x: 190, z: 190, speed: 20, nitro: false, sliding: false, braking: false, crashed: false };
  it('a self that got away sets off again, so there is another you on the road minutes later', () => {
    const c = new Crowd([], emptyMemory(), bankSpots()[0]!, solid, rng);
    let alone = 0;
    for (let t = 0; t < 180; t += 0.05) {
      c.step(0.05, you, []);
      if (t > 20 && !c.selves.some((s) => s.state === 'driving')) alone += 0.05;
    }
    expect(alone).toBeLessThan(15);
  });
  it('when every other you is arrested, the gates are open', () => {
    const c = new Crowd([], emptyMemory(), bankSpots()[0]!, solid, rng);
    for (const s of c.selves) s.state = 'arrested';
    c.step(0.05, { ...you, nitro: true }, []);
    expect(c.left).toBe(0);
    expect(c.wanted).toBe(false);
  });
});

describe('the light', () => {
  const upTo = (c: Crowd, y: YouNow, what: string) => {
    for (let t = 0; t < 30; t += 0.05) {
      c.step(0.05, y, []);
      if (c.event === what || c.light === what) return true;
    }
    return false;
  };
  it('warns first, and braking during the warning is allowed', () => {
    const c = crowd();
    expect(upTo(c, you(), 'coming')).toBe(true);
    run(c, you({ braking: true }), 1);
    expect(c.light).toBe('coming');
    expect(c.wanted).toBe(false);
  });
  it('a flinch in the light names you; holding the next one clears you', () => {
    const c = crowd();
    upTo(c, you(), 'on');
    c.step(0.05, you({ braking: true }), []);
    expect(c.event).toBe('flinched');
    expect(c.wanted).toBe(true);
    expect(upTo(c, you(), 'held')).toBe(true);
    expect(c.wanted).toBe(false);
  });
  it('pays more and tests harder each time', () => {
    expect(heldPay(2)).toBeGreaterThan(heldPay(1));
    expect(lightLen(4)).toBeGreaterThan(lightLen(0));
    expect(lightGap(4)).toBeLessThan(lightGap(0));
  });
});
