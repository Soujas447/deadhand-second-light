// Captures real in-game frames at 1920x1080 for the cover image and the deck, and
// prints HTML pages to PDF. Drives a headless Chromium over the DevTools protocol
// with Node's built-in WebSocket: no extra packages.
//
//   node scripts/shots.mjs shots  <gameUrl> <outDir>       play one match, save PNGs
//   node scripts/shots.mjs png    <pageUrl> <out.png>      screenshot an HTML page (1920x1080)
//   node scripts/shots.mjs pdf    <pageUrl> <out.pdf>      print an HTML page to PDF
//
// CHROME=<path to chrome.exe> overrides the browser (default: Playwright's Chromium).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const [mode, url, out] = process.argv.slice(2);
if (!mode || !url || !out) {
  console.error('usage: node scripts/shots.mjs shots|png|pdf <url> <out>');
  process.exit(2);
}

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const root = join(homedir(), 'AppData', 'Local', 'ms-playwright');
  const dirs = readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse();
  if (!dirs.length) throw new Error('No Chromium found; set CHROME=');
  return join(root, dirs[0], 'chrome-win64', 'chrome.exe');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), 'dh-shots-'));
const chrome = spawn(findChrome(), [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--window-size=1920,1080', '--ignore-gpu-blocklist',
  // GPU=1 renders on the real graphics card (sharper HEAT frames); default is software rendering.
  ...(process.env.GPU ? ['--enable-gpu', '--use-angle=d3d11'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
  '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--no-first-run', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });

let ws;
let id = 0;
const pending = new Map();
function send(method, params = {}) {
  const msg = { id: ++id, method, params };
  return new Promise((resolve, reject) => {
    pending.set(msg.id, { resolve, reject });
    ws.send(JSON.stringify(msg));
  });
}

async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
        ws.onmessage = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.id && pending.has(m.id)) {
            const p = pending.get(m.id);
            pending.delete(m.id);
            if (m.error) p.reject(new Error(m.error.message));
            else p.resolve(m.result);
          }
        };
        return;
      }
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('Chromium did not start');
}

const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;
async function waitFor(expr, ms = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await evaluate(expr)) return true;
    await sleep(250);
  }
  const state = await evaluate(`JSON.stringify({ body: document.body.className, round: document.querySelector('.hud .round')?.textContent, hudHidden: document.querySelector('.hud')?.classList.contains('hidden'), ending: !!document.querySelector('.ending'), subs: document.querySelector('.subs')?.textContent, choices: document.querySelector('.choices')?.className })`);
  throw new Error('timed out waiting for: ' + expr + '\nstate: ' + state);
}
const KEYS = { Enter: [13, 'Enter', '\r'], Escape: [27, 'Escape', ''], '`': [192, 'Backquote', '`'], f: [70, 'KeyF', 'f'], '1': [49, 'Digit1', '1'], '2': [50, 'Digit2', '2'], '3': [51, 'Digit3', '3'], '4': [52, 'Digit4', '4'], ' ': [32, 'Space', ' '] };
async function key(k, holdMs = 40) {
  const [code, codeName, text] = KEYS[k];
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: codeName, windowsVirtualKeyCode: code, text });
  await sleep(holdMs);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: codeName, windowsVirtualKeyCode: code });
}
async function shot(file) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(file, Buffer.from(data, 'base64'));
  console.log('saved', file);
}

async function main() {
  await connect();
  await send('Page.enable');
  await send('Runtime.enable');
  // VIEW=390x844m for a phone-sized screen (m = mobile, touch); default 1920x1080.
  const [vw, vh, vm] = (process.env.VIEW || '1920x1080').match(/^(\d+)x(\d+)(m?)$/).slice(1);
  await send('Emulation.setDeviceMetricsOverride', { width: +vw, height: +vh, deviceScaleFactor: vm ? 2 : 1, mobile: !!vm });
  if (vm) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  if (mode === 'slides') {
    // One PNG per 1920x1080 slide, to proof a deck without a PDF viewer.
    mkdirSync(out, { recursive: true });
    await send('Page.navigate', { url });
    await waitFor('document.readyState === "complete"');
    await evaluate('document.fonts.ready.then(() => true)');
    const n = await evaluate('document.querySelectorAll(".s").length');
    for (let i = 0; i < n; i++) {
      await evaluate(`window.scrollTo(0, ${i * 1080}), true`);
      await sleep(300);
      await shot(join(out, `slide-${String(i + 1).padStart(2, '0')}.png`));
    }
    return;
  }
  if (mode === 'png' || mode === 'pdf') {
    await send('Page.navigate', { url });
    await waitFor('document.readyState === "complete"');
    await evaluate('document.fonts.ready.then(() => true)');
    await sleep(800);
    if (mode === 'png') await shot(out);
    else {
      const { data } = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
      writeFileSync(out, Buffer.from(data, 'base64'));
      console.log('saved', out);
    }
    return;
  }

  if (mode === 'js') {
    // js <url> <out.png>: load the page, run the script in SHOT_JS (a file; its value is printed), then screenshot.
    const { readFileSync } = await import('node:fs');
    await send('Page.navigate', { url });
    await waitFor('document.readyState === "complete"');
    const res = await evaluate(`(async () => { ${readFileSync(process.env.SHOT_JS, 'utf8')} })()`);
    console.log(typeof res === 'string' ? res : JSON.stringify(res));
    await shot(out);
    return;
  }

  if (mode === 'heat') {
    // HEAT: real frames from one bank job, driven by the game's own autopilot
    // (dev build only: needs window.__dh from `npm run dev`).
    mkdirSync(out, { recursive: true });
    const p = (n) => join(out, n);
    const H = 'window.__dh.director';
    await send('Page.navigate', { url });
    await waitFor(`!!window.__dh && ${H}.phase === 'title'`, 180000);
    await sleep(6000); // models and textures
    await shot(p('h01-title.png'));
    await key('Enter');
    await waitFor(`${H}.phase === 'drive'`, 60000);
    await evaluate(`${H}.auto = true, true`);
    const fps = await evaluate('new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => (++n, performance.now() - t0 < 2000 ? requestAnimationFrame(f) : r(n / 2)); requestAnimationFrame(f); })');
    console.log('fps', fps);
    await sleep(1500);
    await shot(p('h02-drive.png'));
    // HUD-free frames for the cover
    const clean = async (name) => {
      await evaluate(`document.body.classList.add('dh-clean'), true`);
      await sleep(150);
      await shot(p(name));
      await evaluate(`document.body.classList.remove('dh-clean'), true`);
    };
    await evaluate(`(() => { const st = document.createElement('style'); st.textContent = 'body.dh-clean .heat-hud, body.dh-clean .arcade-panel { visibility: hidden !important; }'; document.head.appendChild(st); return true; })()`);
    await clean('c01-drive.png');
    await waitFor(`${H}.phase === 'chase'`, 180000);
    await waitFor(`!!document.querySelector('.h-call.show')`, 20000);
    await sleep(600);
    await shot(p('h03-call.png'));
    const exit = await evaluate(`${H}.autoExit`);
    await key(String(exit + 1));
    await sleep(2000);
    await clean('c02-chase.png');
    await sleep(1500);
    await clean('c03-chase.png');
    await sleep(1500);
    await shot(p('h04-chase.png'));
    await waitFor(`${H}.phase === 'escaped' || ${H}.phase === 'over'`, 240000);
    await sleep(2500);
    await shot(p('h05-result.png'));
    return;
  }

  // ---- shots: one real match, played through the keyboard.
  mkdirSync(out, { recursive: true });
  const p = (n) => join(out, n);
  await send('Page.navigate', { url });
  await waitFor('!!document.querySelector(".start")');
  await sleep(1500);
  await shot(p('01-title.png'));

  await key('Enter');
  // The establishing shot with the title card over the world.
  await sleep(4200);
  await shot(p('02-opening.png'));
  await waitFor('!!document.querySelector(".howto")');
  await sleep(2500);
  await shot(p('03-howto.png'));
  await sleep(1500);
  await key('Enter');

  const plan = [
    { say: '1', move: '3' }, // promise to back off, and do it
    { say: '2', move: '2' }, // threaten, then only bluff
    { say: '3', move: '1' }, // say nothing, fire
    { say: '1', move: '2' },
    { say: '3', move: '3' },
  ];
  for (const [i, r] of plan.entries()) {
    await waitFor('!!document.querySelector(".choices.declare") || !!document.querySelector(".ending")', 180000);
    if (await evaluate('!!document.querySelector(".ending")')) break; // a catastrophe ends it early
    await sleep(900);
    if (i === 0) await shot(p('04-declare.png'));
    await key(r.say, 2600); // speaking is also select-and-hold
    await waitFor('!!document.querySelector(".choices:not(.declare)")', 120000);
    await sleep(1800);
    if (i === 1) {
      await key('`');
      await sleep(900);
      await shot(p('06-dev-overlay.png'));
      await key('`');
      await sleep(300);
    }
    if (i === 0) await shot(p('05-choose.png'));
    await key(r.move, 2600);
    if (i < plan.length - 1) {
      await waitFor('!!document.querySelector(".reveal.show .mindread, .reveal.show")', 60000);
      await sleep(1900);
      await shot(p(`07-reveal-r${i + 1}.png`));
    }
  }
  await waitFor('!!document.querySelector(".ending.show")', 240000);
  await sleep(9000);
  await shot(p('08-ending.png'));
  await evaluate('document.querySelector(".ending").scrollTop = 1e6, true');
  await sleep(400);
  await shot(p('09-ending-bottom.png'));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    try { ws?.close(); } catch { /* ignore */ }
    chrome.kill();
  });
