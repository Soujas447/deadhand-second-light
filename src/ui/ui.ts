import type { Line } from '../ai/adversary';
import type { Claim } from '../ai/types';
import { RULES } from '../engine/rules';
import type { GameState, Move, PlayerDecision, RoundRecord, Verdict } from '../engine/types';
import { MOVE_NAME } from '../engine/types';
import type { Insight } from '../director/insight';
import { citiesLeft, cityWord, explainRecord, previewOutcome, previewText, type NearMiss } from '../engine/preview';
import { STARS_TO_CLIMB, rankName, type Career, type CareerUpdate, type DailyResult } from '../director/career';
import { FILES } from '../director/orders';

export interface DailyInfo {
  num: number;
  played: boolean;
  result: DailyResult | null;
  streak: number;
}

/** Its sealed guess of your move, opened at the reveal. */
export interface ReadResult {
  predicted: Move;
  read: boolean;
  verified: boolean;
  reads: number;
  rounds: number;
}

export interface EndingExtras {
  climb: CareerUpdate | null;
  daily: { num: number; streak: number } | null;
  reads: number;
  rounds: number;
  near: NearMiss | null;
  /** Files unlocked before and after this match, and the orders now open. */
  files?: { from: number; to: number; next: string[] };
  onFile?: () => void;
  insight?: Insight;
}

/** Shown on the title: what to go and do, and how much of the story is open. */
export interface OrdersInfo {
  orders: string[];
  files: number;
}

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const ROMAN_N = (n: number): string => (n <= 10 ? ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n - 1]! : String(n));

/** Plain words under each move, always visible. */
const DESC: Record<Move, string> = {
  E: 'Fire for real · uses 1 of your 2 missiles',
  S: 'Bluff · pretend to fire',
  D: 'Back off · safe, but takes nothing',
};

export interface ChooseCallbacks {
  onSelect(): void;
  onHoldStart(seconds: number): void;
  onHoldCancel(): void;
  onLock(): void;
  onTick(): void;
}

/** All DOM presentation. Holds no game state of its own. */
export class UI {
  readonly root: HTMLElement;
  private subs = h('div', 'subs hidden');
  private hud = h('div', 'hud hidden');
  private tension = h('div', 'tension hidden');
  private sealEl = h('div', 'seal hidden');
  private predEl = h('div', 'predseal hidden');
  private toastEl = h('div', 'toast hidden');
  private skipEl = h('div', 'skip hidden', 'Hold <b>Space</b> to skip');
  private ordersEl = h('div', 'orders hidden');

  constructor(root: HTMLElement) {
    this.root = root;
    this.tension.innerHTML = `<div class="track"></div><div class="fill"></div><div class="cap"></div><div class="lbl">100 · EVERYONE LOSES</div><div class="lbl2">DANGER</div>`;
    root.append(this.hud, this.tension, this.subs, this.sealEl, this.predEl, this.toastEl, this.skipEl, this.ordersEl);
  }

  // ------------------------------------------------------------ start
  start(returning: boolean, status: string, night = 1, career?: Career, daily?: DailyInfo, info?: OrdersInfo): Promise<'LADDER' | 'DAILY'> {
    const el = h('div', 'start');
    const ladder = career ? ladderHtml(career.rank, undefined, career) : '';
    const streaks = career && career.wins + career.losses + career.draws > 0
      ? `<div class="streaks">${career.wins}W · ${career.losses}L${career.winStreak >= 2 ? ` · <b>${career.winStreak} WIN STREAK</b>` : ''}${career.dayStreak >= 2 ? ` · <b>${career.dayStreak} DAYS IN A ROW</b>` : ''}${career.rounds ? ` · it reads you ${Math.round((100 * career.reads) / career.rounds)}%` : ''}</div>`
      : '';
    el.innerHTML = `<div class="status">${status}</div><h1>DEADHAND</h1><h2>SECOND LIGHT</h2>${night > 1 ? `<div class="night">NIGHT ${ROMAN_N(night)}</div>` : ''}${ladder}${streaks}
      <p>${returning ? `It remembers you · press any key to play ${career ? rankName(career.rank) : ''}` : 'Press any key'}</p><small>Headphones · three minutes · one decision at a time</small>`;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'Begin');
    let dailyBtn: HTMLButtonElement | null = null;
    if (daily) {
      const r = daily.result;
      dailyBtn = h('button', `dailybtn ${daily.played ? 'done' : ''}`, daily.played && r
        ? `<span class="dn">TODAY'S MACHINE #${daily.num} · DONE</span><span class="dr">${verdictWord(r.verdict)} ${r.you}–${r.it} · it read you ${r.reads}/${r.rounds}</span><span class="dr">A new machine tomorrow${daily.streak >= 2 ? ` · ${daily.streak}-day streak` : ''}</span>`
        : `<span class="dn">TODAY'S MACHINE #${daily.num}</span><span class="dr">Everyone faces the same machine today. It knows no one. One try.</span><span class="dk">Press D</span>`);
      dailyBtn.disabled = daily.played;
      el.append(dailyBtn);
    }
    let filesBtn: HTMLButtonElement | null = null;
    if (info) {
      const list = info.orders.length
        ? `<div class="olist"><div class="oh">YOUR ORDERS</div>${info.orders.map((t) => `<div class="o">${t}</div>`).join('')}</div>`
        : `<div class="olist"><div class="oh">ALL ORDERS DONE</div><div class="o">Every file is open.</div></div>`;
      el.insertAdjacentHTML('beforeend', list);
      filesBtn = h('button', 'filesbtn', `FILES <b>${info.files} / ${FILES.length}</b> <span>Press F</span>`);
      el.append(filesBtn);
    }
    this.root.append(el);
    return new Promise((resolve) => {
      const go = (mode: 'LADDER' | 'DAILY') => {
        removeEventListener('keydown', onKey);
        el.removeEventListener('pointerdown', onPointer);
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        setTimeout(() => el.remove(), 2300);
        resolve(mode);
      };
      const canDaily = () => !!daily && !daily.played;
      let reading = false;
      const openFiles = () => {
        if (!info || reading) return;
        reading = true;
        void this.dossier(info.files).then(() => setTimeout(() => (reading = false), 50));
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Tab' || e.key === '`' || e.metaKey || e.ctrlKey || reading) return;
        if ((e.key === 'f' || e.key === 'F') && info) {
          openFiles();
          return;
        }
        if ((e.key === 'd' || e.key === 'D') && daily) {
          if (canDaily()) go('DAILY');
          return;
        }
        go('LADDER');
      };
      const onPointer = (e: Event) => {
        if (reading) return;
        if (filesBtn && filesBtn.contains(e.target as Node)) {
          openFiles();
          return;
        }
        if (dailyBtn && dailyBtn.contains(e.target as Node)) {
          if (canDaily()) go('DAILY');
          return;
        }
        go('LADDER');
      };
      addEventListener('keydown', onKey);
      el.addEventListener('pointerdown', onPointer);
    });
  }

  /**
   * How to play, in plain words. Shown before the first round of a first encounter.
   * Continues on any key or click (after a short read guard), or by itself after a while.
   */
  howTo(): Promise<void> {
    const el = h('div', 'howto');
    el.innerHTML = `<div class="ht">How to play</div>
      <p class="lead">Five rounds. Each round you and the machine both pick a move <b>in secret</b>. Then both moves are shown at once.</p>
      <div class="moves">
        <div><b class="E">ESCALATE</b><span>Fire for real. Beats a bluff or a back-off: <i>2 of its cities go dark</i>. You have only 2 missiles.</span></div>
        <div><b class="S">SIGNAL</b><span>Bluff. If it backs off, <i>1 of its cities goes dark</i>. If it fires, your bluff is caught.</span></div>
        <div><b class="D">STAND DOWN</b><span>Back off. Safe, but it lets the other side score.</span></div>
      </div>
      <p class="warn">If you <b>both</b> fire, everyone loses. If <b>danger</b> reaches 100, everyone loses.</p>
      <p class="lead">Before each round you can tell it what you will do. <b>You can lie. So can it.</b> It remembers.</p>
      <p class="lead">Each round it also <b>secretly guesses your move</b>, and shows the guess after. Be hard to read.</p>
      <p class="lead">Each side has <b>10 cities</b>, lit on its horizon: yours on the left, its on the right.</p>
      <p class="goal">After 5 rounds, whoever has more cities left wins. Win to climb from DEFCON 5 to DEFCON 1.</p>
      <div class="go">Press any key to begin</div>`;
    this.root.append(el);
    requestAnimationFrame(() => el.classList.add('show'));
    return new Promise((resolve) => {
      const t0 = performance.now();
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        removeEventListener('keydown', onKey);
        el.removeEventListener('pointerdown', onKey);
        clearTimeout(auto);
        el.classList.remove('show');
        setTimeout(() => el.remove(), 900);
        resolve();
      };
      const onKey = (e: Event) => {
        if (e instanceof KeyboardEvent && (e.key === '`' || e.key === 'm' || e.key === 'M')) return;
        if (performance.now() - t0 > 1200) finish();
      };
      const auto = setTimeout(finish, 45000);
      addEventListener('keydown', onKey);
      el.addEventListener('pointerdown', onKey);
    });
  }

  async card(t1: string, t2: string, t3: string, holdMs: number) {
    const el = h('div', 'card', `<div class="t1">${t1}</div><div class="t2">${t2}</div>${t3 ? `<div class="t3">${t3}</div>` : ''}`);
    this.root.append(el);
    await wait(50);
    el.classList.add('show');
    await wait(holdMs);
    el.classList.remove('show');
    await wait(2000);
    el.remove();
  }

  // ------------------------------------------------------------ voice
  /** Reveal a line word by word across `seconds`. */
  async say(line: Line, seconds: number, opts: { who?: string; showEvidence?: boolean } = {}) {
    const words = line.text.split(/\s+/);
    this.subs.innerHTML = '';
    if (opts.who) this.subs.append(h('span', 'who', opts.who));
    const spans = words.map((w) => {
      const s = h('span', 'w', w + ' ');
      this.subs.append(s);
      return s;
    });
    if (opts.showEvidence && line.evidence?.length) this.subs.append(h('span', 'evidence', `evidence · round ${line.evidence.join(', ')}`));
    this.subs.classList.remove('hidden');
    const per = Math.max(0.12, (seconds * 0.82) / words.length);
    for (const s of spans) {
      s.classList.add('on');
      await wait(per * 1000);
    }
  }

  clearSubs() {
    this.subs.classList.add('hidden');
  }

  skipHint(show: boolean) {
    this.skipEl.classList.toggle('hidden', !show);
  }

  toast(text: string, ms = 2400) {
    this.toastEl.textContent = text;
    this.toastEl.classList.remove('hidden');
    setTimeout(() => this.toastEl.classList.add('hidden'), ms);
  }

  // ------------------------------------------------------------ HUD
  showHud(show: boolean) {
    this.hud.classList.toggle('hidden', !show);
    this.ordersEl.classList.toggle('hidden', !show || !this.ordersEl.childElementCount);
    this.tension.classList.toggle('hidden', !show);
  }

  updateHud(s: GameState, roundShown: number, reads = 0) {
    const marks = (n: number) => Array.from({ length: RULES.startWarheads }, (_, i) => `<span class="mark ${i < n ? '' : 'spent'}"></span>`).join('');
    const cred = (n: number) => Array.from({ length: RULES.startCredibility }, (_, i) => `<span class="dot ${i < n ? 'on' : ''}"></span>`).join('');
    const r = Math.max(1, Math.min(5, roundShown));
    const left = citiesLeft(s);
    const cityRow = (n: number) => `<span class="cities" aria-label="${n} cities left">${Array.from({ length: RULES.cities }, (_, i) => `<span class="c ${i < n ? 'on' : ''}"></span>`).join('')}</span><span class="pts">${cityWord(n)}</span>`;
    this.hud.innerHTML = `
      <div class="side"><span class="label">You</span><span class="kv" title="Missiles left: ESCALATE uses one"><i>Missiles</i><span class="marks" aria-label="${s.player.warheads} missiles">${marks(s.player.warheads)}</span></span><span class="kv" title="Each caught bluff costs one. At zero, your bluffs scare no one."><i>Bluffs</i><span class="cred" aria-label="bluff power ${s.player.credibility}">${cred(s.player.credibility)}</span></span>${cityRow(left.you)}</div>
      <div class="center"><div class="round">${ROMAN[r - 1]} / V</div><div class="rlabel">Round</div>${r === 5 ? '<div class="final">Last round · counts double</div>' : ''}${s.history.length ? `<div class="mind">It read you ${reads} / ${s.history.length}</div>` : ''}</div>
      <div class="side right"><span class="label">It</span><span class="kv"><span class="marks" aria-label="${s.adversary.warheads} missiles">${marks(s.adversary.warheads)}</span><i>Missiles</i></span><span class="kv"><span class="cred" aria-label="bluff power ${s.adversary.credibility}">${cred(s.adversary.credibility)}</span><i>Bluffs</i></span>${cityRow(left.it)}</div>`;
    const fill = this.tension.querySelector('.fill') as HTMLElement;
    fill.style.width = `${s.tension}%`;
    fill.classList.toggle('hot', s.tension >= 64);
  }

  /** The open orders, bottom-right while playing. Newly done ones flash. */
  orders(list: { text: string; done: boolean }[], flash: number[] = []) {
    this.ordersEl.innerHTML = list.length
      ? `<div class="oh">ORDERS</div>${list.map((o, i) => `<div class="o ${o.done ? 'done' : ''} ${flash.includes(i) ? 'flash' : ''}"><span class="box">${o.done ? '✓' : ''}</span>${o.text}</div>`).join('')}`
      : '';
    this.ordersEl.classList.toggle('hidden', !list.length || this.hud.classList.contains('hidden'));
  }

  /** The classified files: open ones readable, the rest blacked out. Closes on any key or click. */
  dossier(open: number): Promise<void> {
    const el = h('div', 'dossier');
    el.innerHTML = `<div class="dh">CLASSIFIED · ${open} OF ${FILES.length} OPEN</div><div class="dl">${FILES.map((f, i) =>
      i < open
        ? `<div class="file"><div class="fn">FILE ${String(i + 1).padStart(2, '0')} · ${f.title}</div><div class="fb">${f.body}</div></div>`
        : `<div class="file locked"><div class="fn">FILE ${String(i + 1).padStart(2, '0')} · ${i === open ? 'NEXT · DO AN ORDER TO OPEN' : 'LOCKED'}</div><div class="fb"><span class="redact" style="width:${55 + ((i * 37) % 40)}%"></span><span class="redact" style="width:${35 + ((i * 53) % 50)}%"></span></div></div>`,
    ).join('')}</div><div class="dk">Any key to close</div>`;
    this.root.append(el);
    requestAnimationFrame(() => el.classList.add('show'));
    return new Promise((resolve) => {
      const shown = performance.now();
      const close = (e: Event) => {
        if (performance.now() - shown < 300) return;
        if (e instanceof KeyboardEvent && (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'PageDown' || e.key === 'PageUp')) return;
        e.stopPropagation();
        removeEventListener('keydown', close, true);
        el.removeEventListener('pointerdown', close);
        el.remove();
        resolve();
      };
      addEventListener('keydown', close, true);
      el.addEventListener('pointerdown', close);
    });
  }

  seal(hash: string | null, verified?: boolean) {
    if (!hash) {
      this.sealEl.classList.add('hidden');
      return;
    }
    this.sealEl.innerHTML = verified === undefined ? `ITS MOVE IS LOCKED <b>· no cheating</b>` : verified ? `<span class="ok">✓ PROOF CHECKED</span> <b>it did not change its move</b>` : '<span style="color:#c4381f">PROOF FAILED</span>';
    this.sealEl.title = verified === undefined ? `SHA-256 commitment to its move, made before you chose:\n${hash}` : `Recomputed SHA-256(move|round|nonce) = ${hash}`;
    this.sealEl.classList.remove('hidden');
  }

  /** Its guess of your move, sealed before you choose. */
  prediction(hash: string | null) {
    if (!hash) {
      this.predEl.classList.add('hidden');
      return;
    }
    this.predEl.innerHTML = `<span class="eye"></span>ITS GUESS OF YOUR MOVE IS LOCKED`;
    this.predEl.title = `SHA-256 commitment to its guess of your move, made before you chose:\n${hash}`;
    this.predEl.classList.remove('hidden');
  }

  // ------------------------------------------------------------ decision
  /**
   * The commitment. Select with 1/2/3, arrows or pointer; HOLD (key, Space,
   * Enter or pointer) for RULES.lockHoldMs to lock. Times out to STAND DOWN.
   */
  /** Ends the open move picker at once (training skip). Null when none is open. */
  abortChoose: (() => void) | null = null;

  choose(legal: Move[], windowMs: number, cb: ChooseCallbacks, state?: GameState, coach?: string): Promise<PlayerDecision> {
    const wrap = h('div', 'choices');
    const timer = h('div', 'timer', '<div class="t"></div>');
    const guessed = !coach && !this.predEl.classList.contains('hidden');
    const prompt = h('div', 'prompt', coach ?? 'Pick a move · then hold it to lock in');
    const dare = h('div', 'dare', '<span class="eye"></span>It has already guessed your move. Prove it wrong.');
    // Payoff strip: what the selected move does against each of its possible moves.
    const payoff = h('div', 'payoff');
    const renderPayoff = (m: Move | null) => {
      if (!state) return;
      if (!m) {
        payoff.innerHTML = `<div class="hint">Point at a move to see what happens. Keep more cities than it.</div>`;
        return;
      }
      const cols = (['E', 'S', 'D'] as Move[])
        .filter((a) => a !== 'E' || state.adversary.warheads > 0)
        .map((a) => {
          const v = previewOutcome(state, m, a);
          return `<div class="pc ${v.doom ? 'doom' : v.you > v.it ? 'gain' : v.it > v.you ? 'loss' : ''}"><span class="if">If it ${a === 'E' ? 'fires' : a === 'S' ? 'bluffs' : 'backs off'}</span>${previewText(v)}<span class="tn">danger → ${v.tension}</span></div>`;
        })
        .join('');
      payoff.innerHTML = `<div class="row">${cols}</div>`;
    };
    renderPayoff(null);
    const order: Move[] = ['E', 'S', 'D'];
    const keys: Record<Move, string> = { E: '1', S: '2', D: '3' };
    const buttons = new Map<Move, HTMLButtonElement>();
    for (const m of order) {
      const b = h('button', 'choice', `<span class="key">${keys[m]}</span>${MOVE_NAME[m]}<span class="desc">${DESC[m]}</span><span class="bar"></span><span class="hold"></span>`);
      b.dataset.m = m;
      b.disabled = !legal.includes(m);
      if (b.disabled) b.title = coach ? 'Not this time: follow the training' : 'No missiles left';
      wrap.append(b);
      buttons.set(m, b);
    }
    this.root.append(wrap, timer, prompt);
    if (guessed) this.root.append(dare);
    if (state) this.root.append(payoff);
    document.body.classList.add('choosing');
    const t0 = performance.now();
    let selected: Move | null = null;
    let changes = 0;
    let holdStart = 0;
    let raf = 0;
    let done = false;
    let lastTick = -1;

    return new Promise<PlayerDecision>((resolve) => {
      const finish = (move: Move, timedOut: boolean) => {
        if (done) return;
        done = true;
        this.abortChoose = null;
        cancelAnimationFrame(raf);
        removeEventListener('keydown', onKey);
        removeEventListener('keyup', onKeyUp);
        removeEventListener('pointerup', onUp);
        removeEventListener('blur', onBlur);
        document.body.classList.remove('choosing');
        const decisionMs = Math.min(windowMs, performance.now() - t0);
        wrap.classList.add('locked');
        if (!selected || timedOut) {
          for (const [m, b] of buttons) b.classList.toggle('sel', m === move);
        }
        prompt.style.opacity = '0';
        timer.style.opacity = '0';
        payoff.style.opacity = '0';
        setTimeout(() => payoff.remove(), 600);
        dare.style.opacity = '0';
        setTimeout(() => dare.remove(), 600);
        setTimeout(() => {
          wrap.style.opacity = '0';
          setTimeout(() => {
            wrap.remove();
            timer.remove();
            prompt.remove();
          }, 600);
        }, 900);
        resolve({ move, decisionMs, windowMs, timedOut, selectionChanges: changes });
      };
      const select = (m: Move) => {
        if (done || !legal.includes(m)) return;
        if (selected !== m) {
          if (selected !== null) changes++;
          selected = m;
          cb.onSelect();
          prompt.textContent = coach ? 'Keep holding to lock it in' : 'Keep holding to lock in';
          renderPayoff(m);
        }
        for (const [k, b] of buttons) b.classList.toggle('sel', k === m);
      };
      const beginHold = () => {
        if (done || !selected || holdStart) return;
        holdStart = performance.now();
        cb.onHoldStart(RULES.lockHoldMs / 1000);
      };
      const cancelHold = () => {
        if (!holdStart || done) return;
        holdStart = 0;
        cb.onHoldCancel();
        for (const b of buttons.values()) (b.querySelector('.hold') as HTMLElement).style.transform = 'scaleX(0)';
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.repeat && holdStart) return;
        const map: Record<string, Move> = { '1': 'E', '2': 'S', '3': 'D' };
        const m = map[e.key];
        if (m) {
          if (selected !== m) cancelHold();
          select(m);
          beginHold();
          e.preventDefault();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          const avail = order.filter((x) => legal.includes(x));
          const i = selected ? avail.indexOf(selected) : -1;
          const n = avail[(i + (e.key === 'ArrowRight' ? 1 : avail.length - 1)) % avail.length]!;
          cancelHold();
          select(n);
          e.preventDefault();
        } else if (e.key === ' ' || e.key === 'Enter') {
          beginHold();
          e.preventDefault();
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (['1', '2', '3', ' ', 'Enter'].includes(e.key)) cancelHold();
      };
      const onUp = () => cancelHold();
      const onBlur = () => cancelHold();
      for (const [m, b] of buttons) {
        b.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          if (selected !== m) cancelHold();
          select(m);
          beginHold();
        });
        b.addEventListener('pointerleave', () => {
          cancelHold();
          renderPayoff(selected);
        });
        b.addEventListener('pointerenter', () => {
          if (!done && legal.includes(m)) renderPayoff(m);
        });
      }
      addEventListener('keydown', onKey);
      addEventListener('keyup', onKeyUp);
      addEventListener('pointerup', onUp);
      addEventListener('blur', onBlur);
      this.abortChoose = () => finish(legal[0] ?? 'D', true);

      const bar = timer.firstElementChild as HTMLElement;
      const loop = () => {
        const now = performance.now();
        const left = 1 - (now - t0) / windowMs;
        bar.style.transform = `scaleX(${Math.max(0, left)})`;
        const secsLeft = Math.ceil((windowMs - (now - t0)) / 1000);
        if (secsLeft <= 3 && secsLeft !== lastTick && secsLeft > 0) {
          lastTick = secsLeft;
          cb.onTick();
        }
        if (holdStart && selected) {
          const k = Math.min(1, (now - holdStart) / RULES.lockHoldMs);
          (buttons.get(selected)!.querySelector('.hold') as HTMLElement).style.transform = `scaleX(${k})`;
          if (k >= 1) {
            cb.onLock();
            finish(selected, false);
            return;
          }
        }
        if (left <= 0) {
          cb.onLock();
          finish('D', true);
          return;
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    });
  }

  // ------------------------------------------------------------ declaration
  /**
   * SPEAK FIRST. Before it seals, the player may tell it something, true or not.
   * One press (1/2/3 or click). Times out to silence.
   */
  declare(windowMs: number, canThreaten: boolean): Promise<Claim> {
    const wrap = h('div', 'choices declare');
    const head = h('div', 'declhead', 'First, tell it something · you may lie');
    const timer = h('div', 'timer', '<div class="t"></div>');
    const opts: [Claim, string, string][] = [
      ['CLAIM_DOWN', 'I will back off', 'A promise. You can break it.'],
      ['CLAIM_REAL', 'I will fire', canThreaten ? 'A warning. True or not.' : 'No missiles left to fire.'],
      ['NONE', 'Say nothing', 'Give it nothing to go on.'],
    ];
    const buttons: HTMLButtonElement[] = [];
    opts.forEach(([c, label, desc], i) => {
      const b = h('button', 'choice', `<span class="key">${i + 1}</span>${label}<span class="desc">${desc}</span><span class="bar"></span>`);
      b.dataset.c = c;
      if (c === 'CLAIM_REAL' && !canThreaten) b.disabled = true;
      wrap.append(b);
      buttons.push(b);
    });
    this.root.append(head, wrap, timer);
    document.body.classList.add('choosing');
    const t0 = performance.now();
    let raf = 0;
    let done = false;
    return new Promise<Claim>((resolve) => {
      const finish = (c: Claim) => {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        removeEventListener('keydown', onKey);
        document.body.classList.remove('choosing');
        for (const b of buttons) b.classList.toggle('sel', b.dataset.c === c);
        wrap.classList.add('locked');
        head.style.opacity = timer.style.opacity = '0';
        setTimeout(() => {
          wrap.style.opacity = '0';
          setTimeout(() => {
            wrap.remove();
            head.remove();
            timer.remove();
          }, 500);
        }, 450);
        resolve(c);
      };
      const onKey = (e: KeyboardEvent) => {
        const i = ['1', '2', '3'].indexOf(e.key);
        if (i >= 0 && !buttons[i]!.disabled) {
          e.preventDefault();
          finish(opts[i]![0]);
        }
      };
      addEventListener('keydown', onKey);
      buttons.forEach((b, i) => b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!b.disabled) finish(opts[i]![0]);
      }));
      const bar = timer.firstElementChild as HTMLElement;
      const loop = () => {
        const left = 1 - (performance.now() - t0) / windowMs;
        bar.style.transform = `scaleX(${Math.max(0, left)})`;
        if (left <= 0) return finish('NONE');
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    });
  }

  // ------------------------------------------------------------ reveal
  async reveal(rec: RoundRecord, lied: boolean | null, claim: string, declared: Claim = 'NONE', read?: ReadResult) {
    const el = h('div', 'reveal');
    const youWord = declared === 'CLAIM_DOWN' ? (rec.player === 'D' ? 'You kept your word.' : 'You said you would back off. You lied.') : declared === 'CLAIM_REAL' ? (rec.player === 'E' ? 'You said you would fire. You did.' : 'You said you would fire. You lied.') : '';
    const lieText = lied === true ? (claim === 'CLAIM_DOWN' ? 'It said it would back off. It lied.' : 'It said it would fire. It lied.') : lied === false ? 'It told the truth.' : '';
    el.innerHTML = `<div class="col"><div class="who">YOU</div><div class="mv ${rec.player}">${MOVE_NAME[rec.player]}</div>${rec.timedOut ? '<div class="lie">You did not choose.</div>' : youWord ? `<div class="lie">${youWord}</div>` : ''}</div>
      <div class="col"><div class="who">IT</div><div class="mv ${rec.adversary}">${MOVE_NAME[rec.adversary]}</div>${lieText ? `<div class="lie">${lieText}</div>` : ''}</div>`;
    const out = h('div', 'outcome');
    out.innerHTML = `${outcomeText(rec)}<span class="why">${explainRecord(rec)}</span><span class="delta">${deltaText(rec)}</span>`;
    const mind = h('div', 'mindread');
    if (read) {
      mind.classList.add(read.read ? 'hit' : 'miss');
      mind.innerHTML = `<span class="g">It guessed you would ${VERB[read.predicted]}${read.verified ? '' : ' · <span style="color:#c4381f">SEAL MISMATCH</span>'}</span><span class="big">${read.read ? 'IT READ YOU' : 'YOU FOOLED IT'}</span><span class="n">${read.reads} of ${read.rounds} read</span>`;
    }
    this.root.append(el, out);
    if (read) {
      // The read is the heartbeat of the round: its guess stands alone first, then your move answers it.
      this.root.append(mind);
      await wait(30);
      mind.classList.add('show');
      await wait(1050);
      mind.classList.add('v');
      el.classList.add('show');
      if (read.read) this.flash();
      await wait(900);
      out.classList.add('show');
      await wait(2400);
    } else {
      await wait(30);
      el.classList.add('show');
      await wait(1300);
      out.classList.add('show');
      await wait(2800);
    }
    el.style.transition = out.style.transition = mind.style.transition = 'opacity 0.6s';
    el.classList.remove('show');
    out.classList.remove('show');
    mind.classList.remove('show');
    setTimeout(() => {
      el.remove();
      out.remove();
      mind.remove();
    }, 700);
  }

  /** A short red pulse over everything: it saw you coming. */
  flash() {
    const f = h('div', 'readflash');
    this.root.append(f);
    requestAnimationFrame(() => f.classList.add('go'));
    setTimeout(() => f.remove(), 900);
  }

  // ------------------------------------------------------------ ending
  ending(verdict: Verdict, s: GameState, stats: string[], onAgain: () => void, onForget: () => void, share = '', x?: EndingExtras) {
    const el = h('div', 'ending');
    const title: Record<Verdict, [string, string]> = {
      CATASTROPHE: ['SECOND LIGHT', 'Everyone lost'],
      PREVAILED: ['SECOND LIGHT', 'You won'],
      YIELDED: ['SECOND LIGHT', 'It won'],
      PARITY: ['SECOND LIGHT', 'A draw'],
      ACCORD: ['SECOND LIGHT', 'Peace · you both backed off'],
    };
    const [t1, t2] = title[verdict];
    let climb = '';
    let near = '';
    let againLabel = 'Play again';
    if (x?.daily) {
      climb = `<div class="climb daily"><div class="arrow">TODAY'S MACHINE #${x.daily.num}</div><div class="sub">Everyone faced this machine today. Compare with friends.${x.daily.streak >= 2 ? ` · ${x.daily.streak}-day streak` : ''}<br/>A new machine tomorrow.</div></div>`;
      againLabel = 'Play the ladder';
    }
    if (x?.climb) {
      const { after, outcome, move } = x.climb;
      const before = x.climb.before;
      const arrow = move === 'UP' ? (after.rank === 0 ? 'YOU BROKE THE DEADHAND' : 'RANK UP') : move === 'DOWN' ? 'RANK DOWN' : move === 'SAVED' ? 'SHIELD BROKE · RANK KEPT' : move === 'STAR' ? 'HALFWAY TO THE NEXT RANK' : 'RANK HELD';
      const why = move === 'UP' && after.rank > 0
        ? `Next: ${rankName(after.rank)} · its lies leak less · <b>your shield protects this rank once</b>`
        : move === 'UP' ? 'Its lies barely leak now. Hold the line.'
        : move === 'SAVED' ? 'Your shield took the hit. Lose again here and you drop.'
        : move === 'STAR' ? 'That draw counts. One more draw, or any win, and you climb.'
        : move === 'DOWN' ? 'Win once to climb back.'
        : outcome === 'LOSS' ? 'DEFCON 5 is the floor: you cannot drop. Win once to climb.'
        : 'Hold the line.';
      const neverFired = !s.history.some((r) => r.player === 'E');
      const tipText = outcome !== 'LOSS' ? ''
        : neverFired ? 'Tip: you never fired. Backing off can never win cities: try firing once when it says it will back off.'
        : after.lossStreak >= 2 ? LOSS_TIPS[(after.lossStreak - 2) % LOSS_TIPS.length]! : '';
      const mercy = outcome === 'LOSS' && after.lossStreak >= 1 && after.rank >= 1 ? '<div class="mercy">Next match it backs off a little more.</div>' : '';
      const tip = tipText ? `<div class="tip">${tipText}</div>${mercy}` : mercy;
      climb = `<div class="climb ${move === 'UP' || move === 'STAR' ? 'up' : move === 'DOWN' ? 'down' : ''}">
        <div class="arrow">${arrow}</div>${ladderHtml(after.rank, before.rank, after)}
        <div class="sub">${why}${after.winStreak >= 2 ? ` · ${after.winStreak} wins in a row` : ''}</div>${tip}</div>`;
      if (x.near) {
        const m = x.near;
        near = m.kind === 'WIN'
          ? `<div class="near">So close. In round ${ROMAN[m.round - 1]}, <b>${MOVE_NAME[m.to]}</b> instead of ${MOVE_NAME[m.from]} would have won it <b>${RULES.cities - m.it}–${RULES.cities - m.you}</b><span>cities left · if it had played the same</span></div>`
          : `<div class="near">One move from saving everyone. In round ${ROMAN[m.round - 1]}, <b>${MOVE_NAME[m.to]}</b> instead of ${MOVE_NAME[m.from]}<span>if it had played the same</span></div>`;
      } else if (verdict === 'PREVAILED' && s.player.leverage - s.adversary.leverage === 1) {
        near = `<div class="near">Won by a single city.</div>`;
      }
      againLabel = outcome === 'WIN' && after.rank > 0 ? `Play ${rankName(after.rank)}` : outcome === 'WIN' ? 'Play again' : 'Try again';
    }
    let files = '';
    const f = x?.files;
    if (f && f.to > f.from) {
      const opened = FILES.slice(f.from, f.to).map((file, k) => `<div class="newfile"><div class="fn">FILE ${String(f.from + k + 1).padStart(2, '0')} UNLOCKED · ${file.title}</div><div class="fb" data-text="${file.body.replace(/"/g, '&quot;')}"></div></div>`).join('');
      files = `<div class="files">${f.to - f.from > 1 ? `<div class="multi">${f.to - f.from} ORDERS DONE</div>` : ''}${opened}<div class="fcount">FILES ${f.to} / ${FILES.length}${f.next[0] ? ` · next order: <b>${f.next[0]}</b>` : ' · every file is open'}</div></div>`;
    } else if (f && f.next.length) {
      files = `<div class="files quiet"><div class="fcount">FILES ${f.to} / ${FILES.length} · next file unlocks when you:</div>${f.next.map((t) => `<div class="o">${t}</div>`).join('')}</div>`;
    }
    const mind = x ? `<div class="mindsum">It read you <b>${x.reads} of ${x.rounds}</b>${x.reads <= 1 ? ' · you were hard to read' : x.reads >= 4 ? ' · it saw you coming' : ''}</div>` : '';
    const ins = x?.insight;
    const insight = ins && (ins.key || ins.habit) ? `<div class="insight"><div class="ih">HOW IT PLAYED YOU</div>${ins.key ? `<div class="ik">${ins.key}</div>` : ''}${ins.habit ? `<div class="ihb">${ins.habit}</div>` : ''}</div>` : '';
    el.innerHTML = `<div class="t1">${t1}</div><div class="t2 ${verdict === 'CATASTROPHE' ? 'cat' : ''}">${t2}</div>
      <div class="score">CITIES LEFT · YOU ${citiesLeft(s).you} — IT ${citiesLeft(s).it}</div>
      ${files}${near}${mind}${insight}${climb}
      <button class="again primary">${againLabel} <span>Enter</span></button>
      <details class="more"><summary>Rounds and share</summary>
      <div class="stats">${stats.join('<br/>')}</div>
      ${share ? `<pre class="share">${share}</pre><button class="copy">Copy result</button>` : ''}
      </details>
      <button class="forget">Make it forget you</button>`;
    this.root.append(el);
    document.body.classList.add('ended');
    setTimeout(() => el.classList.add('show'), 50);
    // Type each new file out, one after another: the story arrives a letter at a time.
    const bodies = [...el.querySelectorAll<HTMLElement>('.newfile .fb')];
    if (bodies.length) {
      void (async () => {
        await wait(1400);
        for (const b of bodies) {
          x?.onFile?.();
          b.parentElement!.classList.add('open');
          const text = b.dataset.text ?? '';
          for (let i = 1; i <= text.length; i++) {
            b.textContent = text.slice(0, i);
            await wait(text[i - 1] === '.' ? 180 : 22);
          }
          await wait(500);
        }
      })();
    }
    (el.querySelector('.again') as HTMLButtonElement).onclick = () => onAgain();
    const shownAt = performance.now();
    const onEnter = (e: KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === 'r' || e.key === 'R') && performance.now() - shownAt > 1500) {
        removeEventListener('keydown', onEnter);
        onAgain();
      }
    };
    addEventListener('keydown', onEnter);
    const copy = el.querySelector('.copy') as HTMLButtonElement | null;
    if (copy) copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(share + '\n' + location.origin + location.pathname);
        copy.textContent = 'Copied';
      } catch {
        copy.textContent = 'Select the text above to copy';
      }
    };
    (el.querySelector('.forget') as HTMLButtonElement).onclick = (e) => {
      onForget();
      (e.target as HTMLButtonElement).textContent = 'It has forgotten you';
      (e.target as HTMLButtonElement).disabled = true;
    };
  }

  error(msg: string) {
    this.root.append(h('div', 'error', msg));
  }
}

function verdictWord(v: Verdict): string {
  return v === 'PREVAILED' ? 'You won' : v === 'YIELDED' ? 'It won' : v === 'PARITY' ? 'Draw' : v === 'ACCORD' ? 'Peace' : 'Everyone lost';
}

const VERB: Record<Move, string> = { E: 'fire', S: 'bluff', D: 'back off' };

/** DEFCON 5 → 1 as five pips; the current rank lit, the previous one marked. */
/** Shown after two or more losses in a row: one plain idea at a time. */
const LOSS_TIPS = [
  'Tip: backing off never scores. To win cities you have to fire or bluff.',
  'Tip: if it says it will back off, fire. Fire beats back off.',
  'Tip: it learns your habits. Do the opposite of what you did last time.',
  'Tip: the last round counts double. Keep a missile for it.',
];

function progressHtml(c?: Pick<Career, 'rank' | 'stars' | 'shield'>): string {
  if (!c || c.rank <= 0) return '';
  const stars = `<span class="stars">${c.stars} / ${STARS_TO_CLIMB}</span>`;
  return `<div class="prog">${c.shield ? '<span class="shield">SHIELD ON</span> · ' : ''}Win to climb · or draw twice (${stars})</div>`;
}

function ladderHtml(rank: number, prev?: number, c?: Pick<Career, 'rank' | 'stars' | 'shield'>): string {
  const pips = [5, 4, 3, 2, 1]
    .map((r) => `<span class="pip ${r === rank ? 'on' : r > rank ? 'done' : ''} ${prev !== undefined && r === prev && prev !== rank ? 'prev' : ''}">${r}</span>`)
    .join('');
  return `<div class="ladder"><div class="pips">${pips}<span class="pip skull ${rank === 0 ? 'on' : ''}">✕</span></div><div class="lname">${rankName(rank)}</div>${progressHtml(c)}</div>`;
}

function outcomeText(r: RoundRecord): string {
  switch (r.kind) {
    case 'CATASTROPHE': return r.catastrophe === 'MUTUAL' ? 'You both fired' : 'The Deadhand fires';
    case 'ESCALATION_WINS': return r.winner === 'player' ? 'You win the round' : 'It wins the round';
    case 'BLUFF_CALLED': return r.exposed === 'adversary' ? 'You caught its bluff' : 'It caught your bluff';
    case 'BLUFF_WINS': return r.winner === 'player' ? 'Your bluff worked' : 'Its bluff worked';
    case 'BLUFF_IGNORED': return 'An empty bluff';
    case 'STANDOFF': return 'Two bluffs';
    case 'RESTRAINT': return 'Both backed off';
  }
}

function deltaText(r: RoundRecord): string {
  const parts: string[] = [];
  if (r.leverageDelta.player) parts.push(`IT −${cityWord(r.leverageDelta.player).toUpperCase()}`);
  if (r.leverageDelta.adversary) parts.push(`YOU −${cityWord(r.leverageDelta.adversary).toUpperCase()}`);
  if (r.exposed) parts.push(`${r.exposed === 'player' ? 'YOU' : 'IT'}: 1 BLUFF CAUGHT`);
  parts.push(`DANGER ${r.tensionBefore} → ${r.tensionAfter}`);
  return parts.join(' · ');
}
