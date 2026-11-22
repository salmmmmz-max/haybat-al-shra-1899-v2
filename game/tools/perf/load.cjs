#!/usr/bin/env node
/**
 * Load-time probe (study, read-only, EMULATION) for the PRODUCTION build in /home/user/lw/study_perf/app/public.
 * Static server that brotli-compresses text types (like a CDN; binaries GLB/MP3/WebP/woff2 sent as-is), HTTP/1.1, no cache.
 * Chromium headless + SwiftShader, 844x390 DPR 2, touch, Android UA, CDP network throttling (DevTools presets) + CPU throttling.
 *   node load.cjs --net fast4g|slow4g|none --cpu 4 [--out res.json]
 * Marks: html, boot JS done, first WebGL draw (title backdrop), title menu visible, [tap start] → chapter loading → playable
 * (touch controls active = mode 'play'). Bytes per phase from CDP Network.loadingFinished encodedDataLength.
 */
const http = require('http'); const fs = require('fs'); const path = require('path'); const zlib = require('zlib');
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const A = process.argv.slice(2); const arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const net = arg('net', 'fast4g'), cpu = +arg('cpu', 4), out = arg('out', null), maxSec = +arg('max', 240);
const PUB = '/home/user/lw/study_perf/app/public';
const NET = { // Chrome DevTools presets (front_end/core/sdk/NetworkManager.ts): bytes/s, ms
  fast4g: { downloadThroughput: 9e6 / 8 * 0.9, uploadThroughput: 1.5e6 / 8 * 0.9, latency: 60 * 2.75 },
  slow4g: { downloadThroughput: 1.6e6 / 8 * 0.9, uploadThroughput: 750e3 / 8 * 0.9, latency: 150 * 3.75 },
  none: null };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };
const brCache = new Map();
const server = http.createServer((req, res) => {
  let u = decodeURIComponent(req.url.split('?')[0]); if (u.startsWith('/ws')) { res.writeHead(426); return res.end(); }
  if (u.endsWith('/')) u += 'index.html';
  const f = path.join(PUB, u); if (!f.startsWith(PUB) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  const ext = path.extname(f), type = TYPES[ext] || 'application/octet-stream';
  const text = /^(text\/|application\/json)/.test(type);
  if (text && /\bbr\b/.test(req.headers['accept-encoding'] || '')) {
    let b = brCache.get(f); if (!b) { b = zlib.brotliCompressSync(fs.readFileSync(f), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }); brCache.set(f, b); }
    res.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'br', 'Content-Length': b.length, 'Cache-Control': 'no-store' }); return res.end(b);
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(res);
});
const INIT = `(() => { const P = WebGL2RenderingContext.prototype; const names = ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']; const orig = {};
  window.__ld = { firstDraw: 0, draws: 0 };
  for (const n of names) { orig[n] = P[n]; P[n] = function () { if (!window.__ld.firstDraw) { window.__ld.firstDraw = performance.now(); for (const m of names) P[m] = orig[m]; } return orig[n].apply(this, arguments); }; } })();`;
(async () => {
  await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'ar-SA',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page); const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 200)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (NET[net]) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NET[net] });
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const reqs = new Map(); const done = [];
  cdp.on('Network.requestWillBeSent', e => reqs.set(e.requestId, { url: e.request.url.replace(base, ''), t0: e.timestamp }));
  cdp.on('Network.loadingFinished', e => { const r = reqs.get(e.requestId); if (r) done.push({ url: r.url, bytes: e.encodedDataLength, t: e.timestamp }); });
  const T0 = Date.now(); const mark = {};
  const navStart = await (async () => { await page.goto(base + '/', { waitUntil: 'commit' }); return Date.now(); })();
  const wallSince = () => Date.now() - T0;
  await page.waitForLoadState('domcontentloaded'); mark.domContentLoaded = wallSince();
  await page.waitForFunction(() => window.__ld && window.__ld.firstDraw > 0, null, { timeout: maxSec * 1000, polling: 100 }); mark.firstDraw = wallSince();
  await page.waitForSelector('.menu[data-id="title"]:not(.hidden) .btns button', { timeout: maxSec * 1000 }); mark.titleVisible = wallSince();
  const bytesAtTitle = done.reduce((a, d) => a + d.bytes, 0); const jsAtTitle = done.filter(d => d.url.endsWith('.js') || d.url.includes('.js?')).reduce((a, d) => a + d.bytes, 0);
  const listAtTitle = done.map(d => d.url);
  const perf = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; const r = performance.getEntriesByType('resource');
    const js = r.filter(e => /\.js(\?|$)/.test(e.name)); return { respEnd: Math.round(n.responseEnd), dcl: Math.round(n.domContentLoadedEventEnd), jsEnd: Math.round(Math.max(...js.map(e => e.responseEnd))), firstDraw: Math.round(window.__ld.firstDraw) }; });
  // what streams in the background while the title is shown (title backdrop prefetch): give the player 2 s to read, then tap start
  await page.waitForTimeout(2000);
  const bytesBeforeTap = done.reduce((a, d) => a + d.bytes, 0);
  const tTap = wallSince(); const tapPerfNow = await page.evaluate(() => performance.now());
  await page.tap('.menu[data-id="title"]:not(.hidden) .btns button.primary');
  await page.waitForSelector('#ui .loading:not(.hidden)', { timeout: 15000 }).catch(() => null); mark.chapterLoadingShown = wallSince();
  await page.waitForSelector('#ui .loading.hidden', { timeout: maxSec * 1000, state: 'attached' }).catch(() => null); mark.storyStart = wallSince(); mark.storyPerfNow = Math.round(await page.evaluate(() => performance.now()));
  const bytesAtPlay = done.reduce((a, d) => a + d.bytes, 0);
  const resAtStory = await page.evaluate(() => performance.getEntriesByType('resource').map(e => ({ u: e.name.replace(location.origin, '').replace(/\?.*/, ''), s: Math.round(e.startTime), end: Math.round(e.responseEnd), kb: Math.round(e.transferSize / 1024), enc: Math.round(e.encodedBodySize / 1024) })));
  // first hero control: tap through the title card / lines like a reader (one tap per 1.2 s) until the touch controls are live
  const tCtl = Date.now(); let taps = 0;
  while (Date.now() - tCtl < 150000) { if (await page.$('.touch:not(.off)')) break; await page.touchscreen.tap(422, 150).catch(() => {}); taps++; await page.waitForTimeout(1200); }
  mark.firstControl = (await page.$('.touch:not(.off)')) ? wallSince() : null; mark.tapsToControl = taps;
  const sum = { net, cpu, page: perf, wallMs: mark, tapToStoryMs: mark.storyStart - tTap, tapToControlMs: mark.firstControl ? mark.firstControl - tTap : null,
    bytes: { atTitleKB: Math.round(bytesAtTitle / 1024), jsAtTitleKB: Math.round(jsAtTitle / 1024), beforeTapKB: Math.round(bytesBeforeTap / 1024), atStoryStartKB: Math.round(bytesAtPlay / 1024) },
    requestsAtTitle: listAtTitle.length, tapPerfNow: Math.round(tapPerfNow), storyPerfNow: null, errors: errors.slice(0, 5) };
  // which asset files had arrived by "playable" (to see the title-screen prefetch order)
  sum.assetsByPlayable = done.filter(d => d.url.includes('/assets/')).map(d => d.url.replace(/^.*\/assets\//, '').replace(/\?.*/, ''));
  if (out) fs.writeFileSync(out, JSON.stringify({ sum, done, resAtStory }, null, 1));
  console.log(JSON.stringify(sum));
  await browser.close(); server.close();
})().catch(e => { console.error('load probe error', e); process.exit(1); });
