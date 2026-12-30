import { VoicePlayer } from '../audio/voice';
import { AudioDirector } from '../audio/audioDirector';
import { sha256Hex } from '../engine/commit';
import { Rng } from '../engine/rng';
import { READ_HIT } from '../ai/phrases';
import type { World } from '../render/world';
import { emptyMemory, habitLines, remember, type Lane, type LaneMemory, type ShotPlan } from './brain';
import { CITIES, MAX_COMBO, SHIELD_RISE_MS, SWERVE_MS, attackShield, attackWindowMs, defencePlan, fallMs, newRun, resolveAttack, resolveDefence, type RunState } from './run';
import { ArcadeSound } from './sound';

/**
 * DEADHAND ARCADE: the controller. Owns timing, input, sound and drawing; the rules live in
 * run.ts and the machine's mind in brain.ts. The 3D desert keeps rendering behind a 2D overlay.
 *
 * Fairness: before every turn it commits (SHA-256 over lane + turn + a random nonce) to where it
 * will strike, or where it will shield, and shows the start of the hash. After the turn the hash
 * is recomputed in front of you: it cannot move its missile or shield after you press a key.
 */
const MEM_KEY = 'deadhand.arcade.v2';
const SCORES_KEY = 'deadhand.arcade.scores';
const LANE_KEYS: Record<string, Lane> = { ArrowLeft: 0, a: 0, A: 0, '1': 0, ArrowUp: 1, ArrowDown: 1, s: 1, S: 1, w: 1, W: 1, '2': 1, ArrowRight: 2, d: 2, D: 2, '3': 2 };
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const nonce = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
const C = { amber: '#ffb54a', red: '#ff4a2e', bone: '#f2ece0', dim: 'rgba(242,236,224,0.55)', cyan: '#7fe7ff', white: '#ffffff' };
const FONT = "'Helvetica Neue', 'Segoe UI', Arial, sans-serif";
const MONO = "'SF Mono', 'Cascadia Mono', Consolas, monospace";

function load<T>(key: string, fallback: T, ok: (v: T) => boolean): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
    return v !== null && ok(v) ? v : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage is a bonus */
  }
}

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; drag: number; }
interface Floater { x: number; y: number; text: string; color: string; size: number; t: number; dur: number; slam: boolean; }

interface View {
  phase: 'TITLE' | 'DEFEND' | 'ATTACK' | 'GAP' | 'OVER';
  glitch: { lane: Lane; until: number } | null;
  missile: { start: number; dur: number; target: Lane; up: boolean } | null;
  shield: { lane: Lane; at: number; mine: boolean } | null;
  timer: { start: number; dur: number } | null;
  hash: string;
  proof: 'none' | 'ok' | 'fail';
  banner: { text: string; sub: string; start: number; dur: number } | null;
}

export class Arcade {
  private sound = new ArcadeSound();
  private voice = new VoicePlayer(new AudioDirector());
  private canvas = document.createElement('canvas');
  private g = this.canvas.getContext('2d')!;
  private panel = document.createElement('div');
  private mem = load<LaneMemory>(MEM_KEY, emptyMemory(), (m) => m.v === 2 && !!m.defence && !!m.attack);
  private scores = load<number[]>(SCORES_KEY, [], Array.isArray);
  private s: RunState = newRun();
  private rng = new Rng((Math.random() * 2 ** 31) >>> 0);
  private parts: Particle[] = [];
  private floaters: Floater[] = [];
  private shake = 0;
  private flash: { color: string; a: number } = { color: '#fff', a: 0 };
  private hitstopUntil = 0;
  private shownScore = 0;
  private comboPop = 0;
  private lanePulse: [number, number, number] = [0, 0, 0];
  private cityFlash: { side: 'you' | 'it'; at: number } | null = null;
  private readStreak = 0;
  private press: ((l: Lane) => void) | null = null;
  private v: View = { phase: 'TITLE', glitch: null, missile: null, shield: null, timer: null, hash: '', proof: 'none', banner: null };
  private last = performance.now();

  constructor(private world: World, root: HTMLElement) {
    this.canvas.className = 'arcade-canvas';
    this.panel.className = 'arcade-panel';
    root.append(this.canvas, this.panel);
    addEventListener('resize', () => this.resize());
    this.resize();
    addEventListener('keydown', (e) => {
      if (e.key === 'm' || e.key === 'M') this.sound.setMuted(!this.sound.muted);
      const l = LANE_KEYS[e.key];
      if (l !== undefined && this.press) {
        e.preventDefault();
        this.press(l);
      }
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.press) return;
      const mid = this.laneX(1), half = this.laneW() / 2;
      this.press((e.clientX < mid - half ? 0 : e.clientX > mid + half ? 2 : 1) as Lane);
    });
  }

  private resize() {
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    this.canvas.width = innerWidth * dpr;
    this.canvas.height = innerHeight * dpr;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  frame(dt: number) {
    this.world.frame(dt);
    this.draw();
  }

  // ================================================================ flow
  async run() {
    this.world.rig.go('GAME', 0);
    this.world.snap();
    void this.voice.load();
    for (;;) {
      await this.title();
      await this.play();
      await this.results();
    }
  }

  private title(): Promise<void> {
    this.v.phase = 'TITLE';
    const best = this.mem.best ? `<div class="ab">BEST <b>${this.mem.best}</b>${this.mem.runs ? ` · IT HAS STUDIED YOU FOR ${this.mem.runs} RUN${this.mem.runs > 1 ? 'S' : ''}` : ''}</div>` : '';
    this.panel.innerHTML = `<div class="atitle"><div class="ak">DEADHAND</div><h1>ARCADE</h1>
      <div class="rules"><div><b>DEFEND</b><span>It fires down a lane. Shield the right one.</span></div><div><b>ATTACK</b><span>You fire. Pick the lane it is not shielding.</span></div></div>
      <p class="small">Its missile swerves at the last moment, faster than your shield can rise. You cannot react: <b>read it</b>. It reads you too, and it remembers.</p>
      <div class="keys"><span>←</span><span>↑</span><span>→</span></div><div class="small">or tap a lane · M mutes</div>
      ${best}<div class="go">PRESS ANY KEY</div><a class="classic" href="?classic">or play the classic duel</a></div>`;
    this.panel.classList.add('show');
    return new Promise((res) => {
      const go = async (e?: Event) => {
        if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || e.key === 'm' || e.key === 'M')) return;
        if (e && (e.target as HTMLElement)?.closest?.('a')) return;
        removeEventListener('keydown', go);
        removeEventListener('pointerdown', go);
        await this.sound.init();
        this.panel.classList.remove('show');
        res();
      };
      addEventListener('keydown', go);
      addEventListener('pointerdown', go);
    });
  }

  private async play() {
    this.s = newRun();
    this.shownScore = 0;
    this.readStreak = 0;
    this.parts = [];
    this.floaters = [];
    this.world.cities.reset();
    this.world.strikes.clear();
    document.body.classList.add('arcade-on');
    this.sound.setCombo(0);
    this.sound.setDanger(false);
    this.sound.start(1);
    await this.bannerFor('WAVE 1', 'SHIELD · THEN FIRE', 1100);
    while (!this.s.over) {
      if (this.s.turn === 'DEFEND') await this.defend();
      else await this.attack();
      this.syncWorld();
    }
    this.sound.stop();
    this.sound.over();
    this.flash = { color: C.red, a: 0.8 };
    this.shake = 1.4;
    this.v.phase = 'OVER';
    await wait(900);
    this.mem = remember(this.mem, this.s.defence, this.s.attack, this.s.score);
    save(MEM_KEY, this.mem);
    this.scores = [...this.scores, this.s.score].sort((a, b) => b - a).slice(0, 5);
    save(SCORES_KEY, this.scores);
  }

  private syncWorld() {
    const c = this.world.cities;
    c.reset();
    c.set('player', Math.round((this.s.you * 10) / CITIES), true);
    c.set('adversary', Math.round((this.s.it * 10) / CITIES), true);
    this.sound.setCombo(this.s.combo);
    this.sound.setDanger(this.s.you <= 3);
  }

  // ---------------------------------------------------------------- DEFEND
  private async defend() {
    const s = this.s;
    const p: ShotPlan = defencePlan(s, this.mem, this.rng);
    const n = nonce();
    const turnNo = s.turns + 1;
    const hash = await sha256Hex(`${p.target}|${turnNo}|${n}`);
    Object.assign(this.v, { phase: 'DEFEND', hash, proof: 'none', shield: null });
    // The glitch: a flicker over one lane. Sometimes the real lane, sometimes a fake.
    this.v.glitch = { lane: p.tell, until: performance.now() + 240 };
    this.sound.glitch();
    await wait(270);
    const dur = fallMs(s.wave);
    const start = performance.now();
    this.v.missile = { start, dur, target: p.target, up: false };
    this.sound.launch(dur);
    let shield: { lane: Lane; at: number } | null = null;
    this.press = (l) => {
      if (shield) return; // one shield per missile
      shield = { lane: l, at: performance.now() };
      this.v.shield = { lane: l, at: shield.at, mine: true };
      this.lanePulse[l] = 1;
      this.sound.shield();
    };
    await wait(dur);
    this.press = null;
    const impact = start + dur;
    const sh = shield as { lane: Lane; at: number } | null;
    const inTime = !!sh && sh.at <= impact - SHIELD_RISE_MS;
    const res = resolveDefence(s, p, inTime ? sh!.lane : null);
    this.v.missile = null;
    const x = this.laneX(p.target), y = this.bottom() - 18;
    if (res.success) {
      this.hitstop(70);
      this.sparks(x, y, C.amber, 46, 1);
      this.flash = { color: C.amber, a: 0.22 };
      this.shake = 0.35;
      this.comboPop = 1;
      this.sound.success(s.combo);
      this.float(x, y - 60, `BLOCKED +${res.gained}`, C.amber, 30);
    } else {
      this.hitstop(110);
      this.sparks(x, this.bottom() + 20, C.red, 80, 1.6);
      this.smoke(x, this.bottom() + 20);
      this.flash = { color: C.red, a: 0.3 };
      this.shake = 1;
      this.cityFlash = { side: 'you', at: performance.now() };
      this.world.strikes.launch('adversary', 'E');
      this.sound.boom();
      this.float(x, y - 60, sh && !inTime ? 'TOO LATE' : 'HIT', C.red, 34);
    }
    this.v.proof = (await sha256Hex(`${p.target}|${turnNo}|${n}`)) === hash ? 'ok' : 'fail';
    this.afterRead(res.read && !res.success);
    await this.gap(240);
  }

  // ---------------------------------------------------------------- ATTACK
  private async attack() {
    const s = this.s;
    const { shield } = attackShield(s, this.mem, this.rng);
    const n = nonce();
    const turnNo = s.turns + 1;
    const hash = await sha256Hex(`${shield}|${turnNo}|${n}`);
    Object.assign(this.v, { phase: 'ATTACK', hash, proof: 'none', shield: null });
    const dur = attackWindowMs(s.wave);
    this.v.timer = { start: performance.now(), dur };
    let fire: Lane | null = null;
    await new Promise<void>((res) => {
      const t = setTimeout(() => {
        this.press = null;
        res();
      }, dur);
      this.press = (l) => {
        fire = l;
        this.press = null;
        clearTimeout(t);
        res();
      };
    });
    this.v.timer = null;
    const f = fire as Lane | null;
    if (f !== null) {
      this.lanePulse[f] = 1;
      this.sound.fire();
      this.v.missile = { start: performance.now(), dur: 280, target: f, up: true };
      await wait(280);
      this.v.missile = null;
    }
    this.v.shield = { lane: shield, at: performance.now() - SHIELD_RISE_MS, mine: false };
    const res = resolveAttack(s, shield, f);
    const y = this.top() + 18;
    if (f === null) {
      this.sound.buzz();
      this.float(this.laneX(1), this.bottom() - 80, 'TOO SLOW', C.red, 30);
    } else if (res.success) {
      const x = this.laneX(f);
      this.hitstop(80);
      this.sparks(x, this.top() - 20, C.amber, 70, 1.4);
      this.smoke(x, this.top() - 20);
      this.flash = { color: C.white, a: 0.25 };
      this.shake = 0.6;
      this.comboPop = 1;
      this.cityFlash = { side: 'it', at: performance.now() };
      this.sound.success(s.combo);
      this.float(x, y + 70, `HIT +${res.gained - (res.waveCleared ? 100 * (s.wave - 1) : 0)}`, C.amber, 30);
    } else {
      const x = this.laneX(f);
      this.sparks(x, y + 10, C.cyan, 30, 0.8);
      this.shake = 0.25;
      this.sound.clang();
      this.float(x, y + 70, 'SHIELDED', C.red, 30);
    }
    this.v.proof = (await sha256Hex(`${shield}|${turnNo}|${n}`)) === hash ? 'ok' : 'fail';
    this.afterRead(res.read);
    await this.gap(240);
    if (res.waveCleared) {
      this.world.strikes.clear();
      this.sound.wave();
      this.sound.setWave(s.wave);
      this.flash = { color: C.amber, a: 0.5 };
      for (let i = 0; i < 6; i++) this.sparks(innerWidth * (0.2 + Math.random() * 0.6), innerHeight * (0.3 + Math.random() * 0.3), i % 2 ? C.amber : C.white, 30, 1.6);
      await this.bannerFor(`WAVE ${s.wave}`, `+${100 * (s.wave - 1)} · FASTER · IT PLAYS COLDER`, 1500);
    }
  }

  /** When it read you, say so: a red slam, and after three in a row, its voice. */
  private afterRead(read: boolean) {
    if (!read) {
      this.readStreak = 0;
      return;
    }
    this.readStreak++;
    this.sound.read();
    this.float(innerWidth / 2, innerHeight * 0.47, this.readStreak >= 2 ? `IT READ YOU ×${this.readStreak}` : 'IT READ YOU', C.red, 44, true);
    if (this.readStreak === 3) void this.voice.speak(READ_HIT[Math.min(4, Math.floor(this.mem.runs / 2))]!);
  }

  private async gap(ms: number) {
    this.v.phase = 'GAP';
    await wait(ms);
    this.v.shield = null;
    this.v.glitch = null;
  }

  private async bannerFor(text: string, sub: string, ms: number) {
    this.v.banner = { text, sub, start: performance.now(), dur: ms };
    await wait(ms);
    this.v.banner = null;
  }

  // ---------------------------------------------------------------- RESULTS
  private results(): Promise<void> {
    const s = this.s;
    const isBest = this.mem.best === s.score && s.score > 0;
    if (isBest) this.sound.best();
    const lines = habitLines(s.defence, s.attack);
    const readPct = s.turns ? Math.round((100 * s.reads) / s.turns) : 0;
    const share = `DEADHAND ARCADE · ${s.score} pts · wave ${s.wave} · combo ×${s.bestCombo} · it read me ${readPct}%`;
    const board = this.scores.map((x, i) => `<li class="${x === s.score ? 'me' : ''}"><span>${i + 1}</span>${x}</li>`).join('');
    this.panel.innerHTML = `<div class="aover"><div class="ak">YOUR CITIES ARE GONE</div><div class="score" data-to="${s.score}">0</div>${isBest ? '<div class="nb">NEW BEST</div>' : `<div class="ab">BEST <b>${this.mem.best}</b></div>`}
      <div class="row"><span>WAVE <b>${s.wave}</b></span><span>BEST COMBO <b>×${s.bestCombo}</b></span><span>IT READ YOU <b>${readPct}%</b></span></div>
      ${lines.length ? `<div class="learned"><div class="lh">WHAT IT LEARNED ABOUT YOU</div>${lines.map((l) => `<div>${l}</div>`).join('')}<div class="lf">It remembers this next run. Change your game.</div></div>` : ''}
      <div class="bottom"><ol class="board">${board}</ol><button class="copy">Copy result</button></div>
      <div class="go">ENTER · PLAY AGAIN</div><a class="classic" href="?classic">play the classic duel</a></div>`;
    this.panel.classList.add('show');
    // Count the score up.
    const el = this.panel.querySelector<HTMLElement>('.score')!;
    const t0 = performance.now();
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / 900);
      el.textContent = String(Math.round(s.score * (1 - Math.pow(1 - k, 3))));
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    this.panel.querySelector<HTMLButtonElement>('.copy')!.onclick = async (e) => {
      e.stopPropagation();
      const b = e.currentTarget as HTMLButtonElement;
      try {
        await navigator.clipboard.writeText(`${share}\n${location.origin}${location.pathname}`);
        b.textContent = 'Copied';
      } catch {
        b.textContent = share;
      }
    };
    return new Promise((res) => {
      const go = (e: Event) => {
        if (performance.now() - t0 < 1000) return; // no accidental restart from a late key press
        if (e.target instanceof HTMLElement && e.target.closest('a, button')) return;
        if (e instanceof KeyboardEvent && !['Enter', ' '].includes(e.key)) return;
        removeEventListener('keydown', go);
        removeEventListener('pointerdown', go);
        this.panel.classList.remove('show');
        document.body.classList.remove('arcade-on');
        res();
      };
      addEventListener('keydown', go);
      addEventListener('pointerdown', go);
    });
  }

  // ================================================================ effects
  private hitstop(ms: number) {
    this.hitstopUntil = performance.now() + ms;
  }
  private sparks(x: number, y: number, color: string, n: number, power: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (120 + Math.random() * 520) * power;
      this.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120 * power, life: 0, max: 0.35 + Math.random() * 0.5, color, size: 1.5 + Math.random() * 3, drag: 2.6 });
    }
  }
  private smoke(x: number, y: number) {
    for (let i = 0; i < 14; i++) this.parts.push({ x: x + (Math.random() - 0.5) * 40, y, vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 80, life: 0, max: 0.9 + Math.random() * 0.8, color: 'smoke', size: 14 + Math.random() * 18, drag: 1 });
  }
  private float(x: number, y: number, text: string, color: string, size: number, slam = false) {
    // Only the newest message per spot: old ones clear out instead of piling up.
    if (!slam) this.floaters = this.floaters.filter((f) => f.slam || Math.abs(f.x - x) > 40);
    else this.floaters = this.floaters.filter((f) => !f.slam);
    this.floaters.push({ x, y, text, color, size, t: 0, dur: slam ? 0.85 : 0.6, slam });
  }

  // ================================================================ drawing
  private laneW() {
    return Math.min(innerWidth * 0.66, 960) / 3;
  }
  private laneX(l: Lane) {
    return innerWidth / 2 + (l - 1) * this.laneW();
  }
  private top() {
    return innerHeight * 0.17;
  }
  private bottom() {
    return innerHeight * 0.8;
  }

  /** one soft ember, drawn once and stamped for every smoke particle */
  private static readonly ember = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const sg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    sg.addColorStop(0, 'rgba(255,90,40,0.16)');
    sg.addColorStop(1, 'rgba(255,90,40,0)');
    g.fillStyle = sg;
    g.fillRect(0, 0, 64, 64);
    return c;
  })();

  private layerCache: { key: string; wash: HTMLCanvasElement; red: HTMLCanvasElement; lanes: HTMLCanvasElement } | null = null;

  /** The parts of the picture that only change with the screen size, drawn once (blurs are the costly part of 2D canvas). */
  private layers(W: number, H: number) {
    const key = `${W}x${H}x${this.canvas.width}`;
    if (this.layerCache?.key === key) return this.layerCache;
    const k = this.canvas.width / W;
    const make = (paint: (g: CanvasRenderingContext2D) => void) => {
      const c = document.createElement('canvas');
      c.width = this.canvas.width;
      c.height = this.canvas.height;
      const g = c.getContext('2d')!;
      g.setTransform(k, 0, 0, k, 0, 0);
      paint(g);
      return c;
    };
    const vignette = (g: CanvasRenderingContext2D, edge: string) => {
      const vg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.95);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, edge);
      g.fillStyle = vg;
      g.fillRect(0, 0, W, H);
    };
    const top = this.top(), bottom = this.bottom(), lw = this.laneW();
    this.layerCache = {
      key,
      wash: make((g) => {
        g.fillStyle = 'rgba(4,3,3,0.66)';
        g.fillRect(0, 0, W, H);
        vignette(g, 'rgba(0,0,0,0.6)');
      }),
      red: make((g) => vignette(g, 'rgba(120,10,0,1)')),
      lanes: make((g) => {
        for (const l of [0, 1, 2] as Lane[]) {
          const x = this.laneX(l);
          const grad = g.createLinearGradient(0, top, 0, bottom);
          grad.addColorStop(0, 'rgba(255,181,74,0.0)');
          grad.addColorStop(1, 'rgba(255,181,74,0.06)');
          g.fillStyle = grad;
          g.fillRect(x - lw / 2 + 8, top, lw - 16, bottom - top);
          g.shadowColor = C.amber;
          g.shadowBlur = 14;
          g.strokeStyle = 'rgba(255,181,74,0.28)';
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(x - lw / 2 + 8, top);
          g.lineTo(x - lw / 2 + 8, bottom);
          g.moveTo(x + lw / 2 - 8, top);
          g.lineTo(x + lw / 2 - 8, bottom);
          g.stroke();
        }
      }),
    };
    return this.layerCache;
  }

  private draw() {
    const g = this.g;
    const W = innerWidth, H = innerHeight;
    const now = performance.now();
    const rawDt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const frozen = now < this.hitstopUntil;
    const dt = frozen ? 0 : rawDt;
    g.clearRect(0, 0, W, H);
    if (this.v.phase === 'TITLE') return;

    // decay
    this.shake = Math.max(0, this.shake - rawDt * 2.6);
    this.flash.a = Math.max(0, this.flash.a - rawDt * 2.2);
    this.comboPop = Math.max(0, this.comboPop - rawDt * 3);
    for (const l of [0, 1, 2] as Lane[]) this.lanePulse[l] = Math.max(0, this.lanePulse[l] - rawDt * 2.5);
    this.shownScore += (this.s.score - this.shownScore) * Math.min(1, rawDt * 10);

    // dark wash + vignette (red when your last cities are at stake): drawn once per screen size, then reused
    const L = this.layers(W, H);
    const danger = this.s.you <= 3 && this.v.phase !== 'OVER';
    if (danger) {
      g.fillStyle = 'rgba(4,3,3,0.66)';
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 0.45 + 0.25 * Math.sin(now / 160);
      g.drawImage(L.red, 0, 0, W, H);
      g.globalAlpha = 1;
    } else g.drawImage(L.wash, 0, 0, W, H);

    g.save();
    if (this.shake > 0) g.translate((Math.random() - 0.5) * 22 * this.shake, (Math.random() - 0.5) * 16 * this.shake);
    const top = this.top(), bottom = this.bottom(), lw = this.laneW();

    // neon lanes: the resting glow is cached; a pulse adds cheap strokes on top (no per-frame blur)
    g.globalCompositeOperation = 'lighter';
    g.drawImage(L.lanes, 0, 0, W, H);
    for (const l of [0, 1, 2] as Lane[]) {
      const x = this.laneX(l), p = this.lanePulse[l];
      if (p < 0.01) continue;
      const grad = g.createLinearGradient(0, top, 0, bottom);
      grad.addColorStop(0, 'rgba(255,181,74,0.0)');
      grad.addColorStop(1, `rgba(255,181,74,${p * 0.2})`);
      g.fillStyle = grad;
      g.fillRect(x - lw / 2 + 8, top, lw - 16, bottom - top);
      for (const [w, a] of [[9, 0.12], [4, 0.25], [1.5, 0.6]] as const) {
        g.strokeStyle = `rgba(255,181,74,${a * p})`;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x - lw / 2 + 8, top);
        g.lineTo(x - lw / 2 + 8, bottom);
        g.moveTo(x + lw / 2 - 8, top);
        g.lineTo(x + lw / 2 - 8, bottom);
        g.stroke();
      }
    }
    g.globalCompositeOperation = 'source-over';

    // lane labels
    g.font = `600 12px ${FONT}`;
    g.textAlign = 'center';
    g.fillStyle = 'rgba(242,236,224,0.45)';
    for (const l of [0, 1, 2] as Lane[]) g.fillText(['←', '↑', '→'][l]!, this.laneX(l), bottom + 62);

    // cities
    this.cityRow(this.s.it, top - 26, C.amber, this.cityFlash?.side === 'it' ? now - this.cityFlash.at : 9999);
    this.cityRow(this.s.you, bottom + 36, C.bone, this.cityFlash?.side === 'you' ? now - this.cityFlash.at : 9999);

    // glitch
    if (this.v.glitch && now < this.v.glitch.until) {
      const x = this.laneX(this.v.glitch.lane);
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 10; i++) {
        g.fillStyle = Math.random() < 0.3 ? 'rgba(127,231,255,0.8)' : 'rgba(255,240,220,0.9)';
        g.fillRect(x - lw * 0.42 + Math.random() * lw * 0.7, top + Math.random() * 90, lw * (0.08 + Math.random() * 0.3), 2 + Math.random() * 7);
      }
      g.globalCompositeOperation = 'source-over';
    }

    // missile
    const m = this.v.missile;
    if (m) {
      const k = Math.min(1, (now - m.start) / m.dur);
      let x: number, y: number;
      if (m.up) {
        x = this.laneX(m.target);
        y = bottom - (bottom - top) * (k * k);
      } else {
        const swerveK = 1 - SWERVE_MS / m.dur;
        const sk = k < swerveK ? 0 : (k - swerveK) / (1 - swerveK);
        x = this.laneX(1) + (this.laneX(m.target) - this.laneX(1)) * Math.min(1, sk * 1.2);
        y = top + (bottom - top) * k;
      }
      const col = m.up ? C.amber : C.red;
      if (!frozen) this.parts.push({ x: x + (Math.random() - 0.5) * 6, y, vx: (Math.random() - 0.5) * 40, vy: (m.up ? 1 : -1) * 60, life: 0, max: 0.35, color: col, size: 3 + Math.random() * 3, drag: 3 });
      g.globalCompositeOperation = 'lighter';
      const halo = g.createRadialGradient(x, y, 0, x, y, 46);
      halo.addColorStop(0, col);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = halo;
      g.fillRect(x - 46, y - 46, 92, 92);
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(x, y, 7, 0, Math.PI * 2);
      g.fill();
      g.globalCompositeOperation = 'source-over';
    }

    // shields
    const sh = this.v.shield;
    if (sh) {
      const rise = Math.min(1, (now - sh.at) / SHIELD_RISE_MS);
      const x = this.laneX(sh.lane);
      const mine = sh.mine;
      const col = mine ? '127,231,255' : '255,74,46';
      g.globalCompositeOperation = 'lighter';
      g.shadowColor = `rgb(${col})`;
      g.shadowBlur = 30;
      g.strokeStyle = `rgba(${col},${0.35 + 0.65 * rise})`;
      g.lineWidth = 4 + 6 * rise;
      g.beginPath();
      const r = lw * 0.44 * (0.3 + 0.7 * rise);
      if (mine) g.arc(x, bottom + 30, r, Math.PI * 1.08, Math.PI * 1.92);
      else g.arc(x, top - 30, r, Math.PI * 0.08, Math.PI * 0.92);
      g.stroke();
      g.shadowBlur = 0;
      g.globalCompositeOperation = 'source-over';
    }

    // particles
    g.globalCompositeOperation = 'lighter';
    this.parts = this.parts.filter((p) => p.life < p.max);
    for (const p of this.parts) {
      p.life += dt;
      p.vx *= Math.max(0, 1 - p.drag * dt);
      p.vy = p.vy * Math.max(0, 1 - p.drag * dt) + (p.color === 'smoke' ? -10 : 380) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const a = 1 - p.life / p.max;
      if (p.color === 'smoke') {
        // embers, not soot: a soft warm glow that rises and fades
        const r = p.size * (1.6 - a);
        g.globalAlpha = a;
        g.drawImage(Arcade.ember, p.x - r, p.y - r, r * 2, r * 2);
        g.globalAlpha = 1;
      } else {
        g.globalAlpha = a;
        g.fillStyle = p.color;
        g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        g.globalAlpha = 1;
      }
    }
    g.globalCompositeOperation = 'source-over';

    // attack timer: a burning fuse under the lanes
    const t = this.v.timer;
    if (t) {
      const k = Math.max(0, 1 - (now - t.start) / t.dur);
      const w = lw * 3 - 16;
      g.fillStyle = 'rgba(242,236,224,0.12)';
      g.fillRect(W / 2 - w / 2, bottom + 8, w, 5);
      g.fillStyle = k < 0.3 ? C.red : C.amber;
      g.shadowColor = g.fillStyle;
      g.shadowBlur = 16;
      g.fillRect(W / 2 - w / 2, bottom + 8, w * k, 5);
      g.shadowBlur = 0;
    }

    // floaters
    this.floaters = this.floaters.filter((f) => f.t < f.dur);
    for (const f of this.floaters) {
      f.t += rawDt;
      const k = f.t / f.dur;
      const scale = f.slam ? (k < 0.12 ? 2.2 - 10 * k : 1) : 1 + Math.max(0, 0.4 - k * 3);
      g.save();
      g.translate(f.x, f.y - (f.slam ? 0 : k * 40));
      g.scale(scale, scale);
      g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      g.font = `800 ${f.size}px ${FONT}`;
      g.textAlign = 'center';
      if (f.slam) {
        g.fillStyle = 'rgba(127,231,255,0.7)';
        g.fillText(f.text, -3, 0);
      }
      g.shadowColor = f.color;
      g.shadowBlur = 24;
      g.fillStyle = f.color;
      g.fillText(f.text, f.slam ? 2 : 0, 0);
      g.restore();
    }
    g.restore();

    // flash
    if (this.flash.a > 0) {
      g.globalAlpha = this.flash.a;
      g.fillStyle = this.flash.color;
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }

    this.hud(now);
  }

  private hud(now: number) {
    const g = this.g;
    const W = innerWidth, H = innerHeight;
    const s = this.s;
    // score
    g.textAlign = 'left';
    g.fillStyle = C.bone;
    g.shadowColor = C.amber;
    g.shadowBlur = 12;
    g.font = `200 48px ${FONT}`;
    g.fillText(String(Math.round(this.shownScore)).padStart(5, '0'), 32, 70);
    g.shadowBlur = 0;
    g.font = `600 12px ${FONT}`;
    g.fillStyle = C.dim;
    g.fillText(`WAVE ${s.wave}   ·   YOU ${s.you}   ·   IT ${s.it}`, 34, 94);
    // combo
    if (s.combo >= 1) {
      const sc = 1 + this.comboPop * 0.5;
      const col = s.combo >= MAX_COMBO ? C.white : s.combo >= 3 ? C.amber : C.bone;
      g.save();
      g.translate(W - 60, 78);
      g.scale(sc, sc);
      g.textAlign = 'right';
      g.shadowColor = s.combo >= 3 ? C.amber : 'transparent';
      g.shadowBlur = s.combo >= 3 ? 26 : 0;
      g.fillStyle = col;
      g.font = `800 ${44 + s.combo * 6}px ${FONT}`;
      g.fillText(`×${s.combo}`, 0, 0);
      g.restore();
      g.textAlign = 'right';
      g.font = `600 11px ${FONT}`;
      g.fillStyle = C.dim;
      g.fillText(s.combo >= MAX_COMBO ? 'MAX COMBO' : 'COMBO', W - 60, 100);
    }
    // turn label
    g.textAlign = 'center';
    const label = this.v.phase === 'DEFEND' ? 'DEFEND · SHIELD A LANE' : this.v.phase === 'ATTACK' ? 'ATTACK · FIRE A LANE' : '';
    if (label) {
      g.font = `700 16px ${FONT}`;
      g.fillStyle = this.v.phase === 'ATTACK' ? C.amber : C.cyan;
      g.shadowColor = g.fillStyle;
      g.shadowBlur = 14;
      g.fillText(label, W / 2, this.bottom() + 92);
      g.shadowBlur = 0;
    }
    // the lock
    if (this.v.hash && this.v.phase !== 'OVER') {
      g.font = `11px ${MONO}`;
      g.fillStyle = this.v.proof === 'ok' ? C.amber : this.v.proof === 'fail' ? C.red : C.dim;
      const what = this.v.phase === 'ATTACK' ? 'ITS SHIELD' : 'ITS AIM';
      g.fillText(this.v.proof === 'ok' ? '✓ PROOF CHECKED · it did not move' : this.v.proof === 'fail' ? 'PROOF FAILED' : `🔒 ${what} IS LOCKED · ${this.v.hash.slice(0, 10)}…`, W / 2, H - 20);
    }
    // banner
    const b = this.v.banner;
    if (b) {
      const k = (now - b.start) / b.dur;
      const sc = k < 0.15 ? 1.8 - (k / 0.15) * 0.8 : 1;
      g.save();
      g.translate(W / 2, H * 0.46);
      g.scale(sc, sc);
      g.globalAlpha = k > 0.8 ? (1 - k) / 0.2 : 1;
      g.fillStyle = C.bone;
      g.shadowColor = C.amber;
      g.shadowBlur = 30;
      g.font = `800 72px ${FONT}`;
      g.fillText(b.text, 0, 0);
      g.shadowBlur = 0;
      g.font = `700 15px ${FONT}`;
      g.fillStyle = C.amber;
      g.fillText(b.sub, 0, 40);
      g.restore();
    }
  }

  private cityRow(n: number, y: number, color: string, sinceLoss: number) {
    const g = this.g;
    for (let i = 0; i < CITIES; i++) {
      const lane = Math.floor(i / 3) as Lane;
      const x = this.laneX(lane) + ((i % 3) - 1) * 24;
      const alive = i < n;
      const justLost = i === n && sinceLoss < 600;
      if (alive) {
        g.shadowColor = color;
        g.shadowBlur = 10;
        g.fillStyle = color;
        g.fillRect(x - 8, y - 14, 16, 14);
        g.shadowBlur = 0;
      } else {
        g.fillStyle = justLost ? C.red : 'rgba(242,236,224,0.12)';
        g.fillRect(x - 8, y - 3, 16, 3);
      }
    }
  }
}
