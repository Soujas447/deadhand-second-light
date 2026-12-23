import { Adversary, type Line } from '../ai/adversary';
import { loadProfile, recordEncounter, saveProfile, clearProfile } from '../ai/profile';
import type { Profile } from '../ai/types';
import { AudioDirector } from '../audio/audioDirector';
import { VoicePlayer } from '../audio/voice';
import { verifySeal } from '../engine/commit';
import { advance, createGame, playerLegalMoves, resolveRound, sealAdversary } from '../engine/engine';
import { decisionWindowFor } from '../engine/rules';
import { Rng } from '../engine/rng';
import type { GameState, PlayerDecision, RoundRecord } from '../engine/types';
import { MOVE_NAME } from '../engine/types';
import type { World } from '../render/world';
import { targetParams, type VisualSignals } from '../render/visualDirector';
import { DevPanel } from '../ui/devPanel';
import type { UI } from '../ui/ui';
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
  private seed = 0;
  private decisions: PlayerDecision[] = [];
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
    const resume = loadSession();
    await this.ui.start(this.profile.encounters > 0 || !!resume, this.voice.available ? 'VOICE · ELEVENLABS' : '');
    await this.audio.init();
    document.body.classList.add('playing');

    if (resume && resume.decisions.length > 0 && resume.decisions.length < 5) {
      await this.restore(resume.seed, resume.profile, resume.decisions);
      this.ui.toast('RESUMED · ROUND ' + (this.state.round + 1));
      this.audio.fadeAmbience(0.8, 2);
      this.audio.startMusic(4);
      this.sig.fade = 0;
      this.world.rig.go('GAME', 0);
    } else {
      this.newEncounter();
      if (new URLSearchParams(location.search).has('skip')) this.skipRequested = true;
      await this.opening();
    }
    await this.rounds();
    await this.secondLight();
  }

  private newEncounter() {
    this.seed = (Math.random() * 2 ** 31) >>> 0;
    this.adversary = new Adversary(this.profile, new Rng(this.seed));
    this.state = createGame(this.seed);
    this.decisions = [];
    saveSession({ v: 1, seed: this.seed, profile: this.profile, decisions: [] });
  }

  /** Deterministic replay of a saved run. */
  private async restore(seed: number, profile: Profile, decisions: PlayerDecision[]) {
    this.seed = seed;
    this.profile = profile;
    this.adversary = new Adversary(profile, new Rng(seed));
    this.adversary.introLines(); // consumes the same observation as the original intro
    this.state = createGame(seed);
    this.decisions = [];
    for (const d of decisions) {
      const prep = await this.adversary.prepareRound(this.state);
      this.state = sealAdversary(this.state, prep.move, prep.nonce, prep.hash);
      const res = resolveRound(this.state, d);
      this.adversary.aftermath(res.record);
      this.state = res.state.phase === 'RESOLVED' ? advance(res.state) : res.state;
      this.decisions.push(d);
    }
    this.applySignals();
  }

  // ------------------------------------------------------------ THE WORLD + THE VOICE
  private async opening() {
    const w = this.world;
    const returning = this.profile.encounters > 0;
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
    while (this.state.phase !== 'OVER') {
      const roundNo = this.state.round + 1;
      this.ui.updateHud(this.state, roundNo);
      w.rig.go('GAME', 3.5);
      this.audio.setPulse(this.sig.pressure > 0.25);

      // Seal first: the adversary commits before saying a word.
      this.hideSealedInDev = true;
      const prep = await this.adversary.prepareRound(this.state);
      this.state = sealAdversary(this.state, prep.move, prep.nonce, prep.hash);
      this.ui.seal(prep.hash);
      this.dev.render(this.state, this.adversary, true);
      void this.voice.preload(prep.transmission.map((l) => l.text));

      await wait(1200);
      this.audio.transmission();
      await wait(350);
      for (const line of prep.transmission) await this.speak(line, 'IT');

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
      await wait(120);
      w.frozen = true;

      const res = resolveRound(this.state, decision);
      this.state = res.state;
      this.decisions.push(decision);
      saveSession({ v: 1, seed: this.seed, profile: this.profile, decisions: this.decisions });

      if (this.state.phase === 'OVER') {
        // Final round, or catastrophe: the silence becomes SECOND LIGHT.
        await wait(final ? 3400 : 2600);
        await this.verify(res.record);
        return;
      }

      await wait(2200);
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
      void this.ui.reveal(res.record, claim.truthful === null ? null : !claim.truthful, claim.claim);
      w.rig.go('GAME', 6);
      this.hideSealedInDev = false;
      this.dev.render(this.state, this.adversary, false);
      await wait(4000);
      this.ui.updateHud(this.state, this.state.round);
      this.ui.showHud(true);
      this.audio.startMusic(5);
      for (const line of this.adversary.aftermath(res.record)) await this.speak(line, 'IT');
      await wait(700);
      this.ui.clearSubs();
      this.state = advance(this.state);
      this.ui.seal(null);
    }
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
    this.sig.ending = catastrophe ? 'CATASTROPHE' : 'SURVIVAL';
    this.sig.reveal = 1;
    this.dev.render(this.state, this.adversary, false);

    // Save memory now: the adversary remembers even if the player closes the tab during the ending.
    const updated = recordEncounter(this.profile, this.state);
    saveProfile(store, updated);
    clearSession();

    // A distant light appears in the slit. Still silent.
    w.frozen = false;
    w.rate = 2.0;
    w.rig.go('SECOND_LIGHT', 0);
    const T = 34000;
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
    void this.ui.reveal(last, claim.truthful === null ? null : !claim.truthful, claim.claim);
    await wait(1000);
    this.audio.unsilence(2.5);
    if (catastrophe) this.audio.catastrophe();
    else this.audio.dawn();

    await wait(catastrophe ? 9000 : 6000);
    // The Witness speaks last. Grounded in what actually happened.
    for (const line of this.adversary.epilogue(this.state)) {
      await this.speak(line, catastrophe ? undefined : 'IT');
      await wait(600);
    }
    this.ui.clearSubs();
    const remaining = T - (performance.now() - t0);
    if (remaining > 0) await wait(Math.min(remaining, 6000));
    w.rig.go('END', 6);

    // Darkness.
    w.rate = 0.25;
    this.sig.fade = 0.86;
    this.audio.fadeAmbience(0.25, 6);
    await wait(3500);
    const stats = this.state.history.map((r) => `${['I', 'II', 'III', 'IV', 'V'][r.round - 1]} · YOU ${MOVE_NAME[r.player]} · IT ${MOVE_NAME[r.adversary]}`);
    this.ui.ending(
      verdict,
      this.state,
      stats,
      () => location.reload(),
      () => clearProfile(store),
    );
  }
}
