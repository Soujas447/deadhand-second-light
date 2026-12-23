/**
 * Renders one short audition line per candidate voice into voice-samples/ (gitignored).
 * Costs ~len(line) x model multiplier credits per voice. `npx tsx scripts/voice-samples.ts`
 */
import { mkdirSync, writeFileSync } from 'node:fs';

try {
  process.loadEnvFile('.env.local');
} catch {
  /* shell env */
}
const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) throw new Error('ELEVENLABS_API_KEY missing');
const MODEL = process.env.ELEVENLABS_MODEL_SAMPLE ?? 'eleven_v4_turbo';
const LINE = 'You said that in the third round. You lied. ... I will remember you.';
const VOICES: Record<string, string> = {
  river: 'SAz9YHcvj6GT2YYXdXww',
  lily: 'pFZP5JQG7iQjIQuC4Bku',
  daniel: 'onwK4e9ZLuTAKqWW03F9',
};
mkdirSync('voice-samples', { recursive: true });
for (const [name, id] of Object.entries(VOICES)) {
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${id}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({ text: LINE, model_id: MODEL, voice_settings: { stability: 0.62, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true, speed: 0.9 } }),
  });
  if (!r.ok) {
    console.log(`${name}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    continue;
  }
  const buf = Buffer.from(await r.arrayBuffer());
  writeFileSync(`voice-samples/${name}.mp3`, buf);
  console.log(`${name}: voice-samples/${name}.mp3 (${(buf.length / 1024).toFixed(0)} KB)`);
}
