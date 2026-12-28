import { describe, expect, it } from 'vitest';
import { emptyMemory, learn, learnFeint, type Dist4, type HeatMemory } from '../src/heat/brain';
import { S, SIZE } from '../src/heat/city';
import { PoliceMind, SETTLE, type MindEvent } from '../src/heat/mind';

const flat: Dist4 = [0.25, 0.25, 0.25, 0.25];

/** Drive in a straight line and collect what the mind decides. */
function chase(mind: PoliceMind, start: { x: number; z: number }, v: { vx: number; vz: number }, seconds: number, from = 0) {
  const out: { t: number; ev: MindEvent }[] = [];
  const p = { ...start };
  for (let t = from; t < from + seconds; t += 0.1) {
    p.x += v.vx * 0.1;
    p.z += v.vz * 0.1;
    for (const ev of mind.update(0.1, { x: p.x, z: p.z, ...v }, t, 1, p)) out.push({ t, ev });
  }
  return { out, p };
}

/** A file on a driver who always runs at the TUNNEL and escapes by the HIGHWAY. */
function faker(): HeatMemory {
  const m = emptyMemory();
  for (let i = 0; i < 6; i++) {
    learn(m, [0, 1, 2, 3], 3);
    learnFeint(m, 1, 3);
  }
  return m;
}

// on the road to the TUNNEL (east edge, z = 5S), heading east
const road = { x: SIZE - 4 * S, z: 5 * S };
const east = { vx: 30, vz: 0 };

describe('heat police mind (live decisions, headless)', () => {
  it('decides nothing while the alarm settles', () => {
    const { out } = chase(new PoliceMind(emptyMemory(), flat), road, east, SETTLE - 0.2);
    expect(out).toEqual([]);
  });

  it('reads an honest driver by heading and sends its car to that exit', () => {
    const mind = new PoliceMind(emptyMemory(), flat);
    const { out } = chase(mind, road, east, 6);
    expect(mind.looked).toBe(1);
    expect(out.map((o) => o.ev)).toContainEqual({ kind: 'send', exit: 1, bluff: false });
    expect(out.some((o) => o.ev.kind === 'callBluff')).toBe(false);
  });

  it('calls a habitual faker\u2019s bluff and sends its car to the double-back exit', () => {
    const mind = new PoliceMind(faker(), flat);
    const { out } = chase(mind, road, east, 6);
    const evs = out.map((o) => o.ev);
    expect(evs).toContainEqual({ kind: 'callBluff', looked: 1, watch: 3 });
    expect(evs).toContainEqual({ kind: 'send', exit: 3, bluff: true });
    expect(evs.some((e) => e.kind === 'send' && e.exit === 1)).toBe(false);
  });

  it('does not "bite" on its own change of mind (regression: it used to decide on the smoothed read)', () => {
    const mind = new PoliceMind(faker(), flat);
    const { out } = chase(mind, road, east, 6);
    expect(out.some((o) => o.ev.kind === 'bit')).toBe(false);
    expect(mind.sent).toEqual([3]);
  });

  it('sends no car when it would arrive too late', () => {
    const mind = new PoliceMind(emptyMemory(), flat);
    // already 30 m from the TUNNEL gate when it makes up its mind
    const { out } = chase(mind, { x: SIZE - 30, z: 5 * S }, { vx: 0.5, vz: 0 }, 6);
    expect(out.some((o) => o.ev.kind === 'send')).toBe(false);
  });

  it('bites on a fake: its car is committed, then you turn away', () => {
    const mind = new PoliceMind(emptyMemory(), flat);
    const first = chase(mind, road, east, 5);
    expect(mind.sent).toEqual([1]);
    // turn round and run west, for the HIGHWAY
    const { out } = chase(mind, first.p, { vx: -30, vz: 0 }, 4, 5);
    expect(out.map((o) => o.ev)).toContainEqual({ kind: 'bit', exit: 1 });
  });

  it('never sends more cars than it is allowed', () => {
    const mind = new PoliceMind(emptyMemory(), flat);
    chase(mind, road, east, 5);
    chase(mind, { x: road.x, z: road.z }, { vx: -30, vz: 0 }, 6, 5);
    expect(mind.sent.length).toBeLessThanOrEqual(1);
  });
});
