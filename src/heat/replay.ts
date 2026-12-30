/**
 * The replay of its mind: after an escape, your route on the map coloured by the exit the
 * police believed you were heading for at that moment, and its odds for every exit over time.
 * The recorder is filled from the live read (mind.ts); summary() is pure and tested.
 */
import { EXITS, EXIT_NAMES, SIZE, blocks, type Exit } from './city';

/** one colour per exit, used on the route and the chart */
export const EXIT_COL = ['#6fa8ff', '#ffb347', '#7ed38a', '#d58cff'] as const;

export interface Sample { t: number; x: number; z: number; odds: number[]; seen: boolean }
export type Mark = { t: number; kind: 'send' | 'bluff' | 'bit'; exit: Exit };

export class ChaseRecorder {
  samples: Sample[] = [];
  marks: Mark[] = [];
  private next = 0;

  reset() {
    this.samples = [];
    this.marks = [];
    this.next = 0;
  }

  /** five samples a second is plenty for a route and a chart */
  sample(t: number, x: number, z: number, odds: readonly number[], seen: boolean) {
    if (t < this.next) return;
    this.next = t + 0.2;
    this.samples.push({ t, x, z, odds: [...odds], seen });
  }

  mark(t: number, kind: Mark['kind'], exit: Exit) {
    this.marks.push({ t, kind, exit });
  }
}

/** its favourite at one moment, or -1 when no exit leads by a clear margin */
export const leader = (odds: readonly number[]) => {
  const top = Math.max(...odds);
  return odds.filter((o) => top - o < 0.04).length === 1 ? odds.indexOf(top) : -1;
};

export interface ReadSummary {
  /** share of the chase its favourite was the exit you really took */
  rightShare: number;
  /** how many times its favourite changed */
  flips: number;
  /** its surest moment: the highest chance it gave any one exit, and when */
  peak: { t: number; exit: Exit; p: number } | null;
}

export function summary(samples: readonly Sample[], exit: Exit): ReadSummary {
  let right = 0, flips = 0, prev = -2;
  let peak: ReadSummary['peak'] = null;
  for (const s of samples) {
    const l = leader(s.odds);
    if (l === exit) right++;
    if (l !== -1 && prev !== -2 && l !== prev && prev !== -1) flips++;
    if (l !== -1) prev = l;
    else if (prev === -2) prev = -1;
    const top = Math.max(...s.odds);
    if (!peak || top > peak.p) peak = { t: s.t, exit: s.odds.indexOf(top) as Exit, p: top };
  }
  return { rightShare: samples.length ? right / samples.length : 0, flips, peak };
}

/** One plain sentence for the result screen. */
export function summaryLine(s: ReadSummary, exit: Exit): string {
  const pct = Math.round(s.rightShare * 100);
  const k = s.peak;
  const sure = !k || k.p < 0.4
    ? ' It was never more than 40% sure of you.'
    : k.exit === exit
      ? ` At its surest it gave your exit, the ${EXIT_NAMES[exit]}, ${Math.round(k.p * 100)}% (${k.t.toFixed(0)} s in). You still got out.`
      : ` At its surest it bet ${Math.round(k.p * 100)}% on the ${EXIT_NAMES[k.exit]} (${k.t.toFixed(0)} s in). You took the ${EXIT_NAMES[exit]}.`;
  return `Its best guess was your real exit for ${pct}% of the chase. It changed its mind ${s.flips} time${s.flips === 1 ? '' : 's'}.${sure}`;
}

/** For a chase that ended in a bust or a wreck: no real exit, so say what it believed at the end. */
export function caughtLine(samples: readonly Sample[]): string {
  if (!samples.length) return 'It caught you before it had to guess.';
  const last = samples[samples.length - 1]!.odds;
  const l = leader(last);
  const s = summary(samples, (l === -1 ? 0 : l) as Exit);
  const end = l === -1
    ? ' At the end it still could not tell where you were going.'
    : ` At the end it was betting ${Math.round(last[l]! * 100)}% on the ${EXIT_NAMES[l]}.`;
  return `It changed its mind ${s.flips} time${s.flips === 1 ? '' : 's'}.${end}`;
}

let blockCache: ReturnType<typeof blocks> | null = null;

/** Draws the route (left) and the odds chart (right) into a canvas sized in CSS pixels w x h. */
export function drawReplay(cv: HTMLCanvasElement, rec: ChaseRecorder, exit: Exit | -1, w: number, h: number) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = w * dpr;
  cv.height = h * dpr;
  cv.style.width = `${w}px`;
  cv.style.height = `${h}px`;
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const S = rec.samples;
  if (S.length < 2) return;

  // ---- the route on the map
  const m = h, pad = 26, sc = (m - 2 * pad) / SIZE;
  const X = (v: number) => pad + v * sc;
  g.fillStyle = 'rgba(84,92,106,0.55)';
  g.fillRect(X(0), X(0), SIZE * sc, SIZE * sc);
  g.fillStyle = 'rgba(10,12,16,0.95)';
  for (const b of (blockCache ??= blocks())) g.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * sc, (b.z1 - b.z0) * sc);
  g.font = '600 10px Oswald, Arial';
  g.textAlign = 'center';
  for (const e of EXITS) {
    const ex = X(e.gx + e.ox * 14), ez = X(e.gz + e.oz * 14);
    g.fillStyle = e.id === exit ? '#fff' : EXIT_COL[e.id];
    g.fillText(e.name, Math.max(30, Math.min(m - 30, ex)), Math.max(10, Math.min(m - 3, ez + (e.oz > 0 ? 6 : e.oz < 0 ? 0 : 3))));
  }
  g.lineWidth = 3.2;
  g.lineCap = 'round';
  for (let i = 1; i < S.length; i++) {
    const a = S[i - 1]!, b = S[i]!;
    const l = leader(b.odds);
    g.strokeStyle = l === -1 ? 'rgba(233,227,214,0.55)' : EXIT_COL[l]!;
    g.globalAlpha = b.seen ? 1 : 0.45; // faded where it could not see you
    g.beginPath();
    g.moveTo(X(a.x), X(a.z));
    g.lineTo(X(b.x), X(b.z));
    g.stroke();
  }
  g.globalAlpha = 1;
  const end = S[S.length - 1]!;
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(X(end.x), X(end.z), 4.5, 0, Math.PI * 2);
  g.fill();

  // ---- its odds over time
  const cx = m + 26, cw = w - cx - 8, top = 18, ch = h - top - 26;
  const T = end.t || 1;
  const px = (t: number) => cx + (t / T) * cw;
  const py = (p: number) => top + ch - p * ch;
  g.strokeStyle = 'rgba(233,227,214,0.12)';
  g.lineWidth = 1;
  for (const p of [0, 0.25, 0.5, 0.75, 1]) {
    g.beginPath();
    g.moveTo(cx, py(p));
    g.lineTo(cx + cw, py(p));
    g.stroke();
  }
  g.fillStyle = 'rgba(233,227,214,0.5)';
  g.font = '10px Oswald, Arial';
  g.textAlign = 'right';
  for (const p of [0, 0.5, 1]) g.fillText(`${p * 100}%`, cx - 5, py(p) + 3);
  g.textAlign = 'center';
  g.fillText(`${T.toFixed(0)} s`, cx + cw, h - 8);
  g.fillText('0 s', cx, h - 8);
  for (const mk of rec.marks) {
    const x = px(mk.t);
    g.strokeStyle = mk.kind === 'bit' ? 'rgba(242,220,170,0.85)' : mk.kind === 'bluff' ? 'rgba(255,90,100,0.8)' : 'rgba(233,227,214,0.35)';
    g.setLineDash([3, 3]);
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x, top + ch);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = g.strokeStyle;
    g.fillText(mk.kind === 'bit' ? 'THEY BIT' : mk.kind === 'bluff' ? 'BLUFF CALL' : `CAR → ${EXIT_NAMES[mk.exit]}`, Math.min(cx + cw - 30, Math.max(cx + 30, x)), top - 5);
  }
  for (let e = 0; e < 4; e++) {
    g.strokeStyle = EXIT_COL[e]!;
    g.lineWidth = e === exit ? 3 : 1.6;
    g.globalAlpha = e === exit ? 1 : 0.75;
    g.beginPath();
    S.forEach((s, i) => (i ? g.lineTo(px(s.t), py(s.odds[e]!)) : g.moveTo(px(s.t), py(s.odds[e]!))));
    g.stroke();
  }
  g.globalAlpha = 1;
}
