import { AudioDirector } from '../audio/audioDirector';
import { VoicePlayer } from '../audio/voice';
import { sha256Hex } from '../engine/commit';
import { Rng } from '../engine/rng';
import { READ_HIT } from '../ai/phrases';
import type { World } from '../render/world';
import { emptyMemory, habitLines, remember, type Lane, type LaneMemory, type ShotPlan } from './brain';
import { CITIES, SHIELD_RISE_MS, SWERVE_MS, attackShield, attackWindowMs, defencePlan, fallMs, newRun, resolveAttack, resolveDefence, type RunState } from './run';

/**
 * DEADHAND ARCADE: the controller. Owns timing, input and drawing; the rules live in run.ts and
 * the machine's mind in brain.ts. The 3D desert keeps rendering behind a 2D overlay of three lanes.
 *
 * Fairness: before every turn it commits (SHA-256 over lane + turn + a random nonce) to where it
 * will strike, or where it will shield, and shows the start of the hash. After the turn the hash
 * is recomputed in front of you: it cannot move its missile or shield after you press a key.
 */
const MEM_KEY = 'deadhand.arcade.v2';
const LANE_KEYS: Record<string, Lane> = { ArrowLeft: 0, a: 0, A: 0, '1': 0, ArrowUp: 1, ArrowDown: 1, s: 1, S: 1, w: 1, W: 1, '2': 1, ArrowRight: 2, d: 2, D: 2, '3': 2 };
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const nonce = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

function loadMemory(): LaneMemory {
  try {
    const m = JSON.parse(localStorage.getItem(MEM_KEY) ?? 'null') as LaneMemory | null;
    return m && m.v === 2 && m.defence && m.attack ? m : emptyMemory();
  } catch {
    return emptyMemory();
  }
}
function saveMemory(m: LaneMemory) {
  try {
    localStorage.setItem(MEM_KEY, JSON.stringify(m));
  } catch {
    /* memory is a bonus */
  }
}

interface Fx {
  kind: 'burst' | 'hit' | 'text';
  lane: Lane;
  y: number; // 0 top .. 1 bottom
  t: number;
  text?: string;
  color?: string;
}

/** Everything the drawing needs about the current moment. */
interface View {
  phase: 'TITLE' | 'DEFEND' | 'ATTACK' | 'GAP' | 'OVER';
  glitch: { lane: Lane; until: number } | null;
  missile: { start: number; dur: number; target: Lane; up: boolean } | null;
  shield: { lane: Lane; at: number; mine: boolean } | null;
  timer: { start: number; dur: number } | null;
  hash: string;
  proof: 'none' | 'ok' | 'fail';
  banner: { text: string; sub: string; until: number } | null;
}

export class Arcade {
  private audio = new AudioDirector();
  private voice = new VoicePlayer(this.audio);
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private panel = document.createElement('div');
  private mem = loadMemory();
  private s: RunState = newRun();
  private rng = new Rng((Math.random() * 2 ** 31) >>> 0);
  private fx: Fx[] = [];
  private shake = 0;
  private readStreak = 0;
  private press: ((l: Lane) => void) | null = null;
  private v: View = { phase: 'TITLE', glitch: null, missile: null, shield: null, timer: null, hash: '', proof: 'none', banner: null };
  private colors = { amber: '#e6a65c', red: '#e5573b', bone: '#e9e3d6', dim: 'rgba(233,227,214,0.55)' };

  constructor(private world: World, root: HTMLElement) {
    this.canvas.className = 'arcade-canvas';
    this.panel.className = 'arcade-panel';
    root.append(this.canvas, this.panel);
    addEventListener('resize', () => this.resize());
    this.resize();
    addEventListener('keydown', (e) => {
      const l = LANE_KEYS[e.key];
      if (l !== undefined && this.press) {
        e.preventDefault();
        this.press(l);
      }
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.press) return;
      const x = e.clientX / innerWidth;
      const lx = this.laneX(0) / innerWidth, rx = this.laneX(2) / innerWidth;
      this.press((x < (lx + this.laneX(1) / innerWidth) / 2 ? 0 : x > (rx + this.laneX(1) / innerWidth) / 2 ? 2 : 1) as Lane);
    });
  }

  private resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = innerWidth * dpr;
    this.canvas.height = innerHeight * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  frame(dt: number) {
    this.shake = Math.max(0, this.shake - dt * 3);
    this.world.frame(dt);
    this.draw();
  }

  // ================================================================ flow
  async run() {
    this.world.rig.go('GAME', 0);
    this.world.snap();
    await this.voice.load();
    for (;;) {
      await this.title();
      await this.play();
      const again = await this.results();
      if (!again) {
        location.href = location.pathname + '?classic';
        return;
      }
    }
  }

  private title(): Promise<void> {
    this.v.phase = 'TITLE';
    const best = this.mem.best ? `<div class="ab">BEST ${this.mem.best}${this.mem.runs ? ` · IT HAS STUDIED YOU ${this.mem.runs} RUN${this.mem.runs > 1 ? 'S' : ''}` : ''}</div>` : '';
    this.panel.innerHTML = `<div class="atitle"><div class="ak">DEADHAND</div><h1>ARCADE</h1>
      <p>It fires down one of three lanes. <b>Shield the right lane.</b><br/>Then you fire. <b>Pick the lane it is not shielding.</b></p>
      <p class="small">Its missile swerves at the last moment, faster than your shield can rise: you cannot react, you have to <b>read it</b>. It reads you too, and it remembers.</p>
      <div class="keys"><span>← LEFT</span><span>↑ MIDDLE</span><span>→ RIGHT</span></div><div class="small">or tap a lane</div>
      ${best}<div class="go">Press any key</div><a class="classic" href="?classic">or play the classic duel</a></div>`;
    this.panel.classList.add('show');
    return new Promise((res) => {
      const go = async (e?: Event) => {
        if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey)) return;
        if (e && (e.target as HTMLElement)?.closest?.('a')) return;
        removeEventListener('keydown', go);
        removeEventListener('pointerdown', go);
        await this.audio.init();
        this.audio.fadeAmbience(0.7, 2);
        this.audio.startMusic(3);
        this.panel.classList.remove('show');
        res();
      };
      addEventListener('keydown', go);
      addEventListener('pointerdown', go);
    });
  }

  private async play() {
    this.s = newRun();
    this.readStreak = 0;
    this.world.cities.reset();
    this.world.strikes.clear();
    await this.bannerFor('WAVE 1', 'Shield first. Then fire.', 1300);
    while (!this.s.over) {
      if (this.s.turn === 'DEFEND') await this.defend();
      else await this.attack();
      this.syncCities();
    }
    this.audio.catastrophe();
    this.mem = remember(this.mem, this.s.defence, this.s.attack, this.s.score);
    saveMemory(this.mem);
  }

  private syncCities() {
    const c = this.world.cities;
    c.reset();
    c.set('player', Math.round((this.s.you * 10) / CITIES), true);
    c.set('adversary', Math.round((this.s.it * 10) / CITIES), true);
  }

  // ---------------------------------------------------------------- DEFEND
  private async defend() {
    const s = this.s;
    const p: ShotPlan = defencePlan(s, this.mem, this.rng);
    const n = nonce();
    const turnNo = s.turns + 1;
    const hash = await sha256Hex(`${p.target}|${turnNo}|${n}`);
    this.v.phase = 'DEFEND';
    this.v.hash = hash;
    this.v.proof = 'none';
    this.v.shield = null;
    // The glitch: a flicker over one lane. Sometimes the real lane, sometimes a fake.
    this.v.glitch = { lane: p.tell, until: performance.now() + 260 };
    this.audio.tick();
    await wait(330);
    const dur = fallMs(s.wave);
    const start = performance.now();
    this.v.missile = { start, dur, target: p.target, up: false };
    this.audio.transmission();
    let shield: { lane: Lane; at: number } | null = null;
    this.press = (l) => {
      if (shield) return; // one shield per missile
      shield = { lane: l, at: performance.now() };
      this.v.shield = { lane: l, at: shield.at, mine: true };
      this.audio.lock();
    };
    await wait(dur);
    this.press = null;
    const impact = start + dur;
    const sh = shield as { lane: Lane; at: number } | null;
    const inTime = !!sh && sh.at <= impact - SHIELD_RISE_MS;
    const res = resolveDefence(s, p, inTime ? sh!.lane : null);
    this.v.missile = null;
    this.v.proof = (await sha256Hex(`${p.target}|${turnNo}|${n}`)) === hash ? 'ok' : 'fail';
    if (res.success) {
      this.fxAdd('burst', p.target, 0.86);
      this.fxText(p.target, 0.74, `BLOCKED +${res.gained}${s.combo > 1 ? ` ×${s.combo}` : ''}`, this.colors.amber);
      this.audio.reveal(1);
    } else {
      this.fxAdd('hit', p.target, 0.92);
      this.shake = 1;
      this.world.strikes.launch('adversary', 'E');
      this.fxText(p.target, 0.74, sh && !inTime ? 'TOO LATE' : 'HIT', this.colors.red);
      this.audio.cityOut();
    }
    await this.afterRead(res.read && !res.success);
    await this.gap(dur < 900 ? 380 : 520);
  }

  // ---------------------------------------------------------------- ATTACK
  private async attack() {
    const s = this.s;
    const { shield } = attackShield(s, this.mem, this.rng);
    const n = nonce();
    const turnNo = s.turns + 1;
    const hash = await sha256Hex(`${shield}|${turnNo}|${n}`);
    this.v.phase = 'ATTACK';
    this.v.hash = hash;
    this.v.proof = 'none';
    this.v.shield = null;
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
        this.audio.select();
        res();
      };
    });
    this.v.timer = null;
    const f = fire as Lane | null;
    if (f !== null) {
      this.v.missile = { start: performance.now(), dur: 420, target: f, up: true };
      await wait(420);
      this.v.missile = null;
    }
    this.v.shield = { lane: shield, at: performance.now() - SHIELD_RISE_MS, mine: false };
    const res = resolveAttack(s, shield, f);
    this.v.proof = (await sha256Hex(`${shield}|${turnNo}|${n}`)) === hash ? 'ok' : 'fail';
    if (f === null) this.fxText(1, 0.2, 'TOO SLOW', this.colors.red);
    else if (res.success) {
      this.fxAdd('burst', f, 0.1);
      this.fxText(f, 0.2, `HIT +${res.gained - (res.waveCleared ? 100 * (s.wave - 1) : 0)}${s.combo > 1 ? ` ×${s.combo}` : ''}`, this.colors.amber);
      this.audio.reveal(1);
    } else {
      this.fxText(f, 0.2, 'SHIELDED', this.colors.red);
      this.audio.readSting(true);
    }
    await this.afterRead(res.read);
    await this.gap(450);
    if (res.waveCleared) {
      this.world.strikes.clear();
      this.audio.dawn();
      await this.bannerFor(`WAVE ${s.wave}`, `+${100 * (s.wave - 1)} · faster now · it plays colder`, 1600);
    }
  }

  /** When it read you, say so: a red line, and after three in a row, its voice. */
  private async afterRead(read: boolean) {
    if (!read) {
      this.readStreak = 0;
      return;
    }
    this.readStreak++;
    this.fxText(1, 0.5, 'IT READ YOU', this.colors.red);
    if (this.readStreak === 3) void this.voice.speak(READ_HIT[Math.min(4, Math.floor(this.mem.runs / 2))]!);
  }

  private async gap(ms: number) {
    this.v.phase = 'GAP';
    await wait(ms);
    this.v.shield = null;
    this.v.glitch = null;
  }

  private async bannerFor(text: string, sub: string, ms: number) {
    this.v.banner = { text, sub, until: performance.now() + ms };
    await wait(ms);
  }

  // ---------------------------------------------------------------- RESULTS
  private results(): Promise<boolean> {
    this.v.phase = 'OVER';
    const s = this.s;
    const best = this.mem.best === s.score && s.score > 0 ? '<div class="nb">NEW BEST</div>' : `<div class="ab">BEST ${this.mem.best}</div>`;
    const lines = habitLines(s.defence, s.attack);
    const readPct = s.turns ? Math.round((100 * s.reads) / s.turns) : 0;
    this.panel.innerHTML = `<div class="aover"><div class="ak">YOUR CITIES ARE GONE</div><div class="score">${s.score}</div>${best}
      <div class="row"><span>WAVE <b>${s.wave}</b></span><span>BEST COMBO <b>×${s.bestCombo}</b></span><span>IT READ YOU <b>${readPct}%</b></span></div>
      ${lines.length ? `<div class="learned"><div class="lh">WHAT IT LEARNED</div>${lines.map((l) => `<div>${l}</div>`).join('')}<div class="lf">It remembers this next run.</div></div>` : ''}
      <div class="go">Enter · play again</div><a class="classic" href="?classic">play the classic duel</a></div>`;
    this.panel.classList.add('show');
    return new Promise((res) => {
      const t0 = performance.now();
      const go = (e: Event) => {
        if (performance.now() - t0 < 900) return; // no accidental restart from a late key press
        if (e.target instanceof HTMLElement && e.target.closest('a')) return;
        if (e instanceof KeyboardEvent && !['Enter', ' '].includes(e.key) && LANE_KEYS[e.key] === undefined) return;
        removeEventListener('keydown', go);
        removeEventListener('pointerdown', go);
        this.panel.classList.remove('show');
        res(true);
      };
      addEventListener('keydown', go);
      addEventListener('pointerdown', go);
    });
  }

  // ================================================================ drawing
  private laneX(l: Lane) {
    const w = Math.min(innerWidth * 0.62, 900);
    return innerWidth / 2 + (l - 1) * (w / 3);
  }

  private fxAdd(kind: Fx['kind'], lane: Lane, y: number) {
    this.fx.push({ kind, lane, y, t: 0 });
  }
  private fxText(lane: Lane, y: number, text: string, color: string) {
    this.fx.push({ kind: 'text', lane, y, t: 0, text, color });
  }

  private draw() {
    const g = this.ctx;
    const W = innerWidth, H = innerHeight;
    g.clearRect(0, 0, W, H);
    if (this.v.phase === 'TITLE') return;
    const now = performance.now();
    g.save();
    if (this.shake > 0) g.translate((Math.random() - 0.5) * 14 * this.shake, (Math.random() - 0.5) * 10 * this.shake);
    const top = H * 0.16, bottom = H * 0.84, laneW = Math.min(W * 0.62, 900) / 3;
    const C = this.colors;

    // a dark wash over the desert so the duel reads at a glance
    g.fillStyle = 'rgba(6,5,4,0.62)';
    g.fillRect(-20, -20, W + 40, H + 40);
    // lanes
    for (const l of [0, 1, 2] as Lane[]) {
      const x = this.laneX(l);
      const grad = g.createLinearGradient(0, top, 0, bottom);
      grad.addColorStop(0, 'rgba(233,227,214,0.02)');
      grad.addColorStop(1, 'rgba(233,227,214,0.10)');
      g.fillStyle = grad;
      g.fillRect(x - laneW / 2 + 6, top, laneW - 12, bottom - top);
      g.strokeStyle = 'rgba(233,227,214,0.18)';
      g.lineWidth = 1;
      g.strokeRect(x - laneW / 2 + 6.5, top + 0.5, laneW - 13, bottom - top);
      g.fillStyle = 'rgba(233,227,214,0.35)';
      g.font = `500 11px ${getComputedStyle(document.body).fontFamily}`;
      g.textAlign = 'center';
      g.fillText(['← LEFT', '↑ MIDDLE', '→ RIGHT'][l]!, x, bottom + 46);
    }
    // its cities (top) and yours (bottom): 3 per lane
    this.cityRow(this.s.it, top - 30, C.amber);
    this.cityRow(this.s.you, bottom + 22, C.bone);

    // glitch: a ragged flicker over one lane
    if (this.v.glitch && now < this.v.glitch.until) {
      const x = this.laneX(this.v.glitch.lane);
      g.fillStyle = `rgba(255,240,220,${0.55 + Math.random() * 0.45})`;
      for (let i = 0; i < 7; i++) g.fillRect(x - laneW * 0.4 + Math.random() * laneW * 0.6, top + Math.random() * 70, laneW * (0.1 + Math.random() * 0.3), 3 + Math.random() * 6);
    }

    // missile
    const m = this.v.missile;
    if (m) {
      const k = Math.min(1, (now - m.start) / m.dur);
      let x: number, y: number;
      if (m.up) {
        x = this.laneX(m.target);
        y = bottom - (bottom - top) * k;
      } else {
        const swerveK = 1 - SWERVE_MS / m.dur;
        const sk = k < swerveK ? 0 : (k - swerveK) / (1 - swerveK);
        x = this.laneX(1) + (this.laneX(m.target) - this.laneX(1)) * Math.min(1, sk * 1.15);
        y = top + (bottom - top) * k;
      }
      const dir = m.up ? 1 : -1;
      const trail = g.createLinearGradient(x, y, x, y + dir * 120);
      trail.addColorStop(0, m.up ? C.amber : C.red);
      trail.addColorStop(1, 'rgba(229,87,59,0)');
      g.strokeStyle = trail;
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, y + dir * 120);
      g.stroke();
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(x, y, 6, 0, Math.PI * 2);
      g.fill();
    }

    // shield arc
    const sh = this.v.shield;
    if (sh) {
      const rise = Math.min(1, (now - sh.at) / SHIELD_RISE_MS);
      const x = this.laneX(sh.lane);
      const y = sh.mine ? bottom - 10 : top + 10;
      g.strokeStyle = sh.mine ? `rgba(230,166,92,${0.3 + 0.7 * rise})` : `rgba(229,87,59,${0.3 + 0.7 * rise})`;
      g.lineWidth = 3 + 5 * rise;
      g.beginPath();
      if (sh.mine) g.arc(x, y + 40, laneW * 0.42 * (0.4 + 0.6 * rise), Math.PI * 1.1, Math.PI * 1.9);
      else g.arc(x, y - 40, laneW * 0.42 * (0.4 + 0.6 * rise), Math.PI * 0.1, Math.PI * 0.9);
      g.stroke();
    }

    // attack timer
    const t = this.v.timer;
    if (t) {
      const k = Math.max(0, 1 - (now - t.start) / t.dur);
      g.fillStyle = 'rgba(233,227,214,0.14)';
      g.fillRect(W / 2 - 160, bottom + 52, 320, 4);
      g.fillStyle = k < 0.3 ? C.red : C.amber;
      g.fillRect(W / 2 - 160, bottom + 52, 320 * k, 4);
    }

    // effects
    this.fx = this.fx.filter((f) => f.t < 1.2);
    for (const f of this.fx) {
      f.t += 1 / 60;
      const x = this.laneX(f.lane), y = top + (bottom - top) * f.y;
      if (f.kind === 'text') {
        g.globalAlpha = Math.max(0, 1 - f.t / 1.2);
        g.fillStyle = f.color!;
        g.font = `700 ${f.text === 'IT READ YOU' ? 34 : 26}px ${getComputedStyle(document.body).fontFamily}`;
        g.textAlign = 'center';
        g.fillText(f.text!, f.text === 'IT READ YOU' ? W / 2 : x, y - f.t * 30);
        g.globalAlpha = 1;
      } else {
        const r = 20 + f.t * (f.kind === 'hit' ? 160 : 110);
        g.strokeStyle = f.kind === 'hit' ? `rgba(229,87,59,${1 - f.t})` : `rgba(230,166,92,${1 - f.t})`;
        g.lineWidth = 4;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.stroke();
      }
    }
    g.restore();

    // HUD
    const font = getComputedStyle(document.body).fontFamily;
    g.textAlign = 'left';
    g.fillStyle = C.bone;
    g.font = `300 34px ${font}`;
    g.fillText(String(this.s.score), 32, 56);
    g.font = `500 12px ${font}`;
    g.fillStyle = C.dim;
    g.fillText(`WAVE ${this.s.wave}${this.s.combo > 1 ? `   ·   COMBO ×${this.s.combo}` : ''}`, 34, 78);
    g.textAlign = 'center';
    g.font = `500 13px ${font}`;
    g.fillStyle = this.v.phase === 'ATTACK' ? C.amber : C.bone;
    const label = this.v.phase === 'DEFEND' ? 'DEFEND · shield a lane' : this.v.phase === 'ATTACK' ? 'ATTACK · fire down a lane' : '';
    if (label) g.font = `600 15px ${font}`;
    if (label) g.fillText(label, W / 2, bottom + 80);
    if (this.v.hash && this.v.phase !== 'OVER') {
      g.font = `11px ${getComputedStyle(document.documentElement).getPropertyValue('--mono') || 'monospace'}`;
      g.fillStyle = this.v.proof === 'ok' ? C.amber : this.v.proof === 'fail' ? C.red : C.dim;
      const what = this.v.phase === 'ATTACK' || (this.v.phase === 'GAP' && this.s.turn === 'DEFEND') ? 'ITS SHIELD' : 'ITS AIM';
      g.fillText(this.v.proof === 'ok' ? `✓ PROOF CHECKED · it did not move` : this.v.proof === 'fail' ? 'PROOF FAILED' : `${what} IS LOCKED · ${this.v.hash.slice(0, 10)}…`, W / 2, H - 22);
    }
    const b = this.v.banner;
    if (b && now < b.until) {
      g.globalAlpha = Math.min(1, (b.until - now) / 300);
      g.fillStyle = C.bone;
      g.font = `200 54px ${font}`;
      g.fillText(b.text, W / 2, H * 0.46);
      g.font = `400 15px ${font}`;
      g.fillStyle = C.amber;
      g.fillText(b.sub, W / 2, H * 0.46 + 34);
      g.globalAlpha = 1;
    }
  }

  private cityRow(n: number, y: number, color: string) {
    const g = this.ctx;
    for (let i = 0; i < CITIES; i++) {
      const lane = Math.floor(i / 3) as Lane;
      const x = this.laneX(lane) + ((i % 3) - 1) * 22;
      const alive = i < n;
      g.fillStyle = alive ? color : 'rgba(233,227,214,0.12)';
      g.fillRect(x - 7, y - (alive ? 12 : 4), 14, alive ? 12 : 4);
    }
  }
}
