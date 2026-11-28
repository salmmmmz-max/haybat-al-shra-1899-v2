#!/usr/bin/env node
/**
 * OSS-03 / T51 check (p4_base): the ?perf=1 panel works in the PRODUCTION build and costs nothing without the flag.
 *   node tools/build.mjs && node tools/check_perfpanel.cjs
 *   P-1 the panel chunk is not in the boot closure (game.js + static imports); game.js only names it in one import()
 *   P-2 without ?perf=1: no #hs-perf element and the panel chunk is never requested
 *   P-3 with ?perf=1&ch=6 (cold open, 844×390 phone): the panel shows frame p50/p95/p99, >33/>50 ms per minute, tier, scale,
 *       canvas, calls, tris, GPU, memory; «نسخ» puts ONE line of JSON on the clipboard with the chapter's stats
 *   P-4 clipboard refused + no WEBGL_debug_renderer_info + empty RENDERER (an iPhone-like browser): no error, GPU shows "–",
 *       the JSON line is shown selected in a text box instead
 *   P-5 (review R4) the panel never takes a tap from the game: with ?perf=1&ch=1 at 844×390, expanded and collapsed, the centre of
 *       every visible game control (.tb buttons, objectives, menu buttons) hit-tests to the control, not to the panel; a grid of
 *       points over the panel's text hit-tests through it; the panel's tappable parts (its two buttons) cover ≤ 2 % of the screen;
 *       a real tap on the pause button opens the pause menu
 *   P-6 (p5_smooth S1) long-frame attribution, with ?perf=1&ch=6: 10 frames made long INSIDE the game's tick (a 40 ms wait in
 *       gl.clear, which renderer.render calls) land in lf.ours; 10 long frames made OUTSIDE it (a 50 ms task between two frames) land
 *       in lf.out; a viewport resize counts in rs and the long frame right after it in lf.ev; the JSON line carries lf / lfb / lfw /
 *       wk (p50 ≤ p95 ≤ p99) / rs for the chapter (P-3 checks the same fields exist)
 *   P-7 (p5_smooth review 1) the director's cold-start prewarm.drawAll (everything drawn, culling off; run OUTSIDE the loop's measured
 *       tick) never leaks into the panel: in the dev harness (node tools/build.mjs --dev --harness) with this build's panel chunk,
 *       ch1 c1_trail at 480×222: 6 drawAll calls made slow (a 45 ms wait in their gl.clear) from a microtask after a tick add ≥ 5 to
 *       lf.ours (their ms count as that frame's work) beyond a quiet window of the same length; then 2 restarts of the beat from inside
 *       a tick (the real retry path) leave the chapter's calls / tris at or below the largest render the loop itself drew
 *   --only P-3,P-5   run only these (P-1 always runs; it is static)
 * Prints one JSON line { items: { P-1: { pass, … } } } (tools/verify_checks.sh style); exit 1 on a failure.
 */
const fs = require('fs');
const path = require('path');
const GAME = path.resolve(__dirname, '..'), PUB = path.join(GAME, '../app/public');
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }

function closure(f, seen = new Set()) {
  if (seen.has(f) || !fs.existsSync(path.join(PUB, f))) return seen; seen.add(f);
  const s = fs.readFileSync(path.join(PUB, f), 'utf8'), re = /(?:import|export)\s*(?:[^"';]*?from\s*)?"\.\/([^"]+)"/g; let m;
  while ((m = re.exec(s))) closure(path.normalize(path.join(path.dirname(f), m[1])), seen);
  return seen;
}

const ONLY = (() => { const i = process.argv.indexOf('--only'); return i > 0 ? process.argv[i + 1].split(',') : null; })();
const want = id => !ONLY || ONLY.includes(id);

/** P-5 probe (in page): the visible controls the panel covers, the share of the screen that its tappable parts take, and whether
 *  its text lets taps through */
const HIT_PROBE = () => {
  const panel = document.getElementById('hs-perf'); if (!panel) return { error: 'no #hs-perf' };
  const shown = e => { for (let x = e; x && x !== document.body; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return true; };
  const vis = e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 4 && r.height > 4 && +cs.opacity > 0.05 && cs.pointerEvents !== 'none' && shown(e); };
  const ctl = [...document.querySelectorAll('#ui .tb, #ui .obj, #ui .menu button, #ui .menu a, #ui .opt')].filter(vis);
  const covered = [];
  for (const e of ctl) {
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
    if (top && panel.contains(top)) covered.push({ ctl: String(e.className || e.tagName), at: [x | 0, y | 0] });
  }
  const W = innerWidth, H = innerHeight; let tapArea = 0; const taps = [];
  for (const e of [panel, ...panel.querySelectorAll('*')]) {          // outermost elements that take pointer events
    if (getComputedStyle(e).pointerEvents === 'none' || !shown(e)) continue;
    if (e !== panel && getComputedStyle(e.parentElement).pointerEvents !== 'none') continue;
    const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    tapArea += r.width * r.height; taps.push([e.tagName, r.left | 0, r.top | 0, r.width | 0, r.height | 0]);
  }
  const pr = panel.getBoundingClientRect(), pre = panel.querySelector('pre'), qr = pre && shown(pre) ? pre.getBoundingClientRect() : null;
  let through = 0, grid = 0;
  if (qr && qr.width > 4 && qr.height > 4) for (let i = 1; i < 6; i++) for (let j = 1; j < 4; j++) {
    grid++; const t = document.elementFromPoint(qr.left + qr.width * i / 6, qr.top + qr.height * j / 4); if (t && !panel.contains(t)) through++;
  }
  return { controls: ctl.length, covered, tapShare: +(tapArea / (W * H)).toFixed(4), taps, panel: [pr.left | 0, pr.top | 0, pr.width | 0, pr.height | 0],
    visualShare: +((pr.width * pr.height) / (W * H)).toFixed(3), grid, through };
};

/** S1 fields of one chapter in the JSON line */
const s1Fields = c => !!c && !!c.lf && ['ours', 'mid', 'out', 'ev'].every(k => Number.isInteger(c.lf[k])) && Array.isArray(c.lfb) && c.lfb.length <= 3 &&
  Array.isArray(c.lfw) && c.lfw.length <= 3 && c.lfw.every(r => r.length === 5) && Array.isArray(c.wk) && c.wk.length === 3 && c.wk[0] > 0 &&
  c.wk[0] <= c.wk[1] && c.wk[1] <= c.wk[2] && Number.isInteger(c.rs);

(async () => {
  const items = {};
  const boot = [...closure('game.js')], game = fs.readFileSync(path.join(PUB, 'game.js'), 'utf8');
  const chunk = (game.match(/import\("\.\/(chunks\/perfpanel-[\w]+\.js)"\)/) || [])[1];
  items['P-1'] = { pass: !!chunk && !boot.some(f => f.includes('perfpanel')) && (game.match(/perfpanel/g) || []).length === 1 && !game.includes('hs-perf'),
    chunk, chunkBytes: chunk ? fs.statSync(path.join(PUB, chunk)).size : null, bootFiles: boot.length };

  const { createServer } = await import(path.join(GAME, 'tools/serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctxOpts = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'ar-SA',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' };
  async function open(url, { clip = true, iphone = false, busy = false, small = false } = {}) {
    const ctx = await browser.newContext(small ? { ...ctxOpts, viewport: { width: 480, height: 222 }, deviceScaleFactor: 1 } : ctxOpts);
    if (clip) await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    if (busy) await ctx.addInitScript(() => {          // P-6: window.__busyIn = n → the next n gl.clear calls (inside the game's tick) wait 40 ms
      window.__busyIn = 0; const P = WebGL2RenderingContext.prototype, oC = P.clear;
      P.clear = function (m) { if (window.__busyIn > 0) { window.__busyIn--; const t = performance.now(); while (performance.now() - t < 40); } return oC.call(this, m); };
    });
    if (iphone) await ctx.addInitScript(() => {
      const P = WebGL2RenderingContext.prototype, gE = P.getExtension, gP = P.getParameter;
      P.getExtension = function (n) { return n === 'WEBGL_debug_renderer_info' ? null : gE.call(this, n); };
      P.getParameter = function (p) { return p === 0x1F01 ? '' : gP.call(this, p); };       // RENDERER → ''
      Object.defineProperty(navigator, 'clipboard', { get: () => ({ writeText: () => Promise.reject(new Error('NotAllowedError')) }) });
    });
    const page = await ctx.newPage(), errors = [], reqs = [];
    page.on('pageerror', e => errors.push(String(e && e.message || e).slice(0, 200)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
    page.on('request', r => reqs.push(r.url().replace(base, '')));
    await page.goto(base + url, { waitUntil: 'load' });
    return { ctx, page, errors, reqs };
  }
  try {
    if (want('P-2')) { const { ctx, page, errors, reqs } = await open('/?ch=6');
      await page.waitForFunction(() => window.__hsReady || document.querySelector('#hs-loading.hidden'), null, { timeout: 120000 }).catch(() => {});
      await page.waitForTimeout(4000);
      const el = await page.$('#hs-perf');
      items['P-2'] = { pass: !el && !reqs.some(u => u.includes('perfpanel')) && errors.length === 0, panel: !!el, panelRequested: reqs.some(u => u.includes('perfpanel')), errors };
      await ctx.close(); }
    if (want('P-3')) { const { ctx, page, errors, reqs } = await open('/?perf=1&ch=6');
      await page.waitForSelector('#hs-perf', { timeout: 60000 });
      await page.waitForFunction(() => /frame p50 \d/.test((document.querySelector('#hs-perf pre') || {}).textContent || ''), null, { timeout: 240000, polling: 500 });
      await page.waitForTimeout(3000);
      const text = await page.$eval('#hs-perf pre', e => e.textContent);
      const btn = await page.$('#hs-perf button'); await btn.tap();
      await page.waitForTimeout(500);
      const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(e => 'ERR ' + e);
      let j = null; try { j = JSON.parse(clip); } catch { /* not json */ }
      const ch = j && j.ch && j.ch['6'];
      const need = ['frame p50', 'p95', 'p99', '>33ms', '>50ms', '/min', 'medium', 'calls', 'tris', 'GPU', 'mem', 'long ours', 'work p95', 'rs '];
      items['P-3'] = { pass: need.every(k => text.includes(k)) && !!j && !clip.includes('\n') && !!ch && ch.n > 0 && ch.p50 > 0 && ch.p99 >= ch.p95 && ch.p95 >= ch.p50 && s1Fields(ch) &&
        j.canvas[0] > 0 && j.tier === 'medium' && typeof j.scale === 'number' && reqs.some(u => u.includes('perfpanel')) && errors.length === 0,
        text, json: j && { ...j, ua: (j.ua || '').slice(0, 40) }, errors };
      await ctx.close(); }
    if (want('P-4')) { const { ctx, page, errors } = await open('/?perf=1&ch=6', { clip: false, iphone: true });
      await page.waitForSelector('#hs-perf', { timeout: 60000 });
      await page.waitForTimeout(6000);
      const text = await page.$eval('#hs-perf pre', e => e.textContent);
      await (await page.$('#hs-perf button')).tap(); await page.waitForTimeout(500);
      const box = await page.$eval('#hs-perf textarea', e => ({ shown: e.style.display !== 'none', value: e.value, selected: e.selectionEnd - e.selectionStart }));
      let j = null; try { j = JSON.parse(box.value); } catch { /* */ }
      items['P-4'] = { pass: /GPU –/.test(text) && box.shown && !!j && j.gpu === '' && box.selected === box.value.length && errors.length === 0, gpuLine: (text.split('\n').pop() || ''), box: { shown: box.shown, selected: box.selected, len: box.value.length }, errors };
      await ctx.close(); }
    if (want('P-5')) { const { ctx, page, errors } = await open('/?perf=1&ch=1');
      await page.waitForSelector('#hs-perf', { timeout: 60000 });
      await page.waitForFunction(() => { const p = document.querySelector('#ui .tb.pause'); return p && p.getBoundingClientRect().width > 10 && getComputedStyle(p).display !== 'none'; }, null, { timeout: 240000, polling: 500 });
      await page.waitForTimeout(2500);
      const expanded = await page.evaluate(HIT_PROBE);
      const toggle = (await page.$$('#hs-perf button'))[1]; await toggle.tap(); await page.waitForTimeout(300);
      const collapsed = await page.evaluate(HIT_PROBE);
      await toggle.tap(); await page.waitForTimeout(300);                                   // expanded again, then a real tap on the pause button
      const pb = await (await page.$('#ui .tb.pause')).boundingBox();
      await page.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2); await page.waitForTimeout(900);
      const paused = await page.evaluate(() => { const m = document.querySelector('#ui .menu[data-id=pause]'); return !!m && !m.classList.contains('hidden'); });
      const inMenu = paused ? await page.evaluate(HIT_PROBE) : null;
      const ok = x => !!x && !x.error && x.controls > 0 && x.covered.length === 0 && x.tapShare <= 0.02;
      items['P-5'] = { pass: ok(expanded) && ok(collapsed) && expanded.grid > 0 && expanded.through === expanded.grid && paused && !!inMenu && inMenu.covered.length === 0 && errors.length === 0,
        expanded, collapsed, pauseTapOpensMenu: paused, inPauseMenu: inMenu && { controls: inMenu.controls, covered: inMenu.covered }, errors };
      await ctx.close(); }
    if (want('P-6')) { const { ctx, page, errors } = await open('/?perf=1&ch=6&q=low', { busy: true, small: true });   // a small canvas: frames well under 33 ms
      await page.waitForSelector('#hs-perf', { timeout: 60000 });
      await page.waitForFunction(() => /frame p50 \d/.test((document.querySelector('#hs-perf pre') || {}).textContent || ''), null, { timeout: 240000, polling: 500 });
      await page.waitForTimeout(3000);
      const btn = await page.$('#hs-perf button');
      const read = async () => { await btn.tap(); await page.waitForTimeout(400); try { return JSON.parse(await page.evaluate(() => navigator.clipboard.readText())).ch['6']; } catch { return null; } };
      const a0 = await read(); await page.waitForTimeout(2500); const a = await read();   // a quiet window: the long frames this page makes by itself
      // 10 long frames inside the tick, one every 250 ms (each wait is 40 ms: the interval is ≥ 40 ms, the work ≥ 40 ms)
      for (let i = 0; i < 10; i++) { await page.evaluate(() => { window.__busyIn = 1; }); await page.waitForTimeout(250); }
      await page.waitForTimeout(600);
      const b = await read();
      // 10 long frames outside the tick: a 50 ms task between two frames, one every 250 ms
      for (let i = 0; i < 10; i++) { await page.evaluate(() => { setTimeout(() => { const t = performance.now(); while (performance.now() - t < 50); }, 0); }); await page.waitForTimeout(250); }
      await page.waitForTimeout(600);
      const c = await read();
      // a resize, then a long frame (outside the tick) right after it
      await page.evaluate(() => addEventListener('resize', () => setTimeout(() => { const t = performance.now(); while (performance.now() - t < 50); }, 30), { once: true }));
      await page.setViewportSize({ width: 470, height: 222 }); await page.waitForTimeout(1200);
      const d = await read();
      const dl = (x, y, k) => (y && x ? y.lf[k] - x.lf[k] : NaN);
      const quiet = { ours: dl(a0, a, 'ours'), mid: dl(a0, a, 'mid'), out: dl(a0, a, 'out') };
      const delta = { quiet, inTick: { ours: dl(a, b, 'ours'), mid: dl(a, b, 'mid'), out: dl(a, b, 'out') }, outside: { ours: dl(b, c, 'ours'), mid: dl(b, c, 'mid'), out: dl(b, c, 'out') },
        resize: { rs: d && c ? d.rs - c.rs : NaN, ev: dl(c, d, 'ev') } };
      const noise = Math.max(quiet.out, quiet.mid, quiet.ours);           // what a 2.5 s window brings by itself (software GPU)
      items['P-6'] = { pass: [a0, a, b, c, d].every(s1Fields) && delta.inTick.ours >= 8 && delta.inTick.out <= 2 + noise && delta.outside.out >= 8 && delta.outside.ours <= 2 + noise &&
        delta.resize.rs >= 1 && delta.resize.ev >= 1 && d.lfw.length > 0 && d.lfb.length > 0 && errors.length === 0, delta, last: d && { lf: d.lf, lfb: d.lfb, lfw: d.lfw, wk: d.wk, rs: d.rs, n: d.n }, errors };
      await ctx.close(); }
    if (want('P-7')) {
      const HB = path.join(GAME, '.cache/harness/harness.js');
      if (!chunk || !fs.existsSync(HB)) items['P-7'] = { pass: false, error: 'needs the panel chunk (production build) and the dev harness (node tools/build.mjs --dev --harness)' };
      else {
        const ctx = await browser.newContext({ viewport: { width: 480, height: 222 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'ar-SA' });
        await ctx.addInitScript(() => {                   // window.__busyIn = n → the next n gl.clear calls wait 45 ms
          window.__busyIn = 0; const P = WebGL2RenderingContext.prototype, oC = P.clear;
          P.clear = function (m) { if (window.__busyIn > 0) { window.__busyIn--; const t = performance.now(); while (performance.now() - t < 45); } return oC.call(this, m); };
        });
        const page = await ctx.newPage(), errors = [];
        page.on('pageerror', e => errors.push(String(e && e.message || e).slice(0, 200)));
        await page.goto(base + '/harness/harness.html?m=play&q=low', { waitUntil: 'load' });
        await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 120000 });
        await page.evaluate(async src => {
          const G = window.__harness.G, m = await import(src), P = G.prewarm, da = P.drawAll; let inDA = false;
          window.__pp = m.default(G); window.__mx = { calls: 0, tris: 0 }; window.__go = 0; window.__rs = false;
          P.drawAll = function () { inDA = true; try { return da.apply(this, arguments); } finally { inDA = false; } };
          const oR = G.renderer.render.bind(G.renderer), skip = { loading: 1, title: 1, boot: 1 };
          G.renderer.render = (sc, c) => { oR(sc, c); if (!inDA && !skip[G.state.mode]) { const i = G.renderer.info.render; if (i.calls > window.__mx.calls) window.__mx.calls = i.calls; if (i.triangles > window.__mx.tris) window.__mx.tris = i.triangles; } };
          G.loop.add({ update() {
            if (window.__go > 0) { window.__go--; Promise.resolve().then(() => { window.__busyIn = 1; P.drawAll(); }); }
            if (window.__rs) { window.__rs = false; G.sys.director.restartBeat(); }
          } }, 50);
          G.state.autoPlay = false; G.sys.director.startChapter(1, 'c1_trail');
        }, '/' + chunk);
        const play = () => page.waitForFunction(() => window.__harness.G.state.mode === 'play', null, { timeout: 300000, polling: 200 });
        await play(); await page.waitForTimeout(4000);
        const read = () => page.evaluate(() => { const s = window.__pp.summary().ch['1']; return s && { lf: s.lf, calls: s.calls, tris: s.tris, n: s.n }; });
        const a0 = await read(); await page.waitForTimeout(6000); const a = await read();          // quiet window
        for (let i = 0; i < 6; i++) { await page.evaluate(() => { window.__go = 1; }); await page.waitForTimeout(1000); }
        const b = await read();
        for (let i = 0; i < 2; i++) { await page.evaluate(() => { window.__rs = true; }); await page.waitForFunction(() => !window.__rs, null, { timeout: 20000 }); await page.waitForTimeout(500); await play(); await page.waitForTimeout(2500); }
        const c = await read(), mx = await page.evaluate(() => window.__mx);
        const ok = [a0, a, b, c].every(Boolean), quiet = ok ? a.lf.ours - a0.lf.ours : NaN, slow = ok ? b.lf.ours - a.lf.ours : NaN;
        items['P-7'] = { pass: ok && slow >= 5 && slow >= quiet + 5 && c.calls <= mx.calls && c.tris <= mx.tris && c.calls > 0 && errors.length === 0,
          oursQuiet: quiet, oursSlowDrawAll: slow, outSlowDrawAll: ok ? b.lf.out - a.lf.out : NaN, panel: ok && { calls: c.calls, tris: c.tris }, loopMax: mx, errors };
        await ctx.close();
      }
    }
  } finally { await browser.close(); server.close(); }
  const pass = Object.values(items).every(i => i.pass);
  console.log(JSON.stringify({ check: 'perfpanel', pass, items }));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error('check_perfpanel error', e); process.exit(2); });
