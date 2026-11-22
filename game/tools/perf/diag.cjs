const path = require('path'); const { chromium } = require('/opt/node-tools/node_modules/playwright');
(async () => {
  const { createServer } = await import('/home/user/lw/study_perf/game/tools/serve.mjs');
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' });
  const page = await ctx.newPage();
  await page.goto(`${base}/harness-study/harness.html?m=play&q=medium`); await page.waitForFunction('window.__harness && window.__harness.ready');
  await page.evaluate(() => { const G = __harness.G; G.state.raidWave = 3; G.state.raidBot = 'fencer'; G.sys.director.startChapter(7, 'r_wadi'); });
  await page.waitForFunction(() => { const G = __harness.G; return G.state.mode !== 'loading' && G.state.beat; }, null, { timeout: 120000 });
  const r = await page.evaluate(async () => {
    const G = __harness.G, gl = G.renderer.getContext(); G.loop.stop(); G.renderer.setPixelRatio(0.1);
    const P = WebGL2RenderingContext.prototype, T = {}; const names = Object.getOwnPropertyNames(P).filter(n => { try { return typeof P[n] === 'function'; } catch { return false; } });
    for (const n of names) { const o = P[n]; P[n] = function () { const s = performance.now(); const r = o.apply(this, arguments); const d = performance.now() - s; const t = T[n] || (T[n] = [0, 0, 0]); t[0]++; t[1] += d; if (d > t[2]) t[2] = d; return r; }; }
    const fin = []; const ticks = [];
    for (let i = 0; i < 120; i++) { const s = performance.now(); G.loop.tick(1 / 60); const e = performance.now(); gl.finish(); const f = performance.now(); ticks.push(e - s); fin.push(f - e); await new Promise(r => setTimeout(r, 0)); }
    for (const n of names) P[n] = Object.getPrototypeOf(P)[n] || P[n];
    const top = Object.entries(T).sort((a, b) => b[1][1] - a[1][1]).slice(0, 10).map(([n, [c, sum, mx]]) => `${n} n=${c} total=${sum.toFixed(0)}ms max=${mx.toFixed(0)}`);
    const med = a => [...a].sort((x, y) => x - y)[a.length >> 1];
    return { tickMed: med(ticks), finMed: med(fin), tickMax: Math.max(...ticks), finMax: Math.max(...fin), top };
  });
  console.log(JSON.stringify(r, null, 1)); await browser.close(); server.close();
})();
