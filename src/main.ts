import { Arcade } from './arcade/arcade';
import { Director } from './director/director';
import { Heat } from './heat/heat';
import { World, pickQuality } from './render/world';
import { UI } from './ui/ui';
import { DefaultLoadingManager } from 'three';

declare const __BUILD__: string;
(window as unknown as { __booted: boolean }).__booted = true;
document.documentElement.dataset.build = __BUILD__;
console.info(`[deadhand] build ${__BUILD__}`);

// the loading screen in index.html: real progress from every model, texture and sky the game loads
const boot = document.getElementById('boot');
const bootBar = boot?.querySelector('i') as HTMLElement | null;
const bootText = boot?.querySelector('.bs') as HTMLElement | null;
let assetsDone = false;
DefaultLoadingManager.onLoad = () => (assetsDone = true);
DefaultLoadingManager.onProgress = (_url, loaded, total) => {
  assetsDone = loaded >= total;
  if (bootBar) bootBar.style.width = `${Math.max(4, Math.round((loaded / Math.max(1, total)) * 100))}%`;
  if (bootText) bootText.textContent = `Loading the city · ${loaded} of ${total}`;
};
const hideBoot = () => {
  if (!boot || boot.classList.contains('gone')) return;
  boot.classList.add('gone');
  setTimeout(() => boot.remove(), 700);
};
// gone when the first screen is up (HEAT's title, or any other mode's UI), and never later than 45 s
const bootWatch = setInterval(() => {
  if (document.querySelector('#ui .atitle, #ui > *:not(:empty)') && assetsDone) {
    clearInterval(bootWatch);
    hideBoot();
  }
}, 150);
setTimeout(hideBoot, 45000);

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
  let world: { setResolutionScale(s: number): void; resize(): void; stepQuality?(dir: number): boolean; setQuality?(t: number): void };
  let director: { frame(dt: number): void; run(): Promise<void> };
  try {
    if (classic || lanes) {
      const w = new World(canvas, pickQuality());
      world = w;
      director = classic ? new Director(w, ui) : new Arcade(w, uiRoot);
      hideBoot(); // these modes draw their own first screen at once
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

  // Governor. Every 1.5 s, look at the frame times (median, so one shader compile does
  // not count). Slow: step down the quality ladder (HEAT gives up mirror detail before
  // resolution). Smooth for a while: try one step up; if that step is slow at once, it
  // becomes the ceiling for a minute so the picture does not keep flickering between two.
  // The arcade modes only have resolution scale.
  let last = performance.now();
  const started = last;
  let samples: number[] = [];
  let windowStart = last;
  let scale = 1;
  let good = 0;
  let ceiling = 0; // the richest tier we may try (lower number = richer)
  let ceilingUntil = 0;
  let raisedAt = -1e9;
  if (world.setQuality) {
    // a first guess from the GPU: integrated and mobile chips start a few steps down
    const gl = canvas.getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const gpu = String((info && gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) ?? '');
    const weak = /Intel|UHD|Iris|Mali|Adreno|PowerVR|Apple GPU|SwiftShader|llvmpipe|Microsoft Basic/i.test(gpu) || navigator.maxTouchPoints > 0;
    world.setQuality(weak ? 3 : 0);
    console.info(`[deadhand] GPU "${gpu}" -> start at quality step ${weak ? 3 : 0}`);
  }
  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (now - started > 3000 && !document.hidden) samples.push(dt * 1000);
    if (now - windowStart > 1500) {
      if (samples.length >= 8) {
        samples.sort((a, b) => a - b);
        const median = samples[samples.length >> 1]!;
        const p90 = samples[Math.floor(samples.length * 0.9)]!;
        if (world.stepQuality) {
          const q = (world as { quality?: number }).quality ?? 0;
          if (median > 20.5) {
            // just raised and already slow: that step is too rich, do not retry it for a minute
            if (now - raisedAt < 4000) {
              ceiling = q + 1;
              ceilingUntil = now + 60000;
            }
            if (world.stepQuality(-1) && median > 34) world.stepQuality(-1);
            good = 0;
            console.info(`[deadhand] governor: median ${median.toFixed(1)} ms -> quality step ${(world as { quality?: number }).quality}`);
          } else if (p90 < 18.5 && median < 17.6) {
            if (now > ceilingUntil) ceiling = 0;
            if (++good >= 4 && q > ceiling && world.stepQuality(1)) {
              good = 0;
              raisedAt = now;
              console.info(`[deadhand] governor: smooth (${median.toFixed(1)} ms) -> quality step ${q - 1}`);
            }
          } else good = 0;
        } else if (median > 23 && scale > 0.4) {
          scale = Math.max(0.4, scale * (median > 45 ? 0.7 : 0.85));
          world.setResolutionScale(scale);
          console.info(`[deadhand] governor: median ${median.toFixed(1)} ms -> resolution scale ${scale.toFixed(2)}`);
        }
      }
      samples = [];
      windowStart = now;
    }
    requestAnimationFrame(loop);
    try {
      director.frame(dt);
    } catch (e) {
      console.error(e);
      if (!frameErr) ui.error('Something went wrong in this frame. The game keeps running; reload if it looks stuck.');
      frameErr = true;
    }
  };
  let frameErr = false;
  requestAnimationFrame(loop);
  addEventListener('resize', () => world.resize());
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    ui.error('The graphics context was lost. It will reload by itself when the browser gives it back; your police file is kept.');
  });
  canvas.addEventListener('webglcontextrestored', () => location.reload());

  director.run().catch((e) => {
    console.error(e);
    ui.error('Something went wrong. Reload to continue — your progress in this run is kept.');
  });
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__dh = { world, director };
}
