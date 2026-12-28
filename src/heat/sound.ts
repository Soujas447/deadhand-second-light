import { ArcadeSound } from '../arcade/sound';

/**
 * HEAT sound. Music and hit effects come from the arcade synth; this adds the
 * continuous car sounds: an engine that revs with speed, a two-tone siren
 * that swells as the nearest cop closes in, and tyre screech when you slide.
 * All synthesized, no audio files.
 */
export class HeatSound {
  readonly fx = new ArcadeSound();
  private ctx: AudioContext | null = null;
  /** main volume and mute */
  private master!: GainNode;
  /** car sounds and effects */
  private out!: GainNode;
  /** the police radio: voice and squelch */
  private voiceBus!: GainNode;
  private fxLevel = 1;
  private voiceLevel = 1;
  private engA!: OscillatorNode;
  private engB!: OscillatorNode;
  private engGain!: GainNode;
  private engLp!: BiquadFilterNode;
  private siren!: OscillatorNode;
  private sirenGain!: GainNode;
  private skidGain!: GainNode;
  private sirenPhase = 0;
  private noiseBuf!: AudioBuffer;
  private rotorGain!: GainNode;
  private boostGain!: GainNode;
  private rotorT = 0;
  muted = false;
  /** master volume, 0..1 (accessibility settings) */
  volume = 1;

  async init() {
    await this.fx.init();
    if (this.ctx) {
      if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7 * this.volume;
    this.master.connect(ctx.destination);
    this.out = ctx.createGain();
    this.out.gain.value = this.fxLevel;
    this.out.connect(this.master);
    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.value = this.voiceLevel;
    this.voiceBus.connect(this.master);

    this.engLp = ctx.createBiquadFilter();
    this.engLp.type = 'lowpass';
    this.engLp.frequency.value = 500;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engA = ctx.createOscillator();
    this.engA.type = 'sawtooth';
    this.engB = ctx.createOscillator();
    this.engB.type = 'square';
    const bGain = ctx.createGain();
    bGain.gain.value = 0.4;
    this.engA.connect(this.engLp);
    this.engB.connect(bGain).connect(this.engLp);
    this.engLp.connect(this.engGain).connect(this.out);
    this.engA.start();
    this.engB.start();

    this.siren = ctx.createOscillator();
    this.siren.type = 'triangle';
    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0;
    this.siren.connect(this.sirenGain).connect(this.out);
    this.siren.start();

    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 3;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    noise.connect(bp).connect(this.skidGain).connect(this.out);
    noise.start();
    this.noiseBuf = buf;

    // helicopter rotor: low noise, chopped by an LFO
    const rn = ctx.createBufferSource();
    rn.buffer = buf;
    rn.loop = true;
    const rlp = ctx.createBiquadFilter();
    rlp.type = 'lowpass';
    rlp.frequency.value = 220;
    const chop = ctx.createGain();
    chop.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 11;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 0.5;
    lfo.connect(lfoAmt).connect(chop.gain);
    lfo.start();
    this.rotorGain = ctx.createGain();
    this.rotorGain.gain.value = 0;
    rn.connect(rlp).connect(chop).connect(this.rotorGain).connect(this.out);
    rn.start();

    // nitro: rushing high noise
    const bn = ctx.createBufferSource();
    bn.buffer = buf;
    bn.loop = true;
    const bhp = ctx.createBiquadFilter();
    bhp.type = 'bandpass';
    bhp.frequency.value = 900;
    bhp.Q.value = 0.7;
    this.boostGain = ctx.createGain();
    this.boostGain.gain.value = 0;
    bn.connect(bhp).connect(this.boostGain).connect(this.out);
    bn.start();
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.fx.setMuted(m);
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.7 * this.volume, this.ctx.currentTime, 0.05);
  }
  setVolume(v: number) {
    this.volume = v;
    this.fx.setVolume(v);
    if (this.ctx && !this.muted) this.master.gain.setTargetAtTime(0.7 * v, this.ctx.currentTime, 0.05);
  }
  /** music, effects and the radio voice, 0..1 each */
  setMix(music: number, fx: number, voice: number) {
    this.fx.setMix(music, fx);
    this.fxLevel = fx;
    this.voiceLevel = voice;
    if (!this.ctx) return;
    this.out.gain.setTargetAtTime(fx, this.ctx.currentTime, 0.05);
    this.voiceBus.gain.setTargetAtTime(voice, this.ctx.currentTime, 0.05);
  }

  /**
   * Sound guide: one soft ping from where you should drive. pan -1 left .. 1 right;
   * ahead pings high and bright, behind pings low, so the ear can steer.
   */
  ping(pan: number, ahead: boolean) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = ahead ? 880 : 440;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    o.connect(g).connect(p).connect(this.out);
    o.start(t);
    o.stop(t + 0.25);
  }

  /** pause menu: every sound stops where it is, and goes on from there */
  pause(on: boolean) {
    this.fx.pause(on);
    if (!this.ctx) return;
    void (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }

  /**
   * Call every frame. speed in m/s, throttle 0..1, slip m/s,
   * copDist metres to the nearest chasing cop (Infinity for none).
   */
  update(dt: number, speed: number, throttle: number, slip: number, copDist: number, active: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // fake gearbox: rpm climbs within each gear, drops at the shift
    const gear = Math.min(4, Math.floor(speed / 13));
    const inGear = (speed - gear * 13) / 13;
    const rpm = 0.25 + 0.75 * Math.min(1, Math.max(0, inGear)) * (gear === 4 ? 0.9 : 1);
    const f = 38 + rpm * 70 + gear * 6;
    this.engA.frequency.setTargetAtTime(f, t, 0.04);
    this.engB.frequency.setTargetAtTime(f * 0.5, t, 0.04);
    this.engLp.frequency.setTargetAtTime(300 + throttle * 1400 + speed * 12, t, 0.08);
    this.engGain.gain.setTargetAtTime(active ? 0.05 + throttle * 0.07 : 0, t, 0.1);
    this.skidGain.gain.setTargetAtTime(active ? Math.min(0.18, Math.max(0, slip - 4) * 0.02) : 0, t, 0.05);
    // US-style wail: sweep up and down
    this.sirenPhase += dt;
    const w = 0.5 + 0.5 * Math.sin(this.sirenPhase * 2.2);
    this.siren.frequency.setTargetAtTime(620 + w * 520, t, 0.03);
    const near = Number.isFinite(copDist) ? Math.max(0, 1 - copDist / 160) : 0;
    this.sirenGain.gain.setTargetAtTime(active ? near * near * 0.09 : 0, t, 0.15);
  }

  /** Rolling thunder after a delay; power 0..1.5. */
  thunder(delay: number, power: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5 * power, t + 0.05);
    g.gain.setValueAtTime(0.25 * power, t + 0.3);
    g.gain.linearRampToValueAtTime(0.4 * power, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.001, t + 3.5);
    src.connect(lp).connect(g).connect(this.out);
    src.start(t);
    src.stop(t + 3.6);
  }

  /** Two short horn blasts from a civilian. */
  honk() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const f of [392, 466]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.01);
      g.gain.setValueAtTime(0.05, t + 0.32);
      g.gain.linearRampToValueAtTime(0, t + 0.36);
      o.connect(g).connect(this.out);
      o.start(t);
      o.stop(t + 0.4);
    }
  }

  /** Continuous layers: rotor loudness 0..1 and nitro on/off. */
  layers(rotor: number, boost: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.rotorT = rotor;
    this.rotorGain.gain.setTargetAtTime(this.rotorT * 0.35, t, 0.3);
    this.boostGain.gain.setTargetAtTime(boost ? 0.12 : 0, t, 0.06);
  }

  silence() {
    this.layers(0, false);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engGain.gain.setTargetAtTime(0, t, 0.2);
    this.sirenGain.gain.setTargetAtTime(0, t, 0.2);
    this.skidGain.gain.setTargetAtTime(0, t, 0.05);
  }

  // ------------------------------------------------------------------ DEADHAND's voice
  private voiceManifest: Record<string, string> | null = null;
  private voiceBufs = new Map<string, AudioBuffer>();
  private voiceSrc: AudioBufferSourceNode | null = null;
  private voiceIn: AudioNode | null = null;

  /** Load the list of pre-rendered lines (ElevenLabs) and decode them ahead of time. */
  async loadVoice(lines: string[], id: (t: string) => string) {
    if (this.voiceManifest || !this.ctx) return;
    const base = `${import.meta.env.BASE_URL}voice/heat/`;
    try {
      const m = (await (await fetch(base + 'manifest.json')).json()) as { lines: Record<string, string> };
      this.voiceManifest = m.lines;
    } catch {
      return;
    }
    const ctx = this.ctx;
    await Promise.all(
      lines.map(async (t) => {
        const f = this.voiceManifest![id(t)];
        if (!f) return;
        try {
          this.voiceBufs.set(t, await ctx.decodeAudioData(await (await fetch(base + f)).arrayBuffer()));
        } catch {
          /* missing line: text only */
        }
      }),
    );
  }

  /** The radio chain: narrow band, a little grit, so it sounds like it comes over a police radio. */
  private radioChain(): AudioNode {
    const ctx = this.ctx!;
    if (this.voiceIn) return this.voiceIn;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 320;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3600;
    const grit = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2) / Math.tanh(2.2);
    }
    grit.curve = curve;
    const g = ctx.createGain();
    g.gain.value = 1.25;
    hp.connect(lp).connect(grit).connect(g).connect(this.voiceBus);
    this.voiceIn = hp;
    return hp;
  }

  private squelch(at: number, len = 0.07) {
    const ctx = this.ctx!;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(0.16, at + 0.01);
    g.gain.linearRampToValueAtTime(0.0001, at + len);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400;
    n.connect(bp).connect(g).connect(this.voiceBus);
    n.start(at, Math.random() * 0.5, len + 0.02);
  }

  /** Speak a line over the radio. Returns false if there is no recording (show text only). */
  speak(text: string): boolean {
    const buf = this.voiceBufs.get(text);
    if (!this.ctx || !buf) return false;
    try {
      this.voiceSrc?.stop();
    } catch {
      /* already stopped */
    }
    const t = this.ctx.currentTime + 0.02;
    this.squelch(t);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.radioChain());
    src.start(t + 0.08);
    this.squelch(t + 0.08 + buf.duration, 0.12);
    this.voiceSrc = src;
    return true;
  }
}
