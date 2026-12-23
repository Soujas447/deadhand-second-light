import type { Line } from '../ai/adversary';
import type { Claim } from '../ai/types';
import { RULES } from '../engine/rules';
import type { GameState, Move, PlayerDecision, RoundRecord, Verdict } from '../engine/types';
import { MOVE_NAME } from '../engine/types';
import { explainRecord, previewOutcome, previewText } from '../engine/preview';

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

const DESC: Record<Move, string> = {
  E: 'Commit a real warhead.',
  S: 'Threaten. Nothing behind it.',
  D: 'Put it down. Trust.',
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
  private toastEl = h('div', 'toast hidden');
  private skipEl = h('div', 'skip hidden', 'Hold <b>Space</b> to skip');

  constructor(root: HTMLElement) {
    this.root = root;
    this.tension.innerHTML = `<div class="track"></div><div class="fill"></div><div class="cap"></div><div class="lbl">DEADHAND</div><div class="lbl2">TENSION</div>`;
    root.append(this.hud, this.tension, this.subs, this.sealEl, this.toastEl, this.skipEl);
  }

  // ------------------------------------------------------------ start
  start(returning: boolean, status: string): Promise<void> {
    const el = h('div', 'start');
    el.innerHTML = `<div class="status">${status}</div><h1>DEADHAND</h1><h2>SECOND LIGHT</h2>
      <p>${returning ? 'It remembers you' : 'Press any key'}</p><small>Headphones · three minutes · one decision at a time</small>`;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'Begin');
    this.root.append(el);
    return new Promise((resolve) => {
      const go = (e: Event) => {
        if (e instanceof KeyboardEvent && (e.key === 'Tab' || e.key === '`' || e.metaKey || e.ctrlKey)) return;
        removeEventListener('keydown', go);
        el.removeEventListener('pointerdown', go);
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        setTimeout(() => el.remove(), 2300);
        resolve();
      };
      addEventListener('keydown', go);
      el.addEventListener('pointerdown', go);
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
    this.tension.classList.toggle('hidden', !show);
  }

  updateHud(s: GameState, roundShown: number) {
    const marks = (n: number) => Array.from({ length: RULES.startWarheads }, (_, i) => `<span class="mark ${i < n ? '' : 'spent'}"></span>`).join('');
    const cred = (n: number) => Array.from({ length: RULES.startCredibility }, (_, i) => `<span class="dot ${i < n ? 'on' : ''}"></span>`).join('');
    const r = Math.max(1, Math.min(5, roundShown));
    this.hud.innerHTML = `
      <div class="side"><span class="label">You</span><span class="marks" aria-label="${s.player.warheads} warheads">${marks(s.player.warheads)}</span><span class="cred" aria-label="credibility ${s.player.credibility}">${cred(s.player.credibility)}</span><span>${s.player.leverage} leverage</span></div>
      <div class="center"><div class="round">${ROMAN[r - 1]} / V</div>${r === 5 ? '<div class="final">Final commitment · ×2</div>' : ''}</div>
      <div class="side right"><span class="label">It</span><span class="marks" aria-label="${s.adversary.warheads} warheads">${marks(s.adversary.warheads)}</span><span class="cred">${cred(s.adversary.credibility)}</span><span>${s.adversary.leverage} leverage</span></div>`;
    const fill = this.tension.querySelector('.fill') as HTMLElement;
    fill.style.width = `${s.tension}%`;
    fill.classList.toggle('hot', s.tension >= 64);
  }

  seal(hash: string | null, verified?: boolean) {
    if (!hash) {
      this.sealEl.classList.add('hidden');
      return;
    }
    this.sealEl.innerHTML = verified === undefined ? `SEALED <b>${hash.slice(0, 10)}…${hash.slice(-6)}</b>` : `SEAL <b>${hash.slice(0, 10)}…</b> ${verified ? '<span class="ok">VERIFIED</span>' : '<span style="color:#c4381f">MISMATCH</span>'}`;
    this.sealEl.title = verified === undefined ? `SHA-256 commitment to its move, made before you chose:\n${hash}` : `Recomputed SHA-256(move|round|nonce) = ${hash}`;
    this.sealEl.classList.remove('hidden');
  }

  // ------------------------------------------------------------ decision
  /**
   * The commitment. Select with 1/2/3, arrows or pointer; HOLD (key, Space,
   * Enter or pointer) for RULES.lockHoldMs to lock. Times out to STAND DOWN.
   */
  choose(legal: Move[], windowMs: number, cb: ChooseCallbacks, state?: GameState): Promise<PlayerDecision> {
    const wrap = h('div', 'choices');
    const timer = h('div', 'timer', '<div class="t"></div>');
    const prompt = h('div', 'prompt', 'Select · then hold to commit');
    // Payoff strip: what the selected move does against each of its possible moves.
    const payoff = h('div', 'payoff');
    const renderPayoff = (m: Move | null) => {
      if (!state) return;
      if (!m) {
        payoff.innerHTML = `<div class="hint">Most leverage after five rounds wins. Both escalate, everyone loses. Tension at 100, everyone loses.</div>`;
        return;
      }
      const cols = (['E', 'S', 'D'] as Move[])
        .filter((a) => a !== 'E' || state.adversary.warheads > 0)
        .map((a) => {
          const v = previewOutcome(state, m, a);
          return `<div class="pc ${v.doom ? 'doom' : v.you > v.it ? 'gain' : v.it > v.you ? 'loss' : ''}"><span class="if">If it ${a === 'E' ? 'escalates' : a === 'S' ? 'bluffs' : 'stands down'}</span>${previewText(v)}<span class="tn">tension → ${v.tension}</span></div>`;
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
      if (b.disabled) b.title = 'No warheads left';
      wrap.append(b);
      buttons.set(m, b);
    }
    this.root.append(wrap, timer, prompt);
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
          prompt.textContent = 'Hold to commit';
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
    const head = h('div', 'declhead', 'Speak first · it is listening');
    const timer = h('div', 'timer', '<div class="t"></div>');
    const opts: [Claim, string, string][] = [
      ['CLAIM_DOWN', 'I will stand down', 'A promise. Keep it, or don’t.'],
      ['CLAIM_REAL', 'Mine is real', canThreaten ? 'A warning. True or not.' : 'You have nothing left to back it.'],
      ['NONE', 'Say nothing', 'Give it nothing to read.'],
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
  async reveal(rec: RoundRecord, lied: boolean | null, claim: string, declared: Claim = 'NONE') {
    const el = h('div', 'reveal');
    const youWord = declared === 'CLAIM_DOWN' ? (rec.player === 'D' ? 'You kept your word.' : 'You said you would stand down.') : declared === 'CLAIM_REAL' ? (rec.player === 'E' ? 'You said it was real. It was.' : 'You said it was real.') : '';
    const lieText = lied === true ? (claim === 'CLAIM_DOWN' ? 'It said it would stand down.' : 'It said it was real.') : lied === false ? 'It told the truth.' : '';
    el.innerHTML = `<div class="col"><div class="who">YOU</div><div class="mv ${rec.player}">${MOVE_NAME[rec.player]}</div>${rec.timedOut ? '<div class="lie">You did not choose.</div>' : youWord ? `<div class="lie">${youWord}</div>` : ''}</div>
      <div class="col"><div class="who">IT</div><div class="mv ${rec.adversary}">${MOVE_NAME[rec.adversary]}</div>${lieText ? `<div class="lie">${lieText}</div>` : ''}</div>`;
    const out = h('div', 'outcome');
    out.innerHTML = `${outcomeText(rec)}<span class="why">${explainRecord(rec)}</span><span class="delta">${deltaText(rec)}</span>`;
    this.root.append(el, out);
    await wait(30);
    el.classList.add('show');
    await wait(1300);
    out.classList.add('show');
    await wait(3400);
    el.style.transition = out.style.transition = 'opacity 1.2s';
    el.classList.remove('show');
    out.classList.remove('show');
    setTimeout(() => {
      el.remove();
      out.remove();
    }, 1300);
  }

  // ------------------------------------------------------------ ending
  ending(verdict: Verdict, s: GameState, stats: string[], onAgain: () => void, onForget: () => void) {
    const el = h('div', 'ending');
    const title: Record<Verdict, [string, string]> = {
      CATASTROPHE: ['SECOND LIGHT', 'Nothing remains'],
      PREVAILED: ['SECOND LIGHT', 'You prevailed'],
      YIELDED: ['SECOND LIGHT', 'You yielded'],
      PARITY: ['SECOND LIGHT', 'Parity'],
      ACCORD: ['SECOND LIGHT', 'Accord'],
    };
    const [t1, t2] = title[verdict];
    el.innerHTML = `<div class="t1">${t1}</div><div class="t2 ${verdict === 'CATASTROPHE' ? 'cat' : ''}">${t2}</div>
      <div class="stats">${stats.join('<br/>')}<br/>LEVERAGE ${s.player.leverage} — ${s.adversary.leverage}</div>
      <button class="again">Begin again</button><button class="forget">Make it forget you</button>`;
    this.root.append(el);
    document.body.classList.add('ended');
    setTimeout(() => el.classList.add('show'), 50);
    (el.querySelector('.again') as HTMLButtonElement).onclick = () => onAgain();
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

function outcomeText(r: RoundRecord): string {
  switch (r.kind) {
    case 'CATASTROPHE': return r.catastrophe === 'MUTUAL' ? 'Mutual escalation' : 'The Deadhand fires';
    case 'ESCALATION_WINS': return r.winner === 'player' ? 'Your escalation stands' : 'Its escalation stands';
    case 'BLUFF_CALLED': return r.exposed === 'adversary' ? 'You exposed its bluff' : 'Your bluff is exposed';
    case 'BLUFF_WINS': return r.winner === 'player' ? 'Your bluff holds' : 'Its bluff holds';
    case 'BLUFF_IGNORED': return 'An empty threat, ignored';
    case 'STANDOFF': return 'Two empty threats';
    case 'RESTRAINT': return 'Restraint';
  }
}

function deltaText(r: RoundRecord): string {
  const parts: string[] = [];
  if (r.leverageDelta.player) parts.push(`YOU +${r.leverageDelta.player}`);
  if (r.leverageDelta.adversary) parts.push(`IT +${r.leverageDelta.adversary}`);
  if (r.exposed) parts.push(`${r.exposed === 'player' ? 'YOUR' : 'ITS'} CREDIBILITY −1`);
  parts.push(`TENSION ${r.tensionBefore} → ${r.tensionAfter}`);
  return parts.join(' · ');
}
