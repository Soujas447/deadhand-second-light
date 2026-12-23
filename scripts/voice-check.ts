/**
 * Read-only ElevenLabs check: credits left, model cost multipliers, candidate voices.
 * Spends nothing. `npx tsx scripts/voice-check.ts`
 */
import { enumerateAllLines } from '../src/ai/phrases';

try {
  process.loadEnvFile('.env.local');
} catch {
  /* fall back to shell env */
}
const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) {
  console.error('ELEVENLABS_API_KEY missing (.env.local)');
  process.exit(1);
}
const H = { 'xi-api-key': KEY };
const get = async (path: string) => {
  const r = await fetch(`https://api.elevenlabs.io${path}`, { headers: H });
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json() as Promise<any>;
};

const lines = enumerateAllLines();
const chars = lines.reduce((a, s) => a + s.length, 0);
console.log(`catalog: ${lines.length} lines, ${chars} characters`);

try {
  const sub = await get('/v1/user/subscription');
  console.log(`plan: ${sub.tier} · used ${sub.character_count} / ${sub.character_limit}`);
} catch (e) {
  console.log('subscription:', (e as Error).message);
}
try {
  const models = await get('/v1/models');
  for (const m of models) {
    if (!m.can_do_text_to_speech) continue;
    const mult = m.model_rates?.character_cost_multiplier ?? '?';
    console.log(`model ${m.model_id.padEnd(26)} cost x${mult}  -> ~${typeof mult === 'number' ? Math.ceil(chars * mult) : '?'} credits`);
  }
} catch (e) {
  console.log('models:', (e as Error).message);
}
try {
  const v = await get('/v1/voices');
  for (const x of v.voices) {
    const l = x.labels ?? {};
    console.log(`voice ${x.voice_id}  ${String(x.name).padEnd(28)} ${[l.gender, l.age, l.accent, l.description ?? l.descriptive, l.use_case ?? l.use_case].filter(Boolean).join(', ')}`);
  }
} catch (e) {
  console.log('voices:', (e as Error).message);
}
