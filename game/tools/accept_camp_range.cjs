#!/usr/bin/env node
/** Real world entry, normal look/move/hold/release controls; fixtures seed only
 * an attempt's initial save. No completed checkpoint or result is injected.
 * Requires a dev public build. Chromium/software WebGL is not a phone test.
 * node tools/accept_camp_range.cjs [--only shoot-basic,stars-advanced] [--out path]
 */
const fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');
const GAME = path.resolve(__dirname, '..'), args = process.argv.slice(2);
const option = (key, fallback) => { const n = args.indexOf('--' + key); return n < 0 ? fallback : args[n + 1]; };
const OUT = path.resolve(option('out', path.join(GAME, '../docs/reviews/camp-expansion-20261204')));
const ONLY = option('only', '').split(',').filter(Boolean);
const CASES = [['shoot-basic', 'shoot', 1], ['shoot-advanced', 'shoot', 2], ['shoot-fail', 'shoot', 1], ['stars-basic', 'stars', 1], ['stars-advanced', 'stars', 2], ['stars-recovery', 'stars', 1], ['shoot-touch', 'shoot', 1], ['stars-touch', 'stars', 1]];
const manifest = () => Object.fromEntries([
  'src/chapters/camp-range.js', 'src/content/camp-range.ar.js', 'src/systems/camp-range-rules.js',
  'src/systems/camp-progress.js', 'src/systems/worldsave.js', 'src/systems/world-progress.js',
  'src/systems/world.js', 'src/chapters/region1.js', 'src/ui/world-panels.js',
  'src/actors/guest-look.js',
  'tools/accept_camp_range.cjs', '../app/public/world.js', '../app/public/world.css',
].map(file => [file, createHash('sha256').update(fs.readFileSync(path.join(GAME, file))).digest('hex')]));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { createServer } = await import(pathToFileURL(path.join(GAME, 'tools/serve.mjs')));
  const { freshWorld, seal } = await import(pathToFileURL(path.join(GAME, 'src/systems/worldsave.js')));
  const { startCampActivity } = await import(pathToFileURL(path.join(GAME, 'src/systems/camp-progress.js')));
  const server = createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.HS_CHROMIUM_EXECUTABLE || undefined,
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const report = { method: 'Real world.html dev entry, 844x390 Chromium software WebGL. Non-touch cases use bot steering through normal input.feed look/move/hold/release. Touch cases use trusted CDP touch pointers for ready plus the first aim/steady/release or sky/eye discovery; remaining shots and walking use the same bot steering. Fixtures seed initial attempts only; no stage/result edits. These are automated functional checks, not human timing, physical-phone performance or audio-perception tests.', cases: {} };
  const saveReport = () => fs.writeFileSync(path.join(OUT, 'range-acceptance' + (ONLY.length ? '-' + ONLY.join('_') : '') + '.json'), JSON.stringify(report, null, 2));
  try {
    for (const [name, id, tier] of CASES) {
      if (ONLY.length && !ONLY.includes(name)) continue;
      const touchCase = name.endsWith('-touch');
      const context = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, locale: 'ar-SA', hasTouch: touchCase, isMobile: touchCase });
      const page = await context.newPage(), errors = [], responseJobs = [];
      const cdp = touchCase ? await context.newCDPSession(page) : null;
      page.setDefaultTimeout(120000); page.setDefaultNavigationTimeout(120000);
      page.on('pageerror', e => errors.push(String(e.message)));
      const result = report.cases[name] = { pass: false, input: { id, tier, seed: 1899, mode: touchCase ? 'trusted touch ready and first action; subsequent movement/shots use input.feed' : 'normal input.feed bot steering' }, sourceManifest: manifest(), errors };
      result.servedScripts = {};
      page.on('response', response => {
        if (response.request().resourceType() !== 'script' || !response.url().startsWith(base)) return;
        responseJobs.push(response.body().then(body => {
          result.servedScripts[new URL(response.url()).pathname] = createHash('sha256').update(body).digest('hex');
        }));
      });
      const check = (ok, label, detail) => { (result.checks ||= []).push({ pass: !!ok, label, detail }); if (!ok) throw new Error(label + ': ' + JSON.stringify(detail)); };
      try {
        await context.route(base + '/__fixture__', route => route.fulfill({ body: '<!doctype html>', contentType: 'text/html' }));
        await page.goto(base + '/__fixture__');
        const fixture = freshWorld(); fixture.seq = 1; fixture.progress.stage = 'free'; fixture.progress.day = 1;
        fixture.profile.settings = { difficulty: 'balanced', quality: 'low', master: 0, fps: 60 };
        if (tier === 2) fixture.progress.camp.activities[id].completed = 1;
        startCampActivity(fixture.progress, id, 1899, { tier });
        await page.evaluate(value => {
          localStorage.clear(); for (const key of ['hs1899.world.v1', 'hs1899.world.v1.b']) localStorage.setItem(key, value);
          localStorage.setItem('hs1899.save.v1', '{"v":2,"chapter":1,"beat":"c1_fire","flags":{}}');
        }, seal(fixture));
        // Level assets load on the browser clock before the first beat. Start the simulated clock afterwards.
        const waitForWorld = () => page.waitForFunction(() => !!window.__hs?.G.state.beat, null, { timeout: 60000 });
        const install = async () => {
          await waitForWorld();
          await page.evaluate(async () => {
            const G = __hs.G;
            G.state.fastText = false;
            const ready = await __hs.until(g => g.sys.world.campView?.phase === 'ready' && g.state.mode === 'play', 24000);
            if (ready < 0) throw new Error('Range ready timeout: ' + JSON.stringify(__hs.state()));
            const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
            window.__rangeTest = {
              shots: [], found: [], travelled: 0, forward: G.camera.position.clone(),
              async ticks(n, control) {
                for (let i = 0; i < n; i++) {
                  const feed = control ? control() : { move: { x: 0, y: 0 }, hold: [] };
                  __hs.input(feed); const p = G.actors.player.pos, x = p.x, z = p.z;
                  G.loop.render = n > 1 && i === n - 1; G.loop.tick(1 / 60); for (let k = 0; k < 10; k++) await null;
                  this.travelled += Math.hypot(p.x - x, p.z - z);
                  if (i % 240 === 239) await new Promise(r => setTimeout(r, 0));
                }
                G.loop.render = true;
              },
              look(point, sky = false, offset = 0) {
                const c = G.actors.cam, p = G.camera.position, f = G.camera.getWorldDirection(this.forward);
                const dx = sky ? point.x : point.x - p.x, dy = sky ? point.y : point.y - p.y, dz = sky ? point.z : point.z - p.z;
                const yaw = Math.atan2(dx, dz) + offset, pitch = -Math.atan2(dy, Math.hypot(dx, dz));
                const gain = sky ? .6 : 1, limit = .055;
                const actualYaw = Math.atan2(f.x, f.z), actualPitch = -Math.asin(Math.max(-1, Math.min(1, f.y)));
                return { x: Math.max(-limit, Math.min(limit, -wrap(yaw - actualYaw) / gain)), y: Math.max(-limit, Math.min(limit, (actualPitch - pitch) / gain)) };
              },
              async ready() { __hs.input({ press: ['interact'], hold: [] }); await __hs.step(2); },
              async shot(miss = false) {
                const before = this.shots.length;
                let n = await __hs.until(g => g.sys.steady.activeRequest?.kind === 'hold' && g.sys.combat.ui.mode === 'rifle', 1800);
                if (n < 0) throw new Error('Rifle did not request a real hold');
                const t = G.sys.world.campDebug.rules.targets[G.sys.world.progress.camp.active.checkpoint];
                for (let frame = 0; frame < 600; frame++) {
                  await this.ticks(1, () => ({ move: { x: 0, y: 0 }, look: this.look(t, false, miss ? .18 : 0), hold: ['interact'] }));
                  if (G.sys.combat.ui.hold === 'combat.rifle.fire' && (miss || G.actors.cam.aimError(t) < .004)) break;
                }
                await this.ticks(1, () => ({ move: { x: 0, y: 0 }, look: this.look(t, false, miss ? .18 : 0), hold: [] }));
                n = await __hs.until(() => this.shots.length > before, 90);
                if (n < 0) throw new Error('Native rifle did not fire on release');
                await __hs.step(35);
                return this.shots.at(-1);
              },
              async findStar(wrong = false) {
                const n = await __hs.until(g => !!g.sys.stars.active, 1500); if (n < 0) throw new Error('No native star request');
                const id = G.sys.stars.active.star;
                const v = G.camera.position.clone(); G.world.sky.stars.dir(wrong ? (id === 'polaris' ? 'kochab' : 'sirius') : id, v);
                const before = G.sys.world.progress.camp.active.checkpoint, errors = G.sys.world.progress.camp.active.errors;
                for (let frame = 0; frame < 1000; frame++) {
                  await this.ticks(1, () => ({ move: { x: 0, y: 0 }, look: this.look(v, true), hold: ['firasa'] }));
                  const run = G.sys.world.progress.camp.active;
                  if (wrong ? run.errors > errors : run.checkpoint > before) break;
                }
                await this.ticks(2);
                return { before, after: G.sys.world.progress.camp.active.checkpoint, errors: G.sys.world.progress.camp.active.errors, star: id };
              },
              async previewStar() {
                const n = await __hs.until(g => !!g.sys.stars.active, 1500); if (n < 0) throw new Error('No native star request');
                const v = G.camera.position.clone(); G.world.sky.stars.dir(G.sys.stars.active.star, v);
                for (let frame = 0; frame < 180; frame++) {
                  await this.ticks(1, () => ({ move: { x: 0, y: 0 }, look: this.look(v, true), hold: [] }));
                  if (frame > 15 && G.camera.getWorldDirection(this.forward).angleTo(v) < .005) break;
                }
                await this.ticks(14, () => ({ move: { x: 0, y: 0 }, look: this.look(v, true), hold: ['firasa'] }));
                return { ...G.sys.stars.active, cameraSky: G.actors.cam.sky, dir: { x: v.x, y: v.y, z: v.z } };
              },
              async walkLeg(stopAtDistance = 0) {
                const run = G.sys.world.progress.camp.active, before = run.checkpoint;
                const leg = G.sys.world.campDebug.rules.legs[Math.floor(before / 2)];
                for (let frame = 0; frame < 4500; frame++) {
                  const current = G.sys.world.progress.camp.active; if (!current || current.checkpoint !== before) break;
                  // Direction comes from the star's saved horizontal projection, not a goal teleport.
                  const p = G.actors.player.pos, d = G.camera.position.clone();
                  d.set(p.x + leg.direction.x * 80, p.y + 1.4, p.z + leg.direction.z * 80);
                  await this.ticks(1, () => ({ move: { x: 0, y: .65 }, look: this.look(d), hold: [] }));
                  if (stopAtDistance && Math.hypot(p.x - leg.to.x, p.z - leg.to.z) < stopAtDistance) break;
                }
                await this.ticks(2);
                return { before, after: G.sys.world.progress.camp.active?.checkpoint ?? G.sys.world.lastReceipt?.completed, travelled: this.travelled };
              },
              async offCourse() {
                const run = G.sys.world.progress.camp.active, before = run.errors;
                const leg = G.sys.world.campDebug.rules.legs[Math.floor(run.checkpoint / 2)], d = G.camera.position.clone();
                for (let frame = 0; frame < 1600 && run.errors === before; frame++) {
                  const p = G.actors.player.pos;
                  d.set(p.x - leg.direction.z * 80, p.y + 1.4, p.z + leg.direction.x * 80);
                  await this.ticks(1, () => ({ move: { x: 0, y: .65 }, look: this.look(d), hold: [] }));
                }
                await this.ticks(2); return { before, after: run.errors, checkpoint: run.checkpoint, position: { x: G.actors.player.pos.x, z: G.actors.player.pos.z } };
              },
              pose() {
                const pl = G.actors.player, a = pl.actor, item = pl.itemObject;
                item.updateWorldMatrix(true, false);
                const axis = pl.pos.clone().set(0, 1, 0).transformDirection(item.matrixWorld);
                const rules = G.sys.world.campDebug.rules, target = rules.targets[Math.min(rules.targets.length - 1, G.sys.world.progress.camp.active.checkpoint)];
                const direction = pl.pos.clone().set(target.x - pl.pos.x, target.y - pl.pos.y - 1.3, target.z - pl.pos.z).normalize();
                return { time: G.time.now, model: pl.modelId, clip: a.clip, clipTime: a.clipTime, hook: !!pl.combat,
                  barrelDirection: axis.toArray(), targetDot: axis.dot(direction),
                  modelClips: G.assets.model(pl.modelId).animations.map(c => c.name),
                  motionClips: (pl.motion?.animations || G.assets.model(pl.modelId).animations).map(c => c.name) };
              },
            };
            G.events.on('rifle:fire', e => __rangeTest.shots.push({ ...e, at: G.time.now }));
            G.events.on('stars:found', e => __rangeTest.found.push({ ...e, at: G.time.now }));
            window.__rangePointers = [];
            window.addEventListener('pointerdown', e => __rangePointers.push({ type: e.pointerType, trusted: e.isTrusted, target: e.target.closest('button')?.className || e.target.className }), true);
          });
        };
        const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
        const centre = async selector => {
          const b = await page.locator(selector).boundingBox(); if (!b) throw new Error('Missing touch target ' + selector);
          return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 };
        };
        const touchReady = async () => {
          const p = await centre('.tb.ctx'); await touch('touchStart', [p]);
          await page.evaluate(() => __rangeTest.ticks(2)); await touch('touchEnd', []);
          await page.evaluate(() => __rangeTest.ticks(3));
          check(await page.evaluate(() => __hs.G.sys.world.campView.phase !== 'ready'), 'trusted touch activates the ready button');
        };
        const touchFirstAction = async sky => {
          await page.evaluate(sky => __hs.until(g => sky ? !!g.sys.stars.active : g.sys.steady.activeRequest?.kind === 'hold' && g.sys.combat.ui.mode === 'rifle', 1500), sky);
          const action = await centre(sky ? '.tb.eye' : '.tb.ctx'), look = { x: 500, y: 245, id: 2 };
          const initial = await page.evaluate(() => ({ checkpoint: __hs.G.sys.world.progress.camp.active.checkpoint, shots: __rangeTest.shots.length }));
          await touch('touchStart', [action]); await page.evaluate(() => __rangeTest.ticks(2));
          await touch('touchStart', [action, look]);
          let snapped = false, last;
          for (let frame = 0; frame < 150; frame++) {
            last = await page.evaluate(sky => {
              const G = __hs.G, run = G.sys.world.progress.camp.active;
              const p = sky ? G.world.sky.stars.dir('polaris', G.camera.position.clone()) : G.sys.world.campDebug.rules.targets[run.checkpoint];
              return { look: __rangeTest.look(p, sky), yaw: G.actors.cam.yaw, pitch: G.actors.cam.pitch,
                progress: G.sys.stars.active?.progress || 0, checkpoint: run.checkpoint,
                hold: G.sys.combat.ui.hold, error: sky ? 0 : G.actors.cam.aimError(p), device: G.input.device };
            }, sky);
            if (sky && last.checkpoint > initial.checkpoint) break;
            if (!snapped && (sky ? last.progress >= .25 && last.progress < 1 : last.hold === 'combat.rifle.fire' && last.error < .004)) {
              if (!sky) await page.evaluate(() => __rangeTest.ticks(48)); // Show a settled held aim and its release label.
              if (!sky && args.includes('--pose-probe')) {
                result.poseProbe = [];
                for (const frames of [0, 60, 120, 180]) {
                  if (frames) await page.evaluate(n => __rangeTest.ticks(n), frames);
                  result.poseProbe.push(await page.evaluate(() => __rangeTest.pose()));
                }
              }
              if (!sky) result.heldPose = await page.evaluate(() => __rangeTest.pose());
              await page.screenshot({ path: path.join(OUT, sky ? 'range-stars-touch-sky.png' : 'range-shoot-touch-aim.png') });
              snapped = true;
              if (!sky) break;
            }
            look.x += last.look.x * 844 / Math.PI; look.y -= last.look.y * 390 * 1.5 / Math.PI;
            if (look.x < 10 || look.x > 834 || look.y < 10 || look.y > 380) {
              await touch('touchEnd', [action]); look.x = 500; look.y = 245; await touch('touchStart', [action, look]);
            }
            await touch('touchMove', [action, look]); await page.evaluate(() => __rangeTest.ticks(3));
          }
          await touch('touchEnd', []); await page.evaluate(() => __rangeTest.ticks(3));
          if (!sky) await page.evaluate(n => __hs.until(() => __rangeTest.shots.length > n, 90), initial.shots);
          const outcome = await page.evaluate(sky => sky ? { checkpoint: __hs.G.sys.world.progress.camp.active.checkpoint, found: __rangeTest.found } : __rangeTest.shots.at(-1), sky);
          check(snapped && (sky ? outcome.checkpoint === initial.checkpoint + 1 : outcome?.hit), sky ? 'trusted eye hold and look drag find the star' : 'trusted look drag, steady hold and release hit the target', { last, outcome });
          check(await page.evaluate(() => __rangePointers.length >= 3 && __rangePointers.every(e => e.type === 'touch' && e.trusted)), 'action went through trusted touch pointer handlers', await page.evaluate(() => __rangePointers));
          await page.evaluate(() => __rangeTest.ticks(35));
          if (!sky) {
            await page.evaluate(() => __rangeTest.ticks(50));
            result.reloadPose = await page.evaluate(() => __rangeTest.pose());
            await page.screenshot({ path: path.join(OUT, 'range-shoot-touch-reload.png') });
            check(result.heldPose.motionClips.includes('aim') && result.reloadPose.motionClips.includes('reload') && result.reloadPose.clip === 'reload' && result.reloadPose.clipTime > .1,
              'guest has real native aim and reload motion, without clip fallback', { held: result.heldPose, reload: result.reloadPose });
          }
          return outcome;
        };
        const deferReloadResume = async () => {
          await page.evaluate(async () => { __hs.input({ press: ['pause'], hold: [] }); await __hs.step(2); });
          const paused = await page.evaluate(() => ({ run: { ...__hs.G.sys.world.progress.camp.active }, paused: __hs.G.time.scale === 0 }));
          await page.evaluate(() => __hs.step(180));
          check(await page.evaluate(t => __hs.G.sys.world.progress.camp.active.elapsed === t, paused.run.elapsed), 'pause freezes activity time', paused);
          const deferText = await page.evaluate(() => __hs.G.t('w.camp.defer'));
          await page.getByRole('button', { name: deferText, exact: true }).click();
          await page.evaluate(() => __hs.until(g => g.state.beat === 'w_free' && g.state.mode === 'play', 1800));
          const deferred = await page.evaluate(() => ({ ...__hs.G.sys.world.progress.camp.active }));
          const clean = await page.evaluate(() => ({ cameraSky: __hs.G.actors.cam.sky, combatHook: !!__hs.G.actors.player.combat,
            props: ['campRangeBoards', 'campRangePoles', 'campStarCairn'].map(n => __hs.G.scene.getObjectByName(n)?.count) }));
          check(!clean.cameraSky && !clean.combatHook && clean.props.every(n => n === 0), 'defer clears activity props and camera', clean);
          await page.reload({ waitUntil: 'load' });
          await waitForWorld();
          await page.evaluate(() => __hs.until(g => g.state.beat === 'w_free' && g.state.mode === 'play', 12000));
          const restored = await page.evaluate(() => ({ ...__hs.G.sys.world.progress.camp.active }));
          check(JSON.stringify(deferred) === JSON.stringify(restored), 'deferred attempt, seed, mistakes and clock survive reload', { deferred, restored });
          await page.evaluate(activity => __hs.G.sys.world.openProgress(activity), id);
          await page.locator(`[data-activity="${id}"][data-tier="${tier}"]`).first().click();
          await install();
          check(await page.evaluate(n => __hs.G.sys.world.progress.camp.active.attemptId === n, deferred.attemptId), 'resume preserves attempt token');
          const resumed = await page.evaluate(() => ({ run: { ...__hs.G.sys.world.progress.camp.active }, rules: __hs.G.sys.world.campDebug.rules }));
          check(JSON.stringify(resumed.rules) === JSON.stringify(result.ready.rules), 'resume reconstructs the same seeded course', resumed.rules);
          await page.evaluate(() => __rangeTest.ready());
          return { deferred, resumed };
        };
        await page.goto(base + '/world.html?test=1&q=low&seed=1899', { waitUntil: 'load' });
        await install();
        result.ready = await page.evaluate(() => ({ state: __hs.state(), fastText: __hs.G.state.fastText, run: { ...__hs.G.sys.world.progress.camp.active }, rules: __hs.G.sys.world.campDebug.rules }));
        await page.evaluate(() => __rangeTest.ticks(180));
        check(await page.evaluate(() => __hs.G.sys.world.progress.camp.active.elapsed === 0), 'explanation clock stays stopped');
        if (id === 'stars') {
          const at = await page.evaluate(async () => {
            const p = __hs.G.actors.player.pos, before = { x: p.x, z: p.z };
            await __rangeTest.ticks(90, () => ({ move: { x: 0, y: .65 }, hold: [] }));
            return { before, after: { x: p.x, z: p.z }, elapsed: __hs.G.sys.world.progress.camp.active.elapsed };
          });
          check(Math.hypot(at.after.x - at.before.x, at.after.z - at.before.z) < .01 && at.elapsed === 0, 'untimed ready explanation cannot pre-walk the course', at);
        }
        if (touchCase) await touchReady(); else await page.evaluate(() => __rangeTest.ready());
        if (id === 'shoot') {
          if (touchCase) await touchFirstAction(false);
          if (name === 'shoot-basic') {
            const miss = await page.evaluate(() => __rangeTest.shot(true)); check(!miss.hit, 'a deliberately wide shot misses', miss);
            // Pause, save a defer, reload, and resume through the real activity panel.
            const resume = await deferReloadResume();
            check(resume.deferred.reloading === true, 'unfinished native reload is persisted', resume.deferred);
            await page.evaluate(() => __hs.until(g => g.sys.world.campView?.phase === 'aim', 300));
            const assisted = await page.evaluate(() => ({ ...__hs.G.sys.world.progress.camp.active }));
            check(assisted.assisted && !assisted.reloading, 'resuming skipped reload is explicitly assisted before the next shot', assisted);
            // Fail storage on the next actual shot; the checkpoint must wait for context retry.
            await page.evaluate(() => { window.__realSetItem = Storage.prototype.setItem; window.__failRangeSave = true; Storage.prototype.setItem = function(k, v) { if (__failRangeSave && k.startsWith('hs1899.world')) throw new Error('acceptance storage failure'); return __realSetItem.call(this, k, v); }; });
            const hit = await page.evaluate(() => __rangeTest.shot()); check(hit.hit, 'normal aim and release hits target', hit);
            await page.evaluate(() => __hs.until(g => g.sys.interact.current?.id === 'w_camp_range_save', 900));
            const saveTime = await page.evaluate(() => __hs.G.sys.world.progress.camp.active.elapsed);
            await page.evaluate(() => __hs.step(120));
            check(await page.evaluate(t => __hs.G.sys.world.progress.camp.active.elapsed === t, saveTime), 'failed-save retry freezes activity clock');
            await page.evaluate(async () => { __failRangeSave = false; __hs.input({ press: ['interact'], hold: [] }); await __hs.step(3); Storage.prototype.setItem = __realSetItem; });
          }
          const allMiss = name === 'shoot-fail';
          for (let shot = 0; shot < 8; shot++) {
            const run = await page.evaluate(() => __hs.G.sys.world.progress.camp.active);
            if (!run || run.checkpoint >= (tier === 2 ? 5 : 3) || run.errors >= (tier === 2 ? 3 : 4)) break;
            const outcome = await page.evaluate(miss => __rangeTest.shot(miss), allMiss);
            check(outcome.hit === !allMiss, 'native shot outcome', outcome);
            if (name === 'shoot-advanced' && shot === 0) await page.screenshot({ path: path.join(OUT, 'range-shoot.png') });
          }
        } else {
          if (name === 'stars-recovery') {
            const wrong = await page.evaluate(() => __rangeTest.findStar(true));
            check(wrong.after === 0 && wrong.errors === 1, 'decoy gaze records a mistake without completing discovery', wrong);
          }
          for (let leg = 0; leg < (tier === 2 ? 2 : 1); leg++) {
            if (name === 'stars-advanced') {
              const preview = await page.evaluate(() => __rangeTest.previewStar());
              check(preview.cameraSky && preview.progress > 0 && preview.progress < 1, 'actual sky and eye dwell are visible before discovery', preview);
              await page.screenshot({ path: path.join(OUT, `range-stars-sky-${preview.star}.png`) });
            }
            if (touchCase) await touchFirstAction(true);
            else {
              const found = await page.evaluate(() => __rangeTest.findStar()); check(found.after === found.before + 1, 'native star dwell advances discovery only', found);
            }
            if (name === 'stars-basic') await page.screenshot({ path: path.join(OUT, 'range-stars-found.png') });
            if (name === 'stars-recovery') {
              const off = await page.evaluate(() => __rangeTest.offCourse());
              check(off.after === off.before + 1 && off.checkpoint === 1, 'real off-course walking records one corridor error', off);
              await page.evaluate(() => __rangeTest.ticks(20, () => ({ move: { x: 0, y: 0 }, hold: ['firasa'] })));
              check(await page.evaluate(() => __hs.G.actors.cam.sky), 'walking supports a real eye-held sky recheck');
              await deferReloadResume();
              check(await page.evaluate(() => __hs.G.sys.world.progress.camp.active.checkpoint === 1 && !__hs.G.sys.stars.active), 'resume skips completed discovery and returns to saved walk checkpoint');
            }
            if (name === 'stars-advanced' && leg === 0) {
              const partial = await page.evaluate(() => __rangeTest.walkLeg(8));
              check(partial.after === partial.before, 'walking approaches the cairn before completing the checkpoint', partial);
              await page.evaluate(async () => {
                // A normal stopped look to one side exposes the cairn beside the
                // third-person actor; movement still follows the saved star bearing.
                await __rangeTest.ticks(10, () => ({ move: { x: 0, y: 0 }, look: { x: .025, y: 0 }, hold: [] }));
              });
              await page.screenshot({ path: path.join(OUT, 'range-stars-walking.png') });
            }
            const walked = await page.evaluate(() => __rangeTest.walkLeg());
            check(walked.after === walked.before + 1 || walked.after === true, 'real movement reaches the star cairn', walked);
          }
        }
        await page.evaluate(() => __hs.until(g => !!g.sys.world.lastReceipt && g.state.beat === 'w_free', 2400));
        result.end = await page.evaluate(() => ({ receipt: __hs.G.sys.world.lastReceipt, state: __hs.state(), shots: __rangeTest.shots, found: __rangeTest.found,
          travelled: __rangeTest.travelled, cameraSky: __hs.G.actors.cam.sky, combatHook: !!__hs.G.actors.player.combat,
          rangeVisible: ['campRangeBoards', 'campRangePoles', 'campStarCairn'].map(n => __hs.G.scene.getObjectByName(n)?.count), errors: __hs.errors,
          story: localStorage.getItem('hs1899.save.v1') }));
        check(result.end.receipt?.completed === (name !== 'shoot-fail'), 'persisted activity result', result.end.receipt);
        if (name === 'shoot-fail') check(result.end.receipt.reason === 'misses', 'miss limit has its own failure reason');
        if (name === 'shoot-basic') check(result.end.receipt.errors === 1 && !result.end.receipt.clean, 'miss survives defer and prevents mastery');
        if (name === 'stars-recovery') check(result.end.receipt.errors === 2 && !result.end.receipt.clean, 'both navigation mistakes survive resume and prevent mastery');
        check(!result.end.cameraSky && !result.end.combatHook && result.end.rangeVisible.every(n => n === 0), 'props and camera clean up after activity', result.end);
        check(!errors.length && !result.end.errors.length, 'no runtime errors', { page: errors, game: result.end.errors });
        check(result.end.story === '{"v":2,"chapter":1,"beat":"c1_fire","flags":{}}', 'story save remains separate');
        if (name === 'shoot-basic') {
          const released = await page.evaluate(() => {
            const G = __hs.G, released = [];
            const batches = G.scene.children.filter(o => o.isInstancedMesh && o.name.startsWith('camp'));
            for (const batch of batches) batch.addEventListener('dispose', () => released.push(batch.name));
            G.world.level.unload();
            return { expected: batches.map(o => o.name).sort(), actual: released.sort() };
          });
          check(released.expected.length === 7 && JSON.stringify(released.actual) === JSON.stringify(released.expected),
            'unloading the region disposes every course instance batch exactly once', released);
        }
        result.pass = true;
      } catch (e) { result.error = String(e.stack || e); console.error(name, result.error); try { await page.screenshot({ path: path.join(OUT, 'range-error-' + name + '.png') }); } catch {} }
      finally { await Promise.allSettled(responseJobs); saveReport(); await context.close(); }
      console.log(name + ': ' + (result.pass ? 'PASS' : 'FAIL'));
    }
  } finally { await browser.close(); server.close(); saveReport(); }
  if (Object.values(report.cases).some(v => !v.pass)) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
