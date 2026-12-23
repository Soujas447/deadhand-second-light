/**
 * npm run voice:list — the complete, enumerable line catalog with persona tags
 * and the ElevenLabs character (credit) cost of rendering all of it.
 */
import { CLAIM_LINES, CLOSING, FINAL_ROUND_OPENER, INTRO_DAILY, INTRO_FIRST, INTRO_RETURNING, VERDICT_LINES, enumerateAllLines } from '../src/ai/phrases';
import type { Persona } from '../src/ai/types';
import { lineId } from '../src/audio/voice';

export interface CatalogEntry {
  id: string;
  text: string;
  persona: Persona;
}

/** Delivery is chosen by persona only — never by whether a line is true. */
export function catalog(): CatalogEntry[] {
  const tag = new Map<string, Persona>();
  for (const t of [...INTRO_FIRST, ...INTRO_RETURNING, ...INTRO_DAILY]) tag.set(t, 'DIPLOMAT');
  for (const [p, claims] of Object.entries(CLAIM_LINES)) for (const arr of Object.values(claims)) for (const t of arr) tag.set(t, p as Persona);
  for (const t of [...FINAL_ROUND_OPENER, ...Object.values(VERDICT_LINES), CLOSING]) tag.set(t, 'WITNESS');
  return enumerateAllLines().map((text) => ({ id: lineId(text), text, persona: tag.get(text) ?? 'ANALYST' }));
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('voice-catalog.ts')) {
  const c = catalog();
  const chars = c.reduce((s, e) => s + e.text.length, 0);
  const ids = new Set(c.map((e) => e.id));
  console.log(`${c.length} lines, ${chars} characters (≈ ElevenLabs credits for one full render), ${ids.size === c.length ? 'no' : 'HAS'} id collisions`);
  const by = c.reduce<Record<string, number>>((m, e) => ((m[e.persona] = (m[e.persona] ?? 0) + 1), m), {});
  console.log('by persona:', by);
  if (process.argv.includes('--print')) for (const e of c) console.log(`${e.id}  ${e.persona.padEnd(8)}  ${e.text}`);
}
