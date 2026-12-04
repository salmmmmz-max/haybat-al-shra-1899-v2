#!/usr/bin/env node
/** Actual world entry and normal mounted/context input. Only the initial attempt is
 * seeded. No movement warp or checkpoint/result injection. Software WebGL, not iOS. */
const fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const GAME = path.resolve(__dirname, '..'), args = process.argv.slice(2);
const arg = (key, fallback) => { const i = args.indexOf('--' + key); return i < 0 ? fallback : args[i + 1]; };
const OUT = path.resolve(arg('out', path.join(GAME, '../docs/reviews/camp-expansion-20261204/race')));
const ONLY = arg('only', '').split(',').filter(Boolean);
const VISUAL = args.includes('--visual-only');

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { createServer } = await import(pathToFileURL(path.join(GAME, 'tools/serve.mjs')));
  const { freshWorld, seal } = await import(pathToFileURL(path.join(GAME, 'src/systems/worldsave.js')));
  const { startCampActivity } = await import(pathToFileURL(path.join(GAME, 'src/systems/camp-progress.js')));
  const server = createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const report = { method: 'world.html dev entry; 844x390 touch-mode Chromium software WebGL. Real touchscreen taps mount the camel and confirm readiness; ordinary simulated analogue steering drives the course. Seeded initial saves, actual elapsed simulation time. No movement warp, progress or result injection. Not a physical-phone or audio-perception test.', cases: {} };
  report.scope = VISUAL ? 'Readiness and eight-second chase captures only; full outcomes are in race-acceptance.json.' : 'Full race outcomes and recovery checks.';
  const save = () => fs.writeFileSync(path.join(OUT, (VISUAL ? 'race-visual' : 'race-acceptance') + (ONLY.length ? '-' + ONLY.join('_') : '') + '.json'), JSON.stringify(report, null, 2));
  try {
    for (const [name, tier, loss] of [['basic', 1, false], ['advanced', 2, false], ['loss', 1, true]]) {
      if (ONLY.length && !ONLY.includes(name)) continue;
      const context = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, locale: 'ar-SA', hasTouch: true, isMobile: true,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' });
      const page = await context.newPage(), errors = [], result = report.cases[name] = { pass: false, tier, seed: 1899, checks: [], errors, captures: [] };
      page.setDefaultTimeout(180000); page.setDefaultNavigationTimeout(180000);
      page.on('pageerror', e => errors.push(String(e.message)));
      const check = (ok, label, detail) => { result.checks.push({ pass: !!ok, label, detail }); if (!ok) throw new Error(label + ': ' + JSON.stringify(detail)); };
      try {
        await context.route(base + '/__fixture__', route => route.fulfill({ body: '<!doctype html>', contentType: 'text/html' }));
        await page.goto(base + '/__fixture__');
        const fixture = freshWorld(); fixture.seq = 1; fixture.progress.stage = 'free'; fixture.progress.day = 1;
        fixture.profile.settings = { difficulty: 'balanced', quality: 'low', master: 0, fps: 60 };
        fixture.progress.camp.activities.stray.completed = 1;
        if (tier === 2) fixture.progress.camp.activities.race.completed = 1;
        startCampActivity(fixture.progress, 'race', 1899, { tier });
        await page.evaluate(value => {
          localStorage.clear(); for (const key of ['hs1899.world.v1', 'hs1899.world.v1.b']) localStorage.setItem(key, value);
          localStorage.setItem('hs1899.save.v1', '{"v":2,"chapter":1,"beat":"c1_fire","flags":{}}');
        }, seal(fixture));
        async function install() {
          await page.waitForFunction(() => window.__hs?.G.sys.world, null, { polling: 200 });
          await page.evaluate(() => { __hs.G.state.fastText = false; });
          await page.waitForFunction(() => __hs.G.state.chapter === 'w1' && __hs.G.state.beat?.startsWith('w_') && __hs.G.state.mode !== 'loading', null, { polling: 200 });
          await page.evaluate(async () => {
            const G = __hs.G; G.state.fastText = false;
            const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
            window.__raceTest = {
              trace: [], travelled: 0, frames: 0,
              snapshot() {
                const W = G.sys.world, r = W.progress.camp.active, p = G.actors.player, o = W.campDebug?.opponent;
                return { run: r && JSON.parse(JSON.stringify(r)), view: W.campView && { ...W.campView },
                  p: { x: p.pos.x, z: p.pos.z, yaw: p.yaw, speed: p.speed, mode: p.mode, mounted: !!p.mounted },
                  o: o && { x: o.pos.x, z: o.pos.z, yaw: o.yaw, speed: o.speed }, device: G.input.device, state: __hs.state() };
              },
              steer() {
                const W = G.sys.world, run = W.progress.camp.active, c = W.campDebug?.course;
                if (!c || !run || W.campView?.phase !== 'running') return { move: { x: 0, y: 0 }, hold: [] };
                const distance = (run.race.playerDistance + 13) % c.length;
                let i = 1; while (i < c.points.length - 1 && c.points[i].d < distance) i++;
                const a = c.points[i - 1], b = c.points[i], t = (distance - a.d) / (b.d - a.d);
                const x = a.x + (b.x - a.x) * t + b.nz * 1.7, z = a.z + (b.z - a.z) * t - b.nx * 1.7;
                const p = G.actors.player, err = wrap(Math.atan2(x - p.pos.x, z - p.pos.z) - p.yaw);
                const steer = Math.max(-.5, Math.min(.5, -err * 1.35));
                return { move: { x: steer, y: Math.sqrt(1 - steer * steer) }, hold: [] };
              },
              async ticks(n, driving = false) {
                for (let i = 0; i < n; i++) {
                  __hs.input(driving ? this.steer() : { move: { x: 0, y: 0 }, hold: [] });
                  const p = G.actors.player.pos, x = p.x, z = p.z;
                  G.loop.render = i === n - 1; G.loop.tick(1 / 60); for (let k = 0; k < 10; k++) await null;
                  this.travelled += Math.hypot(p.x - x, p.z - z); this.frames++;
                  if (this.frames % 30 === 0) {
                    const r = G.sys.world.progress.camp.active;
                    if (r?.id === 'race') this.trace.push({ t: r.elapsed, cp: r.checkpoint, errors: r.errors, phase: G.sys.world.campView?.phase,
                      player: r.race.playerDistance, opponent: r.race.opponentDistance, speed: p === G.actors.player.pos ? G.actors.player.speed : 0,
                      x: p.x, z: p.z, ox: G.sys.world.campDebug.opponent.pos.x, oz: G.sys.world.campDebug.opponent.pos.z });
                  }
                  if (i % 240 === 239) await new Promise(r => setTimeout(r, 0));
                }
                G.loop.render = true;
              },
              async waitMount() {
                let n = await __hs.until(g => g.sys.interact.current?.id === 'w_camp_race_mount' && g.state.mode === 'play', 24000);
                if (n < 0) throw new Error('No race mount context: ' + JSON.stringify(__hs.state()));
              },
              async waitReady() {
                const n = await __hs.until(g => g.sys.interact.current?.id === 'w_camp_race_ready', 1800);
                if (n < 0) throw new Error('No race ready context: ' + JSON.stringify(__hs.state()));
              },
              async go() {
                await __hs.step(2);
                const n = await __hs.until(g => g.sys.world.campView?.phase === 'running', 1200);
                if (n < 0) throw new Error('Race countdown did not release both riders');
              },
            };
          });
        }
        const snapshot = () => page.evaluate(() => __raceTest.snapshot());
        const ready = async () => { await page.evaluate(() => __raceTest.waitMount()); await page.locator('.tb.ctx').tap(); await page.evaluate(async () => { await __hs.step(2); await __raceTest.waitReady(); }); };
        const go = async () => { await page.locator('.tb.ctx').tap(); await page.evaluate(() => __raceTest.go()); };
        const capture = async label => { const file = (VISUAL ? 'visual-' : '') + name + '-' + label + '.png'; await page.screenshot({ path: path.join(OUT, file) }); const state = await snapshot(); check(state.device === 'touch', 'capture uses touch controls: ' + label); result.captures.push({ file, ...state }); };
        await page.goto(base + '/world.html?test=1&q=low&seed=1899', { waitUntil: 'load' }); await install();
        await ready();
        result.courseColliders = await page.evaluate(() => __hs.G.world.props.colliders.map(c => ({ x: c.x, z: c.z, r: c.r })));
        if (args.includes('--audit-only')) { result.auditOnly = true; continue; }
        const before = await snapshot(); await page.evaluate(() => __raceTest.ticks(180)); const held = await snapshot();
        check(held.run.elapsed === before.run.elapsed && held.run.race.opponentDistance === before.run.race.opponentDistance && held.p.speed === 0, 'readiness freezes both riders and the race clock', held);
        await capture('ready'); await go();
        await page.evaluate(() => __raceTest.ticks(180));
        await page.evaluate(() => __raceTest.ticks(300, true)); await capture('chase');
        if (VISUAL) { result.visualOnly = true; result.pass = true; continue; }
        if (name === 'basic') {
          // A normal pass, then pause and defer a genuinely moving mid-lap state.
          await page.evaluate(() => __raceTest.ticks(600, true)); await capture('pass');
          await page.evaluate(() => __raceTest.ticks(1800, true));
          await page.evaluate(async () => { __hs.input({ press: ['pause'], hold: [] }); await __hs.step(1); });
          const paused = await snapshot(); await page.evaluate(() => __hs.step(180));
          check(JSON.stringify((await snapshot()).run) === JSON.stringify(paused.run), 'pause preserves time, opponent and player momentum exactly', paused);
          const deferText = await page.evaluate(() => __hs.G.t('w.camp.defer'));
          await page.getByRole('button', { name: deferText, exact: true }).click();
          await page.evaluate(() => __hs.until(g => g.state.beat === 'w_free' && g.state.mode === 'play', 3000));
          const deferred = await snapshot();
          result.beforeReloadTrace = await page.evaluate(() => __raceTest.trace);
          await page.reload({ waitUntil: 'load' }); await install();
          await page.evaluate(() => __hs.until(g => g.state.beat === 'w_free' && g.state.mode === 'play', 24000));
          const restored = await snapshot();
          check(JSON.stringify(deferred.run) === JSON.stringify(restored.run), 'storage reload preserves deferred seed, lap, clock, opponent and player momentum', { deferred: deferred.run, restored: restored.run });
          await page.evaluate(() => __hs.G.sys.world.openProgress('race'));
          await page.locator('[data-activity="race"][data-tier="1"]').first().click();
          await ready();
          const remounted = await snapshot();
          check(remounted.run.elapsed === paused.run.elapsed && remounted.run.race.opponentDistance === paused.run.race.opponentDistance &&
            JSON.stringify(remounted.run.race.motion) === JSON.stringify(paused.run.race.motion), 'remount/readiness gives neither racer free distance nor speed', remounted);
          await capture('resumed-ready'); await go();
          const going = await snapshot();
          check(Math.abs(going.p.speed - paused.run.race.motion.speed) < .7, 'resume restores player gallop momentum', { before: paused.run.race.motion, after: going.p, opponent: going.run.race });
          // Force one real checkpoint storage failure; normal context input recovers.
          await page.evaluate(() => { window.__realSetItem = Storage.prototype.setItem; window.__failRaceSave = true;
            Storage.prototype.setItem = function(k, v) { if (__failRaceSave && k.startsWith('hs1899.world')) throw new Error('acceptance storage failure'); return __realSetItem.call(this, k, v); }; });
          for (let i = 0; i < 45; i++) { await page.evaluate(() => __raceTest.ticks(60, true)); if ((await snapshot()).view?.phase === 'save') break; }
          const failed = await snapshot(); check(failed.view?.phase === 'save', 'real gate waits on a failed durable write', failed);
          await page.evaluate(() => __raceTest.ticks(180, true));
          const waiting = await snapshot();
          check(waiting.run.elapsed === failed.run.elapsed && waiting.run.race.opponentDistance === failed.run.race.opponentDistance, 'save failure freezes both clocks and both distances', waiting);
          await page.evaluate(async () => { __failRaceSave = false; __hs.input({ press: ['interact'], hold: [] }); await __hs.step(3); Storage.prototype.setItem = __realSetItem; });
          check((await snapshot()).view?.phase === 'running', 'context retry resumes a failed checkpoint');
        }
        for (let block = 0; block < 30; block++) {
          await page.evaluate(driving => __raceTest.ticks(900, driving), !loss);
          const s = await snapshot();
          process.stdout.write(name + ' ' + JSON.stringify({ t: s.run?.elapsed, cp: s.run?.checkpoint, phase: s.view?.phase, speed: s.p.speed }) + '\n');
          if (!s.run) break;
          if (block === 2) await capture('course');
        }
        await page.evaluate(() => __hs.until(g => !!g.sys.world.lastReceipt && g.state.beat === 'w_free', 3000));
        result.end = await page.evaluate(() => ({ receipt: __hs.G.sys.world.lastReceipt, state: __hs.state(), travelled: __raceTest.travelled,
          trace: __raceTest.trace, raceVisible: ['campRacePoles', 'campRaceFlags'].map(n => __hs.G.scene.getObjectByName(n)?.count),
          camp: __hs.G.sys.world.progress.camp, errors: __hs.errors, story: localStorage.getItem('hs1899.save.v1') }));
        await page.screenshot({ path: path.join(OUT, name + '-result.png') });
        check(result.end.receipt?.completed === !loss, 'actual first-to-finish result is persisted', result.end.receipt);
        if (loss) check(result.end.receipt.reason === 'opponent' && !result.end.receipt.awarded, 'opponent victory grants no achievement');
        else check(!result.end.receipt.assisted && result.end.receipt.awarded, 'normal movement earns its first victory without assistance');
        check(result.end.raceVisible.every(n => n === 0), 'race course hides after finishing');
        check(!errors.length && !result.end.errors.length, 'no runtime errors', { page: errors, game: result.end.errors });
        check(result.end.story === '{"v":2,"chapter":1,"beat":"c1_fire","flags":{}}', 'story save remains untouched');
        result.pass = true;
      } catch (e) { result.error = String(e.stack || e); result.failureState = await page.evaluate(() => window.__raceTest?.snapshot()).catch(() => null); console.error(name, result.error, JSON.stringify(result.failureState)); await page.screenshot({ path: path.join(OUT, name + '-failure.png') }).catch(() => {}); }
      finally { save(); await context.close(); }
      console.log(name + ': ' + (result.pass ? 'PASS' : 'FAIL'));
    }
  } finally { await browser.close(); server.close(); save(); }
  if (Object.values(report.cases).some(c => !c.pass)) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
