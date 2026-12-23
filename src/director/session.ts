import type { Claim, Profile } from '../ai/types';
import type { PlayerDecision } from '../engine/types';

/**
 * Refresh recovery. The run is fully determined by (seed, profile at start,
 * player decisions), so we persist only that and rebuild by deterministic
 * replay. The adversary's sealed move for the round in progress is therefore
 * identical after a refresh: reloading cannot be used to re-roll it.
 */
export interface SessionRecord {
  v: 1;
  seed: number;
  profile: Profile;
  decisions: PlayerDecision[];
  /**
   * What the player said before each seal. Saved the instant it is said, so it
   * can be one longer than `decisions`: a refresh then reuses the pending
   * declaration instead of letting the player re-declare and re-roll the seal.
   */
  declarations?: Claim[];
  /** Ladder rank the match is played at (it changes how readable the machine is). */
  rank?: number;
  /** DAILY: the shared machine of the day (no memory of the player). */
  mode?: 'LADDER' | 'DAILY';
}

const KEY = 'deadhand.session.v1';

export function loadSession(): SessionRecord | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as SessionRecord;
    return s.v === 1 && Array.isArray(s.decisions) ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(s: SessionRecord): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
