import * as THREE from 'three';
import { emptyMemory, habitLines, isMemory, learn, liveRead, placeRoadblocks, predict, type Dist4, type HeatMemory } from './brain';
import { collideBoxes, collideCars, forwardSpeed, makeCar, speed, stepCar, type Car, type Drive } from './car';
import { EXITS, EXIT_NAMES, G, S, SIZE, bankSpots, barrierBox, blocks, escapedVia, exitOrder, walls, type Box, type Exit } from './city';
import { copDrive, makeCop, type Cop } from './cop';
import { HeatScene } from './scene';
import { HeatSound } from './sound';

/**
 * DEADHAND: HEAT. Rob a bank, then get out of the city through one of four
 * exits. The police learn your getaways: before every chase they predict
 * where you will run and put roadblocks there, and during the chase dispatch
 * reads your heading and sends a unit to cut you off.
 */
const MEM_KEY = 'deadhand.heat.v1';
const SCORES_KEY = 'deadhand.heat.scores';
const BUST_TIME = 1.8;

function load<T>(key: string, fallback: T, ok: (v: unknown) => boolean): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown;
    return v !== null && ok(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode: play without memory */
  }
}

async function sha(text: string): Promise<string> {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');

type Phase = 'title' | 'drive' | 'chase' | 'escaped' | 'over';

interface JobLog {
  job: number;
  prior: Dist4;
  blocks: Exit[];
  exit: Exit | -1;
}

interface Run {
  job: number;
  score: number;
  bag: number;
  copsDown: number;
  smashed: number;
  nearMisses: number;
  outsmarted: number;
  log: JobLog[];
}

export class Heat {
  private view: HeatScene;
  private sound = new HeatSound();
  private hud = document.createElement('div');
  private panel = document.createElement('div');
  private map = document.createElement('canvas');
  private mem: HeatMemory = load(MEM_KEY, emptyMemory(), isMemory);
  private scores = load<number[]>(SCORES_KEY, [], Array.isArray);
  private phase: Phase = 'title';
  private keys = new Set<string>();
  private player: Car = makeCar(SIZE / 2, SIZE / 2, 0);
  private cops: Cop[] = [];
  private nextCopId = 0;
  private solid: Box[] = [...blocks(), ...walls()];
  private barriers: { exit: Exit; box: Box; broken: boolean; seen: boolean }[] = [];
  private bankAt = { x: 0, z: 0 };
  private lastBank = -1;
  private r: Run = { job: 1, score: 0, bag: 0, copsDown: 0, smashed: 0, nearMisses: 0, outsmarted: 0, log: [] };
  private prior: Dist4 = [0.25, 0.25, 0.25, 0.25];
  private order: Exit[] = [0, 1, 2, 3];
  private blocked: Exit[] = [];
  private seal = { hash: '', text: '' };
  private chaseT = 0;
  private liveT = 0;
  private live: Dist4 = [0.25, 0.25, 0.25, 0.25];
  private announced: Exit | -1 = -1;
  private interceptors = 0;
  private bust = 0;
  private shake = 0;
  private timeScale = 1;
  private slowT = 0;
  private steer = 0;
  private slip = 0;
  private hitCool = 0;
  private nearCool = new Map<number, number>();
  private camYaw = 0;
  private shownScore = 0;
  private rng = Math.random;
  /** dev/testing: drive itself */
  auto = false;
  autoExit: Exit = 0;

  constructor(canvas: HTMLCanvasElement, root: HTMLElement) {
    this.view = new HeatScene(canvas);
    this.hud.className = 'heat-hud';
    this.hud.innerHTML = `
      <div class="h-tl"><div class="h-job">JOB 1</div><div class="h-score">$0</div><div class="h-bag"></div></div>
      <div class="h-tr"><div class="h-heat">${'<i></i>'.repeat(5)}</div><div class="h-heatl">HEAT</div></div>
      <div class="h-radio"><b>DISPATCH</b><span></span></div>
      <div class="h-slam"></div>
      <div class="h-obj"></div>
      <div class="h-br"><div class="h-spd">0</div><div class="h-kmh">KM/H</div><div class="h-hp"><i></i></div><div class="h-bust"><i></i><span>BUSTED</span></div></div>
      <div class="h-seal"></div>`;
    this.map.className = 'h-map';
    this.map.width = this.map.height = 220;
    this.hud.append(this.map);
    this.panel.className = 'arcade-panel heat-panel';
    root.append(this.hud, this.panel);

    addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (e.code === 'KeyM') this.sound.setMuted(!this.sound.muted);
      if (e.code === 'KeyR' && (this.phase === 'chase' || this.phase === 'drive')) this.resetCar();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    this.placeIdleCamera();
  }

  setResolutionScale(s: number) {
    this.view.setResolutionScale(s);
  }
  resize() {
    this.view.resize();
  }

  async run(): Promise<void> {
    this.title();
  }

  // ------------------------------------------------------------------ screens
  private title() {
    this.phase = 'title';
    this.hud.classList.remove('show');
    const studied = this.mem.getaways ? `<div class="ab">BEST <b>${money(this.mem.best)}</b> · THE POLICE HAVE STUDIED <b>${this.mem.getaways}</b> OF YOUR GETAWAYS</div>` : '';
    this.panel.innerHTML = `<div class="atitle"><div class="ak">DEADHAND</div><h1>HEAT</h1>
      <p class="tag">The city learns your getaway.</p>
      <div class="rules"><div><b>1 · ROB</b><span>Drive to the green beam. Crack the bank.</span></div><div><b>2 · RUN</b><span>Get out by the <em>Bridge</em>, <em>Tunnel</em>, <em>Docks</em> or <em>Highway</em>.</span></div><div><b>3 · OUTTHINK</b><span>The police study every getaway. Use the same exit twice and they will be waiting.</span></div></div>
      <div class="keys"><span>W</span><span>A</span><span>S</span><span>D</span><span class="wide">SPACE</span></div><div class="small">drive · steer · brake · handbrake drift · R reset · M mute</div>
      ${studied}<div class="go">PRESS ENTER</div><div class="alt"><a href="?lanes">lane arcade</a> · <a href="?classic">classic duel</a></div></div>`;
    this.panel.classList.add('show');
    const go = (e: KeyboardEvent) => {
      if (e.code !== 'Enter' && e.code !== 'Space') return;
      removeEventListener('keydown', go);
      void this.sound.init().then(() => this.sound.fx.start(1));
      this.panel.classList.remove('show');
      this.startRun();
    };
    addEventListener('keydown', go);
  }

  private startRun() {
    this.mem.runs++;
    save(MEM_KEY, this.mem);
    this.r = { job: 1, score: 0, bag: 0, copsDown: 0, smashed: 0, nearMisses: 0, outsmarted: 0, log: [] };
    this.shownScore = 0;
    this.player.hp = 100;
    this.hud.classList.add('show');
    this.startJob();
  }

  private startJob() {
    const spots = bankSpots();
    let k = Math.floor(this.rng() * spots.length);
    if (k === this.lastBank) k = (k + 7) % spots.length;
    this.lastBank = k;
    this.bankAt = spots[k]!;
    // start at a far intersection, facing along a road
    let px = 0;
    let pz = 0;
    for (let t = 0; t < 50; t++) {
      px = Math.floor(this.rng() * (G + 1)) * S;
      pz = Math.floor(this.rng() * (G + 1)) * S;
      const d = Math.hypot(px - this.bankAt.x, pz - this.bankAt.z);
      if (d > 140 && d < 260) break;
    }
    const hp = this.player.hp;
    this.player = makeCar(px, pz, Math.abs(px - this.bankAt.x) > Math.abs(pz - this.bankAt.z) ? (this.bankAt.x > px ? Math.PI / 2 : -Math.PI / 2) : this.bankAt.z > pz ? 0 : Math.PI);
    this.player.hp = hp;
    this.camYaw = this.player.a;
    this.cops = [];
    this.view.hideCops(0);
    this.barriers = [];
    this.blocked = [];
    this.view.setRoadblocks([]);
    this.view.setBank(this.bankAt.x, this.bankAt.z, true);
    this.view.setExitBeams(false);
    this.bust = 0;
    this.phase = 'drive';
    this.timeScale = 1;
    this.sound.fx.setWave(1);
    this.sound.fx.setCombo(0);
    this.sound.fx.setDanger(false);
    this.hudJob();
    this.radio(this.r.job === 1 ? 'A bank job is on. Follow the green arrow to the beam.' : `Job ${this.r.job}. New bank, more heat. They remember your last getaway.`);
    this.objective('DRIVE TO THE BANK');
    this.seal = { hash: '', text: '' };
    (this.hud.querySelector('.h-seal') as HTMLElement).textContent = '';
  }

  private async startChase() {
    const job = this.r.job;
    this.phase = 'chase';
    this.chaseT = 0;
    this.liveT = 0;
    this.announced = -1;
    this.interceptors = 0;
    this.r.bag = 10000 + 5000 * (job - 1);
    this.view.setBank(0, 0, false);
    this.view.setExitBeams(true);
    this.shake = 1;
    this.view.burst(this.bankAt.x, 1.5, this.bankAt.z, 60, new THREE.Color(0.3, 2, 0.8), 1.2);
    this.slam(`VAULT CRACKED<small>${money(this.r.bag)} IN THE BAG</small>`, 'g');
    this.sound.fx.wave();

    // The plan is made from memory only, before you move, and sealed.
    this.order = exitOrder(this.bankAt.x, this.bankAt.z);
    this.prior = predict(this.mem, this.order);
    const k = job >= 3 ? 2 : 1;
    this.blocked = placeRoadblocks(this.prior, k, this.rng);
    const nonce = Math.floor(this.rng() * 1e9).toString(36);
    this.seal.text = `${this.blocked.map((e) => EXIT_NAMES[e]).join('+')}|job${job}|${nonce}`;
    this.barriers = this.blocked.map((e) => ({ exit: e, box: barrierBox(EXITS[e]!), broken: false, seen: false }));
    this.view.setRoadblocks(this.blocked);
    this.r.log.push({ job, prior: [...this.prior] as Dist4, blocks: [...this.blocked], exit: -1 });

    const n = Math.min(7, 2 + job);
    const top = Math.min(47, 39 + job * 1.6);
    for (let i = 0; i < n; i++) this.spawnCop(top, 110, 230);

    const best = this.prior.indexOf(Math.max(...this.prior)) as Exit;
    this.radio(
      this.prior[best]! >= 0.4
        ? `All units: robbery in progress. This one likes the ${EXIT_NAMES[best]} (${Math.round(this.prior[best]! * 100)}%). Roadblocks are up.`
        : this.mem.getaways === 0
          ? 'All units: robbery in progress. No file on this driver yet. Roadblocks are a guess.'
          : 'All units: robbery in progress. This one is hard to read. Roadblocks are up.',
    );
    this.objective('ESCAPE THE CITY · PICK AN EXIT');
    this.sound.fx.setWave(Math.min(6, job + 2));
    this.sound.fx.setCombo(3);
    this.seal.hash = await sha(this.seal.text);
    if (this.phase === 'chase') (this.hud.querySelector('.h-seal') as HTMLElement).textContent = `ROADBLOCK PLAN SEALED #${this.seal.hash.slice(0, 10)}`;
  }

  private spawnCop(top: number, dMin: number, dMax: number, at?: { x: number; z: number }, goal?: { x: number; z: number }) {
    let x = 0;
    let z = 0;
    if (at) {
      x = at.x;
      z = at.z;
    } else {
      for (let t = 0; t < 60; t++) {
        x = Math.floor(this.rng() * (G + 1)) * S;
        z = Math.floor(this.rng() * (G + 1)) * S;
        const d = Math.hypot(x - this.player.x, z - this.player.z);
        if (d > dMin && d < dMax) break;
      }
    }
    const a = Math.atan2(this.player.x - x, this.player.z - z);
    const cop = makeCop(this.nextCopId++, x, z, Math.round(a / (Math.PI / 2)) * (Math.PI / 2), top);
    cop.goal = goal ?? null;
    this.cops.push(cop);
    return cop;
  }

  private resetCar() {
    const p = this.player;
    const nx = Math.max(0, Math.min(G, Math.round(p.x / S))) * S;
    const nz = Math.max(0, Math.min(G, Math.round(p.z / S))) * S;
    p.x = nx;
    p.z = nz;
    p.vx = p.vz = 0;
    p.a = Math.round(p.a / (Math.PI / 2)) * (Math.PI / 2);
    p.hp = Math.max(1, p.hp - 8);
  }

  // ------------------------------------------------------------------ frame
  frame(rawDt: number) {
    if (this.slowT > 0) {
      this.slowT -= rawDt;
      this.timeScale = this.slowT > 0 ? 0.25 : 1;
    }
    const dt = rawDt * this.timeScale;
    if (this.phase === 'drive' || this.phase === 'chase') this.simulate(dt);
    else if (this.phase === 'escaped' || this.phase === 'over') this.coast(dt);
    this.camera(rawDt);
    this.view.update(dt);
    this.drawMap();
    this.hudTick(rawDt);
    this.view.render();
  }

  private controls(): Drive {
    if (this.auto) return this.autoDrive();
    const k = this.keys;
    const left = k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0;
    const right = k.has('ArrowRight') || k.has('KeyD') ? 1 : 0;
    const want = left - right;
    this.steer += (want - this.steer) * Math.min(1, (want === 0 ? 10 : 7) * (1 / 60));
    return {
      throttle: k.has('ArrowUp') || k.has('KeyW') ? 1 : 0,
      brake: k.has('ArrowDown') || k.has('KeyS') ? 1 : 0,
      steer: this.steer,
      handbrake: k.has('Space'),
    };
  }

  private autoCop: Cop | null = null;
  private autoDrive(): Drive {
    const p = this.player;
    if (!this.autoCop) this.autoCop = makeCop(-1, p.x, p.z, p.a, p.maxSpeed);
    const c = this.autoCop;
    c.car = p;
    const e = EXITS[this.autoExit]!;
    c.goal = this.phase === 'drive' ? null : { x: e.gx + e.ox * 60, z: e.gz + e.oz * 60 };
    const t = c.goal ?? this.bankAt;
    const d = copDrive(c, t.x, t.z, 0, 0, 1 / 60);
    if (this.phase === 'drive' && Math.hypot(this.bankAt.x - p.x, this.bankAt.z - p.z) < 25) d.throttle = Math.min(d.throttle, 0.5);
    return d;
  }

  private simulate(dt: number) {
    const p = this.player;
    const ctl = this.controls();
    this.slip = stepCar(p, ctl, dt);
    const activeBarriers = this.barriers.filter((b) => !b.broken);
    const hit = collideBoxes(p, [...this.solid, ...activeBarriers.map((b) => b.box)]);
    this.hitCool -= dt;
    if (hit) {
      const bar = activeBarriers.find((b) => b.box === hit.box);
      if (bar && hit.speed > 19) {
        bar.broken = true;
        this.view.breakBarrier(bar.exit);
        p.hp -= 28;
        this.r.smashed++;
        this.r.score += 2000;
        this.view.burst(p.x, 1.2, p.z, 80, new THREE.Color(3, 1.6, 0.4), 1.5);
        this.slam(`SMASHED THROUGH<small>+${money(2000)}</small>`, 'o');
        this.shake = 1.2;
        this.sound.fx.boom();
        // keep momentum through the gap
        p.vx -= hit.nx * hit.speed * 1.2;
        p.vz -= hit.nz * hit.speed * 1.2;
      } else if (hit.speed > 9) {
        const dmg = (hit.speed - 9) * 0.9;
        p.hp -= dmg;
        this.shake = Math.min(1.2, this.shake + hit.speed / 30);
        this.view.burst(hit.x, 1, hit.z, Math.min(40, 6 + Math.floor(hit.speed)), new THREE.Color(3, 1.8, 0.6));
        if (this.hitCool <= 0) {
          this.hitCool = 0.2;
          hit.speed > 18 ? this.sound.fx.boom() : this.sound.fx.clang();
        }
        if (bar && !bar.seen) this.spotBarrier(bar);
      }
    }

    if (this.phase === 'drive') {
      if (Math.hypot(this.bankAt.x - p.x, this.bankAt.z - p.z) < 6) void this.startChase();
    } else {
      this.chaseT += dt;
      this.updateCops(dt);
      this.updateDispatch(dt);
      for (const b of this.barriers) {
        const e = EXITS[b.exit]!;
        if (!b.seen && Math.hypot(e.gx - p.x, e.gz - p.z) < 105) this.spotBarrier(b);
      }
      const out = escapedVia(p.x, p.z);
      if (out !== -1) this.escape(out);
    }
    if (p.hp <= 0) {
      p.hp = 0;
      this.end('WRECKED');
    }
  }

  private spotBarrier(b: { exit: Exit; seen: boolean }) {
    b.seen = true;
    this.slam(`ROADBLOCK<small>${EXIT_NAMES[b.exit]} IS CLOSED · RAM IT FAST OR GO ANOTHER WAY</small>`, 'r');
    this.sound.fx.read();
  }

  private updateCops(dt: number) {
    const p = this.player;
    let nearest = Infinity;
    for (const cop of this.cops) {
      const c = cop.car;
      if (cop.wrecked > 0) {
        cop.wrecked -= dt;
        stepCar(c, { throttle: 0, brake: 1, steer: 0, handbrake: false }, dt);
        if (cop.wrecked <= 0) {
          // back in the chase from somewhere else
          const fresh = this.spawnCop(c.maxSpeed, 120, 230);
          Object.assign(cop, { car: fresh.car, wp: fresh.wp, prev: fresh.prev, goal: null, wrecked: 0, stuck: 0, reverse: 0 });
          this.cops.pop();
        }
        continue;
      }
      // rubber band: far cops get a little help, so the chase stays close
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      c.maxSpeed = Math.min(52, (cop.goal ? 44 : Math.min(47, 39 + this.r.job * 1.6)) + (d > 140 ? 5 : 0));
      const drive = copDrive(cop, p.x, p.z, p.vx, p.vz, dt);
      stepCar(c, drive, dt);
      const hit = collideBoxes(c, this.solid);
      if (hit && hit.speed > 13) {
        c.hp -= (hit.speed - 13) * 3.2;
        this.view.burst(hit.x, 1, hit.z, 10, new THREE.Color(3, 1.8, 0.6));
      }
      const rel = collideCars(p, c);
      if (rel > 4) {
        p.hp -= Math.max(0, rel - 6) * 0.7;
        c.hp -= (rel - 4) * 1.6;
        this.shake = Math.min(1.2, this.shake + rel / 25);
        this.view.burst((p.x + c.x) / 2, 1, (p.z + c.z) / 2, 12 + Math.floor(rel), new THREE.Color(3, 1.5, 0.5));
        if (this.hitCool <= 0) {
          this.hitCool = 0.2;
          this.sound.fx.clang();
        }
      }
      if (c.hp <= 0 && cop.wrecked <= 0) {
        cop.wrecked = 9;
        this.r.copsDown++;
        this.r.score += 1000;
        this.slam(`COP DOWN<small>+${money(1000)}</small>`, 'b');
        this.view.burst(c.x, 1.5, c.z, 50, new THREE.Color(1.5, 1.2, 3), 1.2);
        this.sound.fx.boom();
      }
      if (d < nearest) nearest = d;
      // near miss: fast pass, no contact
      const cool = this.nearCool.get(cop.id) ?? 0;
      if (cool > 0) this.nearCool.set(cop.id, cool - dt);
      else if (d < 4.6 && rel === 0 && speed(p) > 26) {
        this.nearCool.set(cop.id, 2.5);
        this.r.nearMisses++;
        this.r.score += 250;
        this.slam(`NEAR MISS<small>+${money(250)}</small>`, 'c', true);
        this.sound.fx.success(Math.min(5, this.r.nearMisses));
      }
    }
    for (let i = 0; i < this.cops.length; i++) for (let j = i + 1; j < this.cops.length; j++) collideCars(this.cops[i]!.car, this.cops[j]!.car);

    // busted: a cop on you and you are (nearly) stopped
    const close = this.cops.some((c) => c.wrecked <= 0 && Math.hypot(c.car.x - p.x, c.car.z - p.z) < 6.5);
    if (close && speed(p) < 5) this.bust += dt;
    else this.bust = Math.max(0, this.bust - dt * 1.5);
    if (this.bust >= BUST_TIME) this.end('BUSTED');
    this.copDist = nearest;
    this.sound.fx.setDanger(p.hp < 35 || this.bust > 0.5);
  }
  private copDist = Infinity;

  /** Live read: where are you heading? Send a unit to cut you off. */
  private updateDispatch(dt: number) {
    this.liveT -= dt;
    if (this.liveT > 0 || this.chaseT < 3) return;
    this.liveT = 0.8;
    const p = this.player;
    this.live = liveRead(this.prior, p.x, p.z, p.vx, p.vz);
    const top = this.live.indexOf(Math.max(...this.live)) as Exit;
    const max = this.r.job >= 3 ? 2 : 1;
    if (this.live[top]! > 0.55 && top !== this.announced && this.interceptors < max) {
      this.announced = top;
      this.interceptors++;
      const e = EXITS[top]!;
      const gate = { x: e.gx - e.ox * 2, z: e.gz - e.oz * 2 };
      const dGate = Math.hypot(gate.x - p.x, gate.z - p.z);
      if (dGate < 45) return; // too late to cut you off
      // drive in from a corner of that side of the city
      const from = { x: e.ox !== 0 ? e.gx : e.gx + (e.gx > SIZE / 2 ? -2 * S : 2 * S), z: e.oz !== 0 ? e.gz : e.gz + (e.gz > SIZE / 2 ? -2 * S : 2 * S) };
      this.spawnCop(46, 0, 0, from, { x: e.gx + e.ox * 8, z: e.gz + e.oz * 8 });
      this.radio(`Suspect heading for the ${e.name}. Unit ${this.nextCopId}, cut them off at the gate.`);
      this.sound.fx.glitch();
    }
  }

  private escape(exit: Exit) {
    const r = this.r;
    const log = r.log[r.log.length - 1]!;
    log.exit = exit;
    const outsmart = this.prior[exit]! < 0.2 && this.mem.getaways >= 2;
    const timeBonus = Math.max(0, Math.round((75 - this.chaseT) * 100));
    const bag = outsmart ? r.bag * 1.5 : r.bag;
    if (outsmart) r.outsmarted++;
    const payout = Math.round(bag + timeBonus);
    r.score += payout;
    learn(this.mem, this.order, exit);
    save(MEM_KEY, this.mem);
    this.phase = 'escaped';
    this.slowT = 1;
    this.sound.fx.success(5);
    setTimeout(() => this.sound.fx.wave(), 250);
    this.objective('');
    const bars = EXITS.map((e) => {
      const pct = Math.round(this.prior[e.id]! * 100);
      const cls = e.id === exit ? 'you' : this.blocked.includes(e.id) ? 'blk' : '';
      return `<div class="bar ${cls}"><span>${e.name}</span><i style="width:${Math.max(2, pct)}%"></i><b>${pct}%</b>${this.blocked.includes(e.id) ? '<em>ROADBLOCK</em>' : ''}${e.id === exit ? '<em>YOU</em>' : ''}</div>`;
    }).join('');
    setTimeout(() => {
      this.panel.innerHTML = `<div class="hjob"><div class="ak">JOB ${r.job} · ESCAPED VIA THE ${EXIT_NAMES[exit]}</div>
        <div class="score">${money(payout)}</div>
        <div class="row"><span>BAG <b>${money(r.bag)}</b></span><span>SPEED BONUS <b>${money(timeBonus)}</b></span>${outsmart ? '<span class="hot">OUTSMARTED <b>×1.5</b></span>' : ''}</div>
        <div class="learned"><div class="lh">WHERE THE POLICE EXPECTED YOU</div>${bars}
        <div class="lf">${outsmart ? 'They gave that exit under 20%. You beat the read.' : this.prior[exit]! >= 0.4 ? 'They saw that coming. Next time they trust it even more.' : 'They have learned from this getaway.'}</div>
        ${this.seal.hash ? `<div class="sealv">Plan sealed before you moved: #${this.seal.hash.slice(0, 10)} = “${this.seal.text.split('|')[0]}” ✓</div>` : ''}</div>
        <div class="go">ENTER · NEXT JOB (MORE HEAT)</div></div>`;
      this.panel.classList.add('show');
      this.sound.silence();
      const go = (e: KeyboardEvent) => {
        if (e.code !== 'Enter' && e.code !== 'Space') return;
        removeEventListener('keydown', go);
        this.panel.classList.remove('show');
        r.job++;
        this.player.hp = Math.min(100, this.player.hp + 40);
        this.startJob();
      };
      addEventListener('keydown', go);
      if (this.auto) setTimeout(() => go(new KeyboardEvent('keydown', { code: 'Enter' })), 1500);
    }, 1300);
  }

  private end(why: 'BUSTED' | 'WRECKED') {
    if (this.phase === 'over') return;
    const r = this.r;
    this.phase = 'over';
    this.slowT = 1.2;
    this.shake = 1.4;
    this.sound.fx.over();
    this.sound.silence();
    this.sound.fx.stop();
    this.slam(why, 'r');
    this.objective('');
    const isBest = r.score > this.mem.best && r.score > 0;
    if (isBest) this.mem.best = r.score;
    save(MEM_KEY, this.mem);
    this.scores = [...this.scores, r.score].sort((a, b) => b - a).slice(0, 5);
    save(SCORES_KEY, this.scores);
    const lines = habitLines(this.mem);
    const escaped = r.log.filter((l) => l.exit >= 0).length;
    setTimeout(() => {
      this.hud.classList.remove('show');
      const board = this.scores.map((x, i) => `<li class="${x === r.score ? 'me' : ''}"><span>${i + 1}</span>${money(x)}</li>`).join('');
      this.panel.innerHTML = `<div class="aover"><div class="ak">${why === 'BUSTED' ? 'THEY GOT YOU' : 'YOUR CAR IS DONE'}</div><h2 class="why">${why}</h2>
        <div class="score" data-to="${r.score}">$0</div>${isBest ? '<div class="nb">NEW BEST</div>' : `<div class="ab">BEST <b>${money(this.mem.best)}</b></div>`}
        <div class="row"><span>GETAWAYS <b>${escaped}</b></span><span>COPS DOWN <b>${r.copsDown}</b></span><span>OUTSMARTED <b>${r.outsmarted}</b></span><span>NEAR MISSES <b>${r.nearMisses}</b></span></div>
        ${lines.length ? `<div class="learned"><div class="lh">WHAT THE POLICE LEARNED ABOUT YOU</div>${lines.map((l) => `<div>${l}</div>`).join('')}<div class="lf">They keep this file. Next run, change your game.</div></div>` : `<div class="learned"><div class="lf">The police keep a file on every getaway. The more you play, the better they read you.</div></div>`}
        <div class="bottom"><ol class="board">${board}</ol><button class="copy">Copy result</button></div>
        <div class="go">ENTER · NEW RUN</div><div class="alt"><a href="?lanes">lane arcade</a> · <a href="?classic">classic duel</a></div></div>`;
      this.panel.classList.add('show');
      if (isBest) this.sound.fx.best();
      const el = this.panel.querySelector<HTMLElement>('.score')!;
      const t0 = performance.now();
      const tick = (now: number) => {
        const k = Math.min(1, (now - t0) / 1200);
        el.textContent = money(r.score * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      this.panel.querySelector<HTMLButtonElement>('.copy')!.onclick = async (e) => {
        const b = e.currentTarget as HTMLButtonElement;
        const txt = `DEADHAND: HEAT — ${money(r.score)} · ${escaped} getaway${escaped === 1 ? '' : 's'} · ${r.outsmarted} outsmarted · ${why}. The police learn your getaway.`;
        try {
          await navigator.clipboard.writeText(txt);
          b.textContent = 'Copied';
        } catch {
          b.textContent = txt;
        }
      };
      const go = (e: KeyboardEvent) => {
        if (e.code !== 'Enter') return;
        removeEventListener('keydown', go);
        this.panel.classList.remove('show');
        void this.sound.init().then(() => this.sound.fx.start(1));
        this.startRun();
      };
      addEventListener('keydown', go);
    }, 1800);
  }

  /** After the end: let things roll to a stop. */
  private coast(dt: number) {
    stepCar(this.player, { throttle: 0, brake: this.phase === 'over' ? 0.6 : 0, steer: 0, handbrake: false }, dt);
    collideBoxes(this.player, this.solid);
    for (const cop of this.cops) {
      const c = cop.car;
      const d = copDrive(cop, this.player.x, this.player.z, 0, 0, dt);
      if (this.phase === 'escaped') d.throttle *= 0.3;
      stepCar(c, d, dt);
      collideBoxes(c, this.solid);
      collideCars(this.player, c);
    }
  }

  // ------------------------------------------------------------------ camera & HUD
  private placeIdleCamera() {
    this.view.camera.position.set(SIZE / 2 - 120, 90, SIZE + 60);
    this.view.camera.lookAt(SIZE / 2, 10, SIZE / 2);
  }

  private camera(dt: number) {
    const cam = this.view.camera;
    const p = this.player;
    // place meshes
    this.view.placeCar(this.view.player, p.x, p.z, p.a, forwardSpeed(p), -Math.max(-0.08, Math.min(0.08, this.steer * speed(p) * 0.0025)));
    this.view.player.brake.color.setScalar(this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 3.5 : 1.2).multiply(new THREE.Color(1, 0.1, 0.12));
    this.cops.forEach((cop, i) => {
      const m = this.view.copMesh(i);
      m.group.visible = true;
      this.view.placeCar(m, cop.car.x, cop.car.z, cop.car.a, forwardSpeed(cop.car), cop.wrecked > 0 ? 0.25 : 0);
    });
    this.view.hideCops(this.cops.length);
    const near = [...this.cops]
      .filter((c) => c.wrecked <= 0)
      .sort((a, b) => Math.hypot(a.car.x - p.x, a.car.z - p.z) - Math.hypot(b.car.x - p.x, b.car.z - p.z))
      .slice(0, 2)
      .map((c) => ({ x: c.car.x, z: c.car.z }));
    this.view.setCopLights(near);
    const target = this.phase === 'drive' ? this.bankAt : null;
    this.view.setArrow(p.x, p.z, target, 0x39ff88);

    if (this.phase === 'title') {
      const t = performance.now() / 1000;
      cam.position.set(SIZE / 2 + Math.cos(t * 0.05) * 260, 110, SIZE / 2 + Math.sin(t * 0.05) * 260);
      cam.lookAt(SIZE / 2, 20, SIZE / 2);
      cam.fov = 55;
      cam.updateProjectionMatrix();
      return;
    }
    const sp = speed(p);
    // follow the direction of travel when sliding, else the nose
    const velYaw = Math.atan2(p.vx, p.vz);
    const fwd = forwardSpeed(p);
    const want = sp > 6 && fwd > 0 ? velYaw + 0.35 * Math.atan2(Math.sin(p.a - velYaw), Math.cos(p.a - velYaw)) : p.a;
    let dy = want - this.camYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.camYaw += dy * Math.min(1, dt * 5);
    const back = 10.5 + sp * 0.06;
    const tx = p.x - Math.sin(this.camYaw) * back;
    const tz = p.z - Math.cos(this.camYaw) * back;
    const ty = 4.3 + sp * 0.025;
    const k = Math.min(1, dt * 7);
    cam.position.x += (tx - cam.position.x) * k;
    cam.position.y += (ty - cam.position.y) * k;
    cam.position.z += (tz - cam.position.z) * k;
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const s = this.shake * this.shake * 0.9;
    cam.position.x += (Math.random() - 0.5) * s;
    cam.position.y += (Math.random() - 0.5) * s;
    cam.lookAt(p.x + Math.sin(this.camYaw) * 8, 1.6, p.z + Math.cos(this.camYaw) * 8);
    cam.fov = 62 + Math.min(20, sp * 0.42);
    cam.updateProjectionMatrix();
    this.sound.update(dt, sp, this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.auto ? 1 : 0, this.slip, this.phase === 'chase' ? this.copDist : Infinity, this.phase === 'drive' || this.phase === 'chase');
  }

  private hudJob() {
    (this.hud.querySelector('.h-job') as HTMLElement).textContent = `JOB ${this.r.job}`;
    const lit = Math.min(5, this.r.job);
    this.hud.querySelectorAll('.h-heat i').forEach((el, i) => el.classList.toggle('on', i < lit));
  }

  private hudTick(dt: number) {
    if (this.phase === 'title') return;
    const p = this.player;
    this.shownScore += (this.r.score - this.shownScore) * Math.min(1, dt * 6);
    (this.hud.querySelector('.h-score') as HTMLElement).textContent = money(Math.floor(this.shownScore + 0.01));
    (this.hud.querySelector('.h-bag') as HTMLElement).textContent = this.phase === 'chase' ? `BAG ${money(this.r.bag)}` : '';
    (this.hud.querySelector('.h-spd') as HTMLElement).textContent = String(Math.round(speed(p) * 3.6));
    const hp = this.hud.querySelector('.h-hp i') as HTMLElement;
    hp.style.width = `${Math.max(0, p.hp)}%`;
    hp.classList.toggle('low', p.hp < 35);
    const bust = this.hud.querySelector('.h-bust') as HTMLElement;
    bust.classList.toggle('show', this.bust > 0.05);
    (bust.querySelector('i') as HTMLElement).style.width = `${Math.min(100, (this.bust / BUST_TIME) * 100)}%`;
    this.hud.classList.toggle('chase', this.phase === 'chase');
  }

  private radioT = 0;
  private radio(text: string) {
    const el = this.hud.querySelector('.h-radio') as HTMLElement;
    const span = el.querySelector('span') as HTMLElement;
    span.textContent = '';
    el.classList.add('show');
    let i = 0;
    const id = ++this.radioT;
    const type = () => {
      if (id !== this.radioT) return;
      span.textContent = text.slice(0, ++i);
      if (i < text.length) setTimeout(type, 16);
      else setTimeout(() => id === this.radioT && el.classList.remove('show'), 5200);
    };
    type();
  }

  private slamT = 0;
  private slam(html: string, cls: string, small = false) {
    const el = this.hud.querySelector('.h-slam') as HTMLElement;
    el.className = `h-slam ${cls}${small ? ' sm' : ''}`;
    el.innerHTML = html;
    void el.offsetWidth;
    el.classList.add('show');
    const id = ++this.slamT;
    setTimeout(() => id === this.slamT && el.classList.remove('show'), 1500);
  }

  private objective(t: string) {
    (this.hud.querySelector('.h-obj') as HTMLElement).textContent = t;
  }

  private drawMap() {
    if (this.phase === 'title') return;
    const g = this.map.getContext('2d')!;
    const W = this.map.width;
    const pad = 70;
    const sc = W / (SIZE + pad * 2);
    const X = (x: number) => (x + pad) * sc;
    g.clearRect(0, 0, W, W);
    g.fillStyle = 'rgba(6,4,14,0.82)';
    g.fillRect(0, 0, W, W);
    g.fillStyle = 'rgba(40,36,60,0.9)';
    for (const b of blocks()) g.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * sc, (b.z1 - b.z0) * sc);
    // exits
    g.font = '700 9px Arial';
    g.textAlign = 'center';
    for (const e of EXITS) {
      const blockedSeen = this.barriers.find((b) => b.exit === e.id && b.seen && !b.broken);
      const ex = X(e.gx + e.ox * 40);
      const ez = X(e.gz + e.oz * 40);
      g.strokeStyle = blockedSeen ? '#ff3a3a' : '#00e5ff';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(X(e.gx), X(e.gz));
      g.lineTo(ex, ez);
      g.stroke();
      if (this.phase === 'chase') {
        g.fillStyle = blockedSeen ? '#ff5a5a' : '#7ff0ff';
        g.fillText(blockedSeen ? '✕ ' + e.name : e.name, Math.max(22, Math.min(W - 22, ex + e.ox * 4)), Math.max(10, Math.min(W - 4, ez + e.oz * 8 + 3)));
      }
    }
    if (this.phase === 'drive') {
      g.fillStyle = '#39ff88';
      g.beginPath();
      g.arc(X(this.bankAt.x), X(this.bankAt.z), 5 + Math.sin(performance.now() / 150) * 1.5, 0, Math.PI * 2);
      g.fill();
    }
    const flip = Math.floor(performance.now() / 125) % 2 === 0;
    for (const c of this.cops) {
      g.fillStyle = c.wrecked > 0 ? '#555' : flip ? '#ff3a4a' : '#4a6bff';
      g.beginPath();
      g.arc(X(c.car.x), X(c.car.z), 3.2, 0, Math.PI * 2);
      g.fill();
    }
    const p = this.player;
    g.save();
    g.translate(X(p.x), X(p.z));
    g.rotate(-p.a + Math.PI);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(0, -6);
    g.lineTo(4, 5);
    g.lineTo(-4, 5);
    g.closePath();
    g.fill();
    g.restore();
  }
}

