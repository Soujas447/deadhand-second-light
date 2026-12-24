import type { GameState } from '../engine/types';
import { emptyProfile, type Profile } from './types';

const KEY = 'deadhand.profile.v1';

/** Storage abstraction so the AI layer stays testable in Node. */
export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export function loadProfile(store: KV | null): Profile {
  if (!store) return emptyProfile();
  try {
    const raw = store.getItem(KEY);
    if (!raw) return emptyProfile();
    const p = JSON.parse(raw) as Profile;
    if (p.version !== 1 || typeof p.encounters !== 'number') return emptyProfile();
    const base = emptyProfile();
    const rm = Array.isArray(p.roundMoves) && p.roundMoves.length === 5 ? p.roundMoves : base.roundMoves;
    return { ...base, ...p, roundMoves: rm };
  } catch {
    return emptyProfile();
  }
}

export function recordEncounter(profile: Profile, game: GameState, now = new Date()): Profile {
  const moveCounts = { ...profile.moveCounts };
  const roundMoves = (profile.roundMoves ?? emptyProfile().roundMoves).map((d) => ({ ...d }));
  let late = profile.lateEscalations;
  for (const r of game.history) {
    moveCounts[r.player] += 1;
    const slot = roundMoves[r.round - 1];
    if (slot) slot[r.player] += 1;
    if (r.player === 'E' && !r.timedOut && r.decisionMs / r.windowMs >= 0.75) late += 1;
  }
  const last = game.history[game.history.length - 1];
  return {
    ...profile,
    encounters: profile.encounters + 1,
    moveCounts,
    roundMoves,
    finalMoves: last && last.round === game.totalRounds ? [...profile.finalMoves, last.player].slice(-6) : profile.finalMoves,
    lastVerdict: game.verdict,
    lateEscalations: late,
    lastSeen: now.toISOString(),
  };
}

export function saveProfile(store: KV | null, p: Profile): void {
  try {
    store?.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full / disabled: memory is a bonus, never a failure */
  }
}

export function clearProfile(store: KV | null): void {
  try {
    store?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
