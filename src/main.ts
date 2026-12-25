import { Arcade } from './arcade/arcade';
import { Director } from './director/director';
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
  let world: World;
  try {
    world = new World(canvas, pickQuality());
  } catch (e) {
    console.error(e);
    ui.error('The renderer could not start on this device. Try enabling hardware acceleration, or open with ?q=low');
    throw e;
  }
  // The arcade is the main game; the original five-round duel stays one click away (?classic).
  const q = new URLSearchParams(location.search);
  const classic = ['classic', 'again', 'practice', 'howto', 'skip', 'dev'].some((k) => q.has(k));
  const director: { frame(dt: number): void; run(): Promise<void> } = classic ? new Director(world, ui) : new Arcade(world, uiRoot);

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
      if (samples.length > 20) {
        samples.sort((a, b) => a - b);
        const median = samples[samples.length >> 1]!;
        if (median > 23 && scale > 0.55) {
          scale *= 0.85;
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
