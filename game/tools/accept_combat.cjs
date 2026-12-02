#!/usr/bin/env node
/**
 * Acceptance checks p2_combat with a real phone context (Playwright, software GL). Needs a dev harness build:
 *   node tools/build.mjs --dev --harness && node tools/accept_combat.cjs [--only K-04,K-12] [--skip-inpage] [--verbose]
 * Prints ONE JSON line { items: { … } } on stdout; exit 0 only if every item passes. Diagnostics → stderr.
 *   K-01 … K-13  the in-page checks (harness/accept_combat.js, run here in a 844×390 touch context, quality medium)
 *   K-04_touch   trusted touch (CDP), landscape 844×390 and the rotated stage (390×844): a flick on the look side dodges in its
 *                direction; a slow drag looks and never dodges; a tap on «اضرب» strikes and never moves the camera; its key hint reads J
 *   K-11_ua      navigator.vibrate stubbed in two contexts: called on an Android user agent after a hit, never on iOS
 *   K-12_layout  844×390, 667×375, 568×320 and the rotated stage (390×844), each with no insets and with a notch (44/44/21 px):
 *                «اضرب» / «صدّ» ≥ 56 px, inside the safe area, no overlap with each other, the stick zone (left 45 %), pause,
 *                the poise bar, the objective or the prompt pill — p4_combat: and «تنحَّ» (≥ 44 px, ≥ 8 px from «اضرب» / «صدّ», same rules)
 *   K-14 … K-17  p4_combat in-page checks (feel matrix, «التنحّي», telegraph colours + shake, difficulty)
 *   K-18_touch   p4_combat C2-08 / T21 (trusted touch, landscape + rotated): «صدّ» held → a tap on «تنحَّ» starts a dodge in < 150 ms (wall
 *                time, the loop pumped at 60 Hz) with no stick = backwards; a fast swipe off «صدّ» dodges; a slow drag off it only looks
 *   K-19_recap   p4_combat E4-06: a continue (ui:start {continue}) of a saved journey opens on «السالفة» (the beat's two lines) — the play
 *                scene, the raid's duel beat; and «سرعة النص» / «تقدّم الحوار تلقائيًا» change the dialogue (typing rate, auto advance)
 */
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
const want = id => !only || only.some(o => id === o || id.startsWith(o + '_') || o.startsWith(id));
const verbose = argv.includes('--verbose');
const log = (...a) => { if (verbose) console.error(...a); };
const UA_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const UA_AND = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const items = {};
const bad = [];
let browser, server, base;

async function open(o, url) {
  const ctx = await browser.newContext({ locale: 'ar-SA', hasTouch: true, isMobile: true, deviceScaleFactor: 2, userAgent: UA_IOS, ...o });
  if (o.vibrateStub) await ctx.addInitScript(() => { window.__vib = 0; navigator.vibrate = () => { window.__vib++; return true; }; });
  ctx.setDefaultTimeout(180000); ctx.setDefaultNavigationTimeout(180000);   // software GL + an 8.7 MB dev bundle on a shared, loaded machine
  const page = await ctx.newPage();
  page.on('pageerror', e => bad.push('pageerror: ' + String(e && e.stack || e).slice(0, 300)));
  page.on('console', m => { if (m.type() === 'error' && !/WebSocket|\/ws|426/.test(m.text())) bad.push('console: ' + m.text().slice(0, 300)); });
  await page.goto(base + url, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 120000 });
  const err = await page.evaluate('window.__harness.error'); if (err) throw new Error(err);
  page.cdp = await ctx.newCDPSession(page); page.ctx = ctx;
  return page;
}
const pump = page => page.evaluate(() => { const G = __hs.G; window.__pump = setInterval(() => { G.loop.render = false; G.loop.tick(1 / 60); }, 16); });
const touch = (page, type, pts, timestamp) => page.cdp.send('Input.dispatchTouchEvent', { type, timestamp, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1, radiusX: 4, radiusY: 4, force: 1 })) });

(async () => {
  const { createServer } = await import(path.join(__dirname, 'serve.mjs'));
  server = createServer(); await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  try {
    // ---------------------------------------------------------------------------------------- the in-page checks
    if (!argv.includes('--skip-inpage')) {
      const ids = ['K-01', 'K-02', 'K-03', 'K-04', 'K-05', 'K-06', 'K-07', 'K-08', 'K-09', 'K-10', 'K-11', 'K-12', 'K-13', 'K-14', 'K-15', 'K-16', 'K-17', 'K-Target'].filter(want);
      if (ids.length) {
        const page = await open({ viewport: { width: 844, height: 390 } }, `/harness/harness.html?m=accept_combat&test=1&q=medium&only=${ids.join(',')}`);
        const r = await page.evaluate(() => window.__harness.api.run());
        for (const [k, v] of Object.entries(r.items)) { items[k] = v; log(k, v.pass, JSON.stringify(v.detail).slice(0, 300)); }
        if (r.errors && r.errors.length) bad.push(...r.errors);
        await page.ctx.close();
      }
    }
    // ---------------------------------------------------------------------------------------- K-04 real touch (landscape + the rotated stage)
    if (want('K-04_touch')) {
      const rows = []; let allOk = true;
      for (const vp of [{ width: 844, height: 390 }, { width: 390, height: 844 }]) {
        const page = await open({ viewport: vp }, '/harness/harness.html?m=combat&foes=1&test=1&loop=0');
        await page.evaluate(() => {
          const G = __hs.G; window.__d = 0; window.__sw = 0; window.__look = 0;
          G.events.on('combat:dodge', () => window.__d++); G.events.on('combat:swing', () => window.__sw++);
          const add = G.input.addLook; G.input.addLook = (x, y) => { if (x || y) window.__look++; return add(x, y); };
          G.sys.combat.active.nextAttack = 1e9;                           // nobody strikes while we measure
        });
        await pump(page); await sleep(300);
        const st = await page.evaluate(() => ({ w: __hs.G.stage.w, h: __hs.G.stage.h, rotated: __hs.G.stage.rotated }));
        const C = (u, v) => st.rotated ? { x: st.h - v, y: u } : { x: u, y: v };     // stage → client (inverse of G.stage.toLocal)
        const sx = st.w * 0.68, sy = st.h * 0.42;
        // slow drag on the look side: 130 stage px over ≈ 520 ms
        await page.evaluate(() => { window.__look = 0; });
        await touch(page, 'touchStart', [C(sx, sy)]);
        for (let k = 1; k <= 13; k++) { await sleep(40); await touch(page, 'touchMove', [C(sx + k * 10, sy)]); }
        await touch(page, 'touchEnd', []); await sleep(120);
        const slow = await page.evaluate(() => ({ dodges: window.__d, looks: window.__look }));
        // flick: 70 stage px to the stage's left in ≈ 50 ms → a dodge to the left (stick space x ≈ −1)
        // Stamp the gesture samples: host scheduling under software GL can otherwise stretch a flick past 180 ms.
        const flickStart = Date.now() / 1000;
        await touch(page, 'touchStart', [C(sx, sy)], flickStart);
        await touch(page, 'touchMove', [C(sx - 25, sy - 4)], flickStart + 0.016);
        await touch(page, 'touchMove', [C(sx - 70, sy - 8)], flickStart + 0.032);
        await touch(page, 'touchEnd', [], flickStart + 0.050); await sleep(200);
        const flick = await page.evaluate(() => ({ dodges: window.__d, dir: { x: +__hs.G.input.dodgeDir.x.toFixed(2), y: +__hs.G.input.dodgeDir.y.toFixed(2) } }));
        await sleep(500);
        // a tap on «اضرب» (with a small finger roll): one strike, no look
        const b = await page.evaluate(() => { const e = document.querySelector('.tb.ctx'), r = e.getBoundingClientRect(); window.__look = 0; return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: e.querySelector('.l').textContent, key: (e.querySelector('.kh') || {}).textContent }; });
        const sw0 = await page.evaluate(() => window.__sw);
        await touch(page, 'touchStart', [{ x: b.x, y: b.y }]); await sleep(60); await touch(page, 'touchMove', [{ x: b.x + 6, y: b.y + 5 }]); await sleep(40); await touch(page, 'touchEnd', []); await sleep(400);
        const tap = await page.evaluate(s0 => ({ swings: window.__sw - s0, looks: window.__look }), sw0);
        // A mobile overlay can blur the window and consume the original pointerup.
        // Keep that pointer open while checking the button latch, then lift and try a new trusted touch.
        await touch(page, 'touchStart', [{ x: b.x, y: b.y }]);
        const releasedOnBlur = await page.evaluate(() => {
          const strike = document.querySelector('.tb.ctx');
          const wasDown = strike.classList.contains('down');
          window.dispatchEvent(new Event('blur'));
          return wasDown && !strike.classList.contains('down');
        });
        await touch(page, 'touchEnd', []);
        await sleep(850);
        const priorSwings = await page.evaluate(() => window.__sw);
        await touch(page, 'touchStart', [{ x: b.x, y: b.y }]);
        await sleep(60);
        await touch(page, 'touchEnd', []);
        await sleep(400);
        const recovered = await page.evaluate(n => window.__sw === n + 1, priorSwings);
        const ok = releasedOnBlur && recovered && slow.dodges === 0 && slow.looks >= 5 && flick.dodges === 1 && flick.dir.x < -0.9 && tap.swings === 1 && tap.looks === 0 && /اضرب/.test(b.label) && b.key === 'J';
        if (!ok) allOk = false;
        rows.push({ viewport: [vp.width, vp.height], rotated: st.rotated, slowDrag: slow, flick: { dodges: flick.dodges - slow.dodges, dir: flick.dir }, strikeTap: tap, releasedOnBlur, recovered, buttonLabel: b.label.trim(), keyHint: b.key, ok });
        await page.ctx.close();
      }
      items['K-04_touch'] = { pass: allOk, detail: rows };
      log('K-04_touch', JSON.stringify(rows));
    }
    // ---------------------------------------------------------------------------------------- K-11 user agents
    if (want('K-11_ua')) {
      const res = {};
      for (const [k, ua] of [['android', UA_AND], ['ios', UA_IOS]]) {
        const page = await open({ viewport: { width: 844, height: 390 }, userAgent: ua, vibrateStub: true }, '/harness/harness.html?m=combat&foes=1&test=1&loop=0');
        res[k] = await page.evaluate(async () => {
          const G = __hs.G, J = G.sys.juice, C = G.sys.combat; J.enabled = true;
          const F = G.actors.raiders.all[0]; F.guard = () => false; C.active.nextAttack = 1e9;
          F.place(G.actors.player.pos.x, G.actors.player.pos.z - 1.8);
          let hits = 0; G.events.on('combat:hit', e => { if (e.on !== 'player') hits++; });
          for (let i = 0; i < 20; i++) { G.loop.tick(1 / 60); await null; }
          for (let k = 0; k < 3; k++) { G.input.feed({ hold: [], press: ['strike'] }); for (let i = 0; i < 25; i++) { G.loop.tick(1 / 60); await null; } }
          return { hits, vibrate: window.__vib, haptics: J.stats.haptics };
        });
        await page.ctx.close();
      }
      items['K-11_ua'] = { pass: res.android.hits >= 1 && res.android.vibrate >= 1 && res.ios.hits >= 1 && res.ios.vibrate === 0, detail: res };
      log('K-11_ua', JSON.stringify(res));
    }
    // ---------------------------------------------------------------------------------------- K-12 layouts
    if (want('K-12_layout')) {
      const sizes = [[844, 390], [667, 375], [568, 320], [390, 844]], rows = []; let ok = true;
      for (const [w, h] of sizes) {
        const page = await open({ viewport: { width: w, height: h } }, '/harness/harness.html?m=combat&foes=1&test=1&loop=0&tutorial=1');
        for (const notch of [false, true]) {
          const r = await page.evaluate(async n => {
            const G = __hs.G, st = G.stage, el = document.getElementById('stage');
            const ins = n ? { l: 44, r: 44, b: 21, t: 0 } : { l: 0, r: 0, b: 0, t: 0 };
            for (const k of ['l', 'r', 'b', 't']) el.style.setProperty('--sa-' + k, ins[k] + 'px');
            // p5_smooth: insets that change at an unchanged size = the phone turned to the other landscape: the browser fires
            // orientationchange and the stage emits 'resize' (what the HUD's cached rects listen to) — as on the device
            if (n) await new Promise(r => { const off = G.events.on('resize', () => { off(); r(); }); dispatchEvent(new Event('orientationchange')); setTimeout(r, 2000); });
            G.sys.objectives.set('c3_wolves.fight.obj', {});
            for (let i = 0; i < 6; i++) { G.loop.tick(1 / 60); await null; }
            await new Promise(r => requestAnimationFrame(() => r()));
            // p5_smooth S3: the prompt pill turns 'on' in the tick that places it (here: the first of these ticks, the harness does not
            // tick before) and fades in over 0.3 s — wait for the fade (≤ 3 s) so its box is read once it is shown
            for (const t0 = performance.now(); performance.now() - t0 < 3000;) { const p = document.querySelector('.prompt-w.on'); if (!p || +getComputedStyle(p).opacity > 0.95) break; await new Promise(r => requestAnimationFrame(() => r())); }
            const box = sel => { const e = document.querySelector(sel); if (!e) return null; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return null; const b = e.getBoundingClientRect(); if (!b.width) return null;
              const a = st.toLocal(b.left, b.top, { x: 0, y: 0 }), c = st.toLocal(b.right, b.bottom, { x: 0, y: 0 }); return { x0: Math.min(a.x, c.x), y0: Math.min(a.y, c.y), x1: Math.max(a.x, c.x), y1: Math.max(a.y, c.y) }; };
            const L = { strike: box('.tb.ctx'), guard: box('.tb.guard'), dodge: box('.tb.dodge'), pause: box('.tb.pause'), poise: box('.chud .poise'), obj: box('.hud .obj .o'), prompt: box('.prompt-w.on') };
            return { stage: [st.w, st.h], rotated: st.rotated, ins, L };
          }, notch);
          const { L, stage, ins } = r, sw = stage[0], sh = stage[1];
          const sz = b => b ? Math.min(b.x1 - b.x0, b.y1 - b.y0) : 0;
          const over = (a, b) => !!(a && b && a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5);
          const inside = b => !!b && b.x0 >= ins.l + 8 && b.x1 <= sw - ins.r - 8 && b.y0 >= ins.t + 8 && b.y1 <= sh - ins.b - 8;
          const stick = { x0: 0, y0: 0, x1: sw * 0.45, y1: sh };
          const fails = [];
          if (sz(L.strike) < 56) fails.push('strike<56'); if (sz(L.guard) < 56) fails.push('guard<56');
          if (!inside(L.strike)) fails.push('strike outside safe area'); if (!inside(L.guard)) fails.push('guard outside safe area');
          if (over(L.strike, L.guard)) fails.push('strike×guard');
          for (const k of ['strike', 'guard']) for (const o of ['pause', 'poise', 'obj', 'prompt']) if (over(L[k], L[o])) fails.push(k + '×' + o);
          if (over(L.strike, stick)) fails.push('strike×stick'); if (over(L.guard, stick)) fails.push('guard×stick');
          // p4_combat C2-08 / T21: «تنحَّ» ≥ 44 px, ≥ 8 px from «اضرب» and «صدّ», inside the safe area, clear of the rest
          const gap = (a, b) => (a && b ? Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1) : -1);
          if (sz(L.dodge) < 44) fails.push('dodge<44'); if (!inside(L.dodge)) fails.push('dodge outside safe area');
          for (const k of ['strike', 'guard']) if (gap(L.dodge, L[k]) < 8) fails.push('dodge-' + k + ' gap<8');
          for (const o of ['pause', 'poise', 'obj', 'prompt']) if (over(L.dodge, L[o])) fails.push('dodge×' + o);
          if (over(L.dodge, stick)) fails.push('dodge×stick');
          if (fails.length) ok = false;
          const found = Object.keys(L).filter(k => L[k]);                     // a missing box would make its overlap test vacuous
          for (const k of ['strike', 'guard', 'dodge', 'pause', 'poise', 'obj', 'prompt']) if (!L[k]) fails.push(k + ' not found');
          if (fails.length) ok = false;
          rows.push({ viewport: [w, h], stage, rotated: r.rotated, notch, strike: sz(L.strike), guard: sz(L.guard), dodge: sz(L.dodge), dodgeGaps: [gap(L.dodge, L.strike), gap(L.dodge, L.guard)].map(v => Math.round(v)), found, fails });
        }
        await page.ctx.close();
      }
      items['K-12_layout'] = { pass: ok, detail: rows };
      log('K-12_layout', JSON.stringify(rows));
    }
    // ---------------------------------------------------------------------------------------- K-18 «تنحَّ» (trusted touch)
    if (want('K-18_touch')) {
      const rows = []; let allOk = true;
      for (const vp of [{ width: 844, height: 390 }, { width: 390, height: 844 }]) {
        const page = await open({ viewport: vp }, '/harness/harness.html?m=combat&foes=1&test=1&loop=0');
        await page.evaluate(() => {
          const G = __hs.G; window.__dg = []; window.__look = 0;
          document.querySelector('.tb.dodge').addEventListener('pointerdown', e => {
            window.__dodgeDown = { sample: e.timeStamp, delivered: performance.now() };
          }, { capture: true, once: true });
          const guard = document.querySelector('.tb.guard');
          let downAt;
          guard.addEventListener('pointerdown', e => { downAt = e.timeStamp; window.__swipeMs = null; }, true);
          guard.addEventListener('pointermove', e => { window.__swipeMs = Math.round(e.timeStamp - downAt); }, true);
          G.events.on('combat:dodge', e => window.__dg.push({ t: performance.now(), x: +e.x.toFixed(2), z: +e.z.toFixed(2), dir: { x: +G.input.dodgeDir.x.toFixed(2), y: +G.input.dodgeDir.y.toFixed(2) } }));
          const add = G.input.addLook; G.input.addLook = (x, y) => { if (x || y) window.__look++; return add(x, y); };
          G.sys.combat.active.nextAttack = 1e9;
        });
        await pump(page); await sleep(300);
        const st = await page.evaluate(() => ({ w: __hs.G.stage.w, h: __hs.G.stage.h, rotated: __hs.G.stage.rotated }));
        const C = (u, v) => st.rotated ? { x: st.h - v, y: u } : { x: u, y: v };
        const ctr = sel => page.evaluate(q => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
        const g = await ctr('.tb.guard'), d = await ctr('.tb.dodge');
        // «صدّ» held, then «تنحَّ» tapped with a second finger: the dodge starts within 150 ms, backwards with no stick
        await touch(page, 'touchStart', [g]); await sleep(120);
        await touch(page, 'touchStart', [g, d]); await sleep(200);
        const tap = await page.evaluate(() => {
          const e = window.__dg[0], down = window.__dodgeDown;
          if (!e || !down) return null;
          return { ms: Math.round(e.t - down.sample), dispatchMs: Math.round(down.delivered - down.sample),
            gameMs: Math.round(e.t - down.delivered), dir: e.dir, guardHeld: __hs.G.input.held('guard') };
        });
        await touch(page, 'touchEnd', []); await sleep(700);
        // a fast swipe off «صدّ» (70 stage px in ≈ 50 ms) dodges that way; a slow drag off it only looks
        const gs = await page.evaluate(() => { const r = document.querySelector('.tb.guard').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        const S = st.rotated ? { u: gs.y, v: st.h - gs.x } : { u: gs.x, v: gs.y };
        // Match K-04's gesture sample timestamps. Waiting on the CDP acknowledgement can turn
        // a requested fast swipe into a real slow drag on the shared software renderer.
        const flickStart = Date.now() / 1000;
        await touch(page, 'touchStart', [C(S.u, S.v)], flickStart);
        await touch(page, 'touchMove', [C(S.u - 30, S.v)], flickStart + 0.016);
        await touch(page, 'touchMove', [C(S.u - 70, S.v)], flickStart + 0.032);
        await touch(page, 'touchEnd', [], flickStart + 0.050); await sleep(700);
        const swipe = await page.evaluate(() => ({ sampleMs: window.__swipeMs, dodges: window.__dg.length, last: window.__dg[window.__dg.length - 1] && window.__dg[window.__dg.length - 1].dir }));
        await page.evaluate(() => { window.__look = 0; });
        await touch(page, 'touchStart', [C(S.u, S.v)]);
        for (let k = 1; k <= 12; k++) { await sleep(40); await touch(page, 'touchMove', [C(S.u - k * 8, S.v)]); }
        await touch(page, 'touchEnd', []); await sleep(300);
        const slow = await page.evaluate(() => ({ dodges: window.__dg.length, looks: window.__look }));
        // A second finger on the same button cannot take over the original guard gesture.
        const holder = C(S.u, S.v - 8);
        await touch(page, 'touchStart', [holder]); await sleep(220);
        await touch(page, 'touchStart', [holder, C(S.u, S.v + 8)]);
        await touch(page, 'touchMove', [holder, C(S.u - 58, S.v + 8)]); await sleep(70);
        const secondFinger = await page.evaluate(() => ({ dodges: window.__dg.length, guardHeld: __hs.G.input.held('guard') }));
        await touch(page, 'touchEnd', []);
        const fastLeft = Math.abs(swipe.sampleMs - 32) <= 1 && swipe.dodges === 2 && swipe.last?.x < -0.9;
        const ok = !!tap && tap.ms >= 0 && tap.ms < 150 && tap.dir.y < -0.9 && tap.guardHeld && fastLeft
          && slow.dodges === 2 && slow.looks >= 3 && secondFinger.dodges === slow.dodges && secondFinger.guardHeld;
        if (!ok) allOk = false;
        rows.push({ viewport: [vp.width, vp.height], rotated: st.rotated, guardThenDodge: tap, swipeOffGuard: swipe, slowDragOffGuard: slow, secondFinger, ok });
        await page.ctx.close();
      }
      items['K-18_touch'] = { pass: allOk, detail: rows };
      log('K-18_touch', JSON.stringify(rows));
    }
    // ---------------------------------------------------------------------------------------- K-19 «السالفة» + dialogue settings
    if (want('K-19_recap')) {
      const page = await open({ viewport: { width: 844, height: 390 } }, '/harness/harness.html?m=play&test=1');
      const r = await page.evaluate(async () => {
        const G = __hs.G, sd = G.save.data; let card = null;
        G.events.on('card:show', e => { if (e.id === 'recap' && !card) { const c = document.querySelector('.card'); card = { num: c.querySelector('.num').textContent, sub: c.querySelector('.sub').textContent }; } });
        sd.chapter = 7; sd.beat = 'r_duel'; sd.done = false; sd.cp = null; G.save.commit();
        G.events.emit('ui:start', { continue: true });                 // (the harness has no main.js: the director only hears it)
        G.sys.director.startChapter(7, 'r_duel');
        const t0 = performance.now();
        while (!card && performance.now() - t0 < 240000) { G.loop.tick(1 / 60); await new Promise(r => setTimeout(r, 0)); }
        G.sys.director.stop && G.sys.director.stop();
        // the dialogue: typing rate follows «سرعة النص», auto-advance taps 'skip' after a reading time
        const D = G.ui.dialogue, fast0 = G.state.fastText, mode0 = G.state.mode; G.state.fastText = false;
        const typed = sp => { G.save.settings.textSpeed = sp; D.show({ who: 'mani', name: '', text: 'ا'.repeat(80) }); for (let i = 0; i < 60; i++) D.update(1 / 60); return D.typing; };
        const slowStill = typed(0.7), fastDone = typed(1.6);
        G.save.settings.textSpeed = 1; G.save.settings.autoAdvance = true; G.state.mode = 'dialogue';
        let skip = false; const tp = G.input.tap; G.input.tap = a => { if (a === 'skip') skip = true; return tp(a); };
        D.show({ who: 'mani', name: '', text: 'كلام' });
        for (let i = 0; i < 240 && !skip; i++) D.update(1 / 60);
        G.input.tap = tp; G.save.settings.autoAdvance = false; D.hide(); G.state.mode = mode0; G.state.fastText = fast0;
        return { card, typing: { slowStillTypingAfter1s: slowStill, fastDoneAfter1s: fastDone === false }, autoSkip: skip };   // 80 chars: 0.7 → 38/s · 1.6 → 88/s
      });
      const ok = !!r.card && r.card.num === 'السالفة' && /العقيد|عقيد/.test(r.card.sub) && r.card.sub.split('\n').length === 2 && r.typing.slowStillTypingAfter1s === true && r.typing.fastDoneAfter1s === true && r.autoSkip === true;
      items['K-19_recap'] = { pass: ok, detail: r };
      log('K-19_recap', JSON.stringify(r));
      await page.ctx.close();
    }
  } catch (e) { items.tool = { pass: false, detail: String(e && e.stack || e).slice(0, 600) }; }
  finally { await browser.close(); server.close(); }
  if (bad.length) items.errors = { pass: false, detail: bad.slice(0, 6) };
  const all = Object.values(items).every(v => v.pass);
  console.log(JSON.stringify({ items }));
  process.exit(all ? 0 : 1);
})();
