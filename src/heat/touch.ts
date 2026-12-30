/**
 * Touch controls for phones and tablets. Every button sends the game's own key codes (the same path the
 * controller uses), so the game has one input path and nothing here knows game rules.
 *
 * Left thumb: a steering pad (slide across it; the middle is straight). Right thumb: GAS, BRAKE, DRIFT,
 * NITRO and GHOST. Several fingers at once work: each pointer holds its own key until it lifts.
 */
export interface TouchPad {
  el: HTMLElement;
  /** show the driving buttons only while driving */
  setActive(on: boolean): void;
  /** true once the player has touched the screen (or the device is touch-first) */
  readonly on: boolean;
  /** analog steering from the pad, -1 (right) .. 1 (left), 0 when no finger is on it: same sign as the game's left - right */
  readonly steer: number;
  /** let go of every held key (pause, menus, phase changes) */
  release(): void;
}

/** keep a finger's events on the button it pressed; never let a failed capture block the press */
const capture = (el: HTMLElement, id: number) => {
  try {
    el.setPointerCapture(id);
  } catch {
    /* the pointer is already gone */
  }
};

const send = (type: 'keydown' | 'keyup', code: string) => dispatchEvent(new KeyboardEvent(type, { code }));

const BUTTONS: [code: string, label: string, cls: string][] = [
  ['ShiftLeft', 'NITRO', 'nos'],
  ['KeyE', 'GHOST', 'gh'],
  ['Space', 'DRIFT', 'drift'],
  ['ArrowDown', 'BRAKE', 'brake'],
  ['ArrowUp', 'GAS', 'gas'],
  ['KeyR', 'RESET', 'reset'],
];

/** what the on-screen hints call each action when you play by touch */
export const TOUCH_NAME: Partial<Record<string, string>> = { nitro: 'NITRO', ghost: 'GHOST', drift: 'DRIFT', reset: 'RESET', up: 'GAS', down: 'BRAKE', left: '◀', right: '▶' };

/** Which way a finger at fraction x (0..1) across the steering pad steers. The middle 20% is straight. */
export function steerAt(x: number): 'ArrowLeft' | 'ArrowRight' | null {
  return x < 0.4 ? 'ArrowLeft' : x > 0.6 ? 'ArrowRight' : null;
}

/**
 * How hard a finger at fraction x (0..1) across the pad steers: 0 in the middle 10%, then rising
 * smoothly to full lock at the outer 10% of each side. Positive is left, like the game's left - right.
 */
export function steerValue(x: number): number {
  const d = 0.5 - Math.max(0, Math.min(1, x));
  const a = Math.abs(d);
  if (a < 0.05) return 0;
  const k = Math.min(1, (a - 0.05) / 0.35);
  return Math.sign(d) * k * (0.6 + 0.4 * k); // gentle near the middle, full lock at the edge
}

export function makeTouch(root: HTMLElement): TouchPad {
  const el = document.createElement('div');
  el.className = 'heat-touch';
  el.setAttribute('aria-hidden', 'true'); // screen reader users play with keys or a controller
  el.innerHTML = `<div class="tsteer"><i>◀</i><i>▶</i></div><div class="tbtns">${BUTTONS.map(([c, l, k]) => `<button class="tb ${k}" data-code="${c}">${l}</button>`).join('')}</div>`;
  root.append(el);

  const held = new Map<number, string | null>(); // pointer id → key it holds
  const hold = (id: number, code: string | null) => {
    const was = held.get(id) ?? null;
    if (was === code) return;
    if (was && ![...held].some(([p, c]) => p !== id && c === was)) send('keyup', was);
    if (code && ![...held.values()].includes(code)) send('keydown', code);
    held.set(id, code);
  };
  const drop = (id: number) => {
    hold(id, null);
    held.delete(id);
  };

  const pad = el.querySelector<HTMLElement>('.tsteer')!;
  let steerAmt = 0;
  let steerId = -1;
  const steer = (e: PointerEvent) => {
    const r = pad.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width;
    steerAmt = steerValue(fx);
    steerId = e.pointerId;
    const code = steerAt(fx);
    hold(e.pointerId, code);
    pad.dataset.dir = code === 'ArrowLeft' ? 'l' : code === 'ArrowRight' ? 'r' : '';
  };
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    capture(pad, e.pointerId);
    steer(e);
  });
  pad.addEventListener('pointermove', (e) => held.has(e.pointerId) && steer(e));
  const endSteer = (e: PointerEvent) => {
    if (e.pointerId === steerId) steerAmt = 0;
    drop(e.pointerId);
    pad.dataset.dir = '';
  };
  pad.addEventListener('pointerup', endSteer);
  pad.addEventListener('pointercancel', endSteer);

  for (const b of el.querySelectorAll<HTMLElement>('.tb')) {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      capture(b, e.pointerId);
      b.classList.add('down');
      hold(e.pointerId, b.dataset.code!);
    });
    const up = (e: PointerEvent) => {
      b.classList.remove('down');
      drop(e.pointerId);
    };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
  }
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  let on = matchMedia('(pointer: coarse)').matches;
  const show = () => document.documentElement.classList.toggle('touch', on);
  show();
  addEventListener('touchstart', () => {
    if (on) return;
    on = true;
    show();
  }, { passive: true });

  const release = () => {
    for (const id of [...held.keys()]) drop(id);
    pad.dataset.dir = '';
    steerAmt = 0;
    el.querySelectorAll('.tb.down').forEach((b) => b.classList.remove('down'));
  };
  return {
    el,
    get on() {
      return on;
    },
    get steer() {
      return steerAmt;
    },
    setActive(active: boolean) {
      if (el.classList.contains('active') === active) return;
      el.classList.toggle('active', active);
      if (!active) release();
    },
    release,
  };
}
