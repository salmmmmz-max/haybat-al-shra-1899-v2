#!/usr/bin/env node
/**
 * Frame-time probe (study, read-only). Loads the PRIVATE dev harness build of /home/user/lw/study_perf (tag "study") in
 * headless Chromium (SwiftShader software GL — NOT a phone GPU), mobile emulation, CDP CPU throttling, real RAF loop.
 *   node frames.cjs --ch 7 --beat r_wadi [--wave 3] --cpu 4 --dpr 2 --q medium --sec 25 [--dyn] [--trace out.json] [--out res.json]
 * Records per RAF callback: interval (ms), callback duration incl. sync microtasks (ms), renderer.render duration (ms), draw calls,
 * triangles, beat, pixel ratio; plus WebGL program links / blocking link-status time and texture uploads after loading.
 */
const path = require('path'); const fs = require('fs');
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const A = process.argv.slice(2); const arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; }; const flag = k => A.includes('--' + k);
const ch = +arg('ch', 7), beat = arg('beat', null), wave = +arg('wave', 0), cpu = +arg('cpu', 4), dpr = +arg('dpr', 2), q = arg('q', 'medium');
const sec = +arg('sec', 25), dyn = flag('dyn'), trace = arg('trace', null), out = arg('out', null), untilNext = flag('untilNext');
const prOverride = arg('pr', null) ? +arg('pr') : null; const mode = arg('mode', 'step');
const W = +arg('w', 844), H = +arg('h', 390);
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const GAME = '/home/user/lw/study_perf/game';

const INIT = `(() => {
  const H = window.__glh = { links: 0, linkLog: [], statusMs: 0, texUploads: 0, texBytes: 0, rec: null };
  const P = WebGL2RenderingContext.prototype;
  const oLink = P.linkProgram; P.linkProgram = function (p) { H.links++; H.linkLog.push(performance.now()); return oLink.call(this, p); };
  const oGPP = P.getProgramParameter; P.getProgramParameter = function (p, n) { if (n === 0x8B82) { const s = performance.now(); const r = oGPP.call(this, p, n); const d = performance.now() - s; H.statusMs += d; H.statusLog = H.statusLog || []; H.statusLog.push([s, d]); return r; } return oGPP.call(this, p, n); };
  const bpp = (fmt, type) => (type === 0x1406 ? 4 : type === 0x140B ? 2 : 1) * (fmt === 0x1908 || fmt === 0x8058 || fmt === 0x8814 ? 4 : fmt === 0x1907 || fmt === 0x8051 ? 3 : fmt === 0x822B || fmt === 0x8227 ? 2 : 1);
  const oTS = P.texStorage2D; P.texStorage2D = function (t, lv, ifmt, w, h) { H.texUploads++; let b = 0, ww = w, hh = h; const px = (ifmt === 0x8058 || ifmt === 0x8C43) ? 4 : ifmt === 0x822E ? 4 : ifmt === 0x8814 ? 16 : ifmt === 0x8229 ? 1 : ifmt === 0x822B ? 2 : 4; for (let i = 0; i < lv; i++) { b += ww * hh * px; ww = Math.max(1, ww >> 1); hh = Math.max(1, hh >> 1); } H.texBytes += b; return oTS.apply(this, arguments); };
  // RAF timing
  const R = H.rec = { on: false, n: 0, ts: new Float64Array(30000), cb: new Float32Array(30000), rd: new Float32Array(30000), calls: new Uint16Array(30000), tris: new Uint32Array(30000), pr: new Float32Array(30000), beat: new Uint8Array(30000), mode: new Uint8Array(30000), beats: [], modes: ['?','play','cine','dialogue','loading','end','title','boot','card'] , lastRender: 0 };
  const oRAF = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb => oRAF(ts => {
    const s = performance.now(); R.lastRender = 0; cb(ts); const e = performance.now();
    if (R.on && R.n < 30000) { const i = R.n++; R.ts[i] = ts; R.cb[i] = e - s; R.rd[i] = R.lastRender; const G = window.__harness && window.__harness.G;
      if (G) { const inf = G.renderer.info.render; R.calls[i] = inf.calls; R.tris[i] = inf.triangles; R.pr[i] = G.renderer.getPixelRatio();
        let b = R.beats.indexOf(G.state.beat); if (b < 0) { R.beats.push(G.state.beat); b = R.beats.length - 1; } R.beat[i] = b; const m = R.modes.indexOf(G.state.mode); R.mode[i] = m < 0 ? 0 : m; } }
  });
})();`;

(async () => {
  const { createServer } = await import(path.join(GAME, 'tools/serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const GLARGS = arg('gl', 'swiftshader') === 'null' ? ['--use-gl=angle', '--use-angle=null'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const browser = await chromium.launch({ args: [...GLARGS, '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'] });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: dpr, hasTouch: true, isMobile: true, userAgent: UA, locale: 'ar-SA' });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage(); const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e && e.message || e).slice(0, 300)));
  const cdp = await ctx.newCDPSession(page);
  await page.goto(`${base}/harness-study/harness.html?m=play&q=${q}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 120000 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const t0 = Date.now();
  await page.evaluate(({ ch, beat, wave, dyn }) => {
    const G = window.__harness.G;
    const ov = G.loop.systems.findIndex(s => s.sys === G.dev.overlay); if (ov >= 0) G.loop.systems.splice(ov, 1);
    document.querySelectorAll('body > pre').forEach(e => e.remove());
    if (dyn) G.quality.freeze(false);
    const oR = G.renderer.render.bind(G.renderer); const R = window.__glh.rec;
    G.renderer.render = (s, c) => { const t = performance.now(); oR(s, c); R.lastRender = performance.now() - t; };
    G.state.fastText = false; G.state.autoPlay = true; G.state.autoChoice = { c2_ration: 'child', c4_stranger: true, 'c5_words.r1': 'a', 'c5_words.r2': 'a' };
    if (wave) G.state.raidWave = wave;
    G.state.raidBot = 'fencer';
    // human-like driver (copied from .cache/playtest/driver.cjs, style "player", dialogue tap every 0.6 s)
    const api = window.__hs, bot = api.bot, { sin, cos, hypot } = Math; const S = window.__pt = { skipT: 0, unstick: 0, side: 1, lastP: null, blockT: 0 };
    S.tick = (dt) => {
      const mode = G.state.mode, pl = G.actors.player, o = G.sys.objectives.current;
      if (mode !== 'play') { S.skipT += dt; const tap = mode === 'dialogue' && S.skipT > 0.6; if (tap) S.skipT = 0; G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: tap ? ['skip'] : [] }); return; }
      const req = G.sys.steady.activeRequest, v = G.sys.interact.verb, CU = G.sys.combat && G.sys.combat.ui; let far = false;
      if (o && o.at && !req && !G.sys.combat.active && !(CU && CU.mode)) {
        const at = typeof o.at === 'function' ? o.at() : o.at, q = at && (at.position || at);
        if (q && q.x !== undefined) {
          const atGoal = v && v.kind === 'use' && v.at && hypot(v.at.x - q.x, v.at.z - q.z) < 1.5; const d = hypot(q.x - pl.pos.x, q.z - pl.pos.z);
          if (d > 2.4 && !(v && v.progress > 0) && !atGoal) { far = true;
            if (S.unstick > 0) { S.unstick -= dt; const cy = G.actors.cam.yaw || 0, a = Math.atan2(q.x - pl.pos.x, q.z - pl.pos.z) + S.side * 1.25 - cy; G.input.feed({ move: { x: -sin(a), y: cos(a) }, hold: [] }); }
            else if (pl.mounted) { let a = Math.atan2(q.x - pl.pos.x, q.z - pl.pos.z) - pl.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); G.input.feed({ move: { x: Math.max(-1, Math.min(1, -a * 2.2)), y: Math.abs(a) < 1.6 ? (d > 6 ? 1 : 0.6) : 0.3 }, hold: [] }); }
            else bot.steer(q, d > 6 ? 1 : 0.6); } } }
      if (!far) bot.tick(dt);
      const p = [pl.pos.x, pl.pos.z];
      if (S.lastP) { const moved = hypot(p[0] - S.lastP[0], p[1] - S.lastP[1]); const pushing = (G.input.moveMag || 0) > 0.45;
        if (pushing && moved < 0.002 && pl.mode !== 'scripted' && G.state.mode === 'play' && !G.sys.combat.active) { S.blockT += dt; if (S.blockT > 1.5 && !(S.unstick > 0)) { S.unstick = 1.4; S.side = -S.side; S.blockT = 0; } } else S.blockT = 0; }
      S.lastP = p;
    };
    G.loop.add({ update: dt => S.tick(dt) }, 1);
    window.__glh.loadStart = performance.now();
    G.sys.director.startChapter(ch, beat);
  }, { ch, beat, wave, dyn });
  if (prOverride) await page.evaluate(pr => { const G = window.__harness.G; G.quality.freeze(true); G.quality.applyPixelRatio = () => {}; G.renderer.setPixelRatio(pr); }, prOverride);
  // wait for the level (loading screen hidden, mode not loading)
  await page.waitForFunction(() => { const G = window.__harness.G; return G.state.mode !== 'loading' && G.state.mode !== 'boot' && G.state.beat; }, null, { timeout: 300000, polling: 200 });
  const loadInfo = await page.evaluate(() => { const H = window.__glh; return { loadMs: performance.now() - H.loadStart, linksAtLoad: H.links, statusMsAtLoad: H.statusMs, texBytesAtLoad: H.texBytes, texUploadsAtLoad: H.texUploads, beat0: window.__harness.G.state.beat }; });
  if (trace) await cdp.send('Tracing.start', { categories: 'devtools.timeline,v8,disabled-by-default-v8.gc,blink.user_timing', transferMode: 'ReturnAsStream' });
  const heap0 = await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : 0);
  await page.evaluate(() => { const H = window.__glh; H.rec.on = true; H.rec.n = 0; H.links0 = H.links; H.statusMs0 = H.statusMs; H.tex0 = H.texBytes; H.recStart = performance.now(); H.beatStart = window.__harness.G.state.beat; });
  const tEnd = Date.now() + (mode === 'step' ? 0 : sec * 1000);
  let endReason = 'time';
  if (mode === 'step') {
    // fixed dt = 1/60 ticks; each tick timed on the main thread (update + render submission + script microtasks), then gl.finish()
    // OUTSIDE the timed window so the software GPU never back-pressures the measured CPU work.
    endReason = await page.evaluate(async ({ ticks, untilNext }) => {
      const G = window.__harness.G, H = window.__glh, R = H.rec, gl = G.renderer.getContext(); G.loop.stop(); R.on = false; R.n = 0;
      if (window.__THREE) { const rt = new window.__THREE.WebGLRenderTarget(96, 44, { depthBuffer: true }); G.renderer.setRenderTarget(rt); }   // off-canvas: no present/swap sync with the software compositor
      const b0 = G.state.beat; let reason = 'ticks';
      for (let i = 0; i < ticks; i++) {
        const s = performance.now(); R.lastRender = 0;
        G.loop.tick(1 / 60);
        for (let k = 0; k < 10; k++) await null;
        const e = performance.now();
        if (R.n < 30000) { const j = R.n++; R.ts[j] = s; R.cb[j] = e - s; R.rd[j] = R.lastRender; const inf = G.renderer.info.render; R.calls[j] = inf.calls; R.tris[j] = inf.triangles; R.pr[j] = G.renderer.getPixelRatio();
          let b = R.beats.indexOf(G.state.beat); if (b < 0) { R.beats.push(G.state.beat); b = R.beats.length - 1; } R.beat[j] = b; const m = R.modes.indexOf(G.state.mode); R.mode[j] = m < 0 ? 0 : m; }
        gl.finish();
        if (i % 30 === 29) await new Promise(r => setTimeout(r, 0));
        if (untilNext && G.state.beat !== b0) { reason = 'beat:' + G.state.beat; break; }
        if (G.state.mode === 'end') { reason = 'end'; break; }
      }
      return reason;
    }, { ticks: Math.round(sec * 60), untilNext });
  }
  while (Date.now() < tEnd) {
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => ({ beat: window.__harness.G.state.beat, start: window.__glh.beatStart, mode: window.__harness.G.state.mode }));
    if (untilNext && st.beat !== st.start) { endReason = 'beat:' + st.beat; break; }
    if (st.mode === 'end') { endReason = 'end'; break; }
  }
  const res = await page.evaluate(() => {
    const H = window.__glh, R = H.rec, G = window.__harness.G; R.on = false; const n = R.n;
    const iv = [], cb = [], rd = [], calls = [], tris = [], pr = [], beat = [], mode = [];
    for (let i = 0; i < n; i++) { if (i) iv.push(R.ts[i] - R.ts[i - 1]); cb.push(R.cb[i]); rd.push(R.rd[i]); calls.push(R.calls[i]); tris.push(R.tris[i]); pr.push(R.pr[i]); beat.push(R.beats[R.beat[i]]); mode.push(R.modes[R.mode[i]]); }
    const links = H.linkLog.filter(t => t >= H.recStart);
    const status = (H.statusLog || []).filter(s => s[0] >= H.recStart);
    return { n, iv, cb, rd, calls, tris, pr, beat, mode, linksDuring: links.length, linkTimes: links.map(t => +(t - H.recStart).toFixed(0)), statusDuring: status.map(s => [+(s[0] - H.recStart).toFixed(0), +s[1].toFixed(1)]),
      texBytesDuring: H.texBytes - H.tex0, programs: G.renderer.info.programs ? G.renderer.info.programs.length : null, textures: G.renderer.info.memory.textures, geometries: G.renderer.info.memory.geometries,
      canvas: [G.renderer.domElement.width, G.renderer.domElement.height], tier: G.quality.tier, scale: G.quality.scale, heap: performance.memory ? performance.memory.usedJSHeapSize : 0, wallMs: performance.now() - H.recStart, simNow: G.time.now };
  });
  let traceFile = null;
  if (trace) {
    const done = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); const { stream } = await done;
    let data = ''; for (;;) { const c = await cdp.send('IO.read', { handle: stream }); data += c.data; if (c.eof) break; } await cdp.send('IO.close', { handle: stream });
    fs.writeFileSync(trace, data); traceFile = trace;
  }
  const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))].toFixed(1); };
  const play = mode === 'step' ? [] : res.iv.filter((v, i) => res.mode[i + 1] !== 'loading');
  const sum = {
    args: { ch, beat, wave, cpu, dpr, q, sec, dyn, pr: prOverride, mode }, load: loadInfo, endReason, frames: res.n, wallMs: Math.round(res.wallMs), simSec: +res.simNow.toFixed(1),
    interval: mode === 'step' ? 'n/a (stepped)' : { p50: pct(play, 50), p95: pct(play, 95), p99: pct(play, 99), max: pct(play, 100), over33: play.filter(v => v > 33.4).length, over50: play.filter(v => v > 50).length, fps: +(1000 * play.length / play.reduce((a, b) => a + b, 0)).toFixed(1) },
    cbMs: { p50: pct(res.cb, 50), p95: pct(res.cb, 95), p99: pct(res.cb, 99), max: pct(res.cb, 100), over16: res.cb.filter(v => v > 16.7).length, over33: res.cb.filter(v => v > 33.4).length, over50: res.cb.filter(v => v > 50).length },
    renderMs: { p50: pct(res.rd, 50), p95: pct(res.rd, 95), p99: pct(res.rd, 99), max: pct(res.rd, 100) },
    calls: { p50: pct(res.calls, 50), max: Math.max(...res.calls) }, tris: { p50: pct(res.tris, 50), max: Math.max(...res.tris) },
    pixelRatio: { min: Math.min(...res.pr), max: Math.max(...res.pr), last: res.pr[res.pr.length - 1] }, canvas: res.canvas, tier: res.tier, scale: res.scale,
    programs: res.programs, textures: res.textures, geometries: res.geometries, linksDuringPlay: res.linksDuring, linkTimes: res.linkTimes.slice(0, 40), statusDuring: res.statusDuring.slice(0, 40), texBytesDuring: res.texBytesDuring,
    heapMB: [+(heap0 / 1048576).toFixed(1), +(res.heap / 1048576).toFixed(1)], beats: [...new Set(res.beat)], traceFile, errors: errors.slice(0, 5),
  };
  // worst frames context
  const idx = res.cb.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 8);
  sum.worstCb = idx.map(([v, i]) => ({ ms: +v.toFixed(1), render: +res.rd[i].toFixed(1), beat: res.beat[i], mode: res.mode[i], tAt: Math.round(res.iv.slice(0, i).reduce((a, b) => a + b, 0)) }));
  if (out) fs.writeFileSync(out, JSON.stringify({ sum, raw: { iv: res.iv, cb: res.cb, rd: res.rd, calls: res.calls, tris: res.tris, pr: res.pr, beat: res.beat, mode: res.mode } }));
  console.log(JSON.stringify(sum));
  await browser.close(); server.close();
})().catch(e => { console.error('frames error', e); process.exit(1); });
