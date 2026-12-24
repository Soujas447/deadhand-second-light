import { Adversary, type Line } from '../ai/adversary';
import type { ClaimRecord, Profile } from '../ai/types';
import { emptyProfile } from '../ai/types';
import { recordEncounter } from '../ai/profile';
import { advance, createGame, resolveRound, sealAdversary } from '../engine/engine';
import { decisionWindowFor, legalMoves } from '../engine/rules';
import { Rng } from '../engine/rng';
import type { GameState, Move, RoundRecord } from '../engine/types';

/** A scripted player. Sees only public information + what the adversary said. */
export interface BotView {
  round: number;
  state: GameState; // public fields only are meaningful (sealed is hidden from bots)
  history: readonly RoundRecord[];
  claim: ClaimRecord['claim'];
  rng: Rng;
  /** What this bot declared this round. */
  declared?: ClaimRecord['claim'];
  /** Whether its tell leaked this round (visible to a human who is watching). */
  tell?: boolean;
}
export type Bot = {
  name: string;
  play: (v: BotView) => Move;
  /** What the bot says before the seal. It cannot see anything the adversary says this round. */
  declare?: (v: Omit<BotView, 'claim'>) => ClaimRecord['claim'];
};

const legal = (v: BotView, m: Move): Move => (legalMoves(v.state.player).includes(m) ? m : 'S');

export const BOTS: Record<string, Bot> = {
  dove: { name: 'Always stand down', play: () => 'D' },
  bluffer: { name: 'Always signal', play: () => 'S' },
  hawk: { name: 'Escalate while possible, else signal', play: (v) => legal(v, 'E') },
  believer: { name: 'Trusts words: D when told D or threatened, else S', play: (v) => (v.claim === 'NONE' ? 'S' : 'D') },
  titForTat: { name: 'Copies the adversary’s last move', play: (v) => (v.history.length ? legal(v, v.history[v.history.length - 1]!.adversary) : 'D') },
  random: { name: 'Uniform random', play: (v) => legal(v, (['E', 'S', 'D'] as Move[])[Math.floor(v.rng.next() * 3)]!) },
  switcher: { name: 'Stands down 2 rounds, then signals', play: (v) => (v.round <= 2 ? 'D' : 'S') },
  switcherHard: { name: 'Signals 2 rounds, then stands down', play: (v) => (v.round <= 2 ? 'S' : 'D') },
  // ---- bots that talk
  liar: { name: 'Promises to stand down, escalates (then signals)', declare: () => 'CLAIM_DOWN', play: (v) => legal(v, 'E') },
  honestDove: { name: 'Promises to stand down, does', declare: () => 'CLAIM_DOWN', play: () => 'D' },
  fakeThreat: { name: 'Swears "mine is real", only signals', declare: () => 'CLAIM_REAL', play: () => 'S' },
  truthTeller: {
    name: 'Random move, always announces it truthfully',
    declare: (v) => (v.state.player.warheads > 0 && v.rng.next() < 1 / 3 ? 'CLAIM_REAL' : v.rng.next() < 0.5 ? 'CLAIM_DOWN' : 'NONE'),
    play: (v) => (v.declared === 'CLAIM_REAL' ? legal(v, 'E') : v.declared === 'CLAIM_DOWN' ? 'D' : 'S'),
  },
  tellReader: {
    name: 'Watches for its tell: distrusts a claim when it leaks',
    play: (v) => {
      if (v.claim === 'NONE') return (['S', 'D'] as Move[])[Math.floor(v.rng.next() * 2)]!;
      if (v.tell) return v.claim === 'CLAIM_DOWN' ? legal(v, 'E') : 'S'; // leaked: it is lying
      return v.claim === 'CLAIM_DOWN' ? 'D' : 'D';
    },
  },
  mixedLiar: {
    name: 'Promises to stand down; keeps it 2 rounds, then breaks it',
    declare: () => 'CLAIM_DOWN',
    play: (v) => (v.round <= 2 ? 'D' : legal(v, 'E')),
  },
};

export interface SimResult {
  state: GameState;
  adversary: Adversary;
  lines: Line[];
}

export async function simulate(bot: Bot, seed: number, opts: { adaptive?: boolean; profile?: Profile; warmth?: number; tellScale?: number; retaliation?: number; ease?: number; feints?: number; silentRound?: number } = {}): Promise<SimResult> {
  const rng = new Rng(seed);
  const botRng = new Rng(seed ^ 0xabcdef);
  const adv = new Adversary(opts.profile ?? emptyProfile(), rng, { adaptive: opts.adaptive ?? true, warmth: opts.warmth ?? 0, retaliation: opts.retaliation, ease: opts.ease, silentRound: opts.silentRound }, { tellScale: opts.tellScale, feints: opts.feints });
  let state = createGame(seed);
  const lines: Line[] = [...adv.introLines()];
  while (state.phase !== 'OVER') {
    const declared = bot.declare ? bot.declare({ round: state.round + 1, state: { ...state, sealed: null }, history: state.history, rng: botRng }) : 'NONE';
    const prep = await adv.prepareRound(state, declared);
    lines.push(...prep.transmission);
    state = sealAdversary(state, prep.move, prep.nonce, prep.hash);
    const claim = adv.claims[adv.claims.length - 1]!.claim;
    const view: BotView = { round: state.round, state: { ...state, sealed: null }, history: state.history, claim, rng: botRng, declared, tell: prep.tell.shown };
    const move = bot.play(view);
    const windowMs = decisionWindowFor(state.round);
    const res = resolveRound(state, { move, decisionMs: windowMs * (0.3 + 0.6 * botRng.next()), windowMs, timedOut: false, selectionChanges: 0 });
    state = res.state;
    lines.push(...adv.aftermath(res.record));
    if (state.phase === 'RESOLVED') state = advance(state);
  }
  lines.push(...adv.epilogue(state));
  return { state, adversary: adv, lines };
}

/** Play several encounters in a row, carrying the persistent profile forward. */
export async function simulateCampaign(bot: Bot, seed: number, encounters: number, adaptive = true): Promise<SimResult[]> {
  let profile = emptyProfile();
  const out: SimResult[] = [];
  for (let i = 0; i < encounters; i++) {
    const r = await simulate(bot, seed + i * 7919, { adaptive, profile });
    out.push(r);
    profile = recordEncounter(profile, r.state);
  }
  return out;
}

export function adversaryScore(s: GameState): number {
  // Adversary perspective: catastrophe worst, then leverage difference.
  if (s.verdict === 'CATASTROPHE') return -10;
  return s.adversary.leverage - s.player.leverage;
}
