#!/usr/bin/env node
/**
 * PF-17 check (p4_stable) — WebGL context loss and restore while playing (study A1 §4.5 `od.cjs --ctxloss`, made a pass/fail check).
 * Dev harness (node tools/build.mjs --dev --harness), real RAF loop (no test=1), chapter 2 at c2_storm, audio unlocked with music
 * playing; WEBGL_lose_context.loseContext(), 1.5 s, restoreContext(), 4 s. Items:
 *   C-1 the notice «جارٍ استعادة الرسوم…» is on screen within one frame of the loss (the event is asynchronous: at most the frame under
 *       way is drawn), the loop stopped, time frozen (0 frames, 0 s from the event for 1.5 s), the sound suspended
 *   C-2 after the restore: frames are drawn again, the sound is running again — but never before the first restored frame was drawn
 *   C-3 the notice is gone, play waits in the pause menu (mode play, paused), 0 page errors, the scene draws calls again
 *   node tools/check_ctxloss.cjs        → one JSON line { pass, items } (tools/verify_checks.sh style); exit 0 = pass
 */
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }

(async () => {
  const { createServer } = await import(path.join(__dirname, 'serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const page = await (await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'ar-SA' })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 200)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  const items = {};
  try {
    await page.goto(`${base}/harness/harness.html?m=play&q=low&ch=2&beat=c2_storm`);
    await page.waitForFunction('window.__harness && window.__harness.ready && window.__harness.G.state.mode === "play"', null, { timeout: 240000, polling: 250 });
    await page.evaluate(() => { const G = window.__harness.G; G.renderer.setPixelRatio(0.25); G.audio.unlock(); G.audio.music('music_march', { fade: 0.2 }); });
    await page.waitForTimeout(1500);
    const lost = await page.evaluate(() => new Promise(done => {
      const G = window.__harness.G, gl = G.renderer.getContext(), ext = gl.getExtension('WEBGL_lose_context'), R = window.__ctx = { ext, frames: [], audio: [], t0: 0 };
      const oR = G.renderer.render.bind(G.renderer); G.renderer.render = (s, c) => { R.frames.push(performance.now()); oR(s, c); };
      G.events.on('gl:lost', () => { R.lostAt = performance.now(); R.lostNow = G.time.now; R.lostFrame = G.time.frame; });
      const f0 = G.time.frame, now0 = G.time.now;
      R.t0 = performance.now(); ext.loseContext();
      requestAnimationFrame(() => requestAnimationFrame(() => {     // one frame later
        const n = document.getElementById('hs-gl');
        done({ note: !!n && n.style.display !== 'none' && n.textContent.trim(), loopStopped: !G.loop.running, lostEvent: !!R.lostAt, audio: G.audio.state, framesSince: G.time.frame - f0, timeMoved: G.time.now - now0 });
      }));
    }));
    await page.waitForTimeout(1500);
    const frozen = await page.evaluate(() => { const G = window.__harness.G, R = window.__ctx; return { framesWhileLost: G.time.frame - R.lostFrame, timeWhileLost: +(G.time.now - R.lostNow).toFixed(4), audio: G.audio.state }; });
    await page.evaluate(() => {
      const G = window.__harness.G, R = window.__ctx; R.restoreAt = performance.now();
      const poll = () => { R.audio.push([performance.now(), G.audio.state]); if (performance.now() - R.restoreAt < 4000) setTimeout(poll, 2); };
      poll(); R.ext.restoreContext();
    });
    await page.waitForTimeout(4500);
    const after = await page.evaluate(() => {
      const G = window.__harness.G, R = window.__ctx, n = document.getElementById('hs-gl');
      const first = R.frames.find(t => t > R.restoreAt) || null, run = R.audio.find(([, s]) => s === 'running');
      return { firstFrameMs: first && Math.round(first - R.restoreAt), audioRunningMs: run ? Math.round(run[0] - R.restoreAt) : null, audioBeforeFrame: !!(run && (!first || run[0] < first)),
        framesAfter: R.frames.filter(t => t > R.restoreAt).length, noteHidden: !n || n.style.display === 'none', mode: G.state.mode, paused: G.time.scale === 0, pauseMenu: !!(G.ui.menus && G.ui.menus.pauseOpen),
        calls: G.renderer.info.render.calls, loop: G.loop.running };
    });
    // the loss event is asynchronous: at most the frame already under way is drawn; from the event on, nothing moves for the 1.5 s
    items['C-1'] = { pass: !!lost.note && lost.loopStopped && lost.lostEvent && lost.audio === 'suspended' && lost.framesSince <= 1 && frozen.framesWhileLost === 0 && frozen.timeWhileLost === 0 && frozen.audio === 'suspended', ...lost, ...frozen };
    items['C-2'] = { pass: after.framesAfter > 0 && after.audioRunningMs !== null && !after.audioBeforeFrame, firstFrameMs: after.firstFrameMs, audioRunningMs: after.audioRunningMs, framesAfter: after.framesAfter, audioBeforeFrame: after.audioBeforeFrame };
    items['C-3'] = { pass: after.noteHidden && after.mode === 'play' && after.paused && after.pauseMenu && after.calls > 0 && errors.length === 0, noteHidden: after.noteHidden, mode: after.mode, paused: after.paused, pauseMenu: after.pauseMenu, calls: after.calls, errors: errors.slice(0, 4) };
  } catch (e) { items.error = { pass: false, error: String(e && e.message || e).slice(0, 300), errors: errors.slice(0, 4) }; }
  const pass = Object.values(items).every(i => i.pass);
  console.log(JSON.stringify({ check: 'ctxloss', pass, items }));
  await browser.close(); server.close();
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error('check_ctxloss error', e); process.exit(2); });
