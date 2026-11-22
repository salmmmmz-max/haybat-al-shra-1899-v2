#!/usr/bin/env node
/**
 * Overdraw + context-loss probe (study, read-only, EMULATION; private harness build in /home/user/lw/study_perf, tag "study").
 *   node od.cjs --ch 2 --beat c2_storm --sim 30 [--wave 3] [--shot out.png] [--ctxloss]
 * 1) loads the chapter normally, 2) fast-forwards `sim` seconds of fixed-dt ticks without drawing (the human-like driver plays),
 * 3) draws ONE frame at the medium-tier resolution with every material forced to write 1/32 additively (depth state, draw order
 * and discards unchanged) → shaded fragment layers per pixel; then again with opaque materials depth-only → blended layers.
 * --ctxloss: afterwards loses and restores the WebGL context (WEBGL_lose_context) and checks the game draws again.
 */
const fs = require('fs'); const path = require('path');
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const A = process.argv.slice(2); const arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; }; const flag = k => A.includes('--' + k);
const ch = +arg('ch', 2), beat = arg('beat', null), wave = +arg('wave', 0), sim = +arg('sim', 20), shot = arg('shot', null), ctxloss = flag('ctxloss');
const GAME = '/home/user/lw/study_perf/game';
(async () => {
  const { createServer } = await import(path.join(GAME, 'tools/serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'ar-SA',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' });
  const page = await ctx.newPage(); const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', e => errors.push('pageerror: ' + String(e.message).slice(0, 200)));
  await page.goto(`${base}/harness-study/harness.html?m=play&q=medium`); await page.waitForFunction('window.__harness && window.__harness.ready', null, { timeout: 120000 });
  await page.evaluate(({ ch, beat, wave }) => {
    const G = window.__harness.G; const ov = G.loop.systems.findIndex(s => s.sys === G.dev.overlay); if (ov >= 0) G.loop.systems.splice(ov, 1); document.querySelectorAll('body > pre').forEach(e => e.remove());
    G.state.fastText = false; G.state.autoPlay = true; G.state.autoChoice = { c2_ration: 'child', c4_stranger: true }; if (wave) G.state.raidWave = wave; G.state.raidBot = 'fencer';
    const bot = window.__hs.bot, { hypot } = Math; let skipT = 0;
    G.loop.add({ update(dt) { const o = G.sys.objectives.current, pl = G.actors.player;
      if (G.state.mode !== 'play') { skipT += dt; const tap = G.state.mode === 'dialogue' && skipT > 0.6; if (tap) skipT = 0; G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: tap ? ['skip'] : [] }); return; }
      if (o && o.at && !G.sys.combat.active && !G.sys.steady.activeRequest) { const at = typeof o.at === 'function' ? o.at() : o.at, q = at && (at.position || at); if (q && q.x !== undefined && hypot(q.x - pl.pos.x, q.z - pl.pos.z) > 2.4) { bot.steer(q, 1); return; } }
      bot.tick(dt); } }, 1);
    G.sys.director.startChapter(ch, beat);
  }, { ch, beat, wave });
  await page.waitForFunction(() => { const G = window.__harness.G; return G.state.mode !== 'loading' && G.state.beat; }, null, { timeout: 300000, polling: 200 });
  const st = await page.evaluate(async sim => { const G = window.__harness.G; G.loop.stop(); G.loop.render = false;
    for (let i = 0; i < sim * 60; i++) { G.loop.tick(1 / 60); for (let k = 0; k < 6; k++) await null; if (i % 120 === 119) await new Promise(r => setTimeout(r, 0)); }
    G.loop.render = true; G.loop.tick(1 / 60); const w = G.world.weather; return { beat: G.state.beat, mode: G.state.mode, sim: +G.time.now.toFixed(1), calls: G.renderer.info.render.calls, tris: G.renderer.info.render.triangles, vis: w.visibility, gust: w.gusting, combat: !!(G.sys.combat && G.sys.combat.active) }; }, sim);
  if (shot) await page.screenshot({ path: shot, timeout: 240000 });
  const od = await page.evaluate(() => {
    const T = window.__THREE, G = window.__harness.G, r = G.renderer, gl = r.getContext();
    const mats = new Map(); G.scene.traverse(o => { if (!o.visible) return; const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; for (const m of ms) if (!mats.has(m)) mats.set(m, o); });
    let n = 0;
    for (const m of mats.keys()) { const prev = m.onBeforeCompile; const id = 'od' + (n++);
      m.onBeforeCompile = function (sh, rr) { if (prev) prev.call(this, sh, rr); const fs = sh.fragmentShader, i = fs.lastIndexOf('}'); sh.fragmentShader = fs.slice(0, i) + '\n#ifdef OD_BLENDONLY\n#endif\n gl_FragColor = vec4(vec3(1.0/32.0), 1.0);\n}'; };
      m.customProgramCacheKey = () => id; m.blending = T.CustomBlending; m.blendSrc = T.OneFactor; m.blendDst = T.OneFactor; m.blendEquation = T.AddEquation; m.needsUpdate = true; }
    const bg = G.scene.background; G.scene.background = null; r.setClearColor(0x000000, 1);
    const read = () => { r.render(G.scene, G.camera); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, buf = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      const hist = new Array(33).fill(0); let sum = 0; for (let i = 0; i < w * h; i++) { const l = Math.min(32, Math.round(buf[i * 4] * 32 / 255)); hist[l]++; sum += l; }
      const tot = w * h; let acc = 0, p50 = 0, p95 = 0; for (let l = 0; l <= 32; l++) { acc += hist[l]; if (!p50 && acc >= tot * 0.5) p50 = l; if (!p95 && acc >= tot * 0.95) { p95 = l; break; } }
      return { w, h, mean: +(sum / tot).toFixed(2), p50, p95, maxLayer: hist.reduce((m, c, l) => (c ? l : m), 0), ge3: +(hist.slice(3).reduce((a, b) => a + b, 0) / tot).toFixed(3), ge5: +(hist.slice(5).reduce((a, b) => a + b, 0) / tot).toFixed(3), calls: r.info.render.calls }; };
    const all = read();
    for (const m of mats.keys()) if (!m.transparent) m.colorWrite = false;   // opaque: depth only
    const blended = read();
    G.scene.background = bg;
    return { materials: mats.size, all, blended };
  });
  let ctxRes = null;
  if (ctxloss) {
    ctxRes = await page.evaluate(async () => {
      const G = window.__harness.G, gl = G.renderer.getContext(), ext = gl.getExtension('WEBGL_lose_context'); const ev = [];
      G.events.on('gl:lost', () => ev.push('gl:lost')); G.events.on('gl:restored', () => ev.push('gl:restored'));
      G.loop.start(); await new Promise(r => setTimeout(r, 1500)); const before = G.renderer.info.render.calls; const f0 = G.time.frame;
      ext.loseContext(); await new Promise(r => setTimeout(r, 1500)); const lostFrames = G.time.frame - f0; const running = G.loop.running;
      ext.restoreContext(); await new Promise(r => setTimeout(r, 6000));
      return { ev, before, framesWhileLost: lostFrames, loopRunningWhileLost: running, framesAfter: G.time.frame - f0 - lostFrames, callsAfter: G.renderer.info.render.calls, isLost: gl.isContextLost(), programs: G.renderer.info.programs.length, mode: G.state.mode };
    });
  }
  console.log(JSON.stringify({ args: { ch, beat, wave, sim }, state: st, overdraw: od, ctxloss: ctxRes, errors: errors.slice(0, 6) }));
  await browser.close(); server.close();
})().catch(e => { console.error('od error', e); process.exit(1); });
