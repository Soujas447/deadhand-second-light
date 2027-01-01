// SIMULATED personas, decision layer: the real game code decides everything except the driving.
// Each chase: the persona's car moves in a straight line from the bank toward the exit it is heading
// for (the fake one first, if it fakes), and the REAL PoliceMind reads that position and heading
// (commit, bluff call, cars sent). Then the real escape() scores it: payout, orders, learning, crew,
// rivalry, end screen. Not modelled: road layout, crashes, busts.
const FROM = __FROM__, TO = __TO__, NIGHTS = __NIGHTS__;
const sleep = (t) => new Promise((r) => setTimeout(r, t));
const until = async (f, ms) => { const t0 = performance.now(); while (!f()) { if (performance.now() - t0 > ms) return false; await sleep(40); } return true; };
await until(() => window.__dh && window.__dh.director.phase === 'title', 240000);
await sleep(2000);
const H = window.__dh.director;
const B = await import('/src/heat/brain.ts');
const C = await import('/src/heat/city.ts');
H.view.render = () => {};
const realFrame = H.frame.bind(H);
let driving = false;
H.frame = (dt) => { if (!driving) realFrame(dt); };
const press = (code) => { dispatchEvent(new KeyboardEvent('keydown', { code })); dispatchEvent(new KeyboardEvent('keyup', { code })); };
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const PICK = (r, a) => a[Math.floor(r() * a.length)];
function persona(i) {
  const r = rng(7000 + i * 131);
  return {
    id: i,
    exitPolicy: PICK(r, ['fav', 'nearest', 'random', 'rotate', 'avoidLast', 'sameLast', 'farthest', 'counter']),
    fav: Math.floor(r() * 4),
    fake: PICK(r, [0, 0, 0.3, 0.7, 1]),
    dbl: PICK(r, [0, 0.5]),
    speed: PICK(r, [15, 19, 24]), // average m/s over a real route (turns, traffic), not top speed
    call: PICK(r, [0, 0, 0.5, 1]),
    crew: PICK(r, ['first', 'random', 'ai']),
    observant: r() < 0.5,
  };
}
let P, pr;
function chooseExit() {
  const order = H.order, prior = H.prior, last = H.mem.last;
  const any = () => Math.floor(pr() * 4);
  let e;
  switch (P.exitPolicy) {
    case 'fav': e = pr() < 0.8 ? P.fav : any(); break;
    case 'nearest': e = order[0]; break;
    case 'farthest': e = order[3]; break;
    case 'random': e = any(); break;
    case 'rotate': e = (H.mem.getaways + P.fav) % 4; break;
    case 'avoidLast': do { e = any(); } while (e === last); break;
    case 'sameLast': e = last >= 0 && pr() < 0.75 ? last : any(); break;
    case 'counter': e = [0, 1, 2, 3].sort((a, b) => prior[a] - prior[b])[0]; break;
  }
  if (P.observant && H.blocked.includes(e)) { const free = [0, 1, 2, 3].filter((x) => !H.blocked.includes(x)); e = free[Math.floor(pr() * free.length)]; }
  return e;
}
// straight-line chase fed to the real mind
function chase(real, fake) {
  const m = H.mind;
  const units = H.r.job >= 3 ? 2 : 1;
  let x = H.bankAt.x, z = H.bankAt.z, t = 0, target = fake >= 0 ? fake : real, switched = fake < 0;
  const gate = (e) => { const g = C.EXITS[e]; return { x: g.gx + g.ox * 45, z: g.gz + g.oz * 45 }; };
  const events = [];
  while (t < 120) {
    const fg = fake >= 0 ? gate(fake) : null;
    if (!switched && (m.sent.length > 0 || t > 10 || (fg && Math.hypot(fg.x - x, fg.z - z) < 80))) {
      switched = true;
      target = m.bluffCall && pr() < P.dbl ? fake : real;
    }
    const g = gate(target);
    const dx = g.x - x, dz = g.z - z, d = Math.hypot(dx, dz);
    if (d < 2) break;
    const v = P.speed;
    const vx = (dx / d) * v, vz = (dz / d) * v;
    x += vx * 0.1; z += vz * 0.1; t += 0.1;
    H.chaseT = t;
    for (const ev of m.update(0.1, { x, z, vx, vz }, t, units, { x, z })) events.push(ev.kind);
    if (switched && C.escapedVia(x, z) === target) break;
  }
  return { exit: target, t, events };
}
const res = [];
for (let i = FROM; i < TO; i++) {
  P = persona(i); pr = rng(900 + i);
  // startRun() reloads the police file from storage: wipe it so each persona really starts with no file (throwaway browser profile)
  localStorage.removeItem('deadhand.heat.v1');
  H.mem = B.emptyMemory();
  const pres = { persona: P, nights: [] };
  for (let n = 0; n < NIGHTS; n++) {
    const night = { jobs: [], errors: [] };
    press('Enter');
    if (!(await until(() => H.phase === 'drive', 30000))) { night.errors.push('no drive phase'); pres.nights.push(night); break; }
    H.auto = true;
    for (let j = 1; j <= 5; j++) {
      await until(() => H.phase === 'drive' && H.r.job === j, 20000);
      try { await H.startChase(); } catch (e) { night.errors.push('startChase ' + String(e).slice(0, 80)); }
      driving = true;
      const real = chooseExit();
      const fake = pr() < P.fake ? (real + 1 + Math.floor(pr() * 3)) % 4 : -1;
      if (P.call && pr() < P.call && H.callOpen) H.called = real;
      const prior = [...H.prior];
      const called = H.called;
      const before = H.r.score;
      const c = chase(real, fake);
      // a roadblock on the exit it took: the game's own costs (28% car, a fifth of the bag)
      if (H.blocked.includes(c.exit)) { H.player.hp = Math.max(1, H.player.hp - 28); H.r.bag = Math.round(H.r.bag * 0.8); }
      const hp = Math.round(H.player.hp);
      try { H.escape(c.exit); } catch (e) { night.errors.push('escape ' + String(e).slice(0, 80)); }
      driving = false;
      night.jobs.push({ job: j, real, fake, exit: c.exit, said: prior.indexOf(Math.max(...prior)), top: +Math.max(...prior).toFixed(2), pExit: +prior[c.exit].toFixed(2), t: Math.round(c.t), ev: c.events, called, paid: H.r.score - before, hp, sent: [...(H.sent ?? [])], blocked: [...H.blocked], fact: H.r.facts.at(-1) });
      // hire the persona's pick (the autopilot presses Enter on the focused card)
      await until(() => !!document.querySelector('.heat-panel.show .hjob'), 8000);
      const cards = [...document.querySelectorAll('.heat-panel.show [data-pick]')];
      if (cards.length) {
        let k = 0;
        if (P.crew === 'random') k = Math.floor(pr() * cards.length);
        if (P.crew === 'ai') { const a = cards.findIndex((el) => el.classList.contains('ai')); k = a < 0 ? 0 : a; }
        cards[k].focus();
      }
      if (j === 5) break;
    }
    if (!(await until(() => !!document.querySelector('.heat-panel.show .aover:not(.bail)'), 20000))) night.errors.push('no end screen');
    await sleep(300);
    const r = H.r;
    night.score = r.score;
    night.orders = r.orders;
    night.facts = r.facts.length;
    night.crew = [...H.crew];
    night.rival = document.querySelector('.rv-head')?.innerText ?? '';
    night.next = document.querySelector('.rv-next b')?.innerText ?? '';
    night.record = document.querySelector('.record')?.innerText ?? '';
    night.ordersLine = document.querySelector('.ords')?.innerText ?? '';
    night.title = document.querySelector('.aover h1, .aover .big, .aover [class*=title]')?.innerText ?? '';
    pres.nights.push(night);
    await sleep(1800);
  }
  res.push(pres);
}
return JSON.stringify(res);
