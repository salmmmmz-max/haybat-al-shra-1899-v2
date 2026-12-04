#!/usr/bin/env node
// Earn the opening through normal AI + input; observe displacement in the real raider/prop update.
// Usage: node tools/accept_combat_shove.cjs [output.json] [--early-evade] (existing dev+harness build).
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }
const earlyEvade = process.argv.includes('--early-evade');
const output = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || (earlyEvade
  ? '../docs/reviews/combat-followup-20261204/early-evade.json' : '../docs/reviews/combat-choice-20261204/shove-integration.json'));

(async () => {
  const { createServer } = await import(path.join(__dirname, 'serve.mjs'));
  const server = createServer(); await new Promise(resolve => server.listen(0, resolve));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  let result;
  try {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, locale: 'ar-SA' });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !/WebSocket|\/ws|426/.test(m.text())) errors.push(m.text()); });
    await page.goto(`http://127.0.0.1:${server.address().port}/harness/harness.html?m=combat&pose=1&test=1&q=medium`, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 120000 });
    const err = await page.evaluate('window.__harness.error'); if (err) throw new Error(err);
    result = await page.evaluate(async earlyEvade => {
      const G = __hs.G, C = G.sys.combat, R = G.actors.raiders, P = G.world.props, pl = G.actors.player, J = G.sys.juice;
      const cases = [], round = n => Math.round(n * 1000000) / 1000000;
      async function tick(dt) { G.loop.render = false; G.loop.tick(dt); for (let i = 0; i < 8; i++) await null; }
      async function reset(hz) {
        if (C.active) C.active.end();
        C.onBeatEnd(); R.clear(); P.clear(); J.reset(); J.enabled = true;
        G.state.mode = 'play'; G.state.fastText = false;
        pl.setScripted(false); pl.teleport(0, 0, Math.PI); pl.equip('sword');
        G.actors.cam.yaw = Math.PI; G.actors.cam.snap();
        G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
        await tick(1 / hz);
      }
      if (earlyEvade) {
        for (const hz of [20, 30, 60, 120]) for (const action of ['technique', 'strike']) {
          await reset(hz);
          const foe = R.spawn('evader', { model: 'leader', style: 'leader', weapon: 'sword', x: 0, z: -1.9, yaw: 0, poise: 600 });
          const fight = C.start({ id: 'verify-evade', foes: [foe], weapon: 'sword', arena: { cx: 0, cz: 0, r: 12 },
            adaptive: false, patterns: { leader: { slash: 1 } } });
          fight.nextAttack = 0;
          const row = { hz, action, dodgeAt: null, earned: null, pressed: null, started: null, kind: null, impacts: [] };
          const off = [
            G.events.on('combat:evade', e => {
              if (e.perfect) { row.earned = round(C.clock); fight.nextAttack = Infinity; }
            }),
            G.events.on('combat:technique', e => {
              if (e.phase === 'start') { row.started = round(C.clock); row.kind = e.kind; }
              else row.impacts.push(e.phase);
            }),
            G.events.on('combat:swing', () => { row.started = round(C.clock); row.kind = pl.actor.clip; }),
            G.events.on('combat:hit', e => row.impacts.push(e.kind)),
          ];
          for (let frame = 0; frame < hz * 7; frame++) {
            const input = { press: [], hold: [] };
            if (row.dodgeAt === null && foe.state === 'strike' && foe.tAct === 0) {
              input.dodge = { x: 0.35, y: 1 }; row.dodgeAt = round(C.clock);
            }
            if (row.pressed === null && C.ui.counter) { row.pressed = round(C.clock); input.press.push(action); }
            G.input.feed(input); await tick(1 / hz);
            if (row.earned !== null && C.clock > row.earned + 1.3) break;
          }
          const shove = action === 'technique';
          row.pass = row.earned !== null && row.pressed === row.earned && row.started > row.pressed &&
            row.kind === (shove ? 'shove' : 'counter') && row.impacts.length === 1 && row.impacts[0] === (shove ? 'hit' : 'counter');
          off.forEach(fn => fn()); fight.end(); cases.push(row);
        }
        G.loop.render = true;
        return { cases, harnessErrors: __hs.errors.slice() };
      }
      for (const hz of [20, 60]) for (const kind of ['body', 'prop', 'arena']) {
        await reset(hz);
        const primary = R.spawn('push-primary', { model: 'leader', style: 'leader', weapon: 'sword', x: 0, z: -1.9, yaw: 0, poise: 600 });
        const foes = [primary];
        if (kind === 'body') {
          foes.push(R.spawn('push-second', { model: 'raider', style: 'basic', weapon: 'sword', x: 0, z: -3.65, yaw: 0, poise: 600 }));
          foes.push(R.spawn('push-third', { model: 'raider', style: 'basic', weapon: 'sword', x: 0, z: -5.3, yaw: 0, poise: 600 }));
        }
        if (kind === 'prop') P.rockOutcrop(0, -3.3, { r: 0.7, h: 1.2, seed: 71 });
        const arena = { cx: 0, cz: 0, r: kind === 'arena' ? 1 : 12 };
        const fight = C.start({ id: 'shove-' + kind + '-' + hz, foes, weapon: 'sword', arena, adaptive: false, patterns: { leader: { slash: 1 } } });
        fight.nextAttack = 0; // Keep the fixture's straight push corridor before the first normal AI attack.
        for (let i = 1; i < foes.length; i++) foes[i].guard(12);
        const staggerCalls = foes.map(() => 0);
        foes.forEach((foe, i) => {
          const original = foe.stagger;
          foe.stagger = (...args) => { staggerCalls[i]++; return original(...args); };
        });
        const row = { kind, hz, parries: 0, shoves: 0, whiffs: 0, bumps: [], staggerCalls, hitsTaken: 0, contactDistance: null, minBodyDistance: Infinity, minPropClearance: Infinity, afterShovePropClearance: Infinity, maxArenaRadius: 0, displacement: 0, pushDisplacement: 0 };
        let hitAt = null, hitZ = null, pressed = false, guard = false, bumpFrames = [];
        const off = [
          G.events.on('combat:parry', () => { row.parries++; fight.nextAttack = Infinity; }),
          G.events.on('combat:technique', e => {
            if (e.kind !== 'shove') return;
            if (e.phase === 'hit') {
              row.shoves++; hitAt = G.time.now; hitZ = primary.pos.z;
              row.contactDistance = round(Math.hypot(primary.pos.x - pl.pos.x, primary.pos.z - pl.pos.z));
            }
            if (e.phase === 'whiff') row.whiffs++;
          }),
          G.events.on('combat:bump', e => {
            row.bumps.push({ foe: e.foe.id, other: e.other.id, sinceHit: round(G.time.now - hitAt), preStepDistance: round(e.foe.pos.distanceTo(e.other.pos)) });
            bumpFrames.push(e);
          }),
          G.events.on('combat:hit', e => { if (e.on === 'player' && e.kind !== 'block') row.hitsTaken++; }),
        ];
        for (let frame = 0; frame < hz * 12; frame++) {
          if (primary.state === 'windup' && primary.tele - primary.t <= 0.13) guard = true;
          const press = [];
          if (C.ui.counter && !pressed) { pressed = true; guard = false; press.push('technique'); }
          G.input.feed({ move: { x: 0, y: 0 }, hold: guard ? ['guard'] : [], press });
          await tick(1 / hz);
          if (hitAt !== null) {
            for (let i = 1; i < foes.length; i++) row.minBodyDistance = Math.min(row.minBodyDistance, Math.hypot(primary.pos.x - foes[i].pos.x, primary.pos.z - foes[i].pos.z));
            for (const collider of P.colliders) {
              const clearance = Math.hypot(primary.pos.x - collider.x, primary.pos.z - collider.z) - collider.r - 0.35;
              if (primary.state === 'stagger') row.minPropClearance = Math.min(row.minPropClearance, clearance);
              else row.afterShovePropClearance = Math.min(row.afterShovePropClearance, clearance);
            }
            row.maxArenaRadius = Math.max(row.maxArenaRadius, Math.hypot(primary.pos.x, primary.pos.z));
            row.displacement = Math.max(row.displacement, hitZ - primary.pos.z);
            if (primary.state === 'stagger') row.pushDisplacement = Math.max(row.pushDisplacement, hitZ - primary.pos.z);
          }
          for (const e of bumpFrames) row.bumps.find(b => b.foe === e.foe.id && b.other === e.other.id && b.postStepDistance === undefined).postStepDistance = round(Math.hypot(e.foe.pos.x - e.other.pos.x, e.foe.pos.z - e.other.pos.z));
          bumpFrames = [];
          if (hitAt !== null && G.time.now - hitAt > 1.4) break;
        }
        row.secondaryRecovered = foes.length < 2 || foes[1].state !== 'stagger';
        row.finalStates = foes.map(foe => foe.state);
        for (const key of ['minBodyDistance', 'minPropClearance', 'afterShovePropClearance']) row[key] = Number.isFinite(row[key]) ? round(row[key]) : null;
        row.maxArenaRadius = round(row.maxArenaRadius); row.displacement = round(row.displacement); row.pushDisplacement = round(row.pushDisplacement);
        row.pass = row.parries === 1 && row.shoves === 1 && !row.whiffs && !row.hitsTaken && row.contactDistance <= 1.10001;
        if (kind === 'body') row.pass &&= row.bumps.length === 1 && row.bumps[0].other === 'push-second' && row.bumps[0].sinceHit > 0.05 && row.minBodyDistance >= 0.799 && staggerCalls[1] === 1 && staggerCalls[2] === 0 && row.secondaryRecovered;
        if (kind === 'prop') row.pass &&= row.bumps.length === 0 && row.minPropClearance >= -0.001 && row.afterShovePropClearance >= -0.001 && row.pushDisplacement > 0.1 && row.pushDisplacement < 1.2;
        if (kind === 'arena') row.pass &&= row.bumps.length === 0 && row.maxArenaRadius <= arena.r + 1.50001 && row.displacement > 0.1 && row.displacement < 1.2;
        off.forEach(fn => fn()); if (C.active) C.active.end(); cases.push(row);
      }
      G.loop.render = true;
      return { cases, harnessErrors: __hs.errors.slice(), scope: 'Real production enemy AI, input sampler and combat/raider update. Controlled starting positions; no direct shove or counter writes. Software WebGL, not physical phone performance or animation quality.' };
    }, earlyEvade);
    result.browserErrors = errors;
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result));
  } finally { await browser.close(); server.closeAllConnections(); server.close(); }
  process.exit(result?.cases.every(row => row.pass) && !result.harnessErrors.length && !errors.length ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });
