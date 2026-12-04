#!/usr/bin/env node
/** Focused, reproducible combat-rhythm acceptance on an existing dev+harness build.
 * node tools/check_combat_rhythm.cjs --out DIR [--project REPO] [--baseline] [--hz 60] [--only guard|spar]
 * The natural-guard fixture constrains spacing and defers attack tokens, but never
 * calls guard(), overrides AI decisions, writes damage, or rewrites a guard timer.
 * The spar enters through the real menu. Every player action is trusted browser
 * touch; the controller reads simulation state. This is not human play, perceived
 * readability, physical-phone performance, or a bot win-rate benchmark.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const args = process.argv.slice(2), value = (key, fallback) => args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
const PROJECT = path.resolve(value('--project', path.join(__dirname, '../..')));
const BASELINE = args.includes('--baseline'), HZ = Number(value('--hz', '60'));
const ONLY = value('--only', 'all');
const OUT = path.resolve(value('--out', process.env.HS_RHYTHM_OUT || path.join(__dirname,
  '../../docs/reviews/combat-rhythm-20261205', BASELINE ? 'baseline' : 'after')));
assert.ok([20, 30, 60, 120].includes(HZ));
assert.ok(['all', 'guard', 'spar'].includes(ONLY));
const reportFile = path.join(OUT, 'combat-rhythm.json');
const report = { pass: false, mode: BASELINE ? 'baseline' : 'after', hz: HZ, project: PROJECT,
  evidence: 'Existing dev+harness build; Chromium/SwiftShader; stepped clock and state-aware controller; all actions trusted touch.',
  fixture: 'Natural considerGuard, close orbit 1.8 m, attack token deferred. No guard calls, guard timer writes, damage writes, or substituted actor methods.',
  source: {}, guard: [], spar: [], frames: [], errors: [] };
let server, browser, origin, activePage, writeReport = false;
const importProject = relative => import(pathToFileURL(path.join(PROJECT, relative)).href);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const tick = (page, n = 1) => page.evaluate(n => rhythm.step(n), n);

async function install(page, harness) {
  await page.evaluate(({ harness, hz }) => {
    const G = harness ? __hs.G : __G, C = G.sys.combat;
    G.loop.stop(); G.loop.render = false;
    const r = window.rhythm = { G, hz, began: G.time.now, rng: G.rng, events: [], guards: [], trusted: 0, transition: null,
      firstCharge: null, firstChargeOutcome: null, maxLeaderStepBeforeTell: 0, waitingDrift: 0,
      damageProbe: null, counterUsed: 0, lastFoeState: null, initialLeader: null, lastLeader: null };
    window.addEventListener('touchstart', e => { if (e.isTrusted) r.trusted++; }, true);
    const player = () => ({ poise: C.player.poise, knockdowns: C.player.knockdowns, state: C.player.state,
      position: [G.actors.player.pos.x, G.actors.player.pos.z] });
    r.player = player;
    r.hud = () => {
      const rect = s => { const e = document.querySelector(s); if (!e) return null;
        const b = e.getBoundingClientRect(), c = getComputedStyle(e);
        return b.width && b.height && c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) > .05
          ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; };
      const bar = document.querySelector('.chud:not(.off) .poise:not(.off) .leader:not([hidden]) .trk');
      const poise = rect('.chud:not(.off) .poise:not(.off)'), prompt = rect('.prompt-w.on');
      const overlap = !!(poise && prompt && poise.x < prompt.x + prompt.w && poise.x + poise.w > prompt.x
        && poise.y < prompt.y + prompt.h && poise.y + poise.h > prompt.y);
      return { visible: !!bar, max: bar && Number(bar.getAttribute('aria-valuemax')),
        now: bar && Number(bar.getAttribute('aria-valuenow')), label: bar?.getAttribute('aria-label'),
        value: document.querySelector('.poise .leader .value')?.textContent, poise, prompt, overlap };
    };
    const events = ['start', 'end', 'telegraph', 'strike', 'swing', 'technique', 'parry', 'hit', 'evade', 'dodge', 'whiff', 'down', 'knockdown', 'shout'];
    for (const name of events) G.events.on('combat:' + name, e => {
      const F = e.foe;
      const row = { index: r.events.length, name, t: C.clock, id: e.id, kind: e.kind, phase: e.phase, guarded: e.guarded,
        on: e.on, foe: F?.id, in: e.in, result: e.result, perfect: e.perfect,
        player: player(), foePattern: F?.pattern, foeState: F?.state, foeAge: F?.t, foePoise: F?.poise,
        staggerLeft: F?.state === 'stagger' ? F.staggerT - F.t : null,
        position: F && [F.pos.x, F.pos.z], distance: F && Math.hypot(F.pos.x - G.actors.player.pos.x, F.pos.z - G.actors.player.pos.z) };
      r.events.push(row);
      if (name === 'telegraph' && e.kind === 'charge' && e.foe?.id === 'trial-0' && !r.firstCharge) {
        const slot = F.slot;
        r.firstCharge = { ...row, windup: F.tele, heading: F.yaw,
          ringIndices: slot?.cres.geometry.index.count, glint: slot?.glint.material.color.toArray(),
          pairOut: C.active.foes.filter(x => x.id !== 'trial-0').every(x => x.out) };
      }
      if (r.firstCharge && !r.firstChargeOutcome && e.foe?.id === 'trial-0' && F.pattern === 'charge' &&
        (name === 'hit' && e.on === 'player' || name === 'evade' || name === 'whiff' && e.by !== 'player'))
        r.firstChargeOutcome = { ...row };
      if (name === 'hit' && e.on === 'player' && e.kind === 'hit' && r.damageProbe) r.damageProbe.resolved = true;
    });
    r.step = async n => {
      for (let i = 0; i < n; i++) {
        const before = player();
        G.loop.tick(1 / hz);
        for (let k = 0; k < 6; k++) await Promise.resolve();
        const f = C.active, F = G.actors.raiders.get('rhythm-natural'), L = G.actors.raiders.get('trial-0');
        if (F?.state === 'guard' && r.lastFoeState !== 'guard') {
          r.guards.push({ t: C.clock - F.t, duration: F.guardT + F.t, age: F.t,
            position: [F.pos.x, F.pos.z], distance: Math.hypot(F.pos.x - G.actors.player.pos.x, F.pos.z - G.actors.player.pos.z) });
        }
        r.lastFoeState = F?.state;
        if (L) {
          const pos = [L.pos.x, L.pos.z];
          if (!r.initialLeader) r.initialLeader = pos;
          if (!r.transition && !L.engaged) r.waitingDrift = Math.max(r.waitingDrift, Math.hypot(pos[0] - r.initialLeader[0], pos[1] - r.initialLeader[1]));
          if (r.lastLeader && !r.firstCharge) r.maxLeaderStepBeforeTell = Math.max(r.maxLeaderStepBeforeTell,
            Math.hypot(pos[0] - r.lastLeader[0], pos[1] - r.lastLeader[1]));
          r.lastLeader = pos;
          if (!r.transition && L.engaged && f?.foes.length === 3 && f.foes.filter(x => x !== L).every(x => x.out)) {
            r.transition = { t: C.clock, before, after: player(), leaderPoise: L.poise, leaderMax: L.maxPoise,
              position: pos, starts: r.events.filter(e => e.name === 'start').length,
              objective: G.sys.objectives.current?.key, hud: r.hud() };
          }
        }
        if (i % 120 === 119) await new Promise(resolve => setTimeout(resolve, 0));
      }
    };
  }, { harness, hz: HZ });
}

async function capture(page, filename) {
  const frame = await page.evaluate(async () => {
    const { G } = rhythm, C = G.sys.combat;
    await document.fonts.ready;
    // Every pose, camera and HUD state was already advanced by the real game loop.
    // Drawing that exact displayed sample adds no extra reaction time to the fixture.
    G.renderer.render(G.scene, G.camera);
    const project = v => { v.project(G.camera); return { x: (v.x * .5 + .5) * innerWidth,
      y: (-v.y * .5 + .5) * innerHeight, z: v.z }; };
    const foes = G.actors.raiders.all.map(F => ({ id: F.id, state: F.state, engaged: !!F.engaged, out: F.out,
      visible: F.actor.root.visible, poise: F.poise, position: [F.pos.x, F.pos.y, F.pos.z],
      clip: F.actor.clip, clipTime: F.actor.clipTime,
      head: project(F.pos.clone().setY(F.pos.y + 1.6)), tip: project(F.tip(F.pos.clone())) }));
    return { clock: C.clock, player: rhythm.player(), foes, hud: rhythm.hud(),
      action: { ...C.actionState('strike') }, technique: { ...C.technique },
      calls: G.renderer.info.render.calls, triangles: G.renderer.info.render.triangles,
      objective: G.sys.objectives.current?.text };
  });
  assert.ok(frame.calls > 0 && frame.triangles > 0, 'the captured sample rendered the real game');
  await page.screenshot({ path: path.join(OUT, filename) });
  report.frames.push({ filename, ...frame });
  return frame;
}

function touch(page, cdp) {
  let held = null;
  const release = async () => { if (held) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); held = null; };
  const point = async selector => { const b = await page.locator(selector).boundingBox(); assert.ok(b, selector + ' is visible');
    return { id: 1, x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  return {
    release,
    async hold(selector) { if (held === selector) return; await release();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [await point(selector)] }); held = selector; },
    async tap(selector) { await release(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [await point(selector)] });
      held = selector; await tick(page); await release(); },
    async sideDodge() { await release(); const { width, height } = page.viewportSize();
      const x = width * .64, y = height * .40, t = Date.now() / 1000;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', timestamp: t, touchPoints: [{ id: 1, x, y }] });
      held = 'flick';
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', timestamp: t + .016, touchPoints: [{ id: 1, x: x + 26, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', timestamp: t + .032, touchPoints: [{ id: 1, x: x + 65, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', timestamp: t + .05, touchPoints: [] }); held = null; },
    get held() { return held; },
  };
}

async function freshGuard(page) {
  await page.evaluate(() => {
    const r = rhythm, G = r.G, C = G.sys.combat, p = G.actors.player;
    C.onBeatEnd(); G.actors.raiders.clear(); G.ui.touch.reset();
    for (const source of ['ui', 'key', 'pad', 'feed']) G.input.clearSource(source);
    G.input.sample(1 / r.hz); G.sys.juice.reset(); G.rng = r.rng.fork('rhythm-natural');
    G.setMode('play'); p.setScripted(false); p.teleport(0, 4, Math.PI); p.equip('sword');
    G.actors.cam.yaw = Math.PI; G.actors.cam.snap();
    const F = G.actors.raiders.spawn('rhythm-natural', { model: 'leader', style: 'leader', weapon: 'sword',
      x: 0, z: 2.1, yaw: 0, poise: 1000 });
    const f = C.start({ id: 'rhythm-natural', foes: [F], adaptive: false, arena: { cx: 0, cz: 0, r: 14 } });
    f.nextAttack = Infinity;
    F.ringR = 1.8; // Common, explicit close-spacing fixture; the independent guard decision remains untouched.
    r.events = []; r.guards = []; r.lastFoeState = null;
  });
  await page.evaluate(async () => {
    for (let i = 0; i < rhythm.hz * 20 && !rhythm.guards.length; i++) await rhythm.step(1);
    if (!rhythm.guards.length) throw Error('No natural guard within 20 simulated seconds');
  });
}
async function guardAge(page, age) {
  await page.evaluate(async age => {
    const F = rhythm.G.actors.raiders.get('rhythm-natural');
    for (let i = 0; F.state === 'guard' && F.t + 1e-8 < age && i < rhythm.hz * 4; i++) await rhythm.step(1);
    if (F.state !== 'guard') throw Error('Natural guard ended before input age ' + age);
  }, age);
}
async function guardCheck(page, cdp) {
  await page.goto(origin + '/harness/harness.html?m=combat&pose=1&test=1&q=low&seed=71');
  await page.waitForFunction(() => window.__harness?.ready || window.__harness?.error, null, { timeout: 120000 });
  assert.equal(await page.evaluate(() => __harness.error), null);
  await install(page, true);
  await page.evaluate(() => { rhythm.G.save.settings.textScale = 1.3;
    const ui = document.getElementById('ui'); ui.style.setProperty('--ts', '1.3'); ui.classList.add('ts-l'); });
  const finger = touch(page, cdp);
  for (const scenario of ['react-break-follow', 'ordinary-strike', 'late-break']) {
    await finger.release(); await freshGuard(page);
    const guard = await page.evaluate(() => rhythm.guards[0]);
    const range = BASELINE ? [.55, .85] : [1.1, 1.35];
    assert.ok(guard.duration >= range[0] - 1e-6 && guard.duration <= range[1] + 1e-6, 'natural guard uses its authored duration');
    const age = scenario === 'react-break-follow' ? .10 + .30 : scenario === 'ordinary-strike' ? .10 + .15 : guard.duration - .075;
    await guardAge(page, age);
    const before = await page.evaluate(() => { const F = rhythm.G.actors.raiders.get('rhythm-natural');
      return { t: rhythm.G.sys.combat.clock, age: F.t, remaining: F.guardT, distance: Math.hypot(F.pos.x - rhythm.G.actors.player.pos.x, F.pos.z - rhythm.G.actors.player.pos.z) }; });
    if (scenario === 'react-break-follow') await capture(page, 'guard-01-decision.png');
    await finger.tap(scenario === 'ordinary-strike' ? '.tb.ctx' : '.tb.technique');
    await page.evaluate(async scenario => {
      for (let i = 0; i < rhythm.hz * 3; i++) {
        const done = rhythm.events.some(e => scenario === 'ordinary-strike' ? e.name === 'hit' && e.on === 'rhythm-natural'
          : e.name === 'technique' && ['hit', 'whiff'].includes(e.phase));
        if (done) return;
        await rhythm.step(1);
      }
      throw Error('No contact result for ' + scenario);
    }, scenario);
    let queued = null;
    if (scenario === 'react-break-follow') {
      await finger.tap('.tb.ctx');
      queued = await page.evaluate(() => ({ ...rhythm.G.sys.combat.actionState('strike') }));
      assert.equal(queued.state, 'queued'); assert.equal(queued.queuedAction, 'strike');
      await page.evaluate(async () => {
        for (let i = 0; i < rhythm.hz * 3; i++) {
          if (rhythm.events.some(e => e.name === 'hit' && e.on === 'rhythm-natural')) return;
          await rhythm.step(1);
        }
        throw Error('Queued follow-up never reached the opponent');
      });
      await capture(page, 'guard-02-follow-through.png');
    }
    const row = await page.evaluate(() => ({ events: rhythm.events, guards: rhythm.guards, trusted: rhythm.trusted,
      player: rhythm.player(), action: { ...rhythm.G.sys.combat.actionState('strike') } }));
    row.scenario = scenario; row.guard = guard; row.pressed = before; row.queued = queued;
    const technique = row.events.find(e => e.name === 'technique' && e.phase === 'hit');
    if (scenario === 'ordinary-strike') assert.equal(row.events.find(e => e.name === 'hit' && e.on === 'rhythm-natural')?.kind, 'block');
    else if (scenario === 'late-break') {
      assert.ok(technique, 'late cut still reports its real contact');
      assert.equal(technique.guarded, false, 'a cut arriving after the guard cannot manufacture a guard-break opening');
      assert.ok(technique.staggerLeft === null || technique.staggerLeft < .5, 'ordinary flinch is not the .68 s guard-break opening');
    } else {
      assert.ok(technique, 'the heavy cut reaches the opponent');
      assert.equal(technique.guarded, !BASELINE, 'the fixed .30 s reaction exposes the old opportunity and the new usable hold');
      const follow = row.events.find(e => e.name === 'hit' && e.on === 'rhythm-natural');
      assert.equal(row.events.filter(e => e.name === 'swing').length, 1);
      if (!BASELINE) {
        assert.equal(follow.kind, 'hit');
        assert.equal(follow.foeState, 'stagger');
        assert.ok(follow.t - technique.t < .68 + 1 / HZ, 'one queued strike lands inside the earned opening');
      }
      row.desiredOpeningAvailable = technique.guarded && follow?.kind === 'hit';
    }
    assert.ok(row.trusted > 0);
    report.guard.push(row);
    await tick(page, Math.ceil(HZ * .9));
  }
}

async function enterSpar(page) {
  await page.goto(origin + '/?try=combat&dev=1&seed=71&q=low');
  const start = button(page, 'ابدأ المنازلة'); await start.waitFor({ timeout: 120000 });
  await page.evaluate(() => { __G.loop.render = false; }); await start.tap();
  await page.locator('.choices:not(.hidden) button:not(.lock)').first().waitFor({ timeout: 120000 });
  await install(page, false); await button(page, 'منازلة ثلاثة').tap();
  await page.evaluate(async () => {
    for (let i = 0; i < rhythm.hz * 15; i++) {
      if (rhythm.G.sys.combat.active?.foes.length && rhythm.G.state.mode === 'play') return;
      await rhythm.step(1);
    }
    throw Error('The player menu did not start the spar');
  });
  await tick(page);
  return page.evaluate(() => ({ player: rhythm.player(), active: rhythm.G.sys.combat.active.foes.map(f => ({ id: f.id, poise: f.poise })),
    visible: rhythm.G.actors.raiders.all.map(f => ({ id: f.id, engaged: !!f.engaged, visible: f.actor.root.visible, poise: f.poise, maxPoise: f.maxPoise,
      position: [f.pos.x, f.pos.z] })) }));
}

async function playSpar(page, cdp, policy, saved) {
  const initial = await enterSpar(page), finger = touch(page, cdp);
  const row = { policy, initial, checkpoints: {}, result: null };
  report.spar.push(row);
  if (!BASELINE) {
    assert.deepEqual(initial.active.map(x => x.id), ['trial-1', 'trial-2']);
    assert.deepEqual(initial.active.map(x => x.poise), [110, 130]);
    const leader = initial.visible.find(f => f.id === 'trial-0');
    assert.ok(leader.visible && !leader.engaged); assert.equal(leader.maxPoise, 170);
  }
  if (report.spar.length === 1) await capture(page, 'spar-01-entry.png');
  let firstResponse = false, transitionSeen = false, redSeen = false, outcomeSeen = false, barSeen = false;
  let completed = false;
  for (let decision = 0; decision < 1600; decision++) {
    const action = await page.evaluate(async ({ held, policy, firstResponse, transitionSeen, redSeen, outcomeSeen, barSeen, baseline }) => {
      const r = rhythm, G = r.G, C = G.sys.combat;
      for (let i = 0; i < r.hz * 3; i++) {
        if (G.time.now - r.began > 240) throw Error('Spar exceeded the bounded 240-second scene budget');
        const choices = document.querySelector('.choices:not(.hidden) button:not(.lock)');
        if (choices) return 'done';
        if (!transitionSeen && r.transition) return 'transition';
        const leader = G.actors.raiders.get('trial-0');
        // The event is emitted at age zero, when the authored ring alpha is zero.
        // Capture its real raised warning, while the .8 s preparation is still active.
        if (!redSeen && r.firstCharge && (leader?.state === 'windup' && leader.t >= .25 || leader?.state === 'strike')) return 'red';
        if (!outcomeSeen && r.firstChargeOutcome) return 'outcome';
        const damagedLeader = r.events.find(e => e.name === 'hit' && e.on === 'trial-0' && e.kind === 'counter');
        if (!barSeen && damagedLeader) return 'bar';
        const f = C.active, enemies = f?.foes.filter(x => !x.out) || [];
        const attacker = enemies.find(x => x.state === 'windup' || x.state === 'strike' || x.state === 'chain');
        const counter = r.events.filter(e => e.name === 'parry' || e.name === 'evade' && e.perfect).length;
        const waitForDamage = !baseline && !r.damageProbe && enemies.length === 1
          && enemies[0].id !== 'trial-0' && enemies[0].poise <= 75;
        if (!waitForDamage && C.ui.counter && counter > r.counterUsed && C.actionState('strike').acceptsInput) { r.counterUsed = counter; return 'counter'; }
        let want = 'none';
        if (attacker?.pattern === 'charge') {
          const distance = Math.hypot(attacker.pos.x - G.actors.player.pos.x, attacker.pos.z - G.actors.player.pos.z);
          if (attacker.state === 'strike' && distance <= 2.0 && !attacker.charge?.done) {
            const useDodge = policy !== 'parry-only' && (policy === 'dodge-red' || firstResponse);
            if (useDodge && C.player.state !== 'dodge' && !C.actionState('strike').queuedAction) return 'dodge';
            if (!useDodge) want = 'guard';
          }
        } else if (attacker) {
          // Leave one real unanswered hit before the phase boundary so preservation
          // is observable. This is identical in the two AFTER runs; the baseline
          // is a historical route sample, not an identical whole-match A/B input trace.
          if (!baseline && !r.damageProbe && enemies.length === 1 && enemies[0].id !== 'trial-0' && enemies[0].poise <= 75 && attacker.state === 'windup' && attacker.tele - attacker.t > .25)
            r.damageProbe = { foe: attacker.id, at: C.clock, before: C.player.poise, resolved: false };
          const warm = r.damageProbe && !r.damageProbe.resolved && r.damageProbe.foe === attacker.id;
          const imminent = attacker.state === 'windup' ? attacker.tele - attacker.t <= .10
            : attacker.state === 'chain' ? C.TIMING.double - C.TIMING.active - attacker.t <= .10 : true;
          if (!warm && imminent) want = 'guard';
        }
        if (want === 'guard' && held !== '.tb.guard') return 'guard';
        if (want === 'none' && held) return 'release';
        await r.step(1);
      }
      return 'continue';
    }, { held: finger.held, policy, firstResponse, transitionSeen, redSeen, outcomeSeen, barSeen, baseline: BASELINE });
    if (action === 'continue') continue;
    if (action === 'done') { completed = true; break; }
    if (action === 'transition') {
      transitionSeen = true; row.checkpoints.transition = await page.evaluate(() => rhythm.transition);
      if (!BASELINE) {
        const t = row.checkpoints.transition;
        assert.equal(t.starts, 1); assert.equal(t.leaderPoise, 170); assert.equal(t.leaderMax, 170);
        assert.equal(t.after.knockdowns, t.before.knockdowns);
        assert.ok(Math.abs(t.after.poise - t.before.poise) <= 12 / HZ + .001, 'phase change preserves poise, allowing ordinary regeneration for one tick');
        assert.ok(t.after.poise < 100, 'the recent real hit cost is still present at leader entry');
        assert.equal(t.objective, 'combatTrial.spar.leader');
        assert.ok(t.hud.visible); assert.equal(t.hud.max, 170); assert.equal(t.hud.now, 170);
        assert.equal(t.hud.overlap, false, 'the actual leader poise and active prompt do not overlap');
      }
      if (report.spar.length === 1) await capture(page, 'spar-02-leader-entry.png');
      continue;
    }
    if (action === 'red') {
      redSeen = true; row.checkpoints.red = await page.evaluate(() => rhythm.firstCharge);
      if (report.spar.length === 1) await capture(page, 'spar-03-red-cue.png');
      continue;
    }
    if (action === 'outcome') {
      outcomeSeen = true; firstResponse = true;
      await finger.release();
      row.checkpoints.redOutcome = await page.evaluate(() => rhythm.firstChargeOutcome);
      if (!BASELINE) await capture(page, policy === 'guard-red' ? 'spar-04-red-guard.png' : 'spar-06-red-dodge.png');
      continue;
    }
    if (action === 'bar') {
      barSeen = true; row.checkpoints.damageBar = await page.evaluate(() => ({ hud: rhythm.hud(),
        foe: rhythm.G.actors.raiders.get('trial-0').poise, hit: rhythm.events.find(e => e.name === 'hit' && e.on === 'trial-0' && e.kind === 'counter') }));
      if (!BASELINE) { const b = row.checkpoints.damageBar; assert.ok(b.hud.visible); assert.equal(b.hud.max, 170);
        assert.equal(b.hud.now, b.foe); assert.ok(b.hud.now < 170); assert.equal(b.hud.overlap, false); }
      if (!BASELINE && report.spar.length === 1) await capture(page, 'spar-05-leader-poise.png');
      continue;
    }
    if (redSeen && !outcomeSeen && !row.checkpoints.redAnswerInput && ['guard', 'dodge'].includes(action)) {
      row.checkpoints.redAnswerInput = await page.evaluate(action => {
        const r = rhythm, F = r.G.actors.raiders.get('trial-0'), p = r.G.actors.player;
        return { action, t: r.G.sys.combat.clock, pattern: F.pattern, foeState: F.state,
          player: r.player(), distance: Math.hypot(F.pos.x - p.pos.x, F.pos.z - p.pos.z) };
      }, action);
    }
    if (action === 'release') await finger.release();
    else if (action === 'guard') await finger.hold('.tb.guard');
    else if (action === 'counter') await finger.tap('.tb.ctx');
    else if (action === 'dodge') { await finger.sideDodge(); }
    await tick(page);
  }
  await finger.release(); assert.ok(completed, 'the actual spar reaches a player result');
  row.result = await page.locator('.choices:not(.hidden) .prompt').innerText();
  Object.assign(row, await page.evaluate(() => ({ events: rhythm.events, trusted: rhythm.trusted, transition: rhythm.transition,
    firstCharge: rhythm.firstCharge, firstChargeOutcome: rhythm.firstChargeOutcome, damageProbe: rhythm.damageProbe,
    waitingDrift: rhythm.waitingDrift, maxLeaderStepBeforeTell: rhythm.maxLeaderStepBeforeTell })));
  assert.match(row.result, /كسبت المنازلة|غلبوك هالمرة/);
  if (policy === 'dodge-red') assert.match(row.result, /كسبت المنازلة/, 'the reading policy completes one real winning round, not a win-rate target');
  assert.ok(row.trusted > 0);
  if (!BASELINE) {
    assert.ok(row.transition && row.firstCharge && row.firstChargeOutcome);
    assert.equal(row.firstCharge.pairOut, true); assert.equal(row.firstCharge.ringIndices, 240);
    assert.ok(row.firstCharge.glint[0] > .9 && row.firstCharge.glint[1] < .4);
    assert.ok(row.events.some(e => e.name === 'shout' && e.foe === 'trial-0'));
    assert.equal(row.events.find(e => e.name === 'telegraph' && e.foe === 'trial-0').kind, 'charge');
    assert.equal(row.events.find(e => e.name === 'telegraph' && e.foe === 'trial-2').kind, 'hitch');
    assert.ok(row.waitingDrift < 1e-6); assert.ok(row.maxLeaderStepBeforeTell <= 4 / HZ + .02, 'leader entry walks, without teleporting');
    const answer = row.firstChargeOutcome;
    assert.equal(answer.foePattern, 'charge', 'the sampled outcome belongs to the actual charge');
    const chargeExchange = row.events.filter(e => e.index > row.firstCharge.index && e.index <= answer.index);
    assert.ok(chargeExchange.some(e => e.name === 'strike' && e.foe === 'trial-0' && e.kind === 'charge'), 'the charge reached its active run');
    assert.equal(chargeExchange.filter(e => e.name === 'telegraph' && e.foe === 'trial-0').length, 0,
      'a later attack cannot be misattributed to an interrupted first charge');
    if (policy === 'guard-red') { assert.equal(answer.name, 'hit'); assert.equal(answer.on, 'player'); assert.equal(answer.kind, 'hit'); }
    else { assert.ok(['evade', 'whiff'].includes(answer.name));
      assert.equal(row.events.filter(e => e.name === 'hit' && e.on === 'player' && e.foe === 'trial-0' && e.t >= row.firstCharge.t && e.t <= answer.t).length, 0); }
  }
  // An actual completed round and the normal change-drill action must leave the trial clean.
  await button(page, 'غيّر التدريب').tap();
  await page.evaluate(async () => { for (let i = 0; i < rhythm.hz * 10; i++) {
    if (document.querySelector('.choices:not(.hidden) button:not(.lock)') && !rhythm.G.sys.combat.active) return;
    await rhythm.step(1);
  } throw Error('Changing drill did not clean up the fight'); });
  const stored = await page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(saved));
  assert.deepEqual(stored, saved); row.preservedSaveCopies = Object.keys(stored).length;
  row.cleanup = await page.evaluate(() => ({ active: !!rhythm.G.sys.combat.active }));
  assert.equal(row.cleanup.active, false);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  assert.ok(!fs.existsSync(reportFile), 'choose a new output directory to preserve previous evidence');
  writeReport = true;
  report.source.commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: PROJECT, encoding: 'utf8' }).trim();
  report.source.files = Object.fromEntries(['game/src/systems/combat.js', 'game/src/actors/raiders.js',
    'game/src/chapters/combat-trial.js', 'game/src/chapters/trial-spar.js', 'game/src/ui/combat-hud.js',
    'game/src/ui/hud.js', 'game/src/actors/camera.js'].filter(f => fs.existsSync(path.join(PROJECT, f))).map(f =>
      [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(PROJECT, f))).digest('hex')]));
  report.source.builtFiles = Object.fromEntries(['app/public/game.js', 'app/public/game.css',
    'game/.cache/harness/harness.js'].filter(f => fs.existsSync(path.join(PROJECT, f))).map(f =>
      [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(PROJECT, f))).digest('hex')]));
  const { createServer } = await importProject('game/tools/serve.mjs');
  const { STORY_KEY, STORY_BACKUP, readStory } = await importProject('game/src/core/save.js');
  const { COPY_KEYS, freshWorld, seal } = await importProject('game/src/systems/worldsave.js');
  const story = readStory({ v: 2, id: 'rhythm-check', chapter: 2, beat: 'c2_wall', unlocked: 4,
    settings: { textScale: 1.3, quality: 'low' } });
  const saved = { [STORY_KEY]: JSON.stringify(story), [STORY_BACKUP]: JSON.stringify({ ...story, beat: 'c2_ration' }) };
  COPY_KEYS.forEach((key, i) => { saved[key] = seal({ ...freshWorld(), seq: i + 3 }); });
  server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ executablePath: process.env.HS_CHROMIUM_EXECUTABLE || '/tmp/chromium',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 568, height: 320 }, hasTouch: true, isMobile: true,
    locale: 'ar-SA', storageState: { cookies: [], origins: [{ origin,
      localStorage: Object.entries(saved).map(([name, value]) => ({ name, value })) }] } });
  const page = activePage = await context.newPage(), cdp = await context.newCDPSession(page);
  page.setDefaultTimeout(45000); page.on('pageerror', e => report.errors.push(e.message));
  if (ONLY !== 'spar') await guardCheck(page, cdp);
  if (ONLY !== 'guard') {
    for (const policy of BASELINE ? ['parry-only'] : ['guard-red', 'dodge-red']) await playSpar(page, cdp, policy, saved);
    if (!BASELINE) {
      const a = report.spar[0].firstCharge, b = report.spar[1].firstCharge;
      assert.deepEqual({ position: a.position, player: a.player, windup: a.windup, t: a.t },
        { position: b.position, player: b.player, windup: b.windup, t: b.t }, 'both red policies begin from the same actual encounter state');
    }
  }
  assert.deepEqual(report.errors, []);
  report.pass = true;
}
main().catch(async error => { report.error = String(error.stack || error); process.exitCode = 1;
    if (activePage) report.diagnostic = await activePage.evaluate(() => {
      if (!window.rhythm) return null;
      const r = rhythm, C = r.G.sys.combat;
      return { events: r.events.slice(-30), guards: r.guards, player: r.player(), action: { ...C.actionState('strike') },
        technique: { ...C.technique }, hud: r.hud(),
        foes: r.G.actors.raiders.all.map(f => ({ id: f.id, state: f.state, age: f.t, poise: f.poise,
          guardLeft: f.guardT, pattern: f.pattern, position: [f.pos.x, f.pos.z] })) };
    }).catch(() => null);
  })
  .finally(async () => {
    if (browser) await browser.close();
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    if (writeReport) fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ pass: report.pass, mode: report.mode, hz: HZ, guard: report.guard.length,
      spar: report.spar.length, frames: report.frames.length, report: reportFile, error: report.error }));
  });
