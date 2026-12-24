/**
 * Audio director. Four layers on separate buses, all original and synthesised
 * in the browser (no licensed samples):
 *   AMBIENCE  desert wind (two filtered-noise bands with slow gusts) + distant mechanical rumble
 *   MUSIC     a slow procedural score: detuned string-like pads on a fixed progression,
 *             a low heartbeat pulse whose rate follows tension, a glass tone for suspicion
 *   VOICE     adversary lines (pre-rendered ElevenLabs files when present), with a vast reverb
 *   SFX       physical interaction: selection, hold-to-commit, the lock, the reveal, the endings
 *
 * silence() hard-gates the master bus: when both moves are locked there is nothing at all.
 */
export interface Mood {
  pressure: number;
  suspicion: number;
  trust: number;
  escalation: number;
}

type Bus = 'ambience' | 'music' | 'voice' | 'sfx';

const NOTE = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
// D minor world: Dm(add9) - Bbmaj7 - Gm9 - Asus4 (voiced low and wide)
const PROGRESSION: number[][] = [
  [38, 50, 57, 62, 64],
  [34, 46, 53, 57, 62],
  [31, 43, 50, 57, 58],
  [33, 45, 52, 57, 62],
];

export class AudioDirector {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private gate!: GainNode;
  private buses = {} as Record<Bus, GainNode>;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private noise!: AudioBuffer;
  private windA!: BiquadFilterNode;
  private windB!: BiquadFilterNode;
  private windGain!: GainNode;
  private padFilter!: BiquadFilterNode;
  private padGain!: GainNode;
  private glass!: GainNode;
  private holdOsc: OscillatorNode | null = null;
  private holdGain: GainNode | null = null;
  private chordIndex = 0;
  private nextChordAt = 0;
  private nextBeatAt = 0;
  private padVoices: { osc: OscillatorNode[]; gain: GainNode }[] = [];
  private mood: Mood = { pressure: 0, suspicion: 0, trust: 0, escalation: 0 };
  private musicOn = false;
  private pulseOn = false;
  private timer: number | null = null;
  muted = false;

  /** Must be called from a user gesture. Safe to call twice. */
  /**
   * Never let audio block the game. Browsers may hold an AudioContext suspended
   * (no user activation, autoplay policy): wait at most 1.5 s, then carry on
   * silently and retry on the next key press or click.
   */
  private async resumeSafely(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'suspended') return;
    await Promise.race([ctx.resume().catch(() => {}), new Promise<void>((r) => setTimeout(r, 1500))]);
    if (ctx.state === 'suspended') {
      const retry = () => {
        void ctx.resume().catch(() => {});
        if (ctx.state !== 'suspended') {
          removeEventListener('pointerdown', retry);
          removeEventListener('keydown', retry);
        }
      };
      addEventListener('pointerdown', retry);
      addEventListener('keydown', retry);
    }
  }

  async init(): Promise<void> {
    if (this.ctx) {
      await this.resumeSafely();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.4;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.gate = ctx.createGain();
    this.gate.gain.value = 1;
    this.master.connect(this.gate).connect(comp).connect(ctx.destination);
    for (const b of ['ambience', 'music', 'voice', 'sfx'] as Bus[]) {
      const g = ctx.createGain();
      g.connect(this.master);
      this.buses[b] = g;
    }
    this.buses.ambience.gain.value = 0;
    this.buses.music.gain.value = 0;
    this.buses.voice.gain.value = 1.0;
    this.buses.sfx.gain.value = 0.8;

    this.noise = this.makeNoise(6);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(4.5, 2.6);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.5;
    this.reverbSend.connect(this.reverb).connect(this.master);

    this.buildAmbience();
    this.buildMusic();
    await this.resumeSafely();
    this.timer = window.setInterval(() => this.schedule(), 50);
  }

  get voiceBus(): GainNode | null {
    return this.ctx ? this.buses.voice : null;
  }
  get voiceReverb(): GainNode | null {
    return this.ctx ? this.reverbSend : null;
  }

  // ------------------------------------------------------------- builders
  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let brown = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        brown = (brown + 0.02 * w) / 1.02;
        d[i] = w * 0.5 + brown * 2.5;
      }
    }
    return buf;
  }

  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * seconds;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // late, diffuse tail: the sound of a very large, very empty place
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (i < ctx.sampleRate * 0.02 ? i / (ctx.sampleRate * 0.02) : 1);
      }
    }
    return buf;
  }

  private loopNoise(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.loopStart = Math.random() * 2;
    src.start(0, Math.random() * 5);
    return src;
  }

  private buildAmbience() {
    const ctx = this.ctx!;
    const bus = this.buses.ambience;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.5;
    this.windGain.connect(bus);
    this.windA = ctx.createBiquadFilter();
    this.windA.type = 'bandpass';
    this.windA.frequency.value = 380;
    this.windA.Q.value = 0.7;
    this.windB = ctx.createBiquadFilter();
    this.windB.type = 'bandpass';
    this.windB.frequency.value = 1900;
    this.windB.Q.value = 1.4;
    const bGain = ctx.createGain();
    bGain.gain.value = 0.12;
    this.loopNoise().connect(this.windA).connect(this.windGain);
    this.loopNoise().connect(this.windB).connect(bGain).connect(this.windGain);
    // Gust LFOs
    for (const [target, depth, rate] of [[this.windA.frequency, 160, 0.07], [this.windGain.gain, 0.25, 0.05], [this.windB.frequency, 500, 0.11]] as const) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const g = ctx.createGain();
      g.gain.value = depth;
      lfo.connect(g).connect(target);
      lfo.start();
    }
    // Distant machinery: sub-bass hum with a slow beating partner, under low-passed noise.
    const rumbleLP = ctx.createBiquadFilter();
    rumbleLP.type = 'lowpass';
    rumbleLP.frequency.value = 70;
    const rumbleG = ctx.createGain();
    rumbleG.gain.value = 0.9;
    this.loopNoise().connect(rumbleLP).connect(rumbleG).connect(bus);
    for (const f of [36.7, 37.15]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.11;
      o.connect(g).connect(bus);
      o.start();
    }
  }

  private buildMusic() {
    const ctx = this.ctx!;
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 500;
    this.padFilter.Q.value = 0.4;
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0.11;
    this.padFilter.connect(this.padGain).connect(this.buses.music);
    this.padGain.connect(this.reverbSend);
    // Glass: high, unstable tone that surfaces with suspicion.
    this.glass = ctx.createGain();
    this.glass.gain.value = 0;
    const g1 = ctx.createOscillator();
    g1.type = 'sine';
    g1.frequency.value = NOTE(86);
    const g2 = ctx.createOscillator();
    g2.type = 'sine';
    g2.frequency.value = NOTE(86) * 1.0071;
    g1.connect(this.glass);
    g2.connect(this.glass);
    this.glass.connect(this.buses.music);
    this.glass.connect(this.reverbSend);
    g1.start();
    g2.start();
  }

  private playChord(notes: number[], at: number, dur: number) {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + dur * 0.35);
    gain.gain.setValueAtTime(1, at + dur * 0.7);
    gain.gain.linearRampToValueAtTime(0, at + dur + 2.5);
    gain.connect(this.padFilter);
    const oscs: OscillatorNode[] = [];
    notes.forEach((n, i) => {
      for (const det of [-7, 6]) {
        const o = ctx.createOscillator();
        o.type = i === 0 ? 'triangle' : 'sawtooth';
        o.frequency.value = NOTE(n);
        o.detune.value = det + (Math.random() - 0.5) * 4;
        const g = ctx.createGain();
        g.gain.value = (i === 0 ? 0.5 : 0.18) / notes.length;
        o.connect(g).connect(gain);
        o.start(at);
        o.stop(at + dur + 2.6);
        oscs.push(o);
      }
    });
    this.padVoices.push({ osc: oscs, gain });
    if (this.padVoices.length > 4) this.padVoices.shift();
  }

  private beat(at: number, strength: number) {
    const ctx = this.ctx!;
    for (const [freq, delay, amp] of [[52, 0, 1], [48, 0.18, 0.6]] as const) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(freq * 1.6, at + delay);
      o.frequency.exponentialRampToValueAtTime(freq, at + delay + 0.08);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at + delay);
      g.gain.exponentialRampToValueAtTime(0.5 * amp * strength, at + delay + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, at + delay + 0.45);
      o.connect(g).connect(this.buses.music);
      o.start(at + delay);
      o.stop(at + delay + 0.5);
    }
  }

  /** Lookahead scheduler for the score. */
  private schedule() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (this.musicOn && now + 0.2 >= this.nextChordAt) {
      const at = Math.max(now + 0.05, this.nextChordAt);
      const dur = 9 - this.mood.pressure * 3;
      this.playChord(PROGRESSION[this.chordIndex % PROGRESSION.length]!, at, dur);
      this.chordIndex++;
      this.nextChordAt = at + dur;
    }
    if (this.pulseOn && now + 0.2 >= this.nextBeatAt) {
      const at = Math.max(now + 0.05, this.nextBeatAt);
      const bpm = 46 + this.mood.pressure * 34;
      this.beat(at, 0.35 + this.mood.pressure * 0.65);
      this.nextBeatAt = at + 60 / bpm;
    }
  }

  // ------------------------------------------------------------- controls
  private ramp(p: AudioParam, v: number, seconds: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    p.cancelScheduledValues(ctx.currentTime);
    p.setValueAtTime(p.value, ctx.currentTime);
    p.linearRampToValueAtTime(v, ctx.currentTime + Math.max(0.005, seconds));
  }

  fadeAmbience(v: number, seconds: number) {
    if (this.ctx) this.ramp(this.buses.ambience.gain, v, seconds);
  }

  startMusic(seconds = 6) {
    if (!this.ctx) return;
    this.musicOn = true;
    this.nextChordAt = this.ctx.currentTime + 0.1;
    this.ramp(this.buses.music.gain, 0.9, seconds);
  }

  setPulse(on: boolean) {
    if (!this.ctx) return;
    if (on && !this.pulseOn) this.nextBeatAt = this.ctx.currentTime + 0.1;
    this.pulseOn = on;
  }

  setMood(m: Mood) {
    this.mood = m;
    if (!this.ctx) return;
    this.ramp(this.padFilter.frequency, 380 + m.pressure * 1400 + m.trust * 300, 2.5);
    this.ramp(this.glass.gain, m.suspicion * 0.018, 3);
    this.ramp(this.windGain.gain, 0.4 + m.pressure * 0.35, 3);
    this.ramp(this.windA.Q, 0.7 + m.pressure * 2.5, 3);
  }

  /** THE SILENCE: everything gone, instantly but without a click. */
  silence(seconds = 0.12) {
    if (!this.ctx) return;
    this.ramp(this.gate.gain, 0, seconds);
    this.musicOn = false;
    this.pulseOn = false;
    this.holdStop();
  }

  unsilence(seconds = 0.02) {
    if (this.ctx) this.ramp(this.gate.gain, this.muted ? 0 : 1, seconds);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.ramp(this.gate.gain, m ? 0 : 1, 0.2);
  }

  // ------------------------------------------------------------- SFX
  private env(at: number, attack: number, peak: number, decay: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    return g;
  }

  private tone(freq: number, type: OscillatorType, at: number, attack: number, peak: number, decay: number, dest: AudioNode, glideTo?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + attack + decay);
    const g = this.env(at, attack, peak, decay);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + attack + decay + 0.05);
  }

  private noiseHit(at: number, filter: BiquadFilterType, freq: number, q: number, peak: number, decay: number, dest: AudioNode, sweepTo?: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, at);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, at + decay);
    f.Q.value = q;
    const g = this.env(at, 0.004, peak, decay);
    src.connect(f).connect(g).connect(dest);
    src.start(at, Math.random() * 3);
    src.stop(at + decay + 0.1);
  }

  select() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(720, 'sine', t, 0.003, 0.05, 0.12, this.buses.sfx);
    this.noiseHit(t, 'highpass', 4000, 0.5, 0.03, 0.03, this.buses.sfx);
  }

  holdStart(seconds: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.holdStop();
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(55, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(110, ctx.currentTime + seconds);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(120, ctx.currentTime);
    lp.frequency.exponentialRampToValueAtTime(900, ctx.currentTime + seconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + seconds);
    o.connect(lp).connect(g).connect(this.buses.sfx);
    o.start();
    this.holdOsc = o;
    this.holdGain = g;
  }

  holdStop() {
    const ctx = this.ctx;
    if (!ctx || !this.holdOsc || !this.holdGain) return;
    this.holdGain.gain.cancelScheduledValues(ctx.currentTime);
    this.holdGain.gain.setValueAtTime(this.holdGain.gain.value, ctx.currentTime);
    this.holdGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.08);
    this.holdOsc.stop(ctx.currentTime + 0.1);
    this.holdOsc = null;
    this.holdGain = null;
  }

  /** The lock: a heavy mechanism seating home. */
  lock() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.holdStop();
    const t = ctx.currentTime;
    this.tone(70, 'sine', t, 0.004, 0.9, 0.35, this.buses.sfx, 38);
    this.noiseHit(t, 'lowpass', 900, 0.8, 0.5, 0.12, this.buses.sfx, 200);
    this.tone(1320, 'triangle', t + 0.012, 0.002, 0.05, 0.6, this.reverbSend);
  }

  tick() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.tone(1800, 'sine', ctx.currentTime, 0.002, 0.025, 0.05, this.buses.sfx);
  }

  transmission() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.noiseHit(t, 'bandpass', 2400, 2, 0.05, 0.25, this.buses.sfx);
    this.tone(220, 'sine', t, 0.01, 0.03, 0.4, this.reverbSend);
  }

  /** A city goes dark: a far-off electrical crack and the hum cutting out. */
  cityOut() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.noiseHit(t, 'bandpass', 1800, 3, 0.07, 0.09, this.reverbSend);
    this.tone(120, 'sawtooth', t, 0.005, 0.03, 0.5, this.buses.sfx, 40);
  }

  /** The mind duel. Read: a low, close minor second. Fooled: an open, rising fifth. */
  readSting(hit: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    if (hit) {
      this.tone(55, 'sine', t, 0.01, 0.5, 1.6, this.buses.sfx);
      this.tone(58.27, 'sine', t, 0.01, 0.42, 1.6, this.buses.sfx);
      this.tone(440, 'triangle', t + 0.02, 0.005, 0.05, 1.8, this.reverbSend, 415);
    } else {
      this.tone(330, 'sine', t, 0.02, 0.09, 1.2, this.reverbSend);
      this.tone(495, 'sine', t + 0.12, 0.02, 0.08, 1.4, this.reverbSend);
      this.tone(660, 'sine', t + 0.24, 0.02, 0.06, 1.6, this.reverbSend);
    }
  }

  /** An order ticked off: a short, bright two-note rise, a reward you can hear. */
  orderDone() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(587.33, 'triangle', t, 0.005, 0.07, 0.9, this.reverbSend);
    this.tone(880, 'triangle', t + 0.11, 0.005, 0.08, 1.4, this.reverbSend);
    this.tone(1174.66, 'sine', t + 0.11, 0.005, 0.03, 1.8, this.reverbSend);
  }

  /** A file opening: low paper-like rustle under one held tone. */
  fileOpen() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.noiseHit(t, 'bandpass', 2400, 1.2, 0.05, 0.5, this.buses.sfx, 900);
    this.tone(220, 'sine', t + 0.05, 0.3, 0.07, 3.2, this.reverbSend);
    this.tone(329.63, 'sine', t + 0.35, 0.3, 0.05, 3.0, this.reverbSend);
  }

  /** The reveal: one enormous, distant impact. */
  reveal(weight: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(48, 'sine', t, 0.006, 0.9 * weight, 2.8, this.buses.sfx, 28);
    this.noiseHit(t, 'lowpass', 300, 0.7, 0.5 * weight, 3.5, this.buses.sfx, 60);
    this.noiseHit(t, 'bandpass', 900, 1.0, 0.18 * weight, 1.4, this.reverbSend, 200);
  }

  catastrophe() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(40, 'sine', t, 0.02, 1.0, 7.0, this.buses.sfx, 22);
    this.noiseHit(t, 'lowpass', 4000, 0.5, 0.9, 9.0, this.buses.sfx, 80);
    this.noiseHit(t + 0.3, 'bandpass', 600, 0.6, 0.5, 8.0, this.reverbSend, 120);
  }

  /** The dawn: an open fifth swelling slowly out of nothing. */
  dawn() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const [n, a] of [[50, 0.12], [57, 0.09], [62, 0.07], [69, 0.035]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = NOTE(n);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(a, t + 6);
      g.gain.setValueAtTime(a, t + 14);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 24);
      o.connect(g);
      g.connect(this.buses.sfx);
      g.connect(this.reverbSend);
      o.start(t);
      o.stop(t + 25);
    }
  }

  /** Soft radio carrier under subtitles when no voice audio is available. */
  presence(seconds: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1400;
    f.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.012, t + 0.3);
    g.gain.setValueAtTime(0.012, t + seconds);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.4);
    src.connect(f).connect(g).connect(this.buses.voice);
    src.start(t, Math.random() * 3);
    src.stop(t + seconds + 0.5);
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    void this.ctx?.close();
  }
}
