/** Combat training through the shipping menus, with a saved campaign and no developer API. */
const assert = require('node:assert/strict');

module.exports = async function combatNavigation({ page, origin, raw, checkpoint, atTitle, exit, isolation, storyKey, story, seeds }) {
  const menu = id => page.locator('.menu.on[data-id="' + id + '"]');
  const button = (parent, name) => parent.getByRole('button', { name, exact: true });
  const title = menu('title'), chapters = menu('chapters'), pause = menu('pause');
  const choices = page.locator('.choices:not(.hidden)');
  const goal = page.locator('.hud .obj .o-copy > span');
  const start = button(page, 'ابدأ المنازلة'), technique = page.locator('.tb.technique');
  const trialKey = storyKey + '.combat';

  await checkPendingSave(page, origin, storyKey);
  await page.goto(origin + '/');
  await atTitle();
  await button(title, 'جرّب القتال الجديد').tap();
  await start.waitFor();
  assert.equal(await raw(trialKey), null);
  await isolation();
  await start.tap();
  const trial = await checkpoint(trialKey, 'r_duel', 7);
  await button(choices, 'كسر الحراسة').tap();
  await goal.filter({ hasText: 'اكسر حراسته' }).waitFor();

  // The real clock and visible, available button drive both contacts. The lesson itself counts successful hits.
  const result = choices.locator('.prompt').filter({ hasText: 'ضبطت الحركة · ٢ من ٢' });
  const deadline = Date.now() + 180000;
  while (!await result.isVisible() && Date.now() < deadline) {
    if ((await goal.textContent()).includes('٢/٢')) break;
    // A queued hit can finish the round between two taps. Sample the real touch target once
    // instead of asking Playwright to wait for the button to return after the result appears.
    const point = await technique.evaluate(el => {
      if (el.getAttribute('aria-disabled') === 'true') return null;
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return r.width && el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    });
    if (point) await page.touchscreen.tap(point.x, point.y);
    await page.waitForTimeout(900);
  }
  await result.waitFor();
  await button(choices, 'أعد الجولة').tap();
  await goal.filter({ hasText: 'اكسر حراسته · ٠/٢' }).waitFor();
  await button(page, 'استراحة').tap();
  await button(pause, 'غيّر التدريب').tap();
  await button(choices, 'دفعة بعد الصدّ').tap();
  await goal.filter({ hasText: 'صدّ ثم ادفع' }).waitFor();
  await exit();

  await button(title, 'الفصول').tap();
  await button(chapters, 'جرّب القتال الجديد').tap();
  await start.waitFor();
  await page.reload();
  await start.waitFor();
  assert.equal(JSON.parse(await raw(trialKey)).id, trial.id);
  await start.tap();
  await button(choices, 'القائمة الرئيسية').tap();
  await page.waitForURL(origin + '/');
  await atTitle();

  await button(title, 'أكمل الرحلة').tap();
  const recap = page.locator('.card.on').filter({ hasText: 'على درب المسير، والقايلة حامية.' });
  await recap.waitFor();
  const viewport = page.viewportSize(), skipUntil = Date.now() + 60000;
  while (await recap.isVisible() && Date.now() < skipUntil) {
    await page.touchscreen.tap(viewport.width / 2, viewport.height / 2);
    await page.waitForTimeout(500);
  }
  await goal.filter({ hasText: 'استرح في ظلّ الجال' }).waitFor();
  const local = await page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(seeds));
  const resumed = JSON.parse(local[storyKey]);
  assert.equal(resumed.id, story.id);
  assert.equal(resumed.cp.beat, 'c2_ration');
  assert.equal(resumed.cp.flags.paidHost, true);
  for (const key of Object.keys(seeds)) if (key !== storyKey) assert.equal(local[key], seeds[key]);
  return { persistentCopies: Object.keys(seeds).length, round: '٢/٢', restart: '٠/٢', changedDrill: 'shove',
    resumedStory: resumed.cp.beat, sessionSurvivedReload: true, blockedAndRetriedEntries: ['practice', 'combat'] };
};

// Simulate a storage refusal after a real setting changes. Each case runs on its own copies of the saves.
async function checkPendingSave(page, origin, storyKey) {
  const parent = page.context(), storageState = await parent.storageState();
  for (const [route, label] of [['practice', 'تدريب المبارزة'], ['combat', 'جرّب القتال الجديد']]) {
    const context = await parent.browser().newContext({ viewport: page.viewportSize(), hasTouch: true, storageState });
    try {
      const probe = await context.newPage();
      probe.setDefaultTimeout(120000);
      await probe.addInitScript(key => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, value) {
          if (this === localStorage && k === key && window.refuseSave) throw new DOMException('Quota', 'QuotaExceededError');
          return write.call(this, k, value);
        };
      }, storyKey);
      await probe.goto(origin + '/');
      const original = await probe.evaluate(k => localStorage.getItem(k), storyKey);
      const menu = id => probe.locator('.menu.on[data-id="' + id + '"]');
      await menu('title').getByRole('button', { name: 'الإعدادات', exact: true }).tap();
      await probe.evaluate(() => { window.refuseSave = true; });
      await menu('settings').getByRole('button', { name: 'وضع التوفير: ٣٠ إطارًا في الثانية' }).tap();
      await menu('settings').locator('.hdr-back').tap();
      await menu('title').getByRole('button', { name: 'الفصول', exact: true }).tap();
      const enter = menu('chapters').getByRole('button', { name: label, exact: true });
      await enter.tap();
      const alert = menu('chapters').getByRole('alert');
      await alert.waitFor();
      const inPanel = await alert.evaluate(el => {
        const warning = el.getBoundingClientRect(), panel = el.closest('.body').getBoundingClientRect();
        return warning.top >= panel.top - 1 && warning.bottom <= panel.bottom + 1;
      });
      assert.ok(inPanel, 'save failure is visible inside the chapter list');
      assert.equal(probe.url(), origin + '/');
      assert.equal(await probe.evaluate(k => localStorage.getItem(k), storyKey), original);
      await probe.evaluate(() => { window.refuseSave = false; });
      await enter.tap();
      await probe.waitForURL(origin + '/?try=' + route);
      assert.equal(await probe.evaluate(k => JSON.parse(localStorage.getItem(k)).settings.fps, storyKey), 30);
    } finally { await context.close(); }
  }
}
