#!/usr/bin/env node
/** Real trial/menu/input end-to-end. Build --dev first. Only the simulation clock and draws are controlled. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const out = path.resolve(process.argv[2] || path.join(__dirname, '../../docs/reviews/combat-encounters-20261204'));
const hz = Number(process.argv[3] || 60);

(async () => {
  const { createServer } = await import('./serve.mjs');
  const { STORY_KEY, STORY_BACKUP, readStory } = await import('../src/core/save.js');
  const { COPY_KEYS, freshWorld, seal } = await import('../src/systems/worldsave.js');
  const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const story = readStory({ v: 2, id: 'sand-check', chapter: 2, beat: 'c2_wall', unlocked: 4 });
    const saved = { [STORY_KEY]: JSON.stringify(story), [STORY_BACKUP]: JSON.stringify({ ...story, beat: 'c2_ration' }) };
    COPY_KEYS.forEach((key, i) => { saved[key] = seal({ ...freshWorld(), seq: i + 3 }); });
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true,
      storageState: { cookies: [], origins: [{ origin, localStorage: Object.entries(saved).map(([name, value]) => ({ name, value })) }] } });
    const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page), errors = [];
    page.setDefaultTimeout(45000);
    page.on('pageerror', e => errors.push(e.message));
    fs.mkdirSync(out, { recursive: true });
    await page.goto(origin + '/?try=combat&dev=1&seed=71&q=low');
    const button = label => page.getByRole('button', { name: label, exact: true });
    await button('ابدأ المنازلة').waitFor();
    await page.evaluate(() => {
      window.__G.loop.render = false;
    });
    await button('ابدأ المنازلة').tap(); await button('خطّ الرمل').tap(); await button('ابدأ المناوشة').tap();
    await page.waitForFunction(() => window.__G?.sys.combat?.active?.id === 'sand-line');
    await page.getByRole('progressbar', { name: 'ثبات رفيقك' }).waitFor();
    assert.equal(await page.locator('.poise .leader .name b').innerText(), 'ثبات رفيقك');
    await page.evaluate(hz => {
      const G = window.__G; G.loop.stop(); G.loop.render = false;
      const r = window.ringCheck = { hz, points: [], hitsOnPlayer: 0, shoves: 0, parries: 0, touches: 0, rounds: 1 };
      window.addEventListener('touchstart', e => { if (e.isTrusted) r.touches++; }, true);
      G.events.on('combat:start', e => { if (e.id === 'sand-line') r.rounds++; });
      G.events.on('combat:parry', () => { r.parries++; });
      G.events.on('combat:hit', e => { if (e.kind === 'hit' && e.on === 'player') r.hitsOnPlayer++; });
      G.events.on('combat:technique', e => { if (e.kind === 'shove' && e.phase === 'hit') r.shoves++; });
      G.events.on('combat:ringPoint', e => {
        const { cx, cz } = G.sys.combat.active.arena, feet = [];
        for (const id of ['LeftFoot', 'LeftToeBase', 'RightFoot', 'RightToeBase']) {
          const bone = e.actor.root.getObjectByName(id), v = bone.position.clone();
          bone.getWorldPosition(v);
          const distance = Math.hypot(v.x - cx, v.z - cz), height = v.y - G.world.terrain.heightAt(v.x, v.z);
          v.project(G.camera); feet.push({ id, radiusM: +distance.toFixed(3), heightM: +height.toFixed(3),
            pixel: [Math.round((v.x + 1) * 422), Math.round((1 - v.y) * 195)] });
        }
        r.points.push({ winner: e.winner, foot: e.foot, player: e.player, opponent: e.opponent,
          terrainErrorM: +(e.y - G.world.terrain.heightAt(e.x, e.z)).toFixed(6), capturedFeet: feet,
          hitsOnPlayer: r.hitsOnPlayer, shoves: r.shoves });
      });
      window.ringFrame = async () => {
        G.loop.tick(1 / hz);
        for (let i = 0; i < 6; i++) await Promise.resolve();
      };
    }, hz);
    const frames = n => page.evaluate(async n => { for (let i = 0; i < n; i++) await ringFrame(); }, n);
    async function waitChoice(label) {
      for (let i = 0; i < 200; i++) {
        if (await button(label).isVisible() && !await button(label).evaluate(el => el.classList.contains('lock'))) return;
        await frames(4);
      }
      throw Error('Choice unavailable: ' + label);
    }
    let held = 'none', seen = 0, techniqueFor = 0;
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const release = async () => { if (held !== 'none') await touch('touchEnd', []); held = 'none'; };
    async function control(want) {
      await release();
      if (want === 'walk') {
        await touch('touchStart', [{ x: 140, y: 260 }]);
        await touch('touchMove', [{ x: 140, y: 215 }]); held = want;
      } else if (want === 'guard') {
        const box = await page.locator('.tb.guard').boundingBox();
        await touch('touchStart', [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]); held = want;
      } else if (want === 'shove') {
        await page.locator('.tb.technique').tap();
        techniqueFor = await page.evaluate(() => ringCheck.parries);
      }
    }
    async function match(assisted) {
      for (let action = 0; action < 700; action++) {
        const state = await page.evaluate(async ({ held, seen, techniqueFor, assisted }) => {
          for (let i = 0; i < 3300; i++) {
            if (ringCheck.points.length > seen) return 'point';
            if (document.querySelector('.choices:not(.hidden) button:not(.lock)')) return 'choice';
            const C = __G.sys.combat, f = C.active?.foes[0], p = __G.actors.player.pos;
            if (assisted && f && __G.state.mode === 'play' && !__G.input.locked) {
              const distance = Math.hypot(f.pos.x - p.x, f.pos.z - p.z);
              if (C.ui.counter && ringCheck.parries > techniqueFor) return 'shove';
              const defend = f.state === 'windup' && f.tele - f.t < .13 || f.state === 'strike';
              const want = defend ? 'guard' : distance > (held === 'walk' ? 1.25 : 1.45) ? 'walk' : 'none';
              if (want !== held) return want;
            }
            await ringFrame();
            if (i % 160 === 0) await new Promise(resolve => setTimeout(resolve, 0));
          }
          throw Error('No playable round outcome in 55 seconds');
        }, { held, seen, techniqueFor, assisted });
        if (state === 'point') {
          seen++; await release();
          if (seen === 1 || seen === 3) {
            await page.evaluate(async () => {
              await ringFrame(); __G.renderer.render(__G.scene, __G.camera);
              // Keep the player's HUD; the debug-only FPS counter is separate.
              for (const el of document.querySelectorAll('body > pre')) if (el.textContent.includes('fps')) el.style.display = 'none';
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            });
            assert.match(await page.locator('.sand-line-point:visible').innerText(), /النقطة/);
            await page.screenshot({ path: path.join(out, seen === 1 ? 'sand-player-point.png' : 'sand-opponent-point.png') });
          }
          continue;
        }
        if (state === 'choice') {
          const choices = page.locator('.choices:not(.hidden)'), summary = await choices.locator('.prompt').innerText();
          if (!await button('ارجع إلى وسط الدائرة').count()) return summary;
          assert.ok(/النقطة/.test(summary), summary);
          await release(); await button('ارجع إلى وسط الدائرة').tap(); await frames(6);
          continue;
        }
        await control(state); await frames(1);
      }
      throw Error('Too many control changes for one match');
    }
    const win = await match(true); assert.match(win, /فزت.*٢ — ٠/);
    await button('أعد الجولة').tap(); await waitChoice('ابدأ المناوشة');
    await button('ابدأ المناوشة').tap(); await frames(30);
    const loss = await match(false); assert.match(loss, /فاز رفيقك.*٠ — ٢/);
    await button('غيّر التدريب').tap(); await waitChoice('خطّ الرمل');
    assert.ok(await button('خطّ الرمل').isVisible());
    const report = await page.evaluate(keys => ({ ...ringCheck, saves: Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])),
      active: __G.sys.combat.active?.id || null, groove: !!__G.scene.getObjectByName('sand-line-groove'),
      partner: !!__G.actors.raiders.get('sand-line-partner') }), Object.keys(saved));
    assert.deepEqual(report.saves, saved); delete report.saves;
    assert.deepEqual(report.points.map(p => p.winner), ['player', 'player', 'opponent', 'opponent']);
    assert.ok(report.parries >= 2 && report.shoves >= 2 && report.hitsOnPlayer >= 2 && report.touches > 0);
    for (const p of report.points) {
      assert.equal(p.terrainErrorM, 0);
      assert.ok(p.capturedFeet.every(f => f.radiusM >= 2.65));
      assert.ok(p.capturedFeet.every(({ pixel: [x, y] }) => x >= 0 && y >= 0 && x < 844 && y < 390));
      for (const side of ['Left', 'Right']) {
        const ankle = p.capturedFeet.find(f => f.id === side + 'Foot'), toe = p.capturedFeet.find(f => f.id === side + 'ToeBase');
        assert.ok(ankle.heightM <= .121 || toe.heightM <= .071);
      }
    }
    assert.deepEqual([report.active, report.groove, report.partner], [null, false, false]);
    assert.deepEqual(errors, []);
    const evidence = { viewport: [844,390], seed: 71, input: 'Trusted Chromium touch, movement pad, guard and technique; idle rematch',
      before: 'No sand-line option in the previous trial', win, loss, unchangedJourneySlots: Object.keys(saved).length, ...report, errors };
    fs.writeFileSync(path.join(out, 'sand-line.json'), JSON.stringify(evidence, null, 2) + '\n');
    console.log(JSON.stringify({ win, loss, points: report.points.length, touches: report.touches, errors }));
  } finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
