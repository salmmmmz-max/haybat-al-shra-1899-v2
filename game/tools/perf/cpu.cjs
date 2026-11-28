#!/usr/bin/env node
/**
 * CPU-per-frame probe (study, read-only, EMULATION). Dev harness build of this workspace (tools/perf/_ws.cjs: --ws, --tag),
 * headless Chromium + SwiftShader, mobile emulation (844x390, DPR, touch, Android UA). After the chapter has loaded the normal
 * way (real RAF loop, compileAsync warm-up), the RAF loop is stopped and the game is ticked at a FIXED dt = 1/60 s, one tick per
 * macrotask (setTimeout 0), rendering every tick, while a CDP trace records each task's THREAD CPU time (tdur). Thread time
 * excludes waits on the software GPU and time the OS gives to other processes (this machine is shared), so it is the clean
 * main-thread CPU cost of one frame on this Xeon core. A V8 CPU profile (optional) splits it by function.
 *   node cpu.cjs --ch 7 --beat r_wadi [--wave 3] --sec 20 [--dpr 2] [--q medium] [--prof prof.json] --out res.json
 */
const fs = require('fs'); const path = require('path');
const W = require('./_ws.cjs'); const { chromium } = W.playwright();
const A = process.argv.slice(2); const arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; }; const flag = k => A.includes('--' + k);
const ch = +arg('ch', 7), beat = arg('beat', null), wave = +arg('wave', 0), dpr = +arg('dpr', 2), q = arg('q', 'medium'), sec = +arg('sec', 20);
const sysProf = flag('sys'); // p4_stable: per-system / event / render / post-tick (microtask) split of the slowest ticks
const stopAtPlay = flag('stopAtPlay');   // p5_smooth S6: stop the rAF loop on the tick the chapter leaves 'loading' (tick 0 = the beat's first stepped tick)
const noRender = flag('norender'), prof = arg('prof', null), heapProf = arg('heapprof', null), out = arg('out', null), untilNext = flag('untilNext'), pre = +arg('pre', 0), cpuWall = +arg('cpuwall', 0);
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const GAME = W.GAME;
const INIT = `(() => { const H = window.__glh = { links: 0, linkLog: [], tex: 0 }; const P = WebGL2RenderingContext.prototype;
  const oL = P.linkProgram; P.linkProgram = function (p) { H.links++; H.linkLog.push(performance.now()); return oL.call(this, p); };
  const oT = P.texStorage2D; P.texStorage2D = function (t, lv, f, w, h) { let b = 0; for (let i = 0; i < lv; i++) { b += Math.max(1, w >> i) * Math.max(1, h >> i) * 4; } H.tex += b; return oT.apply(this, arguments); }; })();`;

(async () => {
  const { createServer } = await import(path.join(GAME, 'tools/serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', ...(process.env.HS_JSFLAGS ? ['--js-flags=' + process.env.HS_JSFLAGS] : [])] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: dpr, hasTouch: true, isMobile: true, userAgent: UA, locale: 'ar-SA' });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage(); const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e && e.message || e).slice(0, 300)));
  const cdp = await ctx.newCDPSession(page);
  await page.goto(`${base}/${W.HARNESS}/harness.html?m=play&q=${q}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 120000 });
  await page.evaluate(({ ch, beat, wave, stopAtPlay }) => {
    const G = window.__harness.G;
    const ov = G.loop.systems.findIndex(s => s.sys === G.dev.overlay); if (ov >= 0) G.loop.systems.splice(ov, 1);
    document.querySelectorAll('body > pre').forEach(e => e.remove());
    G.state.fastText = false; G.state.autoPlay = true; G.state.autoChoice = { c2_ration: 'child', c4_stranger: true, 'c5_words.r1': 'a', 'c5_words.r2': 'a' };
    if (wave) G.state.raidWave = wave; G.state.raidBot = 'fencer';
    const R = window.__rec = { rd: 0 }; const oR = G.renderer.render.bind(G.renderer);
    G.renderer.render = (s, c) => { const t = performance.now(); oR(s, c); R.rd = performance.now() - t; };
    const api = window.__hs, bot = api.bot, { sin, cos, hypot } = Math; const S = window.__pt = { skipT: 0, unstick: 0, side: 1, lastP: null, blockT: 0 };
    S.tick = (dt) => {   // human-like driver, adapted from .cache/playtest/driver.cjs (style "player", dialogue tap every 0.6 s)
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
    if (stopAtPlay) { const off = G.events.on('state:mode', e => { if (e && e.mode !== 'loading' && e.mode !== 'boot') { G.loop.stop(); window.__stoppedAt = { frame: G.time.frame, mode: e.mode, beat: G.state.beat }; off(); } }); }
    G.sys.director.startChapter(ch, beat);
  }, { ch, beat, wave, stopAtPlay });
  if (sysProf) await page.evaluate(() => {   // p4_stable: wraps every system's update/lateUpdate, the scopes (beat scripts), events and render
    const G = window.__harness.G, T = window.__sysT = {}, add = (k, t) => { T[k] = (T[k] || 0) + performance.now() - t; };
    const nameOf = sys => { for (const grp of ['actors', 'sys', 'world']) for (const k in G[grp]) if (G[grp][k] === sys) return k; return sys === G.audio ? 'audio' : sys === G.ui ? 'ui' : sys === G.lod ? 'lod' : 'other'; };
    for (const e of G.loop.systems) { const sys = e.sys, n = nameOf(sys); for (const f of ['update', 'lateUpdate']) if (sys[f]) { const o = sys[f]; sys[f] = function (dt) { const t = performance.now(); try { return o.call(this, dt); } finally { add(n + '.' + f, t); } }; } }
    const wrapScope = (sc, n) => { if (!sc || sc.__w) return sc; const o = sc.update; sc.update = function (dt) { const t = performance.now(); try { return o.call(this, dt); } finally { add(n, t); } }; sc.__w = 1; return sc; };
    for (const k of ['scope', 'levelScope']) { let v = wrapScope(G[k], k); Object.defineProperty(G, k, { get: () => v, set: x => { v = wrapScope(x, k); }, configurable: true }); }
    wrapScope(G.rootScope, 'rootScope');
    const oE = G.events.emit; G.events.emit = (n, p) => { const t = performance.now(); oE(n, p); const d = performance.now() - t; if (d > 0.2) T['ev:' + n] = (T['ev:' + n] || 0) + d; };
  });
  await page.waitForFunction(() => { const G = window.__harness.G; return G.state.mode !== 'loading' && G.state.mode !== 'boot' && G.state.beat; }, null, { timeout: 300000, polling: 200 });
  const load = await page.evaluate(() => { const H = window.__glh, G = window.__harness.G; return { loadMs: Math.round(performance.now() - H.loadStart), links: H.links, texMB: +(H.tex / 1048576).toFixed(1), programs: G.renderer.info.programs.length, programNames: G.renderer.info.programs.map(p => p.name), beat: G.state.beat, canvas: [G.renderer.domElement.width, G.renderer.domElement.height], pr: G.renderer.getPixelRatio() }; });
  // optional: let the RAF loop run `pre` wall seconds first (e.g. to reach a later moment), then switch to stepping
  if (pre) await page.waitForTimeout(pre * 1000);
  await page.evaluate(() => { const G = window.__harness.G; G.loop.stop(); G.renderer.setPixelRatio(0.1); });   // tiny canvas: less software-GPU load on the shared cores (CPU work unchanged)
  if (cpuWall) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuWall });
  await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,v8,disabled-by-default-v8.gc', transferMode: 'ReturnAsStream' });
  if (prof) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
  if (heapProf) { await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }); }
  const heap0 = await page.evaluate(() => performance.memory.usedJSHeapSize);
  const res = await page.evaluate(({ ticks, untilNext, noRender }) => new Promise(done => {
    const G = window.__harness.G; if (noRender) G.loop.render = false; const _u = 0, H = window.__glh, R = window.__rec; const b0 = G.state.beat; const t0 = performance.now(), links0 = H.links, tex0 = H.tex;
    const rows = []; let i = 0; const evs = [];
    for (const n of ['beat:start','pace','combat:start','combat:end','rifle:fire','raider:fire','wolf:lunge','wolf:telegraph','weather:gust','combat:hit','shot:impact']) G.events.on(n, e => { if (evs.length < 400) evs.push([i, n, e && (e.kind ? e.kind + ':' + e.id : (e.beat || e.id || ''))]); });
    const ST = window.__sysT, sysAll = []; let lastEnd = 0, prev = null;
    function __perfTick() {
      if (prev) { prev.post = +(performance.now() - lastEnd).toFixed(1); if (prev.ms > 3 || prev.post > 3) sysAll.push(prev); prev = null; }
      if (ST) for (const k in ST) delete ST[k];
      const s = performance.now(); G.loop.tick(1 / 60); const e = performance.now(); lastEnd = e;
      if (ST) prev = { i, ms: +(e - s).toFixed(1), top: e - s > 3 ? Object.entries(ST).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => k + ' ' + v.toFixed(1)) : [] };
      if (ST && G.renderer.info.programs.length > (window.__np || 0)) {   // which objects use a program linked this tick
        const np = window.__np || 0, progs = new Set(G.renderer.info.programs.slice(np)), users = [];
        G.scene.traverse(o => { const m = o.material; if (!m || Array.isArray(m)) return; const pr = G.renderer.properties.get(m).currentProgram; if (pr && progs.has(pr)) { const ch = []; for (let q = o; q && ch.length < 4; q = q.parent) ch.push(q.name || q.type); users.push(m.type + ':' + (m.name || '') + ' ' + ch.join('<')); } });
        if (prev) { prev.newProgUsers = users.slice(0, 6); if (prev.ms <= 3) prev.ms = 3.01; }
      }
      if (ST) window.__np = G.renderer.info.programs.length;
      const inf = G.renderer.info.render; rows.push([+(e - s).toFixed(2), +R.rd.toFixed(2), inf.calls, inf.triangles, G.state.beat, G.state.mode, G.sys.combat && G.sys.combat.active ? 1 : 0, +((H.tex - tex0) / 1048576).toFixed(2), H.links - links0]);
      i++;
      const stop = i >= ticks || (untilNext && G.state.beat !== b0) || G.state.mode === 'end';
      if (stop) done({ sysTop: ST ? sysAll : null, rows, evs, wallMs: performance.now() - t0, linkTimes: H.linkLog.filter(t => t >= t0).map(t => Math.round((t - t0))), texDuringMB: +((H.tex - tex0) / 1048576).toFixed(2), programs: G.renderer.info.programs.length, programNamesEnd: G.renderer.info.programs.map(p => p.name), textures: G.renderer.info.memory.textures, geometries: G.renderer.info.memory.geometries, sim: +G.time.now.toFixed(1), heap: performance.memory.usedJSHeapSize });
      else setTimeout(__perfTick, 0);
    }
    setTimeout(__perfTick, 0);
  }), { ticks: Math.round(sec * 60), untilNext, noRender });
  let profile = null;
  if (heapProf) { const hp = (await cdp.send('HeapProfiler.stopSampling')).profile; fs.writeFileSync(heapProf, JSON.stringify(hp)); }
  if (prof) { profile = (await cdp.send('Profiler.stop')).profile; fs.writeFileSync(prof, JSON.stringify(profile)); }
  const doneP = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); const { stream } = await doneP;
  const chunks = []; for (;;) { const c = await cdp.send('IO.read', { handle: stream }); chunks.push(c.base64Encoded ? Buffer.from(c.data, 'base64').toString() : c.data); if (c.eof) break; } await cdp.send('IO.close', { handle: stream });
  const tr = JSON.parse(chunks.join('')); const ev = tr.traceEvents || tr;
  // main thread = the thread of our FunctionCall events named __perfTick
  const calls = ev.filter(e => e.name === 'FunctionCall' && e.args && e.args.data && e.args.data.functionName === '__perfTick');
  const tid = calls.length ? calls[0].tid : null, pid = calls.length ? calls[0].pid : null;
  const main = ev.filter(e => e.tid === tid && e.pid === pid && e.ph === 'X');
  const tasks = main.filter(e => e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask').sort((a, b) => a.ts - b.ts);
  const tickCpu = [];
  for (const c of calls) { const t = tasks.find(k => k.ts <= c.ts && k.ts + k.dur >= c.ts + c.dur); tickCpu.push(t ? (t.tdur || t.dur) / 1000 : (c.tdur || c.dur) / 1000); }
  const tickWallTask = calls.map(c => { const t = tasks.find(k => k.ts <= c.ts && k.ts + k.dur >= c.ts + c.dur); return t ? t.dur / 1000 : c.dur / 1000; });
  const gcNames = new Set(['MinorGC', 'MajorGC', 'V8.GC_SCAVENGER', 'V8.GC_MARK_COMPACTOR', 'V8.GCScavenger', 'V8.GCFinalizeMC', 'V8.GCIncrementalMarking', 'V8.GCCompactor', 'V8.GC_MC_INCREMENTAL', 'V8.GC_MINOR_MARK_SWEEPER']);
  const gc = main.filter(e => e.name === 'MinorGC' || e.name === 'MajorGC').map(e => ({ n: e.name, ms: +(e.dur / 1000).toFixed(2), cpu: +((e.tdur || e.dur) / 1000).toFixed(2), freed: e.args && e.args.usedHeapSizeBefore ? Math.round((e.args.usedHeapSizeBefore - e.args.usedHeapSizeAfter) / 1024) : null }));
  const gcAny = main.filter(e => gcNames.has(e.name));
  const byName = {}; for (const e of main) { if (e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask') continue; const k = e.name; const b = byName[k] || (byName[k] = [0, 0]); b[0]++; b[1] += (e.tdur || e.dur) / 1000; }
  const render = ['UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'Layerize', 'UpdateLayer', 'Commit', 'BeginMainFrame', 'HitTest', 'ParseHTML', 'RecalculateStyles'];
  const renderPhase = Object.fromEntries(render.filter(k => byName[k]).map(k => [k, { n: byName[k][0], ms: +byName[k][1].toFixed(1) }]));
  const topNames = Object.entries(byName).sort((a, b) => b[1][1] - a[1][1]).slice(0, 14).map(([k, v]) => [k, v[0], +v[1].toFixed(1)]);
  const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))].toFixed(2); };
  const rows = res.rows.slice(0, -1); const play = rows.map((r, i) => [r, tickCpu[i]]).filter(([r, c]) => c !== undefined);
  const cpu = play.map(x => x[1]);
  const stat = a => ({ p50: pct(a, 50), p95: pct(a, 95), p99: pct(a, 99), max: pct(a, 100), mean: a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : null });
  const over = (a, k, lim) => a.filter(v => v * k > lim).length;
  const sum = {
    args: { ch, beat, wave, dpr, q, sec, cpuWall, noRender }, load, ticks: rows.length, matched: calls.length, sim: res.sim, wallMs: Math.round(res.wallMs),
    cpuMs: stat(cpu), cpuMsNoStall: stat(play.filter(([r]) => r[0] < 200).map(x => x[1])), stallTicks: play.filter(([r]) => r[0] >= 200).length,                                                        // thread CPU per tick (this Xeon, unthrottled)
    x4: { p50: +(pct(cpu, 50) * 4).toFixed(1), p95: +(pct(cpu, 95) * 4).toFixed(1), p99: +(pct(cpu, 99) * 4).toFixed(1), over16: over(cpu, 4, 16.7), over33: over(cpu, 4, 33.4), over50: over(cpu, 4, 50) },
    x6: { p50: +(pct(cpu, 50) * 6).toFixed(1), p95: +(pct(cpu, 95) * 6).toFixed(1), p99: +(pct(cpu, 99) * 6).toFixed(1), over16: over(cpu, 6, 16.7), over33: over(cpu, 6, 33.4), over50: over(cpu, 6, 50) },
    wallTickMs: stat(rows.map(r => r[0])), renderWallMs: stat(rows.map(r => r[1])), taskWallMs: stat(tickWallTask),
    calls: { p50: pct(rows.map(r => r[2]), 50), max: Math.max(...rows.map(r => r[2])) }, tris: { p50: pct(rows.map(r => r[3]), 50), max: Math.max(...rows.map(r => r[3])) },
    beats: [...new Set(rows.map(r => r[4]))], modes: [...new Set(rows.map(r => r[5]))], combatTicks: rows.filter(r => r[6]).length, combatCpu: stat(play.filter(([r]) => r[6]).map(x => x[1])),
    programs: res.programs, newPrograms: (() => { const a = [...load.programNames]; return res.programNamesEnd.filter(n => { const i = a.indexOf(n); if (i >= 0) { a.splice(i, 1); return false; } return true; }); })(), textures: res.textures, geometries: res.geometries, linksDuringPlay: res.linkTimes.length, linkTimes: res.linkTimes.slice(0, 30), texDuringMB: res.texDuringMB, texUploadTicks: rows.map((r, i) => [i, r[7], r[4]]).filter((x, i, a) => i > 0 && x[1] !== a[i - 1][1]).slice(0, 20), linkTicks: rows.map((r, i) => [i, r[8], r[4]]).filter((x, i, a) => i > 0 && x[1] !== a[i - 1][1]).slice(0, 20),
    gc: { minor: gc.filter(g => g.n === 'MinorGC').length, major: gc.filter(g => g.n === 'MajorGC').length, maxMs: gc.length ? Math.max(...gc.map(g => g.ms)) : 0, maxCpuMs: gc.length ? Math.max(...gc.map(g => g.cpu)) : 0, majorCpuMs: gc.filter(g => g.n === 'MajorGC').map(g => g.cpu), minorP95CpuMs: (() => { const a = gc.filter(g => g.n === 'MinorGC').map(g => g.cpu).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length * 0.95)] : 0; })(), totalMs: +gc.reduce((a, g) => a + g.ms, 0).toFixed(1), anyV8GcEvents: gcAny.length, freedKB: gc.reduce((a, g) => a + (g.freed || 0), 0) },
    renderPhase, topNames, heapMB: [+(heap0 / 1048576).toFixed(1), +(res.heap / 1048576).toFixed(1)], errors: errors.slice(0, 5), events: res.evs.slice(0, 60),
  };
  const worst = play.map(([r, c], i) => [c, i, r]).sort((a, b) => b[0] - a[0]).slice(0, 6);
  sum.worst = worst.map(([c, i, r]) => ({ i, cpu: +c.toFixed(1), wall: r[0], render: r[1], calls: r[2], beat: r[4], mode: r[5] }));
  if (res.sysTop) sum.newProgTicks = res.sysTop.filter(x => x.newProgUsers).slice(0, 10);
  if (res.sysTop) sum.sysWorst = worst.map(([c, i]) => ({ i, cpu: +c.toFixed(1), ...(res.sysTop.find(x => x.i === i) || {}) }));
  if (out) fs.writeFileSync(out, JSON.stringify({ sum, rows, tickCpu, gc }));
  console.log(JSON.stringify(sum));
  await browser.close(); server.close();
})().catch(e => { console.error('cpu probe error', e); process.exit(1); });
