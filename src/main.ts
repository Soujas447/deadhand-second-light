import { Arcade } from './arcade/arcade';
import { Director } from './director/director';
import { Heat } from './heat/heat';
import { World, pickQuality } from './render/world';
import { UI } from './ui/ui';

/**
 * Boot: WebGL2 check → world → UI → director. Owns the frame loop and a
 * simple performance governor that lowers render resolution (never game
 * logic) if frames are consistently slow.
 */
function supportsWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

const uiRoot = document.getElementById('ui')!;
const ui = new UI(uiRoot);

if (!supportsWebGL2()) {
  ui.error('DEADHAND: SECOND LIGHT needs WebGL2. Please use a current version of Chrome, Edge, Firefox or Safari with hardware acceleration enabled.');
} else {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  // HEAT (the getaway game) is the main game. The lane arcade (?lanes) and the
  // original five-round duel (?classic) stay one click away.
  const q = new URLSearchParams(location.search);
  const classic = ['classic', 'again', 'practice', 'howto', 'skip', 'dev'].some((k) => q.has(k));
  const lanes = q.has('lanes');
  let world: { setResolutionScale(s: number): void; resize(): void };
  let director: { frame(dt: number): void; run(): Promise<void> };
  try {
    if (classic || lanes) {
      const w = new World(canvas, pickQuality());
      world = w;
      director = classic ? new Director(w, ui) : new Arcade(w, uiRoot);
    } else {
      const heat = new Heat(canvas, uiRoot);
      world = heat;
      director = heat;
    }
  } catch (e) {
    console.error(e);
    ui.error('The renderer could not start on this device. Try enabling hardware acceleration, or open with ?q=low');
    throw e;
  }

  // Governor: every 2 s, take the median frame time (robust to one-off spikes such as
  // shader compilation); if it is consistently above budget, lower resolution.
  let last = performance.now();
  const started = last;
  let samples: number[] = [];
  let windowStart = last;
  let scale = 1;
  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (now - started > 4000 && !document.hidden) samples.push(dt * 1000);
    if (now - windowStart > 2000) {
      if (samples.length >= 6) {
        samples.sort((a, b) => a - b);
        const median = samples[samples.length >> 1]!;
        if (median > 23 && scale > 0.4) {
          scale = Math.max(0.4, scale * (median > 45 ? 0.7 : 0.85));
          world.setResolutionScale(scale);
          console.info(`[deadhand] governor: median ${median.toFixed(1)} ms -> resolution scale ${scale.toFixed(2)}`);
        }
      }
      samples = [];
      windowStart = now;
    }
    director.frame(dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  addEventListener('resize', () => world.resize());
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    ui.error('The graphics context was lost. Reload to continue — your progress in this run is kept.');
  });

  director.run().catch((e) => {
    console.error(e);
    ui.error('Something went wrong. Reload to continue — your progress in this run is kept.');
  });
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__dh = { world, director };
}
