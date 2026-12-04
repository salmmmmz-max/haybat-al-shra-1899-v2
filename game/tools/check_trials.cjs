#!/usr/bin/env node
/** Browser acceptance for the production practice links. Run after a release build.
 * node tools/check_trials.cjs [--browser webkit] [--practice-only|--ride-only|--combat-only] */
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

async function check() {
  const { createServer } = await import('./serve.mjs');
  const { COPY_KEYS, freshWorld, seal } = await import('../src/systems/worldsave.js');
  const { STORY_KEY, STORY_BACKUP, readStory } = await import('../src/core/save.js');
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    const args = process.argv.slice(2);
    const engine = args.includes('--browser') ? args[args.indexOf('--browser') + 1] : 'chromium';
    assert.ok(engine === 'chromium' || engine === 'webkit', 'select chromium or webkit');
    browser = engine === 'webkit'
      ? await webkit.launch({ executablePath: process.env.HS_WEBKIT_EXECUTABLE })
      : await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const story = readStory({ v: 2, id: 'trial-regression', chapter: 2, beat: 'c2_ration', unlocked: 4,
      flags: { paidHost: true }, settings: { quality: 'low', textScale: 1.3, difficulty: 'story', autoAdvance: false } });
    const world = freshWorld();
    world.character.name = 'ضيف'; world.progress.day = 3;
    const seeds = { [STORY_KEY]: JSON.stringify(story), [STORY_BACKUP]: JSON.stringify({ ...story, beat: 'c2_march' }) };
    COPY_KEYS.forEach((key, index) => { seeds[key] = seal({ ...world, seq: 8 - index }); });
    // The combat route checks input, navigation and storage. Use fewer software-rendered pixels for its real-time rounds.
    const combatOnly = args.includes('--combat-only');
    const context = await browser.newContext({ viewport: { width: 568, height: 320 }, hasTouch: true, deviceScaleFactor: combatOnly ? 0.5 : 1,
      storageState: { cookies: [], origins: [{ origin, localStorage: Object.entries(seeds).map(([name, value]) => ({ name, value })) }] } });
    const page = await context.newPage();
    page.setDefaultTimeout(combatOnly ? 300000 : 120000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.trialDecodedSounds = 0;
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...options) {
        const result = start.apply(this, options);
        if (this.buffer && !this.loop && this.context.state === 'running') window.trialDecodedSounds++;
        return result;
      };
    });
    const raw = key => page.evaluate(k => sessionStorage.getItem(k), key);
    const wolfKey = STORY_KEY + '.wolf';
    const start = page.getByRole('button', { name: 'واجه ذيب الحزم', exact: true });
    const title = page.locator('.menu.on[data-id=title]');
    const objective = text => page.locator('.hud .obj .o span').filter({ hasText: text });
    const picture = async name => {
      if (process.env.TRIAL_SHOTS) await page.screenshot({ path: path.join(process.env.TRIAL_SHOTS, name + '.png') });
    };
    async function isolation() {
      const local = await page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(seeds));
      assert.deepEqual(local, seeds);
      assert.deepEqual(await page.evaluate(() => [typeof window.__hs, typeof window.__G]), ['undefined', 'undefined']);
    }
    async function checkpoint(key, beat, chapter) {
      await page.waitForFunction(({ key, beat }) => JSON.parse(sessionStorage.getItem(key))?.cp?.beat === beat, { key, beat });
      const data = JSON.parse(await raw(key));
      assert.equal(data.chapter, chapter);
      assert.equal(data.beat, beat);
      assert.equal(data.settings.textScale, 1.3);
      assert.equal(data.settings.difficulty, 'story');
      assert.notEqual(data.id, story.id);
      assert.equal(data.flags.paidHost, undefined);
      await isolation();
      return data;
    }
    async function atTitle() {
      await title.getByRole('button', { name: 'أكمل الرحلة', exact: true }).waitFor();
      // Let the title's chapter prefetch finish before another navigation cancels its asset requests.
      await page.waitForLoadState('networkidle');
      await isolation();
      return title.getByRole('button').allTextContents();
    }
    async function exit() {
      await page.getByRole('button', { name: 'استراحة', exact: true }).tap();
      await page.locator('.menu.on[data-id=pause]').getByRole('button', { name: 'القائمة الرئيسية', exact: true }).tap();
      await page.waitForURL(origin + '/');
      await atTitle();
    }
    async function practiceFromTitle() {
      const oldWolf = await raw(wolfKey), oldDuel = await raw(STORY_KEY);
      await title.getByRole('button', { name: 'الفصول', exact: true }).tap();
      await page.getByRole('button', { name: 'تدريب المبارزة', exact: true }).tap();
      await page.waitForURL(origin + '/?try=practice');
      await checkpoint(STORY_KEY + '.practice', 'r_duel', 7);
      await page.locator('.choices .opt:not(.lock)').filter({ hasText: 'المراوغة' }).tap();
      await objective('تنحَّ عند الضربة').waitFor();
      await page.locator('button.tb.dodge:visible').tap();
      await page.getByRole('button', { name: 'استراحة', exact: true }).tap();
      await page.locator('.menu.on[data-id=pause]').getByRole('button', { name: 'غيّر التدريب', exact: true }).tap();
      await page.locator('.choices .opt:not(.lock)').filter({ hasText: 'توقيت الردّ' }).tap();
      await objective('صدّ ثم رُدّ').waitFor();
      await exit();
      assert.equal(await raw(wolfKey), oldWolf);
      assert.equal(await raw(STORY_KEY), oldDuel);
    }

    if (combatOnly) {
      const result = await require('./trial-combat.cjs')({ page, origin, raw, checkpoint, atTitle, exit, isolation,
        storyKey: STORY_KEY, story, seeds });
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ check: 'production-combat-navigation', pass: true, engine, ...result }));
      return;
    }
    if (args.includes('--ride-only')) {
      const ride = require('./trial-ride.cjs');
      const result = await ride({ page, origin, engine, raw, atTitle, exit, checkpoint, isolation, picture, storyKey: STORY_KEY });
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ check: 'production-story-ride', pass: true, engine, persistentSaveCopies: Object.keys(seeds).length, ...result }));
      return;
    }

    if (args.includes('--practice-only')) {
      await page.goto(origin + '/');
      await atTitle();
      await practiceFromTitle();
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ check: 'production-duel-practice', pass: true, engine, persistentSaveCopies: Object.keys(seeds).length }));
      return;
    }

    // A production bundle opens the ordinary menu even when given the excluded development flags.
    await page.goto(origin + '/?dev=1&test=1');
    const normal = await atTitle();
    await page.goto(origin + '/?try=unrecognised');
    assert.deepEqual(await atTitle(), normal);
    assert.equal(await raw(wolfKey), null);
    assert.equal(await raw(STORY_KEY), null);
    await page.goto(origin + '/?try=wolf');
    await start.waitFor();
    assert.equal(await title.count(), 0);
    assert.equal(await raw(wolfKey), null);
    assert.equal(await page.evaluate(() => window.trialDecodedSounds), 0);
    await isolation();
    await start.tap();
    assert.equal(await page.evaluate(() => navigator.userActivation.hasBeenActive), true);
    const wolf = await checkpoint(wolfKey, 'c1_ridge', 1);
    await page.locator('.lb.top.on').waitFor({ state: 'attached' });
    await picture('wolf-cinematic');
    const wolfObjective = objective('اطرد الذيب عن الوضحا');
    await wolfObjective.waitFor();
    const decodedSounds = await page.evaluate(() => window.trialDecodedSounds);
    assert.ok(decodedSounds > 0, 'the first tap should unlock real decoded sounds before the fight');
    await picture('wolf-combat');
    await exit();
    const afterExit = await raw(wolfKey);

    await page.goto(origin + '/?try=duel');
    await checkpoint(STORY_KEY, 'r_duel', 7);
    assert.equal(await start.isVisible(), false);
    const duelObjective = objective('نازل عقيد الغزو');
    const dialogue = page.locator('.dlg.on');
    // The walk and two camera shots advance on simulation time. A busy software renderer
    // can take more than two wall-clock minutes to reach the first dialogue.
    await dialogue.waitFor({ timeout: 240000 });
    const duelDeadline = Date.now() + 120000;
    let dialogueTaps = 0;
    while (!await duelObjective.isVisible() && Date.now() < duelDeadline) {
      const box = await dialogue.boundingBox({ timeout: 500 }).catch(() => null);
      if (box) {
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        dialogueTaps++;
      }
      await page.waitForTimeout(350);
    }
    assert.ok(dialogueTaps >= 4, 'each of the four duel lines should advance by touch');
    assert.ok(await duelObjective.isVisible(), 'duel combat should follow its introduction');
    await picture('duel-combat');
    await exit();
    assert.equal(await raw(wolfKey), afterExit);
    const oldDuel = await raw(STORY_KEY);

    await page.goto(origin + '/?try=wolf');
    await start.waitFor();
    await page.reload();
    await start.waitFor();
    assert.equal(await raw(wolfKey), afterExit);
    await start.tap();
    assert.equal((await checkpoint(wolfKey, 'c1_ridge', 1)).id, wolf.id);
    await wolfObjective.waitFor();
    // The directional HUD glint fades at the start of the leap. Tap the same action button as a phone player.
    const swing = page.locator('button.tb.ctx:visible');
    await swing.waitFor();
    let swings = 0;
    while (swings < 8) {
      const cue = await page.waitForFunction(() =>
        !location.search || [...document.querySelectorAll('.hud > .glint')].some(g => +g.style.opacity > 0), null, { timeout: 120000 });
      await cue.dispose();
      if (!new URL(page.url()).search) break;
      await page.waitForFunction(() => ![...document.querySelectorAll('.hud > .glint')].some(g => +g.style.opacity > 0));
      await swing.tap();
      swings++;
    }
    await page.waitForURL(origin + '/');
    assert.deepEqual(await atTitle(), normal);
    assert.ok(swings >= 2);
    assert.equal(await raw(STORY_KEY), oldDuel);
    assert.equal(JSON.parse(await raw(wolfKey)).beat, 'c1_ridge');
    await practiceFromTitle();
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ check: 'production-trials', pass: true, engine, decodedSounds, swings, dialogueTaps, persistentSaveCopies: Object.keys(seeds).length }));
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
