import type { Move } from './types';

/**
 * Commit-reveal sealing. The adversary's move is hashed with a nonce before the
 * player decides; at reveal anyone can recompute the hash to verify the move
 * was not changed after the player's choice.
 *
 * Uses SHA-256 via WebCrypto when available (browser secure context / Node 20+),
 * otherwise falls back to a synchronous FNV-1a based digest (clearly weaker; only
 * used when crypto.subtle is missing, e.g. plain-http hosting).
 */
export function sealPayload(move: Move, round: number, nonce: string): string {
  return `${move}|${round}|${nonce}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return 'fnv:' + fnvHex(text);
}

function fnvHex(text: string): string {
  let out = '';
  for (let k = 0; k < 4; k++) {
    let h = 0x811c9dc5 ^ (k * 0x9e3779b9);
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    out += (h >>> 0).toString(16).padStart(8, '0');
  }
  return out;
}

export async function seal(move: Move, round: number, nonce: string): Promise<string> {
  return sha256Hex(sealPayload(move, round, nonce));
}

export async function verifySeal(hash: string, move: Move, round: number, nonce: string): Promise<boolean> {
  return (await seal(move, round, nonce)) === hash;
}

/** A separate, domain-tagged commitment for the adversary's guess of the player's move. */
export async function sealPrediction(move: Move, round: number, nonce: string): Promise<string> {
  return sha256Hex(`PREDICT|${sealPayload(move, round, nonce)}`);
}

export async function verifyPrediction(hash: string, move: Move, round: number, nonce: string): Promise<boolean> {
  return (await sealPrediction(move, round, nonce)) === hash;
}
