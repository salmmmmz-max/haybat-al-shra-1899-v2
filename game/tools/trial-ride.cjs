/** Exercise the actual campaign ride in a production bundle. The GPU's view matrix
 * supplies the rendered heading and position without exposing an application/test API. */
const assert = require('node:assert/strict');

module.exports = async function rideTrial({ page, origin, engine, raw, atTitle, exit, checkpoint, isolation, picture, storyKey }) {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const viewUniforms = new WeakSet(), locate = gl.getUniformLocation, upload = gl.uniformMatrix4fv;
    gl.getUniformLocation = function (program, name) {
      const location = locate.call(this, program, name);
      if (name === 'viewMatrix' && location) viewUniforms.add(location);
      return location;
    };
    gl.uniformMatrix4fv = function (location, transpose, matrix, ...rest) {
      if (viewUniforms.has(location)) {
        const [a, b, c, , d, e, f, , g, h, i, , x, y, z] = matrix;
        window.rideView = { yaw: Math.atan2(-c, -i), x: -(a*x + b*y + c*z), y: -(d*x + e*y + f*z), z: -(g*x + h*y + i*z) };
      }
      return upload.call(this, location, transpose, matrix, ...rest);
    };
  });
  const rideKey = storyKey + '.ride';
  const siblings = [storyKey, storyKey + '.wolf', storyKey + '.practice'];
  const start = page.getByRole('button', { name: 'اركب الوضحا', exact: true });
  const objective = page.locator('.hud .obj .o').filter({ hasText: 'عُد بالوضحا إلى المخيّم' });
  await page.goto(origin + '/?try=ride');
  await start.waitFor();
  assert.equal(await raw(rideKey), null);
  await isolation();
  // Distinct temporary slots belonging to three other trial links in this tab.
  const markers = await page.evaluate(keys => keys.map((key, i) => {
    const marker = JSON.stringify({ v: 2, id: 'other-trial-' + i, chapter: 7, beat: 'r_duel', settings: {} });
    sessionStorage.setItem(key, marker); return marker;
  }), siblings);

  await start.tap();
  const first = await checkpoint(rideKey, 'c1_ride', 1);
  await objective.waitFor({ timeout: 240000 });       // c1_ride sets this only after Dhari is seated on Wadha
  // Linux WPE accepts touchscreen taps but reports zero hardware touch points and shows the keyboard wording.
  const touchScreen = await page.evaluate(() => navigator.maxTouchPoints > 0);
  const lesson = page.locator('.prompt-w.on').filter({ hasText: touchScreen ? 'وجّه الوضحا بإبهامك الأيسر' : 'وجّه الوضحا بمفاتيح الأسهم' });
  await lesson.waitFor();
  const clear = await lesson.evaluate(el => {
    const pill = el.getBoundingClientRect();
    return [...document.querySelectorAll('.hud .obj .o, .touch .stick, .tb:not(.hidden):not(.none)')].every(item => {
      const r = item.getBoundingClientRect();
      return r.right <= pill.left || r.left >= pill.right || r.bottom <= pill.top || r.top >= pill.bottom;
    });
  });
  assert.ok(clear, 'the riding instructions leave the objective and touch controls visible at 130% text');
  await picture('ride-mounted');
  await exit();
  const saved = await raw(rideKey);
  await page.goto(origin + '/?try=ride');
  await start.waitFor();
  await page.reload();
  await start.waitFor();
  assert.equal(await raw(rideKey), saved);
  await start.tap();
  assert.equal((await checkpoint(rideKey, 'c1_ride', 1)).id, first.id);
  await objective.waitFor({ timeout: 240000 });
  await page.waitForFunction(() => window.rideView?.z > 140);
  const { width, height } = page.viewportSize();
  const cdp = engine === 'chromium' ? await page.context().newCDPSession(page) : null;
  async function pointer(type, x, y) {
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    } else if (type === 'touchStart') {
      await page.mouse.move(x, y); await page.mouse.down();
    } else if (type === 'touchMove') await page.mouse.move(x, y);
    else await page.mouse.up();
  }
  const lookAt = { x: Math.round(width * .58), y: Math.round(height * .42) };
  await page.waitForTimeout(800);                      // allow the opening frame onto the crest
  const before = await page.evaluate(() => window.rideView.yaw);
  await pointer('touchStart', lookAt.x, lookAt.y);
  await pointer('touchMove', lookAt.x + width * .2, lookAt.y + 4);
  await page.waitForFunction(yaw => Math.cos(window.rideView.yaw - yaw) < .978, before);
  const turned = await page.evaluate(() => window.rideView.yaw);
  await pointer('touchEnd');
  // With steering untouched the mounted follow camera comes back behind her.
  await page.waitForFunction(yaw => Math.cos(window.rideView.yaw - yaw) > .994, before);
  const atStart = await page.evaluate(() => window.rideView);
  const stickX = Math.round(width * .19), stickY = Math.round(height * .72);
  // Playwright's WebKit touchscreen supports taps only. Use the game's real keyboard riding controls there.
  const forward = async () => {
    if (cdp) { await pointer('touchStart', stickX, stickY); await pointer('touchMove', stickX, stickY - 60); }
    else { await page.keyboard.down('Shift'); await page.keyboard.down('ArrowUp'); }
  };
  const stop = async () => {
    if (cdp) await pointer('touchEnd');
    else { await page.keyboard.up('ArrowUp'); await page.keyboard.up('Shift'); }
  };
  await forward();
  await page.waitForFunction(() => window.rideView?.z < 124 && window.rideView?.z > 75, null, { timeout: 240000 });
  const onSlope = await page.evaluate(() => window.rideView);
  await picture('ride-slope');
  const reveal = page.locator('.lb.top.on');
  await reveal.waitFor({ state: 'attached', timeout: 300000 });
  await stop();
  await reveal.waitFor({ state: 'detached', timeout: 120000 });
  await forward();
  await page.waitForURL(origin + '/', { timeout: 300000 });
  await stop();
  await atTitle();
  assert.equal(JSON.parse(await raw(rideKey)).beat, 'c1_ride');
  for (let i = 0; i < siblings.length; i++) assert.equal(await raw(siblings[i]), markers[i]);
  return { input: cdp ? 'touch' : 'touchscreen taps, mouse look, keyboard ride', cameraTurnDegrees: Math.round(Math.acos(Math.cos(turned - before)) * 180 / Math.PI),
    startCamera: atStart, slopeCamera: onSlope, checkpoint: first.beat, crestReached: true, returned: true };
};
