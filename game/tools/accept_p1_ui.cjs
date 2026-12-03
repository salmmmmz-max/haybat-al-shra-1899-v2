#!/usr/bin/env node
// Acceptance checks for fix group p1_ui (what the player reads and touches) on the REAL page "/?test=1" (and "/" for the title)
// with phone contexts (isMobile, hasTouch, DPR 1 for probes) and trusted touch (CDP Input.dispatchTouchEvent / touchscreen.tap).
// Time runs in real time inside the page (a 60 Hz pump of G.loop.tick) so CSS transitions and sim time agree.
// Needs a dev build:  node tools/build.mjs --dev
//   node tools/accept_p1_ui.cjs [--only UX-01,UX-03] [--verbose] [--shots <dir>]
// Prints ONE JSON line { items: { 'UX-01': { pass, detail }, ... } } on stdout; exit 0 only if every item passes. Diagnostics -> stderr.
const path = require('path');
const fs = require('fs');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
const verbose = argv.includes('--verbose');
const shots = argv.includes('--shots') ? path.resolve(argv[argv.indexOf('--shots') + 1]) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const log = (...a) => { if (verbose) console.error(...a); };
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const items = {};
const rec = (id, pass, detail) => { items[id] = { pass: !!pass, detail }; log(id, pass ? 'PASS' : 'FAIL', JSON.stringify(detail)); };
const want = id => !only || only.includes(id);
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
let browser, server, base;
const bad = [];

// ------------------------------------------------------------------------------------------------ in-page probe library
const LIB = () => {
  const P = (window.__p1 = {});
  /** effective opacity (product up to the document) and display */
  P.op = el => { let o = 1; for (let p = el; p && p.nodeType === 1; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.display === 'none' || cs.visibility === 'hidden') return 0; o *= +cs.opacity; } return o; };
  /** z of the element's top-level layer under #ui (stacking order used for the occlusion test) */
  const ui = () => document.getElementById('ui');
  P.layer = el => { let p = el; while (p && p.parentElement && p.parentElement !== ui()) p = p.parentElement; return p; };
  P.z = el => { const l = P.layer(el); if (!l || l === document.body) return 0; const z = parseInt(getComputedStyle(l).zIndex, 10); return isNaN(z) ? 0 : z; };
  const OCC = ['.lb.top', '.lb.bot', '.card:not(.hidden)', '.fade', '.dlg:not(.hidden)', '.choices:not(.hidden)', '.menu.on .panel', '.loading:not(.hidden)', '.rot-hint:not(.hidden)', '.hud .obj', '.prompt-w', '.toast'];
  P.inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  /** is point (viewport) covered by an opaque-ish layer drawn above `el`? returns the covering selector or null */
  P.coveredAt = (el, x, y) => {
    const zE = P.z(el), lE = P.layer(el), order = [...ui().children];
    for (const s of OCC) for (const o of document.querySelectorAll(s)) {
      if (o === el || o.contains(el) || el.contains(o)) continue;
      const lo = P.layer(o); if (lo === lE) continue;
      const zo = P.z(o); if (zo < zE || (zo === zE && order.indexOf(lo) < order.indexOf(lE))) continue;
      if (P.op(o) < 0.35) continue;
      const r = o.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
      if (P.inside(r, x, y)) return s;
    }
    return null;
  };
  /** visibility 0..1 = effective opacity × share of 5 sample points inside the viewport and not covered */
  P.vis = el => {
    if (!el || !el.isConnected) return 0;
    const o = P.op(el); if (o < 0.01) return 0;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return 0;
    const pts = [[0.5, 0.5], [0.2, 0.3], [0.8, 0.3], [0.2, 0.7], [0.8, 0.7]]; let ok = 0;
    for (const [fx, fy] of pts) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      if (!P.coveredAt(el, x, y)) ok++;
    }
    return o * ok / pts.length;
  };
  /** deepest elements under #ui whose text contains s */
  P.byText = s => [...ui().querySelectorAll('*')].filter(e => e.textContent.includes(s) && ![...e.children].some(c => c.textContent.includes(s)));
  P.textVis = s => Math.max(0, ...P.byText(s).map(P.vis));
  /** rect in STAGE coordinates (the rotated stage is drawn turned 90°) */
  P.srect = el => {
    const r = el.getBoundingClientRect(), G = window.__hs && window.__hs.G, S = G ? G.stage : { rotated: document.getElementById('stage').classList.contains('rot'), h: innerWidth };
    if (!S.rotated) return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height };
    const h = S.h || innerWidth;
    return { left: r.top, right: r.bottom, top: h - r.right, bottom: h - r.left, w: r.height, h: r.width };
  };
  P.ov = (a, b, pad = 0) => !(a.right <= b.left + pad || b.right <= a.left + pad || a.bottom <= b.top + pad || b.bottom <= a.top + pad);
  /** 60 Hz real-time pump of the game loop (render only when asked) */
  P.pump = on => { const G = window.__hs.G; clearInterval(P._pump); P._pump = 0; if (on) P._pump = setInterval(() => { G.loop.render = !!P.render; G.loop.tick(1 / 60); }, 1000 / 60); };
  P.dev = () => { const pre = document.querySelector('body > pre'); if (pre) pre.style.display = 'none'; };
};

async function openPage(vp, o = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: o.dpr || 1, hasTouch: true, isMobile: true, userAgent: UA, locale: 'ar-SA' });
  if (o.save) await ctx.addInitScript(s => { try { if (!sessionStorage.getItem('p1ui-seeded')) { localStorage.setItem('hs1899.save.v1', s); sessionStorage.setItem('p1ui-seeded', '1'); } } catch (e) { /* */ } }, JSON.stringify(o.save));
  await ctx.addInitScript(LIB);
  const page = await ctx.newPage();
  const tag = `${vp.width}x${vp.height}`;
  page.on('pageerror', e => bad.push(tag + ' pageerror: ' + String(e && e.stack || e).slice(0, 240)));
  page.on('console', m => { if (m.type() === 'error' && !/WebSocket|\/ws|426/.test(m.text())) bad.push(tag + ' console: ' + m.text().slice(0, 240)); });
  await page.goto(base + (o.url || '/?test=1&q=low'), { waitUntil: 'load' });
  if (!o.url || o.url.includes('test=1')) {
    await page.waitForFunction('window.__hs && window.__hs.G', null, { timeout: 90000 });
    await page.evaluate(() => { window.__p1.dev(); const G = window.__hs.G; G.state.fastText = false; G.ui.menus.hideAll(); });
  }
  page.cdp = await ctx.newCDPSession(page);
  return page;
}
const ev = (page, fn, arg) => page.evaluate(`(async () => (${fn.toString()})(window.__hs && window.__hs.G, window.__p1, ${JSON.stringify(arg === undefined ? null : arg)}))()`);
async function touch(page, type, pts) { await page.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id = 1]) => ({ x, y, id })) }); }
async function tap(page, x, y, ms = 60) { await touch(page, 'touchStart', [[x, y]]); await sleep(ms); await touch(page, 'touchEnd', []); }
async function drag(page, x0, y0, x1, y1, n = 14, ms = 420) {
  await touch(page, 'touchStart', [[x0, y0]]); await sleep(30);
  for (let i = 1; i <= n; i++) { await touch(page, 'touchMove', [[x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]]); await sleep(ms / n); }
  await sleep(40); await touch(page, 'touchEnd', []); await sleep(60);
}
/** stage point → viewport point (the rotated stage is turned 90°: stage (x, y) → client (h - y, x)) */
const toClient = (rot, sh, x, y) => (rot ? { x: sh - y, y: x } : { x, y });

/** start chapter `n` at `beat`, wait for the loading to end, then pump in real time until `cond` (or timeout) */
async function startBeat(page, n, beat, cond = "G.state.mode === 'play'", ms = 60000) {
  await ev(page, (G, P, a) => { P.pump(false); G.sys.director.startChapter(a.n, a.beat); }, { n, beat });
  const t0 = Date.now();
  for (;;) {
    const s = await ev(page, (G, P, c) => { if (G.state.mode === 'loading') { G.loop.render = false; G.loop.tick(1 / 60); return 'loading'; } if (!P._pump) P.pump(true); return eval(c) ? 'ok' : G.state.mode; }, cond);
    if (s === 'ok') return Date.now() - t0;
    if (Date.now() - t0 > ms + 60000) return -1;
    await sleep(s === 'loading' ? 30 : 100);
  }
}
async function shot(page, name) { if (!shots) return; await ev(page, (G, P) => { P.render = true; }); await sleep(120); await page.screenshot({ path: path.join(shots, name + '.png') }); await ev(page, (G, P) => { P.render = false; }); }

// ================================================================================================ UX-01 / P1-04 · intro VO + skip label
async function checkIntro(page) {
  const d = {};
  // p2_opening: chapter 1 opens on c1_scream (card, then فهيد running in shouting — his line is the cinematic's subtitle — with the
  // «تجاوز» chip); the old intro glide's two VO lines became this one line (VO1 = VO2)
  const VO1 = 'الوضحا قطعت قيدها', VO2 = VO1, SKIP = 'تجاوز';
  // 1) watch the whole glide: the two VO lines and «تجاوز» must be readable during the cinematic; nothing stale in play
  await startBeat(page, 1, 'c1_scream', "G.state.beat === 'c1_scream'");
  const samp = [];
  for (let i = 0; i < 90; i++) {
    samp.push(await ev(page, (G, P, a) => ({ t: +G.time.now.toFixed(2), mode: G.state.mode, beat: G.state.beat, vo1: +P.textVis(a.VO1).toFixed(2), vo2: +P.textVis(a.VO2).toFixed(2), skip: +P.textVis(a.SKIP).toFixed(2), card: !!document.querySelector('.card.on') }), { VO1, VO2, SKIP }));
    const last = samp[samp.length - 1];
    if (last.beat === 'c1_scream' && last.mode === 'play' && samp.filter(s => s.beat === 'c1_scream' && s.mode === 'play').length > 12) break;
    await sleep(200);
  }
  const cine = samp.filter(s => s.mode === 'cine'), play = samp.filter(s => s.mode === 'play' && s.beat === 'c1_scream');
  d.watch = { samples: samp.length, cineVo1: Math.max(0, ...cine.map(s => s.vo1)), cineVo2: Math.max(0, ...cine.map(s => s.vo2)), cineSkip: Math.max(0, ...cine.map(s => s.skip)),
    playVo: Math.max(0, ...play.map(s => Math.max(s.vo1, s.vo2))), playSkip: Math.max(0, ...play.map(s => s.skip)), firstPlayT: play.length ? play[0].t : null };
  const ok1 = d.watch.cineVo1 >= 0.6 && d.watch.cineVo2 >= 0.6 && d.watch.cineSkip >= 0.6 && d.watch.playVo < 0.05 && d.watch.playSkip < 0.05 && play.length > 0;
  // 2) tap through the glide: the VO stops, the chapter card comes without the play HUD over it, and nothing stale after
  await startBeat(page, 1, 'c1_scream', "G.state.beat === 'c1_scream'");
  const t0 = await ev(page, G => G.time.now);
  await page.waitForFunction(([v, t0]) => window.__p1.textVis(v) > 0.5 || window.__hs.G.time.now - t0 > 4.6, [VO1, t0], { timeout: 30000 }).catch(() => {});
  d.skipTapAt = r2((await ev(page, G => G.time.now)) - t0);
  const vp = page.viewportSize();
  await tap(page, vp.width * 0.5, vp.height * 0.5);
  const s2 = [];
  for (let i = 0; i < 50; i++) {
    s2.push(await ev(page, (G, P, a) => ({ t: +G.time.now.toFixed(2), mode: G.state.mode, beat: G.state.beat, vo: +Math.max(P.textVis(a.VO1), P.textVis(a.VO2)).toFixed(2), card: !!document.querySelector('.card.on'),
      hud: +P.op(document.querySelector('.hud')).toFixed(2), touch: !document.querySelector('.touch').classList.contains('off') }), { VO1, VO2 }));
    const l = s2[s2.length - 1]; if (l.beat === 'c1_scream' && l.mode === 'play' && s2.filter(s => s.beat === 'c1_scream' && s.mode === 'play').length > 8) break;
    await sleep(200);
  }
  const afterCine = s2.filter(s => s.mode !== 'cine');
  log("skip samples", JSON.stringify(s2.map(s => [s.t, s.mode, s.beat, s.vo, s.card ? 1 : 0, s.hud, s.touch ? 1 : 0])));
  d.skip = { samples: s2.length, voAfterCine: Math.max(0, ...afterCine.map(s => s.vo)), cardWithHud: s2.filter(s => s.card && (s.hud > 0.05 || s.touch)).length, reachedWake: s2.some(s => s.beat === 'c1_scream' && s.mode === 'play') };
  const ok2 = d.skip.voAfterCine < 0.05 && d.skip.cardWithHud === 0 && d.skip.reachedWake;
  rec('UX-01', ok1 && ok2, d);
  items['P1-04'] = items['UX-01'];
}

// ------------------------------------------------------------------------------------------------ in-game helpers (c1_scream, play)
/** fresh c1_scream in play mode (cold start; p2_opening: was c1_wake), real-time pump running */
async function wake(page) { await startBeat(page, 1, 'c1_scream', "G.state.mode === 'play' && G.state.beat === 'c1_scream'"); await sleep(300); }
/** run a director call in the current beat (promise kept on window, aborts swallowed) */
const dcall = (page, js) => ev(page, (G, P, src) => {
  const d0 = G.sys.director.d; window.__dres = window.__dres || {};
  // every promise the snippet makes is kept quiet when the beat it belongs to is aborted by the next check
  const d = new Proxy(d0, { get: (o, k) => { const v = o[k]; return typeof v === 'function' ? (...a) => { const r = v.apply(o, a); if (r && r.catch) r.catch(() => {}); return r; } : v; } });
  const f = new Function('G', 'd', 'P', src); const r = f(G, d, P); if (r && r.catch) r.catch(() => {}); return true; }, js);
/** sample fn (a source string of an expression using G, P) every ~33 ms of real time for `ms` milliseconds (in-page) */
const sampleFor = (page, ms, expr) => ev(page, (G, P, a) => new Promise(res => { const f = new Function('G', 'P', 'return (' + a.expr + ')'); const out = []; const t0 = performance.now(); const id = setInterval(() => { out.push(f(G, P)); if (performance.now() - t0 > a.ms) { clearInterval(id); res(out); } }, 33); }), { ms, expr });
/** tap through an open dialogue until it closes (each line: one tap ends the typing, the next one advances) */
const skipLines = async (page, n = 40, gap = 200) => { for (let i = 0; i < n; i++) { const m = await ev(page, G => { if (G.state.mode === 'dialogue') G.input.tap('skip'); return G.state.mode; }); if (m !== 'dialogue') return true; await sleep(gap); } return false; };

// ================================================================================================ bark overlap · C3-17 · C5-08
async function checkToasts(page) {
  const BARK = 'الحقها يا ضاري', REACT = 'وأنزل أحد الرماة بندقه';
  // --- bark overlap: a bark on screen when a dialogue opens, and a bark fired while a dialogue is open
  await wake(page);
  await dcall(page, "d.bark('c1_scream.bark.2'); setTimeout(() => { window.__dres.t1 = d.talk('c1_mud.greet'); }, 500);");
  await sleep(560);
  const during1 = await sampleFor(page, 1500, `({ dlg: P.op(document.querySelector('.dlg')), bark: P.textVis(${JSON.stringify(BARK)}) })`);
  await skipLines(page); await sleep(300);
  const after1 = await sampleFor(page, 1200, `({ mode: G.state.mode, bark: P.textVis(${JSON.stringify(BARK)}) })`);
  await wake(page);
  await dcall(page, "window.__dres.t2 = d.talk('c1_mud.greet'); setTimeout(() => d.bark('c1_scream.bark.2'), 600);");
  await sleep(700);
  const during2 = await sampleFor(page, 1200, `({ dlg: P.op(document.querySelector('.dlg')), bark: P.textVis(${JSON.stringify(BARK)}) })`);
  await skipLines(page); await sleep(300);
  const after2 = await sampleFor(page, 1200, `({ mode: G.state.mode, bark: P.textVis(${JSON.stringify(BARK)}) })`);
  log('during1', JSON.stringify(during1.slice(0, 6)), 'after1', JSON.stringify(after1.slice(0, 8)));
  const mx = (a, k, f = () => true) => r2(Math.max(0, ...a.filter(f).map(s => s[k])));
  const db = { barkWhileDlgOpening: mx(during1, 'bark', s => s.dlg > 0.3), barkAfterDlg: mx(after1, 'bark', s => s.mode === 'play'),
    barkFiredInDlg: mx(during2, 'bark', s => s.dlg > 0.3), barkFiredInDlgAfter: mx(after2, 'bark', s => s.mode === 'play') };
  rec('bark', db.barkWhileDlgOpening < 0.05 && db.barkAfterDlg < 0.05 && db.barkFiredInDlg < 0.05 && db.barkFiredInDlgAfter < 0.05, db);

  // --- C3-17: a toast must count down while a dialogue is open (and never come back after it)
  await wake(page);
  await dcall(page, "G.ui.hud.toast(G.t('c5_words.r1.a.circle'), 4); window.__dres.t0 = G.time.now; setTimeout(() => { window.__dres.t3 = d.talk('c1_mud.greet'); }, 1000);");
  await sleep(1100);
  const inDlg = await sampleFor(page, 5200, `({ t: G.time.now - window.__dres.t0, mode: G.state.mode, v: P.textVis(${JSON.stringify(REACT)}) })`);
  await skipLines(page); await sleep(300);
  const back = await sampleFor(page, 1200, `({ mode: G.state.mode, v: P.textVis(${JSON.stringify(REACT)}) })`);
  log('inDlg', JSON.stringify(inDlg.filter((x, i) => i % 10 === 0)), 'back', JSON.stringify(back.slice(0, 8)));
  const lastSeen = Math.max(0, ...inDlg.filter(s => s.v > 0.5).map(s => s.t));
  const dc = { visibleAfterDialogue: mx(back, 'v', s => s.mode === 'play'), lastSeenInDialogue: r2(lastSeen) };
  rec('C3-17', dc.visibleAfterDialogue < 0.05 && lastSeen < 4.6, dc);

  // --- C5-08: the circle's reaction (a 4 s toast) stays readable when the next dialogue opens 1.7 s later, clear of the panel
  await wake(page);
  await dcall(page, "G.ui.hud.toast(G.t('c5_words.r1.a.circle'), 4); window.__dres.t0 = G.time.now; setTimeout(() => { window.__dres.t4 = d.talk('c1_mud.greet'); }, 1700);");
  await sleep(1750);
  const rx = await sampleFor(page, 3000, `(() => { const t = P.byText(${JSON.stringify(REACT)}).sort((p, q) => P.vis(q) - P.vis(p))[0], dl = document.querySelector('.dlg'); const a = t && P.srect(t), b = dl && P.srect(dl);
    return { t: G.time.now - window.__dres.t0, mode: G.state.mode, v: t ? P.vis(t) : 0, dlg: dl ? P.op(dl) : 0, ov: !!(a && b && P.op(dl) > 0.3 && t && P.vis(t) > 0.3 && P.ov(a, b)) }; })()`);
  log('C5-08 rx', JSON.stringify(rx.filter((x, i) => i % 10 === 0)));
  const inWin = rx.filter(s => s.t >= 2.0 && s.t <= 3.7 && s.mode === 'dialogue');
  const d5 = { samplesInDialogue: inWin.length, minVisibleT2to37: inWin.length ? r2(Math.min(...inWin.map(s => s.v))) : 0, overlapsPanel: rx.some(s => s.ov), goneBy: r2(Math.min(9, ...rx.filter(s => s.t > 3 && s.v < 0.05).map(s => s.t))) };
  rec('C5-08', inWin.length > 5 && d5.minVisibleT2to37 >= 0.6 && !d5.overlapsPanel && d5.goneBy <= 4.6, d5);
  await skipLines(page);
}

// ================================================================================================ C2-18 · the letterbox and the first line after a cinematic
async function checkLetterbox(page) {
  await wake(page);
  await dcall(page, `const pl = G.actors.player, p = pl.pos; window.__dres.ct = (async () => {
    await d.cine([{ pos: [p.x + 3, p.y + 2.2, p.z - 3], look: [p.x, p.y + 1.4, p.z], dur: 0.8, cut: true }]);
    await d.talk('c1_mud.greet'); })();`);
  // real-time sampler: from the moment the panel starts to show, how long does the black bottom bar still sit under / over it?
  const s = await ev(page, (G, P) => new Promise(res => {
    const out = []; let t0 = null; const dl = document.querySelector('.dlg'), lb = document.querySelector('.lb.bot'), tx = document.querySelector('.dlg .text');
    const id = setInterval(() => {
      const on = dl.classList.contains('on');
      if (on && t0 === null) t0 = performance.now();
      if (t0 !== null) {
        const a = dl.getBoundingClientRect(), b = lb.getBoundingClientRect(); const ov = Math.max(0, Math.min(a.bottom, b.bottom, innerHeight) - Math.max(a.top, b.top));
        const tr = tx.getBoundingClientRect(); const textCovered = !!P.coveredAt(tx, tr.left + tr.width / 2, tr.bottom - 4);
        out.push({ t: (performance.now() - t0) / 1000, ov, op: +P.op(dl).toFixed(2), textCovered });
        if (performance.now() - t0 > 1200) { clearInterval(id); res(out); }
      }
    }, 16);
    setTimeout(() => { clearInterval(id); res(out); }, 8000);
  }));
  const barT = Math.max(0, ...s.filter(x => x.ov > 1).map(x => x.t));
  const d = { samples: s.length, barUnderPanelSec: r2(barT), textCovered: s.some(x => x.textCovered && x.op > 0.5) };
  rec('C2-18', s.length > 10 && barT <= 0.2 && !d.textCovered, d);
  await skipLines(page);
}

// ================================================================================================ UX-09 · a chapter card shown in play mode
async function checkCardInPlay(page) {
  await wake(page);
  await dcall(page, "window.__dres.card = d.card('c3', { seconds: 8 });");
  await sleep(700);
  const st = await ev(page, (G, P) => ({ mode: G.state.mode, card: !!document.querySelector('.card.on'), hud: +P.op(document.querySelector('.hud')).toFixed(2),
    touch: !document.querySelector('.touch').classList.contains('off'), stickVis: +P.op(document.querySelector('.stick')).toFixed(2), pause: !document.querySelector('.tb.pause').classList.contains('hidden') }));
  await sleep(500);
  const vp = page.viewportSize();
  await tap(page, vp.width * 0.2, vp.height * 0.6);            // a tap where the stick pad lives
  await sleep(250);
  const after = await ev(page, () => ({ cardOn: !!document.querySelector('.card.on') }));
  const d = { ...st, cardOnAfterTap: after.cardOn };
  rec('UX-09', st.card && st.hud < 0.05 && !st.touch && st.pause && !after.cardOn, d);
}

// ================================================================================================ UX-06 · the fail card can be read and held
async function checkFail(page) {
  const KEY = 'fail.thirst.self';
  const words = await ev(page, (G, P, k) => G.t(k).trim().split(/\s+/).length, KEY);
  const need = Math.max(2.6, 1.2 + 0.3 * words);
  // a) no tap: how long is the explanation on screen?
  await wake(page);
  const txt = await ev(page, (G, P, k) => G.t(k).slice(0, 14), KEY);
  await dcall(page, `window.__dres.f = d.failAndRestart('${KEY}');`);
  const a = await sampleFor(page, Math.ceil(need * 1000) + 2500, `({ t: G.time.now, v: P.textVis(${JSON.stringify(txt)}), cont: Math.max(P.textVis(G.t('ui.tapContinue') || '@@'), 0) })`);
  const on = a.filter(s => s.v > 0.5); const shown = on.length ? on[on.length - 1].t - on[0].t : 0;
  const contAt = (() => { const c = a.find(s => s.cont > 0.5); return c && on.length ? r2(c.t - on[0].t) : null; })();
  // b) tap after 1.5 s: the card goes and the beat restarts early
  await wake(page);
  await dcall(page, `window.__dres.f2 = d.failAndRestart('${KEY}');`);
  await page.waitForFunction(t => window.__p1.textVis(t) > 0.5, txt, { timeout: 8000 }).catch(() => {});
  const tIn = await ev(page, G => G.time.now);
  await sleep(1500);
  const vp = page.viewportSize(); await tap(page, vp.width * 0.5, vp.height * 0.5);
  const b = await sampleFor(page, 1500, `({ t: G.time.now, v: P.textVis(${JSON.stringify(txt)}) })`);
  const gone = b.find(s => s.v < 0.05);
  const d = { words, needSec: r2(need), shownSec: r2(shown), continueHintAt: contAt, tapAt: 1.5, goneAfterTapSec: gone ? r2(gone.t - tIn - 1.5) : null };
  rec('UX-06', shown >= need - 0.35 && contAt !== null && contAt <= 1.6 && gone && gone.t - tIn <= 2.4, d);
  await startBeat(page, 1, 'c1_scream', "G.state.mode === 'play' && G.state.beat === 'c1_scream'");
}

// ================================================================================================ C2-09 / C4-11 / UX-08 · choices say they need a hold
async function checkChoiceHint(page) {
  await wake(page);
  await dcall(page, `window.__dres.ch = d.choice('c2_ration.ask', [{ key: 'c2_ration.choice.self', value: 'self', confirm: true }, { key: 'c2_ration.choice.child', value: 'child', confirm: true }, { key: 'c2_ration.choice.elder', value: 'elder', confirm: true }]).then(v => { window.__dres.choice = v; });`);
  await sleep(1000);
  const HINT = await ev(page, G => G.t('prompt.confirm'));
  const g = await ev(page, (G, P, h) => {
    const el = P.byText(h)[0], opts = [...document.querySelectorAll('.choices .opt')];
    const r = el && P.srect(el), last = opts.length && P.srect(opts[opts.length - 1]);
    return { hintVis: el ? +P.vis(el).toFixed(2) : 0, below: !!(r && last && r.top >= last.bottom - 2), overlapsOpt: !!(r && opts.some(o => P.ov(r, P.srect(o)))), inStage: !!(r && r.top >= 0 && r.bottom <= G.stage.h + 1) };
  }, HINT);
  // a short tap must not pick, and must say why (a visible nudge: the fill pulses and/or the hint pulses)
  const ob = await ev(page, () => { const o = document.querySelectorAll('.choices .opt')[1]; const r = o.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const watch = ev(page, (G, P) => new Promise(res => { let mx = 0, nudge = false; const o = document.querySelectorAll('.choices .opt')[1]; const t0 = performance.now();
    const id = setInterval(() => { mx = Math.max(mx, +getComputedStyle(o).getPropertyValue('--p') || 0, +(o.style.getPropertyValue('--p') || 0)); const hint = document.querySelector('.choices .hold-hint'); if (hint && hint.classList.contains('nudge')) nudge = true; if (o.classList.contains('nudge')) nudge = true; if (performance.now() - t0 > 700) { clearInterval(id); res({ mx, nudge }); } }, 16); }));
  await tap(page, ob.x, ob.y, 80);
  const nud = await watch;
  await sleep(300);
  const stillOpen = await ev(page, () => !document.querySelector('.choices').classList.contains('hidden') && !window.__dres.choice);
  // a real hold picks
  await touch(page, 'touchStart', [[ob.x, ob.y]]); await sleep(800); await touch(page, 'touchEnd', []); await sleep(400);
  const picked = await ev(page, () => window.__dres.choice || null);
  const d = { ...g, shortTapPicked: !stillOpen, nudgeFillMax: r2(nud.mx), nudgeClass: nud.nudge, holdPicked: picked };
  const ok = g.hintVis >= 0.6 && g.below && !g.overlapsOpt && g.inStage && stillOpen && (nud.mx >= 0.25 || nud.nudge) && picked === 'child';
  rec('C2-09', ok, d); items['C4-11'] = items['C2-09']; items['UX-08'] = items['C2-09'];
}

// ================================================================================================ P1-05 · the first target is not hidden by the tutorial pill
async function checkFirstTarget(page, tag) {
  await wake(page);
  await sleep(1400);                                              // the camera eases onto the Sheikh (1 s)
  const r = await ev(page, (G, P) => {
    const mani = G.actors.npcs.get('mani'), L = G.sys.director.level;
    const proj = (x, y, z) => { const v = G.camera.position.clone().set(x, y, z).project(G.camera); return { x: (v.x * 0.5 + 0.5) * G.stage.w, y: (-v.y * 0.5 + 0.5) * G.stage.h, front: v.z < 1 }; };
    // p2_opening: the first target is the hobble in the pen (c1_scream) — its marker (1.1 m up) and the rope on the ground; the
    // Sheikh is no longer the first target (he stands at the well while فهيد calls Dhari to the pen)
    const w = L.poi('rope'), m = { x: w.x, y: G.world.terrain.heightAt(w.x, w.z) + 1.1 - 1.62, z: w.z };
    const head = proj(m.x, m.y + 1.62, m.z), well = proj(w.x, G.world.terrain.heightAt(w.x, w.z) + 1.0, w.z);
    const pill = document.querySelector('.prompt-w.on'), obj = document.querySelector('.obj .o:not(.none)');
    const pr = pill && P.vis(pill) > 0.3 ? P.srect(pill) : null, orr = obj ? P.srect(obj) : null;
    const inR = (q, rr, pad = 4) => !!(rr && q.x >= rr.left - pad && q.x <= rr.right + pad && q.y >= rr.top - pad && q.y <= rr.bottom + pad);
    return { head: { x: Math.round(head.x), y: Math.round(head.y) }, well: { x: Math.round(well.x), y: Math.round(well.y) }, pill: pr && [pr.left, pr.top, pr.right, pr.bottom].map(Math.round), headInPill: inR(head, pr), wellInPill: inR(well, pr), headInObj: inR(head, orr), promptShown: !!pr };
  });
  return r;
}

// ================================================================================================ UX-07 · the HUD top on small phones: the pill never overlaps the objective, strip, toasts or buttons
async function checkHudCrowd(page, tag, ts) {
  await wake(page);
  await sleep(1500);                                              // the beat's run (and its own move prompt) starts after the 0.9 s fade-in
  const KEYS = ['c1_scream.prompt.move', 'c1_scream.prompt.look', 'c1_scream.prompt.hold', 'c2_march.prompt.lead', 'c2_wall.prompt.brace', 'c5_scout.prompt.count', 'c4_search.prompt.qata', 'c3_wolves.prompt.swing'];
  const NARR = ['c2_march.prompt.lead', 'c2_march.prompt.water', 'c2_storm.prompt.voice'];
  await ev(page, (G, P, ts) => {
    G.save.settings.textScale = ts; G.ui.root.style.setProperty('--ts', String(ts));
    G.sys.objectives.set('c5_scout.obj', { hints: ['c5_scout.hint1', 'c5_scout.hint2'] });
    G.events.emit('hint:show', { key: 'c5_scout.hint1', text: G.t('c5_scout.hint1'), level: 1 });
    G.ui.hud.show({ eye: true, water: true, strip: true });
    G.ui.hud.toast({ who: 'mani', name: G.story.names.mani, text: G.t('c5_words.r1.a.circle') }, 30); G.ui.hud.toast(G.t('c5_words.r2.a.circle'), 30);
  }, ts);
  const res = [];
  for (const k of [...KEYS, ...NARR]) {
    await ev(page, (G, P, k) => G.ui.hud.prompt(k), k);
    await sleep(420);
    res.push(await ev(page, (G, P, k) => {
      const pill = document.querySelector('.prompt-w'); const pr = P.srect(pill);
      const R = sel => [...document.querySelectorAll(sel)].filter(e => P.op(e) > 0.3 && e.getClientRects().length).map(e => ({ sel, r: P.srect(e) }));
      const others = [...R('.obj .o:not(.none)'), ...R('.obj .hint.on'), ...R('.strip:not(.off)'), ...R('.toast.on'), ...R('.tb:not(.hidden):not(.none)'), ...R('.stick')];
      const hits = others.filter(o => P.ov(pr, o.r, 1)).map(o => o.sel);
      const tx = pill.querySelector('.tx'), lh = parseFloat(getComputedStyle(tx).lineHeight) || 24, lines = Math.round(tx.getBoundingClientRect()[G.stage.rotated ? 'width' : 'height'] / lh);
      const gl = pill.querySelector('.gl'); const glyph = !!(gl && gl.getClientRects().length && P.op(gl) > 0.3 && gl.innerHTML.trim());
      return { k, hits, lines, glyph, inStage: pr.left >= -1 && pr.top >= -1 && pr.right <= G.stage.w + 1 && pr.bottom <= G.stage.h + 1, rect: [pr.left, pr.top, pr.right, pr.bottom].map(Math.round) };
    }, k));
  }
  await ev(page, G => { G.ui.hud.prompt(null); G.save.settings.textScale = 1; G.ui.root.style.setProperty('--ts', '1'); });
  return res.map(r => ({ ...r, narrative: NARR.includes(r.k) }));
}

// ------------------------------------------------------------------------------------------------ menu helpers
const setTs = (page, ts) => ev(page, (G, P, ts) => { G.save.settings.textScale = ts; G.ui.root.style.setProperty('--ts', String(ts)); }, ts);
/** every button of an open menu: fully inside the panel's visible area, not under a band, really hit by a tap at 3 points */
const menuFit = (page, id) => ev(page, (G, P, id) => {
  const m = document.querySelector(`.menu[data-id=${id}]`), p = m.querySelector('.panel'), body = m.querySelector('.body');
  const pr = P.srect(p), br = P.srect(body), bands = [...p.querySelectorAll(':scope > .sadu')].map(P.srect);
  const out = [];
  for (const b of m.querySelectorAll('button.opt')) {
    if (!b.getClientRects().length) continue;
    const r = P.srect(b), inBody = body.contains(b);
    const inside = r.top >= pr.top - 0.5 && r.bottom <= pr.bottom + 0.5 && (!inBody || (r.top >= br.top - 0.5 && r.bottom <= br.bottom + 0.5)) && r.top >= -0.5 && r.bottom <= G.stage.h + 0.5;
    const underBand = bands.some(s => P.ov(r, s, 0.5));
    const vr = b.getBoundingClientRect(); let hits = 0;
    for (const f of [0.25, 0.5, 0.75]) { const x = vr.left + vr.width * (G.stage.rotated ? f : 0.5), y = vr.top + vr.height * (G.stage.rotated ? 0.5 : f); const e = document.elementFromPoint(x, y); if (e && (e === b || b.contains(e))) hits++; }
    out.push({ t: b.textContent.trim().slice(0, 16), ok: inside && !underBand && hits === 3, inside, underBand, hits });
  }
  const over = body.scrollHeight - body.clientHeight;
  return { btns: out, overflowPx: over, cue: over > 2 ? (body.classList.contains('more') || !!p.querySelector('.more-cue:not(.hidden)')) : true, panelH: Math.round(pr.h), stageH: G.stage.h };
}, id);

// ================================================================================================ UX-03 · pause / ending / confirm fit short landscape screens
// Mobile emulation changes the viewport before the game's next animation-frame layout.
async function resizePhone(page, width, height) {
  await page.setViewportSize({ width, height });
  await page.waitForFunction(([w, h]) => {
    const s = window.__hs.G.stage;
    return s.w === Math.max(w, h) && s.h === Math.min(w, h) && s.rotated === (h > w);
  }, [width, height], { polling: 50, timeout: 10000 });
}

async function checkMenus(page) {
  const sizes = [[568, 320], [800, 340], [667, 375], [844, 390], [320, 568], [375, 667], [390, 844]];
  const res = {}; let ok = true;
  for (const [w, h] of sizes) for (const ts of [1, 1.3]) {
    await resizePhone(page, w, h); await setTs(page, ts);
    const k = `${w}x${h}@${ts}`, r = {};
    await ev(page, G => { G.ui.menus.hideAll(); G.ui.menus.showPause(true); }); await sleep(380); r.pause = await menuFit(page, 'pause');
    await ev(page, G => { G.ui.menus.showPause(false); G.ui.menus.showEnding({ flags: { ration: 'child', gaveWater: true, sawWolfPrint: true, leftRifle: true, haybah: 4 } }); }); await sleep(380); r.ending = await menuFit(page, 'ending');
    await ev(page, G => { G.ui.menus.hideAll(); G.save.data.beat = 'c2_march'; G.save.data.chapter = 2; G.ui.menus.showTitle(); const b = [...document.querySelectorAll('.menu[data-id=title] .btns .opt')][1]; b.click(); }); await sleep(380); r.confirm = await menuFit(page, 'confirm');
    await ev(page, G => { G.ui.menus.hideAll(); G.save.data.beat = null; G.save.data.chapter = 1; });
    const fails = Object.entries(r).flatMap(([m, v]) => [...v.btns.filter(b => !b.ok).map(b => `${m}:${b.t}${b.underBand ? ':band' : ''}${!b.inside ? ':out' : ''}:hits${b.hits}`), ...(v.cue ? [] : [`${m}:no-overflow-cue(${v.overflowPx}px)`])]);
    res[k] = fails.length ? fails : 'ok';
    if (fails.length) ok = false;
  }
  await setTs(page, 1);
  rec('UX-03', ok, res);
}

// ================================================================================================ UX-04 · settings: every option visible without scrolling; a swipe on a slider never changes it
async function openSettings(page) {
  await ev(page, G => { G.ui.menus.hideAll(); G.ui.menus.showPause(true); const b = [...document.querySelectorAll('.menu[data-id=pause] .opt')].find(x => x.textContent.trim() === G.t('ui.settings')); b.click(); });
  await sleep(380);
}
async function checkSettings(page) {
  const sizes = [[568, 320], [667, 375], [800, 340], [844, 390], [320, 568], [390, 844]];
  const fit = {}; let ok = true;
  for (const [w, h] of sizes) for (const ts of [1, 1.3]) {
    await page.setViewportSize({ width: w, height: h }); await setTs(page, ts); await sleep(250);
    await openSettings(page);
    const r = await ev(page, async (G, P) => {
      const m = document.querySelector('.menu[data-id=settings]'), body = m.querySelector('.body');
      const tabs = [...m.querySelectorAll('.tabs button')]; const views = tabs.length ? tabs : [null]; const seen = new Set(), all = new Set(); let scroll = 0;
      for (const tb of views) {
        if (tb) { tb.click(); await new Promise(r => setTimeout(r, 60)); }
        body.scrollTop = 0; const br = P.srect(body); scroll = Math.max(scroll, body.scrollHeight - body.clientHeight);
        for (const row of m.querySelectorAll('.row')) {
          const lab = row.querySelector('label, .rlb'); const name = lab ? lab.textContent.trim() : '?'; all.add(name);
          if (!row.getClientRects().length) continue;
          const rr = P.srect(row); if (rr.top >= br.top - 0.5 && rr.bottom <= br.bottom + 0.5 && rr.top >= 0 && rr.bottom <= G.stage.h) seen.add(name);
        }
      }
      if (tabs.length) tabs[0].click();
      return { rows: all.size, seen: seen.size, missing: [...all].filter(n => !seen.has(n)), tabs: tabs.length, maxScroll: scroll };
    });
    fit[`${w}x${h}@${ts}`] = r.missing.length ? r : 'ok';
    if (r.missing.length || r.rows < 9) ok = false;
  }
  await setTs(page, 1);
  // slider gestures (trusted touch), landscape and the rotated stage: the REAL setting (G.save.settings.master) is read back.
  // The vertical swipe starts at a quarter of the slider's length — off the thumb (value 0.5 sits mid-track), where a native range seeks.
  const sw = {};
  for (const [w, h] of [[844, 390], [390, 844], [568, 320]]) {
    await page.setViewportSize({ width: w, height: h }); await sleep(300);
    await ev(page, G => { G.save.settings.master = 0.5; });
    await openSettings(page);
    const info = await ev(page, (G, P) => {
      const el = document.querySelector('.menu[data-id=settings] #set-master'); const r = P.srect(el);
      return { x: r.left + r.w * 0.25, y: r.top + r.h / 2, rot: G.stage.rotated, sh: G.stage.h, v: G.save.settings.master };
    });
    await sleep(100);
    const c0 = toClient(info.rot, info.sh, info.x, info.y), cUp = toClient(info.rot, info.sh, info.x, info.y - 110);
    await drag(page, c0.x, c0.y, cUp.x, cUp.y, 14, 420);                                        // stage-vertical swipe that starts on the slider
    const afterV = await ev(page, G => G.save.settings.master);
    const cR = toClient(info.rot, info.sh, info.x + 90, info.y);
    await drag(page, c0.x, c0.y, cR.x, cR.y, 14, 420);                                          // stage-horizontal drag along it
    const afterH = await ev(page, G => G.save.settings.master);
    sw[`${w}x${h}`] = { start: info.v, afterVerticalSwipe: afterV, afterHorizontalDrag: afterH };
    if (afterV !== info.v || afterH === afterV) ok = false;
  }
  await ev(page, G => G.ui.menus.hideAll());
  rec('UX-04', ok, { fit, swipe: sw });
}

// ================================================================================================ ب١ · the rotate hint never covers a title button (returning player, upright phones)
async function checkTitle() {
  const res = {}; let ok = true;
  const save = { v: 1, chapter: 2, beat: 'c2_march', unlocked: 2, flags: {}, cp: null, done: false };
  for (const [w, h] of [[320, 568], [375, 667], [390, 664], [390, 844], [412, 915]]) {
    const page = await openPage({ width: w, height: h }, { url: '/?q=low', save });
    await page.waitForFunction(() => document.querySelector('.menu.title.on') && !document.querySelector('.rot-hint').classList.contains('hidden'), null, { timeout: 120000 });
    await sleep(700);
    const r = await ev(page, (G, P) => {
      const btns = [...document.querySelectorAll('.menu.title .btns .opt')].map(b => ({ t: b.textContent.trim(), r: P.srect(b), vis: P.vis(b), clip: b.scrollWidth > b.clientWidth + 1 }));
      const hint = document.querySelector('.rot-hint'), hr = P.srect(hint);
      const sw = document.getElementById('stage').getBoundingClientRect(); const rot = document.getElementById('stage').classList.contains('rot'); const SW = rot ? sw.height : sw.width, SH = rot ? sw.width : sw.height;
      const tops = btns.map(b => b.r.top); const ttl = [...document.querySelectorAll('.menu.title .tt h1, .menu.title .tt p')].map(P.srect);
      return { n: btns.length, oneRow: Math.max(...tops) - Math.min(...tops) <= 3, inStage: btns.every(b => b.r.left >= -0.5 && b.r.right <= SW + 0.5 && b.r.top >= -0.5 && b.r.bottom <= SH + 0.5),
        hintOverBtn: btns.filter(b => P.ov(hr, b.r)).map(b => b.t), hintOverTitle: ttl.some(t => P.ov(hr, t)), hint: [hr.left, hr.top, hr.right, hr.bottom].map(Math.round), rows: [...new Set(tops.map(Math.round))].length, clipped: btns.filter(b => b.clip).map(b => b.t) };
    });
    const hc = await ev(page, () => { const e = document.querySelector('.rot-hint'); const q = e.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; });
    await tap(page, hc.x, hc.y); await sleep(700);
    const after = await ev(page, () => ({ confirm: !!document.querySelector('.menu[data-id=confirm].on'), title: !!document.querySelector('.menu.title.on'), hint: !document.querySelector('.rot-hint').classList.contains('hidden') && getComputedStyle(document.querySelector('.rot-hint')).opacity !== '0' }));
    res[`${w}x${h}`] = { ...r, tapOnHint: after };
    if (!(r.n === 4 && r.oneRow && r.inStage && !r.clipped.length && !r.hintOverBtn.length && !r.hintOverTitle && !after.confirm && after.title)) ok = false;
    await page.context().close();
  }
  rec('ب١', ok, res);
}

// ================================================================================================ UX-13 · the Android back gesture pauses instead of leaving
async function checkBack() {
  const page = await openPage({ width: 844, height: 390 });
  const url0 = page.url();
  await ev(page, G => { G.setMode('title'); G.ui.menus.showTitle(); });
  await sleep(400);
  const b = await ev(page, G => { const e = [...document.querySelectorAll('.menu.title .btns .opt')].find(x => x.textContent.trim() === G.t('ui.start')); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await tap(page, b.x, b.y);                                       // a real tap starts the journey (user activation)
  const t0 = Date.now();
  for (;;) {
    const m = await ev(page, (G, P) => { if (G.state.mode === 'loading') { G.loop.render = false; G.loop.tick(1 / 60); } else if (!P._pump) P.pump(true); return G.state.mode; });
    if (m === 'cine' || m === 'play' || Date.now() - t0 > 90000) break;
    await sleep(m === 'loading' ? 30 : 100);
  }
  await sleep(800);
  const d = {};
  await page.goBack({ waitUntil: 'commit', timeout: 4000 }).catch(e => { d.goBackErr = String(e).slice(0, 80); });
  await sleep(500);
  const s1 = await page.evaluate(() => ({ alive: !!(window.__hs && window.__hs.G), url: location.href, paused: window.__hs ? window.__hs.G.time.scale === 0 : null, pauseOpen: window.__hs ? window.__hs.G.ui.menus.pauseOpen : null })).catch(() => ({ alive: false }));
  d.firstBack = { ...s1, sameUrl: s1.url === url0 };
  let s2 = { alive: false };
  if (s1.alive) {
    await page.goBack({ waitUntil: 'commit', timeout: 4000 }).catch(() => {});
    await sleep(500);
    s2 = await page.evaluate(() => ({ alive: !!(window.__hs && window.__hs.G), paused: window.__hs.G.time.scale === 0, pauseOpen: window.__hs.G.ui.menus.pauseOpen })).catch(() => ({ alive: false }));
  }
  d.secondBack = s2;
  // no late save on pagehide (the journey resumes from beat checkpoints; a late write could overwrite a newer save from another tab)
  const sv = s1.alive ? await page.evaluate(() => { const G = window.__hs.G; let n = 0; const off = G.events.on('save:committed', () => n++); window.dispatchEvent(new Event('pagehide')); off && off(); return n; }).catch(() => -1) : -1;
  d.commitsOnPagehide = sv;
  // on the title the guard never traps the player: back leaves the page as asked
  let leaves = null;
  if (s2.alive) {
    await ev(page, (G, P) => { P.pump(false); G.ui.menus.hideAll(); G.setPaused(false); G.sys.director.stop(); G.setMode('title'); G.ui.menus.showTitle(); });
    await sleep(300); const vp = page.viewportSize(); await tap(page, vp.width * 0.5, vp.height * 0.3); await sleep(300);   // a touch on the title (arms the guard)
    await page.goBack({ waitUntil: 'commit', timeout: 4000 }).catch(() => {});
    await sleep(800);
    leaves = await page.evaluate(() => !(window.__hs && window.__hs.G) || location.href === 'about:blank').catch(() => true);
  }
  d.titleBackLeaves = leaves;
  rec('UX-13', s1.alive && d.firstBack.sameUrl && s1.paused && s1.pauseOpen && s2.alive && !s2.pauseOpen && sv === 0 && leaves === true, d);
  await page.context().close();
}

// ================================================================================================ و٣ · the heading strip at dusk: readable, steady while riding
async function checkStrip(page) {
  // c4_search opens with the lone-rider cinematic and card: measure only in a settled play state — HUD live, strip shown, no letterbox
  const live = "G.state.mode === 'play' && G.state.beat === 'c4_search' && !document.querySelector('.card.on') && !document.querySelector('.lb.on') && !document.querySelector('.hud.off') && !document.querySelector('.strip.off')";
  await startBeat(page, 4, 'c4_search', live, 90000);
  for (let k = 0; k < 40; k++) { await sleep(500); if (await ev(page, (G, P, c) => eval(c), live)) { await sleep(1200); if (await ev(page, (G, P, c) => eval(c), live)) break; } }
  await ev(page, (G, P) => P.pump(false));
  // a ride with a thumb that is never perfectly still (slow drift + fast tremor): the strip may follow the heading, not shimmer
  const ride = await ev(page, async (G, P) => {
    const trk = document.querySelector('.strip .trk'), xs = [], ms = [];
    const tx = el => { const m = /translate3d\(([-\d.]+)px/.exec(el.style.transform || ''); return m ? +m[1] : 0; };
    for (let i = 0; i < 300; i++) {
      G.input.feed({ move: { x: 0.18 * Math.sin(i * 0.21) + 0.06 * Math.sin(i * 1.3), y: 1 }, hold: [] }); G.loop.render = false; G.loop.tick(i % 3 === 0 ? 1 / 40 : 1 / 75); await null;
      const mk = [...document.querySelectorAll('.strip .mk')].find(e => !e.classList.contains('hidden'));
      if (i >= 60) { xs.push(tx(trk)); ms.push(mk ? tx(mk) : NaN); }
    }
    G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
    const hp = a => { const r = []; for (let i = 3; i < a.length - 3; i++) { let s = 0; for (let k = -3; k <= 3; k++) s += a[i + k]; r.push(a[i] - s / 7); } return Math.sqrt(r.reduce((q, v) => q + v * v, 0) / Math.max(1, r.length)); };
    const fin = a => a.filter(v => isFinite(v));
    return { mounted: !!G.actors.player.mounted, trackJitterPx: +hp(xs).toFixed(2), markJitterPx: +hp(fin(ms)).toFixed(2), n: xs.length, lite: document.querySelector('.strip').classList.contains('lite'), stripOn: !document.querySelector('.strip.off') && !document.querySelector('.hud.off') };
  });
  const dusk = await stripContrast(page, 'strip_dusk');
  // the same strip at night (c3_polaris): the band must turn to paper and still read against the dark sky
  const liveN = "G.state.mode === 'play' && G.state.beat === 'c3_polaris' && !document.querySelector('.card.on') && !document.querySelector('.lb.on') && !document.querySelector('.hud.off') && !document.querySelector('.strip.off')";
  await startBeat(page, 3, 'c3_polaris', liveN, 90000);
  for (let k = 0; k < 40; k++) { await sleep(500); if (await ev(page, (G, P, c) => eval(c), liveN)) { await sleep(1200); if (await ev(page, (G, P, c) => eval(c), liveN)) break; } }
  await ev(page, (G, P) => {   // a goal mark 15° right of the view, so the mark-on-paper contrast is measured too
    P.pump(false); const c = G.actors.cam, b0 = (180 - c.yaw * 180 / Math.PI + 375) % 360;
    window.__p1mk = G.sys.objectives.mark('p1test', { bearingFn: () => b0, icon: 'goal' });
    for (let i = 0; i < 20; i++) { G.loop.render = false; G.loop.tick(1 / 60); }
  });
  const night = await stripContrast(page, 'strip_night');
  await ev(page, () => { if (window.__p1mk) window.__p1mk.remove(); });
  const d = { ...ride, dusk, night };
  const okC = c => c && !c.err && c.stripOn && c.stripVsSky >= 4.5 && c.markVsStrip >= 4.5 && c.markPx >= 22 && c.midPx >= 12;
  rec('و٣', ride.n > 200 && ride.stripOn && ride.trackJitterPx <= 0.35 && okC(dusk) && okC(night) && night.lite, d);
}
/** contrast of the heading strip on the rendered pixels: band vs the sky right under it, goal mark vs the band (WCAG relative luminance) */
async function stripContrast(page, name) {
  await ev(page, (G, P) => { P.render = true; G.loop.render = true; G.loop.tick(1 / 60); });
  await sleep(150);
  const geo = await ev(page, (G, P) => {
    const st = document.querySelector('.strip'), s = st.getBoundingClientRect(); const mk = [...document.querySelectorAll('.strip .mk')].find(e => !e.classList.contains('hidden'));
    const ic = mk && mk.querySelector('.ic'); const q = ic ? ic.getBoundingClientRect() : null;
    const m = document.querySelector('.strip .mid').getBoundingClientRect();
    return { strip: [s.left, s.top, s.width, s.height].map(Math.round), mark: q ? [q.left, q.top, q.width, q.height].map(Math.round) : null, mid: [m.left, m.top, m.width, m.height].map(Math.round),
      lite: st.classList.contains('lite'), stripOn: !st.classList.contains('off') && !document.querySelector('.hud.off'), preset: G.world.sky.preset };
  });
  const png = await page.screenshot();
  let px = null;
  try {
    const sharp = require('sharp'); const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    const L = (x, y) => { const i = (y * info.width + x) * info.channels; const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(data[i]) + 0.7152 * f(data[i + 1]) + 0.0722 * f(data[i + 2]); };
    const band = (x0, y0, w, h, skip) => { const v = []; for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { if (skip && x >= skip[0] && x < skip[0] + skip[2]) continue; if (x >= 0 && y >= 0 && x < info.width && y < info.height) v.push(L(x, y)); } v.sort((a, b) => a - b); return v; };
    const med = v => v[Math.floor(v.length / 2)] || 0, pct = (v, p) => v[Math.floor((v.length - 1) * p)] || 0;
    const [sx, sy, swd, sht] = geo.strip;
    const stripBg = band(sx + Math.round(swd * 0.2), sy + 4, Math.round(swd * 0.6), 8, geo.mark ? [geo.mark[0] - 6, 0, geo.mark[2] + 12] : null);
    const below = band(sx + Math.round(swd * 0.2), sy + sht + 6, Math.round(swd * 0.6), 10);
    const C = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    px = { stripVsSky: +C(med(stripBg), med(below)).toFixed(2), stripL: +med(stripBg).toFixed(3), skyL: +med(below).toFixed(3) };
    if (geo.mark) { const mv = band(geo.mark[0], geo.mark[1], geo.mark[2], geo.mark[3]); px.markVsStrip = +Math.max(C(pct(mv, 0.95), med(stripBg)), C(pct(mv, 0.05), med(stripBg))).toFixed(2); px.markPx = geo.mark[2]; }
  } catch (e) { px = { err: String(e).slice(0, 120) }; }
  if (shots) fs.writeFileSync(path.join(shots, name + '.png'), png);
  await ev(page, (G, P) => { P.render = false; });
  return { ...px, midPx: geo.mid && geo.mid[2], lite: geo.lite, stripOn: geo.stripOn, preset: geo.preset };
}

// ================================================================================================ و٧ · the dialogue panel has no empty bulk for short lines (same font size)
async function checkPanel(page) {
  const res = {}; let ok = true;
  for (const [w, h] of [[844, 390], [568, 320]]) for (const ts of [1, 1.3]) {
    await page.setViewportSize({ width: w, height: h }); await setTs(page, ts); await sleep(250);
    const r = await ev(page, async (G, P, ts) => {
      const U = G.ui.dialogue, wait = ms => new Promise(r => setTimeout(r, ms));
      const meas = async text => {
        U.show({ who: 'moudi', name: G.story.names.moudi, text }); U.finishTyping(); await wait(320);
        const el = U.el, pr = P.srect(el), tx = el.querySelector('.text'), tr = P.srect(tx);
        return { area: pr.w * pr.h / (G.stage.w * G.stage.h), h: Math.round(pr.h), w: Math.round(pr.w), tw: Math.round(tr.w), minW: Math.round(Math.min(G.stage.w * 0.42, 380)), padV: Math.round(pr.h - tr.h), fs: parseFloat(getComputedStyle(tx).fontSize), top: Math.round(pr.top), clipped: tx.scrollHeight > tx.clientHeight + 1 };
      };
      const short = await meas('فهيد! وين فهيد؟ يا ضاري… أخوك!');
      let longest = ''; for (const b of Object.values(G.story.talk)) for (const l of b) if (l[1].length > longest.length) longest = l[1];
      const long = await meas(longest);
      U.hide(); await wait(300);
      return { short, long, fsWant: 20 * ts };
    }, ts);
    // short line: same font, ≤ 34 px of vertical padding, hugs its text (width ≤ max(minimum, text + 64)), area ≤ 13 % (≤ 20 % at the largest text)
    const k = `${w}x${h}@${ts}`; res[k] = { shortArea: r2(r.short.area), shortH: r.short.h, shortW: r.short.w, shortTextW: r.short.tw, shortPadV: r.short.padV, fs: r.short.fs, longH: r.long.h, longTop: r.long.top, longClipped: r.long.clipped };
    if (Math.abs(r.short.fs - r.fsWant) > 0.6 || r.short.padV > 34 || r.short.area > (ts > 1.1 ? 0.2 : 0.13) || r.short.w > Math.max(r.short.minW, r.short.tw + 64) + 1 || r.long.top < 0 || r.long.clipped) ok = false;
  }
  await setTs(page, 1);
  rec('و٧', ok, res);
}

/** p5_smooth S4: the story text is split per chapter (each chapter's lines arrive with its chunk), but these checks borrow lines of
 *  other chapters while ch1 plays (ch5's reactions as toasts, the ch3 card, ch2–ch5 prompts, the longest line of the story): merge
 *  every chapter's part into the page's STORY first, as their chunks would */
async function mergeStory(page) {
  const { pathToFileURL } = require('url'), dir = path.join(__dirname, '../src/content/story');
  const parts = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.ar.js')).sort()) parts.push((await import(pathToFileURL(path.join(dir, f)).href)).default);
  await ev(page, (G, P, parts) => { for (const p of parts) { Object.assign(G.story.talk, p.talk); Object.assign(G.story.text, p.text); if (p.cards) Object.assign(G.story.cards, p.cards); } }, parts);
}

// ================================================================================================ main
(async () => {
  const { createServer } = await import(path.join(__dirname, 'serve.mjs'));
  server = createServer(); await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  try {
    if (want('UX-01') || want('P1-04')) { const page = await openPage({ width: 844, height: 390 }); await checkIntro(page); await page.context().close(); }
    const inGame = ['bark', 'C3-17', 'C5-08', 'C2-18', 'UX-09', 'UX-06', 'C2-09', 'P1-05', 'UX-07'];
    if (inGame.some(want)) {
      const page = await openPage({ width: 844, height: 390 }); await mergeStory(page);
      if (want('bark') || want('C3-17') || want('C5-08')) await checkToasts(page);
      if (want('C2-18')) await checkLetterbox(page);
      if (want('UX-09')) await checkCardInPlay(page);
      if (want('UX-06')) await checkFail(page);
      if (want('C2-09')) await checkChoiceHint(page);
      const p5 = {}, p7 = {};
      if (want('P1-05')) p5['844x390'] = await checkFirstTarget(page);
      if (want('UX-07')) p7['844x390@1.3'] = await checkHudCrowd(page, '844x390', 1.3);
      for (const [w, h] of [[568, 320], [667, 375]]) {
        if (!want('P1-05') && !want('UX-07')) break;
        await page.setViewportSize({ width: w, height: h }); await sleep(400);
        if (want('P1-05') && w === 568) p5[`${w}x${h}`] = await checkFirstTarget(page);
        if (want('UX-07')) for (const ts of [1, 1.3]) p7[`${w}x${h}@${ts}`] = await checkHudCrowd(page, `${w}x${h}`, ts);
      }
      if (want('P1-05')) { await page.setViewportSize({ width: 390, height: 844 }); await sleep(500); p5['390x844rot'] = await checkFirstTarget(page); }
      if (want('P1-05')) rec('P1-05', Object.values(p5).every(r => r.promptShown && !r.headInPill && !r.wellInPill && !r.headInObj), p5);
      if (want('UX-07')) {
        const sum = {}; let ok = true;
        for (const [k, list] of Object.entries(p7)) {
          const ts = +k.split('@')[1], maxL = ts > 1.1 ? 3 : 2;
          const badOnes = list.filter(r => r.hits.length || !r.inStage || r.lines > maxL || (r.narrative && r.glyph));
          sum[k] = { bad: badOnes.map(r => `${r.k}:${r.hits.join('+')}${r.inStage ? '' : ':out'}${r.lines > maxL ? ':lines' + r.lines : ''}${r.narrative && r.glyph ? ':glyph' : ''}`), maxLines: Math.max(...list.map(r => r.lines)) };
          if (badOnes.length) ok = false;
        }
        rec('UX-07', ok, sum);
      }
      await page.context().close();
    }
    if (want('UX-03') || want('UX-04') || want('و٧')) {
      const page = await openPage({ width: 844, height: 390 }); await mergeStory(page);
      if (want('و٧')) await checkPanel(page);
      if (want('UX-03')) await checkMenus(page);
      if (want('UX-04')) await checkSettings(page);
      await page.context().close();
    }
    if (want('ب١')) await checkTitle();
    if (want('UX-13')) await checkBack();
    if (want('و٣')) { const page = await openPage({ width: 844, height: 390 }); await checkStrip(page); await page.context().close(); }
  } catch (e) { bad.push('tool: ' + String(e && e.stack || e).slice(0, 400)); }
  finally { await browser.close(); server.close(); }
  const all = Object.values(items);
  const pass = all.length > 0 && all.every(i => i.pass) && bad.length === 0;
  if (bad.length) console.error('ERRORS', JSON.stringify(bad.slice(0, 10)));
  console.log(JSON.stringify({ items, errors: bad.slice(0, 10) }));
  process.exit(pass ? 0 : 1);
})();
