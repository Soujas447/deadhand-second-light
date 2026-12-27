/**
 * Pre-render the adversary's entire vocabulary with ElevenLabs.
 *
 *   ELEVENLABS_API_KEY=...  ELEVENLABS_VOICE_ID=...  npm run voice:render -- --yes
 *
 * Optional: ELEVENLABS_MODEL (default eleven_multilingual_v2), --limit N, --only <id>.
 * Writes public/voice/<id>.mp3 and public/voice/manifest.json. Idempotent:
 * existing files are skipped, so an interrupted run can be resumed.
 * The key is read from the environment only and is never written anywhere.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Manifest } from '../src/audio/voice';
import type { Persona } from '../src/ai/types';
import { catalog } from './voice-catalog';
import { lineId } from '../src/audio/voice';
import { allRadioLines } from '../src/heat/radio';

// Secrets live in .env.local (gitignored), never in the repo or the browser bundle.
try {
  process.loadEnvFile('.env.local');
} catch {
  /* no .env.local: fall back to the shell environment */
}
const KEY = process.env.ELEVENLABS_API_KEY;
const VOICE = process.env.ELEVENLABS_VOICE_ID;
const MODEL = process.env.ELEVENLABS_MODEL ?? 'eleven_multilingual_v2';
const args = process.argv.slice(2);
/** --heat: render the HEAT police-AI radio lines into public/voice/heat/ */
const HEAT = args.includes('--heat');
const OUT = HEAT ? join(process.cwd(), 'public', 'voice', 'heat') : join(process.cwd(), 'public', 'voice');
const limit = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity;
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;

/**
 * One voice, three deliveries. The character evolves; the voice stays the same person.
 * DIPLOMAT warm and measured; ANALYST precise and even; WITNESS quiet, slower, more variable.
 */
const SETTINGS: Record<Persona, { stability: number; similarity_boost: number; style: number; speed: number }> = {
  DIPLOMAT: { stability: 0.55, similarity_boost: 0.8, style: 0.22, speed: 0.95 },
  ANALYST: { stability: 0.72, similarity_boost: 0.8, style: 0.08, speed: 1.0 },
  WITNESS: { stability: 0.42, similarity_boost: 0.82, style: 0.38, speed: 0.88 },
};

async function render(text: string, persona: Persona): Promise<Buffer> {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(VOICE!)}?output_format=mp3_44100_128`;
  // HEAT: the police AI, cool and sure of itself
  const s = HEAT ? { stability: 0.62, similarity_boost: 0.8, style: 0.15, speed: 1.0 } : SETTINGS[persona];
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'xi-api-key': KEY!, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text,
        model_id: MODEL,
        voice_settings: { stability: s.stability, similarity_boost: s.similarity_boost, style: s.style, use_speaker_boost: true, speed: s.speed },
      }),
    });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    const body = await res.text();
    if (res.status === 429 || res.status >= 500) {
      const wait = 1500 * attempt;
      console.warn(`  ${res.status}, retrying in ${wait} ms`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    throw new Error(`ElevenLabs ${res.status}: ${body.slice(0, 300)}`);
  }
  throw new Error('ElevenLabs: too many retries');
}

async function main() {
  const source = HEAT ? allRadioLines().map((text) => ({ id: lineId(text), text, persona: 'ANALYST' as Persona })) : catalog();
  const entries = source.filter((e) => !only || e.id === only).slice(0, limit);
  const chars = entries.reduce((s, e) => s + e.text.length, 0);
  console.log(`${entries.length} lines, ${chars} characters, model ${MODEL}`);
  if (!KEY || !VOICE) {
    console.error('Set ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID (see README › Voice).');
    process.exit(1);
  }
  if (!args.includes('--yes')) {
    console.error('Dry run. Re-run with --yes to spend credits.');
    process.exit(0);
  }
  mkdirSync(OUT, { recursive: true });
  const manifestPath = join(OUT, 'manifest.json');
  const manifest: Manifest = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest)
    : { voice: VOICE, model: MODEL, generated: '', lines: {} };
  let done = 0;
  for (const e of entries) {
    const file = `${e.id}.mp3`;
    if (existsSync(join(OUT, file)) && manifest.lines[e.id]) {
      done++;
      continue;
    }
    process.stdout.write(`[${++done}/${entries.length}] ${e.persona.padEnd(8)} ${e.text}\n`);
    const audio = await render(e.text, e.persona);
    writeFileSync(join(OUT, file), audio);
    manifest.lines[e.id] = file;
    manifest.generated = new Date().toISOString();
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  }
  manifest.voice = VOICE;
  manifest.model = MODEL;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`Done. ${Object.keys(manifest.lines).length} lines in ${manifestPath}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
