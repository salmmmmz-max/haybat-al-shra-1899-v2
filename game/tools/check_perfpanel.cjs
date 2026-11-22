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
  async function open(url, { clip = true, iphone = false } = {}) {
    const ctx = await browser.newContext(ctxOpts);
    if (clip) await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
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
      const need = ['frame p50', 'p95', 'p99', '>33ms', '>50ms', '/min', 'medium', 'calls', 'tris', 'GPU', 'mem'];
      items['P-3'] = { pass: need.every(k => text.includes(k)) && !!j && !clip.includes('\n') && !!ch && ch.n > 0 && ch.p50 > 0 && ch.p99 >= ch.p95 && ch.p95 >= ch.p50 &&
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
  } finally { await browser.close(); server.close(); }
  const pass = Object.values(items).every(i => i.pass);
  console.log(JSON.stringify({ check: 'perfpanel', pass, items }));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error('check_perfpanel error', e); process.exit(2); });
