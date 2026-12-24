import { Adversary, type Line, type Prediction } from '../ai/adversary';
import { loadProfile, recordEncounter, saveProfile, clearProfile } from '../ai/profile';
import type { Claim, Profile } from '../ai/types';
import { DECLARATION_TEXT } from '../ai/phrases';
import { AudioDirector } from '../audio/audioDirector';
import { VoicePlayer } from '../audio/voice';
import { verifyPrediction, verifySeal } from '../engine/commit';
import { citiesLeft, nearMiss } from '../engine/preview';
import { advance, createGame, playerLegalMoves, resolveRound, sealAdversary } from '../engine/engine';
import { decisionWindowFor } from '../engine/rules';
import { Rng } from '../engine/rng';
import type { GameState, Move, PlayerDecision, RoundRecord } from '../engine/types';
import { MOVE_NAME } from '../engine/types';
import type { World } from '../render/world';
import { targetParams, type VisualSignals } from '../render/visualDirector';
import { DevPanel } from '../ui/devPanel';
import type { UI } from '../ui/ui';
import { completed, filesUnlocked, openOrders, type Order, type OrderCtx } from './orders';
import { howItPlayedYou } from './insight';
import { DAILY_TELL_SCALE, FEINTS, RANK_TWIST, RETALIATION, TELL_SCALE, WARMTH, mercyFor, silentRoundFor, clearCareer, recordOrders, dailyNumber, dailySeed, loadCareer, playedToday, rankName, recordDaily, recordMatch, saveCareer, type Career } from './career';
import { emptyProfile } from '../ai/types';
import { clearSession, loadSession, saveSession } from './session';
import { computeSignals } from './signals';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const store = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();

/**
 * The film. Orchestrates the three-minute experience:
 *   THE WORLD → THE VOICE → THE GAME (5 rounds) → THE SILENCE → SECOND LIGHT → darkness
 * It owns sequencing only; rules live in the engine, decisions in the adversary,
 * look in the visual director, sound in the audio director.
 */
export class Director {
  private audio = new AudioDirector();
  private voice = new VoicePlayer(this.audio);
  private dev: DevPanel;
  private state!: GameState;
  private adversary!: Adversary;
  private profile!: Profile;
  private career!: Career;
  /** Rank this match is played at (fixed at its start; drives how readable its lies are). */
  private rank = 5;
  private mode: 'LADDER' | 'DAILY' = 'LADDER';
  private dailyNum = dailyNumber();
  private predictions = new Map<number, Prediction>();
  /** Orders open for this match (fixed at its start) and the ones already ticked. */
  private orders: Order[] = [];
  private ticked = new Set<string>();
  private seed = 0;
  private decisions: PlayerDecision[] = [];
  private declarations: Claim[] = [];
  private sig: VisualSignals = { trust: 0, suspicion: 0, pressure: 0, escalation: 0, reveal: 0, secondLight: 0, ending: null, fade: 1, slitFlare: 0 };
  private hideSealedInDev = false;
  private skipRequested = false;
  private spaceDown = 0;
  private devTimer = 0;

  constructor(private world: World, private ui: UI) {
    this.dev = new DevPanel(ui.root, () => `voice: ${this.voice.info} · quality ${world.quality.name} · seed ${this.seed}`);
    addEventListener('keydown', (e) => {
      if (e.key === ' ' && !this.spaceDown) this.spaceDown = performance.now();
      if (e.key === 'm' || e.key === 'M') {
        this.audio.setMuted(!this.audio.muted);
        this.ui.toast(this.audio.muted ? 'SOUND OFF' : 'SOUND ON');
      }
    });
    addEventListener('keyup', (e) => {
      if (e.key === ' ') this.spaceDown = 0;
    });
  }

  /** Called every animation frame by main. */
  frame(dt: number) {
    if (this.spaceDown && performance.now() - this.spaceDown > 900) this.skipRequested = true;
    this.sig.slitFlare = Math.max(0, this.sig.slitFlare - dt * 0.35);
    this.devTimer += dt;
    if (this.devTimer > 0.5 && this.dev.open && this.state) {
      this.devTimer = 0;
      this.dev.render(this.state, this.adversary, this.hideSealedInDev);
    }
    this.world.target = targetParams(this.sig);
    this.world.frame(dt);
  }

  // ======================================================================
  async run(): Promise<void> {
    await this.voice.load();
    this.profile = loadProfile(store);
    this.career = loadCareer(store);
    this.rank = this.career.rank;
    this.orders = openOrders(this.career.orders);
    const resume = loadSession();
    const again = new URLSearchParams(location.search).has('again');
    const resuming = !!resume && resume.decisions.length > 0 && resume.decisions.length < 5;
    const daily = { num: this.dailyNum, played: playedToday(this.career), result: this.career.daily, streak: this.career.dailyStreak };
    const picked = await this.ui.start(this.profile.encounters > 0 || !!resume, this.voice.available ? 'VOICE · ELEVENLABS' : '', this.profile.encounters + 1, this.career, resuming ? undefined : daily, { orders: this.orders.map((o) => o.text), files: filesUnlocked(this.career.orders) });
    this.mode = resuming ? (resume!.mode ?? 'LADDER') : picked;
    await this.audio.init();
    document.body.classList.add('playing');

    if (resume && resume.decisions.length > 0 && resume.decisions.length < 5) {
      this.rank = resume.rank ?? this.rank;
      await this.restore(resume.seed, resume.profile, resume.decisions, resume.declarations ?? []);
      this.ui.toast('RESUMED · ROUND ' + (this.state.round + 1));
      this.audio.fadeAmbience(0.8, 2);
      this.audio.startMusic(4);
      this.sig.fade = 0;
      this.world.rig.go('GAME', 0);
    } else {
      this.newEncounter();
      if (new URLSearchParams(location.search).has('skip')) this.skipRequested = true;
      await this.opening(again);
      this.skipRequested = false;
      // First encounter: learn by doing, once, before anything is at stake.
      const q = new URLSearchParams(location.search);
      if ((this.profile.encounters === 0 && !q.has('skip')) || q.has('practice')) await this.practice();
      if (q.has('howto')) await this.ui.howTo();
      // Each rank adds a twist: say which, before the first round.
      const twist = RANK_TWIST[this.rank];
      if (this.mode !== 'DAILY' && this.profile.encounters > 0 && twist) await this.ui.card(rankName(this.rank), twist.name, twist.text, 3200);
    }
    await this.rounds();
    await this.secondLight();
  }

  private newEncounter() {
    this.seed = this.mode === 'DAILY' ? dailySeed(this.dailyNum) : (Math.random() * 2 ** 31) >>> 0;
    this.adversary = this.makeAdversary(this.profile, this.seed);
    this.state = createGame(this.seed);
    this.decisions = [];
    this.declarations = [];
    this.save();
  }

  /** The daily machine knows no one, so everyone faces exactly the same opponent. */
  private makeAdversary(profile: Profile, seed: number) {
    if (this.mode === 'DAILY') return new Adversary(emptyProfile(), new Rng(seed), { adaptive: true }, { tellScale: DAILY_TELL_SCALE, daily: true });
    const r = this.rank;
    return new Adversary(
      profile,
      new Rng(seed),
      { adaptive: true, warmth: WARMTH[r] ?? 0, ease: mercyFor({ lossStreak: this.career.lossStreak, rank: r }), retaliation: RETALIATION[r], silentRound: silentRoundFor(r, seed) },
      { tellScale: TELL_SCALE[r] ?? 1, feints: FEINTS[r] ?? 0 },
    );
  }

  private save() {
    saveSession({ v: 1, seed: this.seed, profile: this.profile, decisions: this.decisions, declarations: this.declarations, rank: this.rank, mode: this.mode });
  }

  /** Rounds so far where its sealed guess of your move was right. */
  private reads(): number {
    return this.adversary.readsOf(this.state.history).length;
  }

  /** Pending declaration for the round in progress (said before a refresh), if any. */
  private pendingDeclaration: Claim | null = null;

  /** Deterministic replay of a saved run. */
  private async restore(seed: number, profile: Profile, decisions: PlayerDecision[], declarations: Claim[]) {
    this.seed = seed;
    this.profile = profile;
    this.adversary = this.makeAdversary(profile, seed);
    this.adversary.introLines(); // consumes the same observation as the original intro
    this.state = createGame(seed);
    this.decisions = [];
    this.declarations = [];
    for (const [i, d] of decisions.entries()) {
      const said = declarations[i] ?? 'NONE';
      this.declarations.push(said);
      const prep = await this.adversary.prepareRound(this.state, said);
      this.predictions.set(prep.trace.round, prep.prediction);
      this.state = sealAdversary(this.state, prep.move, prep.nonce, prep.hash);
      const res = resolveRound(this.state, d);
      this.adversary.aftermath(res.record);
      this.launchStrikes(res.record, 60);
      this.lightCities(true);
      this.state = res.state.phase === 'RESOLVED' ? advance(res.state) : res.state;
      this.decisions.push(d);
    }
    this.checkOrders(true);
    this.pendingDeclaration = declarations.length > decisions.length ? declarations[decisions.length]! : null;
    this.applySignals();
  }

  // ------------------------------------------------------------ THE WORLD + THE VOICE
  private async opening(again = false) {
    const w = this.world;
    const returning = this.profile.encounters > 0;
    if (again) this.skipRequested = true; // straight back in: skip the title, keep its greeting
    w.rig.go('WORLD', 0);
    this.sig.fade = 1;
    w.snap();
    this.audio.fadeAmbience(0.9, 8);
    this.ui.skipHint(true);
    w.rate = 0.35;
    this.sig.fade = 0;
    // Title over the establishing shot.
    const titleP = this.ui.card('DEADHAND', 'SECOND LIGHT', 'Can you trust something that is learning how you think?', returning ? 3500 : 6500);
    await this.waitOrSkip(returning ? 9000 : 18000);
    w.rate = 0.8;

    // THE VOICE
    w.rig.go('VOICE', this.skipRequested ? 0 : 5);
    this.audio.startMusic(8);
    const intro = this.adversary.introLines();
    void this.voice.preload(intro.map((l) => l.text));
    await this.waitOrSkip(1500);
    if (again) this.skipRequested = false;
    for (const line of intro) {
      if (this.skipRequested) break;
      await this.speak(line, 'IT');
      await this.waitOrSkip(500);
    }
    this.ui.clearSubs();
    this.ui.skipHint(false);
    await titleP.catch(() => {});
  }

  private async waitOrSkip(ms: number) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms && !this.skipRequested) await wait(50);
  }

  private async speak(line: Line, who?: string) {
    const spoken = await this.voice.speak(line.text);
    const showEv = this.dev.open && line.kind === 'OBSERVATION';
    const opts: { who?: string; showEvidence?: boolean } = { showEvidence: showEv };
    if (who) opts.who = who;
    void this.ui.say(line, spoken.duration, opts);
    await spoken.done;
    await wait(250);
  }

  // ------------------------------------------------------------ THE GAME
  private async rounds() {
    const w = this.world;
    this.ui.showHud(true);
    // First match: nothing on screen but the duel. Orders appear from the second match on.
    if (this.profile.encounters > 0) this.ui.orders(this.orders.map((o) => ({ text: o.text, done: this.ticked.has(o.id) })));
    while (this.state.phase !== 'OVER') {
      const roundNo = this.state.round + 1;
      this.ui.updateHud(this.state, roundNo, this.reads());
      w.rig.go('GAME', 3.5);
      this.audio.setPulse(this.sig.pressure > 0.25);

      // SPEAK FIRST: the player may say something, true or not, before it commits.
      let declared: Claim;
      if (this.pendingDeclaration !== null) {
        declared = this.pendingDeclaration;
        this.pendingDeclaration = null;
        this.declarations.push(declared);
      } else {
        await wait(250);
        declared = await this.ui.declare(roundNo === 1 ? 9000 : 6000, this.state.player.warheads > 0);
        this.declarations.push(declared);
        this.save(); // before the seal: a refresh cannot re-declare to re-roll it
      }
      if (declared !== 'NONE') {
        this.audio.select();
        void this.ui.say({ text: DECLARATION_TEXT[declared], kind: 'INTRO', persona: 'DIPLOMAT' }, 0.9, { who: 'YOU' });
        await wait(1100);
        this.ui.clearSubs();
      }

      // Seal: the adversary commits, having heard you, before saying a word.
      this.hideSealedInDev = true;
      const prep = await this.adversary.prepareRound(this.state, declared);
      this.predictions.set(prep.trace.round, prep.prediction);
      this.state = sealAdversary(this.state, prep.move, prep.nonce, prep.hash);
      this.ui.seal(prep.hash);
      this.ui.prediction(prep.prediction.hash);
      if (this.mode !== 'DAILY' && silentRoundFor(this.rank, this.seed) === this.state.round) this.ui.toast('RADIO SILENCE · it will not say what it plays', 3200);
      this.dev.render(this.state, this.adversary, true);
      void this.voice.preload(prep.transmission.map((l) => l.text));

      await wait(350);
      this.audio.transmission();
      await wait(300);
      for (const line of prep.transmission) {
        if (line.kind === 'CLAIM' && prep.tell.shown) await this.showTell(prep.tell.channel);
        await this.speak(line, 'IT');
      }

      // THE COMMITMENT
      w.rig.go('COMMIT', 2.5);
      const windowMs = decisionWindowFor(this.state.round);
      const decision = await this.ui.choose(playerLegalMoves(this.state), windowMs, {
        onSelect: () => this.audio.select(),
        onHoldStart: (s) => this.audio.holdStart(s),
        onHoldCancel: () => this.audio.holdStop(),
        onLock: () => this.audio.lock(),
        onTick: () => this.audio.tick(),
      }, this.state);
      this.ui.clearSubs();

      // THE SILENCE
      const final = this.state.round >= this.state.totalRounds;
      await wait(260); // let the lock's thump land, then nothing
      this.audio.silence(0.1);
      this.voice.stop();
      w.rig.go('SILENCE', 0);
      w.rate = 3.5;
      this.sig.reveal = 1;
      this.world.target = targetParams(this.sig);
      this.world.snap(); // hard cut to darkness: the horizon goes black at the instant of the lock
      this.ui.showHud(false);
      this.ui.seal(null);
      this.ui.prediction(null);
      await wait(120);
      w.frozen = true;

      const res = resolveRound(this.state, decision);
      this.state = res.state;
      this.decisions.push(decision);
      this.save();

      if (this.state.phase === 'OVER') {
        // Final round, or catastrophe: the silence becomes SECOND LIGHT.
        await wait(final ? 3400 : 2600);
        await this.verify(res.record);
        return;
      }

      await wait(1250);
      // REVEAL
      w.frozen = false;
      this.audio.unsilence(0.01);
      this.audio.reveal(res.record.kind === 'ESCALATION_WINS' || res.record.kind === 'BLUFF_CALLED' ? 1 : 0.6);
      w.rate = 1.2;
      this.sig.reveal = 0;
      if (res.record.adversary === 'E') this.sig.slitFlare = 1;
      this.applySignals();
      const claim = this.adversary.claims.find((c) => c.round === res.record.round)!;
      const verified = await this.verify(res.record);
      this.ui.seal(res.record.seal.hash, verified);
      const read = await this.readFor(res.record);
      const revealShown = this.ui.reveal(res.record, claim.truthful === null ? null : !claim.truthful, claim.claim, declared, read);
      this.stingFor(read);
      // Missiles rise with the moves, not before: nothing may give the answer away during its guess.
      const beat = read ? 1080 : 0;
      setTimeout(() => this.launchStrikes(res.record), beat);
      setTimeout(() => this.lightCities(), beat + 1100);
      setTimeout(() => this.checkOrders(), 3000);
      w.rig.go('GAME', 6);
      this.hideSealedInDev = false;
      this.dev.render(this.state, this.adversary, false);
      await revealShown; // the HUD returns only once the result has had the screen to itself
      await wait(550);
      this.ui.updateHud(this.state, this.state.round, this.reads());
      this.ui.showHud(true);
      this.audio.startMusic(5);
      // It answers once the result has cleared the screen: its words never sit on top of the outcome.
      await wait(200);
      for (const line of this.adversary.aftermath(res.record)) await this.speak(line, 'IT');
      await wait(400);
      this.ui.clearSubs();
      this.state = advance(this.state);
      this.ui.seal(null);
    }
  }

  // ------------------------------------------------------------ PRACTICE
  /**
   * Three guided rounds on a throwaway board, nothing at stake. Each teaches one rule by
   * playing it: you are told what it will do, you are given the one move that beats it,
   * and the real engine resolves it. Esc skips. The real match starts from a fresh board.
   */
  private async practice() {
    let skip = false;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !skip) {
        skip = true;
        this.voice.stop();
        this.ui.clearSubs();
        this.ui.abortChoose?.();
      }
    };
    addEventListener('keydown', onKey);
    const coach = async (text: string, hold = 900) => {
      if (skip) return;
      const secs = Math.max(1.6, text.split(/\s+/).length * 0.3);
      void this.ui.say({ text, kind: 'INTRO', persona: 'DIPLOMAT' }, secs, { who: 'TRAINING' });
      const t0 = performance.now();
      while (!skip && performance.now() - t0 < secs * 1000 + hold) await wait(50);
    };
    const drills: { it: Move; you: Move; before: string[]; prompt: string; after: string }[] = [
      {
        it: 'D', you: 'E',
        before: ['Practice round. Nothing counts.', 'You both pick a move in secret. Then both are shown.', 'This time it will STAND DOWN: back off.', 'Hit it while it backs off. Pick ESCALATE.'],
        prompt: 'Pick ESCALATE (key 1) · hold it to lock in',
        after: 'It backed off, you fired: 2 of its cities went dark. But you only get 2 missiles a game.',
      },
      {
        it: 'D', you: 'S',
        before: ['It will back off again. Save your missile.', 'Fake it instead. Pick SIGNAL: a bluff.'],
        prompt: 'Pick SIGNAL (key 2) · hold it to lock in',
        after: 'Your bluff scared it off: 1 city. Bluffing is cheap, but weaker.',
      },
      {
        it: 'S', you: 'E',
        before: ['Now it is bluffing. It only pretends to fire.', 'Call the bluff. Fire for real: ESCALATE.'],
        prompt: 'Pick ESCALATE (key 1) · hold it to lock in',
        after: 'Bluff called: 2 more cities. And a caught bluffer is believed less next time.',
      },
    ];
    let st = createGame(1);
    this.ui.toast('TRAINING · press Esc to skip', 3500);
    this.world.rig.go('GAME', 2);
    for (const d of drills) {
      if (skip) break;
      for (const line of d.before) await coach(line);
      if (skip) break;
      this.ui.clearSubs();
      this.world.rig.go('COMMIT', 2);
      st = sealAdversary(st, d.it, 'practice', 'practice');
      const cb = { onSelect: () => this.audio.select(), onHoldStart: (s: number) => this.audio.holdStart(s), onHoldCancel: () => this.audio.holdStop(), onLock: () => this.audio.lock(), onTick: () => {} };
      const dec = await this.ui.choose([d.you], 120000, cb, st, d.prompt);
      if (skip) break;
      const res = resolveRound(st, { ...dec, move: d.you, timedOut: false });
      st = advance(res.state);
      this.world.rig.go('GAME', 3);
      this.audio.reveal(0.6);
      this.launchStrikes(res.record);
      const left = citiesLeft(st);
      setTimeout(() => {
        this.world.cities.set('adversary', left.it);
        this.audio.cityOut();
      }, 1500);
      await this.ui.reveal(res.record, null, '', 'NONE');
      await wait(900);
      await coach(d.after, 1400);
    }
    await coach('Last rule: if you BOTH fire, everyone loses. Nobody wins a nuclear war.', 1200);
    await coach('In the real game it does not tell you its move. It says one, and it may be lying.', 1200);
    await coach('It also learns your habits. Be hard to read. Five rounds, more cities wins. Good luck.', 1500);
    removeEventListener('keydown', onKey);
    this.ui.clearSubs();
    this.world.strikes.clear();
    this.world.cities.set('player', 10, true);
    this.world.cities.set('adversary', 10, true);
    await wait(600);
  }

  private orderCtx(): OrderCtx {
    return {
      history: this.state.history,
      declarations: this.declarations,
      reads: this.adversary.readsOf(this.state.history),
      tellsCaught: this.adversary.caughtTells(this.state.history),
      verdict: this.state.verdict,
      player: this.state.player,
      adversary: this.state.adversary,
    };
  }

  /** Tick off any open order this match has just completed: the moment it happens, not later. */
  private checkOrders(silent = false): string[] {
    const fresh = completed(this.orders, this.orderCtx()).filter((id) => !this.ticked.has(id));
    for (const id of fresh) this.ticked.add(id);
    if (fresh.length && this.profile.encounters > 0) {
      this.ui.orders(this.orders.map((o) => ({ text: o.text, done: this.ticked.has(o.id) })), silent ? [] : fresh.map((id) => this.orders.findIndex((o) => o.id === id)));
      if (!silent) {
        this.audio.orderDone();
        this.ui.toast(fresh.length > 1 ? `${fresh.length} ORDERS DONE · FILES UNLOCK AT THE END` : 'ORDER DONE · A FILE UNLOCKS AT THE END', 3200);
      }
    }
    return fresh;
  }

  /** Timed with the guess appearing on screen: the slit opens like an eye when it read you. */
  private stingFor(read: { read: boolean } | undefined) {
    if (!read) return;
    setTimeout(() => {
      this.audio.readSting(read.read);
      if (read.read) this.sig.slitFlare = Math.max(this.sig.slitFlare, 0.85);
    }, 1080);
  }

  /** Open its sealed guess for a round and check it against the commitment. */
  private async readFor(r: RoundRecord): Promise<{ predicted: RoundRecord['player']; read: boolean; verified: boolean; reads: number; rounds: number } | undefined> {
    const p = this.predictions.get(r.round);
    if (!p) return undefined;
    const verified = await verifyPrediction(p.hash, p.move, r.round, p.nonce);
    if (!verified) console.error('[deadhand] prediction verification failed', r.round);
    return { predicted: p.move, read: p.move === r.player, verified, reads: this.reads(), rounds: this.state.history.length };
  }

  /** A spoiler-free result, Wordle style: what you did, not what it did. */
  private shareText(): string {
    const sq: Record<string, string> = { E: '🟥', S: '🟧', D: '⬜' };
    const v = this.state.verdict;
    const word = v === 'PREVAILED' ? 'I won' : v === 'YIELDED' ? 'It won' : v === 'PARITY' ? 'Draw' : v === 'ACCORD' ? 'Peace' : 'Everyone lost';
    const my = this.state.history.map((r) => sq[r.player]).join('');
    const lies = this.state.history.filter((r) => {
      const d = this.declarations[r.round - 1];
      return (d === 'CLAIM_DOWN' && r.player !== 'D') || (d === 'CLAIM_REAL' && r.player !== 'E');
    }).length;
    const itLies = this.adversary.claims.filter((c) => c.truthful === false).length;
    const reads = this.adversary.readsOf(this.state.history);
    const mind = this.state.history.map((r) => (reads.includes(r.round) ? '👁' : '✖')).join('');
    const head = this.mode === 'DAILY' ? `DEADHAND DAILY #${this.dailyNum}` : `DEADHAND · ${rankName(this.rank)}`;
    const left = citiesLeft(this.state);
    return `${head} · ${word} · cities ${left.you}–${left.it}\n${my}\n${mind}  it read me ${reads.length}/${this.state.history.length}\nI lied ${lies}× · it lied ${itLies}× · caught its tell ${this.adversary.tellsCaught.length}×`;
  }

  /** A leak, played just before the claim. Subtle on purpose: it is a read, not a sign. */
  private async showTell(channel: 'SLIT' | 'PAUSE') {
    if (channel === 'PAUSE') {
      await wait(1300);
      return;
    }
    for (const v of [0.55, 0, 0.4, 0]) {
      this.sig.slitFlare = v;
      await wait(110);
    }
    await wait(250);
  }

  /** The stakes on the horizon follow the engine's score: cities only ever go dark. */
  private lightCities(instant = false) {
    const left = citiesLeft(this.state);
    const c = this.world.cities;
    const lost = c.alive('player') - left.you + c.alive('adversary') - left.it;
    c.set('player', left.you, instant);
    c.set('adversary', left.it, instant);
    if (!instant && lost > 0) for (let i = 0; i < Math.min(lost, 10); i++) setTimeout(() => this.audio.cityOut(), i * 450 + 80);
  }

  /** The horizon keeps score: real warheads burn on, empty threats flare and die. */
  private launchStrikes(r: RoundRecord, age = 0) {
    const st = this.world.strikes;
    if (r.player !== 'D') st.launch('player', r.player, r.exposed === 'player', age);
    if (r.adversary !== 'D') st.launch('adversary', r.adversary, r.exposed === 'adversary', age);
  }

  private async verify(r: RoundRecord): Promise<boolean> {
    const ok = await verifySeal(r.seal.hash, r.adversary, r.round, r.seal.nonce);
    if (!ok) console.error('[deadhand] seal verification failed', r);
    return ok;
  }

  private applySignals() {
    const s = computeSignals(this.state, this.adversary.claims);
    Object.assign(this.sig, s);
    this.audio.setMood(s);
    this.audio.setPulse(s.pressure > 0.25);
  }

  // ------------------------------------------------------------ SECOND LIGHT
  private async secondLight() {
    const w = this.world;
    const verdict = this.state.verdict!;
    const last = this.state.history[this.state.history.length - 1]!;
    const catastrophe = verdict === 'CATASTROPHE';
    // Seen it before: keep the ending's beats, cut its waiting, so the next match is close.
    const quick = this.profile.encounters > 0;
    this.sig.ending = catastrophe ? 'CATASTROPHE' : 'SURVIVAL';
    this.sig.reveal = 1;
    this.dev.render(this.state, this.adversary, false);

    // Save memory now: the adversary remembers even if the player closes the tab during the ending.
    const updated = recordEncounter(this.profile, this.state);
    saveProfile(store, updated);
    // The daily never moves your rank: it is the same test for everyone.
    const isDaily = this.mode === 'DAILY';
    const climb = isDaily ? null : recordMatch(this.career, verdict, this.reads(), this.state.history.length);
    const dailyAfter = isDaily ? recordDaily(this.career, { num: this.dailyNum, verdict, you: this.state.player.leverage, it: this.state.adversary.leverage, reads: this.reads(), rounds: this.state.history.length }) : null;
    this.checkOrders(true);
    const filesBefore = filesUnlocked(this.career.orders);
    const withOrders = recordOrders(climb ? climb.after : dailyAfter!, [...this.ticked]);
    if (climb) climb.after = withOrders.career;
    saveCareer(store, withOrders.career);
    const filesAfter = filesUnlocked(withOrders.career.orders);
    const files = { from: filesBefore, to: filesAfter, next: openOrders(withOrders.career.orders).map((o) => o.text) };
    clearSession();
    // Hold Space to skip the ending (after the first time, it is long).
    this.skipRequested = false;
    this.ui.skipHint(this.profile.encounters > 0);

    // A distant light appears in the slit. Still silent.
    w.frozen = false;
    w.rate = 2.0;
    w.rig.go('SECOND_LIGHT', 0);
    const T = quick ? 22000 : 34000;
    const t0 = performance.now();
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / T);
      this.sig.secondLight = 0.02 + k * 0.98;
      this.sig.reveal = 1 - Math.min(1, k * 1.6) * 0.6;
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    // The consequences are revealed as the light begins to spread.
    await wait(3200);
    const claim = this.adversary.claims.find((c) => c.round === last.round)!;
    const read = await this.readFor(last);
    void this.ui.reveal(last, claim.truthful === null ? null : !claim.truthful, claim.claim, this.declarations[last.round - 1] ?? 'NONE', read);
    this.stingFor(read);
    this.launchStrikes(last);
    setTimeout(() => this.lightCities(), catastrophe ? 600 : 1500);
    await wait(1000);
    this.audio.unsilence(2.5);
    if (catastrophe) this.audio.catastrophe();
    else this.audio.dawn();

    await this.waitOrSkip(quick ? (catastrophe ? 5000 : 3500) : catastrophe ? 9000 : 6000);
    // The Witness speaks last. Grounded in what actually happened.
    for (const line of this.adversary.epilogue(this.state)) {
      if (this.skipRequested) break;
      await this.speak(line, catastrophe ? undefined : 'IT');
      await this.waitOrSkip(600);
    }
    this.voice.stop();
    this.ui.clearSubs();
    this.ui.skipHint(false);
    const remaining = T - (performance.now() - t0);
    if (remaining > 0) await this.waitOrSkip(Math.min(remaining, quick ? 1500 : 6000));
    w.rig.go('END', 6);

    // Darkness.
    w.rate = 0.25;
    this.sig.fade = 0.86;
    this.audio.fadeAmbience(0.25, 6);
    await this.waitOrSkip(quick ? 1800 : 3500);
    if (this.skipRequested) await wait(1200); // let the dark come down before the text
    const stats = this.state.history.map((r) => `${['I', 'II', 'III', 'IV', 'V'][r.round - 1]} · YOU ${MOVE_NAME[r.player]} · IT ${MOVE_NAME[r.adversary]}`);
    this.ui.ending(
      verdict,
      this.state,
      stats,
      () => {
        const u = new URL(location.href);
        u.searchParams.set('again', '1');
        u.searchParams.delete('howto');
        location.replace(u.toString());
      },
      () => {
        clearProfile(store);
        clearCareer(store);
      },
      this.shareText(),
      { climb, daily: dailyAfter ? { num: this.dailyNum, streak: dailyAfter.dailyStreak } : null, reads: this.reads(), rounds: this.state.history.length, near: verdict === 'PREVAILED' ? null : nearMiss(this.state.history, this.seed), files, onFile: () => this.audio.fileOpen(), insight: howItPlayedYou(this.state.history, this.adversary.readsOf(this.state.history), new Map([...this.predictions].map(([k, p]) => [k, p.move])), updated) },
    );
  }
}
