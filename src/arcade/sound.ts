/**
 * DEADHAND ARCADE sound: everything synthesized with Web Audio (no files).
 *
 *  - A driving loop (kick, hat, bass, arpeggio) whose tempo rises with each wave and whose
 *    filter opens as your combo grows; when you are down to your last cities a heartbeat joins.
 *  - Short, punchy effects for every event, and a combo note that climbs a scale with each
 *    success in a row.
 */
const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
// D minor pentatonic, for the combo climb and the arpeggio.
const SCALE = [62, 65, 67, 69, 72, 74, 77, 79, 81, 84];
const BASS = [38, 38, 41, 36];

export class ArcadeSound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  /** the player's music level, under the beat's own swells */
  private musicVol!: GainNode;
  private sfx!: GainNode;
  private lp!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private bpm = 112;
  private nextBeat = 0;
  private step = 0;
  private playing = false;
  private combo = 0;
  private danger = false;
  private timer: number | null = null;
  muted = false;
  volume = 1;
  private musicLevel = 1;
  private sfxLevel = 1;

  async init() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8 * this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 900;
    this.music = ctx.createGain();
    this.music.gain.value = 0;
    this.musicVol = ctx.createGain();
    this.musicVol.gain.value = this.musicLevel;
    this.music.connect(this.musicVol).connect(this.lp).connect(this.master);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9 * this.sfxLevel;
    this.sfx.connect(this.master);
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8 * this.volume, this.ctx.currentTime, 0.05);
  }
  setVolume(v: number) {
    this.volume = v;
    if (this.ctx && !this.muted) this.master.gain.setTargetAtTime(0.8 * v, this.ctx.currentTime, 0.05);
  }
  /** music and effects levels, 0..1 each (accessibility settings) */
  setMix(music: number, sfx: number) {
    this.musicLevel = music;
    this.sfxLevel = sfx;
    if (!this.ctx) return;
    this.musicVol.gain.setTargetAtTime(music, this.ctx.currentTime, 0.05);
    this.sfx.gain.setTargetAtTime(0.9 * sfx, this.ctx.currentTime, 0.05);
  }
  pause(on: boolean) {
    if (!this.ctx) return;
    void (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }

  // ---------------------------------------------------------------- music
  start(wave: number) {
    if (!this.ctx) return;
    this.setWave(wave);
    this.music.gain.setTargetAtTime(0.55, this.ctx.currentTime, 0.4);
    if (this.playing) return;
    this.playing = true;
    this.nextBeat = this.ctx.currentTime + 0.05;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  stop() {
    if (!this.ctx) return;
    this.music.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
    this.playing = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  setWave(wave: number) {
    this.bpm = Math.min(168, 112 + (wave - 1) * 10);
  }

  setCombo(c: number) {
    this.combo = c;
    if (this.ctx) this.lp.frequency.setTargetAtTime(900 + c * 1300, this.ctx.currentTime, 0.15);
  }

  setDanger(on: boolean) {
    this.danger = on;
  }

  private schedule() {
    const ctx = this.ctx!;
    const sixteenth = 60 / this.bpm / 4;
    while (this.nextBeat < ctx.currentTime + 0.12) {
      const t = this.nextBeat, s = this.step % 16;
      if (s % 4 === 0) this.kick(t);
      if (s % 2 === 1) this.hat(t, s % 4 === 3 ? 0.06 : 0.035);
      if (s === 4 || s === 12) this.snare(t);
      if (s % 4 === 0) this.bass(t, BASS[Math.floor(this.step / 16) % 4]!, sixteenth * 3.5);
      if (this.combo >= 2 && s % 2 === 0) this.arp(t, SCALE[(s / 2 + this.combo) % SCALE.length]! + 12, sixteenth * 1.6);
      if (this.danger && (s === 0 || s === 3)) this.heart(t);
      this.nextBeat += sixteenth;
      this.step++;
    }
  }

  private env(t: number, peak: number, attack: number, decay: number, dest: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(dest);
    return g;
  }
  private osc(type: OscillatorType, f: number, t: number, dur: number, g: GainNode, glideTo?: number) {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    o.connect(g);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  private burst(t: number, type: BiquadFilterType, f: number, peak: number, decay: number, dest: AudioNode, sweep?: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, t);
    if (sweep) fl.frequency.exponentialRampToValueAtTime(sweep, t + decay);
    src.connect(fl).connect(this.env(t, peak, 0.003, decay, dest));
    src.start(t, Math.random() * 0.5);
    src.stop(t + decay + 0.05);
  }

  private kick(t: number) {
    this.osc('sine', 140, t, 0.32, this.env(t, 0.9, 0.003, 0.3, this.music), 42);
  }
  private hat(t: number, a: number) {
    this.burst(t, 'highpass', 7000, a, 0.04, this.music);
  }
  private snare(t: number) {
    this.burst(t, 'bandpass', 1800, 0.25, 0.12, this.music);
    this.osc('triangle', 190, t, 0.08, this.env(t, 0.12, 0.002, 0.08, this.music));
  }
  private bass(t: number, n: number, dur: number) {
    this.osc('sawtooth', NOTE(n), t, dur, this.env(t, 0.22, 0.005, dur, this.music));
  }
  private arp(t: number, n: number, dur: number) {
    this.osc('square', NOTE(n), t, dur, this.env(t, 0.045, 0.003, dur, this.music));
  }
  private heart(t: number) {
    this.osc('sine', 62, t, 0.18, this.env(t, 0.5, 0.004, 0.17, this.sfx), 40);
  }

  // ---------------------------------------------------------------- effects
  private get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /** The glitch: a short digital stutter. */
  glitch() {
    if (!this.ctx) return;
    const t = this.now;
    for (let i = 0; i < 3; i++) this.osc('square', 1600 + Math.random() * 1600, t + i * 0.035, 0.025, this.env(t + i * 0.035, 0.05, 0.001, 0.025, this.sfx));
  }
  /** Launch: a falling whistle. */
  launch(dur: number) {
    if (!this.ctx) return;
    const t = this.now;
    this.osc('sine', 1400, t, dur / 1000, this.env(t, 0.06, 0.05, dur / 1000, this.sfx), 300);
  }
  /** Your shield snapping up. */
  shield() {
    if (!this.ctx) return;
    const t = this.now;
    this.osc('sawtooth', 220, t, 0.18, this.env(t, 0.18, 0.004, 0.16, this.sfx), 880);
    this.burst(t, 'bandpass', 3000, 0.1, 0.08, this.sfx);
  }
  /** Your missile going up. */
  fire() {
    if (!this.ctx) return;
    const t = this.now;
    this.burst(t, 'bandpass', 600, 0.4, 0.35, this.sfx, 4000);
    this.osc('sawtooth', 120, t, 0.3, this.env(t, 0.15, 0.005, 0.28, this.sfx), 600);
  }
  /** A success: crunch plus the combo note, one step higher each time. */
  success(combo: number) {
    if (!this.ctx) return;
    const t = this.now;
    this.burst(t, 'lowpass', 5000, 0.5, 0.18, this.sfx, 400);
    this.osc('sine', 90, t, 0.25, this.env(t, 0.7, 0.003, 0.24, this.sfx), 40);
    const n = SCALE[Math.min(SCALE.length - 1, combo + 1)]!;
    this.osc('triangle', NOTE(n), t + 0.02, 0.35, this.env(t + 0.02, 0.22, 0.004, 0.33, this.sfx));
    this.osc('sine', NOTE(n + 12), t + 0.02, 0.3, this.env(t + 0.02, 0.08, 0.004, 0.28, this.sfx));
  }
  /** A city lost: a heavy, distorted boom. */
  boom() {
    if (!this.ctx) return;
    const t = this.now;
    this.osc('sine', 110, t, 0.6, this.env(t, 1.0, 0.003, 0.55, this.sfx), 30);
    this.burst(t, 'lowpass', 2500, 0.8, 0.6, this.sfx, 120);
    this.osc('sawtooth', 70, t, 0.4, this.env(t, 0.25, 0.003, 0.38, this.sfx), 35);
  }
  /** It shielded your missile. */
  clang() {
    if (!this.ctx) return;
    const t = this.now;
    for (const f of [520, 780, 1170]) this.osc('triangle', f, t, 0.5, this.env(t, 0.09, 0.002, 0.45, this.sfx));
    this.burst(t, 'highpass', 3000, 0.15, 0.12, this.sfx);
  }
  /** It read you: a low, ugly minor second. */
  read() {
    if (!this.ctx) return;
    const t = this.now;
    this.osc('sawtooth', 73.42, t, 0.7, this.env(t, 0.18, 0.01, 0.65, this.sfx));
    this.osc('sawtooth', 77.78, t, 0.7, this.env(t, 0.16, 0.01, 0.65, this.sfx));
  }
  /** Too slow / too late. */
  buzz() {
    if (!this.ctx) return;
    const t = this.now;
    this.osc('square', 110, t, 0.22, this.env(t, 0.12, 0.003, 0.2, this.sfx));
  }
  /** Wave cleared: a rising fanfare. */
  wave() {
    if (!this.ctx) return;
    const t = this.now;
    [62, 69, 74, 81].forEach((n, i) => this.osc('square', NOTE(n), t + i * 0.09, 0.4, this.env(t + i * 0.09, 0.12, 0.004, 0.38, this.sfx)));
    this.burst(t, 'highpass', 5000, 0.2, 0.8, this.sfx, 12000);
  }
  /** Run over: a long fall into the dark. */
  over() {
    if (!this.ctx) return;
    const t = this.now;
    this.osc('sawtooth', 220, t, 1.6, this.env(t, 0.3, 0.01, 1.5, this.sfx), 40);
    this.osc('sine', 60, t, 2.2, this.env(t, 0.9, 0.01, 2.1, this.sfx), 25);
    this.burst(t, 'lowpass', 3000, 0.6, 2.2, this.sfx, 60);
  }
  /** A new best. */
  best() {
    if (!this.ctx) return;
    const t = this.now;
    [74, 79, 84, 86].forEach((n, i) => this.osc('triangle', NOTE(n), t + i * 0.12, 0.6, this.env(t + i * 0.12, 0.14, 0.004, 0.55, this.sfx)));
  }
}
