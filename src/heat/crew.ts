/**
 * THE CREW: after each bank you hire one of three specialists for the rest of
 * the night. Most of them bend the police AI rather than the car, so a night
 * becomes a plan against it: blind its live read, leak its roadblocks, poison
 * its bluff file, or make lying pay. Pure data and maths, no DOM.
 */
export type CrewId = 'ghostwire' | 'insider' | 'static' | 'liar' | 'shadow' | 'scout' | 'mechanic' | 'tank';

export interface Crew {
  id: CrewId;
  name: string;
  /** who they are, in two or three words */
  role: string;
  /** what they do, in one line */
  does: string;
  /** whether it works on the AI (shown as a tag) */
  ai: boolean;
}

export const CREW: readonly Crew[] = [
  { id: 'ghostwire', name: 'GHOSTWIRE', role: 'radio hacker', does: 'Its live read of your heading starts 3 s late every chase.', ai: true },
  { id: 'insider', name: 'INSIDE MAN', role: 'dirty dispatcher', does: 'Every roadblock shows on your map the moment the alarm sounds.', ai: true },
  { id: 'static', name: 'STATIC', role: 'data wiper', does: 'Wipes its bluff file for the night: it cannot use your old fakes against you.', ai: true },
  { id: 'liar', name: 'THE LIAR', role: 'con artist', does: 'Faking them out pays ×2.5 instead of ×1.5.', ai: true },
  { id: 'shadow', name: 'SHADOW', role: 'night driver', does: 'Police lose sight of you after 1.5 s instead of 2.5 s.', ai: false },
  { id: 'scout', name: 'SCOUT', role: 'lookout', does: 'You spot roadblocks from 250 m instead of 105 m.', ai: false },
  { id: 'mechanic', name: 'MECHANIC', role: 'pit boss', does: 'Take 30% less damage. The garage repairs 60% instead of 40%.', ai: false },
  { id: 'tank', name: 'BIG TANK', role: 'fuel man', does: 'Nitro refills 50% faster.', ai: false },
];

/** Everything the crew changes, as numbers the game reads. */
export interface Mods {
  /** seconds out of sight before police lose you */
  sightLost: number;
  /** metres at which you spot a roadblock */
  spot: number;
  /** damage multiplier */
  armor: number;
  /** garage repair between banks, in hit points */
  repair: number;
  /** nitro refill multiplier */
  nitro: number;
  /** payout multiplier for faking them out */
  bait: number;
  /** extra seconds before its live read starts */
  settle: number;
  /** roadblocks revealed at the alarm */
  leak: boolean;
  /** its bluff model sees no history */
  blindBluff: boolean;
}

export function mods(crew: readonly CrewId[]): Mods {
  const has = (id: CrewId) => crew.includes(id);
  return {
    sightLost: has('shadow') ? 1.5 : 2.5,
    spot: has('scout') ? 250 : 105,
    armor: has('mechanic') ? 0.7 : 1,
    repair: has('mechanic') ? 60 : 40,
    nitro: has('tank') ? 1.5 : 1,
    bait: has('liar') ? 2.5 : 1.5,
    settle: has('ghostwire') ? 3 : 0,
    leak: has('insider'),
    blindBluff: has('static'),
  };
}

/**
 * Three specialists you have not hired yet, drawn with rng (seeded on the
 * daily heist, so everyone gets the same offers). At least one works on the AI.
 */
export function offer(hired: readonly CrewId[], rng: () => number): Crew[] {
  const pool = CREW.filter((c) => !hired.includes(c.id));
  const out: Crew[] = [];
  while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]!);
  if (out.length && !out.some((c) => c.ai)) {
    const ai = pool.filter((c) => c.ai);
    if (ai.length) out[out.length - 1] = ai[Math.floor(rng() * ai.length)]!;
  }
  return out;
}
