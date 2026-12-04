#!/usr/bin/env node
/** Three nights through ordinary movement, held touch, dialogue taps and menu actions.
 * Seed only the initial world. No progression setters or beat jumps are used.
 * DEV build required. --broken replaces advanceDay with a failed save; this run must fail.
 * --shots DIR --json FILE --landscape-only are optional. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const args = process.argv.slice(2), has = key => args.includes('--' + key);
const arg = (key, fallback) => { const i = args.indexOf('--' + key); return i < 0 ? fallback : args[i + 1]; };
const shots = arg('shots', '.cache/guest-nights'), json = arg('json', '.cache/guest-nights-results.json');
const report = { pass: false, broken: has('broken'), viewports: [] };

(async () => {
  const { createServer } = await import('./serve.mjs');
  const { freshWorld, seal, unseal, COPY_KEYS } = await import('../src/systems/worldsave.js');
  const { refreshTasks } = await import('../src/systems/world-progress.js');
  const { readStory, STORY_KEY } = await import('../src/core/save.js');
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  fs.mkdirSync(shots, { recursive: true });
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const views = has('landscape-only') ? [{ width: 568, height: 320 }] : [{ width: 568, height: 320 }, { width: 390, height: 844 }];
    for (const viewport of views) {
      const companion = viewport.width === 568;
      const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'ar-SA' });
      try {
        const page = await context.newPage(), errors = [], allLines = [], allCards = [], peak = { calls: 0, triangles: 0 };
        page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(180000);
        page.on('pageerror', error => errors.push(error.message));
        const cdp = await context.newCDPSession(page);
        const step = n => page.evaluate(n => __hs.step(n), n);
        const state = async () => {
          const snapshot = await page.evaluate(() => {
          const G = __hs.G, W = G.sys.world;
          return { beat: G.state.beat, mode: G.state.mode, day: W.progress.day, guest: W.progress.guest,
            choosing: G.ui.dialogue.choosing, card: G.ui.cards.up, interact: G.sys.interact.current?.id,
            lines: window.__guestLog.lines, cards: window.__guestLog.cards,
            errors: __hs.errors, render: { calls: G.renderer.info.render.calls, triangles: G.renderer.info.render.triangles },
            position: { x: G.actors.player.pos.x, z: G.actors.player.pos.z } };
          });
          peak.calls = Math.max(peak.calls, snapshot.render.calls); peak.triangles = Math.max(peak.triangles, snapshot.render.triangles);
          return snapshot;
        };
        const read = key => page.evaluate(key => localStorage.getItem(key), key);
        const saved = async () => unseal(await read(COPY_KEYS[0]));
        const collect = async () => {
          const s = await state(); allLines.push(...s.lines); allCards.push(...s.cards);
        };
        const open = async () => {
          await page.goto(base + '/world.html?test=1&q=low', { waitUntil: 'load' });
          await page.waitForFunction(() => window.__hs?.G.sys.world?.loaded && __hs.G.state.beat === 'w_free', null, { timeout: 180000 });
          await page.evaluate(broken => {
            const G = __hs.G;
            G.state.fastText = false; G.state.autoPlay = false;
            window.__guestLog = { lines: [], cards: [] };
            G.events.on('dialogue:line', e => __guestLog.lines.push({ id: e.id, text: e.text, who: e.who }));
            G.events.on('card:show', e => __guestLog.cards.push(e.id));
            if (broken) G.sys.world.advanceDay = () => false;
          }, has('broken'));
          await step(90);
        };
        const menu = () => page.locator('.menu.on[data-id="w-progress"]');
        const openStory = async () => {
          if (!await menu().isVisible()) {
            await page.getByRole('button', { name: 'يومي في المضرب', exact: true }).tap(); await step(2);
          }
          await menu().getByRole('tab', { name: 'ليالي الضيافة', exact: true }).tap(); await step(2);
        };
        const fit = async selector => page.locator(selector).evaluateAll(nodes => nodes.filter(el => el.getClientRects().length).map(el => {
          const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { text: el.textContent.trim(), width: r.width, height: r.height,
            inside: r.x >= -1 && r.y >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
            reachable: hit === el || el.contains(hit), fitsText: el.scrollWidth <= el.clientWidth + 1 };
        }));
        const touchHold = async (locator, ticks) => {
          const rect = await locator.boundingBox(); assert.ok(rect, 'touch action is visible');
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }] });
          await step(ticks);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await step(3);
        };
        const sleep = async () => {
          assert.equal((await state()).beat, 'w_free');
          // Walking uses the same stick feed as normal play. There is no warp after the initial fixture.
          const atFire = await page.evaluate(async () => {
            const G = __hs.G, fire = G.world.level.current.poi('fire');
            for (let i = 0; i < 100; i++) {
              if (G.sys.interact.current?.id === 'w_sleep') {
                G.input.feed({ move: { x: 0, y: 0 }, hold: [] }); await __hs.step(15); return true;
              }
              __hs.bot.steer(fire, 0.5); await __hs.step(6);
            }
            G.input.feed({ move: { x: 0, y: 0 }, hold: [] }); return false;
          });
          assert.ok(atFire, 'the ordinary context action reaches the fire');
          await touchHold(page.getByRole('button', { name: 'نم عند النار', exact: true }), 70);
          assert.ok(await page.evaluate(async () => (await __hs.until(G => G.state.beat === 'w_sleep', 300)) >= 0), 'held touch enters the night beat');
        };
        const drive = async goal => {
          for (let i = 0; i < 150; i++) {
            const s = await state();
            if (goal === 'choice' && s.choosing || goal === 'free' && s.beat === 'w_free' && s.mode === 'play' ||
                goal === 'retry' && s.interact === 'w_guest_sleep_save' || goal === 'card' && s.card && s.cards.includes('w_guest_departure') ||
                goal === 'mud' && s.mode === 'dialogue' && s.lines.at(-1)?.id === 'w.guest.end.mud') return s;
            assert.deepEqual(s.errors, [], 'no game exception');
            if (s.interact === 'w_guest_sleep_save' && goal !== 'retry') assert.fail('night did not advance: unexpected save retry');
            if (s.choosing) assert.fail('unexpected choice while waiting for ' + goal);
            if (s.mode === 'dialogue' && !s.card && await page.locator('.dlg:not(.hidden)').isVisible()) {
              await page.locator('.dlg:not(.hidden)').tap();
            }
            await step(30);
          }
          assert.fail('timed out waiting for ' + goal + ': ' + JSON.stringify(await state()));
        };
        const choose = async label => {
          await step(50); // normal, unmodified 0.7 s decision input lock
          await page.locator('.choices:not(.hidden)').getByRole('button', { name: label, exact: true }).tap();
          await step(3);
        };
        const shot = name => page.screenshot({ path: path.join(shots, 'guest-' + name + '-' + viewport.width + '.png'), timeout: 60000 });

        const start = freshWorld();
        start.character = { name: 'سند', preset: 1 };
        start.profile.settings = { textScale: 1.3, quality: 'low', autoAdvance: false };
        Object.assign(start.progress, { stage: 'free', day: 1, phase: 'morning', standing: 1 });
        start.world.player = { x: 0.6, z: -3, yaw: -2.98 };
        if (companion) for (const id of ['stray', 'ride', 'guard']) start.progress.camp.activities[id].completed = 1;
        refreshTasks(start.progress);
        const story = JSON.stringify(readStory({ v: 2, chapter: 3, beat: 'c3_fire', unlocked: 4, settings: { quality: 'low', textScale: 1.3 } }));
        const trial = seal(freshWorld()), blank = base + '/guest-blank';
        await context.route(blank, route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }));
        await page.goto(blank);
        await page.evaluate(rows => rows.forEach(([key, value]) => localStorage.setItem(key, value)),
          [[STORY_KEY, story], ['hs1899.trial.camp', trial], ['hs1899.trial.camp.b', trial], ...COPY_KEYS.map(key => [key, seal(start)])]);
        await open();
        const retained = (await saved()).progress.camp;

        await sleep(); await drive('choice'); await step(50);
        const waterFit = await fit('.choices:not(.hidden) button');
        assert.equal(waterFit.length, 3);
        assert.ok(waterFit.every(row => row.inside && row.reachable && row.fitsText && Math.min(row.width, row.height) >= 43), JSON.stringify(waterFit));
        await shot('water-choice');
        await choose('أعطيه لفهيد');
        assert.equal((await saved()).progress.guest.bucket, 'fuhaid');
        assert.equal((await saved()).progress.guest.nights, 0);
        await collect(); await open();
        assert.equal((await state()).guest.bucket, 'fuhaid');
        await sleep(); await drive('free');
        let done = await saved();
        assert.equal(done.progress.day, 2); assert.equal(done.progress.guest.nights, 1);
        assert.deepEqual(done.progress.guest.history, [{ night: 1, choice: 'fuhaid' }]);
        console.log(JSON.stringify({ viewport, checkpoint: 'first-night-resumed' }));

        await sleep(); await drive('choice'); await choose('أشرب نصيبي');
        assert.equal((await saved()).progress.guest.bucket, 'drink');
        await page.evaluate(() => {
          window.__guestStorageSet = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (key.startsWith('hs1899.world.v1') && typeof value === 'string' && JSON.parse(value.slice(8)).progress.guest.nights === 2) {
              throw new DOMException('guest night acceptance', 'QuotaExceededError');
            }
            return window.__guestStorageSet.call(this, key, value);
          };
        });
        await drive('retry');
        const retryState = await state();
        assert.equal(retryState.day, 2); assert.equal(retryState.guest.nights, 1); assert.equal(retryState.guest.bucket, 'drink');
        assert.equal((await saved()).progress.guest.nights, 1);
        await shot('save-retry');
        await page.evaluate(() => { Storage.prototype.setItem = window.__guestStorageSet; delete window.__guestStorageSet; });
        await touchHold(page.getByRole('button', { name: 'أعد الحفظ', exact: true }), 3);
        await drive('free');
        assert.equal((await saved()).progress.day, 3); assert.equal((await saved()).progress.guest.nights, 2);
        console.log(JSON.stringify({ viewport, checkpoint: 'second-night-retried' }));

        await sleep(); await drive('choice'); await choose('أخلّيه لحوار الوضحا'); await drive('free');
        done = await saved();
        assert.equal(done.progress.day, 4); assert.equal(done.progress.guest.nights, 3); assert.equal(done.progress.guest.ended, false);
        assert.deepEqual(done.progress.guest.history.map(row => row.choice), ['fuhaid', 'drink', 'calf']);
        await openStory(); await shot('three-nights-board');
        await menu().getByRole('button', { name: 'اجلس في مجلس الرحيل', exact: true }).tap();
        await step(3); await drive('mud'); await step(90); await shot('well-mud');
        await drive('card'); await shot('departure');
        assert.equal((await saved()).progress.guest.ended, true);
        const endingLine = companion ? 'w.guest.end.companion' : 'w.guest.end.guest';
        assert.ok((await state()).lines.some(line => line.id === endingLine), 'the correct standing ending played');
        assert.ok((await state()).lines.some(line => line.id === 'w.guest.end.shared'));

        // A reload after the ending save must still expose the card, without replaying the plot.
        await collect(); await open(); await openStory();
        await menu().getByRole('button', { name: 'ارجع لخيارات الرحيل', exact: true }).tap();
        await step(3); await drive('card');
        assert.equal((await state()).lines.filter(line => line.id?.startsWith('w.guest.end.')).length, 0);
        await drive('choice'); await choose('أعيد أيام الضيافة'); await step(90);
        done = await saved();
        assert.equal(done.progress.day, 1); assert.equal(done.progress.guest.nights, 0);
        assert.equal(done.progress.guest.ended, false); assert.equal(done.progress.guest.replay, true);
        assert.deepEqual(done.progress.camp, retained, 'replay keeps all ranks, rewards and activity records');
        assert.equal(done.character.name, 'سند');
        assert.equal(await read(STORY_KEY), story); assert.equal(await read('hs1899.trial.camp'), trial);
        assert.equal(await read('hs1899.trial.camp.b'), trial);
        await collect(); assert.deepEqual(errors, []); assert.deepEqual((await state()).errors, []);
        assert.ok(peak.calls <= 120 && peak.triangles <= 250000, JSON.stringify(peak));
        const result = { build: await page.evaluate(() => __hs.G.sys.world.testerLine().b),
          viewport, renderedStage: await page.evaluate(() => ({ w: __hs.G.stage.w, h: __hs.G.stage.h })), textScale: 1.3,
          companion, waterFit, midNightResume: true, saveFailureHeld: true, thirdMorningDay: 4, endingLine, reopenedSavedCard: true,
          replayPreservedRewards: true, storyAndTrialUnchanged: true, renderPeak: peak, lines: allLines, cards: allCards, pass: true };
        report.viewports.push(result);
        console.log(JSON.stringify({ viewport, companion, pass: true, endingLine, lines: allLines.length }));
      } finally { await context.close(); }
    }
    report.pass = true;
  } finally { await browser?.close(); server.close(); }
})().catch(error => { report.error = error.stack || String(error); console.error(report.error); process.exitCode = 1; })
  .finally(() => { fs.mkdirSync(path.dirname(json), { recursive: true }); fs.writeFileSync(json, JSON.stringify(report, null, 2)); });
