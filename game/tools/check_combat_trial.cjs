#!/usr/bin/env node
/** Actual trial entry and complete rounds, driven with trusted browser touch. Build --dev first. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const OUT = process.env.HS_TRIAL_OUT || path.resolve(__dirname, '../../docs/reviews/combat-choice-20261204');

(async () => {
  const { createServer } = await import('./serve.mjs');
  const { STORY_KEY, STORY_BACKUP, readStory } = await import('../src/core/save.js');
  const { COPY_KEYS, freshWorld, seal } = await import('../src/systems/worldsave.js');
  const server = createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  let browser;
  const results = [], errors = [];
  try {
    browser = await chromium.launch({ executablePath: process.env.HS_CHROMIUM_EXECUTABLE || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const story = readStory({ v: 2, id: 'combat-trial-check', chapter: 2, beat: 'c2_ration', unlocked: 4,
      settings: { textScale: 1.3, quality: 'low' } });
    const persistent = { [STORY_KEY]: JSON.stringify(story), [STORY_BACKUP]: JSON.stringify({ ...story, beat: 'c2_wall' }) };
    COPY_KEYS.forEach((key, i) => { persistent[key] = seal({ ...freshWorld(), seq: 3 + i }); });
    const context = await browser.newContext({ viewport: { width: 568, height: 320 }, hasTouch: true, isMobile: true,
      storageState: { cookies: [], origins: [{ origin, localStorage: Object.entries(persistent).map(([name, value]) => ({ name, value })) }] } });
    const page = await context.newPage(), cdp = await context.newCDPSession(page);
    page.setDefaultTimeout(90000);
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/?try=combat&dev=1&seed=71&q=low');
    const start = page.getByRole('button', { name: 'ابدأ المنازلة', exact: true });
    await start.waitFor();
    await page.evaluate(() => { window.__G.loop.render = false; });
    await start.tap();
    const choices = page.locator('.choices:not(.hidden)');
    await choices.locator('button:not(.lock)').first().waitFor();
    await page.evaluate(() => {
      const G = window.__G; G.loop.stop(); G.loop.render = false;
      window.trialEvents = [];
      for (const name of ['start', 'parry', 'hit', 'technique', 'end']) G.events.on('combat:' + name, e => {
        trialEvents.push({ name, id: e.id, kind: e.kind, phase: e.phase, guarded: e.guarded, on: e.on, result: e.result,
          poise: name === 'start' ? G.sys.combat.player.poise : undefined });
      });
      window.advanceTrial = async (until, target = 0, cap = 15000) => {
        for (let i = 0; i < cap; i++) {
          const C = G.sys.combat, F = C.active?.foes[0];
          const choice = document.querySelector('.choices:not(.hidden) button:not(.lock)');
          const hits = trialEvents.filter(e => e.name === 'technique' && e.phase === 'hit').length;
          if ((until === 'fight' && F) || (until === 'counter' && C.ui.counter) ||
              (until === 'tell' && C.active?.foes.some(f => f.state === 'windup' && f.tele - f.t <= 0.09)) ||
              (until === 'breakReady' && F?.state === 'guard' && F.t >= 0.15 && C.player.state === 'ready') ||
              (until === 'hit' && hits >= target) || (until === 'choice' && choice) ||
              (until === 'parryOrHit' && trialEvents.filter(e => e.name === 'parry' || e.name === 'hit' && e.on === 'player').length > target)) return;
          if (choice && !['fight', 'choice'].includes(until)) return;
          G.loop.tick(1 / 60);
          for (let k = 0; k < 5; k++) await Promise.resolve();
          if (i % 120 === 0) await new Promise(r => setTimeout(r, 0));
        }
        throw Error('Waiting for ' + until + ': ' + JSON.stringify({ state: G.sys.combat.player, events: trialEvents.slice(-15) }));
      };
    });
    page.setDefaultTimeout(10000);
    const advance = (state, target, cap) => page.evaluate(([s, n, c]) => advanceTrial(s, n, c), [state, target, cap]);
    const frames = n => page.evaluate(async n => { for (let i = 0; i < n; i++) { __G.loop.tick(1 / 60); for (let k = 0; k < 5; k++) await Promise.resolve(); } }, n);
    const choose = async (label, next) => {
      await choices.getByRole('button', { name: label, exact: true }).tap();
      await frames(5);
      if (next) await advance(next);
    };
    const summary = () => choices.locator('.prompt').innerText();
    let hits = 0;
    await choose('كسر الحراسة', 'fight');
    for (let i = 0; i < 2; i++) {
      await advance('breakReady'); await page.locator('.tb.technique').tap(); await advance('hit', ++hits);
    }
    await advance('choice');
    assert.match(await summary(), /ضبطت الحركة · ٢ من ٢/);
    results.push({ round: 'guard-break', result: await summary() });
    assert.match(await summary(), /كسرت حراسته وهي مرفوعة/);
    await choose('جرّب نفس الهجمة', 'fight');
    await advance('breakReady'); await frames(2); await page.locator('.tb.technique').tap();
    await advance('hit', ++hits); await advance('choice');
    assert.match(await summary(), /انتهت المحاولة.*كسرت حراسته وهي مرفوعة/);
    results.push({ round: 'held-guard-replay', result: await summary() });
    await choose('غيّر التدريب', 'choice');
    await choose('دفعة بعد الصدّ', 'fight');
    async function parry() {
      await advance('tell');
      if (await choices.isVisible()) return;
      const before = await page.evaluate(() => trialEvents.filter(e => e.name === 'parry' || e.name === 'hit' && e.on === 'player').length);
      const box = await page.locator('.tb.guard').boundingBox();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
      await advance('parryOrHit', before, 300);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    for (let i = 0; i < 2; i++) {
      await parry();
      assert.ok(await page.evaluate(() => __G.sys.combat.ui.counter), 'a timed guard earns the shove choice');
      await page.locator('.tb.technique').tap(); await advance('hit', ++hits);
    }
    await advance('choice');
    assert.match(await summary(), /ضبطت الحركة · ٢ من ٢/);
    results.push({ round: 'earned-shove', result: await summary() });
    await choose('غيّر التدريب', 'choice');
    await choose('منازلة ثلاثة', 'fight');
    await page.evaluate(() => { __G.loop.render = true; __G.loop.tick(1 / 60); __G.loop.render = false; });
    await page.screenshot({ path: path.join(OUT, 'actual-spar.png') });
    // Use the same visible timing cue and actual guard/counter buttons through a complete three-foe round.
    for (let i = 0; i < 50 && !(await choices.isVisible()); i++) {
      await parry();
      if (await page.evaluate(() => __G.sys.combat.ui.counter)) await page.locator('.tb.ctx').tap();
      await frames(50);
    }
    await advance('choice');
    assert.match(await summary(), /كسبت المنازلة/);
    results.push({ round: 'three-foe-win', result: await summary() });
    await choose('أعد الجولة', 'fight');
    // No actions: let the real AI win, then check the retry is a fresh playable round.
    await advance('choice');
    assert.match(await summary(), /غلبوك هالمرة/);
    results.push({ round: 'three-foe-defeat', result: await summary() });
    await choose('أعد الجولة', 'fight');
    assert.equal(await page.evaluate(() => __G.sys.combat.player.poise), 100);
    await advance('choice');
    results.push({ round: 'defeat-retry', result: await summary() });
    await choose('غيّر التدريب', 'choice');
    await choose('كسر الحراسة', 'fight');
    await page.getByRole('button', { name: 'استراحة', exact: true }).tap();
    await frames(2); // the pause button queues an input; the stopped test clock must sample it
    await page.locator('.menu.on[data-id="pause"]').getByRole('button', { name: 'غيّر التدريب', exact: true }).tap();
    await advance('choice');
    assert.match(await summary(), /اختر تدريبك/);
    results.push({ round: 'pause-change-drill', result: 'returned to lesson selection during a live round' });
    const events = await page.evaluate(() => trialEvents);
    const starts = events.filter(e => e.name === 'start');
    assert.equal(starts.length, 7);
    assert.ok(starts.every(e => e.poise === 100));
    const stored = await page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(persistent));
    assert.deepEqual(stored, persistent, 'complete rounds preserve both story and both world saves');
    await choose('القائمة الرئيسية'); await page.waitForURL(origin + '/');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(OUT, 'trial-acceptance.json'), JSON.stringify({ pass: true, viewport: [568, 320], textScale: 1.3,
      renderer: 'Chromium/SwiftShader, trusted browser touch; no physical iPhone or listening claim', results,
      persistentCopies: Object.keys(stored).length, starts, events, errors }, null, 2) + '\n');
    console.log(JSON.stringify({ pass: true, results, persistentCopies: 4, errors }));
  } catch (error) {
    fs.writeFileSync(path.join(OUT, 'trial-acceptance.json'), JSON.stringify({ pass: false, results, errors, error: String(error.stack || error) }, null, 2) + '\n');
    throw error;
  } finally { await browser?.close(); await new Promise(r => server.close(r)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
