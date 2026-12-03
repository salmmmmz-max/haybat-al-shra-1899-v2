#!/usr/bin/env node
/* Guard integration checks against a development build, using normal game timing and input.
 * From game/: node tools/build.mjs --dev && node tools/guard-check.cjs [clean evade persistence failure]
 * With no cases, all four run. Every case gets a fresh browser context; clean earns the advanced tier before playing it.
 * Browser resolution: PLAYWRIGHT_MODULE, local playwright, then CODEX_PRIMARY_RUNTIME_NODE_MODULES/playwright.
 * GUARD_BROWSER_EXECUTABLE optionally selects a Chromium binary; otherwise Playwright uses its installed browser.
 * GUARD_BROWSER_MODULE optionally names a browser package, absolute module file, or file: URL (including ESM).
 * No installation or package changes are performed. The browser package only supplies its executable and launch args.
 * JSON reports and screenshots are written to game/.cache/guard-tests; separate case runs retain separate JSON reports.
 * These use real keyboard/touch handlers and input.feed: no warps, fake hits, outcome writes, or fastText.
 * Software-renderer speed says nothing about physical iPhone frame rate or perceived fun. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
async function loadModule(specifier) {
  const source = specifier.startsWith('file:') ? specifier : pathToFileURL(require.resolve(
    specifier.startsWith('.') ? path.resolve(specifier) : specifier)).href;
  return import(source);
}

async function loadPlaywright() {
  if (process.env.PLAYWRIGHT_MODULE) return loadModule(process.env.PLAYWRIGHT_MODULE);
  try { return require('playwright'); }
  catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    const runtimeModules = process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES;
    if (runtimeModules) return loadModule(path.join(runtimeModules, 'playwright'));
    throw new Error('Playwright is unavailable. Set PLAYWRIGHT_MODULE or provide a local Playwright installation.');
  }
}

(async () => {
  const wanted = process.argv.slice(2);
  const cases = ['clean', 'evade', 'persistence', 'failure'];
  if (!wanted.length) wanted.push(...cases);
  for (const name of wanted) if (!cases.includes(name)) throw new Error('Unknown case: ' + name + '. Choose ' + cases.join(', ') + '.');
  const reportName = 'result-' + wanted.join('-') + '.json';
  const outDir = path.resolve(__dirname, '../.cache/guard-tests');
  fs.mkdirSync(outDir, { recursive: true });
  const playwright = await loadPlaywright();
  const chromium = playwright.chromium || playwright.default?.chromium;
  if (!chromium) throw new Error('The selected Playwright module does not export chromium.');
  let executablePath = process.env.GUARD_BROWSER_EXECUTABLE;
  let args = ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
  if (process.env.GUARD_BROWSER_MODULE) {
    const mod = await loadModule(process.env.GUARD_BROWSER_MODULE);
    const pack = mod.default || mod;
    executablePath ||= await pack.executablePath();
    args = [...pack.args.filter(a => !/disable-web-security|allow-running-insecure-content|disable-site-isolation|disable-features/.test(a)), '--autoplay-policy=no-user-gesture-required'];
  }
  const { createServer } = await import('./serve.mjs');
  const server = createServer(); await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath, args }).catch(error => { server.close(); throw error; });
  const output = { cases: [], consoleErrors: [] };
  let page, context;
  const evaluate = (fn, arg) => page.evaluate(fn, arg);
  async function boot(reload = false) {
    if (reload) await page.reload({ waitUntil: 'load' });
    else {
      context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, locale: 'ar-SA' });
      page = await context.newPage();
      page.on('pageerror', e => output.consoleErrors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') output.consoleErrors.push(m.text()); });
      await page.goto(base + '/world.html?test=1&try=camp&seed=1899&q=medium', { waitUntil: 'load' });
    }
    await page.waitForFunction(() => window.__hs?.G?.sys.world, null, { timeout: 180000 });
    await evaluate(() => { __hs.G.state.fastText = false; __hs.G.sys.juice.enabled = true; });
    // Asset/decode work may finish on a later browser task; advance bounded chunks rather than wait for unstepped simulation.
    for (let i = 0; i < 90; i++) {
      await evaluate(async () => { await __hs.step(60); });
      const ready = await evaluate(() => __hs.G.state.mode === 'play' && (__hs.G.state.beat === 'w_free' || __hs.G.state.beat === 'w_camp_guard'));
      if (ready) break;
      if (i === 89) throw new Error('World boot did not become playable');
    }
    await evaluate(() => {
      const G = __hs.G; window.guardProbe = { events: [], bot: null };
      for (const name of ['player:swing', 'wolf:telegraph', 'wolf:lunge', 'wolf:whiff', 'wolf:repelled', 'wolf:evaded', 'wolf:grapple', 'wolf:bite', 'wolf:driven', 'world:saved']) {
        G.events.on(name, e => {
          const p = G.actors.player.pos, w = G.actors.wolves.next;
          guardProbe.events.push({ name, t: G.actors.wolves.clock, sim: G.time.now,
            hits: e?.hits, required: e?.required, final: !!e?.final, kick: !!e?.kick, reason: e?.reason,
            x: p.x, z: p.z, distance: w ? Math.hypot(w.x - p.x, w.z - p.z) : null });
        });
      }
    });
  }
  async function until(condition, max = 3600) {
    const used = await evaluate(async ({ expression, max }) => __hs.until(new Function('G', 'return (' + expression + ')'), max), { expression: condition, max });
    assert.notEqual(used, -1, 'Timed out: ' + condition);
  }
  async function start(tier = 1) {
    await evaluate(() => {
      document.querySelector('[data-id="w-progress"] .w-actions button')?.click();
      __hs.G.sys.world.openProgress();
    });
    const button = page.locator('[data-id="w-progress"] button[data-activity="guard"][data-tier="' + tier + '"]').first();
    assert.equal(await button.count(), 1, 'The guard activity must be offered by the actual progress panel');
    await button.click();
    await until('G.state.beat === "w_camp_guard" && G.sys.interact.current?.id === "w_camp_guard_ready" && !G.input.locked');
    await page.keyboard.press('e'); await evaluate(async () => { await __hs.step(2); });
    await until('G.state.beat === "w_camp_guard" && G.actors.wolves.duelState?.active && !G.input.locked');
    assert.equal(await evaluate(() => __hs.G.state.fastText), false, 'Timing checks must use normal game speed');
  }
  async function bot(kind = 'timed') {
    await evaluate(kind => {
      const G = __hs.G, W = G.actors.wolves; if (guardProbe.bot) guardProbe.bot.active = false;
      let phase = '', lungeAt = -1, swung = false, lastMash = -10;
      const b = { active: true, early() {
        if (!b.active) return;
        const run = G.sys.world.progress.camp.active, ds = W.duelState;
        if (!run || G.state.beat !== 'w_camp_guard' || G.state.mode !== 'play' || G.input.locked) { G.input.feed({ move: { x: 0, y: 0 }, hold: [] }); return; }
        if (ds?.phase !== phase) { phase = ds?.phase; if (phase === 'lunge') { lungeAt = W.clock; swung = false; } }
        const press = [], move = { x: 0, y: 0 }, hold = [];
        if (kind === 'evade' && !guardProbe.events.some(e => e.name === 'wolf:evaded')) {
          if (phase === 'lunge') { move.x = 1; hold.push('run'); }
        } else if (kind === 'mash') {
          if (W.clock - lastMash > 0.15) { press.push('strike'); lastMash = W.clock; }
        } else if (kind !== 'idle' && phase === 'lunge' && !swung && W.clock - lungeAt >= 0.1) {
          swung = true; press.push('strike');
        }
        G.input.feed({ move, hold, press });
      } };
      guardProbe.bot = b; G.loop.add(b, -200);
    }, kind);
  }
  async function result() {
    await until('G.state.beat === "w_free" && !G.sys.world.progress.camp.active', 17000);
    const r = await evaluate(() => {
      if (guardProbe.bot) guardProbe.bot.active = false;
      __hs.G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
      const G = __hs.G;
      return { last: G.sys.world.progress.camp.activities.guard.last,
        bits: G.sys.world.progress.camp.activities.guard.completed, seat: G.sys.world.progress.camp.rewards.seat,
        events: guardProbe.events, errors: __hs.errors, playerMode: G.actors.player.mode,
        threat: G.actors.wolves.threat, duel: G.actors.wolves.duelState,
        render: { calls: G.renderer.info.render.calls, triangles: G.renderer.info.render.triangles } };
    });
    assert.deepEqual(r.errors, []); assert.equal(r.threat, false); assert.equal(r.duel?.active, false); assert.notEqual(r.playerMode, 'down');
    return r;
  }
  const hits = r => r.events.filter(e => e.name === 'wolf:repelled' && !e.kick);
  async function touchDragCheck() {
    const el = page.locator('.touch .ctx'), box = await el.boundingBox(); assert.ok(box);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const cdp = await context.newCDPSession(page);
    const touch = async (type, dx, dy) => cdp.send('Input.dispatchTouchEvent', { type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y: y + dy, radiusX: 4, radiusY: 4, force: 1, id: 1 }] });
    await touch('touchStart', 0, 0); await touch('touchMove', 15, 0); await touch('touchMove', 32, 15);
    await evaluate(async () => { await __hs.step(1); });
    const look = await evaluate(() => ({ ...__hs.G.input.look }));
    await touch('touchEnd', 0, 0); await evaluate(async () => { await __hs.step(1); }); await cdp.detach();
    assert.deepEqual(look, { x: 0, y: 0 }, 'The staff thumb must not add camera-look input');
    return look;
  }
  try {
    for (const name of wanted) {
      await boot();
      let detail;
      if (name === 'clean') {
        await start(1); await until('G.actors.wolves.duelState.phase === "lunge"');
        await page.keyboard.press('j'); await evaluate(async () => { await __hs.step(35); });
        assert.equal(await evaluate(() => guardProbe.events.filter(e => e.name === 'wolf:repelled' && !e.kick).length), 1, 'A real J key press must land the first staff hit');
        await page.screenshot({ path: path.join(outDir, 'first-hit.png') });
        await bot(); const basic = await result();
        assert.equal(basic.last.completed, true); assert.equal(basic.last.clean, true); assert.equal(basic.last.tier, 1); assert.equal(hits(basic).length, 2); assert.equal(basic.seat, true); assert.equal(basic.bits, 3);
        await evaluate(() => { guardProbe.events.length = 0; }); await start(2); await bot(); const advanced = await result();
        assert.equal(advanced.last.completed, true); assert.equal(advanced.last.clean, true); assert.equal(advanced.last.tier, 2); assert.equal(hits(advanced).length, 6); assert.equal(advanced.bits, 15);
        detail = { basic, advanced };
      } else if (name === 'evade') {
        await start(); await bot('evade');
        await until('guardProbe.events.some(e => e.name === "wolf:evaded")', 2500);
        const before = await evaluate(() => guardProbe.events.slice());
        assert.equal(before.filter(e => e.name === 'wolf:grapple').length, 0, 'Lateral movement out of the leap must not teleport into a grapple');
        assert.equal(before.filter(e => e.name === 'wolf:repelled').length, 0, 'Evading must not fabricate a staff hit');
        const finish = await result(); assert.equal(finish.last.completed, true); assert.equal(hits(finish).length, 2); detail = { before, finish };
      } else if (name === 'persistence') {
        await start(); await until('G.actors.wolves.duelState.phase === "crouch"');
        const look = await touchDragCheck();
        const before = await evaluate(() => JSON.parse(JSON.stringify(__hs.G.sys.world.progress.camp.active)));
        assert.ok(before.errors > 0, 'A premature touch strike must invalidate mastery');
        // Reload immediately after the whiff, before any later checkpoint/save can hide a missing whiff save.
        await boot(true);
        const restored = await evaluate(() => JSON.parse(JSON.stringify(__hs.G.sys.world.progress.camp.active)));
        assert.equal(restored.attemptId, before.attemptId); assert.equal(restored.errors, before.errors);
        await until('G.sys.interact.current?.id === "w_camp_guard_ready" && !G.input.locked');
        await page.keyboard.press('e'); await evaluate(async () => { await __hs.step(2); });
        await until('G.actors.wolves.duelState?.phase === "lunge"');
        await page.keyboard.press('Escape'); await evaluate(async () => { await __hs.step(1); });
        const p0 = await evaluate(() => ({ paused: __hs.G.ui.menus.pauseOpen, elapsed: __hs.G.sys.world.progress.camp.active.elapsed, wolfClock: __hs.G.actors.wolves.clock }));
        assert.equal(p0.paused, true); await evaluate(async () => { await __hs.step(180); });
        const p1 = await evaluate(() => ({ elapsed: __hs.G.sys.world.progress.camp.active.elapsed, wolfClock: __hs.G.actors.wolves.clock }));
        assert.equal(p1.elapsed, p0.elapsed); assert.equal(p1.wolfClock, p0.wolfClock);
        const deferLabel = await evaluate(() => __hs.G.t('w.camp.defer'));
        await page.getByRole('button', { name: deferLabel, exact: true }).click();
        await until('G.state.beat === "w_free" && G.sys.world.progress.camp.active?.deferred');
        const deferred = await evaluate(() => ({ run: { ...__hs.G.sys.world.progress.camp.active }, mode: __hs.G.actors.player.mode, threat: __hs.G.actors.wolves.threat, duel: { ...__hs.G.actors.wolves.duelState } }));
        assert.equal(deferred.threat, false); assert.equal(deferred.duel.active, false); assert.notEqual(deferred.mode, 'down');
        await start(); await bot(); const finish = await result();
        assert.equal(finish.last.attemptId, before.attemptId); assert.equal(finish.last.completed, true); assert.equal(finish.last.clean, false); assert.ok(finish.last.errors >= before.errors); assert.equal(finish.bits, 1);
        detail = { look, before, restored, pause: { p0, p1 }, deferred, finish };
      } else if (name === 'failure') {
        await start(); await bot('idle'); const fail = await result();
        assert.equal(fail.last.completed, false); assert.equal(fail.last.clean, false); assert.equal(fail.last.reason, 'bites'); assert.equal(fail.last.damage, 4); assert.equal(fail.seat, false); assert.equal(fail.bits, 0); assert.equal(hits(fail).length, 0); detail = fail;
      } else throw new Error('Unknown case: ' + name);
      output.cases.push({ name, pass: true, detail }); console.log(JSON.stringify({ case: name, pass: true }));
      await page.screenshot({ path: path.join(outDir, name + '.png') }); await context.close();
    }
    assert.deepEqual(output.consoleErrors, []);
  } catch (error) {
    output.failure = String(error.stack || error);
    if (page && !page.isClosed()) { output.lastState = await evaluate(() => ({ state: __hs?.state(), duel: __hs?.G.actors.wolves.duelState, run: __hs?.G.sys.world.progress.camp.active, events: window.guardProbe?.events })).catch(() => null); await page.screenshot({ path: path.join(outDir, 'error-' + wanted.join('-') + '.png') }).catch(() => {}); }
    console.error(output.failure); process.exitCode = 1;
  } finally {
    try { fs.writeFileSync(path.join(outDir, reportName), JSON.stringify(output, null, 2)); }
    finally { try { await browser.close(); } finally { server.close(); } }
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
