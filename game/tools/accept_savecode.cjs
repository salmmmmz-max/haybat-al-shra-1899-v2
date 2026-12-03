#!/usr/bin/env node
/** Run against a built game. The two normal entry points use isolated browser stores.
 * Load a mid-journey save, export from Settings, start a fresh visit, and restore
 * through the same UI. A changed code must leave storage intact. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const shotArg = process.argv.indexOf('--shots');
  const shots = shotArg < 0 ? null : process.argv[shotArg + 1];
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const { createServer } = await import('./serve.mjs');
  const { freshWorld, seal, COPY_KEYS, unseal } = await import('../src/systems/worldsave.js');
  const { STORY_KEY } = await import('../src/core/save.js');
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const world = freshWorld();
    world.character = { name: 'راكان', preset: 1 };
    Object.assign(world.progress, { day: 2, phase: 'morning', stage: 'free' });
    const story = { v: 2, chapter: 3, beat: 'c3_fire', flags: { ration: 'elder' }, unlocked: 4 };
    for (const mode of ['story', 'world']) {
      const isWorld = mode === 'world';
      const viewport = isWorld ? { width: 390, height: 844 } : { width: 844, height: 390 };
      const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
      try {
        await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
        const page = await ctx.newPage();
        page.setDefaultTimeout(60000);
        const errors = [];
        page.on('console', m => { if (m.type() === 'error') console.error(mode, m.text().slice(0, 160)); });
        page.on('pageerror', error => errors.push(error.message));
        const blank = origin + '/blank';
        await ctx.route(blank, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }));
        await page.goto(blank);
        const entries = [[STORY_KEY, JSON.stringify(story)], ...COPY_KEYS.map(key => [key, seal(world)])];
        await page.evaluate(rows => { for (const [key, value] of rows) localStorage.setItem(key, value); }, entries);
        const target = isWorld ? COPY_KEYS[0] : STORY_KEY;
        const other = isWorld ? STORY_KEY : COPY_KEYS[0];
        const read = key => page.evaluate(k => localStorage.getItem(k), key);
        const untouched = await read(other);
        const tap = name => {
          process.stderr.write(mode + ' · ' + name + '\n');
          return page.locator('.menu.on').getByRole('button', { name, exact: true }).click();
        };
        const open = async () => {
          await page.goto(origin + (isWorld ? '/world.html?q=low' : '/?q=low'));
          if (isWorld) await page.getByRole('button', { name: 'استراحة', exact: true }).click();
          await tap('الإعدادات');
          const tab = page.getByRole('tab', { name: 'القصة والقتال', exact: true });
          if (await tab.isVisible()) await tab.click();
          await tap('رمز الحفظ');
          await page.waitForFunction(() => !!document.querySelector('.menu.on textarea')?.value);
        };
        await open();
        const field = page.getByRole('textbox', { name: 'رمز حفظي' });
        const exported = await field.inputValue();
        assert.match(exported, /^HS1899-/);
        assert.ok(exported.length <= 1500, String(exported.length));
        await tap('انسخ رمز حفظي');
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), exported);
        const bounds = await field.boundingBox();
        assert.ok(bounds.width > 0 && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width + 1 && bounds.y + bounds.height <= viewport.height + 1);
        // Navigate away before clearing, so the world's background save has already happened.
        await page.goto(blank);
        await page.evaluate(keys => { for (const k of keys) localStorage.removeItem(k); }, isWorld ? COPY_KEYS : [STORY_KEY]);
        await open();
        await tap('أدخل رمزًا');
        const edit = page.getByRole('textbox', { name: 'أدخل رمزًا' });
        const before = await read(target);
        await edit.fill(exported.slice(0, -3));
        await tap('راجع الرمز');
        await page.getByText('الرمز تالف. انسخه كاملًا وحاول مرة ثانية.').waitFor();
        assert.equal(await read(target), before);
        await edit.fill(exported); await tap('راجع الرمز');
        await page.getByRole('button', { name: 'استعد هذه الرحلة' }).waitFor();
        assert.equal(await read(target), before);
        if (shots) await page.screenshot({ path: path.join(shots, mode + '-confirm.png') });
        await tap('استعد هذه الرحلة');
        await tap(isWorld ? 'أكمل العالم' : 'أكمل الرحلة');
        if (isWorld) {
          await page.getByRole('button', { name: 'استراحة', exact: true }).waitFor();
          assert.equal(unseal(await read(target)).progress.day, 2);
          assert.equal(unseal(await read(target)).character.preset, 1);
        } else {
          await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.cp?.beat === 'c3_fire', target);
          const saved = JSON.parse(await read(target));
          assert.equal(saved.chapter, 3); assert.equal(saved.beat, 'c3_fire');
          assert.equal(saved.cp.beat, 'c3_fire');
          assert.equal(saved.flags.ration, 'elder');
        }
        assert.equal(await read(other), untouched);
        assert.deepEqual(errors, []);
        console.log(JSON.stringify({ mode, viewport, characters: exported.length, checkpoint: isWorld ? 'day 2' : 'c3_fire', pass: true }));
      } finally { await ctx.close(); }
    }
  } finally { await browser?.close(); server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
