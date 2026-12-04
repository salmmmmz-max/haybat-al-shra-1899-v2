#!/usr/bin/env node
/** Run against a production build. Use --webkit for WebKit and optionally HS_WEBKIT_EXECUTABLE. */
const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');

(async () => {
  const { createServer } = await import('./serve.mjs');
  const { readStory, STORY_KEY, STORY_BACKUP } = await import('../src/core/save.js');
  const { freshWorld, seal, COPY_KEYS } = await import('../src/systems/worldsave.js');
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = process.argv.includes('--webkit')
      ? await webkit.launch({ executablePath: process.env.HS_WEBKIT_EXECUTABLE })
      : await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const current = readStory({ v: 2, chapter: 2, beat: 'c2_ration', unlocked: 4, flags: { ration: 'elder' } });
    const copies = { [STORY_KEY]: JSON.stringify(current), [STORY_BACKUP]: JSON.stringify({ ...current, beat: 'c2_wall' }) };
    COPY_KEYS.forEach((key, i) => {
      const world = freshWorld();
      world.seq = 12 - i; world.progress.day = 3 - i; world.progress.stage = 'free';
      copies[key] = seal(world);
    });
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true,
      serviceWorkers: 'block', storageState: { cookies: [], origins: [{ origin,
        localStorage: Object.entries(copies).map(([name, value]) => ({ name, value })) }] } });
    const page = await ctx.newPage(), errors = [], requests = [];
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => errors.push(error.message));
    let blocked = true;
    await ctx.route(/\/chunks\/settings-controls-[\w-]+\.js(?:\?|$)/, async route => {
      const url = new URL(route.request().url());
      requests.push(url.pathname + url.search);
      if (!blocked) return route.continue();
      blocked = false;
      return route.abort('internetdisconnected');
    });
    await page.goto(origin + '/?q=low');
    const title = page.locator('.menu.on[data-id="title"]');
    const settingsButton = title.getByRole('button', { name: 'الإعدادات', exact: true });
    await settingsButton.waitFor();
    for (const entry of ['/', '/world.html']) {
      const html = await (await ctx.request.get(origin + entry)).text();
      const paths = await page.evaluate(text => {
        const doc = new DOMParser().parseFromString(text, 'text/html');
        const script = doc.querySelector('script[type="module"][data-model-loader][data-settings-controls]');
        return script && [script.dataset.modelLoader, script.dataset.settingsControls];
      }, html);
      assert.ok(paths, 'Both loaders must remain available on ' + entry);
      assert.match(paths[0], /^chunks\/model-loader-[\w-]+\.js$/);
      assert.match(paths[1], /^chunks\/settings-controls-[\w-]+\.js$/);
      for (const asset of paths) assert.equal((await ctx.request.head(origin + '/' + asset)).status(), 200, asset);
    }
    const readCopies = () => page.evaluate(keys => Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])), Object.keys(copies));
    assert.deepEqual(await readCopies(), copies);
    const documentStart = await page.evaluate(() => performance.timeOrigin);
    const failed = page.waitForEvent('requestfailed', req => req.url().includes('/settings-controls-'));
    await settingsButton.tap();
    await failed;
    await title.waitFor();
    assert.deepEqual(await readCopies(), copies);
    await settingsButton.tap();
    const settings = page.locator('.menu.on[data-id="settings"]');
    await settings.locator('.setgrid input').first().waitFor({ state: 'attached' });
    assert.equal(await page.evaluate(() => performance.timeOrigin), documentStart, 'Retry should keep this page');
    assert.equal(requests.length, 2);
    assert.equal(requests[1], requests[0] + '?retry=1');
    await settings.getByRole('button', { name: 'رجوع', exact: true }).tap();
    await title.waitFor();
    assert.ok(await settingsButton.evaluate(button => document.activeElement === button), 'Restore title focus');
    assert.deepEqual(await readCopies(), copies);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ browser: browser.version(), requests, preservedCopies: Object.keys(copies), pass: true }));
  } finally { await browser?.close(); server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
