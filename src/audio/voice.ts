import type { AudioDirector } from './audioDirector';

/**
 * Voice playback. Every adversary line is enumerable (src/ai/phrases.ts), so
 * scripts/render-voice.ts can pre-render them all with ElevenLabs into
 * public/voice/<id>.mp3 plus manifest.json. At runtime:
 *   1. manifest hit  -> decode and play the ElevenLabs recording
 *   2. miss / error  -> subtitles only, paced like speech, with a faint carrier tone
 * The game never waits on the network for more than VOICE_TIMEOUT_MS.
 */
export interface Manifest {
  voice: string;
  model: string;
  generated: string;
  lines: Record<string, string>; // lineId -> file
}

const VOICE_TIMEOUT_MS = 2500;

/** Stable line id: FNV-1a of the exact text. Shared with the render script. */
export function lineId(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Reading time when there is no audio: ~2.5 words/s plus breath for punctuation. */
export function speechSeconds(text: string): number {
  const words = text.trim().split(/\s+/).length;
  const pauses = (text.match(/[.,?;:]/g) ?? []).length;
  return Math.max(1.6, words / 2.5 + pauses * 0.22 + 0.4);
}

export interface Spoken {
  /** Seconds the line will take. */
  duration: number;
  /** True if an actual voice recording is playing. */
  voiced: boolean;
  done: Promise<void>;
  stop(): void;
}

export class VoicePlayer {
  private manifest: Manifest | null = null;
  private cache = new Map<string, AudioBuffer>();
  private current: AudioBufferSourceNode | null = null;

  constructor(private audio: AudioDirector, private base = './voice/') {}

  get available(): boolean {
    return !!this.manifest && Object.keys(this.manifest.lines).length > 0;
  }

  get info(): string {
    return this.manifest ? `${this.manifest.voice} · ${this.manifest.model} · ${Object.keys(this.manifest.lines).length} lines` : 'no voice manifest (subtitles only)';
  }

  async load(): Promise<void> {
    try {
      const res = await withTimeout(fetch(this.base + 'manifest.json', { cache: 'no-cache' }), VOICE_TIMEOUT_MS);
      if (!res.ok) return;
      const m = (await res.json()) as Manifest;
      if (m && typeof m.lines === 'object') this.manifest = m;
    } catch {
      this.manifest = null;
    }
  }

  /** Decode ahead of time so playback starts instantly. */
  async preload(texts: string[]): Promise<void> {
    await Promise.all(texts.map((t) => this.buffer(t).catch(() => null)));
  }

  private async buffer(text: string): Promise<AudioBuffer | null> {
    const ctx = this.audio.ctx;
    const file = this.manifest?.lines[lineId(text)];
    if (!ctx || !file) return null;
    const hit = this.cache.get(file);
    if (hit) return hit;
    const res = await withTimeout(fetch(this.base + file), VOICE_TIMEOUT_MS);
    if (!res.ok) return null;
    const buf = await ctx.decodeAudioData(await res.arrayBuffer());
    this.cache.set(file, buf);
    return buf;
  }

  async speak(text: string): Promise<Spoken> {
    this.stop();
    let buf: AudioBuffer | null = null;
    try {
      buf = await this.buffer(text);
    } catch {
      buf = null;
    }
    const ctx = this.audio.ctx;
    const bus = this.audio.voiceBus;
    if (buf && ctx && bus) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(bus);
      const send = this.audio.voiceReverb;
      if (send) {
        const g = ctx.createGain();
        g.gain.value = 0.35;
        src.connect(g).connect(send);
      }
      this.current = src;
      // Also resolve on the wall clock: if the browser holds audio suspended, onended never fires.
      const done = new Promise<void>((resolve) => {
        src.onended = () => resolve();
        window.setTimeout(resolve, buf!.duration * 1000 + 400);
      });
      src.start();
      return { duration: buf.duration, voiced: true, done, stop: () => this.stop() };
    }
    const duration = speechSeconds(text);
    this.audio.presence(duration);
    let cancel = () => {};
    const done = new Promise<void>((resolve) => {
      const id = window.setTimeout(resolve, duration * 1000);
      cancel = () => {
        clearTimeout(id);
        resolve();
      };
    });
    return { duration, voiced: false, done, stop: cancel };
  }

  stop() {
    try {
      this.current?.stop();
    } catch {
      /* already stopped */
    }
    this.current = null;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      },
    );
  });
}
