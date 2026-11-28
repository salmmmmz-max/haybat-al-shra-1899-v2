#!/usr/bin/env node
/**
 * p5_smooth S3 — forced layouts in the HUD (EMULATION). Dev harness build (--tag perf: node tools/build.mjs --dev --tag perf), headless
 * Chromium + SwiftShader, 844×390 phone. The chapter loads the normal way and the REAL rAF loop keeps running (the browser lays out
 * and paints between frames, as on a phone), driven by the human-like bot of cpu.cjs. A Chrome trace of `--sec` seconds records:
 *   forced layouts — Layout / UpdateLayoutTree events inside our rAF callback (a layout read after a DOM write in the same frame),
 *   with the JS function that asked (stack top), per frame;
 * and every tick's ui.update time (performance.now around G.ui.update), split into steady ticks and mode-change ticks (the mode, the
 * dialogue line, a card, the beat or the prompt changed on that tick).
 *   node tools/perf/layout.cjs --tag perf --ch 1 --beat c1_trail --sec 10 [--out res.json]
 *   node tools/perf/layout.cjs --tag perf --ch 7 --beat r_wadi --wave 3 --sec 10
 */
const fs = require('fs'); const path = require('path');
const W = require('./_ws.cjs'); const { chromium } = W.playwright();
const A = process.argv.slice(2); const arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const ch = +arg('ch', 1), beat = arg('beat', null), wave = +arg('wave', 0), sec = +arg('sec', 10), out = arg('out', null), pre = +arg('pre', 2);
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
(async () => {
  const { createServer } = await import(path.join(W.GAME, 'tools/serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: UA, locale: 'ar-SA' });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e).slice(0, 200)));
  const cdp = await ctx.newCDPSession(page);
  await page.goto(`${base}/${W.HARNESS}/harness.html?m=play&q=medium`, { waitUntil: 'load' });
  await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 120000 });
  await page.evaluate(({ ch, beat, wave }) => {
    const G = window.__harness.G;
    const ov = G.loop.systems.findIndex(s => s.sys === G.dev.overlay); if (ov >= 0) G.loop.systems.splice(ov, 1);
    document.querySelectorAll('body > pre').forEach(e => e.remove());
    G.state.fastText = false; G.state.autoPlay = true; G.state.autoChoice = { c2_ration: 'child', c4_stranger: true, 'c5_words.r1': 'a', 'c5_words.r2': 'a' };
    if (wave) G.state.raidWave = wave; G.state.raidBot = 'fencer';
    const bot = window.__hs.bot, { sin, cos, hypot } = Math; const S = { skipT: 0 };
    G.loop.add({ update(dt) {
      const mode = G.state.mode, pl = G.actors.player, o = G.sys.objectives.current;
      if (mode !== 'play') { S.skipT += dt; const tap = mode === 'dialogue' && S.skipT > 0.9; if (tap) S.skipT = 0; G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: tap ? ['skip'] : [] }); return; }
      const req = G.sys.steady.activeRequest, CU = G.sys.combat && G.sys.combat.ui;
      if (o && o.at && !req && !G.sys.combat.active && !(CU && CU.mode)) {
        const at = typeof o.at === 'function' ? o.at() : o.at, q = at && (at.position || at);
        if (q && q.x !== undefined) { const d = hypot(q.x - pl.pos.x, q.z - pl.pos.z); if (d > 2.4) { if (pl.mounted) { let a = Math.atan2(q.x - pl.pos.x, q.z - pl.pos.z) - pl.yaw; a = Math.atan2(sin(a), cos(a)); G.input.feed({ move: { x: Math.max(-1, Math.min(1, -a * 2.2)), y: 0.8 }, hold: [] }); } else bot.steer(q, d > 6 ? 1 : 0.6); return; } }
      }
      bot.tick(dt);
    } }, 1);
    // ui.update timing per tick + what changed on that tick
    const R = window.__ui = { rows: [], on: false }; let lastMode = G.state.mode, lastBeat = G.state.beat, chg = '';
    for (const n of ['dialogue:open', 'dialogue:line', 'dialogue:close', 'card:show', 'beat:start', 'objective:set', 'hint:show', 'combat:start', 'combat:end']) G.events.on(n, () => { chg += n + ' '; });
    const hud = G.ui.hud, oP = hud.prompt, oT = hud.toast; hud.prompt = function (k, g) { chg += 'prompt '; return oP.call(this, k, g); }; hud.toast = function (m, s, o) { chg += 'toast '; return oT.call(this, m, s, o); };
    const oU = G.ui.update.bind(G.ui), part = { hud: 0, touch: 0, dlg: 0, early: 0 };
    const wrapP = (o, k, n) => { const f = o[k]; if (!f) return; o[k] = function (a) { const t = performance.now(); try { return f.call(this, a); } finally { part[n] += performance.now() - t; } }; };
    wrapP(G.ui.hud, 'update', 'hud'); wrapP(G.ui.touch, 'update', 'touch'); wrapP(G.ui.dialogue, 'update', 'dlg'); if (G.ui.early) wrapP(G.ui, 'early', 'early');
    G.ui.update = dt => { part.hud = part.touch = part.dlg = 0; const t = performance.now(); oU(dt); const ms = performance.now() - t; if (G.state.mode !== lastMode) chg += 'mode:' + G.state.mode + ' '; if (G.state.beat !== lastBeat) chg += 'beat '; lastMode = G.state.mode; lastBeat = G.state.beat; if (R.on) R.rows.push([+ms.toFixed(3), chg.trim(), G.state.mode, +part.hud.toFixed(2), +part.touch.toFixed(2), +part.dlg.toFixed(2), +part.early.toFixed(2)]); part.early = 0; chg = ''; };
    G.sys.director.startChapter(ch, beat);
  }, { ch, beat, wave });
  await page.waitForFunction(() => { const G = window.__harness.G; return G.state.mode !== 'loading' && G.state.mode !== 'boot' && G.state.beat; }, null, { timeout: 300000, polling: 200 });
  // tiny canvas (as cpu.cjs): the software GPU would hold the page at ≈ 3 fps; the DOM / layout work is the same
  await page.evaluate(() => { const G = window.__harness.G; if (G.quality.freeze) G.quality.freeze(true); G.renderer.setPixelRatio(0.1); });
  await page.waitForTimeout(pre * 1000);
  await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.stack', transferMode: 'ReturnAsStream' });
  await page.evaluate(() => { window.__ui.on = true; window.__ui.rows.length = 0; });
  await page.waitForTimeout(sec * 1000);
  const rows = await page.evaluate(() => { window.__ui.on = false; return window.__ui.rows; });
  const doneP = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); const { stream } = await doneP;
  const chunks = []; for (;;) { const c = await cdp.send('IO.read', { handle: stream }); chunks.push(c.base64Encoded ? Buffer.from(c.data, 'base64').toString() : c.data); if (c.eof) break; } await cdp.send('IO.close', { handle: stream });
  const tr = JSON.parse(chunks.join('')); const ev = tr.traceEvents || tr;
  const rafs = ev.filter(e => e.name === 'FireAnimationFrame' && e.ph === 'X');
  const tid = rafs.length ? rafs[0].tid : null, pid = rafs.length ? rafs[0].pid : null;
  const main = ev.filter(e => e.tid === tid && e.pid === pid && e.ph === 'X');
  const lay = main.filter(e => e.name === 'Layout' || e.name === 'UpdateLayoutTree');
  const forced = []; let framesWith = 0, noRender = 0; const rs = rafs.slice().sort((a, b) => a.ts - b.ts);
  const paints = main.filter(e => e.name === 'Paint' || e.name === 'PrePaint' || e.name === 'Layerize' || e.name === 'Commit');
  for (let fi = 0; fi < rs.length; fi++) {
    const f = rs[fi], prev = rs[fi - 1];
    const inF = lay.filter(l => l.ts >= f.ts && l.ts + l.dur <= f.ts + f.dur);
    if (inF.length) framesWith++;
    // did the browser render (paint / commit) between the previous rAF callback and this one?
    const rendered = !prev || paints.some(p => p.ts >= prev.ts + prev.dur && p.ts <= f.ts);
    if (inF.length && !rendered) noRender++;
    for (const l of inF) {
      const st = (l.args && (l.args.beginData && l.args.beginData.stackTrace)) || (l.args && l.args.data && l.args.data.stackTrace) || [];
      forced.push({ kind: l.name, ms: +(l.dur / 1000).toFixed(3), fn: st.slice(0, 3).map(s => (s.functionName || '(anon)') + ':' + s.lineNumber).join(' < ') });
    }
  }
  const byFn = {}; for (const f of forced) { const k = f.kind + ' ' + f.fn; const b = byFn[k] || (byFn[k] = [0, 0]); b[0]++; b[1] += f.ms; }
  const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))].toFixed(3); };
  const steady = rows.filter(r => !r[1]).map(r => r[0]), chg = rows.filter(r => r[1]);
  const res = { args: { ch, beat, wave, sec }, frames: rafs.length, ticks: rows.length,
    forced: { noRenderBefore: noRender, layouts: forced.filter(f => f.kind === 'Layout').length, styles: forced.filter(f => f.kind === 'UpdateLayoutTree').length, framesWith, ms: +forced.reduce((a, f) => a + f.ms, 0).toFixed(2),
      byFn: Object.entries(byFn).sort((a, b) => b[1][0] - a[1][0]).slice(0, 12).map(([k, v]) => [k, v[0], +v[1].toFixed(2)]) },
    ui: { steady: { n: steady.length, p50: pct(steady, 50), p95: pct(steady, 95), max: pct(steady, 100) }, early: { p95: pct(rows.map(r => r[6]), 95), max: pct(rows.map(r => r[6]), 100) }, change: { n: chg.length, max: chg.length ? Math.max(...chg.map(r => r[0])) : null, p50: pct(chg.map(r => r[0]), 50) },
      worstChange: chg.sort((a, b) => b[0] - a[0]).slice(0, 8) },
    beats: [...new Set(rows.map(r => r[2]))], errors };
  if (out) fs.writeFileSync(out, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res));
  await browser.close(); server.close();
})().catch(e => { console.error(e); process.exit(2); });
