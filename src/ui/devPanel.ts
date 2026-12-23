import type { Adversary, RoundTrace } from '../ai/adversary';
import type { Belief } from '../ai/beliefs';
import { MODEL_IDS } from '../ai/beliefs';
import type { GameState, Move } from '../engine/types';

/**
 * Developer demonstration overlay (toggle with ` or ?dev). Shows what the
 * adversary believed, why it chose what it chose, and the evidence behind
 * each line. During a decision window it shows the *previous* round's
 * reasoning only, so the open overlay never leaks the sealed move.
 */
export class DevPanel {
  private el: HTMLDivElement;
  open = false;

  constructor(root: HTMLElement, private extra: () => string) {
    this.el = document.createElement('div');
    this.el.className = 'dev';
    this.el.style.display = 'none';
    root.append(this.el);
    addEventListener('keydown', (e) => {
      if (e.key === '`' || e.key === '~') this.toggle();
    });
    if (new URLSearchParams(location.search).has('dev')) this.toggle();
  }

  toggle() {
    this.open = !this.open;
    this.el.style.display = this.open ? 'block' : 'none';
  }

  render(state: GameState, adv: Adversary, hideCurrent: boolean) {
    if (!this.open) return;
    const traces = hideCurrent ? adv.traces.filter((t) => t.round < state.round) : adv.traces;
    const last = traces[traces.length - 1];
    const mem = adv.memory(state);
    const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);
    let html = `<span class="x" title="close (\`)">✕</span>`;
    html += `<h3>Adversary state</h3>
      <div class="row"><span>persona</span><span>${adv.persona}</span></div>
      <div class="row"><span>encounters remembered</span><span>${adv.profile.encounters}</span></div>
      <div class="row"><span>round</span><span>${state.round} / ${state.totalRounds} · ${state.phase}${hideCurrent ? ' <span class="muted">(sealed move hidden)</span>' : ''}</span></div>
      <div class="muted">${esc(this.extra())}</div>`;

    if (last) {
      html += `<h3>Belief before round ${last.round} <span class="muted">(neutral claim)</span></h3>${beliefBars(last.beliefNeutral)}`;
      html += `<div class="row"><span>confidence</span><span>${last.beliefNeutral.confidence.toFixed(2)}</span></div>
        <div class="row"><span>P(bluff | threat)</span><span>${last.beliefNeutral.bluffProb.toFixed(2)}</span></div>
        <div class="row"><span>out-of-sample accuracy</span><span>${last.beliefNeutral.accuracy === null ? '—' : (last.beliefNeutral.accuracy * 100).toFixed(0) + '%'}</span></div>`;
      html += `<h3>Model weights (Bayesian averaging)</h3>` + MODEL_IDS.map((id) => `<div class="row"><span>${id}</span><span>${(last.beliefNeutral.weights[id] * 100).toFixed(0)}%</span></div><div class="bar"><i style="width:${last.beliefNeutral.weights[id] * 100}%"></i></div>`).join('');
      html += `<h3>Decision · round ${last.round}</h3>
        <div class="row"><span>stance</span><span>${last.stance}</span></div>
        <div class="row"><span>persona</span><span>${last.persona} <span class="muted">— ${esc(last.personaReason)}</span></span></div>
        <div class="row"><span>sealed move</span><span>${last.move}</span></div>
        <div class="row"><span>claim</span><span class="${last.truthful === false ? 'lie' : ''}">${last.claim}${last.truthful === false ? ' (LIE)' : last.truthful ? ' (true)' : ''}</span></div>
        ${last.reasons.map((r) => `<div class="reason">› ${esc(r)}</div>`).join('')}`;
      html += optionsTable(last);
      if (last.observation) html += `<h3>Grounding</h3><div>"${esc(last.observation.text)}"</div><div class="ev">evidence: rounds ${last.observation.evidence.join(', ') || '(previous encounter)'} · kind ${last.observation.kind}</div>`;
    } else {
      html += `<div class="muted" style="margin-top:12px">No completed reasoning to show yet.</div>`;
    }

    html += `<h3>Behavioural memory</h3>
      <div class="row"><span>moves</span><span>${mem.moves.join(' ') || '—'}</span></div>
      <div class="row"><span>counts E/S/D</span><span>${mem.counts.E} / ${mem.counts.S} / ${mem.counts.D}</span></div>
      <div class="row"><span>late decisions</span><span>${mem.lateDecisions.join(', ') || '—'}</span></div>
      <div class="row"><span>hesitations (≥3 changes)</span><span>${mem.hesitations.join(', ') || '—'}</span></div>
      <div class="row"><span>trusted its "stand down"</span><span>${mem.trust.trustedDown.join(', ') || '—'}</span></div>
      <div class="row"><span>exploited its "stand down"</span><span>${mem.trust.exploitedDown.join(', ') || '—'}</span></div>
      <div class="row"><span>retreated from its threat</span><span>${mem.trust.retreatedFromThreat.join(', ') || '—'}</span></div>
      <div class="row"><span>its lies</span><span>${mem.trust.adversaryLies.join(', ') || '—'}</span></div>
      <div class="row"><span>strategy shift</span><span>${mem.strategyShift ? `round ${mem.strategyShift.atRound}: ${mem.strategyShift.from}→${mem.strategyShift.to}` : '—'}</span></div>`;

    html += `<h3>Round log</h3><table><tr><th>R</th><th>You</th><th>It</th><th>Outcome</th><th>T</th><th>ms</th></tr>${state.history
      .map((r) => `<tr><td>${r.round}</td><td>${r.player}</td><td>${r.adversary}</td><td>${r.kind}</td><td>${r.tensionAfter}</td><td>${r.timedOut ? 'timeout' : Math.round(r.decisionMs)}</td></tr>`)
      .join('')}</table>`;
    html += `<h3>Seals</h3>${state.history.map((r) => `<div class="muted">R${r.round} ${r.seal.hash.slice(0, 24)}… nonce ${r.seal.nonce.slice(0, 8)}…</div>`).join('') || '<div class="muted">—</div>'}`;
    this.el.innerHTML = html;
    (this.el.querySelector('.x') as HTMLElement).onclick = () => this.toggle();
  }
}

function beliefBars(b: Belief): string {
  const label: Record<Move, string> = { E: 'escalate', S: 'signal', D: 'stand down' };
  return (['E', 'S', 'D'] as Move[])
    .map((m) => {
      const p = b.p[m] * 100, sd = b.sd[m] * 100;
      return `<div class="row"><span>P(${label[m]})</span><span>${p.toFixed(0)}% ± ${sd.toFixed(0)}</span></div><div class="bar ${m}"><i style="width:${p}%"></i><u style="left:${Math.max(0, p - sd)}%;width:${Math.min(100, 2 * sd)}%"></u></div>`;
    })
    .join('');
}

function optionsTable(t: RoundTrace): string {
  const rows = [...t.options].sort((a, b) => b.prob - a.prob).slice(0, 6);
  return `<h3>Options considered (move × claim)</h3><table><tr><th>move</th><th>claim</th><th>EU</th><th>bias</th><th>p</th></tr>${rows
    .map((o) => `<tr class="${o.move === t.move && o.claim === t.claim ? 'hl' : ''}"><td>${o.move}</td><td>${o.claim.replace('CLAIM_', '')}</td><td>${o.eu.toFixed(2)}</td><td>${o.bias.toFixed(2)}</td><td>${(o.prob * 100).toFixed(0)}%</td></tr>`)
    .join('')}</table>`;
}
