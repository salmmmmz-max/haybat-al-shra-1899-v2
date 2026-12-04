#!/usr/bin/env node
/** Focused acceptance for mobile combat. Uses an existing --dev --harness build.
 * Usage: node tools/check_combat_mobile.cjs [output-directory] [simulation-hz=60]
 * No build, deployment, asset changes, or production requests. The technique
 * scenarios use explicit arena fixtures with real actors; the sand match enters
 * through the player's menus and uses trusted browser touch. The bot reads game
 * state and the clock is stepped: this is not a human fun or device latency test.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const OUT = path.resolve(process.argv[2] || process.env.HS_MOBILE_OUT ||
  path.join(__dirname, '../../docs/reviews/combat-mobile-20261205'));
const HZ = Number(process.argv[3] || 60);
assert.ok([20, 30, 60, 120].includes(HZ), 'supported simulation rate');
const report = { pass: false, hz: HZ, evidence: 'Chromium/SwiftShader, stepped clock, trusted touch; no physical-device or human-fun claim',
  technique: [], ringPosition: [], rounds: [], frames: [], errors: [] };
let browser, server, origin;

const button = (page, name) => page.getByRole('button', { name, exact: true });
const tick = (page, count = 1) => page.evaluate(async n => {
  for (let i = 0; i < n; i++) {
    mobile.G.loop.tick(1 / mobile.hz);
    for (let j = 0; j < 6; j++) await Promise.resolve();
  }
}, count);
const advance = (page, seconds) => tick(page, Math.ceil(seconds * HZ));
const techniqueAge = (page, age) => page.evaluate(async age => {
  const G = mobile.G, C = G.sys.combat, start = mobile.events.find(e => e.name === 'technique' && e.phase === 'start');
  if (!start) throw Error('No technique start for timed input');
  for (let i = 0; C.clock - start.t < age && i < mobile.hz * 5; i++) {
    G.loop.tick(1 / mobile.hz); for (let j = 0; j < 6; j++) await Promise.resolve();
  }
  if (C.clock - start.t < age) throw Error('Technique clock stopped before requested age');
}, age);
const snapshot = page => page.evaluate(() => {
  const C = mobile.G.sys.combat;
  return { state: C.player.state, technique: { ...C.technique }, strike: { ...C.actionState('strike') },
    clock: C.clock, events: mobile.events, paused: mobile.G.time.scale === 0 };
});
async function captureFrame(page, filename) {
  const frame = await page.evaluate(async () => {
    const G = mobile.G, C = G.sys.combat;
    // Use the same update/render path as a presented gameplay frame. Record its
    // actual clock below: drawing one frame is deliberately not time-neutral.
    G.loop.render = true;
    try { G.loop.tick(1 / mobile.hz); }
    finally { G.loop.render = false; }
    for (let i = 0; i < 6; i++) await Promise.resolve();
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const F = C.active?.foes[0], p = G.actors.player;
    const actor = a => ({ clip: a.clip, clipTime: a.clipTime, overlay: a.overlayClip,
      feet: ['LeftFoot', 'RightFoot'].map(name => {
        const b = a.root.getObjectByName(name); return b ? b.getWorldPosition(b.position.clone()).toArray() : null;
      }) });
    return { clock: C.clock, real: G.time.now, state: C.player.state,
      technique: { ...C.technique }, strike: { ...C.actionState('strike') },
      player: { position: [p.pos.x, p.pos.y, p.pos.z], ...actor(p.actor) },
      foe: F && { state: F.state, position: [F.pos.x, F.pos.y, F.pos.z],
        tactics: F.ringTactics && { mode: F.ringTactics.mode, recovering: F.ringTactics.recovering }, ...actor(F.actor) },
      buttons: ['ctx', 'technique'].map(name => {
        const b = document.querySelector('.tb.' + name);
        return { name, text: b.querySelector('.l')?.textContent, state: b.dataset.actionState,
          disabled: b.getAttribute('aria-disabled'), busy: b.getAttribute('aria-busy') };
      }), calls: G.renderer.info.render.calls, triangles: G.renderer.info.render.triangles };
  });
  assert.ok(frame.calls > 0 && frame.triangles > 0, 'capture rendered the game scene');
  await page.screenshot({ path: path.join(OUT, filename) });
  report.frames.push({ filename, ...frame });
  return frame;
}
const waitFor = (page, key, seconds = 5) => page.evaluate(async ({ key, seconds }) => {
  const G = mobile.G, C = G.sys.combat;
  for (let i = 0; i < Math.ceil(seconds * mobile.hz); i++) {
    const f = C.active?.foes[0], e = mobile.events;
    const done = key === 'fight' ? f && G.state.mode === 'play' && G.ui.touch.active
      : key === 'tell' ? f?.state === 'windup' && f.tele - f.t <= .08
      : key === 'counter' ? C.ui.counter
      : key === 'start' ? e.some(x => x.name === 'technique' && x.phase === 'start')
      : key === 'impact' ? e.some(x => x.name === 'technique' && ['hit', 'whiff'].includes(x.phase))
      : key === 'telegraph' ? e.some(x => x.name === 'telegraph') : false;
    if (done) return;
    G.loop.tick(1 / mobile.hz);
    for (let j = 0; j < 6; j++) await Promise.resolve();
    if (i % 120 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  throw Error('Timed out waiting for ' + key + ': ' + JSON.stringify({ state: C.player.state, technique: C.technique, events: mobile.events }));
}, { key, seconds });

async function installProbe(page, global) {
  await page.evaluate(({ global, hz }) => {
    const G = global === 'harness' ? __hs.G : __G;
    G.loop.stop(); G.loop.render = false;
    window.mobile = { G, hz, events: [], trusted: 0, points: [], pointerTrace: [] };
    window.addEventListener('touchstart', e => { if (e.isTrusted) mobile.trusted++; }, true);
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture']) {
      window.addEventListener(type, e => {
        mobile.pointerTrace.push({ type, id: e.pointerId, x: e.clientX, y: e.clientY,
          target: e.target.closest?.('button')?.className || e.target.className?.baseVal || e.target.className,
          trusted: e.isTrusted });
        if (mobile.pointerTrace.length > 80) mobile.pointerTrace.shift();
      }, true);
    }
    for (const name of ['technique', 'swing', 'dodge', 'hit', 'parry', 'telegraph', 'ringPoint']) {
      G.events.on('combat:' + name, e => {
        const row = { name, t: G.sys.combat.clock, kind: e.kind, phase: e.phase, on: e.on,
          foe: e.foe?.id, guarded: e.guarded, pattern: e.pattern, in: e.in, winner: e.winner,
          player: e.player, opponent: e.opponent };
        mobile.events.push(row);
        if (name === 'ringPoint') mobile.points.push(row);
      });
    }
  }, { global, hz: HZ });
}

async function touchAt(page, cdp, selector, type = 'touchStart') {
  const b = await page.locator(selector).boundingBox(); assert.ok(b, selector + ' visible');
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ id: 1, x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
}
const release = cdp => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
async function readyChoice(page, label) {
  for (let i = 0; i < HZ * 10; i += 4) {
    const target = button(page, label);
    if (await target.isVisible() && !await target.evaluate(el => el.classList.contains('lock'))) return;
    await tick(page, 4);
  }
  throw Error('Choice did not unlock: ' + label);
}

async function freshTechnique(page, kind) {
  await page.evaluate(kind => {
    const G = mobile.G, C = G.sys.combat, R = G.actors.raiders, p = G.actors.player;
    C.onBeatEnd(); R.clear(); G.ui.menus.showPause(false); G.setPaused(false); G.setMode('play');
    G.ui.touch.reset();
    for (const source of ['ui', 'key', 'pad', 'feed']) G.input.clearSource(source);
    G.input.sample(1 / mobile.hz); G.sys.juice.reset();
    p.setScripted(false); p.teleport(0, 4, Math.PI); p.equip('sword'); G.actors.cam.yaw = Math.PI; G.actors.cam.snap();
    const foe = R.spawn('mobile-partner', { model: 'leader', style: 'leader', weapon: 'sword',
      x: 0, z: kind === 'shove' ? 2.1 : 2.4, yaw: 0, poise: 1000 });
    const fight = C.start({ id: 'mobile-fixture', weapon: 'sword', foes: [foe], adaptive: false,
      arena: { cx: 0, cz: 0, r: 14 }, sparring: true });
    fight.nextAttack = Infinity; // isolate the requested input transition; the actor/attack update remains real
    mobile.events = [];
    if (kind === 'shove') { fight.attackers.push(foe); foe.attack('slash'); }
    else foe.guard(10);
  }, kind);
  await tick(page, 2);
}

async function startTechnique(page, cdp, kind, keepGuard = false) {
  await freshTechnique(page, kind);
  if (kind === 'shove') {
    await waitFor(page, 'tell'); await touchAt(page, cdp, '.tb.guard'); await waitFor(page, 'counter');
    await release(cdp); await tick(page);
  }
  if (keepGuard) {
    await touchAt(page, cdp, '.tb.guard'); await tick(page);
    const g = await page.locator('.tb.guard').boundingBox(), t = await page.locator('.tb.technique').boundingBox();
    const gp = { id: 1, x: g.x + g.width / 2, y: g.y + g.height / 2 },
      tp = { id: 2, x: t.x + t.width / 2, y: t.y + t.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [gp, tp] });
    await waitFor(page, 'start');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [tp] });
  } else { await page.locator('.tb.technique').tap(); await waitFor(page, 'start'); }
  assert.equal((await snapshot(page)).events.find(e => e.name === 'technique' && e.phase === 'start').kind, kind);
}

async function checkTechnique(page, cdp) {
  await page.goto(origin + '/harness/harness.html?m=combat&pose=1&test=1&q=low');
  await page.waitForFunction(() => window.__harness?.ready || window.__harness?.error, null, { timeout: 120000 });
  assert.equal(await page.evaluate(() => __harness.error), null);
  await installProbe(page, 'harness');
  assert.equal(await page.evaluate(() => typeof mobile.G.sys.combat.actionState), 'function', 'the built artifact exposes the new action state');

  for (const kind of ['break', 'shove']) {
    await startTechnique(page, cdp, kind); await techniqueAge(page, kind === 'break' ? .08 : .025);
    if (kind === 'break') await captureFrame(page, 'cancel-01-preparation.png');
    await page.locator('.tb.dodge').tap(); await tick(page);
    let s = await snapshot(page);
    assert.equal(s.state, 'dodge', kind + ' early dodge starts at the next sample');
    assert.equal(s.events.filter(e => e.name === 'technique' && e.phase === 'cancel').length, 1);
    if (kind === 'break') {
      await captureFrame(page, 'cancel-02-transition.png');
      await advance(page, .08); await captureFrame(page, 'cancel-03-evade.png');
    }
    await advance(page, 1);
    s = await snapshot(page);
    assert.equal(s.events.filter(e => e.name === 'technique' && e.phase === 'hit').length, 0, 'cancelled technique cannot hit later');
    report.technique.push({ scenario: kind + '-early-cancel', ...s });

    await startTechnique(page, cdp, kind); await techniqueAge(page, kind === 'break' ? .22 : .17);
    await page.locator('.tb.dodge').tap(); await tick(page);
    s = await snapshot(page);
    assert.equal(s.state, 'technique', kind + ' late dodge cannot erase committed risk');
    assert.equal(s.technique.queuedAction, 'dodge');
    assert.equal(s.events.filter(e => e.name === 'dodge').length, 0);
    await advance(page, 1.4); s = await snapshot(page);
    assert.equal(s.events.filter(e => e.name === 'technique' && e.phase === 'cancel').length, 0);
    assert.equal(s.events.filter(e => e.name === 'dodge').length, 1, 'late dodge runs once after recovery');
    report.technique.push({ scenario: kind + '-committed-dodge', ...s });
  }

  await startTechnique(page, cdp, 'break'); await techniqueAge(page, .08);
  await touchAt(page, cdp, '.tb.guard'); await tick(page);
  let s = await snapshot(page); assert.equal(s.state, 'guard');
  assert.equal(s.events.filter(e => e.name === 'technique' && e.phase === 'cancel').length, 1);
  await release(cdp); await advance(page, .8);
  assert.equal((await snapshot(page)).events.filter(e => e.name === 'technique' && e.phase === 'hit').length, 0);
  report.technique.push({ scenario: 'fresh-guard-cancels', ...s });

  await startTechnique(page, cdp, 'break', true); await waitFor(page, 'impact');
  s = await snapshot(page);
  assert.equal(s.events.filter(e => e.name === 'technique' && e.phase === 'cancel').length, 0, 'already-held guard does not cancel the new technique');
  await release(cdp); report.technique.push({ scenario: 'held-guard-does-not-cancel', ...s });

  for (const follow of ['strike', 'technique']) {
    await startTechnique(page, cdp, 'break'); await waitFor(page, 'impact');
    const selector = follow === 'strike' ? '.tb.ctx' : '.tb.technique';
    const before = await snapshot(page);
    assert.ok(before.technique.recovery > 0 && before.technique.recovery < 1);
    assert.equal(before[follow === 'strike' ? 'strike' : 'technique'].acceptsInput, true);
    if (follow === 'strike') {
      const frame = await captureFrame(page, 'action-01-recovering.png');
      assert.equal(frame.strike.state, 'recovering');
      assert.equal(frame.buttons.find(b => b.name === 'ctx').state, 'recovering');
    }
    await page.locator(selector).tap(); await tick(page); s = await snapshot(page);
    assert.equal(s.technique.queuedAction, follow);
    assert.equal(s[follow === 'strike' ? 'strike' : 'technique'].state, 'queued');
    if (follow === 'strike') {
      const frame = await captureFrame(page, 'action-02-queued.png');
      assert.equal(frame.strike.state, 'queued');
      assert.equal(frame.buttons.find(b => b.name === 'ctx').state, 'queued');
    }
    await advance(page, 1.9); s = await snapshot(page);
    const starts = s.events.filter(e => follow === 'strike' ? e.name === 'swing' : e.name === 'technique' && e.phase === 'start');
    assert.equal(starts.length, follow === 'strike' ? 1 : 2, 'one tap adds exactly one follow-up');
    report.technique.push({ scenario: follow + '-buffered-once', before, ...s });
  }

  await startTechnique(page, cdp, 'break'); await waitFor(page, 'impact');
  await page.locator('.tb.ctx').tap(); await tick(page);
  assert.equal((await snapshot(page)).technique.queuedAction, 'strike');
  await page.locator('.tb.dodge').tap(); await tick(page);
  assert.equal((await snapshot(page)).technique.queuedAction, 'dodge');
  await advance(page, 1.5); s = await snapshot(page);
  assert.equal(s.events.filter(e => e.name === 'swing').length, 0, 'new decision replaces the previous follow-up');
  assert.equal(s.events.filter(e => e.name === 'dodge').length, 1);
  report.technique.push({ scenario: 'newer-dodge-replaces-strike', ...s });

  for (const interruption of ['pointercancel', 'pause']) {
    await startTechnique(page, cdp, 'break'); await waitFor(page, 'impact');
    await touchAt(page, cdp, '.tb.ctx'); await tick(page);
    assert.equal((await snapshot(page)).technique.queuedAction, 'strike');
    if (interruption === 'pointercancel') {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    } else {
      // Keep simultaneous contacts on one CDP input stream. Mixing a held CDP
      // finger with Playwright's separate touchscreen stream leaves its old
      // pointer captured after pause and misroutes the next physical press.
      const strike = await page.locator('.tb.ctx').boundingBox(), pause = await page.locator('.tb.pause').boundingBox();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
        { id: 1, x: strike.x + strike.width / 2, y: strike.y + strike.height / 2 },
        { id: 2, x: pause.x + pause.width / 2, y: pause.y + pause.height / 2 },
      ] });
      await tick(page);
      assert.equal((await snapshot(page)).paused, true);
      await release(cdp);
      await page.locator('.menu.on[data-id="pause"]').getByRole('button', { name: 'أكمل', exact: true }).tap();
    }
    await tick(page); s = await snapshot(page);
    assert.equal(s.technique.queuedAction, null, interruption + ' clears the pending choice');
    await advance(page, 1.5); s = await snapshot(page);
    assert.equal(s.events.filter(e => e.name === 'swing').length, 0, interruption + ' cannot replay the cancelled follow-up');
    report.technique.push({ scenario: interruption + '-flush', ...s });
  }

  await startTechnique(page, cdp, 'break'); await techniqueAge(page, .22);
  await touchAt(page, cdp, '.tb.dodge'); await tick(page);
  report.dodgeTouchProbe = await page.evaluate(() => {
    const b = document.querySelector('.tb.dodge'), r = b.getBoundingClientRect();
    return { state: { ...mobile.G.sys.combat.technique }, pointers: mobile.pointerTrace.slice(-20),
      button: { x: r.x, y: r.y, width: r.width, height: r.height, class: b.className },
      hit: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button')?.className };
  });
  assert.equal((await snapshot(page)).technique.queuedAction, 'dodge', JSON.stringify(report.dodgeTouchProbe));
  assert.ok(await page.locator('.tb.dodge').evaluate(el => el.classList.contains('queued')), 'accepted delayed dodge has the queued border');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await tick(page);
  assert.equal((await snapshot(page)).technique.queuedAction, null, 'cancelled dodge gesture clears its delayed action');
  assert.equal(await page.locator('.tb.dodge').evaluate(el => el.classList.contains('queued')), false, 'pointer cancellation clears the queued dodge border');
  await advance(page, 1.5); s = await snapshot(page);
  assert.equal(s.events.filter(e => e.name === 'dodge').length, 0, 'cancelled late dodge never fires after recovery');
  report.technique.push({ scenario: 'pointercancel-dodge-flush', ...s });
}

async function enterSand(page) {
  await page.goto(origin + '/?try=combat&dev=1&seed=71&q=low');
  await button(page, 'ابدأ المنازلة').tap({ timeout: 120000 });
  await button(page, 'خطّ الرمل').waitFor({ timeout: 120000 });
  await page.locator('.choices:not(.hidden) button:not(.lock)').first().waitFor();
  await installProbe(page, 'trial');
  await button(page, 'خطّ الرمل').tap(); await readyChoice(page, 'ابدأ المناوشة');
  await button(page, 'ابدأ المناوشة').tap(); await waitFor(page, 'fight');
}

async function checkPosition(page) {
  await enterSand(page);
  await page.evaluate(() => {
    const G = mobile.G, C = G.sys.combat, f = C.active, F = f.foes[0], p = G.actors.player, A = f.arena;
    if (!F.ringTactics) throw Error('sand opponent has no ring tactics in the built artifact');
    f.nextAttack = Infinity;
    // Position-only fixture: no movement/defense decision or collision result is replaced.
    p.teleport(A.cx, A.cz + .2, Math.PI);
    F.pos.x = A.cx; F.pos.z = A.cz - 2.24; F.state = 'circle'; F.pattern = null;
    mobile.ringCapture = { centre: [A.cx, A.cz], began: C.clock, samples: [] };
    mobile.sampleRing = () => {
      mobile.ringCapture.samples.push({ t: C.clock - mobile.ringCapture.began, x: F.pos.x, z: F.pos.z,
        radius: Math.hypot(F.pos.x - A.cx, F.pos.z - A.cz), state: F.state,
        mode: F.ringTactics.mode, recovering: F.ringTactics.recovering });
    };
    mobile.sampleRing();
  });
  const advanceRing = age => page.evaluate(async age => {
    const G = mobile.G, C = G.sys.combat;
    for (let i = 0; C.clock - mobile.ringCapture.began < age && i < mobile.hz * 5; i++) {
      G.loop.tick(1 / mobile.hz); for (let j = 0; j < 6; j++) await Promise.resolve();
      mobile.sampleRing();
    }
  }, age);
  for (const [age, filename] of [[0, 'ring-return-01-edge.png'], [.35, 'ring-return-02-walking-guard.png'], [.75, 'ring-return-03-centre.png']]) {
    await advanceRing(age); await captureFrame(page, filename);
    await page.evaluate(() => mobile.sampleRing());
  }
  await advanceRing(1.15);
  const result = await page.evaluate(() => mobile.ringCapture);
  assert.ok(result.samples.some(s => s.mode === 'recover' && s.recovering), 'edge distance causes a visible recovery decision');
  assert.ok(result.samples.at(-1).radius < result.samples[0].radius - .3, 'opponent walks toward the middle');
  let largestStep = 0;
  for (let i = 1; i < result.samples.length; i++) largestStep = Math.max(largestStep,
    Math.hypot(result.samples[i].x - result.samples[i - 1].x, result.samples[i].z - result.samples[i - 1].z));
  assert.ok(largestStep < 3.6 / HZ + .005, 'return uses movement rather than a position snap');
  report.ringPosition.push({ scenario: 'edge-return', largestStep, ...result });

  for (const pressure of [false, true]) {
    await enterSand(page);
    await page.evaluate(pressure => {
      const G = mobile.G, C = G.sys.combat, fight = C.active, F = fight.foes[0], A = fight.arena;
      G.actors.player.teleport(A.cx, A.cz + (pressure ? 2.22 : .92), Math.PI);
      F.pos.x = A.cx; F.pos.z = A.cz + (pressure ? .3 : -.92);
      F.state = 'circle'; F.pattern = null; fight.attackers.length = 0;
      mobile.events = []; fight.nextAttack = C.clock + .02;
    }, pressure);
    await waitFor(page, 'telegraph', 8);
    const selected = await page.evaluate(() => ({
      mode: mobile.G.sys.combat.active.foes[0].ringTactics.mode,
      attack: mobile.events.find(e => e.name === 'telegraph'),
      radius: Math.hypot(mobile.G.actors.player.pos.x - mobile.G.sys.combat.active.arena.cx,
        mobile.G.actors.player.pos.z - mobile.G.sys.combat.active.arena.cz),
    }));
    assert.equal(selected.mode, pressure ? 'pressure' : 'measure');
    assert.equal(selected.attack.kind, pressure ? 'thrust' : 'slash', 'position changes the actual next telegraphed attack');
    assert.ok(selected.attack.in > 0, 'an attack is announced before its contact');
    report.ringPosition.push({ scenario: pressure ? 'player-near-edge' : 'both-near-centre', ...selected });
  }
}

async function checkRounds(page, cdp) {
  await enterSand(page); // fresh natural start after the position fixture
  let held = 'none', respondedTo = 0;
  const letGo = async () => { if (held !== 'none') await release(cdp); held = 'none'; };
  async function act(want) {
    await letGo();
    if (want === 'walk') {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: 140, y: 260 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: 140, y: 215 }] }); held = 'walk';
    } else if (want === 'guard') { await touchAt(page, cdp, '.tb.guard'); held = 'guard'; }
    else if (want === 'shove') {
      await page.locator('.tb.technique').tap();
      respondedTo = await page.evaluate(() => mobile.events.filter(e => e.name === 'parry').length);
    }
  }
  async function match(assisted) {
    const began = await page.evaluate(() => mobile.G.time.now);
    for (let iteration = 0; iteration < 1500; iteration++) {
      const next = await page.evaluate(async ({ assisted, held, respondedTo, began }) => {
        const G = mobile.G, C = G.sys.combat;
        if (G.time.now - began > 180) throw Error('Sand match exceeded 180 simulated seconds without a result');
        for (let i = 0; i < 3 * mobile.hz; i++) {
          const choices = document.querySelector('.choices:not(.hidden) button:not(.lock)');
          if (choices) return 'choice';
          const F = C.active?.foes[0], p = G.actors.player.pos;
          if (assisted && F && G.state.mode === 'play' && !G.input.locked) {
            if (C.ui.counter && mobile.events.filter(e => e.name === 'parry').length > respondedTo && C.technique.acceptsInput) return 'shove';
            const distance = Math.hypot(F.pos.x - p.x, F.pos.z - p.z);
            const danger = F.state === 'windup' && F.tele - F.t < .12 || F.state === 'strike';
            const want = danger ? 'guard' : distance > (held === 'walk' ? 1.25 : 1.45) ? 'walk' : 'none';
            if (want !== held) return want;
          }
          G.loop.tick(1 / mobile.hz); for (let j = 0; j < 6; j++) await Promise.resolve();
          if (i % 120 === 0) await new Promise(resolve => setTimeout(resolve, 0));
        }
        return 'continue';
      }, { assisted, held, respondedTo, began });
      if (next === 'continue') continue;
      if (next !== 'choice') { await act(next); await tick(page); continue; }
      await letGo();
      const summary = await page.locator('.choices:not(.hidden) .prompt').innerText();
      if (!await button(page, 'ارجع إلى وسط الدائرة').count()) return summary;
      assert.match(summary, /النقطة/, 'round completes with a scored outcome rather than timing out');
      await button(page, 'ارجع إلى وسط الدائرة').tap(); await tick(page, 8);
    }
    throw Error('No complete sand match within the bounded control budget');
  }
  const win = await match(true); assert.match(win, /فزت/); report.rounds.push({ play: 'guard-and-shove bot', result: win });
  await button(page, 'أعد الجولة').tap(); await readyChoice(page, 'ابدأ المناوشة');
  await button(page, 'ابدأ المناوشة').tap(); await waitFor(page, 'fight');
  const loss = await match(false); assert.match(loss, /فاز رفيقك/); report.rounds.push({ play: 'idle rematch', result: loss });
  const result = await page.evaluate(() => ({ points: mobile.points, trusted: mobile.trusted }));
  assert.ok(result.points.filter(p => p.winner === 'player').length >= 2);
  assert.ok(result.points.filter(p => p.winner === 'opponent').length >= 2);
  assert.ok(result.trusted > 0);
  report.ringMatch = result;
  await button(page, 'غيّر التدريب').tap(); await readyChoice(page, 'خطّ الرمل');
  assert.ok(await button(page, 'خطّ الرمل').isVisible());
  const clean = await page.evaluate(() => ({ active: !!mobile.G.sys.combat.active,
    groove: !!mobile.G.scene.getObjectByName('sand-line-groove'),
    partner: !!mobile.G.actors.raiders.get('sand-line-partner') }));
  assert.deepEqual(clean, { active: false, groove: false, partner: false });
  report.cleanup = clean;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { createServer } = await import('./serve.mjs');
  const { STORY_KEY, STORY_BACKUP, readStory } = await import('../src/core/save.js');
  const { COPY_KEYS, freshWorld, seal } = await import('../src/systems/worldsave.js');
  server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  try {
    browser = await chromium.launch({ executablePath: process.env.HS_CHROMIUM_EXECUTABLE || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const options = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, locale: 'ar-SA' };
    const fixtureContext = await browser.newContext(options);
    const fixturePage = await fixtureContext.newPage(), fixtureCdp = await fixtureContext.newCDPSession(fixturePage);
    fixturePage.setDefaultTimeout(45000); fixturePage.on('pageerror', e => report.errors.push(e.message));
    await checkTechnique(fixturePage, fixtureCdp); await fixtureContext.close();
    const story = readStory({ v: 2, id: 'mobile-acceptance', chapter: 2, beat: 'c2_wall', unlocked: 4 });
    const saved = { [STORY_KEY]: JSON.stringify(story), [STORY_BACKUP]: JSON.stringify({ ...story, beat: 'c2_ration' }) };
    COPY_KEYS.forEach((key, i) => { saved[key] = seal({ ...freshWorld(), seq: i + 3 }); });
    const context = await browser.newContext({ ...options,
      storageState: { cookies: [], origins: [{ origin, localStorage: Object.entries(saved).map(([name, value]) => ({ name, value })) }] } });
    const page = await context.newPage(), cdp = await context.newCDPSession(page);
    page.setDefaultTimeout(45000); page.on('pageerror', e => report.errors.push(e.message));
    await checkPosition(page); await checkRounds(page, cdp);
    const after = await page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(saved));
    assert.deepEqual(after, saved, 'practice choices, wins, losses and exit preserve every journey save copy');
    report.preservedSaveCopies = Object.keys(saved).length;
    assert.deepEqual(report.errors, []); report.pass = true;
  } catch (error) { report.error = error.stack; throw error; }
  finally {
    fs.writeFileSync(path.join(OUT, 'combat-mobile.json'), JSON.stringify(report, null, 2) + '\n');
    await browser?.close(); if (server) await new Promise(resolve => server.close(resolve));
  }
  console.log(JSON.stringify({ pass: report.pass, hz: HZ, technique: report.technique.length,
    ringPosition: report.ringPosition.length, rounds: report.rounds.length, report: path.join(OUT, 'combat-mobile.json') }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
