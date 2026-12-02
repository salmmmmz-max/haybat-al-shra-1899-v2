#!/usr/bin/env node
/** Real touch inputs against the actual raid leader. Run after `node tools/build.mjs --dev`. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function check() {
  const { createServer } = await import('./serve.mjs');
  const { STORY_KEY, STORY_BACKUP, readStory } = await import('../src/core/save.js');
  const { COPY_KEYS, freshWorld, seal } = await import('../src/systems/worldsave.js');
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const context = await browser.newContext({ viewport: { width: 568, height: 320 }, hasTouch: true, isMobile: true });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const story = readStory({ v: 2, id: 'practice-coverage', chapter: 2, beat: 'c2_ration', unlocked: 4 });
    const persistent = { [STORY_KEY]: JSON.stringify(story), [STORY_BACKUP]: JSON.stringify({ ...story, beat: 'c2_wall' }) };
    COPY_KEYS.forEach((key, index) => { persistent[key] = seal({ ...freshWorld(), seq: 3 + index }); });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/robots.txt');
    await page.evaluate(values => { for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value); }, persistent);
    await page.goto(origin + '/?try=practice&dev=1&seed=71&q=low');
    const choices = page.locator('.choices:not(.hidden)');
    await choices.locator('button:not(.lock)').first().waitFor({ timeout: 120000 });
    await page.evaluate(() => {
      const G = window.__G;
      G.loop.stop(); G.loop.render = false;
      const events = window.drillEvents = [];
      for (const name of ['parry', 'hit', 'evade', 'end']) G.events.on('combat:' + name, e => events.push([name, e.kind, e.on, e.result]));
      G.events.on('objective:set', e => events.push(['objective', e.text]));
      G.events.on('combat:start', e => events.push(['start', e.id, G.sys.combat.player.poise]));
      window.advanceDrill = async until => {
        for (let i = 0; i < 15000; i++) {
          const C = G.sys.combat, F = C.active?.foes[0];
          if ((until === 'fight' && F) || (until === 'counter' && C.ui.counter) ||
              (until === 'tell' && F?.state === 'windup' && F.tele - F.t <= 0.09) ||
              (until === 'choice' && document.querySelector('.choices:not(.hidden) button:not(.lock)'))) return;
          G.loop.tick(1 / 60);
          for (let k = 0; k < 5; k++) await Promise.resolve();
          if (i % 120 === 0) await new Promise(r => setTimeout(r, 0));
        }
        throw Error('Waiting for ' + until + ': ' + JSON.stringify(events.slice(-15)));
      };
    });
    const advance = state => page.evaluate(s => window.advanceDrill(s), state);
    const choose = async (label, next) => {
      await choices.getByRole('button', { name: label, exact: true }).tap();
      // Retire the old choice before looking for a subsequent menu or round.
      await page.evaluate(async () => { for (let i = 0; i < 5; i++) { window.__G.loop.tick(1 / 60); await Promise.resolve(); } });
      if (next) await advance(next);
    };
    const summary = () => choices.locator('.prompt').innerText();
    async function parryAndCounter() {
      await advance('tell');
      const rect = await page.locator('button.tb.guard').boundingBox();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }] });
      await advance('counter');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.locator('button.tb.ctx').tap();
    }
    await choose('توقيت الردّ', 'fight');
    await parryAndCounter(); await parryAndCounter();
    await advance('choice');
    assert.match(await summary(), /اكتمل التدريب · ٢ من ٢/);
    await choose('أعد الجولة', 'fight');
    assert.ok((await page.evaluate(() => window.__G.sys.objectives.current.text)).endsWith('٠/٢'));
    // Let the leader win. Rematches must still start at full poise after a defeat.
    await advance('choice');
    assert.match(await summary(), /انتهت الجولة · أتممت ٠ من ٢/);
    await choose('غيّر التدريب', 'choice');
    await choose('المراوغة', 'fight');
    for (let i = 0; i < 2; i++) {
      await advance('tell');
      await page.locator('button.tb.dodge').tap();
      await page.evaluate(async () => { for (let i = 0; i < 60; i++) { window.__G.loop.tick(1 / 60); await Promise.resolve(); } });
    }
    await advance('choice');
    assert.match(await summary(), /اكتمل التدريب · ٢ من ٢/);
    await choose('غيّر التدريب', 'choice');
    await choose('منازلة حرّة', 'fight');
    await advance('choice');
    assert.match(await summary(), /غلبك العقيد.*إصاباتك ٠.*إصابات العقيد [١-٩]/);
    const events = await page.evaluate(() => window.drillEvents);
    assert.equal(events.filter(e => e[0] === 'hit' && e[1] === 'counter').length, 2);
    assert.equal(events.filter(e => e[0] === 'parry').length, 2);
    assert.equal(events.filter(e => e[0] === 'evade').length, 2);
    assert.equal(events.filter(e => e[0] === 'objective' && e[1].endsWith('١/٢')).length, 2);
    const starts = events.filter(e => e[0] === 'start');
    assert.equal(starts.length, 4);
    assert.ok(starts.every(e => e[2] > 0 && e[2] === starts[0][2]));
    const stored = await page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(persistent));
    assert.deepEqual(stored, persistent, 'four complete rounds preserve both story and both world save copies');
    await choose('القائمة الرئيسية');
    await page.waitForURL(origin + '/');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ pass: true, viewport: '568×320', rounds: starts.map(e => e[1]), landedCounters: 2, evades: 2,
      persistentCopies: Object.keys(stored).length, pageErrors: errors }));
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}
check().catch(e => { console.error(e); process.exitCode = 1; });
