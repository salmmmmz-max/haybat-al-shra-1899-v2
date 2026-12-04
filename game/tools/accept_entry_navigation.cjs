#!/usr/bin/env node
/** Follow the real title → activity → world → story routes with touch, preserving all three saves.
 * Run after a production build. --shots DIR keeps the two small-screen title captures. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const { createServer } = await import('./serve.mjs');
  const { freshWorld, seal, unseal, COPY_KEYS } = await import('../src/systems/worldsave.js');
  const { refreshTasks } = await import('../src/systems/world-progress.js');
  const { STORY_KEY, readStory } = await import('../src/core/save.js');
  const shotArg = process.argv.indexOf('--shots');
  const shots = shotArg < 0 ? null : process.argv[shotArg + 1];
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    for (const viewport of [{ width: 568, height: 320 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
      try {
        const page = await context.newPage(), errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.setDefaultTimeout(60000);
        const menu = id => page.locator('.menu.on[data-id="' + id + '"]:visible');
        const button = (id, name) => menu(id).getByRole('button', { name, exact: true });
        const read = key => page.evaluate(k => localStorage.getItem(k), key);
        const pauseToTitle = async () => {
          await page.getByRole('button', { name: 'استراحة', exact: true }).tap();
          await button('pause', 'القائمة الرئيسية').tap();
          await menu('title').waitFor();
        };
        const story = readStory({ v: 2, chapter: 3, beat: 'c3_fire', flags: { ration: 'elder' }, unlocked: 4,
          settings: { textScale: 1.3, quality: 'low' } });
        const world = freshWorld();
        world.character = { name: 'عوّاد', preset: 2 };
        world.profile.settings = { ...story.settings };
        Object.assign(world.progress, { day: 2, phase: 'morning', stage: 'free' });
        refreshTasks(world.progress);
        const blank = origin + '/entry-blank';
        await context.route(blank, route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }));
        await page.goto(blank);
        await page.evaluate(rows => rows.forEach(([k, v]) => localStorage.setItem(k, v)),
          [[STORY_KEY, JSON.stringify(story)], ...COPY_KEYS.map(key => [key, seal(world)])]);
        const storyBefore = await read(STORY_KEY), worldBefore = await read(COPY_KEYS[0]);
        await page.goto(origin + '/?q=low');
        await menu('title').waitFor();
        await page.evaluate(() => document.fonts.ready);
        if (shots) await page.screenshot({ path: path.join(shots, 'title-' + viewport.width + '.png') });
        const fit = await menu('title').locator('button').evaluateAll(buttons => buttons.map(el => {
          const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { label: el.textContent, visible: r.x >= 0 && r.y >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
            fitsText: el.scrollWidth <= el.clientWidth + 1, reachable: hit === el || el.contains(hit) };
        }));
        assert.ok(fit.every(row => row.visible && row.fitsText && row.reachable), JSON.stringify(fit));
        assert.equal(await button('title', 'أكمل الرحلة').count(), 1);
        assert.equal(await button('title', 'العالم').count(), 1);

        await button('title', 'أنشطة المضرب').tap();
        assert.match(await menu('activities').innerText(), /تجربة مستقلة/);
        await page.keyboard.press('Escape');
        assert.ok(await button('title', 'أنشطة المضرب').evaluate(el => document.activeElement === el));
        await button('title', 'أنشطة المضرب').tap();
        await button('activities', 'جرّب الأنشطة').tap();
        await page.waitForURL(url => url.pathname === '/world.html' && url.searchParams.get('try') === 'camp');
        await menu('w-progress').waitFor();
        assert.equal(await read(STORY_KEY), storyBefore);
        assert.equal(await read(COPY_KEYS[0]), worldBefore);
        assert.ok(await read('hs1899.trial.camp'));
        // Launch an actual activity through the board, then leave it saved and unfinished.
        const guard = menu('w-progress').locator('button[data-activity="guard"][data-tier="1"]').first();
        await guard.scrollIntoViewIfNeeded();
        await guard.tap();
        await menu('w-progress').waitFor({ state: 'hidden' });
        await page.getByRole('button', { name: 'ابدأ الحراسة', exact: true }).waitFor();
        if (shots) await page.screenshot({ path: path.join(shots, 'guard-entry-' + viewport.width + '.png') });
        await pauseToTitle();
        assert.equal(unseal(await read('hs1899.trial.camp')).progress.camp.active?.id, 'guard');
        assert.match(await menu('title').innerText(), /تجربة مستقلة عن رحلتك في العالم/);
        await button('title', 'ادخل العالم').tap();
        await page.waitForURL(url => url.pathname === '/world.html' && !url.searchParams.has('try'));
        await page.getByRole('button', { name: 'يومي في المضرب', exact: true }).waitFor();
        await pauseToTitle();
        const resumed = unseal(await read(COPY_KEYS[0]));
        assert.equal(resumed.character.name, 'عوّاد');
        assert.equal(resumed.progress.day, 2);
        assert.equal(resumed.progress.camp.active, null);
        assert.equal(await read(STORY_KEY), storyBefore);

        // A failed write must keep the page and show the reason before a cross-entry exit.
        const savedWorld = await read(COPY_KEYS[0]), worldURL = page.url();
        await page.evaluate(() => {
          window.__entryStorageSet = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (key.startsWith('hs1899.world.')) throw new DOMException('entry acceptance', 'QuotaExceededError');
            return window.__entryStorageSet.call(this, key, value);
          };
        });
        await button('title', 'رحلة ضاري').tap();
        await menu('title').getByRole('alert').waitFor();
        assert.equal(page.url(), worldURL);
        assert.equal(await read(COPY_KEYS[0]), savedWorld);
        await page.evaluate(() => { Storage.prototype.setItem = window.__entryStorageSet; delete window.__entryStorageSet; });
        await button('title', 'رحلة ضاري').tap();
        await page.waitForURL(url => url.pathname === '/');
        await menu('title').waitFor();
        assert.equal(await read(STORY_KEY), storyBefore);
        assert.equal(await button('title', 'أكمل الرحلة').count(), 1);

        // The visible normal-world action resumes the real day and leaves the trial separate.
        await button('title', 'العالم').tap();
        await page.waitForURL(url => url.pathname === '/world.html' && !url.searchParams.has('try'));
        await page.getByRole('button', { name: 'يومي في المضرب', exact: true }).waitFor();
        await pauseToTitle();
        assert.equal(unseal(await read(COPY_KEYS[0])).progress.day, 2);
        assert.equal(unseal(await read('hs1899.trial.camp')).progress.camp.active?.id, 'guard');
        assert.equal(await read(STORY_KEY), storyBefore);
        assert.deepEqual(errors, []);
        console.log(JSON.stringify({ viewport, textScale: 1.3, buttons: fit, trialActivity: 'guard', worldDay: 2,
          storyCheckpoint: 'c3_fire', blockedFailedSave: true, pass: true }));
      } finally { await context.close(); }
    }
  } finally { await browser?.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
