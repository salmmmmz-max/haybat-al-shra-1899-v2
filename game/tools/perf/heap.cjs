#!/usr/bin/env node
/**
 * Long-run memory probe (study, read-only, EMULATION). Dev harness build (tools/perf/_ws.cjs), ?m=play&test=1 (fixed-dt ticks,
 * fastText ON so dialogue/cinematics resolve quickly), the autoplay bot runs the WHOLE story in one session (bot.runAll).
 * Audio is unlocked so files decode like in the game. Every few seconds: chapter, beat, JS heap; at each chapter change a forced
 * GC (CDP HeapProfiler.collectGarbage) then the retained heap. Decoded audio (AudioBuffer PCM, float32) and GPU texture/buffer
 * allocations are summed by hooks. p4_stable: pcmLiveMB = decoded PCM the game holds NOW (audio.pcmBytes: released buffers do not count;
 * pcmMB is cumulative), music = 'stream' | 'buffer'; `--music buffer` runs the decoded-buffer mode (?music=buffer).
 */
const fs = require('fs'); const path = require('path');
const W = require('./_ws.cjs'); const { chromium } = W.playwright();
const out = (process.argv[2] && !process.argv[2].startsWith('--')) ? process.argv[2] : require('path').join(W.OUT, 'heap.json'); const GAME = W.GAME;
const INIT = `(() => { const M = window.__mem = { pcm: 0, pcmN: 0, pcmList: [], tex: 0, texN: 0, texDel: 0, buf: 0 };
  const AC = window.AudioContext || window.webkitAudioContext; const oD = AC.prototype.decodeAudioData;
  AC.prototype.decodeAudioData = function (data, ok, bad) { const t0 = performance.now(), enc = data.byteLength; const add = b => { if (b) { const s = b.length * b.numberOfChannels * 4; M.pcm += s; M.pcmN++; M.pcmList.push([Math.round(s / 1048576 * 10) / 10, b.duration.toFixed(1), b.sampleRate, Math.round(performance.now() - t0), Math.round(enc / 1024)]); } return b; };
    const p = oD.call(this, data, b => { add(b); if (ok) ok(b); }, bad); return p; };
  const P = WebGL2RenderingContext.prototype;
  const oT = P.texStorage2D; P.texStorage2D = function (t, lv, f, w, h) { let b = 0; for (let i = 0; i < lv; i++) b += Math.max(1, w >> i) * Math.max(1, h >> i) * 4; M.tex += b; M.texN++; return oT.apply(this, arguments); };
  const oTI = P.texImage2D; P.texImage2D = function () { const a = arguments; if (a.length >= 9 && typeof a[3] === 'number' && typeof a[4] === 'number') { M.tex += a[3] * a[4] * 4; M.texN++; } else if (a.length === 6 && a[5] && a[5].width) { M.tex += a[5].width * a[5].height * 4; M.texN++; } return oTI.apply(this, arguments); };
  const oDel = P.deleteTexture; P.deleteTexture = function (t) { M.texDel++; return oDel.call(this, t); };
  const oBD = P.bufferData; P.bufferData = function (t, d) { if (d && d.byteLength) M.buf += d.byteLength; else if (typeof d === 'number') M.buf += d; return oBD.apply(this, arguments); }; })();`;
(async () => {
  const { createServer } = await import(path.join(GAME, 'tools/serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'ar-SA', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page); const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 200))); page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  const mus = process.argv.includes('--music') ? process.argv[process.argv.indexOf('--music') + 1] : '';
  await page.goto(`${base}/${W.HARNESS}/harness.html?m=play&test=1&q=medium${mus ? '&music=' + mus : ''}`); await page.waitForFunction('window.__hs && window.__harness && window.__harness.ready', null, { timeout: 120000 });
  await page.evaluate(() => { const G = window.__harness.G; G.renderer.setPixelRatio(0.25); G.audio.unlock(); window.__done = false;
    window.__hs.bot.runAll({ choices: { c2_ration: 'child', c4_stranger: true, 'c5_words.r1': 'a', 'c5_words.r2': 'a' } }).then(r => { window.__done = r || true; }, e => { window.__done = { error: String(e) }; }); });
  const samples = []; let lastCh = null; const t0 = Date.now();
  const snap = async (gc) => { if (gc) { await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage'); }
    return page.evaluate(() => { const G = window.__harness.G, M = window.__mem, i = G.renderer.info; return { ch: G.state.chapter, beat: G.state.beat, mode: G.state.mode, heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), totalMB: +(performance.memory.totalJSHeapSize / 1048576).toFixed(1),
      pcmMB: +(M.pcm / 1048576).toFixed(1), pcmN: M.pcmN, pcmLiveMB: G.audio.pcmBytes !== undefined ? +(G.audio.pcmBytes / 1048576).toFixed(1) : null, music: G.audio.musicMode || null, texMB: +(M.tex / 1048576).toFixed(1), texN: M.texN, texDel: M.texDel, bufMB: +(M.buf / 1048576).toFixed(1), gpuTextures: i.memory.textures, gpuGeometries: i.memory.geometries, programs: i.programs.length, sim: +G.time.now.toFixed(0) }; }); };
  for (;;) {
    await page.waitForTimeout(3000);
    const s = await snap(false); s.t = Math.round((Date.now() - t0) / 1000);
    if (s.ch !== lastCh) { const g = await snap(true); g.t = s.t; g.gc = true; samples.push(g); lastCh = s.ch; console.log(JSON.stringify(g)); } else samples.push(s);
    const done = await page.evaluate(() => window.__done);
    if (done || Date.now() - t0 > 40 * 60 * 1000) { const g = await snap(true); g.gc = true; g.final = true; g.t = Math.round((Date.now() - t0) / 1000); samples.push(g); console.log(JSON.stringify(g)); break; }
  }
  const pcmList = await page.evaluate(() => window.__mem.pcmList);
  fs.writeFileSync(out, JSON.stringify({ samples, pcmList, errors, done: await page.evaluate(() => window.__done) }, null, 1));
  console.log('pcm decoded buffers:', JSON.stringify(pcmList)); console.log('errors', errors.slice(0, 5));
  await browser.close(); server.close();
})().catch(e => { console.error('heap error', e); process.exit(1); });
