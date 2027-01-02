import { emptyMemory, isMemory, type HeatMemory } from './brain';

/**
 * DARE A FRIEND: your police file, packed into a link. Whoever opens it hunts YOUR twin three times,
 * so the question becomes how well they know you. No server and no account: the file sits after the #,
 * which browsers do not send over the network. It holds driving counts only, nothing about who you are.
 */
export const DARE_ROUNDS = 3;
const TAG = '#dare=';

const pack = (m: HeatMemory): number[] => [
  1, m.getaways, m.last, m.nearestTaken, m.repeats, m.repeatChances, m.feints ?? 0, m.feintChances ?? 0,
  ...m.tally, ...m.exits, ...m.ranks, ...m.score, ...m.next.flat(), ...(m.swap?.flat() ?? Array<number>(16).fill(0)), ...(m.offs ?? [0, 0, 0, 0]),
];
const LEN = pack(emptyMemory()).length;

export function dareHash(m: HeatMemory): string {
  const text = JSON.stringify(pack(m).map((n) => Math.round(n * 100) / 100));
  return TAG + btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A link comes from outside: anything that is not exactly a police file gives null. */
export function readDare(hash: string): HeatMemory | null {
  if (!hash.startsWith(TAG) || hash.length > 2000) return null;
  let a: unknown;
  try {
    a = JSON.parse(atob(hash.slice(TAG.length).replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return null;
  }
  if (!Array.isArray(a) || a.length !== LEN || a[0] !== 1) return null;
  if (!a.every((n, i) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e5 && (n >= 0 || i === 2 || (i >= 20 && i < 25)))) return null;
  const n = a as number[];
  const four = (i: number) => n.slice(i, i + 4) as [number, number, number, number];
  const grid = (i: number) => [0, 1, 2, 3].map((r) => four(i + r * 4) as number[]);
  const m: HeatMemory = {
    ...emptyMemory(), getaways: n[1]!, last: n[2] as HeatMemory['last'], nearestTaken: n[3]!, repeats: n[4]!, repeatChances: n[5]!, feints: n[6]!, feintChances: n[7]!,
    tally: four(8), exits: four(12), ranks: four(16), score: n.slice(20, 25), next: grid(25), swap: grid(41), offs: four(57),
  };
  return isMemory(m) && Number.isInteger(m.getaways) && m.getaways >= 2 ? m : null;
}
