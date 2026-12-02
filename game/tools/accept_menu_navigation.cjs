#!/usr/bin/env node
/** Exercise both normal entry points with trusted touch and keyboard. Run after tools/build.mjs. */
const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');

(async () => {
  const { createServer } = await import('./serve.mjs');
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = process.argv.includes('--webkit')
      ? await webkit.launch({ executablePath: process.env.HS_WEBKIT_EXECUTABLE })
      : await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    for (const world of [false, true]) {
      const viewport = world ? { width: 390, height: 844 } : { width: 568, height: 320 };
      const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true });
      try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.setDefaultTimeout(60000);
        const menu = id => page.locator('.menu.on[data-id="' + id + '"]:visible');
        const button = (id, name) => menu(id).getByRole('button', { name, exact: true });
        const focused = el => el.evaluate(node => document.activeElement === node);
        const back = () => page.keyboard.press('Escape');
        await page.goto(origin + (world ? '/world.html?q=low' : '/?q=low'));
        if (!world) {
          await menu('title').waitFor();
          assert.ok(await focused(menu('title').locator('.primary')));
          await button('title', 'الفصول').tap();
          assert.ok(await menu('chapters').locator('.ch.lock').count() > 0);
          assert.equal(await menu('chapters').locator('.ch.lock:enabled').count(), 0);
          await button('chapters', 'رجوع').waitFor();
          await back();
          assert.ok(await focused(button('title', 'الفصول')));
        }
        const parent = world ? 'pause' : 'title';
        const pause = page.getByRole('button', { name: 'استراحة', exact: true });
        if (world) await pause.tap();
        const settings = button(parent, 'الإعدادات');
        await settings.focus();
        await page.keyboard.press('Enter');
        const dock = menu('settings');
        await dock.waitFor();
        assert.equal(await dock.getAttribute('role'), 'dialog');
        await dock.getByRole('button', { name: 'أكبر', exact: true }).tap();
        const av = dock.getByRole('tab').first();
        await av.focus();
        await page.keyboard.press('ArrowLeft');
        assert.equal(await dock.getByRole('tab').nth(1).getAttribute('aria-selected'), 'true');
        const guide = button('settings', 'طريقة اللعب');
        await guide.tap();
        await menu('controls').waitFor();
        const fits = await menu('controls').locator('.guide-list').evaluate(el => el.scrollWidth <= el.clientWidth + 1);
        assert.ok(fits, 'Control descriptions must fit across the screen at the largest text size');
        await button('controls', 'بلوحة المفاتيح').tap();
        assert.match(await menu('controls').innerText(), /WASD/);
        assert.equal(await menu('controls').getByText('القتال', { exact: true }).count(), world ? 0 : 1);
        await button('controls', 'باللمس').focus();
        await page.keyboard.press('Shift+Tab');
        assert.ok(await focused(menu('controls').locator('.hdr-back'))); // last in DOM, sits in the header
        await page.keyboard.press('Tab');
        assert.ok(await focused(button('controls', 'باللمس')));
        await back();
        assert.ok(await focused(guide));
        await dock.getByRole('tab').last().tap();
        const save = button('settings', 'رمز الحفظ');
        await save.tap();
        await button('code', 'أدخل رمزًا').tap();
        const field = menu('code').getByRole('textbox');
        await field.fill('P 123');
        assert.equal(await field.inputValue(), 'P 123');
        await back();
        assert.ok(await focused(save));
        await back();
        assert.ok(await focused(settings));
        if (!world) {
          await menu('title').locator('.primary').tap();
          await pause.tap();
        }
        const pauseGuide = button('pause', 'طريقة اللعب');
        await pauseGuide.tap();
        await menu('controls').waitFor();
        await button('controls', 'باللمس').tap();
        assert.equal(await button('controls', 'باللمس').getAttribute('aria-pressed'), 'true');
        await page.goBack({ waitUntil: 'commit' });
        await menu('pause').waitFor();
        assert.ok(await focused(pauseGuide));
        await back();
        await menu('pause').waitFor({ state: 'hidden' });
        await pause.waitFor();
        const turned = world ? { width: 568, height: 320 } : { width: 390, height: 844 };
        await page.setViewportSize(turned);
        await page.waitForFunction(([w, h]) => {
          const stage = document.getElementById('stage');
          return stage.offsetWidth === Math.max(w, h) && stage.offsetHeight === Math.min(w, h)
            && stage.classList.contains('rot') === (h > w);
        }, [turned.width, turned.height]);
        await pause.tap();
        await button('pause', 'أكمل').tap();
        await pause.waitFor();
        assert.deepEqual(errors, []);
        console.log(JSON.stringify({ route: world ? 'world' : 'story', viewport, pass: true }));
      } finally { await context.close(); }
    }
  } finally { await browser?.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
