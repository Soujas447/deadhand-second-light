import { describe, expect, it } from 'vitest';
import { emptyMemory, habitLines, learn, liveRead, placeRoadblocks, predict } from '../src/heat/brain';
import { collideBoxes, makeCar, speed, stepCar } from '../src/heat/car';
import { EXITS, G, S, SIZE, bankSpots, blocks, escapedVia, exitOrder, walls, type Exit } from '../src/heat/city';
import { copDrive, lineClear, makeCop } from '../src/heat/cop';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('heat city', () => {
  it('every exit can be driven straight through without hitting a wall', () => {
    const solid = [...blocks(), ...walls()];
    for (const e of EXITS) {
      const c = makeCar(e.gx - e.ox * 20, e.gz - e.oz * 20, Math.atan2(e.ox, e.oz));
      let hit = false;
      for (let t = 0; t < 600 && escapedVia(c.x, c.z) === -1; t++) {
        stepCar(c, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 1 / 60);
        if (collideBoxes(c, solid)) hit = true;
      }
      expect(hit).toBe(false);
      expect(escapedVia(c.x, c.z)).toBe(e.id);
    }
  });

  it('the city edge is walled away from the exits', () => {
    const solid = walls();
    const c = makeCar(SIZE / 2 + 20, 0, Math.PI); // heading north, not at the bridge
    for (let t = 0; t < 300; t++) {
      stepCar(c, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 1 / 60);
      collideBoxes(c, solid);
    }
    expect(escapedVia(c.x, c.z)).toBe(-1);
  });

  it('bank spots sit on roads, not inside blocks', () => {
    for (const b of bankSpots()) {
      const c = makeCar(b.x, b.z, 0);
      expect(collideBoxes(c, blocks())).toBeNull();
    }
  });
});

describe('heat police brain', () => {
  it('starts with no idea (uniform)', () => {
    const p = predict(emptyMemory(), [0, 1, 2, 3]);
    for (const x of p) expect(x).toBeCloseTo(0.25, 5);
  });

  it('learns a favourite exit', () => {
    const m = emptyMemory();
    const r = seeded(3);
    const spots = bankSpots();
    for (let i = 0; i < 8; i++) {
      const b = spots[Math.floor(r() * spots.length)]!;
      learn(m, exitOrder(b.x, b.z), 0);
    }
    const b = spots[0]!;
    expect(predict(m, exitOrder(b.x, b.z))[0]).toBeGreaterThan(0.5);
    expect(habitLines(m).join(' ')).toContain('BRIDGE');
  });

  it('learns "always the nearest exit" even when the exit changes', () => {
    const m = emptyMemory();
    const r = seeded(9);
    const spots = bankSpots();
    for (let i = 0; i < 10; i++) {
      const b = spots[Math.floor(r() * spots.length)]!;
      const o = exitOrder(b.x, b.z);
      learn(m, o, o[0]!);
    }
    const b = spots[5]!;
    const o = exitOrder(b.x, b.z);
    const p = predict(m, o);
    expect(p[o[0]!]).toBeGreaterThan(0.5);
  });

  it('roadblocks are distinct and leave exits open', () => {
    const r = seeded(1);
    for (let i = 0; i < 50; i++) {
      const b = placeRoadblocks([0.7, 0.1, 0.1, 0.1], 2, r);
      expect(new Set(b).size).toBe(2);
    }
  });

  it('the live read points at the exit you drive toward', () => {
    const e = EXITS[1]!; // tunnel, east
    const p = liveRead([0.25, 0.25, 0.25, 0.25], SIZE / 2, e.gz, 30, 0);
    expect(p.indexOf(Math.max(...p))).toBe(1);
  });

  it('blocks a habitual player far more often than chance (SIMULATED players)', () => {
    const r = seeded(77);
    const spots = bankSpots();
    let hits = 0;
    let n = 0;
    const m = emptyMemory();
    for (let i = 0; i < 40; i++) {
      const b = spots[Math.floor(r() * spots.length)]!;
      const o = exitOrder(b.x, b.z);
      const choice: Exit = r() < 0.8 ? 2 : (Math.floor(r() * 4) as Exit);
      const blocked = placeRoadblocks(predict(m, o), 1, r);
      if (i >= 5) {
        n++;
        if (blocked.includes(choice)) hits++;
      }
      learn(m, o, choice);
    }
    expect(hits / n).toBeGreaterThan(0.5); // chance is 0.25
  });
});

describe('heat police driving', () => {
  it('cops find a parked player across the city through the streets', () => {
    const solid = [...blocks(), ...walls()];
    const r = seeded(5);
    let caught = 0;
    const trials = 12;
    for (let k = 0; k < trials; k++) {
      const px = Math.floor(r() * (G + 1)) * S;
      const pz = Math.floor(r() * (G + 1)) * S;
      const cop = makeCop(k, Math.floor(r() * (G + 1)) * S, Math.floor(r() * (G + 1)) * S, 0, 42);
      for (let t = 0; t < 60 * 40; t++) {
        const d = copDrive(cop, px, pz, 0, 0, 1 / 60);
        stepCar(cop.car, d, 1 / 60);
        collideBoxes(cop.car, solid);
        if (Math.hypot(cop.car.x - px, cop.car.z - pz) < 7) {
          caught++;
          break;
        }
      }
    }
    expect(caught).toBe(trials);
  });

  it('cops reach targets in the middle of a street (not just at crossroads)', () => {
    const solid = [...blocks(), ...walls()];
    const r = seeded(11);
    const spots = bankSpots();
    let caught = 0;
    const trials = 15;
    for (let k = 0; k < trials; k++) {
      const t = spots[Math.floor(r() * spots.length)]!;
      const cop = makeCop(k, Math.floor(r() * (G + 1)) * S, Math.floor(r() * (G + 1)) * S, 0, 42);
      for (let i = 0; i < 60 * 40; i++) {
        const d = copDrive(cop, t.x, t.z, 0, 0, 1 / 60);
        stepCar(cop.car, d, 1 / 60);
        collideBoxes(cop.car, solid);
        if (Math.hypot(cop.car.x - t.x, cop.car.z - t.z) < 6) {
          caught++;
          break;
        }
      }
    }
    expect(caught).toBe(trials);
  });

  it('a car brakes to a stop', () => {
    const c = makeCar(0, 0, 0);
    for (let t = 0; t < 120; t++) stepCar(c, { throttle: 1, brake: 0, steer: 0, handbrake: false }, 1 / 60);
    expect(speed(c)).toBeGreaterThan(15);
    for (let t = 0; t < 120; t++) stepCar(c, { throttle: 0, brake: 1, steer: 0, handbrake: false }, 1 / 60);
    expect(speed(c)).toBeLessThan(15);
  });
});

import { driveCiv, spawnCiv } from '../src/heat/traffic';
import { onRoad } from '../src/heat/city';

describe('heat traffic', () => {
  it('civilian cars stay on the roads and inside the city for a long drive', () => {
    const r = seeded(21);
    for (let k = 0; k < 10; k++) {
      const c = spawnCiv(r, { x: 0, z: 0 }, 0, 0);
      for (let t = 0; t < 60 * 60; t++) {
        driveCiv(c, 1 / 60, r);
        expect(onRoad(c.car.x, c.car.z)).toBe(true);
        expect(collideBoxes({ ...c.car }, blocks())).toBeNull();
      }
    }
  });
});

describe('heat police sight', () => {
  it('sees straight down a road, but not through a block', () => {
    // two points on the same road line: clear
    expect(lineClear(S, 10, S, SIZE - 10, 0.5)).toBe(true);
    // diagonal across a block, from one road to the next: blocked
    expect(lineClear(S, S, 2 * S, 2 * S, 0.5)).toBe(false);
    // around a corner: one point on each of two crossing roads, far from the crossing
    expect(lineClear(S, S + 30, S + 30, S, 0.5)).toBe(false);
  });
});

describe('heat PIT', () => {
  it('a spin turns the car and dies away', () => {
    const c = makeCar(0, 0, 0);
    c.vz = 25;
    c.spin = -4;
    for (let i = 0; i < 120; i++) stepCar(c, { throttle: 0, brake: 0, steer: 0, handbrake: false }, 1 / 60);
    expect(c.a).toBeLessThan(-1.2);
    expect(Math.abs(c.spin ?? 0)).toBeLessThan(0.5);
  });
  it('a PIT car steers for your rear corner, not your centre', () => {
    const cop = makeCop(1, 2.6, -6, 0, 50);
    cop.car.vz = 28;
    cop.role = 'pit';
    const pit = copDrive(cop, 0, 0, 0, 26, 1 / 60);
    cop.role = 'chase';
    const tail = copDrive(cop, 0, 0, 0, 26, 1 / 60);
    // both steer toward you; the PIT car aims beside your tail so it turns in less
    expect(Math.sign(pit.steer)).toBe(Math.sign(tail.steer));
    expect(Math.abs(pit.steer)).toBeLessThan(Math.abs(tail.steer));
  });
});
