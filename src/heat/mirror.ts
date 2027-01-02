import { bluffRate, doubleBack, explain, predict, type Dist4, type HeatMemory } from './brain';
import { ESCAPE_DIST, EXITS, EXIT_NAMES, G, S, barrierBox, escapedVia, exitOrder, type Box, type Exit } from './city';
import { collideBoxes, collideCars, makeCar, speed, stepCar, wrapAngle, type Car, type Drive } from './car';
import { dodge, holdTime, twinTop } from './streak';
import { copDrive, makeCop, type Cop } from './cop';

/**
 * THE MIRROR. Once a night the game turns round: the police model stops hunting
 * you and drives your car instead, making the getaway it believes you would make.
 * You are the police. You get one roadblock, and the only way to place it well
 * is to predict yourself.
 *
 * Catch the twin and you have arrested that habit: the police file loses what it
 * knew about that exit (arrestHabit), so the real police read you worse there.
 *
 * Nothing is scripted. The twin's exit, its fake and its reason all come from the
 * same file and the same functions the police use against you (brain.ts).
 * No rendering here: heat.ts draws it, tests and scripts/mirror-eval.ts run it bare.
 */
export interface TwinPlan {
  exit: Exit;
  /** the exit it drives at first, if your file says you fake */
  fake: Exit | -1;
  /** what the file gave each exit from this bank, before the twin chose */
  odds: Dist4;
  /** the idea about you it trusted most, and its evidence */
  idea: string;
  evidence: string;
}

/** Under 1: the twin leans harder on your strongest habits than a plain draw would. */
const TEMP = 0.55;

const draw = (p: readonly number[], r: number): Exit => {
  let left = r * p.reduce((a, b) => a + b, 0);
  for (let i = 0; i < 4; i++) if ((left -= p[i]!) <= 0) return i as Exit;
  return p.indexOf(Math.max(...p)) as Exit;
};

/** Always three draws, so a seeded night stays in step whatever the twin does. */
export function planTwin(mem: HeatMemory, bank: { x: number; z: number }, rng: () => number, blocks: readonly (Exit | -1)[] = []): TwinPlan {
  const r = [rng(), rng(), rng()] as const;
  const odds = dodge(predict(mem, exitOrder(bank.x, bank.z)), blocks);
  const exit = draw(odds.map((o) => o ** (1 / TEMP)), r[0]);
  // you fake at your own measured rate; the exit it fakes is the one you would double back from to this one
  const from = EXITS.map((e) => (e.id === exit ? 0 : doubleBack(mem, e.id)[exit]!));
  const fake = (mem.feints ?? 0) > 0 && r[1] < bluffRate(mem) ? draw(from, r[2]) : -1;
  const why = explain(mem);
  return { exit, fake, odds, idea: why.idea, evidence: why.evidence };
}

/** Arresting a habit wipes what the file holds on that exit. The true record of your escapes (tally) is kept. */
export function arrestHabit(mem: HeatMemory, exit: Exit, order: Exit[]): void {
  mem.exits[exit] = 0;
  mem.ranks[order.indexOf(exit)] = 0;
  for (const row of mem.next) row[exit] = 0;
  if (mem.last === exit) mem.last = -1;
  mem.score = mem.score.map(() => 0);
  mem.arrested = exit;
}

const HOLD_DIST = 9;

function straight(c: Car, x: number, z: number): Drive {
  const off = wrapAngle(Math.atan2(x - c.x, z - c.z) - c.a);
  return { throttle: Math.abs(off) > 0.8 && speed(c) > 14 ? 0 : 1, brake: Math.abs(off) > 0.8 && speed(c) > 14 ? 0.7 : 0, steer: Math.max(-1, Math.min(1, off * 2.4)), handbrake: false };
}

export type MirrorEnd = '' | 'roadblock' | 'rammed' | 'escaped';

export class MirrorRound {
  readonly twin: Cop;
  readonly me: Car;
  /** seconds on its bumper it takes to stop it */
  readonly hold: number;
  /** exits left to drive at, the real one last */
  private legs: { x: number; z: number; near: number }[] = [];
  block: Exit | -1 = -1;
  private box: Box | null = null;
  /** 0..1: how close you are to stopping it by hand */
  grip = 0;
  t = 0;
  end: MirrorEnd = '';
  /** it has turned away from its fake (for the HUD) */
  turned = false;
  /** closing speed of this step's hit between the two cars */
  bump = 0;

  constructor(
    readonly plan: TwinPlan,
    readonly bank: { x: number; z: number },
    private readonly solid: readonly Box[],
    readonly level = 0,
  ) {
    this.hold = holdTime(level);
    const out = (e: Exit) => ({ x: EXITS[e]!.gx + EXITS[e]!.ox * (ESCAPE_DIST + 20), z: EXITS[e]!.gz + EXITS[e]!.oz * (ESCAPE_DIST + 20) });
    const real = EXITS[plan.exit]!;
    if (plan.fake !== -1) this.legs.push({ ...out(plan.fake), near: 150 });
    else {
      // no fake in your file: it shakes you through the middle of town first, so the chase has room to happen
      const far = (v: number) => Math.max(1, Math.min(G - 1, Math.round((v < (G * S) / 2 ? 0.72 : 0.28) * G))) * S;
      this.legs.push({ x: real.ox !== 0 ? far(real.gx) : far(bank.x), z: real.oz !== 0 ? far(real.gz) : far(bank.z), near: 26 });
    }
    this.legs.push({ ...out(plan.exit), near: 0 });
    const dir = this.legs[0]!.x >= bank.x ? 1 : -1;
    const a = (dir * Math.PI) / 2;
    this.twin = makeCop(0, bank.x, bank.z, a, twinTop(level));
    this.twin.car.accel = 26;
    this.aim(dir);
    this.me = makeCar(bank.x - dir * 34, bank.z + 2.4, a, 48, 28);
  }

  /** through the gate: from here it drives straight out (copDrive only knows the street grid) */
  private out = false;

  private aim(dir = 0) {
    const c = this.twin.car;
    const l = this.legs[0]!;
    this.twin.goal = { x: l.x, z: l.z };
    const ahead: [number, number] = dir ? [Math.floor(c.x / S) + (dir > 0 ? 1 : 0), Math.round(c.z / S)] : this.twin.wp;
    // it remembers the street it came from: a U-turn in a narrow street left it grinding on a wall
    if (dir) this.twin.prev = [-1, -1];
    this.twin.wp = ahead;
  }

  place(exit: Exit | -1) {
    this.block = exit;
    this.box = exit === -1 ? null : barrierBox(EXITS[exit]!);
  }

  step(ctl: Drive, dt: number): number {
    if (this.end) return 0;
    this.t += dt;
    const c = this.twin.car;
    const leg = this.legs[0]!;
    if (this.legs.length > 1 && Math.hypot(leg.x - c.x, leg.z - c.z) < leg.near) {
      this.legs.shift();
      this.turned = this.plan.fake !== -1;
      this.aim();
    }
    const gate = EXITS[this.plan.exit]!;
    if (this.legs.length === 1 && Math.hypot(gate.gx - c.x, gate.gz - c.z) < 9) this.out = true;
    const d = this.out ? straight(c, gate.gx + gate.ox * 80, gate.gz + gate.oz * 80) : copDrive(this.twin, this.me.x, this.me.z, 0, 0, dt);
    // pressure slows it: a twin with you on its bumper is easier to stop
    d.throttle *= 1 - 0.25 * this.grip;
    stepCar(c, d, dt);
    collideBoxes(c, this.solid);
    const slip = stepCar(this.me, ctl, dt);
    const mine = this.box ? [...this.solid, this.box] : this.solid;
    collideBoxes(this.me, mine);
    this.bump = collideCars(this.me, c);
    if (this.bump > 3) this.grip += Math.min(0.3, this.bump * 0.012);
    const gap = Math.hypot(c.x - this.me.x, c.z - this.me.z);
    this.grip = Math.max(0, this.grip + (gap < HOLD_DIST ? dt / this.hold : -dt * 0.06));
    if (this.grip >= 1) {
      this.grip = 1;
      this.end = 'rammed';
    } else if (this.box && collideBoxes(c, [this.box])) this.end = 'roadblock';
    else if (escapedVia(c.x, c.z) !== -1) this.end = 'escaped';
    return slip;
  }

  get twinSpeed() {
    return speed(this.twin.car);
  }
}

/** What the round showed, in one plain sentence. */
export function mirrorLine(end: MirrorEnd, plan: TwinPlan, block: Exit | -1, friend = false): string {
  const e = EXIT_NAMES[plan.exit];
  if (friend) return block === plan.exit ? `You said they would run for the ${e}. So did their file.` : `${block === -1 ? 'You placed no roadblock.' : `You said the ${EXIT_NAMES[block]}.`} Their file said the ${e}.`;
  if (end === 'roadblock') return `You said you would run for the ${e}. So did it.`;
  if (block === plan.exit) return `You knew it would run for the ${e}, and stopped it before it got there.`;
  const said = block === -1 ? 'You placed no roadblock.' : `You said you would run for the ${EXIT_NAMES[block]}.`;
  return `${said} Its file on you said the ${e}.`;
}
