import * as THREE from 'three';
import { bluffRate, CONFIDENT, emptyMemory, explain, habitLines, isMemory, learn, learnFeint, planRoadblocks, predict, type Dist4, type HeatMemory } from './brain';
import { PoliceMind } from './mind';
import { DARE_ROUNDS, dareHash, readDare } from './dare';
import { CROWD_SIZE, Crowd, heldPay, Recorder, atGate, isRoutes, keepRoute, type Route } from './crowd';
import { PAINTS, READS_FROM, cyclePaint, earned, isStreakSave, nextPaint, type StreakSave } from './streak';
import { MirrorRound, arrestHabit, mirrorLine, planTwin } from './mirror';
import { MISS_X, callMult, escapePay } from './payout';
import { counterTip, habitTaunt, moodLine, tonightScore } from './banter';
import { ChaseRecorder, caughtLine, drawReplay, summary, summaryLine } from './replay';
import { CREW, mods, offer, type Crew, type CrewId, type Mods } from './crew';
import { collideBoxes, collideCars, forwardSpeed, makeCar, speed, stepCar, type Car, type Drive } from './car';
import { EXITS, EXIT_NAMES, G, S, SIZE, bankSpots, barrierBox, blocks, escapedVia, nodeOf, exitOrder, onRoad, walls, type Box, type Exit } from './city';
import { copDrive, lineClear, makeCop, type Cop } from './cop';
import { HeatScene, type CarMesh } from './scene';
import { HeatSound } from './sound';
import { ACTIONS, ACTION_NAME, CANON, RESERVED, bindKey, keyLabel, loadAccess, mapKey, saveAccess, padKey, type Access, type Action } from './access';
import { RADIO, allRadioLines } from './radio';
import { lineId } from '../audio/voice';
import { driveCiv, spawnCiv, type Civ } from './traffic';
import { drawLines, drawMap, drawMarks } from './overlay';
import { changeSetting, menuHtml } from './menu';
import { TOUCH_NAME, makeTouch, type TouchPad } from './touch';
import { nextNight, recordNight, trend } from './rivalry';
import { done as orderDone, newlyDone, order, pickOrders, progress, type EscapeFact, type OrderId } from './orders';

/**
 * DEADHAND: HEAT. The city runs DEADHAND, a predictive-policing AI.
 * Rob a bank, then get out through one of four exits.
 *  - Before the chase it predicts your exit from your past getaways and puts
 *    roadblocks there (the plan is sealed with SHA-256 before you move).
 *  - During the chase it reads your heading and sends units to cut you off.
 *    You can SEE its live read, so you can lie to it: drive at one exit, then
 *    break for another (BAITED).
 */
const MEM_KEY = 'deadhand.heat.v1';
const SCORES_KEY = 'deadhand.heat.scores';
const DAILY_KEY = 'deadhand.heat.daily';
const ROUTES_KEY = 'deadhand.heat.routes';
const STREAK_KEY = 'deadhand.heat.streak';
const GHOST_TIME = 3;
/** a night is 5 banks */
const JOBS = 5;
/** five invented banks, one per job of the night */
const BANKS = ['FIRST HARBOR BANK', 'IRONGATE SAVINGS', 'LANTERN STREET TRUST', 'COLDWATER FEDERAL', 'THE NIGHT VAULT'] as const;
/** calling your exit pays ×2 where its sealed plan gave that exit under 35%, ×1.5 where it expected you (a bet on where you were going anyway was a free ×2) */
/** the bag grows this much per second per heat star while they chase you */
const HOT_RATE = 120;
/** share of the bag lost when you smash a roadblock it placed */
const ROADBLOCK_SPILL = 0.2;
/** THE MIRROR: cash for catching your twin with your roadblock (you predicted yourself) or by hand */
const MIRROR_PAY = { roadblock: 20000, rammed: 10000 };
/** it comes before this bank, when the file holds at least this many escapes */
const MIRROR_BANK = 2;
/** THE CROWD is this bank; each car the police stop by mistake adds this to your bag */
const CROWD_BANK = 3;
const CROWD_WRONG = 5000;
/** drives on file before it can be played from the title */
const CROWD_FILE = 3;
const MIRROR_FILE = 2;
/** the biggest bag taken out of the crowd */
const CROWD_KEY = 'deadhand.heat.crowd';
/** a new heat star every this many seconds of chase */
const STAR_EVERY = 20;

/** Daily heist number, counted in UTC days so everyone shares it: #1 is 26 Dec 2026. */
function dayNo(): number {
  return Math.floor((Date.now() - Date.UTC(2026, 11, 26)) / 86400000) + 1;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const BUST_TIME = 1.8;
/** out of sight this long: the police only have a guess */
/** seconds to land the next stunt and keep the chain alive */
const CHAIN_TIME = 4;
/** out of sight this long: they have lost you, and spread to the exits they predict */
const GONE = 8;
/** a PIT car must sit on your rear corner this long (the warning is up) before it can spin you */
const PIT_TELL = 0.7;
/** after a PIT spin, seconds in which you cannot be busted */
const PIT_GRACE = 2.5;
const CIVS = 22;
const CIV_COLORS = [0x8a8f96, 0x1d2a3a, 0x4a1616, 0xb8a676, 0x2a2a2c, 0x5c6066, 0x203a30];
const BASE_SPEED = 46;
const BASE_ACCEL = 26;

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
/** End-screen title, sized by its letter count so a long word never runs off a narrow screen. */
const bigTitle = (t: string, cls = '') => `<h2 class="why ${cls}" style="--n:${t.length}">${t}</h2>`;
/** the manhunt level, I to V */
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
/** what the end screens say: our words, not the genre's */
const TITLE = { BUSTED: 'PREDICTED', WRECKED: 'TOTALED' } as const;
const KICKER = { BUSTED: 'IT READ YOU. THE NET CLOSED.', WRECKED: 'THE CAR GAVE OUT BEFORE THE CITY DID' } as const;
/** how sure the AI is, in words */
const sure = (p: number) => (p >= 0.75 ? 'CERTAIN' : p >= 0.55 ? 'CONFIDENT' : p >= 0.38 ? 'LEANING' : 'GUESSING');
const pad2 = (n: number) => String(n).padStart(2, '0');

type Phase = 'title' | 'drive' | 'chase' | 'mirror' | 'escaped' | 'over';

interface JobLog {
  job: number;
  prior: Dist4;
  blocks: Exit[];
  sent: Exit[];
  exit: Exit | -1;
  /** the idea it trusted most going in, and how much */
  idea: string;
  trust: number;
  /** it called your run a bluff this chase */
  bluff: boolean;
}
interface Run {
  job: number;
  score: number;
  bag: number;
  copsDown: number;
  pits: number;
  smashed: number;
  /** cash lost to roadblocks tonight */
  spilled: number;
  nearMisses: number;
  outsmarted: number;
  baited: number;
  drifts: number;
  calls: number;
  /** damage taken this night, by source: the wreck screen names the biggest */
  hurt: { wall: number; cop: number; civ: number; block: number };
  log: JobLog[];
  /** tonight's three optional goals, and the facts of each escape they are checked against */
  orders: OrderId[];
  facts: EscapeFact[];
}

export class Heat {
  private view: HeatScene;
  private sound = new HeatSound();
  private hud = document.createElement('div');
  private panel = document.createElement('div');
  private map = document.createElement('canvas');
  /** high contrast: bold markers drawn over the picture, outside the colour grade */
  private marks = document.createElement('canvas');
  private guideT = 0;
  private lines = document.createElement('canvas');
  private mem: HeatMemory = load(MEM_KEY, emptyMemory(), isMemory);
  private scores = load<number[]>(SCORES_KEY, [], Array.isArray);
  private phase: Phase = 'title';
  private keys = new Set<string>();
  private player: Car = makeCar(SIZE / 2, SIZE / 2, 0);
  private cops: Cop[] = [];
  private civs: Civ[] = [];
  private nextCopId = 0;
  private solid: Box[] = [...blocks(), ...walls()];
  private barriers: { exit: Exit; box: Box; broken: boolean; seen: boolean }[] = [];
  private bankAt = { x: 0, z: 0 };
  private lastBank = -1;
  private r: Run = this.freshRun();
  private prior: Dist4 = [0.25, 0.25, 0.25, 0.25];
  private order: Exit[] = [0, 1, 2, 3];
  private blocked: Exit[] = [];
  private seal = { hash: '', text: '' };
  private chaseT = 0;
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
  private nitro = 0.6;
  private boosting = false;
  private shockT = 0;
  private shocks = 0;
  private driftT = 0;
  private puffT = 0;
  private copDist = Infinity;
  private rng: () => number = Math.random;
  /** GHOST: once per job, drive through cars and roadblocks for a few seconds */
  private ghost = 1;
  private ghostT = 0;
  /** heat stars this chase: start from the job, climb the longer you stay */
  private stars = 0;
  /** the crew hired tonight, and what they change */
  private crew: CrewId[] = [];
  private mods: Mods = mods([]);
  /** the three specialists on offer after this escape */
  private offered: Crew[] = [];
  /** the police mind for this chase: every live decision (src/heat/mind.ts); this class only shows them */
  private mind = PoliceMind.idle(this.mem);
  /** what it believed, moment by moment, for the replay on the result screen */
  private rec = new ChaseRecorder();
  /** its read on screen, its committed cars, and what it made of your run (read-only views of the mind) */
  private get live() {
    return this.mind.live;
  }
  private get sent() {
    return this.mind.sent;
  }
  private get looked() {
    return this.mind.looked;
  }
  private get bluffCall() {
    return this.mind.bluffCall;
  }
  /** the police fell for your fake this job */
  private get bit() {
    return this.mind.bit;
  }
  /** CALL YOUR SHOT: the exit you bet on when the vault cracks (x2 if you make it) */
  private called: Exit | -1 = -1;
  private callOpen = false;
  private callLen = 9;
  /** daily heist: same seed for everyone today, a fresh police file, its own best */
  private daily = false;
  /** seconds left to bet on your exit (game time, so a pause does not use it up) */
  private callT = 0;
  /**
   * The one screen that owns Enter/Space/1-3 right now. Each screen sets it and clears it when it acts;
   * a new screen replaces the old one, so two screens can never both act on one key press
   * (this is what let an escape and a bust in the same frame skip a bank).
   */
  private panelKey: ((e: KeyboardEvent) => void) | null = null;
  /** timers that count unpaused time only: a pause holds every gameplay message where it is */
  private timers: { t: number; fn: () => void }[] = [];

  private later(sec: number, fn: () => void) {
    this.timers.push({ t: sec, fn });
  }

  private runTimers(dt: number) {
    if (!this.timers.length) return;
    for (const x of this.timers) x.t -= dt;
    const due = this.timers.filter((x) => x.t <= 0);
    if (!due.length) return;
    this.timers = this.timers.filter((x) => x.t > 0);
    for (const x of due) x.fn();
  }
  /** STUNT CHAIN: stunts within CHAIN_TIME of each other stack a cash multiplier; a hard crash breaks it */
  private chain = 0;
  private chainT = 0;
  private chainBest = 0;
  /** PACK TACTICS: roles are re-dealt a few times a second */
  private tacT = 0;
  private pitCool = 0;
  /** a PIT car is lined up on your rear corner: -1 left, 1 right, 0 none */
  private pitWarn = 0;
  /** how long a PIT car has been lined up: it may only connect after PIT_TELL */
  private pitHold = 0;
  /** after a PIT you get a moment to recover: no bust builds */
  private graceT = 0;
  /** the first PIT of a run is explained */
  private pitTaught = false;
  /** the AI's current top exit, and a flash when it changes its mind */
  private readTop = -1;
  private recalcT = 0;
  /** once a night a bust or a wreck is bailed out: you lose the bag and a quarter of your cash, then retry the bank */
  private bail = 1;
  /** chase clock when you were last PIT-spun / last hit a wall hard: the bust screen says what led to it */
  private pitAt = -99;
  private wallAt = -99;
  /** why the run is ending, for the tip on the end screen */
  private cause = '';
  private critWarned = false;
  /** when the last big message went up, and its colour: small news must not cover a warning */
  private slamBig = 0;
  private slamCls = '';
  /** What the police believe: your last seen position and speed. They chase this, not you. */
  private known = { x: 0, z: 0, vx: 0, vz: 0 };
  /** seconds since any unit (or the helicopter) saw you */
  private lostT = 0;
  /** chase time spent in sight: heat stars come from this */
  private heatT = 0;
  /** cops sent to search an exit after losing you */
  private searching = new Set<number>();
  private heliAim = { x: 0, z: 0, on: false };
  /** accessibility settings (access.ts), the pause menu, and the controller */
  private acc: Access = loadAccess();
  private paused = false;
  private menu = document.createElement('div');
  private sr = document.createElement('div');
  private menuOpen = false;
  private menuMode: 'pause' | 'settings' = 'pause';
  private pad = { on: false, steer: 0, throttle: 0, brake: 0 };
  private touch!: TouchPad;
  private padCode: (string | null)[] = [];
  /** waiting for a key to bind to this action (settings menu) */
  private binding: Action | null = null;
  private bindMsg = '';
  /** screen reader: last prediction spoken, and when */
  private srTop = -1;
  private srT = 0;
  private srBust = false;
  /** dev/testing: drive itself */
  auto = false;
  autoExit: Exit = 0;
  /** THE MIRROR: the round in progress, and its kind */
  private mirror: MirrorRound | null = null;
  private mirrorPick = false;
  private mirrorT = 0;
  /** night: once a night, for cash, changes the file. streak: from the title, until a twin gets away. dare: a friend's file, three rounds */
  private mirrorMode: 'night' | 'streak' | 'dare' = 'night';
  /** THE CROWD (crowd.ts): your recorded drives, tonight's recording, and the round in progress */
  private routes = load<Route[]>(ROUTES_KEY, [], isRoutes);
  private tape = new Recorder();
  private crowd: Crowd | null = null;
  private crowdGate = false;
  private crowdT = 0;
  private crashed = false;
  private braking = false;
  /** the crowd on its own, started from the title */
  private solo = false;
  private streak = { n: 0, blocks: [] as (Exit | -1)[] };
  private streakSave = load<StreakSave>(STREAK_KEY, { best: 0, paint: 0 }, isStreakSave);
  /** a friend's police file from a dare link, and how you are doing against it */
  private dare: { mem: HeatMemory; round: number; read: number; caught: number } | null = null;
  /** it runs once a night */
  private mirrorDone = false;
  private homeHp = 100;
  /** the player has the wheel: pausing, touch buttons and the controller's driving layout apply */
  private get playing() {
    return this.phase === 'drive' || this.phase === 'chase' || this.phase === 'mirror';
  }

  constructor(canvas: HTMLCanvasElement, root: HTMLElement) {
    this.view = new HeatScene(canvas);
    this.view.onThunder = (d, p) => this.sound.thunder(d, p);
    this.hud.className = 'heat-hud';
    this.hud.innerHTML = `
      <div class="h-tl"><div class="h-job">JOB 01</div><div class="h-score">$0</div><div class="h-bag"></div><div class="h-chain"><b></b><i><u></u></i></div><div class="h-crew"></div><div class="h-orders" aria-hidden="true"></div><div class="h-tally"></div></div>
      <div class="h-tr"><div class="h-heat">${'<i></i>'.repeat(5)}</div><div class="h-heatl">MANHUNT <b></b></div></div>
      <div class="h-radio"><b>DEADHAND · POLICE AI</b><span></span></div>
      <div class="h-read"><div class="rh">DEADHAND · PREDICTING YOUR EXIT</div><div class="rbig"><b class="rx">—</b><span class="rp">25%</span></div><div class="rc">GUESSING</div>${EXITS.map((e) => `<div class="rr" data-e="${e.id}"><span>${e.name}</span><i><u></u></i><b>25%</b><em></em></div>`).join('')}<div class="rf">Let it commit to one exit. Then take another.</div></div>
      <div class="h-file"><div class="rh">DEADHAND · ITS FILE ON YOU</div><div class="fb"></div></div>
      <div class="h-slam"></div>
      <div class="h-feed"></div>
      <div class="h-card"></div>
      <div class="h-obj"></div>
      <div class="h-br"><div class="h-spd">0</div><div class="h-kmh">KM/H</div>
        <div class="h-bar"><label>CAR</label><div class="h-hp"><i></i></div></div>
        <div class="h-bar"><label>NITRO</label><div class="h-nos"><i></i></div></div>
        <div class="h-bar"><label>GHOST</label><div class="h-gh"><i></i></div></div>
        <div class="h-bust"><i></i><span>CAUGHT</span></div></div>
      <div class="h-vis"></div>
      <div class="h-call"></div>
      <div class="h-mir"></div>
      <div class="h-crowd"></div>
      <div class="h-seal"></div>
      <button class="h-pause" data-act="pause" aria-label="Pause and settings (Esc)"><i></i><i></i><span>ESC</span></button>`;
    // live regions live outside the HUD: the HUD is hidden on the title and end screens, and a hidden region is silent
    this.sr.innerHTML = `<div class="sr-only" role="status" aria-live="polite" data-sr="polite"></div>
      <div class="sr-only" role="alert" aria-live="assertive" data-sr="urgent"></div>`;
    this.lines.className = 'h-lines';
    this.map.className = 'h-map';
    this.map.width = this.map.height = 220;
    this.hud.prepend(this.lines);
    this.hud.append(this.map);
    this.marks.className = 'h-marks';
    this.marks.setAttribute('aria-hidden', 'true');
    this.hud.prepend(this.marks);
    this.panel.className = 'arcade-panel heat-panel';
    this.menu.className = 'arcade-panel heat-panel heat-menu';
    // the other modes' overlay pieces sit in the same root, faded out: keep them away from screen readers
    for (const c of root.children) c.setAttribute('aria-hidden', 'true');
    root.append(this.hud, this.panel, this.menu, this.sr);
    this.touch = makeTouch(root);
    // every "ENTER · ..." on a screen is a button too (mouse, touch, controller)
    this.panel.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-key],[data-act]');
      if (!b || e.detail === 0) return;
      if (b.dataset.act === 'settings') this.openMenu('settings');
      else if (b.dataset.act === 'dare') void this.copyDare(b);
      else if (b.dataset.key) dispatchEvent(new KeyboardEvent('keydown', { code: b.dataset.key }));
    });
    this.hud.addEventListener('click', (e) => {
      const k = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key;
      if (k) {
        // the exit bet can be tapped or clicked, not only typed
        dispatchEvent(new KeyboardEvent('keydown', { code: k }));
        dispatchEvent(new KeyboardEvent('keyup', { code: k }));
        return;
      }
      if ((e.target as HTMLElement).closest('[data-act="pause"]') && this.playing) this.openMenu('pause');
    });
    this.menu.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (b && e.detail !== 0) this.menuAct(b.dataset.act!, 1);
    });
    // switching away mid-chase pauses: no losing a run to a notification
    const away = () => {
      if (!this.auto && !this.menuOpen && this.playing) this.openMenu('pause');
    };
    addEventListener('blur', away);
    document.addEventListener('visibilitychange', () => document.hidden && away());
    this.applyAccess();

    const remap = (type: 'keydown' | 'keyup') => (e: KeyboardEvent) => {
      if (!e.isTrusted) return; // controller and button events already speak the game's keys
      if (type === 'keydown' && this.binding) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.finishBind(e.code);
        return;
      }
      const c = mapKey(e.code, this.acc.binds);
      if (c === e.code) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (c) dispatchEvent(new KeyboardEvent(type, { code: c, repeat: e.repeat }));
    };
    addEventListener('keydown', remap('keydown'), true);
    addEventListener('keyup', remap('keyup'), true);
    addEventListener('keydown', (e) => {
      if (this.menuOpen) {
        this.menuKey(e);
        return;
      }
      // the screen on show (title, escape, bail-out, end) gets the key first; only one screen ever owns it
      const picking = this.mirrorPick; // the key that closes a screen must not also place the mirror's roadblock
      this.panelKey?.(e);
      if ((e.code === 'Escape' || e.code === 'KeyP') && this.playing) {
        this.openMenu('pause');
        return;
      }
      if (e.code === 'KeyO' && this.phase === 'title') {
        this.openMenu('settings');
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (e.code === 'KeyM') this.sound.setMuted(!this.sound.muted);
      if (e.code === 'KeyR' && (this.phase === 'chase' || this.phase === 'drive')) this.tryReset();
      if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat && this.nitro >= 0.98 && (this.phase === 'chase' || this.phase === 'drive')) this.shockwave();
      const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Numpad1', 'Numpad2', 'Numpad3', 'Numpad4'].indexOf(e.code);
      if (n >= 0 && this.callOpen && this.phase === 'chase') this.callShot((n % 4) as Exit);
      if (n >= 0 && picking && this.phase === 'mirror') this.mirrorPlace((n % 4) as Exit);
      if (e.code === 'KeyR' && this.phase === 'mirror' && !this.mirrorPick) this.resetCar();
      if (e.code === 'KeyE' && !e.repeat && this.ghost > 0 && this.ghostT <= 0 && (this.phase === 'chase' || this.phase === 'drive')) this.goGhost();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('resize', () => this.sizeLines());
    this.sizeLines();
    for (let i = 0; i < CIVS; i++) this.civs.push(spawnCiv(this.rng, { x: -999, z: -999 }, 0, CIV_COLORS[i % CIV_COLORS.length]!));
  }

  /** the daily heist never writes to your real police file */
  private persist() {
    if (!this.daily) save(MEM_KEY, this.mem);
  }

  private freshRun(): Run {
    return { job: 1, score: 0, bag: 0, copsDown: 0, pits: 0, smashed: 0, spilled: 0, nearMisses: 0, outsmarted: 0, baited: 0, drifts: 0, calls: 0, hurt: { wall: 0, cop: 0, civ: 0, block: 0 }, log: [], orders: [], facts: [] };
  }

  setResolutionScale(s: number) {
    this.view.setResolutionScale(s);
  }
  /** the frame governor steps the quality ladder: -1 cheaper, +1 richer; false at the end */
  stepQuality(dir: number): boolean {
    return this.view.setTier(this.view.quality - dir);
  }
  setQuality(t: number) {
    this.view.setTier(t);
  }
  get quality(): number {
    return this.view.quality;
  }
  resize() {
    this.view.resize();
    this.sizeLines();
  }
  private sizeLines() {
    this.lines.width = Math.floor(innerWidth / 2);
    this.lines.height = Math.floor(innerHeight / 2);
  }

  async run(): Promise<void> {
    const file = readDare(location.hash);
    if (file) this.dare = { mem: file, round: 0, read: 0, caught: 0 };
    addEventListener('hashchange', () => readDare(location.hash) && location.reload());
    this.view.setPaint(PAINTS[this.streakSave.paint]!.color);
    this.title();
  }

  // ------------------------------------------------------------------ screens
  private title() {
    this.phase = 'title';
    if (this.daily) {
      // the daily heist plays against an empty file: the title, and CATCH YOURSELF, use your real one
      this.daily = false;
      this.mem = load(MEM_KEY, emptyMemory(), isMemory);
      this.routes = load(ROUTES_KEY, [], isRoutes);
    }
    this.view.letterbox = 1;
    this.view.sat = 0.75;
    this.hud.classList.remove('show');
    if (this.dare) return this.dareTitle();
    const canMirror = this.mem.getaways >= MIRROR_FILE;
    const canCrowd = this.routes.length >= CROWD_FILE;
    const np = nextPaint(this.streakSave.best);
    const studied = this.mem.getaways
      ? `<div class="ab">BEST <b>${money(this.mem.best)}</b><span class="sep">·</span>THE POLICE HAVE STUDIED <b>${this.mem.getaways}</b> OF YOUR ESCAPES</div><div class="ab tbet">TONIGHT <b>${nextNight(this.mem).bet}</b></div>`
      : `<div class="ab">THE POLICE HAVE NO FILE ON YOU. YET.</div>`;
    const db = load<{ day: number; best: number }>(DAILY_KEY, { day: 0, best: 0 }, (v) => typeof v === 'object' && v !== null);
    const dailyBest = db.day === dayNo() && db.best > 0 ? `<div class="ab">DAILY HEIST #${dayNo()} · YOUR BEST TODAY <b>${money(db.best)}</b></div>` : '';
    this.panel.innerHTML = `<div class="atitle cine"><div class="ak">A DEADHAND STORY</div><h1>HEAT</h1>
      <p class="tag">First it learns you. Then it becomes you.<br><b>Then every car on the road is you.</b></p>
      <div class="rules"><div><b>1 · IT LEARNS YOU</b><span>Rob the bank, then leave the city. The AI blocks the exit it expects. Take another.</span></div><div><b>2 · IT BECOMES YOU</b><span>It drives your car the way you drive. Predict yourself to catch it.</span></div><div><b>3 · THEY ARE ALL YOU</b><span>Your old getaways fill the road. Hide among them, and do not flinch.</span></div></div>
      <div class="small">5 banks a night · caught twice and it is over</div>
      <div class="keys"><span>${[this.kl('up'), this.kl('left'), this.kl('down'), this.kl('right')].join(' ')}</span><span>${this.kl('drift')}</span><span>${this.kl('nitro')}</span><span>${this.kl('ghost')}</span></div><div class="small">drive · drift · nitro · ghost: through anything for 3 s</div>
      ${studied}${dailyBest}<div class="gos"><button class="go" data-key="Enter">PLAY <kbd>ENTER</kbd></button>${canMirror ? '<button class="go sec mir" data-key="KeyC">CATCH YOURSELF <kbd>C</kbd></button>' : ''}${canCrowd ? '<button class="go sec mir" data-key="KeyH">HIDE AMONG YOURSELVES <kbd>H</kbd></button>' : ''}<button class="go sec" data-key="KeyD">DAILY HEIST #${dayNo()} <kbd>D</kbd></button><button class="go sec" data-act="settings">SETTINGS <kbd>O</kbd></button>${canMirror ? '<button class="go sec" data-act="dare">DARE A FRIEND <kbd>F</kbd></button>' : ''}${earned(this.streakSave.best).length > 1 ? `<button class="go sec" data-key="KeyV">PAINT · ${PAINTS[this.streakSave.paint]!.name} <kbd>V</kbd></button>` : ''}</div>
      ${canMirror ? `<div class="ab">CATCH YOURSELF · BEST STREAK <b>${this.streakSave.best}</b>${np ? `<span class="sep">·</span>STREAK OF <b>${np.need}</b> EARNS <b>${np.name}</b> PAINT` : ''}</div>` : ''}
      <div class="small warn">Flashing lights and camera shake. Both can be calmed in SETTINGS, along with game speed, text size and volume.</div><div class="alt"><a href="?lanes">lane arcade</a> · <a href="?classic">classic duel</a></div>
      <div class="credit">Hero car: <a href="https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786" target="_blank" rel="noopener">“Fictional supercar - V12 Goblin”</a> by ollitei (repainted) · Police and traffic cars: “Negotiator '80”, “Negotiator '80 Cop Cruiser”, “Fairheaven LT '80” and its Taxi by <a href="https://sketchfab.com/DanielZhabotinsky" target="_blank" rel="noopener">Daniel Zhabotinsky</a> · all <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a></div></div>`;
    this.panel.classList.add('show');
    this.focusPanel();
    const go = (e: KeyboardEvent) => {
      if (this.panelKey !== go) return;
      if (this.menuOpen) return;
      if (e.code !== 'Enter' && e.code !== 'Space' && e.code !== 'KeyD' && !'KeyC KeyF KeyV KeyH'.includes(e.code)) return;
      if (e.code === 'KeyH' && !canCrowd) return;
      if ((e.code === 'KeyC' || e.code === 'KeyF') && !canMirror) return;
      if (e.code === 'KeyF') return void this.copyDare(this.panel.querySelector<HTMLElement>('[data-act="dare"]')!);
      if (e.code === 'KeyV') {
        this.streakSave.paint = cyclePaint(this.streakSave.paint, this.streakSave.best);
        save(STREAK_KEY, this.streakSave);
        this.view.setPaint(PAINTS[this.streakSave.paint]!.color);
        const b = this.panel.querySelector<HTMLElement>('[data-key="KeyV"]');
        if (b) b.firstChild!.textContent = `PAINT · ${PAINTS[this.streakSave.paint]!.name} `;
        this.announce(`Paint: ${PAINTS[this.streakSave.paint]!.name}`);
        return;
      }
      this.panelKey = null;
      this.wakeSound();
      this.panel.classList.remove('show');
      if (e.code === 'KeyC') this.startStreak();
      else this.startRun(e.code === 'KeyD', e.code === 'KeyH');
    };
    this.panelKey = go;
  }

  private wakeSound() {
    void this.sound.init().then(() => {
      this.sound.fx.start(1);
      void this.sound.loadVoice(allRadioLines(), lineId).then(() => {
        // a line shown while the voice was still loading is spoken now
        if (performance.now() - this.lastLine < 3000) this.sound.speak(this.lastText);
      });
    });
  }

  /** The title for someone who opened a dare link: a friend's file is waiting. */
  private dareTitle() {
    const d = Object.assign(this.dare!, { round: 0, read: 0, caught: 0 });
    this.panel.innerHTML = `<div class="atitle cine darep"><div class="ak">SOMEONE SENT YOU THEIR POLICE FILE</div>
      <div class="mres win">HOW WELL DO YOU KNOW THEM?</div>
      <p class="mline">A police AI watched them escape <b>${d.mem.getaways}</b> times. It learned to drive like them.<br>You are the police. Say where they will run, put your one roadblock there, and stop their twin.</p>
      <div class="small">${DARE_ROUNDS} rounds · ${[this.kl('up'), this.kl('left'), this.kl('down'), this.kl('right')].join(' ')} to drive · ${this.kl('nitro')} nitro · stay on its bumper to stop it by hand</div>
      <div class="gos"><button class="go" data-key="Enter">HUNT THEM <kbd>ENTER</kbd></button><button class="go sec" data-key="KeyT">PLAY MY OWN NIGHT <kbd>T</kbd></button><button class="go sec" data-act="settings">SETTINGS <kbd>O</kbd></button></div>
      <div class="small warn">Flashing lights and camera shake. Both can be calmed in SETTINGS.</div></div>`;
    this.panel.classList.add('show');
    this.focusPanel();
    const go = (e: KeyboardEvent) => {
      if (this.panelKey !== go || this.menuOpen) return;
      if (e.code === 'KeyT') return this.endDare();
      if (e.code !== 'Enter' && e.code !== 'Space') return;
      this.panelKey = null;
      this.wakeSound();
      this.panel.classList.remove('show');
      this.startMirror('dare');
    };
    this.panelKey = go;
  }

  private endDare() {
    this.dare = null;
    this.panelKey = null;
    history.replaceState(null, '', location.pathname + location.search);
    this.quitToTitle();
  }

  private async copyText(b: HTMLElement, txt: string) {
    try {
      await navigator.clipboard.writeText(txt);
      b.textContent = 'COPIED · NOW SEND IT';
      this.announce('Copied. Now send it.');
    } catch {
      // no clipboard (an embedded or old browser): show it to copy by hand
      prompt('Copy this:', txt);
    }
  }

  /** A link that carries your police file, so a friend can hunt your twin. */
  private copyDare(b: HTMLElement) {
    const mem = this.daily ? load(MEM_KEY, emptyMemory(), isMemory) : this.mem;
    if (mem.getaways < MIRROR_FILE) return Promise.resolve();
    return this.copyText(b, `A police AI learned to drive like me. Think you know me? Catch my twin: ${location.origin}${location.pathname}${dareHash(mem)}`);
  }

  private startStreak() {
    this.streak = { n: 0, blocks: [] };
    this.startMirror('streak');
  }

  private startRun(daily = this.daily, solo = false) {
    this.solo = solo;
    this.clearMirror();
    this.mirrorDone = false;
    this.daily = daily;
    this.crew = [];
    this.mods = mods([]);
    if (daily) {
      // everyone gets the same city, banks and police plan today, against a police file that starts empty
      this.mem = emptyMemory();
      this.routes = [];
      this.rng = mulberry32(dayNo() * 7919 + 13);
      this.lastBank = -1;
    } else {
      this.mem = load(MEM_KEY, emptyMemory(), isMemory);
      this.routes = load(ROUTES_KEY, [], isRoutes);
      this.rng = Math.random;
    }
    this.mem.runs++;
    this.persist();
    this.r = this.freshRun();
    if (solo) {
      this.r.job = CROWD_BANK;
      this.mirrorDone = true;
    }
    // the bluff orders only come up once its file shows you faking
    this.r.orders = pickOrders(this.rng, (this.mem.feintChances ?? 0) >= 2 && bluffRate(this.mem) >= 0.3);
    if (solo) this.r.orders = [];
    setTimeout(() => this.r.job === 1 && this.phase === 'drive' && this.announce(`Tonight's orders: ${this.r.orders.map((id) => order(id).text).join('. ')}.`), 2500);
    this.chainBest = 0;
    this.pitTaught = false;
    this.bail = 1;
    this.shownScore = 0;
    this.player.hp = 100;
    this.view.player.dmg?.reset();
    for (let i = 0; i < this.cops.length; i++) this.view.copMesh(i).dmg?.reset();
    this.view.sat = 0.72;
    this.view.red = 0;
    this.view.fade = 0;
    this.hud.classList.add('show');
    this.startJob();
  }

  private startJob() {
    const spots = bankSpots();
    let k = Math.floor(this.rng() * spots.length);
    if (k === this.lastBank) k = (k + 7) % spots.length;
    this.lastBank = k;
    this.bankAt = spots[k]!;
    this.clearCrowd();
    // the crowd meets at a bank you have robbed, so at least one of your roads starts there
    const old = this.routes[this.routes.length - 1];
    if (this.r.job === CROWD_BANK && old) {
      this.bankAt = { ...old.bank };
      this.view.warmSelves(CROWD_SIZE);
      this.later(1.5, () => !this.crowd && this.view.hideSelves());
    }
    let px = 0;
    let pz = 0;
    for (let t = 0; t < 50; t++) {
      px = Math.floor(this.rng() * (G + 1)) * S;
      pz = Math.floor(this.rng() * (G + 1)) * S;
      const d = Math.hypot(px - this.bankAt.x, pz - this.bankAt.z);
      if (d > 40 && d < 80) break;
    }
    const hp = this.player.hp;
    const a = Math.abs(px - this.bankAt.x) > Math.abs(pz - this.bankAt.z) ? (this.bankAt.x > px ? Math.PI / 2 : -Math.PI / 2) : this.bankAt.z > pz ? 0 : Math.PI;
    this.player = makeCar(px, pz, a, BASE_SPEED, BASE_ACCEL);
    this.player.hp = hp;
    this.camYaw = a;
    this.view.camera.position.set(px - Math.sin(a) * 11, 4.5, pz - Math.cos(a) * 11);
    this.cops = [];
    this.view.hideCops(0);
    this.barriers = [];
    this.blocked = [];
    this.mind = PoliceMind.idle(this.mem);
    this.view.setRoadblocks([]);
    this.view.setBank(this.bankAt.x, this.bankAt.z, true);
    this.view.setBankName(BANKS[(this.r.job - 1) % BANKS.length]!);
    this.view.setExitBeams(false);
    this.bust = 0;
    this.nitro = 0.6;
    this.r.bag = 0;
    this.chain = 0;
    this.chainT = 0;
    this.stars = 0;
    this.phase = 'drive';
    this.timeScale = 1;
    this.sound.fx.setWave(1);
    this.sound.fx.setCombo(0);
    this.sound.fx.setDanger(false);
    this.hudJob();
    this.view.letterbox = 1;
    this.card(`<small>${this.daily ? `DAILY HEIST #${dayNo()} · ` : ''}BANK ${this.r.job} OF ${JOBS}</small>${BANKS[(this.r.job - 1) % BANKS.length]}<em>${this.r.job === 1 ? 'Follow the arrow to the bank' : this.r.job === JOBS ? 'Last bank of the night · a double vault' : this.r.job === CROWD_BANK && this.routes.length ? 'Tonight you are not the only one of you' : 'The police remember your last escape'}</em>`, 3200, () => (this.view.letterbox = 0));
    const line = this.r.job === 1 ? (this.mem.getaways === 0 ? RADIO.newDriver : (this.habitTaunt() ?? RADIO.returning)) : (this.moodLine() ?? this.habitTaunt());
    if (line) this.radio(line);
    this.brief();
    this.ghost = 1;
    this.ghostT = 0;
    this.view.setGhost(false);
    this.objective('DRIVE TO THE BANK');
    this.seal = { hash: '', text: '' };
    (this.hud.querySelector('.h-seal') as HTMLElement).textContent = '';
  }

  /** The AI calls out your strongest habit, using the same evidence bar as the end-screen file. */
  /** Before each bank: what it believes about you, why, and where it leans for this bank. */
  private brief() {
    const why = explain(this.mem);
    const lean = predict(this.mem, exitOrder(this.bankAt.x, this.bankAt.z));
    const top = lean.indexOf(Math.max(...lean)) as Exit;
    const br = Math.round(bluffRate(this.mem) * 100);
    const box = this.hud.querySelector('.h-file .fb') as HTMLElement;
    box.innerHTML = this.mem.getaways === 0
      ? `<div class="fi">NO FILE YET</div><div class="fe">${why.evidence}</div><div class="fl">It starts guessing. Every escape teaches it.</div>`
      : `<div class="fk">IT TRUSTS</div><div class="fi">${why.idea} <span>${Math.round(why.trust * 100)}%</span></div><div class="fe">${why.evidence}</div>
        ${this.learnedLine()}<div class="fk">FOR THIS BANK IT LEANS</div><div class="fi">THE ${EXIT_NAMES[top]} <span>${Math.round(lean[top]! * 100)}%</span></div>
        <div class="fk">YOUR BLUFF RATE</div><div class="fi">${br}% <span>${br >= 45 ? 'IT EXPECTS YOU TO FAKE' : 'IT TRUSTS YOUR HEADING'}</span></div>`;
    this.announce(this.mem.getaways === 0 ? 'Police file: none yet.' : `Police file. It trusts ${why.idea.toLowerCase()}, ${Math.round(why.trust * 100)} percent. ${why.evidence} For this bank it leans the ${EXIT_NAMES[top]}.`);
  }

  /** From bank 2: the exit you took last bank, the chance it gave it then, and the chance it gives it now. */
  private learnedLine(): string {
    const last = [...this.r.log].reverse().find((l) => l.exit >= 0);
    if (!last || last.exit < 0) return '';
    const ex = last.exit as Exit;
    const now = predict(this.mem, exitOrder(this.bankAt.x, this.bankAt.z))[ex]!;
    const then = last.prior[ex]!;
    const a = Math.round(then * 100);
    const b = Math.round(now * 100);
    return `<div class="fk">${this.mem.arrested === ex ? 'IT LOST THIS HABIT' : 'IT LEARNED'}</div><div class="fi fl2">THE ${EXIT_NAMES[ex]} <span>${a}% → ${b}%</span></div><div class="fe">${this.mem.arrested === ex ? 'You arrested your twin there. That evidence is gone.' : b > a ? 'Last bank you took it. It now gives it more.' : 'Last bank you took it, but it thinks you will switch.'}</div>`;
  }

  private tonight() {
    return tonightScore(this.r.log);
  }

  private moodLine() {
    return moodLine(this.r.log, this.r.job, JOBS);
  }

  private habitTaunt() {
    return habitTaunt(this.mem);
  }

  private async startChase() {
    const job = this.r.job;
    if (job === CROWD_BANK && this.routes.length) return this.startCrowd();
    this.tape.reset();
    this.phase = 'chase';
    this.chaseT = 0;
    this.heatT = 0;
    this.lostT = 0;
    this.searching.clear();
    this.pitAt = this.wallAt = -99;
    const pp = this.player;
    this.known = { x: pp.x, z: pp.z, vx: pp.vx, vz: pp.vz };
    // the last bank of the night is a double vault: the finale has the biggest stake
    const finale = job === JOBS;
    this.r.bag += (10000 + 5000 * (job - 1)) * (finale ? 2 : 1);
    this.stars = Math.min(3, job);
    this.hudJob();
    this.view.setBank(0, 0, false);
    this.view.setExitBeams(true);
    this.shake = 1;
    this.view.strike(0.55); // a flash you notice, not a white-out
    this.slowT = this.mem.getaways === 0 ? 2.2 : 0.7; // a new driver's first alarm: time to read the prediction
    this.view.letterbox = 1;
    this.later(1.6, () => this.phase === 'chase' && (this.view.letterbox = 0));
    this.view.burst(this.bankAt.x, 1.5, this.bankAt.z, 60, new THREE.Color(2.2, 1.6, 0.6), 1.2);
    this.slam(`${finale ? 'DOUBLE VAULT' : 'VAULT CRACKED'}<small>${money(this.r.bag)} IN THE BAG${finale ? ' · LAST BANK OF THE NIGHT' : ''}</small>`, 'g');
    this.sound.fx.wave();

    // The plan is made from memory only, before you move, and sealed.
    this.order = exitOrder(this.bankAt.x, this.bankAt.z);
    this.prior = predict(this.mem, this.order);
    this.mind = new PoliceMind(this.mem, this.prior, { settle: this.mods.settle, blindBluff: this.mods.blindBluff });
    this.rec.reset();
    const k = job >= 3 ? 2 : 1;
    this.blocked = planRoadblocks(this.prior, k, this.rng);
    const nonce = Math.floor(this.rng() * 1e9).toString(36);
    this.seal.text = `${this.blocked.map((e) => EXIT_NAMES[e]).join('+')}|${EXITS.map((e) => `${e.name} ${Math.round(this.prior[e.id]! * 100)}%`).join(' ')}|job${job}|${nonce}`;
    this.barriers = this.blocked.map((e) => ({ exit: e, box: barrierBox(EXITS[e]!), broken: false, seen: this.mods.leak }));
    if (this.mods.leak) this.later(3.4, () => this.phase === 'chase' && this.feed(`INSIDE MAN<small>ROADBLOCKS AT THE ${this.blocked.map((e) => EXIT_NAMES[e]).join(' + ')}</small>`, 'o'));
    this.view.setRoadblocks(this.blocked);
    this.called = -1;
    this.callOpen = true;
    this.showCall();
    this.callT = this.callLen = this.mem.getaways < 3 ? 9 : 6.5;
    const why = explain(this.mem);
    this.r.log.push({ job, prior: [...this.prior] as Dist4, blocks: [...this.blocked], sent: [], exit: -1, idea: why.idea, trust: why.trust, bluff: false });

    const n = Math.min(7, 1 + this.stars);
    const top = 39 + this.stars * 1.6;
    for (let i = 0; i < n; i++) this.spawnCop(top, 110, 230);

    const best = this.prior.indexOf(Math.max(...this.prior)) as Exit;
    this.radio(this.prior[best]! >= CONFIDENT ? RADIO.alarm[best]! : this.mem.getaways === 0 ? RADIO.alarmNoFile : RADIO.alarmUnsure);
    this.readTop = -1;
    const pct = Math.round(this.prior[best]! * 100);
    this.announce(`Alarm. ${this.prior[best]! >= CONFIDENT ? `It predicts the ${EXIT_NAMES[best]}, ${pct} percent.` : 'It is guessing.'} Press 1 to 4 to bet on your exit.`);
    const nb = this.blocked.length;
    this.later(1.5, () => {
      if (this.phase !== 'chase' || this.r.job !== job) return;
      this.slamBig = 0; // this one may replace the vault slam
      this.slam(
        this.prior[best]! >= CONFIDENT
          ? `IT PREDICTS · THE ${EXIT_NAMES[best]}<small>${pct}% SURE · ${nb} ROADBLOCK${nb > 1 ? 'S' : ''} PLACED · PLAN SEALED BEFORE YOU MOVED</small>`
          : `IT IS WATCHING<small>${this.mem.getaways === 0 ? 'NO FILE ON YOU YET · EVERY ESCAPE TEACHES IT' : 'YOU ARE HARD TO READ · IT IS GUESSING'}</small>`,
        'r',
        false,
        3000, // the AI's call is the key message of the night: give time to read it
      );
    });
    this.objective('ESCAPE THE CITY');
    this.sound.fx.setWave(Math.min(6, job + 2));
    this.sound.fx.setCombo(3);
    this.seal.hash = await sha(this.seal.text);
    if (this.phase === 'chase') (this.hud.querySelector('.h-seal') as HTMLElement).textContent = `POLICE PLAN LOCKED BEFORE YOU MOVED · PROOF ${this.seal.hash.slice(0, 10)}`;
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

  /** R puts you back on the road, but never out of a police box: up to 34 m of teleport was a free escape */
  private tryReset() {
    const p = this.player;
    const near = this.cops.some((c) => c.wrecked <= 0 && Math.hypot(c.car.x - p.x, c.car.z - p.z) < 25);
    if (this.phase === 'chase' && (near || this.bust > 0)) {
      this.slam(`NO RESET<small>POLICE TOO CLOSE · REVERSE OUT WITH ${this.kl('down')}</small>`, 'r', true);
      return;
    }
    this.resetCar();
  }

  private resetCar() {
    const p = this.player;
    p.x = Math.max(0, Math.min(G, Math.round(p.x / S))) * S;
    p.z = Math.max(0, Math.min(G, Math.round(p.z / S))) * S;
    p.vx = p.vz = 0;
    p.a = Math.round(p.a / (Math.PI / 2)) * (Math.PI / 2);
    p.hp = Math.max(1, p.hp - 8);
  }

  // ------------------------------------------------------------------ frame
  frame(rawDt: number) {
    this.pollPad();
    // a phone turned upright mid-run: hold the game (the page asks to turn it back)
    if (!this.menuOpen && this.playing && document.documentElement.classList.contains('touch') && innerHeight > innerWidth && innerWidth <= 600) this.openMenu('pause');
    this.touch.setActive(!this.paused && !this.menuOpen && this.playing && !this.mirrorPick);
    if (this.paused) {
      this.view.render();
      return;
    }
    this.runTimers(rawDt);
    rawDt *= this.acc.speed;
    if (this.slowT > 0) {
      this.slowT -= rawDt;
      this.timeScale = this.slowT > 0 ? 0.3 : 1;
    }
    const dt = rawDt * this.timeScale;
    this.updateTraffic(dt);
    if (this.phase === 'drive' || this.phase === 'chase') this.simulate(dt);
    else if (this.phase === 'mirror') this.mirrorTick(dt);
    else if (this.phase === 'escaped' || this.phase === 'over') this.coast(dt);
    this.updateHeli(rawDt);
    this.camera(rawDt);
    this.view.update(dt);
    this.drawMap();
    this.drawMarks();
    this.guide(rawDt);
    this.hudTick(rawDt);
    this.view.render();
  }

  private controls(): Drive {
    if (this.auto) return this.autoDrive();
    const k = this.keys;
    const left = k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0;
    const right = k.has('ArrowRight') || k.has('KeyD') ? 1 : 0;
    const ts = this.touch?.steer ?? 0;
    const want = this.pad.on && this.pad.steer !== 0 ? this.pad.steer : ts !== 0 ? ts : left - right; // analog first: controller stick, then the touch pad's finger position
    this.steer += (want - this.steer) * Math.min(1, (want === 0 ? 10 : 7) * (1 / 60));
    const brake = Math.max(k.has('ArrowDown') || k.has('KeyS') ? 1 : 0, this.pad.brake);
    return {
      throttle: Math.max(k.has('ArrowUp') || k.has('KeyW') || (this.acc.autoGas && !brake) ? 1 : 0, this.pad.throttle),
      brake,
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
    const wantBoost = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && ctl.throttle > 0;
    if (this.shockT > 0) this.shockT -= dt;
    const shock = this.shockT > 0;
    this.boosting = shock || (wantBoost && this.nitro > 0.02);
    if (this.boosting && !shock) this.nitro = Math.max(0, this.nitro - dt * 0.38);
    p.maxSpeed = BASE_SPEED * (shock ? 1.5 : this.boosting ? 1.32 : 1);
    p.accel = BASE_ACCEL * (shock ? 2.6 : this.boosting ? 1.9 : 1);
    this.slip = stepCar(p, ctl, dt);
    const sp = speed(p);

    if (this.chainT > 0) {
      this.chainT -= dt;
      if (this.chainT <= 0) this.chain = 0;
    }
    // drift: slide + skid marks + smoke; cash and nitro for holding it
    const drifting = this.slip > 5 && sp > 14;
    if (drifting) {
      this.driftT += dt;
      this.gainNitro(dt * 0.22);
    } else if (this.driftT > 0) {
      if (this.driftT > 0.8) {
        this.r.drifts++;
        this.stunt(this.driftT * 350, `DRIFT ${this.driftT.toFixed(1)}s`, 'c');
        this.view.burst(p.x, 0.4, p.z, 14 + Math.floor(this.driftT * 6), new THREE.Color(2.6, 1.5, 0.5), 0.7);
      }
      this.driftT = 0;
    }
    if (this.slip > 4.2 && sp > 6) {
      const fx = Math.sin(p.a);
      const fz = Math.cos(p.a);
      for (const s of [-1, 1]) this.view.skid(p.x - fx * 1.45 + fz * 0.94 * s, p.z - fz * 1.45 - fx * 0.94 * s, p.a, sp * dt * 1.1);
      this.puffT -= dt;
      if (this.puffT <= 0) {
        this.puffT = 0.03;
        this.view.puff(p.x - fx * 1.8, p.z - fz * 1.8, Math.min(1.6, this.slip / 8));
      }
    }

    const activeBarriers = this.barriers.filter((b) => !b.broken);
    if (this.ghostT > 0) {
      this.ghostT -= dt;
      if (this.ghostT <= 0) this.view.setGhost(false);
    }
    const ghosting = this.ghostT > 0;
    const hit = collideBoxes(p, ghosting ? this.solid : [...this.solid, ...activeBarriers.map((b) => b.box)]);
    this.hitCool -= dt;
    this.crashed = !!hit && hit.speed > 9;
    this.braking = ctl.brake > 0.1;
    if (hit) {
      const bar = activeBarriers.find((b) => b.box === hit.box);
      if (bar && hit.speed > 19) {
        bar.broken = true;
        this.view.breakBarrier(bar.exit);
        p.hp -= 28 * this.mods.armor;
        this.r.hurt.block += 28;
        this.view.dent(this.view.player, -Math.sin(p.a), -Math.cos(p.a), 0.75);
        this.r.smashed++;
        this.view.burst(p.x, 1.2, p.z, 80, new THREE.Color(3, 1.6, 0.4), 1.5);
        // its read cost you: a roadblock it placed where you went spills a fifth of the bag
        const spill = Math.round(this.r.bag * ROADBLOCK_SPILL);
        this.r.bag -= spill;
        this.r.spilled += spill;
        this.breakChain();
        this.slam(`SMASHED THROUGH<small>${this.crowd ? 'THE GATE WAS SHUT FOR YOU' : 'IT READ YOU'} · THE BAG SPILLED · −${money(spill)}</small>`, 'r');
        this.shake = 1.2;
        this.slowT = 0.4;
        this.sound.fx.boom();
        p.vx -= hit.nx * hit.speed * 1.2;
        p.vz -= hit.nz * hit.speed * 1.2;
      } else if (hit.speed > 7) {
        // a scrape at 8 m/s, a crumpled corner past 30
        this.view.dent(this.view.player, hit.nx, hit.nz, (hit.speed - 7) / 26);
      }
      if (!(bar && hit.speed > 19) && hit.speed > 9) {
        p.hp -= (hit.speed - 9) * 0.9 * this.mods.armor;
        this.r.hurt.wall += (hit.speed - 9) * 0.9;
        if (this.phase === 'chase') this.wallAt = this.chaseT;
        if (hit.speed > 16) this.breakChain();
        this.shake = Math.min(1.2, this.shake + hit.speed / 30);
        this.view.burst(hit.x, 1, hit.z, Math.min(40, 6 + Math.floor(hit.speed)), new THREE.Color(3, 1.8, 0.6));
        if (this.hitCool <= 0) {
          this.hitCool = 0.2;
          hit.speed > 18 ? this.sound.fx.boom() : this.sound.fx.clang();
        }
        if (bar && !bar.seen) this.spotBarrier(bar);
      }
    }

    // traffic: contact and close calls
    this.civs.forEach((c, idx) => {
      const d = Math.hypot(c.car.x - p.x, c.car.z - p.z);
      if (d < 4 && !ghosting) {
        if (!c.loose) {
          c.loose = 6;
          if (Math.random() < 0.5) this.sound.honk();
        }
        const rel = collideCars(p, c.car);
        if (rel > 3) this.dentPair(this.view.player, p, c.car, (rel - 3) / 24, this.view.civMesh(idx, c.color), (rel - 3) / 18);
        if (rel > 6) {
          p.hp -= (rel - 6) * 0.5 * this.mods.armor;
          this.r.hurt.civ += (rel - 6) * 0.5;
          this.shake = Math.min(1.2, this.shake + rel / 30);
          this.view.burst((p.x + c.car.x) / 2, 1, (p.z + c.car.z) / 2, 10 + Math.floor(rel), new THREE.Color(3, 1.6, 0.5));
          if (this.hitCool <= 0) {
            this.hitCool = 0.2;
            this.sound.fx.clang();
          }
        }
      } else if (d < 5.2 && sp > 25 && !c.loose) {
        const id = 10000 + idx;
        if ((this.nearCool.get(id) ?? 0) <= 0) {
          this.nearCool.set(id, 3);
          this.gainNitro(0.1);
          this.stunt(100, 'CLOSE CALL', 'c');
          if (Math.random() < 0.6) this.sound.honk();
        }
      }
    });
    for (const [k, v] of this.nearCool) if (v > 0) this.nearCool.set(k, v - dt);

    if (this.phase === 'drive') {
      if (Math.hypot(this.bankAt.x - p.x, this.bankAt.z - p.z) < 6.5) void this.startChase();
    } else {
      this.chaseT += dt;
      if (this.crowd) {
        this.crowdTick(dt);
        return this.afterDrive(dt);
      }
      this.tape.sample(this.chaseT, p.x, p.z);
      if (this.callOpen && (this.callT -= dt) <= 0) {
        this.callOpen = false;
        this.showCall();
      }
      // the offer's time runs out visibly: a gold line under it drains
      if (this.callOpen) (this.hud.querySelector('.h-call') as HTMLElement).style.setProperty('--left', String(Math.max(0, this.callT / this.callLen)));
      this.updateVision(dt);
      const hidden = this.lostT > this.mods.sightLost;
      if (!hidden) this.heatT += dt;
      const was = this.stars;
      this.stars = Math.max(1, Math.min(5, Math.min(3, this.r.job) + Math.floor(this.heatT / STAR_EVERY)));
      if (this.stars > was) this.heatUp();
      // the bag only grows while they can see you: hiding is safe but cold
      if (!hidden) this.r.bag += HOT_RATE * this.stars * dt;
      this.updateCops(dt);
      if (this.phase !== 'chase') return; // busted this frame: nothing else may resolve
      this.updateDispatch(dt);
      for (const b of this.barriers) {
        const e = EXITS[b.exit]!;
        if (!b.seen && Math.hypot(e.gx - p.x, e.gz - p.z) < this.mods.spot) this.spotBarrier(b);
      }
      const out = escapedVia(p.x, p.z);
      if (out !== -1) this.escape(out);
    }
    this.afterDrive(dt);
  }

  /** Smoke, the engine warning, and the wreck. */
  private afterDrive(dt: number) {
    const p = this.player;
    this.engineSmoke(dt);
    if (p.hp < 25 && p.hp > 0 && !this.critWarned) {
      this.critWarned = true;
      this.slam('ENGINE CRITICAL<small>ONE MORE BIG HIT AND THE CAR IS GONE · GET OUT</small>', 'r');
    } else if (p.hp >= 30) this.critWarned = false;
    if (p.hp <= 0 && (this.phase === 'drive' || this.phase === 'chase')) {
      p.hp = 0;
      const h = this.r.hurt;
      const top = Math.max(h.wall, h.cop, h.civ, h.block);
      this.cause = top === h.wall ? 'walls' : top === h.cop ? 'cops' : top === h.civ ? 'traffic' : 'roadblocks';
      this.end('WRECKED');
    }
  }

  /** Two cars hit: each is dented on the side the other came from. */
  private dentPair(ma: CarMesh, a: Car, b: Car, sa: number, mb: CarMesh | null, sb: number) {
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    const d = Math.hypot(dx, dz) || 1;
    this.view.dent(ma, dx / d, dz / d, sa);
    if (mb) this.view.dent(mb, -dx / d, -dz / d, sb);
  }

  /** A hurt engine smokes: grey steam first, black smoke and flame near the end. */
  private engineSmoke(dt: number) {
    const p = this.player;
    if (p.hp >= 60) return;
    const hx = p.x + Math.sin(p.a) * 1.5;
    const hz = p.z + Math.cos(p.a) * 1.5;
    const dark = Math.max(0, Math.min(1, (40 - p.hp) / 30));
    const rate = 6 + (60 - p.hp) * 0.9;
    const want = dt * rate;
    const puffs = Math.floor(want) + (Math.random() < want % 1 ? 1 : 0);
    for (let n = 0; n < puffs; n++) this.view.engineSmoke(hx, 1.05, hz, dark);
    if (p.hp < 22 && Math.random() < dt * 14) this.view.burst(hx, 1.0, hz, 1, new THREE.Color(3, 1.1, 0.25), 0.18);
    this.cops.forEach((cop) => {
      const c = cop.car;
      if (c.hp < 45 && cop.wrecked <= 0 && Math.random() < dt * 5) {
        this.view.engineSmoke(c.x + Math.sin(c.a) * 1.6, 1.05, c.z + Math.cos(c.a) * 1.6, c.hp < 20 ? 0.8 : 0.1);
      }
      if (cop.wrecked > 0 && Math.random() < dt * 8) this.view.engineSmoke(c.x, 1.2, c.z, 1);
    });
  }

  /** Your secret bet. The police plan was sealed before you could make it, so it cannot see it. */
  private callShot(e: Exit) {
    this.called = e;
    this.callOpen = false;
    this.r.calls++;
    this.showCall();
    this.slam(`YOU CALLED THE ${EXIT_NAMES[e]}<small>ESCAPE THERE · CASH ×${callMult(this.prior[e]!)} · ANY OTHER EXIT ×${MISS_X}</small>`, 'g');
    this.sound.fx.read();
  }

  private showCall() {
    const el = this.hud.querySelector('.h-call') as HTMLElement;
    el.classList.toggle('open', this.callOpen);
    el.classList.toggle('show', this.callOpen || this.called !== -1);
    el.innerHTML = this.callOpen
      ? `<div class="ch">CALL YOUR SHOT · ×2 WHERE IT DOES NOT EXPECT YOU</div>${EXITS.map((x) => `<span data-key="Digit${x.id + 1}"><kbd>${x.id + 1}</kbd>${x.name} <i>×${callMult(this.prior[x.id]!)}</i></span>`).join('')}<div class="cr">LEAVE BY ANOTHER EXIT AND YOU LOSE A QUARTER OF THE BAG</div>`
      : this.called !== -1
        ? `YOUR CALL · <b>${EXIT_NAMES[this.called]}</b> · ×${callMult(this.prior[this.called]!)} · ELSEWHERE ×${MISS_X}`
        : '';
  }

  /** Staying out longer: one more heat star, one more police car, and the bag grows faster. */
  private heatUp() {
    this.hudJob();
    this.spawnCop(39 + this.stars * 1.6, 90, 200);
    this.slam(`MANHUNT ${ROMAN[this.stars]}<small>MORE UNITS · THE BAG GROWS FASTER</small>`, 'r');
    this.radio(this.stars >= 5 ? RADIO.heat[2] : RADIO.heat[this.stars % 2]!);
    this.sound.fx.setWave(Math.min(6, this.stars + 1));
    this.sound.fx.glitch();
  }

  /** A stunt: pays base cash times the chain multiplier, and keeps the chain going. */
  private stunt(base: number, title: string, cls: string, small = true): number {
    this.chain++;
    this.chainT = CHAIN_TIME;
    this.chainBest = Math.max(this.chainBest, this.chain);
    const mult = this.chainMult();
    const cash = Math.round(base * mult);
    this.r.bag += cash;
    this.slam(`${title}<small>+${money(cash)}${mult > 1 ? ` · CHAIN ×${+mult.toFixed(2)}` : ''}</small>`, cls, small);
    return cash;
  }
  private chainMult(): number {
    return Math.min(3, 1 + 0.25 * Math.max(0, this.chain - 1));
  }
  private breakChain() {
    if (this.chain >= 3) this.slam(`CHAIN BROKEN<small>×${+this.chainMult().toFixed(2)} LOST</small>`, 'r', true);
    this.chain = 0;
    this.chainT = 0;
  }

  /** E, once per job: for a few seconds you pass through cars and roadblocks and cannot be boxed in. */
  private goGhost() {
    const p = this.player;
    this.ghost--;
    this.ghostT = GHOST_TIME;
    this.view.setGhost(true);
    this.view.ring(p.x, p.z, 0x8fd0ff, 12, 0.5);
    this.slam('GHOST<small>DRIVE THROUGH ANYTHING</small>', 'b');
    this.radio(RADIO.ghost, true);
    this.sound.fx.wave();
  }

  /** Full nitro bar + tap Shift: a blast that throws nearby cars aside and launches you. */
  private shockwave() {
    const p = this.player;
    this.nitro = 0;
    this.shockT = 2.2;
    this.shocks++;
    this.shake = 1.1;
    this.slowT = 0.22;
    this.view.ring(p.x, p.z, 0x8fb8ff, 22, 0.55);
    this.view.ring(p.x, p.z, 0xd4202e, 14, 0.75);
    this.view.burst(p.x, 1, p.z, 36, new THREE.Color(0.45, 0.65, 1.5), 1.6);
    this.slam('SHOCKWAVE', 'b');
    this.sound.fx.boom();
    this.sound.fx.wave();
    const R = 18;
    const push = (c: Car, power: number) => {
      const dx = c.x - p.x;
      const dz = c.z - p.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > R) return false;
      const f = power * (1 - d / R);
      c.vx += (dx / d) * f;
      c.vz += (dz / d) * f;
      return true;
    };
    for (const civ of this.civs) if (push(civ.car, 30)) civ.loose = 6;
    for (const cop of this.cops) {
      if (cop.wrecked > 0) continue;
      if (push(cop.car, 34)) {
        cop.car.hp -= 55;
        cop.stuck = 0;
        cop.reverse = 0.6;
      }
    }
  }

  // ------------------------------------------------------------------ THE CROWD (rules in crowd.ts)
  private saveRoute(exit: Exit) {
    this.routes = keepRoute(this.routes, this.tape.take(exit, this.bankAt));
    this.tape.reset();
    if (!this.daily) save(ROUTES_KEY, this.routes);
  }

  private startCrowd() {
    const p = this.player;
    this.phase = 'chase';
    this.chaseT = this.heatT = this.lostT = 0;
    this.searching.clear();
    this.pitAt = this.wallAt = -99;
    this.tape.reset();
    this.r.bag += 10000 + 5000 * (this.r.job - 1);
    this.stars = 2;
    this.hudJob();
    this.order = exitOrder(this.bankAt.x, this.bankAt.z);
    this.prior = predict(this.mem, this.order);
    this.crowd = new Crowd(this.routes, this.mem, this.bankAt, this.solid, this.rng);
    this.crowdGate = false;
    this.crowdT = 0;
    this.known = { x: p.x, z: p.z, vx: 0, vz: 0 };
    this.barriers = EXITS.map((e) => ({ exit: e.id, box: barrierBox(e), broken: true, seen: true }));
    this.view.setRoadblocks([]);
    this.view.setBank(0, 0, false);
    this.view.setExitBeams(true);
    for (let i = 0; i < 3; i++) this.spawnCop(41, 90, 190);
    this.hud.classList.add('crowd');
    this.shake = 1;
    this.view.strike(0.55);
    this.slowT = 2.4;
    this.view.letterbox = 1;
    this.later(2.4, () => this.crowd && (this.view.letterbox = 0));
    this.sound.fx.wave();
    this.sound.fx.setWave(4);
    this.radio(RADIO.crowdIn);
    this.slam('ONE OF THESE IS YOU<small>THE POLICE DO NOT KNOW WHICH · DRIVE THE WAY YOU ALWAYS DROVE</small>', 'g', false, 4200);
    this.objective('BLEND IN · FOLLOW THE ARROW · LEAVE');
    const real = this.crowd.selves.filter((o) => o.route.real).length;
    const el = this.hud.querySelector('.h-crowd') as HTMLElement;
    el.innerHTML = `<div class="ck">WHICH ONE IS REAL? <i>THE POLICE THINK</i></div>${['YOU, RIGHT NOW', ...this.crowd.selves.map((o) => `${o.route.real ? 'YOUR DRIVE' : 'ITS GUESS'} · ${EXIT_NAMES[o.route.exit]}`)].map((n, i) => `<div class="cr${i ? '' : ' me'}"><span>${n}</span><i><u></u></i><b></b></div>`).join('')}<div class="cw"></div><div class="cn">${real} ${real === 1 ? 'IS A REAL DRIVE' : 'ARE REAL DRIVES'} OF YOURS · GOLD ROADS ARE WHERE YOU DROVE</div>`;
  }

  private crowdTick(dt: number) {
    const c = this.crowd!;
    const p = this.player;
    const was = c.prime;
    // your other selves are solid
    for (const o of c.selves) {
      if (o.state !== 'driving' && o.state !== 'arrested') continue;
      const body: Car = { ...makeCar(o.x, o.z, o.a), vx: o.vx, vz: o.vz };
      if (this.ghostT <= 0 && collideCars(p, body) > 5) this.crashed = true;
      for (const civ of this.civs)
        if (Math.hypot(civ.car.x - o.x, civ.car.z - o.z) < 4) {
          if (!civ.loose) civ.loose = 6;
          collideCars(body, civ.car);
        }
    }
    const taken = c.step(dt, { x: p.x, z: p.z, speed: speed(p), nitro: this.boosting, sliding: this.slip > 6, braking: this.braking, crashed: this.crashed }, this.cops.filter((k) => k.wrecked <= 0).map((k) => k.car));
    this.tape.sample(this.chaseT, p.x, p.z);
    if (taken) {
      this.r.bag += CROWD_WRONG;
      this.slam(c.left ? `THEY ARRESTED THE WRONG YOU<small>+${money(CROWD_WRONG)} · ${c.left} OF YOU LEFT</small>` : `THEY THINK THEY HAVE YOU<small>+${money(CROWD_WRONG)} · EVERY OTHER YOU IS ARRESTED · GATES OPEN</small>`, 'g');
      this.radio(RADIO.crowdWrong, true);
      this.view.burst(taken.x, 1.2, taken.z, 50, new THREE.Color(3, 1.6, 0.4), 1.2);
      this.sound.fx.success(3);
    } else if (c.event === 'coming') {
      this.slam('THE LIGHT IS COMING<small>HOLD YOUR LINE · NO BRAKES · NO NITRO · NO SLIDING</small>', 'r', false, 2000);
      if (c.held === 0) this.radio(RADIO.crowdLight, true);
      this.sound.fx.glitch();
    } else if (c.event === 'held') {
      const pay = heldPay(c.held);
      this.r.bag += pay;
      this.slam(`THEY BELIEVE YOU<small>+${money(pay)} · GATES OPEN · LEAVE NOW, OR STAY FOR ${money(heldPay(c.held + 1))} MORE</small>`, 'g', false, 2400);
      this.sound.fx.success(Math.min(5, c.held + 1));
      if (c.held % 2 === 0 && this.stars < 5) {
        this.stars++;
        this.spawnCop(42, 90, 190);
      }
    } else if (c.event === 'flinched') {
      this.slam(`YOU FLINCHED<small>${c.why} · GATES SHUT · GET NEAR ANOTHER YOU, OR HOLD THE NEXT LIGHT</small>`, 'r', false, 2400);
      this.radio(RADIO.crowdFlinch, true);
      this.crowdT = this.chaseT;
      this.shake = Math.min(1.2, this.shake + 0.5);
    } else if (c.t < 4 || c.light) {
      // let the opening line be read
    } else if (c.prime !== was && c.wanted) {
      this.slam(`THEY THINK IT IS YOU<small>${c.why} · GATES SHUT · GET NEAR ANOTHER YOU</small>`, 'r');
      if (this.chaseT - this.crowdT > 12) this.radio(RADIO.crowdFound, true);
      this.crowdT = this.chaseT;
      this.sound.fx.glitch();
    } else if (was === -1 && c.prime !== was) this.slam('THEY LOOKED AWAY<small>THE GATES ARE OPEN · GO</small>', 'g', true);
    // every unit, and the helicopter, goes for the car they believe in
    const t = c.wanted ? p : c.selves[c.prime];
    if (t) this.known = { x: t.x, z: t.z, vx: t.vx, vz: t.vz };
    this.updateCops(dt);
    if (this.phase !== 'chase') return;
    // gates shut on the prime suspect only, and never change while you are in one
    if (!atGate(p.x, p.z) && this.crowdGate !== c.wanted) {
      this.crowdGate = c.wanted;
      for (const b of this.barriers) b.broken = !c.wanted;
      this.view.setRoadblocks(c.wanted ? [0, 1, 2, 3] : []);
    }
    const el = this.hud.querySelector('.h-crowd') as HTMLElement;
    el.classList.toggle('wanted', c.wanted);
    el.querySelectorAll<HTMLElement>('.cr').forEach((row, i) => {
      const o = c.selves[i - 1];
      const q = Math.round(c.belief[i]! * 100);
      row.classList.toggle('top', i - 1 === c.prime);
      row.classList.toggle('out', !!o && (o.state === 'gone' || o.state === 'arrested'));
      (row.querySelector('u') as HTMLElement).style.width = `${q}%`;
      (row.querySelector('b') as HTMLElement).textContent = !o || o.state === 'driving' ? `${q}%` : o.state === 'waiting' ? 'SOON' : o.state === 'gone' ? 'AWAY' : 'CAUGHT';
    });
    const ob = this.hud.querySelector('.h-obj') as HTMLElement;
    ob.classList.toggle('light', c.light === 'on');
    if (c.light === 'on') ob.textContent = `HOLD YOUR LINE · ${Math.max(0, c.lightT).toFixed(1)}`;
    else if (c.event && c.event !== 'coming') ob.textContent = 'BLEND IN · FOLLOW THE ARROW · LEAVE';
    (el.querySelector('.cw') as HTMLElement).textContent = `${c.wanted ? 'GATES SHUT' : 'GATES OPEN'} · ${c.why}`;
    const out = escapedVia(p.x, p.z);
    if (out !== -1) this.escapeCrowd(out);
  }

  private escapeCrowd(exit: Exit) {
    const c = this.crowd!;
    const r = this.r;
    const bag = Math.round(r.bag);
    const top = load<number>(CROWD_KEY, 0, (v) => typeof v === 'number' && Number.isFinite(v));
    if (bag > top && !this.daily) save(CROWD_KEY, bag);
    r.bag = 0;
    r.score += bag;
    learn(this.mem, this.order, exit);
    this.saveRoute(exit);
    this.persist();
    const clean = !c.wanted;
    const q = Math.round(c.belief[0]! * 100);
    this.phase = 'escaped';
    this.slowT = 1.2;
    this.view.letterbox = 1;
    this.view.setGhost(false);
    this.ghostT = 0;
    this.objective('');
    this.sound.fx.success(5);
    this.slamBig = 0;
    this.slam(clean ? '<span>NOBODY KNOWS IT WAS YOU</span><small>THEY WERE WATCHING ANOTHER YOU</small>' : 'YOU BROKE OUT<small>THEY KNEW WHICH ONE WAS REAL</small>', 'g');
    this.radio(clean ? RADIO.crowdOut : RADIO.escGeneric);
    const hp = Math.max(0, Math.round(this.player.hp));
    const solo = this.solo;
    this.later(1.8, () => {
      if (this.phase !== 'escaped' || this.crowd !== c) return;
      this.panel.innerHTML = `<div class="hjob mirr"><div class="ak">THE CROWD · ESCAPED BY THE ${EXIT_NAMES[exit]}</div>
        <div class="mres win">${clean ? 'ONE OF MANY' : 'THE REAL ONE'}</div>
        <div class="mline">${clean ? `As you left, they gave you a ${q}% chance of being the real one. They were chasing a memory.` : 'They had picked you out, but not fast enough.'}</div>
        <div class="row"><span>BAG <b>${money(bag)}</b></span><span>CHASED <b>${Math.round(c.t)}s</b></span><span class="${c.held ? 'hot' : ''}">LIGHTS HELD <b>${c.held}</b></span><span class="${c.wrong ? 'hot' : ''}">WRONG ARRESTS <b>${c.wrong}</b></span></div>
        <div class="mline">${bag > top ? `Your biggest bag from the crowd${top ? `. It was ${money(top)}` : ''}.` : `${money(top - bag)} short of your biggest.`} One more light would have paid ${money(heldPay(c.held + 1))}.</div>
        <div class="ctip"><b>THIS DRIVE IS NOW ONE OF YOU</b>It joins the crowd next time. The ${EXIT_NAMES[exit]} also goes in the police file, so at the next bank the habit is a danger again.</div>
        <button class="go" data-key="Enter">${solo ? 'ENTER · GO AGAIN' : `ENTER · BANK ${r.job + 1} OF ${JOBS}`}</button>${solo ? '<button class="go sec" data-key="KeyT">TITLE <kbd>T</kbd></button>' : ''}</div>`;
      this.panel.classList.add('show');
      this.focusPanel();
      this.sound.silence();
      const go = (e: KeyboardEvent) => {
        if (this.panelKey !== go) return;
        const quit = solo && e.code === 'KeyT';
        if (!quit && e.code !== 'Enter' && e.code !== 'Space') return;
        this.panelKey = null;
        this.panel.classList.remove('show');
        if (quit) return this.quitToTitle();
        if (solo) return this.startRun(false, true);
        r.log.push({ job: r.job, prior: [...this.prior] as Dist4, blocks: [], sent: [], exit, idea: 'THE CROWD', trust: 0, bluff: false });
        r.job++;
        this.player.hp = Math.min(100, hp + this.mods.repair);
        this.view.player.dmg?.repair(0.45);
        this.startJob();
      };
      this.panelKey = go;
      if (this.auto) setTimeout(() => go(new KeyboardEvent('keydown', { code: 'Enter' })), 1500);
    });
  }

  private clearCrowd() {
    if (!this.crowd) return;
    this.crowd = null;
    this.barriers = [];
    this.view.hideSelves();
    this.hud.classList.remove('crowd');
    this.hud.querySelector('.h-obj')!.classList.remove('light');
  }

  // ------------------------------------------------------------------ THE MIRROR (rules in mirror.ts)
  /** The game turns round: the police model drives your car as you, and you hunt it. */
  private startMirror(mode: 'night' | 'streak' | 'dare') {
    this.clearMirror();
    this.clearCrowd();
    this.mirrorMode = mode;
    this.mirrorDone = true;
    const level = mode === 'streak' ? this.streak.n : 0;
    const file = mode === 'dare' ? this.dare!.mem : this.mem;
    const reads = mode === 'streak' && this.streak.blocks.length >= READS_FROM;
    if (mode !== 'night') {
      this.r = this.freshRun();
      this.rng = Math.random;
      this.player.hp = 100;
      this.view.sat = 0.72;
      this.view.red = this.view.fade = 0;
    }
    const spots = bankSpots();
    const bank = spots[Math.floor(this.rng() * spots.length)]!;
    this.homeHp = this.player.hp;
    this.mirror = new MirrorRound(planTwin(file, bank, this.rng, mode === 'streak' ? this.streak.blocks : []), bank, this.solid, level);
    this.player = this.mirror.me;
    this.camYaw = this.player.a;
    this.cops = [];
    this.barriers = [];
    this.view.setRoadblocks([]);
    this.view.setBank(0, 0, false); // its light column would stand right on the twin
    this.view.setExitBeams(true);
    this.view.setMirror(true);
    this.view.letterbox = 1;
    this.stars = 0;
    this.chain = 0;
    this.nitro = 1;
    this.boosting = false;
    this.bust = this.slowT = 0;
    this.timeScale = 1;
    this.r.bag = 0;
    this.phase = 'mirror';
    this.mirrorPick = true;
    this.mirrorT = 18;
    this.hud.classList.add('show', 'mirror', 'mpick');
    this.hud.classList.toggle('free', mode !== 'night');
    (this.hud.querySelector('.h-seal') as HTMLElement).textContent = '';
    (this.hud.querySelector('.h-job') as HTMLElement).textContent = mode === 'night' ? 'THE MIRROR · CASH BANKED' : mode === 'streak' ? 'CATCH YOURSELF · STREAK' : `THEIR TWIN · ROUND ${this.dare!.round + 1} OF ${DARE_ROUNDS}`;
    this.objective('');
    this.sound.fx.glitch();
    // the line is about you, and once is enough in a streak
    if (mode === 'night' || (mode === 'streak' && level === 0)) this.radio(RADIO.mirrorIn);
    const order = exitOrder(bank.x, bank.z);
    const near = ['NEAREST EXIT', '2ND NEAREST', '3RD NEAREST', 'FARTHEST'];
    const el = this.hud.querySelector('.h-mir') as HTMLElement;
    el.className = 'h-mir show pick';
    const head =
      mode === 'dare'
        ? ['THEIR TWIN', 'IT DRIVES LIKE THE PERSON WHO SENT YOU THIS.', 'The police AI makes <b>their</b> getaway, using only its file on them. You have one roadblock.', 'WHERE WOULD THEY RUN?', `ROUND ${this.dare!.round + 1} OF ${DARE_ROUNDS} · YOU HAVE READ THEM ${this.dare!.read} TIMES`]
        : mode === 'night' || level === 0
          ? ['THE MIRROR', 'IT TOOK YOUR CAR. IT DRIVES LIKE YOU.', 'The police AI is about to make <b>your</b> getaway, using only its file on you. Tonight you are the police, with one roadblock.', 'WHERE WOULD YOU RUN?', mode === 'night' ? 'CATCH IT, AND THE POLICE LOSE THAT HABIT FROM YOUR FILE' : 'CATCH AS MANY OF YOU IN A ROW AS YOU CAN']
          : [`TWIN ${level + 1} · STREAK ${level}`, reads ? 'NOW IT READS YOUR ROADBLOCKS TOO.' : 'THIS ONE IS FASTER.', reads ? `It knows you blocked ${this.streak.blocks.slice(-3).map((x) => (x === -1 ? 'nothing' : `the <b>${EXIT_NAMES[x]}</b>`)).join(', then ')}. It leans away from there.` : 'Same file, same habits, more speed.', 'WHERE WILL YOU RUN NOW?', level >= this.streakSave.best ? 'CATCH THIS ONE FOR A NEW BEST STREAK' : `BEST STREAK ${this.streakSave.best}`];
    el.innerHTML = `<div class="mk">${head[0]}</div><div class="mt">${head[1]}</div>
      <div class="ms">${head[2]}</div>
      <div class="mq">${head[3]}</div>
      <div class="mo">${EXITS.map((x) => `<button data-key="Digit${x.id + 1}"><kbd>${x.id + 1}</kbd><b>${x.name}</b><i>${near[order.indexOf(x.id)]}</i>${mode === 'dare' ? '' : `<i>YOU TOOK IT ${this.mem.tally[x.id]} OF ${this.mem.getaways}</i>`}</button>`).join('')}</div>
      <div class="mw">${head[4]}</div>`;
    this.announce(`${head[0]}. ${head[1]} ${head[2]} Press 1 to 4 to place your roadblock. ${head[3]}`);
    if (this.auto) this.later(1.5, () => this.mirrorPick && this.mirrorPlace(order[0]!));
  }

  private mirrorPlace(exit: Exit | -1) {
    const m = this.mirror;
    if (!m || !this.mirrorPick) return;
    this.mirrorPick = false;
    this.hud.classList.remove('mpick');
    m.place(exit);
    if (exit !== -1) {
      this.barriers = [{ exit, box: barrierBox(EXITS[exit]!), broken: false, seen: true }];
      this.view.setRoadblocks([exit]);
    }
    const p = this.player;
    this.view.camera.position.set(p.x - Math.sin(p.a) * 11, 4.5, p.z - Math.cos(p.a) * 11);
    this.view.setBank(0, 0, false);
    this.view.letterbox = 0;
    const el = this.hud.querySelector('.h-mir') as HTMLElement;
    el.className = 'h-mir show run';
    el.innerHTML = `<div class="mk">${exit === -1 ? 'NO ROADBLOCK PLACED' : `YOUR ROADBLOCK · THE ${EXIT_NAMES[exit]}`}</div><div class="mb"><u></u></div><div class="mg">STAY ON ITS BUMPER TO STOP IT</div>`;
    this.slam(`CATCH ${this.mirrorMode === 'dare' ? 'THEM' : 'YOURSELF'}<small>STAY ON ITS BUMPER, OR TRUST YOUR ROADBLOCK</small>`, 'g');
    this.objective(this.mirrorMode === 'dare' ? 'STOP THEIR TWIN' : 'STOP YOUR TWIN');
    this.shake = 0.7;
    this.sound.fx.wave();
  }

  private mirrorTick(dt: number) {
    const m = this.mirror;
    if (!m || m.end) return;
    const el = this.hud.querySelector('.h-mir') as HTMLElement;
    if (this.mirrorPick) {
      this.mirrorT -= dt;
      el.style.setProperty('--left', String(Math.max(0, this.mirrorT / 18)));
      if (this.mirrorT <= 0) this.mirrorPlace(-1);
      return;
    }
    const p = this.player;
    const c = m.twin.car;
    let ctl: Drive;
    if (this.auto) {
      this.mirrorBot ??= makeCop(-2, p.x, p.z, p.a, p.maxSpeed);
      this.mirrorBot.car = p;
      ctl = copDrive(this.mirrorBot, c.x, c.z, c.vx, c.vz, dt);
    } else ctl = this.controls();
    this.boosting = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && ctl.throttle > 0 && this.nitro > 0.02;
    this.nitro = this.boosting ? Math.max(0, this.nitro - dt * 0.38) : Math.min(1, this.nitro + dt * 0.05);
    p.maxSpeed = this.boosting ? 60 : 48;
    p.accel = this.boosting ? 44 : 28;
    const turned = m.turned;
    this.slip = m.step(ctl, dt);
    if (m.turned && !turned) this.slam(`IT FAKED YOU OUT<small>${this.mirrorMode === 'dare' ? 'THAT IS WHAT THEY DO' : 'THAT IS WHAT YOU DO TO THEM'}</small>`, 'r');
    if (m.bump > 3) {
      this.shake = Math.min(1.1, this.shake + m.bump / 25);
      this.view.burst((p.x + c.x) / 2, 1, (p.z + c.z) / 2, 10 + Math.floor(m.bump), new THREE.Color(3, 1.5, 0.5));
      if (this.hitCool <= 0) {
        this.hitCool = 0.25;
        this.sound.fx.clang();
      }
    }
    this.hitCool -= dt;
    for (const civ of this.civs)
      for (const car of [p, c])
        if (Math.hypot(civ.car.x - car.x, civ.car.z - car.z) < 4) {
          if (!civ.loose) civ.loose = 6;
          collideCars(car, civ.car);
        }
    if (this.slip > 4.2 && speed(p) > 6) {
      this.puffT -= dt;
      if (this.puffT <= 0) {
        this.puffT = 0.04;
        this.view.puff(p.x - Math.sin(p.a) * 1.8, p.z - Math.cos(p.a) * 1.8, Math.min(1.6, this.slip / 8));
      }
    }
    (el.querySelector('.mb u') as HTMLElement).style.width = `${m.grip * 100}%`;
    const left = (1 - m.grip) * m.hold;
    (el.querySelector('.mg') as HTMLElement).textContent = m.grip > 0.03 ? `HOLD IT · ${left.toFixed(1)}` : 'STAY ON ITS BUMPER TO STOP IT';
    if (m.end) this.endMirror();
  }
  private mirrorBot: Cop | null = null;

  private endMirror() {
    const m = this.mirror!;
    const { plan, block, end } = m;
    const c = m.twin.car;
    const e = EXIT_NAMES[plan.exit];
    const caught = end !== 'escaped';
    const order = exitOrder(m.bank.x, m.bank.z);
    const pay = end === 'roadblock' || (caught && block === plan.exit) ? MIRROR_PAY.roadblock : caught ? MIRROR_PAY.rammed : 0;
    this.hud.querySelector('.h-mir')!.className = 'h-mir';
    this.objective('');
    this.view.letterbox = 1;
    this.boosting = false;
    this.keys.clear();
    const mode = this.mirrorMode;
    const friend = mode === 'dare';
    this.slam(
      end === 'roadblock'
        ? `${friend ? 'YOU KNEW THEM' : 'YOU KNEW YOURSELF'}<small>IT RAN STRAIGHT INTO YOUR ROADBLOCK</small>`
        : caught
          ? `${friend ? 'YOU CAUGHT THEM' : 'YOU CAUGHT YOURSELF'}<small>THE TWIN IS IN CUSTODY</small>`
          : `${friend ? 'THEY GOT AWAY' : 'YOU GOT AWAY'}<small>${friend ? '' : 'FROM YOU · '}BY THE ${e}</small>`,
      caught ? 'g' : 'r',
    );
    if (caught) {
      this.shake = 1.2;
      this.view.burst(c.x, 1.2, c.z, 70, new THREE.Color(3, 1.6, 0.4), 1.4);
      this.view.ring(c.x, c.z, 0xffc870, 16);
      this.sound.fx.boom();
    } else this.sound.fx.glitch();
    // it only says it lost a habit when it really did
    if (!caught && !friend) this.radio(RADIO.mirrorOut);
    else if (mode === 'night') this.radio(RADIO.mirrorCaught);
    const before = Math.round(plan.odds[plan.exit]! * 100);
    let after = before;
    if (caught) {
      // only the real night changes your file
      if (mode === 'night') {
        arrestHabit(this.mem, plan.exit, order);
        after = Math.round(predict(this.mem, order)[plan.exit]! * 100);
        this.r.score += pay;
        this.persist();
      }
    }
    const was = this.streakSave.best;
    if (mode === 'streak') {
      this.streak.blocks.push(block);
      if (caught) this.streak.n++;
      if (this.streak.n > was) {
        this.streakSave.best = this.streak.n;
        const all = earned(this.streak.n);
        // new paint goes straight on the car
        if (all.length > earned(was).length) this.streakSave.paint = all.length - 1;
        save(STREAK_KEY, this.streakSave);
      }
    }
    const won = earned(this.streakSave.best).length > earned(was).length ? PAINTS[this.streakSave.paint]! : null;
    const d = friend ? this.dare : null;
    if (d) {
      d.round++;
      if (block === plan.exit) d.read++;
      if (caught) d.caught++;
    }
    const bars = EXITS.map((x) => {
      const q = Math.round(plan.odds[x.id]! * 100);
      return `<div class="bar"><span>${x.name}</span><i><u style="width:${q}%"></u></i><b>${q}%</b><em>${[x.id === plan.exit && 'IT RAN HERE', x.id === plan.fake && 'IT FAKED HERE', x.id === block && 'YOUR ROADBLOCK'].filter(Boolean).join(' · ')}</em></div>`;
    }).join('');
    const round = m;
    const why = `<b>WHY IT DROVE THAT WAY</b> ${friend ? `The AI's file on them: ${EXITS.map((x) => `${x.name} ${d!.mem.tally[x.id]}`).join(', ')}.` : `${plan.idea}. ${plan.evidence}`}${plan.fake !== -1 ? ` It also faked the ${EXIT_NAMES[plan.fake]} first, because ${friend ? 'they' : 'you'} fake.` : ''}${mode === 'streak' && this.streak.blocks.length > READS_FROM ? ' It also leaned away from your last roadblocks.' : ''}`;
    this.later(mode === 'night' ? 2.2 : 1.4, () => {
      if (this.phase !== 'mirror' || this.mirror !== round) return;
      if (won) this.view.setPaint(won.color);
      const n = this.streak.n;
      const np = nextPaint(this.streakSave.best);
      const last = !!d && d.round >= DARE_ROUNDS;
      const title = last
        ? ['YOU DO NOT KNOW THEM', 'YOU HALF KNOW THEM', 'YOU KNOW THEM WELL', 'YOU ARE THEM'][d.read]!
        : mode === 'streak'
          ? caught ? `STREAK ${n}` : `THE STREAK ENDS AT ${n}`
          : friend
            ? block === plan.exit ? 'YOU READ THEM' : caught ? 'CAUGHT BY HAND' : 'THEY GOT AWAY'
            : block === plan.exit ? 'YOU KNOW YOURSELF' : caught ? 'YOU CAUGHT YOURSELF' : 'IT KNOWS YOU BETTER';
      const row = last
        ? `<span>PREDICTED <b>${d.read} OF ${DARE_ROUNDS}</b></span><span>CAUGHT <b>${d.caught} OF ${DARE_ROUNDS}</b></span>`
        : `<span>CHASED <b>${Math.round(m.t)}s</b></span>${
            friend
              ? `<span>PREDICTED <b>${d!.read} OF ${d!.round}</b></span>`
              : mode === 'streak'
                ? `<span>${caught ? (block === plan.exit ? 'PREDICTED YOURSELF' : 'STOPPED IT BY HAND') : 'BEST STREAK'} ${caught ? '' : `<b>${this.streakSave.best}</b>`}</span>${this.streakSave.best > was ? '<span class="hot">NEW BEST <b>★</b></span>' : ''}`
                : !caught
                  ? '<span class="cold">TWIN ESCAPED <b>YOUR FILE STAYS</b></span>'
                  : `<span class="hot">${pay === MIRROR_PAY.roadblock ? 'PREDICTED YOURSELF' : 'STOPPED IT BY HAND'} <b>+${money(pay)}</b></span>`
          }`;
      const note =
        mode === 'streak'
          ? won
            ? `<div class="ctip"><b>${won.name} PAINT EARNED</b>It is on your car now. Change it on the title screen.</div>`
            : np
              ? `<div class="ctip"><b>NEXT PAINT · ${np.name}</b>A streak of ${np.need}${caught ? `: ${np.need - n} more in a row.` : '.'}</div>`
              : ''
          : friend
            ? ''
            : caught
              ? `<div class="ctip"><b>YOU ARRESTED YOUR ${e} HABIT</b>Its odds on you taking the ${e} from there: ${before}% → ${after}%. The next bank is a good time to use it again.</div>`
              : `<div class="ctip"><b>THAT HABIT IS STILL IN YOUR FILE</b>The police give you a ${before}% chance of taking the ${e} from there. Do something else.</div>`;
      const next = last ? 'ENTER · PLAY YOUR OWN NIGHT' : friend ? `ENTER · ROUND ${d!.round + 1}` : mode === 'streak' ? (caught ? 'ENTER · NEXT TWIN, FASTER' : 'ENTER · GO AGAIN') : `ENTER · BANK ${this.r.job} OF ${JOBS}`;
      this.panel.innerHTML = `<div class="hjob mirr"><div class="ak">${friend ? `THEIR TWIN · ROUND ${d!.round} OF ${DARE_ROUNDS}` : mode === 'streak' ? 'CATCH YOURSELF' : 'THE MIRROR'}</div>
        <div class="mres ${(last ? d!.read > 1 : caught) ? 'win' : ''}">${title}</div>
        <div class="mline">${mirrorLine(end, plan, block, friend)}</div>
        <div class="row">${row}</div>
        <div class="learned"><div class="lh">WHERE ITS FILE SAID ${friend ? 'THEY' : 'YOU'} WOULD RUN</div>${bars}
        <div class="lf">${why}</div></div>
        ${note}
        <div class="gos"><button class="go" data-key="Enter">${next}</button>${last ? '<button class="go sec" data-act="result">COPY RESULT</button>' : ''}${mode !== 'night' && !last ? '<button class="go sec" data-key="KeyT">TITLE <kbd>T</kbd></button>' : ''}${!friend && (!caught || mode === 'night') ? '<button class="go sec" data-act="dare">DARE A FRIEND TO CATCH YOU</button>' : ''}</div></div>`;
      const res = this.panel.querySelector<HTMLElement>('[data-act="result"]');
      if (res) res.onclick = () => void this.copyText(res, `I hunted your twin. I predicted you ${d!.read} of ${DARE_ROUNDS} times and caught you ${d!.caught} of ${DARE_ROUNDS}. ${location.origin}${location.pathname}`);
      this.panel.classList.add('show');
      this.focusPanel();
      this.sound.silence();
      const go = (k: KeyboardEvent) => {
        if (this.panelKey !== go) return;
        const quit = k.code === 'KeyT' && mode !== 'night';
        if (!quit && k.code !== 'Enter' && k.code !== 'Space') return;
        this.panelKey = null;
        this.panel.classList.remove('show');
        if (friend && (quit || last)) this.endDare();
        else if (quit) this.quitToTitle();
        else if (friend) this.startMirror('dare');
        else if (mode === 'streak') caught ? this.startMirror('streak') : this.startStreak();
        else {
          this.clearMirror();
          this.startJob();
        }
      };
      this.panelKey = go;
      if (this.auto) setTimeout(() => go(new KeyboardEvent('keydown', { code: 'Enter' })), 1500);
    });
  }

  /** Give you your own car back. Safe to call when no round is on. */
  private clearMirror() {
    if (!this.mirror) return;
    const p = this.mirror.me;
    this.mirror = this.mirrorBot = null;
    this.mirrorPick = false;
    this.player = makeCar(p.x, p.z, p.a, BASE_SPEED, BASE_ACCEL);
    this.player.hp = this.homeHp;
    this.view.setMirror(false);
    this.view.setRoadblocks([]);
    this.hud.classList.remove('mirror', 'mpick', 'free');
    this.hud.querySelector('.h-mir')!.className = 'h-mir';
    this.barriers = [];
  }

  private updateTraffic(dt: number) {
    const p = this.player;
    this.civs.forEach((c, i) => {
      if (c.loose > 0) {
        c.loose -= dt;
        stepCar(c.car, { throttle: 0, brake: 0.6, steer: 0, handbrake: false }, dt);
        collideBoxes(c.car, this.solid);
        c.sx = c.car.x;
        c.sz = c.car.z;
        c.sa = c.car.a;
        if (c.loose <= 0) this.civs[i] = spawnCiv(this.rng, p, 140, c.color);
      } else {
        driveCiv(c, dt, this.rng);
      }
      const m = this.view.civMesh(i, c.color);
      m.group.visible = true;
      this.view.placeCar(m, c.sx, c.sz, c.sa, c.loose > 0 ? speed(c.car) : c.speed);
    });
  }

  private spotBarrier(b: { exit: Exit; seen: boolean }) {
    b.seen = true;
    this.slam(`ROADBLOCK<small>${EXIT_NAMES[b.exit]} IS BLOCKED · HIT IT FAST OR TURN AWAY</small>`, 'r');
    this.sound.fx.read();
  }

  /**
   * Pack tactics. From two stars the nearest car that can see you goes for a
   * PIT on your rear corner. From three stars a second car races to the
   * crossing two blocks ahead of you and waits there across the road.
   * Hidden or ghosted, nobody is given a tactic.
   */
  private updateTactics(dt: number) {
    const p = this.player;
    this.pitCool -= dt;
    this.graceT -= dt;
    const warned = this.pitWarn;
    this.pitWarn = 0;
    const ps = speed(p);
    const live = this.cops.filter((c) => c.wrecked <= 0 && !c.parked);
    if (ps > 8) {
      const fx = p.vx / ps;
      const fz = p.vz / ps;
      for (const c of live) {
        if (c.role !== 'pit') continue;
        const dx = c.car.x - p.x;
        const dz = c.car.z - p.z;
        const along = dx * fx + dz * fz;
        const lat = dx * fz - dz * fx;
        if (along < 1 && along > -9 && Math.abs(lat) > 0.8 && Math.abs(lat) < 6) this.pitWarn = lat > 0 ? 1 : -1;
      }
    }
    this.pitHold = this.pitWarn !== 0 && this.pitWarn === warned ? this.pitHold + dt : 0;
    if (this.pitWarn !== 0 && !this.pitTaught && this.lostT === 0) {
      this.pitTaught = true;
      this.slowT = 0.5;
      this.slam(`PIT INCOMING ${this.pitWarn > 0 ? '▶' : '◀'}<small>A CAR IS LINING UP ON YOUR REAR CORNER · BRAKE HARD OR SWERVE AWAY</small>`, 'r');
    }
    this.tacT -= dt;
    if (this.tacT > 0) return;
    this.tacT = 0.4;
    const hidden = this.lostT > this.mods.sightLost || this.ghostT > 0;
    for (const c of live) {
      if (c.role === 'pit') c.role = 'chase';
      if (c.role !== 'cut') continue;
      const g = c.goal;
      const ahead = g && ps > 6 && ((g.x - p.x) * p.vx + (g.z - p.z) * p.vz) / ps > 12;
      if (!g || hidden || !ahead) {
        c.role = 'chase';
        if (!this.searching.has(c.id)) c.goal = null;
      }
    }
    if (hidden) return;
    const dist = (c: Cop) => Math.hypot(c.car.x - p.x, c.car.z - p.z);
    const chasers = live.filter((c) => !c.goal).sort((a, b) => dist(a) - dist(b));
    const lead = chasers[0];
    if (this.stars >= 2 && this.pitCool <= 0 && lead && dist(lead) < 30) lead.role = 'pit';
    if (this.stars >= 3 && ps > 12 && chasers.length >= 3 && !live.some((c) => c.role === 'cut')) {
      const xAxis = Math.abs(p.vx) > Math.abs(p.vz);
      const [i, j] = nodeOf(p.x, p.z);
      const ni = xAxis ? i + 2 * Math.sign(p.vx) : i;
      const nj = xAxis ? j : j + 2 * Math.sign(p.vz);
      if (ni < 0 || nj < 0 || ni > G || nj > G) return;
      const gx = ni * S;
      const gz = nj * S;
      const mine = Math.hypot(gx - p.x, gz - p.z);
      let best: Cop | null = null;
      let bd = mine * 1.25;
      for (const c of chasers.slice(1)) {
        const d = Math.hypot(gx - c.car.x, gz - c.car.z);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      if (best) {
        best.role = 'cut';
        best.goal = { x: gx, z: gz };
        this.slam('CUT-OFF AHEAD<small>A UNIT IS RACING TO THE NEXT CROSSING</small>', 'r', true);
      }
    }
  }

  private updateCops(dt: number) {
    const p = this.player;
    let nearest = Infinity;
    if (this.crowd && !this.crowd.wanted) {
      // they are after another you: no tactics on this one
      this.pitWarn = 0;
      for (const cop of this.cops) cop.role = 'chase';
    } else this.updateTactics(dt);
    for (const cop of this.cops) {
      const c = cop.car;
      if (cop.wrecked > 0) {
        cop.wrecked -= dt;
        stepCar(c, { throttle: 0, brake: 1, steer: 0, handbrake: false }, dt);
        if (Math.random() < dt * 20) this.view.puff(c.x, c.z, 1.2);
        if (cop.wrecked <= 0) {
          const fresh = this.spawnCop(c.maxSpeed, 120, 230);
          Object.assign(cop, { car: fresh.car, wp: fresh.wp, prev: fresh.prev, goal: null, wrecked: 0, stuck: 0, reverse: 0, role: 'chase' });
          this.view.copMesh(this.cops.indexOf(cop)).dmg?.reset();
          this.cops.pop();
        }
        continue;
      }
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      // near you, a car is never faster than yours: you can always win a straight on skill
      // (far behind, they get a catch-up so the chase does not die)
      c.maxSpeed = d > 140 ? Math.min(52, (cop.goal ? 44 : 39 + this.stars * 1.6) + 5) : Math.min(BASE_SPEED - 1.5, cop.goal ? 44 : 39 + this.stars * 1.6);
      const k = this.known;
      if (this.searching.has(cop.id) && this.lostT <= this.mods.sightLost) {
        // you were spotted: every searcher drops its exit and comes for you
        this.searching.delete(cop.id);
        cop.goal = null;
      }
      if (!cop.goal && this.lostT > this.mods.sightLost && Math.hypot(k.x - c.x, k.z - c.z) < 16) {
        // reached where you were last seen and you are not there: guess an exit and go there
        cop.goal = this.searchGoal();
        this.searching.add(cop.id);
      }
      const drive = copDrive(cop, k.x, k.z, k.vx, k.vz, dt);
      stepCar(c, drive, dt);
      const hit = collideBoxes(c, this.solid);
      if (hit && hit.speed > 8) this.view.dent(this.view.copMesh(this.cops.indexOf(cop)), hit.nx, hit.nz, (hit.speed - 8) / 24);
      if (hit && hit.speed > 13) {
        c.hp -= (hit.speed - 13) * 3.2;
        this.view.burst(hit.x, 1, hit.z, 10, new THREE.Color(3, 1.8, 0.6));
      }
      for (const civ of this.civs) {
        if (Math.hypot(civ.car.x - c.x, civ.car.z - c.z) < 4) {
          if (!civ.loose) civ.loose = 6;
          const rr = collideCars(c, civ.car);
          if (rr > 4) this.dentPair(this.view.copMesh(this.cops.indexOf(cop)), c, civ.car, (rr - 4) / 26, this.view.civMesh(this.civs.indexOf(civ), civ.color), (rr - 4) / 20);
          if (rr > 8) c.hp -= (rr - 8) * 1.4;
        }
      }
      const rel = this.ghostT > 0 ? 0 : collideCars(p, c);
      if (rel > 3) this.dentPair(this.view.player, p, c, (rel - 3) / 26, this.view.copMesh(this.cops.indexOf(cop)), (rel - 3) / 20);
      if (rel > 1.5 && cop.role === 'pit' && this.pitCool <= 0 && this.pitHold >= PIT_TELL && speed(p) > 14) {
        // a clean hit on your rear corner turns you round
        const fx = Math.sin(p.a);
        const fz = Math.cos(p.a);
        const along = (c.x - p.x) * fx + (c.z - p.z) * fz;
        const lat = (c.x - p.x) * fz - (c.z - p.z) * fx;
        if (along < 0.6 && Math.abs(lat) > 0.6) {
          p.spin = -Math.sign(lat) * (3.4 + this.stars * 0.35);
          this.pitCool = 7;
          cop.role = 'chase';
          this.r.pits++;
          this.breakChain();
          this.graceT = PIT_GRACE;
          this.pitAt = this.chaseT;
          this.shake = Math.min(1.4, this.shake + 0.7);
          this.slam('PIT!<small>THEY SPUN YOU · DON\'T LET A CAR SIT ON YOUR REAR CORNER</small>', 'r');
        }
      }
      if (rel > 4) {
        p.hp -= Math.max(0, rel - 6) * 0.7 * this.mods.armor;
        this.r.hurt.cop += Math.max(0, rel - 6) * 0.7;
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
        // written off: the front folds in
        this.view.dent(this.view.copMesh(this.cops.indexOf(cop)), -Math.sin(c.a), -Math.cos(c.a), 1);
        this.r.copsDown++;
        this.gainNitro(0.3);
        this.stunt(1000, 'COP DOWN', 'b', false);
        this.radio(RADIO.copDown, true);
        this.view.burst(c.x, 1.5, c.z, 50, new THREE.Color(1.5, 1.2, 3), 1.2);
        this.sound.fx.boom();
        this.slowT = 0.35;
      }
      if (d < nearest) nearest = d;
      const cool = this.nearCool.get(cop.id) ?? 0;
      if (cool <= 0 && d < 4.6 && rel === 0 && speed(p) > 26) {
        this.nearCool.set(cop.id, 2.5);
        this.r.nearMisses++;
        this.gainNitro(0.15);
        this.stunt(250, 'NEAR MISS', 'c');
        this.view.burst(p.x, 1, p.z, 30, new THREE.Color(0.8, 1.2, 3), 0.9);
        this.sound.fx.success(Math.min(5, this.r.nearMisses));
      }
    }
    for (let i = 0; i < this.cops.length; i++) for (let j = i + 1; j < this.cops.length; j++) collideCars(this.cops[i]!.car, this.cops[j]!.car);

    const close = this.cops.some((c) => c.wrecked <= 0 && Math.hypot(c.car.x - p.x, c.car.z - p.z) < 6.5);
    if (close && (!this.crowd || this.crowd.wanted) && speed(p) < 5 && this.ghostT <= 0 && this.graceT <= 0) this.bust += dt;
    else this.bust = Math.max(0, this.bust - dt * 1.5);
    if (this.bust >= BUST_TIME) {
      const boxed = this.cops.filter((c) => c.wrecked <= 0 && Math.hypot(c.car.x - p.x, c.car.z - p.z) < 8).length >= 2;
      this.cause = this.chaseT - this.pitAt < 6 ? 'pit' : this.chaseT - this.wallAt < 3 ? 'wall' : boxed ? 'boxed' : 'stopped';
      this.end('BUSTED');
    }
    this.copDist = nearest;
    this.sound.fx.setDanger(p.hp < 35 || this.bust > 0.5);
  }

  /**
   * Who can see you? Any police car with a clear line to you within 120 m, any
   * car within 16 m, or the helicopter beam on you. GHOST hides you. Out of
   * sight, the police only know your last position and heading.
   */
  private updateVision(dt: number) {
    const p = this.player;
    let seen = this.chaseT < 4; // the alarm gives you away at first
    if (this.ghostT <= 0 && !seen) {
      for (const cop of this.cops) {
        if (cop.wrecked > 0) continue;
        const d = Math.hypot(cop.car.x - p.x, cop.car.z - p.z);
        if (d < 16 || (d < 120 && lineClear(cop.car.x, cop.car.z, p.x, p.z, 0.5))) {
          seen = true;
          break;
        }
      }
      if (!seen && this.heliAim.on && Math.hypot(this.heliAim.x - p.x, this.heliAim.z - p.z) < 10) seen = true;
    }
    const was = this.lostT;
    if (seen) {
      if (was > this.mods.sightLost) {
        this.slam('SPOTTED<small>THEY HAVE YOU AGAIN</small>', 'r', true);
        this.radio(RADIO.spotted, true);
        this.sound.fx.glitch();
      }
      this.lostT = 0;
      this.known = { x: p.x, z: p.z, vx: p.vx, vz: p.vz };
      return;
    }
    this.lostT += dt;
    // for a moment they assume you kept going the same way
    if (this.lostT < 1.5) {
      this.known.x += this.known.vx * dt;
      this.known.z += this.known.vz * dt;
    }
    if (was <= this.mods.sightLost && this.lostT > this.mods.sightLost) {
      this.slam('OUT OF SIGHT<small>THEY ARE GUESSING NOW</small>', 'c', true);
      this.radio(RADIO.lostVisual, true);
    }
    if (was <= GONE && this.lostT > GONE) {
      // lost you: a star off, and every chasing unit spreads to the exits the AI predicts
      this.heatT = Math.max(0, this.heatT - STAR_EVERY);
      const top = this.live.indexOf(Math.max(...this.live)) as Exit;
      this.slam(`THEY LOST YOU<small>HEAT DOWN · UNITS SPREADING TO THE EXITS THEY PREDICT</small>`, 'g');
      this.radio(RADIO.gone[top]!);
      this.sound.fx.success(3);
      this.hudJob();
      for (const cop of this.cops) {
        if (cop.goal || cop.wrecked > 0) continue;
        cop.goal = this.searchGoal();
        this.searching.add(cop.id);
      }
    }
  }

  /** A search spot at an exit, picked by the AI's own read (likelier exits get more cars). */
  private searchGoal(): { x: number; z: number } {
    let r = this.rng() * this.live.reduce((a, b) => a + b, 0);
    let e: Exit = 0;
    for (let i = 0; i < 4; i++) {
      r -= this.live[i]!;
      if (r <= 0) {
        e = i as Exit;
        break;
      }
    }
    const x = EXITS[e]!;
    // wait a block inside the gate, where they can see the road out
    return { x: x.gx - x.ox * S * 0.5, z: x.gz - x.oz * S * 0.5 };
  }

  /** Live read: the police mind decides (mind.ts); here its decisions become slams, radio and cars. */
  private gainNitro(x: number) {
    this.nitro = Math.min(1, this.nitro + x * this.mods.nitro);
  }

  private updateDispatch(dt: number) {
    const p = this.player;
    // they can only read what they can see: out of sight, the read is of your last known move
    const sight = this.lostT > this.mods.sightLost ? this.known : { x: p.x, z: p.z, vx: p.vx, vz: p.vz };
    const events = this.mind.update(dt, sight, this.chaseT, this.stars >= 3 ? 2 : 1, p);
    const log = this.r.log[this.r.log.length - 1]!;
    this.rec.sample(this.chaseT, p.x, p.z, this.live, this.lostT <= this.mods.sightLost);
    for (const ev of events) {
      this.rec.mark(this.chaseT, ev.kind === 'callBluff' ? 'bluff' : ev.kind, ev.kind === 'callBluff' ? ev.looked : ev.exit);
      if (ev.kind === 'callBluff') {
        log.bluff = true;
        this.radio(RADIO.readBluff[ev.looked]!);
        this.slam(`IT CALLS YOUR BLUFF<small>IT THINKS THE ${EXIT_NAMES[ev.looked]} IS A FAKE · ${Math.round(bluffRate(this.mods.blindBluff ? emptyMemory() : this.mem) * 100)}% OF YOUR RUNS ARE · IT IS WATCHING THE ${EXIT_NAMES[ev.watch]}</small>`, 'r');
      } else if (ev.kind === 'bit') {
        // the payoff of the fake: their car is committed to the wrong exit
        this.slowT = 0.6;
        this.shake = 0.6;
        this.gainNitro(0.35);
        this.slam(`THEY BIT<small>THEIR CAR IS RACING TO THE ${EXIT_NAMES[ev.exit]} · GO!</small>`, 'g');
        this.radio(RADIO.bit[ev.exit]!);
        this.sound.fx.success(5);
      } else {
        const e = EXITS[ev.exit]!;
        log.sent.push(ev.exit);
        const from = { x: e.ox !== 0 ? e.gx : e.gx + (e.gx > SIZE / 2 ? -2 * S : 2 * S), z: e.oz !== 0 ? e.gz : e.gz + (e.gz > SIZE / 2 ? -2 * S : 2 * S) };
        this.spawnCop(46, 0, 0, from, { x: e.gx + e.ox * 8, z: e.gz + e.oz * 8 });
        if (!ev.bluff) this.radio(RADIO.sent[ev.exit]!);
        this.sound.fx.glitch();
      }
    }
  }

  private updateHeli(dt: number) {
    const tw = this.phase === 'mirror' && !this.mirrorPick ? this.mirror : null;
    const on = !!tw || (this.phase === 'chase' && this.stars >= 2);
    const p = this.player;
    const lag = 0.25;
    let ax = p.x - p.vx * lag;
    let az = p.z - p.vz * lag;
    if (tw) {
      // tonight the helicopter is yours: it holds its light on the twin
      ax = tw.twin.car.x;
      az = tw.twin.car.z;
    } else if (this.crowd) {
      // the light is on whoever they believe is real, and on you when they test you
      const you = !!this.crowd.light;
      ax = you ? p.x : this.known.x;
      az = you ? p.z : this.known.z;
    } else if (this.lostT > this.mods.sightLost) {
      // searching: the beam hunts up the road from where you were last seen toward
      // the exit the AI now believes in, sweeping side to side. Its guess is visible
      // in the world, so you can watch it commit and slip out another way.
      const t = this.chaseT;
      const lost = this.lostT - this.mods.sightLost;
      const top = this.live.indexOf(Math.max(...this.live));
      const g = EXITS[top]!;
      const u = Math.min(0.85, lost * 0.07);
      const cx = this.known.x + (g.gx - this.known.x) * u;
      const cz = this.known.z + (g.gz - this.known.z) * u;
      const dx = g.gx - this.known.x, dz = g.gz - this.known.z;
      const len = Math.hypot(dx, dz) || 1;
      const r = Math.min(30, 8 + lost * 3);
      const sw = Math.sin(t * 1.3) * r;
      ax = cx + (-dz / len) * sw + Math.cos(t * 0.7) * 4;
      az = cz + (dx / len) * sw + Math.sin(t * 0.9) * 4;
    }
    this.heliAim.x += (ax - this.heliAim.x) * Math.min(1, dt * 3);
    this.heliAim.z += (az - this.heliAim.z) * Math.min(1, dt * 3);
    this.heliAim.on = on;
    this.view.setHeli(on, this.heliAim.x - 18, this.heliAim.z - 10, this.heliAim.x, this.heliAim.z, dt);
    this.sound.layers(on ? 0.7 : 0, this.boosting && (this.phase === 'chase' || this.phase === 'drive'));
  }

  private escape(exit: Exit) {
    if (this.phase !== 'chase') return;
    const r = this.r;
    const log = r.log[r.log.length - 1]!;
    log.exit = exit;
    const pay = escapePay({ exit, prior: this.prior, getaways: this.mem.getaways, sent: this.sent, bait: this.mods.bait, called: this.called, bag: r.bag });
    const { outsmart, baited, calledIt } = pay;
    if (outsmart) r.outsmarted++;
    if (baited) r.baited++;
    const call = this.called;
    this.called = -1;
    this.callOpen = false;
    this.showCall();
    // check the sealed plan: hash the plan text again and compare with the proof shown before you moved
    const sealed = { ...this.seal, ok: false };
    if (sealed.hash) void sha(sealed.text).then((h) => (sealed.ok = h === sealed.hash));
    const payout = pay.payout;
    const bag = r.bag;
    const hpNow = Math.max(0, Math.round(this.player.hp));
    const hpNext = Math.min(100, hpNow + this.mods.repair);
    r.bag = 0;
    r.score += payout;
    learn(this.mem, this.order, exit);
    this.saveRoute(exit);
    const doubleBluff = this.bluffCall && exit === this.looked;
    log.bluff = this.bluffCall;
    // tonight's orders: anything this escape just finished pays now
    const before = [...r.facts];
    r.facts.push({ exit, prior: this.prior[exit]!, baited, calledIt, bluffCalled: this.bluffCall, doubleBluff, chaseT: this.chaseT, hp: hpNow });
    const finished = newlyDone(r.orders, before, r.facts);
    const bonus = finished.reduce((a, o) => a + o.reward, 0);
    r.score += bonus;
    if (finished.length) {
      setTimeout(() => finished.forEach((o, i) => setTimeout(() => this.feed(`ORDER DONE<small>${o.text.toUpperCase()} · +${money(o.reward)}</small>`, 'g'), i * 900)), 600);
      this.announce(`Order done: ${finished.map((o) => o.text).join(', ')}. Plus ${money(bonus)}.`);
    }
    if (this.looked !== -1) learnFeint(this.mem, this.looked, exit);
    this.persist();
    this.phase = 'escaped';
    this.slowT = 1.2;
    this.view.letterbox = 1;
    this.sound.fx.success(5);
    setTimeout(() => this.sound.fx.wave(), 250);
    this.objective('');
    this.view.setGhost(false);
    this.ghostT = 0;
    const bars = EXITS.map((e) => {
      const pct = Math.round(this.prior[e.id]! * 100);
      const tags = [this.blocked.includes(e.id) ? '<em class="t-blk">ROADBLOCK</em>' : '', this.sent.includes(e.id) ? '<em class="t-unit">CAR SENT</em>' : '', e.id === call ? '<em class="t-call">YOUR CALL</em>' : '', e.id === exit ? '<em class="t-you">YOU</em>' : ''].join('');
      return `<div class="bar ${e.id === exit ? 'you' : ''}"><span>${e.name}</span><i><u style="width:${Math.max(2, pct)}%"></u></i><b>${pct}%</b><div class="tags">${tags}</div></div>`;
    }).join('');
    this.radio(doubleBluff ? RADIO.escDoubleBluff : baited ? RADIO.escBaited : outsmart ? RADIO.escSurprise : this.prior[exit]! >= 0.4 ? RADIO.escPredicted : RADIO.escGeneric);
    const said = this.prior.indexOf(Math.max(...this.prior)) as Exit;
    // the final position, so the route ends at the gate
    this.rec.sample(this.chaseT + 1, this.player.x, this.player.z, this.live, true);
    const read = summary(this.rec.samples, exit);
    this.slamBig = 0;
    if (this.prior[said]! < CONFIDENT && said !== exit) this.slam(`IT WAS GUESSING<small>NOW IT HAS ONE MORE GETAWAY IN YOUR FILE · THE ${EXIT_NAMES[exit]}</small>`, 'g');
    else if (said !== exit) this.slam(`PREDICTION FAILED<small>IT SAID THE ${EXIT_NAMES[said]} · YOU TOOK THE ${EXIT_NAMES[exit]}</small>`, 'g');
    else if (baited) this.slam(`IT READ YOU · ITS CAR DID NOT<small>IT SAID THE ${EXIT_NAMES[exit]} · BUT IT SENT THE CAR TO THE ${this.sent.map((e) => EXIT_NAMES[e]).join(' + ')}</small>`, 'g');
    else this.slam(`IT SAW YOU COMING<small>IT CALLED THE ${EXIT_NAMES[exit]} · YOU GOT THROUGH ANYWAY</small>`, 'g');
    const verdict = doubleBluff
      ? `It bet you were faking the ${EXIT_NAMES[exit]}. You went straight through. Double bluff.`
      : calledIt && this.prior[exit]! < 0.3
      ? `You called the ${EXIT_NAMES[exit]}, and they never saw it coming.`
      : baited
      ? `They sent a car to the ${this.sent.map((e) => EXIT_NAMES[e]).join(' and ')}. You went the other way.`
      : outsmart
        ? 'They gave that exit under 20%. Total surprise.'
        : this.prior[exit]! >= 0.4
          ? "They saw that coming. They'll guess it even harder next time."
          : "One more escape in their file. They're learning you.";
    // THE CREW: hire one of three for the rest of the night (not after the last bank)
    this.offered = r.job < JOBS ? offer(this.crew, this.rng) : [];
    const cards = this.offered.length
      ? `<div class="crew"><div class="lh">HIRE ONE FOR THE REST OF THE NIGHT · THEN BANK ${r.job + 1} OF ${JOBS}</div><div class="cards">${this.offered
          .map((c, i) => `<button class="go hire${c.ai ? ' ai' : ''}" data-key="Digit${i + 1}" data-pick="${i}" aria-label="Hire ${c.name}, ${c.role}: ${c.does}${c.ai ? ' Works on the AI.' : ''} Key ${i + 1}."><kbd>${i + 1}</kbd><b>${c.name}</b><small>${c.role}</small><span>${c.does}</span>${c.ai ? '<em>WORKS ON THE AI</em>' : ''}</button>`)
          .join('')}</div></div>`
      : '';
    setTimeout(() => {
      this.panel.innerHTML = `<div class="hjob${cards ? ' hiring' : ''}"><div class="ak">JOB ${pad2(r.job)} · ESCAPED BY THE ${EXIT_NAMES[exit]}</div>
        <div class="score">${money(payout + bonus)}</div>
        <div class="row"><span>BAG <b>${money(bag)}</b></span><span>CHASED <b>${Math.round(this.chaseT)}s</b></span><span>MANHUNT <b>${ROMAN[this.stars]}</b></span>${outsmart ? '<span class="hot">SURPRISE EXIT <b>×1.5</b></span>' : ''}${baited ? `<span class="hot">FAKED THEM OUT <b>×${this.mods.bait}</b></span>` : ''}${calledIt ? `<span class="hot">CALLED IT <b>×${callMult(this.prior[exit]!)}</b></span>` : call !== -1 ? `<span class="cold">BET LOST · YOU CALLED THE ${EXIT_NAMES[call]} <b>×${MISS_X}</b></span>` : ''}${finished.map((o) => `<span class="hot">ORDER DONE <b>+${money(o.reward)}</b></span>`).join('')}</div>
        ${r.job < JOBS ? `<div class="garage">GARAGE · CAR <b>${hpNow}%</b> → <b>${hpNext}%</b>${hpNext < 60 ? ' · <em>DRIVE CAREFULLY: DAMAGE CARRIES OVER</em>' : ''}</div>` : ''}
        <div class="learned"><div class="lcols"><div><div class="lh">WHERE IT THOUGHT YOU'D GO</div>${bars}</div><div class="rp"><div class="lh">HOW IT READ THIS CHASE</div><canvas class="rpc" role="img" aria-label="${summaryLine(read, exit)}"></canvas></div></div>
        <div class="lf">${verdict}</div><div class="rps">${summaryLine(read, exit)}</div>${r.job < JOBS && counterTip(this.mem) ? `<div class="ctip"><b>TO BEAT IT NEXT BANK</b>${counterTip(this.mem)}</div>` : ''}
        ${sealed.hash ? `<div class="sealv">${sealed.ok ? '✓ PLAN CHECKED' : 'PLAN'} · locked before you moved · “${sealed.text.split('|').slice(0, 2).join(' · ')}” · SHA-256 ${sealed.hash.slice(0, 12)}…${sealed.ok ? ' matches' : ''}</div>` : ''}</div>
        ${cards || `<button class="go" data-key="Enter">${r.job >= JOBS ? 'ENTER · FINISH THE NIGHT' : `ENTER · BANK ${r.job + 1} OF ${JOBS}`}</button>`}</div>`;
      this.panel.classList.add('show');
      const rpc = this.panel.querySelector('.rpc') as HTMLCanvasElement | null;
      if (rpc) drawReplay(rpc, this.rec, exit, 430, 176);
      this.focusPanel();
      this.sound.silence();
      const go = (e: KeyboardEvent) => {
      if (this.panelKey !== go) return;
        const dk = /^(Digit|Numpad)([1-3])$/.exec(e.code);
        if (!dk && e.code !== 'Enter' && e.code !== 'Space') return;
        if (dk && !this.offered.length) return;
        if (this.offered.length) {
          // a number, a click on a card, or Enter on the card that has focus (else the first)
          const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-pick]');
          const i = dk ? Number(dk[2]) - 1 : focused ? Number(focused.dataset.pick) : 0;
          const c = this.offered[i];
          if (!c) return;
          this.crew.push(c.id);
          this.mods = mods(this.crew);
          this.offered = [];
          this.announce(`${c.name} hired. ${c.does}`);
        }
        this.panelKey = null;
        this.panel.classList.remove('show');
        if (r.job >= JOBS) {
          this.end('CLEAN');
          return;
        }
        r.job++;
        this.player.hp = Math.min(100, this.player.hp + this.mods.repair);
        this.view.player.dmg?.repair(0.45); // the garage knocks the worst of it out
        if (r.job === MIRROR_BANK && !this.mirrorDone && this.mem.getaways) this.startMirror('night');
        else this.startJob();
      };
      this.panelKey = go;
      if (this.auto) setTimeout(() => go(new KeyboardEvent('keydown', { code: 'Enter' })), 1500);
    }, 1500);
  }

  /** The replay of its mind for a chase that ended in a bust or a wreck (only if the chase lasted long enough to read). */
  private caughtReplay(): string {
    if (this.rec.samples.length < 10) return '';
    const line = caughtLine(this.rec.samples);
    return `<div class="learned caught"><div class="rp"><div class="lh">HOW IT READ THIS CHASE</div><canvas class="rpc" role="img" aria-label="${line}"></canvas></div><div class="rps">${line}</div></div>`;
  }

  private drawCaught() {
    const rpc = this.panel.querySelector('.rpc') as HTMLCanvasElement | null;
    if (rpc) drawReplay(rpc, this.rec, -1, 430, 176);
  }

  /** One line on what ended it and what to do next time. */
  private tip(why: 'BUSTED' | 'WRECKED'): string {
    const h = this.r.hurt;
    const all = h.wall + h.cop + h.civ + h.block || 1;
    const pct = (n: number) => Math.round((n / all) * 100);
    const tips: Record<string, string> = {
      pit: 'A police car spun you, then they boxed you in. When <b>PIT ◀ ▶</b> shows, brake hard or swerve away from that side.',
      wall: `You hit a wall and stopped next to them. Brake before a turn, then hold <b>${this.kl('drift')}</b> to slide round it.`,
      boxed: `Two cars pinned you. <b>${this.kl('ghost')}</b> (GHOST) drives straight through them, or reverse out with <b>${this.kl('down')}</b>.`,
      stopped: 'You slowed down beside a police car. Under 18 km/h with a car next to you, the bust bar fills. Keep moving.',
      walls: `${pct(h.wall)}% of your damage came from walls. Brake into turns and slide with <b>${this.kl('drift')}</b>.`,
      cops: `${pct(h.cop)}% of your damage came from ramming police. A full nitro bar + tap <b>${this.kl('nitro')}</b> wrecks them for free.`,
      traffic: `${pct(h.civ)}% of your damage came from traffic. Close calls pay cash; crashes don't.`,
      roadblocks: 'Each roadblock you smash costs 28% of your car and a fifth of the bag. The guess panel shows which exits are BLOCKED.',
    };
    return tips[this.cause] ?? (why === 'BUSTED' ? tips.stopped! : tips.walls!);
  }

  /** The first bust or wreck of the night: you lose the bag and a quarter of your cash, and retry the same bank. */
  private bailOut(why: 'BUSTED' | 'WRECKED') {
    const r = this.r;
    this.bail--;
    const lost = Math.round(r.bag);
    const fee = Math.round(r.score * 0.25);
    r.bag = 0;
    r.score -= fee;
    this.phase = 'over';
    this.slowT = 1.6;
    this.shake = 1.4;
    this.view.letterbox = 1;
    this.view.sat = 0.05;
    this.view.red = why === 'BUSTED' ? 0.25 : 0;
    this.view.strike(1.2);
    this.sound.fx.over();
    this.sound.silence();
    this.sound.fx.stop();
    this.slam(lost > 0 ? `${TITLE[why]}<small>${money(lost)} LOST</small>` : TITLE[why], 'r');
    this.radio(why === 'BUSTED' ? RADIO.busted : RADIO.wrecked);
    this.objective('');
    this.view.setGhost(false);
    this.ghostT = 0;
    this.called = -1;
    this.callOpen = false;
    this.showCall();
    const tip = this.tip(why);
    setTimeout(() => {
      this.panel.innerHTML = `<div class="aover bail"><div class="ak">${TITLE[why]} · ${KICKER[why]} · BANK ${r.job} OF ${JOBS}</div>${bigTitle(why === 'BUSTED' ? 'SECOND CHANCE' : 'SPARE CAR')}
        <div class="lost">${lost > 0 ? `BAG LOST · <b>${money(lost)}</b> · ` : ''}${fee > 0 ? `FEE · <b>${money(fee)}</b> (A QUARTER OF YOUR CASH)` : 'NO FEE: NOTHING BANKED YET'}</div>
        <div class="tip"><b>WHAT HAPPENED</b>${tip}</div>${this.caughtReplay()}
        <div class="small">That was your one bail-out tonight. Get caught again and the night is over.</div>
        <button class="go" data-key="Enter">ENTER · BANK ${r.job} · ANOTHER TRY</button></div>`;
      this.panel.classList.add('show');
      this.drawCaught();
      this.focusPanel();
      const go = (e: KeyboardEvent) => {
      if (this.panelKey !== go) return;
        if (e.code !== 'Enter' && e.code !== 'Space') return;
        this.panelKey = null;
        this.panel.classList.remove('show');
        this.view.sat = 0.72;
        this.view.red = 0;
        this.view.fade = 0;
        if (why === 'WRECKED') {
          this.player.hp = 70;
          this.view.player.dmg?.repair(0.6);
        }
        void this.sound.init().then(() => this.sound.fx.start(1));
        this.startJob();
      };
      this.panelKey = go;
      if (this.auto) setTimeout(() => go(new KeyboardEvent('keydown', { code: 'Enter' })), 1500);
    }, 2000);
  }

  private end(why: 'BUSTED' | 'WRECKED' | 'CLEAN') {
    if (this.phase === 'over') return;
    if (this.solo && why !== 'CLEAN') {
      this.phase = 'over';
      this.view.letterbox = 1;
      this.view.sat = 0.05;
      this.slam(`${TITLE[why]}<small>${this.crowd && this.crowd.wanted ? 'THEY FOUND THE REAL YOU' : 'THE CAR IS GONE'}</small>`, 'r', false, 2600);
      this.radio(why === 'WRECKED' ? RADIO.wrecked : RADIO.busted);
      const c = this.crowd;
      const lost = Math.round(this.r.bag);
      this.later(1.6, () => {
        if (this.phase !== 'over' || !this.solo) return;
        this.panel.innerHTML = `<div class="hjob mirr"><div class="ak">THE CROWD · ${why === 'WRECKED' ? 'THE CAR IS GONE' : 'THEY FOUND THE REAL YOU'}</div>
          <div class="mres">${TITLE[why]}</div>
          <div class="mline">You had ${money(lost)} in the bag${c?.held ? ` after holding ${c.held} ${c.held === 1 ? 'light' : 'lights'}. You could have left with it` : ''}.</div>
          <div class="ctip"><b>NEXT TIME</b>${why === 'WRECKED' ? 'Give traffic room, and brake before the light is on you, not in it.' : 'When the gates shut, get close to another you, or hold your line in the next light. Both make them look away.'}</div>
          <button class="go" data-key="Enter">ENTER · GO AGAIN</button><button class="go sec" data-key="KeyT">TITLE <kbd>T</kbd></button></div>`;
        this.panel.classList.add('show');
        this.focusPanel();
        this.sound.silence();
        const go = (e: KeyboardEvent) => {
          if (this.panelKey !== go || !['KeyT', 'Enter', 'Space'].includes(e.code)) return;
          this.panelKey = null;
          this.panel.classList.remove('show');
          if (e.code === 'KeyT') this.quitToTitle();
          else this.startRun(false, true);
        };
        this.panelKey = go;
      });
      return;
    }
    if (why !== 'CLEAN' && this.bail > 0) {
      this.bailOut(why);
      return;
    }
    const r = this.r;
    const clean = why === 'CLEAN';
    const lost = clean ? 0 : Math.round(r.bag);
    r.bag = 0;
    const spotless = clean && this.bail > 0;
    if (spotless) r.score += 25000;
    this.phase = 'over';
    this.slowT = clean ? 0 : 1.6;
    this.shake = clean ? 0 : 1.4;
    this.view.letterbox = 1;
    this.view.sat = clean ? 0.72 : 0.05;
    this.view.red = why === 'BUSTED' ? 0.25 : 0;
    if (!clean) {
      this.view.strike(1.2);
      this.sound.fx.over();
    }
    this.sound.silence();
    this.sound.fx.stop();
    if (!clean) this.slam(lost > 0 ? `${TITLE[why]}<small>${money(lost)} LOST</small>` : TITLE[why], 'r');
    this.radio(clean ? RADIO.clean : why === 'BUSTED' ? RADIO.busted : RADIO.wrecked);
    this.objective('');
    this.view.setGhost(false);
    this.ghostT = 0;
    this.called = -1;
    this.callOpen = false;
    this.showCall();
    let isBest: boolean;
    let bestNow: number;
    if (this.daily) {
      const db = load<{ day: number; best: number }>(DAILY_KEY, { day: 0, best: 0 }, (v) => typeof v === 'object' && v !== null);
      const prev = db.day === dayNo() ? db.best : 0;
      isBest = r.score > prev && r.score > 0;
      bestNow = Math.max(prev, r.score);
      save(DAILY_KEY, { day: dayNo(), best: bestNow });
    } else {
      isBest = r.score > this.mem.best && r.score > 0;
      if (isBest) this.mem.best = r.score;
      bestNow = this.mem.best;
      const got = r.log.filter((l) => l.exit >= 0);
      this.mem.nights = recordNight(this.mem.nights, got.length, got.filter((l) => l.prior.indexOf(Math.max(...l.prior)) === l.exit).length);
      this.persist();
      this.scores = [...this.scores, r.score].sort((a, b) => b - a).slice(0, 5);
      save(SCORES_KEY, this.scores);
    }
    const lines = habitLines(this.mem);
    const escaped = r.log.filter((l) => l.exit >= 0).length;
    // the AI's record against you tonight: its sealed top guess vs the exit you really took
    const done = r.log.filter((l) => l.exit >= 0);
    const calls = done.length;
    const right = done.filter((l) => l.prior.indexOf(Math.max(...l.prior)) === l.exit).length;
    const ordersDone = r.orders.filter((id) => orderDone(order(id), r.facts));
    const ordersLine = r.orders.length
      ? `<div class="ords">ORDERS <b>${ordersDone.length}/${r.orders.length}</b>${r.orders.map((id) => `<span class="${ordersDone.includes(id) ? 'ok' : ''}">${ordersDone.includes(id) ? '✓' : '✗'} ${order(id).text}</span>`).join('')}</div>`
      : '';
    // how it read you, bank by bank: its sealed guess, how sure, why, and what you did
    const night = r.log.length
      ? `<div class="night"><div class="lh">HOW IT READ YOU TONIGHT${this.crew.length ? ` · CREW: ${this.crew.map((id) => CREW.find((c) => c.id === id)!.name).join(', ')}` : ''}</div><div class="nb-row">${r.log
          .map((l) => {
            const g = l.prior.indexOf(Math.max(...l.prior)) as Exit;
            const hit = l.exit === g;
            const you = l.exit === -1 ? 'CAUGHT' : EXIT_NAMES[l.exit];
            return `<div class="nb-c ${l.exit === -1 ? 'caught' : hit ? 'hit' : 'miss'}"><b>BANK ${l.job}</b><span>IT SAID</span><em>${EXIT_NAMES[g]} ${Math.round(l.prior[g]! * 100)}%</em><small>${l.idea}</small><span>YOU</span><em>${you}</em><i>${l.exit === -1 ? '—' : hit ? '✓ READ YOU' : '✗ WRONG'}</i>${l.bluff ? '<small class="bl">CALLED YOUR BLUFF</small>' : ''}</div>`;
          })
          .join('')}</div>${ordersLine}</div>`
      : '';
    setTimeout(() => {
      this.hud.classList.remove('show');
      this.view.fade = 0.35;
      const board = this.daily
        ? `<li class="me"><span>#${dayNo()}</span>DAILY BEST ${money(bestNow)}</li>`
        : this.scores.map((x, i) => `<li class="${x === r.score ? 'me' : ''}"><span>${i + 1}</span>${money(x)}</li>`).join('');
      this.panel.innerHTML = `<div class="aover"><div class="ak">${this.daily ? `DAILY HEIST #${dayNo()} · ` : ''}${spotless ? `ALL ${JOBS} BANKS · NEVER CAUGHT` : clean ? `ALL ${JOBS} BANKS · CAUGHT ONCE` : KICKER[why]}</div>${bigTitle(spotless ? (calls > 0 && right / calls > 0.25 ? 'UNTOUCHABLE' : 'UNREADABLE') : clean ? 'SURVIVED' : TITLE[why], clean ? 'win' : '')}
        ${calls > 0 ? `<div class="record">THE MACHINE CALLED YOUR EXIT <b>${right} OF ${calls}</b> TIMES${right === 0 ? ' · IT NEVER ONCE READ YOU' : right === calls ? ' · IT READ YOU EVERY TIME' : ''}</div>` : ''}
        <div class="score" data-to="${r.score}">$0</div>${isBest ? '<div class="nb">NEW BEST</div>' : `<div class="ab">BEST <b>${money(bestNow)}</b><span class="sep">·</span>YOU WERE <b>${money(bestNow - r.score)}</b> SHORT</div>`}
        ${lost > 0 ? `<div class="lost">YOU LOST THE BAG · <b>${money(lost)}</b></div>` : ''}${clean ? '' : `<div class="tip"><b>WHAT HAPPENED</b>${this.tip(why as 'BUSTED' | 'WRECKED')}</div>${this.caughtReplay()}`}${spotless ? `<div class="lost win">CLEAN NIGHT BONUS · <b>${money(25000)}</b></div>` : ''}
        <div class="row"><span>BANKS <b>${escaped} / ${JOBS}</b></span>${([['FAKED OUT', r.baited], ['SURPRISES', r.outsmarted], ['COPS DOWN', r.copsDown], ['BEST CHAIN', this.chainBest]] as [string, number][]).filter(([, v]) => v > 0).map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join('')}${this.acc.speed < 1 ? `<span>GAME SPEED <b>${Math.round(this.acc.speed * 100)}%</b></span>` : ''}</div>
        ${this.daily ? '' : this.rivalry()}
        <button class="go" data-key="Enter">${this.daily ? 'ENTER · RUN AGAIN' : 'ENTER · PROVE IT WRONG'}</button>
        ${night}
        <div class="learned"><div class="lh">THE POLICE FILE ON YOU</div>${lines.length ? lines.map((l) => `<div>${l}</div>`).join('') : '<div>Not enough escapes to read you yet. Every one goes in the file.</div>'}<div class="lf">${this.daily ? 'The daily heist starts every player with an empty file.' : 'They keep this file. Next run, they start where they left off.'}</div></div>
        <div class="bottom"><ol class="board">${board}</ol><button class="copy">Copy result</button>${!this.daily && this.mem.getaways >= MIRROR_FILE ? '<button class="copy" data-act="dare">Dare a friend to catch you</button>' : ''}</div>
        <div class="alt"><a href="?lanes">lane arcade</a> · <a href="?classic">classic duel</a></div></div>`;
      this.panel.classList.add('show');
      if (!clean) this.drawCaught();
      this.focusPanel();
      if (isBest) this.sound.fx.best();
      const el = this.panel.querySelector<HTMLElement>('.score')!;
      const t0 = performance.now();
      const tick = (now: number) => {
        const k = Math.min(1, (now - t0) / 1400);
        el.textContent = money(r.score * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      this.panel.querySelector<HTMLButtonElement>('.copy')!.onclick = async (e) => {
        const b = e.currentTarget as HTMLButtonElement;
        const txt = `DEADHAND: HEAT${this.daily ? ` · Daily Heist #${dayNo()}` : ''} — ${money(r.score)} · ${escaped}/${JOBS} banks · faked out the police AI ${r.baited}× · ${spotless ? 'UNREADABLE' : clean ? 'SURVIVED' : TITLE[why]} · the AI called my exit ${right}/${calls}. It already knows yours.`;
        try {
          await navigator.clipboard.writeText(txt);
          b.textContent = 'Copied';
        } catch {
          b.textContent = txt;
        }
      };
      const go = (e: KeyboardEvent) => {
      if (this.panelKey !== go) return;
        if (e.code !== 'Enter' && e.code !== 'Space') return;
        this.panelKey = null;
        this.panel.classList.remove('show');
        void this.sound.init().then(() => this.sound.fx.start(1));
        this.startRun();
      };
      this.panelKey = go;
    }, 2000);
  }

  /** You vs the machine across nights: its real hit rate each night, and what it will bet on next. */
  private rivalry(): string {
    const ns = this.mem.nights ?? [];
    const t = trend(ns);
    const nx = nextNight(this.mem);
    const bars = ns
      .map((n, i) => {
        const k = n.right / n.calls;
        return `<i class="${i === ns.length - 1 ? 'me' : ''}" style="height:${Math.round(8 + k * 40)}px" title="${n.right} of ${n.calls}"><b>${Math.round(k * 100)}</b></i>`;
      })
      .join('');
    const head =
      t.word === 'TOO EARLY'
        ? `IT HAS READ YOU <b>${Math.round(t.now * 100)}%</b> OF THE TIME · A COIN TOSS IS 25%`
        : t.word === 'LEARNING YOU'
          ? `IT IS LEARNING YOU · <b>${Math.round(t.then * 100)}% → ${Math.round(t.now * 100)}%</b> RIGHT`
          : t.word === 'LOSING YOU'
            ? `YOU ARE LOSING IT · <b>${Math.round(t.then * 100)}% → ${Math.round(t.now * 100)}%</b> RIGHT`
            : `DEAD EVEN · <b>${Math.round(t.now * 100)}%</b> RIGHT, NIGHT AFTER NIGHT`;
    return `<div class="rival"><div class="lh">YOU VS THE MACHINE · LAST ${ns.length} NIGHT${ns.length === 1 ? '' : 'S'}</div>${ns.length ? `<div class="rv-head">${head}</div><div class="rv-bars">${bars}<span class="coin" title="coin toss"></span></div>` : ''}<div class="rv-next"><span>NEXT NIGHT</span><b>${nx.bet}</b><small>${nx.why}${nx.bluff ? ` ${nx.bluff}` : ''}</small></div></div>`;
  }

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
  private camera(dt: number) {
    const cam = this.view.camera;
    const p = this.player;
    const mi = this.mirror;
    if (mi) this.view.placeCar(this.view.player, mi.twin.car.x, mi.twin.car.z, mi.twin.car.a, forwardSpeed(mi.twin.car));
    else this.view.placeCar(this.view.player, p.x, p.z, p.a, forwardSpeed(p), -Math.max(-0.08, Math.min(0.08, this.steer * speed(p) * 0.0025)));
    // Dim the headlight when a wall is close ahead, so it does not bloom into a white disc.
    let open = 14;
    for (let d = 2; d < 14; d += 1.5) {
      const x = p.x + Math.sin(p.a) * d;
      const z = p.z + Math.cos(p.a) * d;
      if (x > 0 && z > 0 && x < SIZE && z < SIZE && !onRoad(x, z)) { open = d; break; }
    }
    const lampWant = 130 * Math.max(0.12, Math.min(1, (open - 3) / 9));
    this.view.headlight.intensity += (lampWant - this.view.headlight.intensity) * Math.min(1, dt * 6);
    this.view.player.brake.color.setScalar(this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 3.5 : 1.2).multiply(new THREE.Color(1, 0.1, 0.12));
    this.view.setBoost(this.boosting && !this.mirror && (this.phase === 'drive' || this.phase === 'chase'));
    this.cops.forEach((cop, i) => {
      const m = this.view.copMesh(i);
      m.group.visible = true;
      this.view.placeCar(m, cop.car.x, cop.car.z, cop.car.a, forwardSpeed(cop.car), cop.wrecked > 0 ? 0.25 : 0);
    });
    if (mi) {
      const m = this.view.copMesh(0);
      m.group.visible = true;
      this.view.placeCar(m, p.x, p.z, p.a, forwardSpeed(p));
    }
    this.view.hideCops(mi ? 1 : this.cops.length);
    const cr = this.crowd;
    if (cr)
      cr.selves.forEach((o, i) => {
        const m = this.view.selfMesh(i);
        m.group.visible = o.state === 'driving' || o.state === 'arrested';
        this.view.placeCar(m, o.x, o.z, o.a, Math.hypot(o.vx, o.vz));
      });
    const near = [...this.cops]
      .filter((c) => c.wrecked <= 0)
      .sort((a, b) => Math.hypot(a.car.x - p.x, a.car.z - p.z) - Math.hypot(b.car.x - p.x, b.car.z - p.z))
      .slice(0, 2)
      .map((c) => ({ x: c.car.x, z: c.car.z }));
    this.view.setCopLights(mi ? [{ x: p.x + Math.sin(p.a) * 8, z: p.z + Math.cos(p.a) * 8 }] : near);
    this.view.setArrow(p.x, p.z, this.phase === 'drive' ? this.bankAt : mi && !this.mirrorPick && !mi.end ? mi.twin.car : cr ? cr.road(p.x, p.z) : null);

    if (this.phase === 'title') {
      const t = performance.now() / 1000;
      // a slow glide down a wet avenue past the shopfronts, a new street every pass
      const pass = Math.floor(t / 70);
      const u = (t % 70) / 70;
      const road = (2 + (pass % 5)) * S;
      const zz = 30 + u * (SIZE - 60);
      const sway = Math.sin(t * 0.21) * 2.2;
      cam.position.set(road + sway, 3.2 + Math.sin(t * 0.33) * 0.4, zz);
      cam.lookAt(road + sway * 0.4 + Math.sin(t * 0.13) * 3, 5.5, zz + 30);
      cam.fov = 52;
      cam.updateProjectionMatrix();
      this.view.blur = 0;
      return;
    }
    if (mi && (this.mirrorPick || mi.end)) {
      // a slow circle round your own car, with nobody in it but the machine
      const c = mi.twin.car;
      const w = performance.now() / 1000;
      const a = c.a + Math.PI - 0.6 + (this.acc.calmMotion ? 0 : Math.sin(w * 0.25) * 0.5);
      cam.position.set(c.x + Math.sin(a) * 7.4, 1.9, c.z + Math.cos(a) * 7.4);
      if (!onRoad(cam.position.x, cam.position.z)) cam.position.z = Math.round(c.z / S) * S + Math.sign(Math.cos(a)) * 5.5;
      cam.lookAt(c.x, this.mirrorPick ? -0.75 : 0.9, c.z); // the car sits above the question panel
      this.view.headlight.intensity = 8;
      cam.fov = 48;
      cam.updateProjectionMatrix();
      this.view.blur = 0;
      this.sound.update(dt, 0, 0, 0, Infinity, false);
      return;
    }
    const sp = speed(p);
    const velYaw = Math.atan2(p.vx, p.vz);
    const fwd = forwardSpeed(p);
    const want = sp > 6 && fwd > 0 ? velYaw + 0.35 * Math.atan2(Math.sin(p.a - velYaw), Math.cos(p.a - velYaw)) : p.a;
    let dy = want - this.camYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.camYaw += dy * Math.min(1, dt * 5);
    const cinematic = this.phase === 'escaped' || this.phase === 'over';
    const back = cinematic ? 16 : 10 + sp * 0.07 + (this.boosting ? 1.5 : 0);
    const side = cinematic ? 6 : 0;
    const tx = p.x - Math.sin(this.camYaw) * back + Math.cos(this.camYaw) * side;
    const tz = p.z - Math.cos(this.camYaw) * back - Math.sin(this.camYaw) * side;
    const ty = cinematic ? 3 : 3.6 + sp * 0.02;
    const k = Math.min(1, dt * (cinematic ? 1.5 : 7));
    cam.position.x += (tx - cam.position.x) * k;
    cam.position.y += (ty - cam.position.y) * k;
    cam.position.z += (tz - cam.position.z) * k;
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const s = this.acc.calmMotion ? 0 : this.shake * this.shake * 0.9 + (this.boosting ? 0.07 : 0);
    cam.position.x += (Math.random() - 0.5) * s;
    cam.position.y += (Math.random() - 0.5) * s;
    cam.lookAt(p.x + Math.sin(this.camYaw) * 8, 1.4, p.z + Math.cos(this.camYaw) * 8);
    cam.fov = this.acc.calmMotion ? 60 + Math.min(8, sp * 0.17) : 60 + Math.min(18, sp * 0.38) + (this.boosting ? 9 : 0);
    cam.updateProjectionMatrix();
    this.view.blur = cinematic || this.acc.calmMotion ? 0 : Math.min(1, Math.max(0, (sp - 28) / 30)) * 0.55 + (this.boosting ? 0.45 : 0);
    const throttle = this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.auto ? 1 : 0;
    this.sound.update(dt, sp, throttle, this.slip, mi ? 14 : this.phase === 'chase' ? this.copDist : Infinity, this.playing);
  }

  private hudJob() {
    (this.hud.querySelector('.h-job') as HTMLElement).textContent = `BANK ${this.r.job} OF ${JOBS} · CASH BANKED`;
    (this.hud.querySelector('.h-crew') as HTMLElement).textContent = this.crew.length ? `CREW · ${this.crew.map((id) => CREW.find((c) => c.id === id)!.name).join(' · ')}` : '';
    this.hudOrders();
    const t = this.tonight();
    (this.hud.querySelector('.h-tally') as HTMLElement).innerHTML = t.n ? `IT READ YOU <b>${t.right} OF ${t.n}</b> TONIGHT${t.n >= 2 && t.right === 0 ? ' · <i>IT HAS NOTHING ON YOU</i>' : t.n >= 2 && t.right === t.n ? ' · <i>EVERY TIME</i>' : ''}` : '';
    const lit = this.stars;
    this.hud.querySelectorAll('.h-heat i').forEach((el, i) => el.classList.toggle('on', i < lit));
    (this.hud.querySelector('.h-heatl b') as HTMLElement).textContent = ROMAN[lit] ?? '';
  }

  /** Tonight's orders: the full list while you drive to the bank, a count during the chase. */
  private hudOrders() {
    const el = this.hud.querySelector('.h-orders') as HTMLElement;
    const r = this.r;
    const os = r.orders.map(order);
    const n = os.filter((o) => orderDone(o, r.facts)).length;
    el.classList.toggle('compact', this.phase === 'chase');
    el.innerHTML = !os.length
      ? ''
      : this.mem.getaways === 0 && !r.facts.length
        ? `<div class="oh">TONIGHT'S ORDERS · AFTER YOUR FIRST ESCAPE</div>`
      : this.phase === 'chase'
        ? `ORDERS <b>${n}/${os.length}</b>`
        : `<div class="oh">TONIGHT'S ORDERS · ${n}/${os.length}</div>${os
            .map((o) => {
              const ok = orderDone(o, r.facts);
              const pr = o.need > 1 && !ok ? ` (${progress(o, r.facts)}/${o.need})` : '';
              return `<div class="${ok ? 'ok' : ''}${o.ai ? ' ai' : ''}"><i>${ok ? '✓' : '○'}</i>${o.text}${pr}<b>+${money(o.reward)}</b></div>`;
            })
            .join('')}`;
  }

  private hudTick(dt: number) {
    if (this.phase === 'title') return;
    const p = this.player;
    this.shownScore += (this.r.score - this.shownScore) * Math.min(1, dt * 6);
    (this.hud.querySelector('.h-score') as HTMLElement).textContent = money(Math.floor(this.shownScore + 0.01));
    const bag = this.hud.querySelector('.h-bag') as HTMLElement;
    bag.classList.toggle('hot', this.phase === 'chase');
    bag.innerHTML = this.phase === 'chase' ? `<b>${money(this.r.bag)}</b> IN THE BAG · ${this.crowd ? `+${money(CROWD_WRONG)} FOR EACH WRONG ARREST` : this.lostT > this.mods.sightLost ? 'HIDDEN: NOT GROWING' : 'ESCAPE TO KEEP IT'}` : this.r.bag > 0 ? `${money(this.r.bag)} IN THE BAG` : '';
    const ch = this.hud.querySelector('.h-chain') as HTMLElement;
    ch.classList.toggle('show', this.chain >= 2 && (this.phase === 'chase' || this.phase === 'drive'));
    if (this.chain >= 2) {
      (ch.querySelector('b') as HTMLElement).textContent = `CHAIN ×${+this.chainMult().toFixed(2)} · ${this.chain} STUNTS`;
      (ch.querySelector('u') as HTMLElement).style.width = `${(this.chainT / CHAIN_TIME) * 100}%`;
    }
    (this.hud.querySelector('.h-spd') as HTMLElement).textContent = String(Math.round(speed(p) * 3.6));
    const hp = this.hud.querySelector('.h-hp i') as HTMLElement;
    hp.style.width = `${Math.max(0, p.hp)}%`;
    hp.classList.toggle('low', p.hp < 35);
    const nos = this.hud.querySelector('.h-nos i') as HTMLElement;
    nos.style.width = `${this.nitro * 100}%`;
    nos.classList.toggle('on', this.boosting);
    const full = this.nitro >= 0.98 && (this.phase === 'chase' || this.phase === 'drive');
    nos.parentElement!.parentElement!.classList.toggle('full', full);
    (nos.parentElement!.parentElement!.querySelector('label') as HTMLElement).textContent = full ? `TAP ${this.kl('nitro')} · SHOCKWAVE` : 'NITRO';
    const gh = this.hud.querySelector('.h-gh i') as HTMLElement;
    gh.style.width = `${this.ghostT > 0 ? (this.ghostT / GHOST_TIME) * 100 : this.ghost > 0 ? 100 : 0}%`;
    gh.classList.toggle('on', this.ghostT > 0);
    const bust = this.hud.querySelector('.h-bust') as HTMLElement;
    bust.classList.toggle('show', this.bust > 0.05);
    (bust.querySelector('i') as HTMLElement).style.width = `${Math.min(100, (this.bust / BUST_TIME) * 100)}%`;
    if (this.bust > 0.05) (bust.querySelector('span') as HTMLElement).textContent = `MOVE · ${Math.max(0, BUST_TIME - this.bust).toFixed(1)}s`;
    // the bust bar is in the corner, but your eyes are on the road: say it where you look
    const obj = this.hud.querySelector('.h-obj') as HTMLElement;
    if (this.bust > 0.3 && this.phase === 'chase' && !this.srBust) {
      this.srBust = true;
      this.announce('Keep moving. You are about to be caught.', true);
    } else if (this.bust <= 0.05) this.srBust = false;
    if (this.bust > 0.3 && this.phase === 'chase') {
      obj.classList.add('alert');
      obj.textContent = `KEEP MOVING · CAUGHT IN ${Math.max(0, BUST_TIME - this.bust).toFixed(1)}`;
    } else if (obj.classList.contains('alert')) {
      obj.classList.remove('alert');
      obj.textContent = this.objText;
    }
    this.hud.classList.toggle('chase', this.phase === 'chase');

    const read = this.hud.querySelector('.h-read') as HTMLElement;
    read.classList.toggle('show', this.phase === 'chase');
    this.hud.querySelector('.h-file')!.classList.toggle('show', this.phase === 'drive');
    if (this.phase === 'chase') {
      const top = this.live.indexOf(Math.max(...this.live));
      const tp = this.live[top]!;
      if (this.readTop !== -1 && top !== this.readTop && this.lostT <= this.mods.sightLost) this.recalcT = 0.9;
      this.readTop = top;
      this.recalcT -= dt;
      const fooled = this.bit && this.sent.length > 0 && !this.sent.includes(top as Exit);
      const blind = this.lostT > this.mods.sightLost;
      (read.querySelector('.rx') as HTMLElement).textContent = EXIT_NAMES[top]!;
      (read.querySelector('.rp') as HTMLElement).textContent = `${Math.round(tp * 100)}%`;
      (read.querySelector('.rc') as HTMLElement).textContent = fooled
        ? `FOOLED · ITS UNITS ARE AT THE ${EXIT_NAMES[this.sent[0]!]}`
        : this.recalcT > 0
          ? 'RECALCULATING…'
          : blind
            ? 'NO VISUAL · WORKING FROM YOUR LAST MOVE'
            : this.bluffCall && this.looked !== -1 && top !== this.looked
              ? `EXPECTS A BLUFF · NOT THE ${EXIT_NAMES[this.looked]}`
              : sure(tp);
      read.classList.toggle('recalc', this.recalcT > 0);
      this.srT -= dt;
      if (top !== this.srTop && this.srT <= 0) {
        this.srTop = top;
        this.srT = 4;
        this.announce(`Prediction: ${EXIT_NAMES[top]}, ${Math.round(tp * 100)} percent, ${sure(tp).toLowerCase()}.`);
      }
      read.classList.toggle('fooled', fooled);
      const hint = bluffRate(this.mem) >= 0.45 ? 'It expects you to fake. Going straight is a bluff too.' : 'Let it commit to one exit. Then take another.';
      const rf = read.querySelector('.rf') as HTMLElement;
      if (rf.textContent !== hint) rf.textContent = hint;
      read.querySelectorAll<HTMLElement>('.rr').forEach((row) => {
        const e = Number(row.dataset.e) as Exit;
        const pct = Math.round(this.live[e]! * 100);
        (row.querySelector('u') as HTMLElement).style.width = `${pct}%`;
        (row.querySelector('b') as HTMLElement).textContent = `${pct}%`;
        row.classList.toggle('top', e === top);
        const seenBlock = this.barriers.some((b) => b.exit === e && b.seen && !b.broken);
        (row.querySelector('em') as HTMLElement).textContent = this.sent.includes(e) ? 'CAR SENT' : seenBlock ? 'BLOCKED' : '';
      });
    }

    const vis = this.hud.querySelector('.h-vis') as HTMLElement;
    vis.classList.toggle('show', this.phase === 'chase');
    if (this.phase === 'chase') {
      const st = this.pitWarn !== 0 && this.lostT === 0 && this.ghostT <= 0 ? 'pit' : this.ghostT > 0 ? 'ghost' : this.lostT > GONE ? 'gone' : this.lostT > this.mods.sightLost ? 'hid' : this.lostT > 0 ? 'slip' : 'seen';
      vis.className = `h-vis show ${st}`;
      vis.innerHTML =
        st === 'pit'
          ? `<i></i>PIT ${this.pitWarn > 0 ? 'RIGHT ▶' : '◀ LEFT'} · BRAKE OR SWERVE`
          : st === 'seen'
          ? '<i></i>POLICE CAN SEE YOU'
          : st === 'slip'
            ? `<i></i>BREAKING SIGHT · ${(this.mods.sightLost - this.lostT).toFixed(1)}`
            : st === 'hid'
              ? `<i></i>OUT OF SIGHT · LOST IN ${(GONE - this.lostT).toFixed(1)}`
              : st === 'gone'
                ? '<i></i>THEY LOST YOU · BAG ON HOLD'
                : '<i></i>GHOST · INVISIBLE';
    }
    read.classList.toggle('blind', this.phase === 'chase' && this.lostT > this.mods.sightLost);

    // speed lines
    const sp = speed(p);
    drawLines(this.lines, this.acc.calmMotion ? 0 : (this.playing ? Math.max(0, (sp - 34) / 18) : 0) + (this.boosting ? 0.7 : 0));
  }

  private radioT = 0;
  private lastLine = 0;
  private lastText = '';
  private radio(text: string, minor = false) {
    const now = performance.now();
    if (minor && now - this.lastLine < 4000) return;
    this.lastLine = now;
    this.lastText = text;
    this.sound.speak(text);
    this.announce(`Police radio: ${text}`);
    const el = this.hud.querySelector('.h-radio') as HTMLElement;
    const span = el.querySelector('span') as HTMLElement;
    span.textContent = '';
    el.classList.add('show');
    let i = 0;
    const id = ++this.radioT;
    const type = () => {
      if (id !== this.radioT) return;
      span.textContent = text.slice(0, ++i);
      if (i < text.length) setTimeout(type, 18);
      else this.later(5.2, () => id === this.radioT && el.classList.remove('show'));
    };
    type();
  }

  private slamT = 0;
  private slam(html: string, cls: string, small = false, hold = 1700) {
    const now = performance.now();
    // small news (a near miss) and non-warnings never cover a fresh warning: they go to the feed below it
    const fresh = now - this.slamBig < 1300;
    if (fresh && (small || (this.slamCls === 'r' && cls !== 'r'))) {
      this.feed(html, cls);
      return;
    }
    if (!small) {
      this.slamBig = now;
      this.slamCls = cls;
      this.announce(html, cls === 'r');
    }
    const el = this.hud.querySelector('.h-slam') as HTMLElement;
    el.className = `h-slam ${cls}${small ? ' sm' : ''}`;
    el.innerHTML = html;
    void el.offsetWidth;
    el.classList.add('show');
    const id = ++this.slamT;
    this.later((small ? 1100 : hold) / 1000, () => id === this.slamT && el.classList.remove('show'));
  }

  private feed(html: string, cls: string) {
    const box = this.hud.querySelector('.h-feed') as HTMLElement;
    const el = document.createElement('div');
    el.className = `f ${cls}`;
    el.innerHTML = html;
    box.prepend(el);
    while (box.children.length > 3) box.lastElementChild!.remove();
    setTimeout(() => el.remove(), 1600);
  }

  private card(html: string, ms: number, done?: () => void) {
    const el = this.hud.querySelector('.h-card') as HTMLElement;
    el.innerHTML = html;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    setTimeout(() => {
      el.classList.remove('show');
      done?.();
    }, ms);
  }

  // ------------------------------------------------------------------ pause, settings, controller
  private applyAccess() {
    const a = this.acc;
    this.sound.setVolume(a.volume);
    this.sound.setMix(a.music, a.effects, a.voice);
    this.view.setContrast(a.contrast);
    this.marks.style.display = a.contrast ? '' : 'none';
    this.view.calmLights = a.calmLights;
    this.view.setCalmMotion(a.calmMotion);
    document.documentElement.style.setProperty('--dh-text', String(a.text));
    document.body.classList.toggle('dh-calm-lights', a.calmLights);
  }

  private openMenu(mode: 'pause' | 'settings') {
    this.menuMode = mode;
    this.menuOpen = true;
    if (mode === 'pause') {
      this.paused = true;
      this.keys.clear();
      this.sound.pause(true);
    }
    this.menu.classList.add('show'); // first: a hidden button cannot take focus
    this.drawMenu('');
  }

  private closeMenu() {
    this.menuOpen = false;
    this.menu.classList.remove('show');
    // focus goes back to the screen behind (or off the menu, mid-run)
    if (this.panel.classList.contains('show')) this.focusPanel();
    else (document.activeElement as HTMLElement | null)?.blur();
    if (this.paused) {
      this.paused = false;
      this.sound.pause(false);
    }
  }

  private drawMenu(focus: string) {
    this.menu.innerHTML = menuHtml(this.acc, this.menuMode, this.binding, this.bindMsg);
    const target = (focus && this.menu.querySelector<HTMLElement>(`[data-act="${focus}"]`)) || this.menu.querySelector<HTMLElement>('button');
    target?.focus();
  }

  private kl(a: Action): string {
    if (this.touch?.on && TOUCH_NAME[a]) return TOUCH_NAME[a]!;
    return keyLabel(this.acc.binds[a]);
  }

  private focusPanel() {
    this.panel.querySelector<HTMLElement>('button.go')?.focus({ preventScroll: true });
  }

  /** the next key pressed after choosing a control in the menu */
  private finishBind(code: string) {
    const act = this.binding!;
    this.binding = null;
    if (code === 'Escape') this.bindMsg = '';
    else if (RESERVED.has(code)) this.bindMsg = `${keyLabel(code)} is kept for menus, pause and the exit bet. Pick another key.`;
    else {
      const before = ACTIONS.find((x) => x !== act && this.acc.binds[x] === code);
      this.acc.binds = bindKey(this.acc.binds, act, code);
      this.bindMsg = `${ACTION_NAME[act]} is now ${keyLabel(code)}.${before ? ` ${ACTION_NAME[before]} moved to ${keyLabel(this.acc.binds[before])}.` : ''}`;
      saveAccess(this.acc);
    }
    this.announce(this.bindMsg || 'Cancelled');
    this.drawMenu(`bind:${act}`);
  }

  /** Screen readers: big moments, the radio, prediction changes, and danger. */
  private announce(text: string, urgent = false) {
    const el = this.sr.querySelector<HTMLElement>(`[data-sr="${urgent ? 'urgent' : 'polite'}"]`);
    if (!el) return;
    const plain = text.replace(/<small>/g, '. ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    el.textContent = '';
    setTimeout(() => (el.textContent = plain), 40);
  }

  private menuAct(act: string, dir: number) {
    const a = this.acc;
    if (act.startsWith('bind:')) {
      this.binding = act.slice(5) as Action;
      this.bindMsg = '';
      this.drawMenu(act);
      this.announce(`Press the new key for ${ACTION_NAME[this.binding]}`);
      return;
    }
    this.binding = null;
    if (act === 'keys:reset') {
      a.binds = { ...CANON };
      this.bindMsg = 'Keys are back to the defaults.';
      saveAccess(a);
      this.drawMenu(act);
      return;
    }
    if (act === 'resume' || act === 'back') return this.closeMenu();
    if (act === 'restart') {
      this.closeMenu();
      if (this.phase === 'mirror' && this.mirrorMode === 'streak') this.startStreak();
      else if (this.phase === 'mirror' && this.dare) {
        Object.assign(this.dare, { round: 0, read: 0, caught: 0 });
        this.startMirror('dare');
      } else this.startRun(this.daily, this.solo);
      return;
    }
    if (act === 'quit') {
      this.closeMenu();
      this.quitToTitle();
      return;
    }
    if (!act.startsWith('set:')) return;
    if (!changeSetting(a, act.slice(4), dir)) return;
    saveAccess(a);
    this.applyAccess();
    this.drawMenu(act);
  }

  private menuKey(e: KeyboardEvent) {
    e.preventDefault();
    if (e.repeat && (e.code === 'Escape' || e.code === 'Enter')) return;
    const btns = [...this.menu.querySelectorAll<HTMLElement>('button')];
    const at = btns.indexOf(document.activeElement as HTMLElement);
    const cur = btns[at];
    if (e.code === 'Escape' || (e.code === 'KeyP' && this.menuMode === 'pause') || (e.code === 'KeyO' && this.menuMode === 'settings')) this.closeMenu();
    else if (e.code === 'ArrowDown' || e.code === 'KeyS' || (e.code === 'Tab' && !e.shiftKey)) btns[(at + 1) % btns.length]?.focus();
    else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Tab') btns[(at - 1 + btns.length) % btns.length]?.focus();
    else if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyA' || e.code === 'KeyD') && cur?.dataset.act?.startsWith('set:')) this.menuAct(cur.dataset.act, e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : 1);
    else if ((e.code === 'Enter' || e.code === 'Space') && cur) this.menuAct(cur.dataset.act!, 1);
    else if (e.code === 'KeyM') this.sound.setMuted(!this.sound.muted);
  }

  /** Leave the night and go back to the title (the police file keeps what it learned). */
  private quitToTitle() {
    this.clearMirror();
    this.clearCrowd();
    this.solo = false;
    this.cops = [];
    this.view.hideCops(0);
    this.barriers = [];
    this.view.setRoadblocks([]);
    this.view.setExitBeams(false);
    this.view.setGhost(false);
    this.ghostT = 0;
    this.callOpen = false;
    this.called = -1;
    this.showCall();
    this.objective('');
    this.bust = 0;
    this.r.bag = 0;
    this.sound.silence();
    this.sound.fx.stop();
    this.title();
  }

  /** Controller: stick and triggers drive; buttons become the keys the game already knows. */
  private pollPad() {
    const list = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    let gp: Gamepad | null = null;
    for (const g of list) if (g && g.connected) {
      gp = g;
      break;
    }
    if (!gp) {
      this.pad.on = false;
      return;
    }
    this.pad.on = true;
    const ax = gp.axes[0] ?? 0;
    this.pad.steer = Math.abs(ax) > 0.15 ? -ax : 0;
    this.pad.throttle = gp.buttons[7]?.value ?? 0;
    this.pad.brake = gp.buttons[6]?.value ?? 0;
    const inMenu = this.menuOpen || !this.playing;
    gp.buttons.forEach((b, i) => {
      const held = this.padCode[i] ?? null;
      if (b.pressed === (held !== null)) return;
      if (b.pressed) {
        const code = padKey(i, inMenu);
        this.padCode[i] = code ?? '';
        if (code) dispatchEvent(new KeyboardEvent('keydown', { code }));
      } else {
        if (held) dispatchEvent(new KeyboardEvent('keyup', { code: held }));
        this.padCode[i] = null;
      }
    });
  }

  private objText = '';
  private objective(t: string) {
    this.objText = t;
    const el = this.hud.querySelector('.h-obj') as HTMLElement;
    el.classList.remove('alert');
    el.textContent = t;
  }

  /** Where the player should drive now: the bank, then the nearest exit not known to be blocked. */
  private goal(): { x: number; z: number; name: string } | null {
    if (this.phase === 'drive') return { x: this.bankAt.x, z: this.bankAt.z, name: 'BANK' };
    if (this.phase === 'mirror' && this.mirror && !this.mirrorPick) return { x: this.mirror.twin.car.x, z: this.mirror.twin.car.z, name: 'YOUR TWIN' };
    if (this.phase !== 'chase') return null;
    const p = this.player;
    let best: { x: number; z: number; name: string } | null = null;
    let bd = Infinity;
    for (const e of EXITS) {
      if (this.barriers.some((b) => b.exit === e.id && b.seen && !b.broken)) continue;
      const d = Math.hypot(e.gx - p.x, e.gz - p.z);
      if (d < bd) {
        bd = d;
        best = { x: e.gx, z: e.gz, name: e.name };
      }
    }
    return best;
  }

  /** Sound guide: a ping from the goal's direction, faster as you get close. */
  private guide(dt: number) {
    if (!this.acc.guide) return;
    const g = this.goal();
    if (!g) return;
    this.guideT -= dt;
    if (this.guideT > 0) return;
    const p = this.player;
    const dx = g.x - p.x, dz = g.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    // forward is (sin a, cos a); right is (-cos a, sin a)
    const ahead = (dx * Math.sin(p.a) + dz * Math.cos(p.a)) / d;
    const side = (-dx * Math.cos(p.a) + dz * Math.sin(p.a)) / d;
    this.sound.ping(side, ahead > 0.5);
    this.guideT = 0.45 + Math.min(1, d / 600) * 1.1;
  }

  private drawMarks() {
    if (!this.acc.contrast) return;
    const on = this.playing;
    drawMarks(this.marks, this.view.camera, on ? { player: this.player, cops: this.cops, barriers: this.barriers, goal: this.goal() } : null);
  }

  private drawMap() {
    if (this.phase === 'title') return;
    drawMap(this.map, {
      phase: this.phase === 'drive' || this.phase === 'chase' ? this.phase : this.phase === 'mirror' ? 'chase' : 'other',
      roads: this.crowd && this.phase === 'chase' ? this.crowd.selves.map((o) => o.route.pts) : undefined,
      selves: this.crowd && this.phase === 'chase' ? this.crowd.selves.filter((o) => o.state === 'driving').map((o) => ({ x: o.x, z: o.z, prime: this.crowd!.selves[this.crowd!.prime] === o })) : undefined,
      twin: this.mirror ? this.mirror.twin.car : null,
      player: this.player,
      cops: this.cops,
      civs: this.civs,
      barriers: this.barriers,
      sent: this.sent,
      bank: this.bankAt,
      known: this.phase === 'chase' && this.lostT > this.mods.sightLost ? this.known : null,
      calmLights: this.acc.calmLights,
      now: performance.now(),
      odds: this.phase === 'chase' && !this.crowd ? this.live : null,
    });
  }
}
