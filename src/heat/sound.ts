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
  private out!: GainNode;
  private engA!: OscillatorNode;
  private engB!: OscillatorNode;
  private engGain!: GainNode;
  private engLp!: BiquadFilterNode;
  private siren!: OscillatorNode;
  private sirenGain!: GainNode;
  private skidGain!: GainNode;
  private sirenPhase = 0;
  muted = false;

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
    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 0.7;
    this.out.connect(ctx.destination);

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
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.fx.setMuted(m);
    if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.05);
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

  silence() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engGain.gain.setTargetAtTime(0, t, 0.2);
    this.sirenGain.gain.setTargetAtTime(0, t, 0.2);
    this.skidGain.gain.setTargetAtTime(0, t, 0.05);
  }
}
