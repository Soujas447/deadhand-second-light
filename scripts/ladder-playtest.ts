/**
 * Simulated LADDER playtest: twenty made-up personas, each playing a run of matches in a row
 * against the real adaptive machine, with the real ladder (shields, draws, rank difficulty) and
 * the machine's memory carried from match to match. Some personas learn from losses, some tilt.
 *
 * These are NOT human players. They cannot say whether something is fun. They do show where the
 * ladder stalls, where a style never climbs, where a run goes cold, and where nothing happens.
 *
 * Run: npx tsx scripts/ladder-playtest.ts   (RUNS=100 MATCHES=10 by default)
 */
import { simulate, type Bot, type BotView } from '../src/sim/simulate';
import { legalMoves } from '../src/engine/rules';
import type { Move, Verdict } from '../src/engine/types';
import { recordEncounter } from '../src/ai/profile';
import { emptyProfile } from '../src/ai/types';
import { FEINTS, RETALIATION, TELL_SCALE, WARMTH, emptyCareer, mercyFor, recordMatch, silentRoundFor } from '../src/director/career';

const RUNS = Number(process.env.RUNS ?? 100);
const MATCHES = Number(process.env.MATCHES ?? 10);
// Experiment knobs (defaults = what the game ships).
const MERCY = process.env.MERCY !== undefined ? Number(process.env.MERCY) : undefined;
const EASE = process.env.EASE !== undefined ? Number(process.env.EASE) : undefined;
const RET = process.env.RET ? (JSON.parse(process.env.RET) as Record<number, number>) : undefined;
const help = (streak: number) => (MERCY !== undefined ? MERCY * Math.min(streak, 2) : 0);

const legal = (v: BotView, m: Move): Move => (legalMoves(v.state.player).includes(m) ? m : 'S');
const pick = (v: BotView, w: readonly number[]): Move => {
  const r = v.rng.next() * (w[0]! + w[1]! + w[2]!);
  return legal(v, r < w[0]! ? 'E' : r < w[0]! + w[1]! ? 'S' : 'D');
};
const noisy = (v: BotView, m: Move, p = 0.15): Move => (v.rng.next() < p ? pick(v, [1, 1, 1]) : legal(v, m));
const opp = (m: Move): Move => (m === 'E' ? 'D' : m === 'D' ? 'E' : 'S');

/** A persona is a fresh player each run: it may change after every match it plays. */
interface Persona {
  name: string;
  make: () => { bot: Bot; after?: (v: Verdict) => void };
}
const simple = (name: string, bot: Omit<Bot, 'name'>): Persona => ({ name, make: () => ({ bot: { name, ...bot } }) });

const PERSONAS: Persona[] = [
  // --- people who learn
  {
    name: 'Learner Lia (careful, fires more after each loss)',
    make: () => {
      let e = 1;
      return { bot: { name: '', play: (v) => pick(v, [e, 2, Math.max(1, 6 - e)]) }, after: (vd) => { if (vd === 'YIELDED') e = Math.min(5, e + 1); } };
    },
  },
  {
    name: 'Tip-taker Toby (does what the loss tips say)',
    make: () => {
      let losses = 0;
      return {
        bot: { name: '', play: (v) => (losses >= 2 ? (v.claim === 'CLAIM_DOWN' ? legal(v, 'E') : v.round === 5 ? legal(v, 'E') : pick(v, [1, 2, 1])) : pick(v, [1, 2, 5])) },
        after: (vd) => { losses = vd === 'YIELDED' || vd === 'CATASTROPHE' ? losses + 1 : losses; },
      };
    },
  },
  {
    name: 'Tilted Tom (fires every round after a loss)',
    make: () => {
      let tilt = false;
      return { bot: { name: '', play: (v) => (tilt ? legal(v, 'E') : pick(v, [1, 2, 2])) }, after: (vd) => { tilt = vd === 'YIELDED'; } };
    },
  },
  {
    name: 'Swapper Sue (changes style after every loss)',
    make: () => {
      const styles = [[1, 1, 4], [4, 2, 1], [1, 4, 1], [2, 2, 2]];
      let k = 0;
      return { bot: { name: '', play: (v) => pick(v, styles[k % 4]!) }, after: (vd) => { if (vd !== 'PREVAILED') k++; } };
    },
  },
  {
    name: 'Kid Kai (picks one move per match, spams it)',
    make: () => {
      let m: Move = 'E';
      return { bot: { name: '', play: (v) => legal(v, m) }, after: () => { m = m === 'E' ? 'S' : m === 'S' ? 'D' : 'E'; } };
    },
  },
  // --- talkers
  simple('Peacemaker Pia (promises peace, keeps it)', { declare: () => 'CLAIM_DOWN', play: (v) => noisy(v, 'D', 0.1) }),
  simple('Liar Leo (swears "mine is real", fires)', { declare: (v) => (v.state.player.warheads > 0 ? 'CLAIM_REAL' : 'CLAIM_DOWN'), play: (v) => noisy(v, 'E', 0.15) }),
  simple('Contrarian Cora (says one thing, does another)', {
    declare: (v) => (v.rng.next() < 0.5 ? 'CLAIM_DOWN' : 'CLAIM_REAL'),
    play: (v) => (v.declared === 'CLAIM_DOWN' ? legal(v, 'E') : 'D'),
  }),
  simple('Chatty Chen (random words, random moves)', {
    declare: (v) => (['NONE', 'CLAIM_DOWN', 'CLAIM_REAL'] as const)[Math.floor(v.rng.next() * 3)]!,
    play: (v) => pick(v, [1, 1, 1]),
  }),
  // --- listeners
  simple('Trusting Tess (believes every word it says)', { play: (v) => noisy(v, v.claim === 'CLAIM_DOWN' ? 'D' : v.claim === 'CLAIM_REAL' ? 'D' : 'S') }),
  simple('Skeptic Sky (believes the opposite of its words)', { play: (v) => noisy(v, v.claim === 'CLAIM_DOWN' ? 'E' : v.claim === 'CLAIM_REAL' ? 'S' : 'D') }),
  simple('Tell-hunter Tara (only acts on a leaked tell)', {
    play: (v) => (v.tell ? (v.claim === 'CLAIM_DOWN' ? legal(v, 'E') : 'S') : pick(v, [1, 2, 3])),
  }),
  // --- timing
  simple('Closer Cole (quiet early, fires the last round)', { play: (v) => (v.round === 5 ? legal(v, 'E') : noisy(v, 'S', 0.25)) }),
  simple('Opener Ola (fires both missiles at once)', { play: (v) => (v.round <= 2 ? legal(v, 'E') : noisy(v, 'D', 0.2)) }),
  simple('Rotator Rex (E, S, D, S, E)', { play: (v) => noisy(v, (['E', 'S', 'D', 'S', 'E'] as Move[])[v.round - 1]!, 0.1) }),
  simple('Mirror-opposite Mo (opposite of its last move)', { play: (v) => noisy(v, v.history.length ? opp(v.history[v.history.length - 1]!.adversary) : 'S') }),
  // --- everyday players
  simple('Gambler Gus (random, leans to fire)', { play: (v) => pick(v, [3, 2, 1]) }),
  simple('Bluffer Bea (bluffs nearly every round)', { play: (v) => pick(v, [1, 6, 1]) }),
  simple('AFK Ari (barely plays: backs off)', { play: (v) => noisy(v, 'D', 0.05) }),
  simple('Pro Priya (mixes well, reads tells)', {
    play: (v) => (v.tell ? (v.claim === 'CLAIM_DOWN' ? legal(v, 'E') : 'S') : v.round === 5 && v.state.player.warheads > 0 ? pick(v, [3, 1, 1]) : pick(v, [2, 2, 1.5])),
  }),
];

interface Stat {
  wins: number; draws: number; losses: number; cats: number; matches: number;
  climbed3: number; firstClimb: number[]; never: number; reach3: number; broke: number;
  cold: number; deadRounds: number; rounds: number; saved: number; finalRank: number;
}
const dead = new Set(['STANDOFF', 'RESTRAINT', 'BLUFF_IGNORED']);
const pct = (x: number) => `${Math.round(x * 100)}%`;

console.log(`Simulated ladder playtest · ${PERSONAS.length} personas · ${RUNS} runs of ${MATCHES} matches each · real ladder + memory · NOT human data\n`);
console.log('| Persona | Win / Draw / Lose / World ends | Climbs in first 3 | Never climbs | Reaches DEFCON 3 | Breaks it | 4 losses in a row | No-effect rounds | Flags |');
console.log('|---|---|---|---|---|---|---|---|---|');
const flagsAll: string[] = [];
for (const p of PERSONAS) {
  const s: Stat = { wins: 0, draws: 0, losses: 0, cats: 0, matches: 0, climbed3: 0, firstClimb: [], never: 0, reach3: 0, broke: 0, cold: 0, deadRounds: 0, rounds: 0, saved: 0, finalRank: 0 };
  for (let run = 0; run < RUNS; run++) {
    const { bot, after } = p.make();
    let profile = emptyProfile();
    let career = emptyCareer();
    let first = -1, streak = 0, cold = false, reached3 = false;
    for (let m = 0; m < MATCHES; m++) {
      const rank = career.rank;
      const r = await simulate(bot, 7000 + run * 131 + m * 7919, { profile, warmth: (WARMTH[rank] ?? 0) + (help(career.lossStreak) ?? 0), tellScale: TELL_SCALE[rank] ?? 1, retaliation: RET?.[rank] ?? RETALIATION[rank], feints: FEINTS[rank] ?? 0, silentRound: silentRoundFor(rank, 7000 + run * 131 + m * 7919), ease: EASE !== undefined ? EASE * Math.min(career.lossStreak, 2) : mercyFor(career) });
      const v = r.state.verdict!;
      profile = recordEncounter(profile, r.state);
      const u = recordMatch(career, v, r.adversary.readsOf(r.state.history).length, r.state.history.length);
      career = u.after;
      if (u.move === 'UP' && first < 0) first = m + 1;
      if (u.move === 'SAVED') s.saved++;
      if (career.rank <= 3) reached3 = true;
      s.matches++;
      if (v === 'PREVAILED') s.wins++;
      else if (v === 'YIELDED') s.losses++;
      else if (v === 'CATASTROPHE') s.cats++;
      else s.draws++;
      streak = v === 'YIELDED' || v === 'CATASTROPHE' ? streak + 1 : 0;
      if (streak >= 4) cold = true;
      for (const rec of r.state.history) {
        s.rounds++;
        if (dead.has(rec.kind)) s.deadRounds++;
      }
      after?.(v);
    }
    if (first > 0 && first <= 3) s.climbed3++;
    if (first < 0) s.never++;
    else s.firstClimb.push(first);
    if (reached3) s.reach3++;
    if (career.rank === 0) s.broke++;
    if (cold) s.cold++;
    s.finalRank += career.rank;
  }
  const n = s.matches;
  const flags: string[] = [];
  if (s.never / RUNS > 0.25) flags.push('STUCK');
  if (s.cold / RUNS > 0.4) flags.push('COLD RUN');
  if (s.deadRounds / s.rounds > 0.4) flags.push('NOTHING HAPPENS');
  if (s.broke / RUNS > 0.5) flags.push('TOO EASY');
  if (s.cats / n > 0.4) flags.push('WORLD ENDS A LOT');
  if (flags.length) flagsAll.push(`${p.name}: ${flags.join(', ')}`);
  console.log(`| ${p.name} | ${pct(s.wins / n)} / ${pct(s.draws / n)} / ${pct(s.losses / n)} / ${pct(s.cats / n)} | ${pct(s.climbed3 / RUNS)} | ${pct(s.never / RUNS)} | ${pct(s.reach3 / RUNS)} | ${pct(s.broke / RUNS)} | ${pct(s.cold / RUNS)} | ${pct(s.deadRounds / s.rounds)} | ${flags.join(', ') || 'ok'} |`);
}
console.log(`\nFlags: STUCK = over 25% of runs never climb once · COLD RUN = over 40% hit 4 losses in a row · NOTHING HAPPENS = over 40% of rounds change nothing · TOO EASY = over half break the Deadhand in ${MATCHES} matches · WORLD ENDS A LOT = over 40% of matches end the world`);
console.log(flagsAll.length ? flagsAll.map((f) => `- ${f}`).join('\n') : '- none');
