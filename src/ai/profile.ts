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
    const rx = p.reactMoves && p.reactMoves.E && p.reactMoves.S && p.reactMoves.D ? p.reactMoves : base.reactMoves;
    return { ...base, ...p, roundMoves: rm, reactMoves: rx };
  } catch {
    return emptyProfile();
  }
}

export function recordEncounter(profile: Profile, game: GameState, now = new Date()): Profile {
  const moveCounts = { ...profile.moveCounts };
  const roundMoves = (profile.roundMoves ?? emptyProfile().roundMoves).map((d) => ({ ...d }));
  const base = emptyProfile().reactMoves;
  const reactMoves = { E: { ...(profile.reactMoves?.E ?? base.E) }, S: { ...(profile.reactMoves?.S ?? base.S) }, D: { ...(profile.reactMoves?.D ?? base.D) } };
  game.history.forEach((r, j) => {
    if (j > 0) reactMoves[game.history[j - 1]!.adversary][r.player] += 1;
  });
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
    reactMoves,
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
