#!/usr/bin/env node
/** Focused controls checks on the real combat trial. Requires an existing dev + harness build; never builds or publishes. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const OUT = process.env.HS_CONTROLS_OUT || path.resolve(__dirname, '../../docs/reviews/combat-choice-20261204');
const ROOT = path.resolve(process.env.HS_CONTROLS_ROOT || path.join(__dirname, '../..'));
const report = { pass: false, controls: [], techniqueTouch: [], counter: [], counterSteps: [], layouts: [], hidden: [], guides: [], pageErrors: [] };
const VIEWPORTS = [{ width: 568, height: 320 }, { width: 390, height: 844 }];
let browser, server, origin;

const tick = (page, n = 1) => page.evaluate(async count => {
  for (let i = 0; i < count; i++) { __G.loop.tick(1 / 60); await Promise.resolve(); }
}, n);
const center = (page, selector) => page.locator(selector).boundingBox().then(b => {
  assert.ok(b, selector + ' is visible'); return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
});
const touch = (cdp, type, points = []) => cdp.send('Input.dispatchTouchEvent', {
  type, touchPoints: points.map(([id, p]) => ({ id, x: p.x, y: p.y, radiusX: 4, radiusY: 4, force: 1 })),
});
const sample = page => page.evaluate(() => {
  const G = __G; G.input.sample();
  return { technique: G.input.held('technique'), techniquePress: G.input.pressed('technique'),
    strike: G.input.held('strike'), strikePress: G.input.pressed('strike'), guard: G.input.held('guard'),
    down: document.querySelector('.tb.technique').classList.contains('down'), look: window.techProbe.look };
});

async function openTrial(page, drill) {
  await page.goto(origin + '/?try=combat&dev=1&seed=71&q=low');
  await page.getByRole('button', { name: 'ابدأ المنازلة', exact: true }).tap({ timeout: 120000 });
  await page.evaluate(() => { __G.loop.render = false; }); // real DOM + simulation; draw the game on the screenshot frames
  const choices = page.locator('.choices:not(.hidden) button:not(.lock)');
  await choices.first().waitFor({ timeout: 120000 });
  await page.evaluate(() => {
    const G = __G; G.loop.stop(); G.loop.render = false;
    window.techProbe = { events: [], look: 0, trusted: [], pointer: null, capture: [] };
    for (const name of ['technique', 'hit', 'parry']) G.events.on('combat:' + name,
      e => techProbe.events.push({ event: name, kind: e.kind, phase: e.phase, guarded: e.guarded, on: e.on }));
    const addLook = G.input.addLook;
    G.input.addLook = (x, y) => { if (x || y) techProbe.look++; return addLook(x, y); };
    document.querySelector('.tb.technique').addEventListener('pointerdown', e => {
      techProbe.trusted.push(e.isTrusted); techProbe.pointer = e.pointerId;
    }, true);
    for (const name of ['gotpointercapture', 'lostpointercapture']) document.querySelector('.tb.technique')
      .addEventListener(name, e => techProbe.capture.push([name, e.pointerId]));
    window.advanceTechnique = async condition => {
      for (let i = 0; i < 15000; i++) {
        const C = G.sys.combat, F = C.active?.foes[0];
        if ((condition === 'fight' && F && G.state.mode === 'play' && G.ui.touch.active) ||
            (condition === 'tell' && F?.state === 'windup' && F.tele - F.t <= 0.08) ||
            (condition === 'counter' && C.ui.counter) ||
            (condition === 'shove' && techProbe.events.some(e => e.kind === 'shove' && e.phase === 'start'))) return;
        G.loop.tick(1 / 60);
        for (let j = 0; j < 5; j++) await Promise.resolve();
        if (i % 120 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      }
      throw Error('Timed out advancing to ' + condition);
    };
  });
  const labels = { break: 'كسر الحراسة', shove: 'دفعة بعد الصدّ' };
  assert.ok(labels[drill], 'unknown controls drill: ' + drill);
  await page.getByRole('button', { name: labels[drill], exact: true }).tap();
  await page.evaluate(() => advanceTechnique('fight'));
  await tick(page, 2);
}

async function controls(page, cdp, viewport) {
  const p = await center(page, '.tb.technique'), g = await center(page, '.tb.guard');
  assert.equal(await page.locator('.tb.technique .l').innerText(), 'اكسر');
  assert.equal(await page.locator('.tb.technique').getAttribute('aria-label'), 'اكسر الحراسة');
  assert.equal(await page.locator('.tb.technique .kh').innerText(), 'L');
  await touch(cdp, 'touchStart', [[1, g]]); await sample(page);
  await touch(cdp, 'touchStart', [[1, g], [2, p]]);
  const both = await sample(page);
  assert.ok(both.guard && both.technique && both.techniquePress);
  await touch(cdp, 'touchMove', [[1, g], [2, { x: p.x - 80, y: p.y + 20 }]]);
  assert.equal((await sample(page)).look, 0, 'dragging the technique thumb never steers the camera');
  // CDP touchEnd lists the contacts to release (an empty list releases all).
  await touch(cdp, 'touchEnd', [[2, { x: p.x - 80, y: p.y + 20 }]]);
  const guardKept = await sample(page);
  assert.ok(guardKept.guard && !guardKept.technique, 'lifting technique leaves the guard owner held: ' + JSON.stringify(guardKept));
  await touch(cdp, 'touchEnd'); await sample(page);

  await touch(cdp, 'touchStart', [[1, p]]); await sample(page);
  await touch(cdp, 'touchStart', [[1, p], [2, { x: p.x + 6, y: p.y + 6 }]]); await sample(page);
  await touch(cdp, 'touchEnd', [[2, { x: p.x + 6, y: p.y + 6 }]]);
  assert.ok((await sample(page)).technique, 'a second finger cannot release the original technique owner');
  await touch(cdp, 'touchEnd'); assert.equal((await sample(page)).technique, false);

  await page.keyboard.down('KeyL');
  const keyboard = await sample(page);
  assert.ok(keyboard.techniquePress && !keyboard.strike);
  await page.keyboard.down('KeyJ');
  const strike = await sample(page);
  assert.ok(strike.strikePress && !strike.techniquePress, 'normal strike is immediate while L is held');
  await page.keyboard.up('KeyL'); await page.keyboard.up('KeyJ'); await sample(page);

  await touch(cdp, 'touchStart', [[1, p]]);
  await page.evaluate(() => { __G.setPaused(true); __G.ui.menus.showPause(true); __G.ui.touch.update(); });
  const modal = await sample(page);
  assert.ok(!modal.technique && !modal.down);
  await page.evaluate(() => { __G.ui.menus.showPause(false); __G.ui.touch.update(); });
  assert.equal((await sample(page)).techniquePress, false, 'closing a modal does not replay the held press');
  await touch(cdp, 'touchEnd'); await sample(page);

  await touch(cdp, 'touchStart', [[1, p]]);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const blur = await sample(page);
  assert.ok(!blur.technique && !blur.techniquePress && !blur.down);
  await touch(cdp, 'touchEnd'); await sample(page);
  await touch(cdp, 'touchStart', [[1, p]]);
  await touch(cdp, 'touchCancel');
  const cancelled = await sample(page);
  assert.ok(!cancelled.technique && !cancelled.down);
  await sample(page);
  await touch(cdp, 'touchStart', [[1, p]]); await sample(page);
  // Let the pending capture become active before deliberately losing it.
  await touch(cdp, 'touchMove', [[1, { x: p.x - 20, y: p.y - 20 }]]);
  assert.ok(await page.evaluate(() => techProbe.capture.some(([type, id]) => type === 'gotpointercapture' && id === techProbe.pointer)));
  await page.evaluate(() => document.querySelector('.tb.technique').releasePointerCapture(techProbe.pointer));
  await touch(cdp, 'touchMove', [[1, { x: p.x - 80, y: p.y - 20 }]]);
  const captureLost = await sample(page);
  assert.ok(!captureLost.technique && !captureLost.down && captureLost.look === 0, 'lost capture: ' + JSON.stringify(captureLost));
  await touch(cdp, 'touchEnd'); await sample(page);
  const trusted = await page.evaluate(() => techProbe.trusted);
  assert.ok(trusted.length >= 6 && trusted.every(Boolean), 'touch inputs came from the browser input pipeline');
  report.controls.push({ viewport, trustedTouches: trusted.length, independentOwners: true, cameraInput: both.look,
    keyboardL: true, immediateStrike: true, modalRelease: true, blurRelease: true, pointerCancelRelease: true, lostCaptureRelease: true });
}

async function layouts(page, viewport) {
  // A real blocked strike triggers the contextual lesson; objective and all combat buttons remain visible beside it.
  await page.locator('.tb.ctx').tap(); await tick(page, 48);
  assert.ok(await page.evaluate(() => techProbe.events.some(e => e.event === 'hit' && e.kind === 'block' && e.on !== 'player')));
  for (const notch of [false, true]) {
    const data = await page.evaluate(async n => {
      const G = __G, ins = n ? { l: 44, r: 44, t: 0, b: 21 } : { l: 0, r: 0, t: 0, b: 0 };
      G.save.settings.textScale = 1.3; G.ui.root.style.setProperty('--ts', '1.3');
      for (const [key, value] of Object.entries(ins)) document.getElementById('stage').style.setProperty('--sa-' + key, value + 'px');
      G.events.emit('resize', { w: G.stage.w, h: G.stage.h }); G.events.emit('settings:changed', {});
      for (let i = 0; i < 8; i++) { G.loop.tick(1 / 60); await Promise.resolve(); }
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const box = selector => {
        const el = document.querySelector(selector); if (!el || !el.getClientRects().length) return null;
        const b = el.getBoundingClientRect(), a = G.stage.toLocal(b.left, b.top, {}), c = G.stage.toLocal(b.right, b.bottom, {});
        return { x0: Math.min(a.x, c.x), y0: Math.min(a.y, c.y), x1: Math.max(a.x, c.x), y1: Math.max(a.y, c.y) };
      };
      const boxes = {};
      for (const k of ['ctx', 'guard', 'dodge', 'technique', 'pause']) boxes[k] = box('.tb.' + k);
      boxes.poise = box('.chud .poise'); boxes.objective = box('.hud .obj'); boxes.prompt = box('.prompt-w.on');
      const button = document.querySelector('.tb.technique');
      return { ins, stage: [G.stage.w, G.stage.h], rotated: G.stage.rotated, boxes,
        feedbackBox: box('.chud .result'),
        textScale: G.save.settings.textScale, buttonOverflow: button.scrollWidth > button.clientWidth + 1,
        objectiveText: document.querySelector('.hud .obj .o')?.textContent,
        promptText: document.querySelector('.prompt-w.on')?.textContent };
    }, notch);
    data.target = await page.evaluate(() => {
      const G = __G, F = G.sys.combat.active?.focus;
      if (!F) return null;
      G.scene.updateMatrixWorld(true); G.camera.updateMatrixWorld(true);
      const V = G.camera.position.constructor, head = new V(), p = new V(), local = new V();
      const socket = F.actor.socket('head');
      if (socket?.parent?.isBone) socket.getWorldPosition(head);
      else F.actor.root.getWorldPosition(head).add(new V(0, F.actor.height * .9, 0));
      const up = new V(0, 1, 0).applyQuaternion(G.camera.quaternion), right = new V(1, 0, 0).applyQuaternion(G.camera.quaternion);
      const bounds = points => {
        const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        for (const v of points) {
          p.copy(v).project(G.camera); if (p.z < -1 || p.z > 1) continue;
          const x = (p.x + 1) * G.stage.w / 2, y = (1 - p.y) * G.stage.h / 2;
          box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x);
          box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y);
        }
        return Number.isFinite(box.x0) ? box : null;
      };
      // Sample the real head bone and the upper third of the actual weapon mesh.
      // This is independent of the HUD's authored 1.85 m body box / 0.93 m tip.
      const headPoints = [];
      for (const dy of [-.06, .17]) for (const dx of [-.12, .12]) headPoints.push(head.clone().addScaledVector(up, dy).addScaledVector(right, dx));
      const vertices = []; let lo = Infinity, hi = -Infinity;
      F.wObj?.traverse(mesh => {
        if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
          mesh.getVertexPosition(i, p); mesh.localToWorld(p);
          F.wObj.worldToLocal(local.copy(p)); lo = Math.min(lo, local.y); hi = Math.max(hi, local.y);
          vertices.push({ p: p.clone(), y: local.y });
        }
      });
      return { id: F.id, state: F.state, pattern: F.pattern, clip: F.actor.clip, clipTime: F.actor.clipTime,
        head: bounds(headPoints), upperWeapon: bounds(vertices.filter(v => v.y >= lo + (hi - lo) * .65).map(v => v.p)) };
    });
    const { boxes: B, ins, stage: [w, h] } = data;
    const overlap = (a, b) => a && b && a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5;
    const gap = (a, b) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1);
    const fails = [];
    for (const key of Object.keys(B)) if (!B[key]) fails.push(key + ' missing');
    for (const key of ['ctx', 'guard', 'dodge', 'technique']) {
      const b = B[key]; if (!b) continue;
      if (Math.min(b.x1 - b.x0, b.y1 - b.y0) < 44) fails.push(key + ' too small');
      if (b.x0 < ins.l + 8 || b.y0 < ins.t + 8 || b.x1 > w - ins.r - 8 || b.y1 > h - ins.b - 8) fails.push(key + ' unsafe');
      if (b.x0 < w * 0.45) fails.push(key + ' over movement zone');
      for (const other of ['pause', 'poise', 'objective', 'prompt']) if (overlap(b, B[other])) fails.push(key + ' overlaps ' + other);
    }
    for (const key of ['ctx', 'guard', 'dodge']) if (B.technique && B[key] && gap(B.technique, B[key]) < 8) fails.push('technique gap to ' + key);
    for (const key of ['poise', 'objective']) if (overlap(B.prompt, B[key])) fails.push('prompt overlaps ' + key);
    if (overlap(B.prompt, data.feedbackBox)) fails.push('prompt overlaps feedback');
    for (const part of ['head', 'upperWeapon']) {
      const b = data.target?.[part];
      if (!b) fails.push('combat target ' + part + ' missing');
      else {
        if (b.x0 < 0 || b.y0 < 0 || b.x1 > w || b.y1 > h) fails.push('combat target ' + part + ' outside frame');
        if (overlap(B.prompt, b)) fails.push('prompt covers combat target ' + part);
      }
    }
    for (const key of ['prompt', 'objective']) {
      const b = B[key];
      if (b && (b.x0 < ins.l || b.x1 > w - ins.r || b.y0 < ins.t || b.y1 > h - ins.b)) fails.push(key + ' outside safe area');
    }
    if (data.buttonOverflow) fails.push('technique label overflow');
    report.layouts.push({ viewport, notch, ...data, fails });
    await page.evaluate(() => __G.renderer.render(__G.scene, __G.camera));
    await page.screenshot({ path: path.join(OUT, `controls-${viewport.width}x${viewport.height}-${notch ? 'notch' : 'plain'}.png`) });
    assert.deepEqual(fails, [], JSON.stringify(report.layouts.at(-1)));
  }
  // The button reaches the real technique system. A deflected strike can leave the hero outside its shorter reach.
  await page.locator('.tb.technique').tap();
  await page.evaluate(async () => {
    for (let i = 0; i < 180; i++) {
      if (techProbe.events.some(e => e.event === 'technique' && (e.phase === 'hit' || e.phase === 'whiff'))) break;
      __G.loop.tick(1 / 60); await Promise.resolve();
    }
  });
  const action = await page.evaluate(() => ({ events: techProbe.events,
    feedback: document.querySelector('.chud .result').textContent, state: __G.sys.combat.player.state,
    mode: __G.state.mode, scale: __G.time.scale }));
  report.techniqueTouch.push({ viewport, ...action });
  assert.ok(action.events.some(e => e.phase === 'start' && e.kind === 'break'), 'trusted button reaches the technique system');
  const outcome = action.events.find(e => e.phase === 'hit' || e.phase === 'whiff');
  const started = action.events.findIndex(e => e.event === 'technique' && e.phase === 'start');
  // A real leader may riposte the preceding blocked strike and interrupt the heavy preparation.
  const interrupted = action.events.slice(started + 1).some(e => e.event === 'hit' && e.on === 'player' && e.kind === 'hit');
  action.outcome = outcome?.phase || (interrupted ? 'interrupted' : null);
  assert.ok(outcome || interrupted, 'accepted technique resolves or is interrupted by an actual hit: ' + JSON.stringify(action));
  if (outcome?.phase === 'whiff') assert.equal(action.feedback, 'ما وصلت الضربة');
}

async function counterStep(page, cdp, viewport) {
  await openTrial(page, 'shove');
  await page.evaluate(() => advanceTechnique('tell'));
  const guard = await center(page, '.tb.guard');
  await touch(cdp, 'touchStart', [[1, guard]]);
  await page.evaluate(() => advanceTechnique('counter'));
  await touch(cdp, 'touchEnd');
  const side = viewport.width > viewport.height ? 1 : -1;
  const points = await page.evaluate(side => {
    const { w, h, rotated } = __G.stage;
    const point = x => rotated ? { x: h * 0.3, y: x } : { x, y: h * 0.7 };
    const x = w * 0.22;
    window.stepResponses = [];
    __G.events.on('combat:hit', e => { if (e.kind === 'counter') stepResponses.push({ on: e.on, side: e.stepSide }); });
    document.querySelector('.tb.ctx').addEventListener('pointerdown', e => { techProbe.strikeTrusted = e.isTrusted; }, { once: true });
    return [point(x), point(x + side * 66)];
  }, side);
  const strike = await center(page, '.tb.ctx');
  await touch(cdp, 'touchStart', [[1, points[0]]]);
  await touch(cdp, 'touchMove', [[1, points[1]]]);
  await touch(cdp, 'touchStart', [[1, points[1]], [2, strike]]);
  // Both thumbs can lift before the next simulation sample. The side belongs to strike-down.
  await touch(cdp, 'touchEnd');
  await tick(page, 90);
  const outcome = await page.evaluate(() => ({ hits: stepResponses, trusted: techProbe.strikeTrusted }));
  assert.ok(outcome.trusted); assert.deepEqual(outcome.hits.map(h => h.side), [side]);
  report.counterSteps.push({ viewport, side, ...outcome });
}

async function counter(page, cdp, viewport) {
  await openTrial(page, 'shove');
  await page.evaluate(() => advanceTechnique('tell'));
  const g = await center(page, '.tb.guard');
  await touch(cdp, 'touchStart', [[1, g]]);
  await page.evaluate(() => advanceTechnique('counter'));
  assert.equal(await page.locator('.tb.technique .l').innerText(), 'ادفع');
  assert.equal(await page.locator('.tb.ctx .l').innerText(), 'رُدّ');
  assert.equal(await page.locator('.tb.technique').getAttribute('aria-disabled'), 'false');
  const prompt = page.locator('.prompt-w.on .tx');
  await tick(page, 5);
  assert.match(await prompt.innerText(), /«رُدّ».*«ادفع»/);
  const technique = await center(page, '.tb.technique');
  await touch(cdp, 'touchStart', [[1, g], [2, technique]]);
  await page.evaluate(() => advanceTechnique('shove'));
  await tick(page, 4);
  assert.equal(await page.locator('.tb.technique .l').innerText(), 'اكسر');
  assert.doesNotMatch((await prompt.allTextContents()).join(' '), /ادفع/);
  await touch(cdp, 'touchEnd');
  report.counter.push({ viewport, earnedByParry: true, shoveLabel: 'ادفع', strikeLabel: 'رُدّ',
    acceptedShoveWithGuardHeld: true, expiredHintCleared: true });
}

async function guide(page, viewport, initialDevice) {
  await page.locator('.menu.on').getByRole('button', { name: 'طريقة اللعب' }).tap();
  const buttons = page.locator('.menu.on .guide-device button');
  await buttons.last().waitFor();
  assert.equal(await buttons.nth(initialDevice).getAttribute('aria-pressed'), 'true');
  const modes = [];
  for (const [i, names] of [['«اكسر»', '«ادفع»'], ['L', 'J'], ['L2', 'LT', '□']].entries()) {
    await buttons.nth(i).tap();
    const detail = page.locator('.menu.on .guide-list dd').last();
    const copy = await detail.innerText();
    for (const name of names) assert.ok(copy.includes(name), copy);
    await detail.scrollIntoViewIfNeeded();
    const visible = await detail.evaluate(el => {
      const b = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
    });
    assert.ok(visible, 'the sword instructions are readable at 130%');
    modes.push(await buttons.nth(i).innerText());
  }
  report.guides.push({ viewport, modes, swordRowReachable: true, initialDevice });
  await page.keyboard.press('Escape'); await tick(page, 2); await page.keyboard.press('Escape'); await tick(page, 2);
}

async function gamepad(page) {
  await openTrial(page, 'shove');
  await page.evaluate(() => {
    const pad = { connected: true, mapping: 'standard', index: 0, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.testPad = pad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad.connected ? pad : null] });
  });
  const button = (i, on) => page.evaluate(([n, pressed]) => {
    const b = testPad.buttons[n]; b.pressed = pressed; b.value = pressed ? 1 : 0;
  }, [i, on]);
  await page.evaluate(() => advanceTechnique('tell'));
  await button(1, true);
  await page.evaluate(() => advanceTechnique('counter')); await tick(page, 2);
  const opening = await page.evaluate(() => ({
    device: __G.input.device, prompt: document.querySelector('.prompt-w.on .tx')?.textContent,
    badges: ['ctx', 'guard', 'dodge', 'technique'].map(c => document.querySelector('.tb.' + c + ' .kh').textContent),
  }));
  assert.equal(opening.device, 'gamepad');
  assert.deepEqual(opening.badges, ['X', 'B', 'A', 'LT']);
  assert.ok(opening.prompt?.includes('LT') && opening.prompt.includes('X'), JSON.stringify(opening));
  await button(6, true); await page.evaluate(() => advanceTechnique('shove')); await tick(page, 3);
  await button(6, false);
  await page.evaluate(() => {
    const C = __G.sys.combat;
    for (let i = 0; i < 300; i++) {
      __G.loop.tick(1 / 60);
      if (C.technique?.kind === 'break' && ['ready', 'guard'].includes(C.player.state)) return;
    }
    throw Error('did not recover after the shove');
  });
  await button(6, true); await tick(page, 3);
  const starts = await page.evaluate(() => techProbe.events.filter(e => e.event === 'technique' && e.phase === 'start').map(e => e.kind));
  assert.deepEqual(starts, ['shove', 'break']);
  await page.evaluate(() => { testPad.connected = false; }); await tick(page);
  const held = await page.evaluate(() => ['guard', 'technique'].filter(a => __G.input.held(a)));
  assert.deepEqual(held, []);
  await page.evaluate(() => {
    testPad.connected = true;
    for (const b of testPad.buttons) { b.pressed = false; b.value = 0; }
    __G.save.settings.textScale = 1.3; __G.events.emit('settings:changed', {});
  });
  await tick(page); await button(9, true); await tick(page, 2); await button(9, false);
  await guide(page, VIEWPORTS[0], 2);
  report.gamepad = { input: 'emulated standard Gamepad API', opening, starts, heldAfterDisconnect: held };
}

async function hiddenModes() {
  const context = await browser.newContext({ viewport: VIEWPORTS[0], hasTouch: true, isMobile: true });
  const page = await context.newPage(); page.on('pageerror', e => report.pageErrors.push(e.message));
  for (const query of ['weapon=staff&foes=1', 'wolves=duel&weapon=staff']) {
    await page.goto(origin + '/harness/harness.html?m=combat&test=1&loop=0&' + query);
    await page.waitForFunction(() => window.__harness?.ready || window.__harness?.error, null, { timeout: 120000 });
    const data = await page.evaluate(() => {
      if (__harness.error) throw Error(__harness.error);
      const G = __hs.G; for (let i = 0; i < 5; i++) G.loop.tick(1 / 60);
      const b = document.querySelector('.tb.technique');
      return { item: G.actors.player.item, fightWeapon: G.sys.combat.active?.weapon,
        wolf: !!G.actors.wolves.duelState?.active, technique: G.sys.combat.technique,
        hidden: b.classList.contains('hidden') && !b.getClientRects().length };
    });
    assert.equal(data.technique, null); assert.ok(data.hidden); assert.equal(data.item, 'staff');
    report.hidden.push({ query, ...data });
  }
  await context.close();
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { createServer } = await import(require('node:url').pathToFileURL(path.join(ROOT, 'game/tools/serve.mjs')).href);
  report.servedRoot = ROOT;
  report.entrySha256 = require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'app/public/game.js'))).digest('hex');
  server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  try {
    browser = await chromium.launch({ executablePath: process.env.HS_CHROMIUM_EXECUTABLE || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true, locale: 'ar-SA', deviceScaleFactor: 1 });
      const page = await context.newPage(); page.on('pageerror', e => report.pageErrors.push(e.message));
      const cdp = await context.newCDPSession(page);
      await openTrial(page, 'break'); await controls(page, cdp, viewport); await layouts(page, viewport);
      await page.locator('.tb.pause').tap(); await tick(page, 2); await guide(page, viewport, 0);
      await counter(page, cdp, viewport);
      await counterStep(page, cdp, viewport);
      if (viewport === VIEWPORTS[0]) await gamepad(page);
      await context.close();
    }
    await hiddenModes(); assert.deepEqual(report.pageErrors, []); report.pass = true;
  } catch (error) { report.error = error.stack; throw error; }
  finally {
    fs.writeFileSync(path.join(OUT, 'technique-controls.json'), JSON.stringify(report, null, 2) + '\n');
    await browser?.close(); await new Promise(resolve => server.close(resolve));
  }
  console.log(JSON.stringify({ pass: report.pass, touchViewports: report.controls.length, layouts: report.layouts.length,
    counterViewports: report.counter.length, hiddenModes: report.hidden.length, report: path.join(OUT, 'technique-controls.json') }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
