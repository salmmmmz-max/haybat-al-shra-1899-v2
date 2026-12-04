#!/usr/bin/env node
/**
 * S1-WORLD checks — the world entry (app/public/world.html, a DEV build: node tools/build.mjs --dev) in headless Chromium, ?test=1
 * (no RAF; time moves only with __hs.step). WebKit is not installed in this harness: the iPhone runs are Chromium with an iPhone
 * viewport, touch and user agent. Usage:
 *   node tools/check_world.cjs [--only W1,W5] [--phone-only] [--desktop-only] [--json out.json]
 *   node tools/check_world.cjs --broken story-write|no-restore     one deliberately broken world: its own check must FAIL
 *   node tools/check_world.cjs --selftest                          both broken runs; exit 0 only when each fails its check
 * Items (per device: desktop 1280×720 · phone 390×844 portrait):
 *   W1 load      L1 free play: chapter w1, beat w_free in mode play, the 330 m circle round (45, 95), the guest inside it, the camel,
 *                the arrival night (sky night, day 0), no page error
 *   W2 places    the five landmarks are there (cairn at the lookout, the ridge stone, three shooting rocks, wadi gravel + acacias, the
 *                camp's fire, well and tents) — measured from the colliders, the terrain and the props (desktop only)
 *   W3 roam      on foot (stick forward 3 s: he runs), the context button mounts the camel, a gallop (≥ 9.5 m/s), the button dismounts
 *   W4 edge      outward at the circle's edge on foot and at a gallop: the overshoot past 330 m, the largest one-tick move (no pop),
 *                back inside once the stick is let go, the turn-back line shown (desktop only)
 *   W5 sleep     held at the fire: w_free → w_sleep → w_free, a fade to black, day 0 → 1, the morning sky, the day line, saved ('sleep');
 *                the camel wakes where she was left (and is saved there; left just past the edge: 2 m inside it)
 *   W6 restore   saved when the page is hidden; reload → the guest, the camel, the day as saved
 *   W7 damaged   copy A damaged → loads copy B; both damaged → a fresh world (desktop only)
 *   W8 story     the story save `hs1899.save.v1` is byte-for-byte what it was before (a planted save), no other storage key but the
 *                world's two copies; a settings change goes to the world save
 *   W9 tester    the version label (on the pause screen only — not over «الإعدادات»; its build stamp isolated left-to-right) — its
 *                long press opens the panel: the Arabic line, a code `HS1899-…` of type 3 that decodes (node codec)
 *                to the tester line with the beats played and no identifier; «انسخ السطر» puts exactly that code on the clipboard;
 *                ?tester=1 keeps the label on screen in play (desktop only)
 *   W10 alloc    world.update allocates nothing per frame (heap before/after 200,000 calls, forced GC) (desktop only)
 *   W11 timing   the same stick for 4 s of sim time at 30 / 60 / 120 Hz: the same distance (±1 %) (desktop only)
 *   W12 static   story/world keep separate boot entries; world.html stays noindex (menu routes are checked by accept_entry_navigation)
 *   W13 menu     «القائمة الرئيسية» saves a mounted journey and stays paused on the world title (continue/activities/story/settings; no scene
 *                restart). Settings, back and hidden-page saves preserve that capture; continue restores the day/camel and the guest
 *                on foot beside her, with the story save untouched (desktop only)
 *   W14 GPU loss a reset while walking and before a hide event persists the current world position and keeps the story save.
 */
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const GAME = path.resolve(__dirname, '..'), PUB = path.resolve(GAME, '../app/public');
const A = process.argv.slice(2), arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; }, flag = k => A.includes('--' + k);
const STORY_KEY = 'hs1899.save.v1', COPIES = ['hs1899.world.v1', 'hs1899.world.v1.b'];
const PLANTED = JSON.stringify({ v: 2, id: 'plantedSave', chapter: 3, beat: 'c3_fire', flags: { ration: 'giver' }, settings: { quality: 'low', master: 0.5 }, unlocked: 4 });
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' };
const DESK = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 };
const BROKEN = {
  'story-write': { check: 'W8', init: `addEventListener('load', () => { try { localStorage.setItem('${STORY_KEY}', '{"v":2,"broken":true}'); } catch (e) {} });` },
  'no-restore': { check: 'W6' },
};

async function run({ broken = null, only = null, devices = ['desktop', 'phone'] } = {}) {
  const items = {}, rec = (id, pass, detail) => { items[id] = { pass: !!pass, detail }; process.stderr.write(`  ${pass ? 'PASS' : 'FAIL'}  ${id}  ${JSON.stringify(detail).slice(0, 260)}\n`); };
  const want = id => !only || only.includes(id);
  const { createServer } = await import(path.join(__dirname, 'serve.mjs')); const server = createServer(); await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const codec = await import(path.join(GAME, 'src/systems/codec.js'));
  const { seal } = await import(path.join(GAME, 'src/systems/worldsave.js'));
  // S1 regressions exercise a real pre-opening save, just as a returning player does.
  const legacy = seal({ v: 1, seq: 1, progress: { day: 0, phase: 'night' }, world: {} });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--js-flags=--expose-gc'] });
  try {
    for (const dev of devices) {
      const P = dev === 'phone' ? PHONE : DESK, tag = s => `${s}.${dev}`, desk = dev === 'desktop';
      const ctx = await browser.newContext({ ...P, locale: 'ar-SA' });
      if (flag('camel-audio')) await ctx.addInitScript(require('./sync-audio-probe.cjs'));
      try { await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }); } catch { /* */ }
      if (broken === 'no-restore') {
        await ctx.addInitScript(({ keys, value }) => {
          for (const key of keys) localStorage.setItem(key, value);
        }, { keys: COPIES, value: legacy });
      } else if (broken) await ctx.addInitScript(BROKEN[broken].init);
      const page = await ctx.newPage(), errors = []; page.setDefaultNavigationTimeout(240000); page.setDefaultTimeout(240000);
      page.on('pageerror', e => errors.push('pageerror: ' + String(e && e.message || e).slice(0, 300)));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
      // An inert same-origin document lets the fixture modify storage without the world saving on unload.
      const blank = base + '/__blank__';
      await ctx.route(blank, route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }));
      await page.goto(blank);
      await page.evaluate(({ key, story, keys, legacy }) => {
        localStorage.clear(); localStorage.setItem(key, story);
        for (const k of keys) localStorage.setItem(k, legacy);
      }, { key: STORY_KEY, story: PLANTED, keys: COPIES, legacy });
      const open = async (q = '', beat = 'w_free') => {
        await page.goto(`${base}/world.html?test=1${q}`, { waitUntil: 'load' });
        // the level loads without ticks (network, level build); the beat's fade-in needs them
        await page.waitForFunction(id => window.__hs?.G.sys.world && window.__hs.G.state.beat === id, beat, { timeout: 240000, polling: 250 });
        await page.evaluate(`(async () => {
          const G = __hs.G; window.__log = { beats: [], saves: [], toasts: [], bounds: 0, fadeMax: 0 };
          // Observe every simulation tick of a movement check and draw its final pose once.
          window.__sampleSteps = async (ticks, sample) => {
            const probe = G.loop.add({ lateUpdate: sample }, 100);
            try { await __hs.step(ticks); }
            finally { G.loop.systems.splice(G.loop.systems.findIndex(entry => entry.sys === probe), 1); }
          };
          G.events.on('beat:start', e => __log.beats.push(e.beat)); G.events.on('world:saved', e => __log.saves.push(e.reason));
          G.events.on('player:bounds', () => __log.bounds++);
          const t = G.ui.hud.toast.bind(G.ui.hud); G.ui.hud.toast = (m, s, o) => { __log.toasts.push(typeof m === 'string' ? m : (m && m.text) || ''); return t(m, s, o); };
          const f = G.ui.cards.setFade.bind(G.ui.cards); G.ui.cards.setFade = a => { if (a > __log.fadeMax) __log.fadeMax = a; return f(a); };
          await __hs.until(G => G.state.beat === ${JSON.stringify(beat)} && (G.state.mode === 'play' || G.state.mode === 'cine'), 1200); await __hs.step(30);
        })()`);
      };
      const ev = js => page.evaluate(`(async () => { const G = __hs.G, W = G.sys.world, pl = G.actors.player, camel = G.actors.camels.get('rahila'); ${js} })()`);
      const stateOf = () => ev(`return { ch: G.state.chapter, beat: G.state.beat, mode: G.state.mode, sky: G.world.sky.preset, day: W.progress.day, phase: W.progress.phase,
        p: { x: +pl.pos.x.toFixed(2), z: +pl.pos.z.toFixed(2), yaw: +pl.yaw.toFixed(2), mounted: !!pl.mounted }, c: camel ? { x: +camel.pos.x.toFixed(2), z: +camel.pos.z.toFixed(2) } : null,
        bounds: G.world.level.current && G.world.level.current.bounds, loaded: W.loaded };`);

      // ---------------------------------------------------------------------------------------------- W1 load
      await open();
      if (want('W1')) {
        const s = await stateOf(), d = s.p && Math.hypot(s.p.x - 45, s.p.z - 95);
        const calls = await ev('await __hs.step(1); return G.renderer.info.render.calls;');
        rec(tag('W1'), s.ch === 'w1' && s.beat === 'w_free' && s.mode === 'play' && s.bounds && s.bounds.x === 45 && s.bounds.z === 95 && s.bounds.r === 330 &&
          d < 330 && s.c && s.sky === 'night' && s.day === 0 && calls > 10 && errors.length === 0, { ...s, distFromCentre: +d.toFixed(1), calls, errors: errors.slice(0, 3) });
      }
      // ---------------------------------------------------------------------------------------------- W2 places (the five landmarks)
      if (want('W2') && desk) {
        const r = await ev(`const T = G.world.terrain, C = G.world.props.colliders, near = (x, z, m) => C.some(c => Math.hypot(c.x - x, c.z - z) < m);
          const L = G.world.level.current, poi = n => L.poi(n), acacias = [[226, 30], [219, 58], [231, 84], [221, 101]].map(([x, z]) => near(x, z, 0.2));
          return { cairn: near(-189, 95, 0.2), ridgeStone: near(60, 52, 0.2), rocks: [near(90, 92, 0.2), near(95, 101, 0.2), near(91, 110, 0.2)], wadiGravel: [T.surfaceAt(218, 41), T.surfaceAt(222, 77)],
            fire: near(poi('fire').x, poi('fire').z, 1.5), well: near(poi('well').x, poi('well').z, 2), lookoutH: +T.heightAt(-189, 95).toFixed(1), campH: +T.heightAt(0, 0).toFixed(1),
            ridgeH: +T.heightAt(34, 56).toFixed(1), wadiH: +T.heightAt(218, 55).toFixed(1), wadiAcacias: acacias,
            inCircle: ['camp', 'ridge', 'lookout', 'wadi', 'rocks'].map(n => +Math.hypot(poi(n).x - 45, poi(n).z - 95).toFixed(0)) };`);
        rec(tag('W2'), r.cairn && r.ridgeStone && r.rocks.every(Boolean) && r.wadiGravel.every(s => s === 'gravel') && r.fire && r.well && r.lookoutH - r.campH > 9 &&
          r.wadiH < r.campH - 4 && r.inCircle.every(d => d < 330) && r.wadiAcacias.every(Boolean), r);
      }
      // ---------------------------------------------------------------------------------------------- W3 roam on foot and on the camel
      if (want('W3')) {
        const r = await ev(`
          const p0 = { x: pl.pos.x, z: pl.pos.z }; G.input.feed({ move: { x: 0, y: 1 }, hold: [] }); await __hs.step(180); G.input.feed({ move: { x: 0, y: 0 } }); await __hs.step(30);
          const foot = Math.hypot(pl.pos.x - p0.x, pl.pos.z - p0.z);
          pl.teleport(camel.pos.x + Math.cos(camel.yaw) * 1.9, camel.pos.z - Math.sin(camel.yaw) * 1.9, 0); G.actors.cam.snap(); await __hs.step(10);
          const verb = G.sys.interact.current && G.sys.interact.current.id;
          G.input.feed({ press: ['interact'] }); const m = await __hs.until(G => G.actors.player.mounted && G.actors.player.mode === 'mounted', 900);
          const c0 = { x: pl.pos.x, z: pl.pos.z }; let vmax = 0; G.input.feed({ move: { x: 0, y: 1 } });
          await __sampleSteps(420, () => { vmax = Math.max(vmax, pl.speed); });
          const ride = Math.hypot(pl.pos.x - c0.x, pl.pos.z - c0.z); G.input.feed({ move: { x: 0, y: 0 } }); await __hs.step(120);
          const verb2 = G.sys.interact.current && G.sys.interact.current.id;
          G.input.feed({ press: ['interact'] }); const dn = await __hs.until(G => !G.actors.player.mounted && G.actors.player.mode === 'foot', 900);
          return { foot: +foot.toFixed(1), verb, mounted: m >= 0, vmax: +vmax.toFixed(2), ride: +ride.toFixed(1), verb2, dismounted: dn >= 0, gait: pl.rideGait, inCircle: W.inCircle(pl.pos.x, pl.pos.z) };`);
        rec(tag('W3'), r.foot > 12 && r.verb === 'w_mount' && r.mounted && r.vmax >= 9.5 && r.ride > 40 && r.verb2 === 'w_dismount' && r.dismounted, r);
      }
      // ---------------------------------------------------------------------------------------------- W4 the circle's edge
      if (want('W4') && desk) {
        const r = await ev(`
          const out = {}; const C = W.centre, R = W.radius, dist = () => Math.hypot(pl.pos.x - C.x, pl.pos.z - C.z);
          async function push(label, ticks) {
            let over = -1e9, jump = 0, px = pl.pos.x, pz = pl.pos.z; const b0 = __log.bounds;
            G.input.feed({ move: { x: 0, y: 1 } });
            await __sampleSteps(ticks, () => {
              over = Math.max(over, dist() - R);
              jump = Math.max(jump, Math.hypot(pl.pos.x - px, pl.pos.z - pz));
              px = pl.pos.x; pz = pl.pos.z;
            });
            G.input.feed({ move: { x: 0, y: 0 } }); await __hs.step(1);
            const back = await __hs.until(() => dist() <= R + 0.05, 360);
            out[label] = { over: +over.toFixed(2), jumpPerTick: +jump.toFixed(3), backTicks: back, boundsEvents: __log.bounds - b0, endDist: +dist().toFixed(1) };
          }
          // on foot: 3 m inside the edge, east, running outward (camera behind him)
          pl.teleport(C.x + R - 3, C.z, Math.PI / 2); G.actors.cam.yaw = Math.PI / 2; G.actors.cam.snap(); await __hs.step(5);
          await push('foot', 480);
          // on the camel: placed beside him, mounted, galloping outward from 40 m inside
          camel.place(C.x + R - 40, C.z, Math.PI / 2); pl.teleport(C.x + R - 40 + Math.cos(Math.PI / 2) * 1.6, C.z - Math.sin(Math.PI / 2) * 1.6, 0); await __hs.step(5);
          const mp = pl.mount(camel); if (mp && mp.catch) mp.catch(() => {}); await __hs.until(G => G.actors.player.mode === 'mounted', 900);
          G.actors.cam.yaw = Math.PI / 2; await push('camel', 720);
          out.line = G.t('w_free.bounds'); out.toastShown = __log.toasts.includes(out.line);
          return out;`);
        // no pop: one tick never moves him more than the asked speed allows (run 6 m/s, gallop 10 m/s: 0.100 / 0.167 m at 60 Hz, +5 %);
        // the soft give of the story's boundary (player.js: eased back at 1.5/s × the overshoot) holds a run ≈ 3.5 m out, a gallop less
        // (she stops when held, F20); let go → back inside within 3 s
        rec(tag('W4'), r.foot.over < 5 && r.foot.jumpPerTick <= 0.105 && r.foot.backTicks >= 0 && r.foot.backTicks <= 180 && r.foot.boundsEvents >= 1 &&
          r.camel.over < 8 && r.camel.jumpPerTick <= 0.175 && r.camel.backTicks >= 0 && r.camel.backTicks <= 180 && r.toastShown && !/⟦/.test(r.line), r);
      }
      // ---------------------------------------------------------------------------------------------- W5 sleep at the fire
      if (want('W5')) {
        const r = await ev(`
          if (pl.mounted) { const d = pl.dismount(); if (d && d.catch) d.catch(() => {}); await __hs.until(G => !G.actors.player.mounted, 900); }
          const f = G.world.level.current.poi('fire'); pl.teleport(f.x + 1.6, f.z + 2.4, Math.PI); G.actors.cam.snap(); await __hs.step(10);
          const verb = G.sys.interact.current && G.sys.interact.current.id, day0 = W.progress.day, n0 = __log.beats.length, s0 = __log.saves.length; __log.fadeMax = 0;
          const c0 = { x: camel.pos.x, z: camel.pos.z };   // where she was left (W3's ride): she must still be there in the morning
          G.input.feed({ hold: ['interact'] }); await __hs.step(80); G.input.feed({ hold: [] });
          await __hs.until(G => G.state.beat === 'w_sleep', 600);
          await __hs.until(G => G.state.beat === 'w_free' && G.state.mode === 'play', 900); await __hs.step(60);
          return { verb, day0, day: W.progress.day, phase: W.progress.phase, sky: G.world.sky.preset, beats: __log.beats.slice(n0), saves: __log.saves.slice(s0), fadeMax: __log.fadeMax,
            line: G.t('w.morning.1'), toast: __log.toasts.slice(-3), at: { x: +pl.pos.x.toFixed(1), z: +pl.pos.z.toFixed(1) },
            camelLeft: { x: +c0.x.toFixed(2), z: +c0.z.toFixed(2) }, camelMorning: { x: +camel.pos.x.toFixed(2), z: +camel.pos.z.toFixed(2) },
            camelMoved: +Math.hypot(camel.pos.x - c0.x, camel.pos.z - c0.z).toFixed(3), camelSaved: W.data.world.camel,
            // where she should wake: where she was left — or, left just past the edge (W4 leaves her at 330 m), drawn back to 2 m inside
            camelOff: (() => { const C = W.centre, R = W.radius, d = Math.hypot(c0.x - C.x, c0.z - C.z), k = d <= R - 2 ? 1 : (R - 2) / d;
              return +Math.hypot(camel.pos.x - (C.x + (c0.x - C.x) * k), camel.pos.z - (C.z + (c0.z - C.z) * k)).toFixed(3); })() };`);
        rec(tag('W5'), r.verb === 'w_sleep' && r.day === r.day0 + 1 && r.phase === 'morning' && r.sky === 'morning' && r.beats.join() === 'w_sleep,w_free' &&
          r.saves.includes('sleep') && r.fadeMax === 1 && r.toast.includes(r.line) && r.camelOff < 0.3 && r.camelSaved && Math.hypot(r.camelSaved.x - r.camelLeft.x, r.camelSaved.z - r.camelLeft.z) < 0.3, r);
      }
      // ---------------------------------------------------------------------------------------------- W6 save → reload → restore
      let saved = null;
      if (want('W6') || want('W7')) {
        saved = await ev(`
          pl.teleport(120.5, 64.25, 0.75); G.actors.cam.snap(); camel.place(116, 70, -1.1); await __hs.step(20);
          Object.defineProperty(document, 'hidden', { value: true, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
          document.dispatchEvent(new Event('visibilitychange'));
          delete document.hidden; delete document.visibilityState;
          return { p: { x: pl.pos.x, z: pl.pos.z, yaw: pl.yaw }, c: { x: camel.pos.x, z: camel.pos.z }, day: W.progress.day, phase: W.progress.phase, saves: __log.saves.slice(-2),
            copies: [localStorage.getItem('${COPIES[0]}'), localStorage.getItem('${COPIES[1]}')] };`);
        await open();
        const s = await stateOf();
        const dp = Math.hypot(s.p.x - saved.p.x, s.p.z - saved.p.z), dc = s.c ? Math.hypot(s.c.x - saved.c.x, s.c.z - saved.c.z) : 99;
        if (want('W6')) rec(tag('W6'), saved.saves.includes('hidden') && dp < 0.3 && dc < 0.3 && s.day === saved.day && s.phase === saved.phase && s.sky === saved.phase && s.loaded.from === 'a',
          { saved: { p: saved.p, c: saved.c, day: saved.day, reasons: saved.saves, copyBytes: saved.copies.map(s => s && s.length) }, restored: s, dPlayer: +dp.toFixed(3), dCamel: +dc.toFixed(3) });
      }
      // ---------------------------------------------------------------------------------------------- W7 a damaged copy
      if (want('W7') && desk && saved) {
        // damaged with no world page alive (leaving a world page saves it: 'hidden' on unload would repair the copy)
        await page.goto(blank);
        await page.evaluate(k => { const s = localStorage.getItem(k); const i = Math.floor(s.length / 2); localStorage.setItem(k, s.slice(0, i) + (s[i] === '5' ? '6' : '5') + s.slice(i + 1)); }, COPIES[0]);
        await open();
        const one = await stateOf();
        await page.goto(blank);
        await page.evaluate(ks => { for (const k of ks) localStorage.setItem(k, '0badc0de{"v":1}'); }, COPIES);
        await open('', 'w_night');
        const both = await stateOf();
        rec(tag('W7'), one.loaded.from === 'b' && one.loaded.damaged.join() === 'a' && Math.hypot(one.p.x - saved.p.x, one.p.z - saved.p.z) < 0.3 && one.day === saved.day &&
          both.loaded.from === 'fresh' && both.loaded.damaged.join() === 'a,b' && both.day === 0 && both.sky === 'night' && both.beat === 'w_night',
          { oneDamaged: { loaded: one.loaded, p: one.p, day: one.day }, bothDamaged: { loaded: both.loaded, beat: both.beat, day: both.day } });
        await page.goto(blank);
        await page.evaluate(({ ks, copies }) => ks.forEach((k, i) => localStorage.setItem(k, copies[i])), { ks: COPIES, copies: saved.copies });
        await open();
      }
      // ---------------------------------------------------------------------------------------------- W8 the story save is untouched
      if (want('W8')) {
        const r = await ev(`G.save.settings.master = 0.37;
          const write = Storage.prototype.setItem;
          let rejected;
          try {
            Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
            rejected = !G.save.commit();
          } finally { Storage.prototype.setItem = write; }
          const retried = G.save.commit() && !G.save.failing;
          const recoveredMaster = JSON.parse(localStorage.getItem('${COPIES[0]}').slice(8)).profile.settings?.master;
          W.activityDone('shard'); await __hs.step(2);
          const keys = Object.keys(localStorage).sort(), w = JSON.parse(localStorage.getItem('${COPIES[0]}').slice(8));
          return { rejected, retried, recoveredMaster, keys, story: localStorage.getItem('${STORY_KEY}'), worldMaster: w.profile.settings && w.profile.settings.master, session: Object.keys(sessionStorage), saves: __log.saves.slice(-2) };`);
        rec(tag('W8'), r.rejected && r.retried && r.recoveredMaster === 0.37 && r.story === PLANTED && r.keys.join() === [STORY_KEY, ...COPIES].sort().join() && r.worldMaster === 0.37 && r.saves.join() === 'settings,activity:shard',
          { storyUnchanged: r.story === PLANTED, keys: r.keys, worldMaster: r.worldMaster, session: r.session, lastSaves: r.saves });
      }
      // ---------------------------------------------------------------------------------------------- W9 the tester line
      if (want('W9') && desk) {
        await ev(`G.setPaused(true); G.ui.menus.showPause(true); await __hs.step(2);`);
        const box = await page.evaluate(() => { const e = document.querySelector('.w-ver'); if (!e) return null; const r = e.getBoundingClientRect(); const b = e.querySelector('bdi');
          return { x: r.x + r.width / 2, y: r.y + r.height / 2, shown: getComputedStyle(e).display !== 'none' && e.offsetParent !== null, text: e.textContent, fullStamp: e.title, stamp: b && b.dir === 'ltr' ? b.textContent : null }; });
        // pause → «الإعدادات»: the label is not drawn over the settings panel (it lives on the pause screen); back → on the pause screen again
        const overSettings = box ? await ev(`const vis = () => { const e = document.querySelector('.w-ver'); return !!e && getComputedStyle(e).display !== 'none' && e.offsetParent !== null; };
          const b = [...document.querySelectorAll('.menu[data-id="pause"] .opt')].find(e => e.textContent === G.t('ui.settings')); if (!b) return { button: false };
          b.click(); await __hs.step(2); const settings = G.ui.menus.settingsOpen, onSettings = vis(), hit = document.elementFromPoint(${box && box.x}, ${box && box.y});
          G.ui.menus.back(); await __hs.step(2);
          return { button: true, settings, onSettings, hitIsLabel: !!(hit && hit.closest('.w-ver')), backOnPause: G.ui.menus.pauseOpen && vis() };`) : null;
        let code = '', explain = '', copied = '', clip = '';
        if (box) {
          await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.waitForTimeout(750); await page.mouse.up();
          await page.waitForFunction(() => { const t = document.querySelector('.w-tester textarea'); return t && t.value.startsWith('HS1899-'); }, null, { timeout: 20000 }).catch(() => {});
          ({ code, explain } = await page.evaluate(() => ({ code: (document.querySelector('.w-tester textarea') || {}).value || '', explain: (document.querySelector('.w-tester .w-t-ex') || {}).textContent || '' })));
          const btn = await page.$('.w-tester .opt.primary'); if (btn) { await btn.click(); await page.waitForTimeout(300); }
          copied = await page.evaluate(() => (document.querySelector('.w-tester .w-t-note') || {}).textContent || '');
          clip = await page.evaluate(() => navigator.clipboard.readText().catch(e => 'ERR ' + e));
        }
        const dec = code ? await codec.decode(code) : { ok: false };
        const found = []; if (dec.ok) scan(dec.value, 'line', found);
        const returnedToPause = await ev(`G.ui.menus.back();
          return G.time.scale === 0 && G.ui.menus.pauseOpen && !document.querySelector('.w-tester.on');`);
        await ev(`G.ui.menus.showPause(false); await __hs.step(2);`);
        const hiddenInPlay = await page.evaluate(() => getComputedStyle(document.querySelector('.w-ver')).display === 'none');
        // ?tester=1: the label stays in play
        await open('&tester=1');
        const shownInPlay = await page.evaluate(() => { const e = document.querySelector('.w-ver'); return !!e && getComputedStyle(e).display !== 'none'; });
        await page.locator('.w-ver').click();
        await page.locator('.w-tester.on .opt.primary:enabled').waitFor();
        const windowHeld = await ev(`const n = W.testerLine().f.n, time = G.time.now; await __hs.step(1050);
          return G.input.locked && G.time.now === time && n < 1024 && W.testerLine().f.n === n && document.querySelector('.w-t-frames').textContent.includes('كمّل');`);
        await page.locator('.w-tester').getByRole('button', {name:'إغلاق'}).click();
        await ev(`await __hs.step(1050);`);
        await page.locator('.w-ver').click();
        await page.locator('.w-tester.on .opt.primary:enabled').waitFor();
        const windowFull = await ev(`return W.testerLine().f.n === 1024 && document.querySelector('.w-t-frames').textContent.includes('٩٥٪');`);
        await page.locator('.w-tester').getByRole('button', {name:'إغلاق'}).click();
        rec(tag('W9'), !!box && dec.ok && box.shown && box.fullStamp === (dec.value.b || 'dev') && box.stamp === box.fullStamp.replace(/-([a-f0-9]{10})[a-f0-9]{30}$/, '-$1') && returnedToPause && windowHeld && windowFull && overSettings && overSettings.settings && !overSettings.onSettings && !overSettings.hitIsLabel && overSettings.backOnPause && dec.ok && dec.type === 3 && dec.value.e === 'world' && Array.isArray(dec.value.bt) && dec.value.bt.some(b => b[0] === 'w_free') &&
          found.length === 0 && /بلا اسم ولا رقم جهاز/.test(explain) && clip === code && hiddenInPlay && shownInPlay,
          { label: box && box.text, stampLTR: box && box.stamp, returnedToPause, windowHeld, windowFull, overSettings, codeLen: code.length, type: dec.type, line: dec.ok ? { ...dec.value, f: dec.value.f } : dec, identifiers: found, copiedNote: copied, clipboardMatches: clip === code, hiddenInPlay, shownInPlay });
      }
      // ---------------------------------------------------------------------------------------------- W10 no per-frame allocation
      if (want('W10') && desk) {
        const r = await ev(`if (typeof gc !== 'function') return { gc: false };
          for (let i = 0; i < 20000; i++) W.update(1 / 60);
          gc(); gc(); const a = performance.memory.usedJSHeapSize; for (let i = 0; i < 200000; i++) W.update(1 / 60 + (i % 3) * 0.001); gc(); gc(); const b = performance.memory.usedJSHeapSize;
          return { gc: true, before: a, after: b, bytesPerCall: +((b - a) / 200000).toFixed(4) };`);
        rec(tag('W10'), r.gc && r.bytesPerCall < 0.05, r);
      }
      // ---------------------------------------------------------------------------------------------- W11 simulation timing
      if (want('W11') && desk) {
        const r = await ev(`const out = {};
          for (const hz of [30, 60, 120]) {
            pl.teleport(-40, 120, 0); G.actors.cam.yaw = 0; G.actors.cam.snap(); await __hs.step(10);
            const p0 = { x: pl.pos.x, z: pl.pos.z }, t0 = G.time.now; G.input.feed({ move: { x: 0, y: 0.6 } });
            await __hs.step(4 * hz, 1 / hz); G.input.feed({ move: { x: 0, y: 0 } });
            out[hz] = { d: +Math.hypot(pl.pos.x - p0.x, pl.pos.z - p0.z).toFixed(3), sim: +(G.time.now - t0).toFixed(3) }; await __hs.step(30);
          } return out;`);
        const ds = [30, 60, 120].map(h => r[h].d), spread = (Math.max(...ds) - Math.min(...ds)) / Math.max(...ds);
        rec(tag('W11'), ds.every(d => d > 5) && spread <= 0.01, { ...r, spread: +spread.toFixed(4) });
      }
      // ---------------------------------------------------------------------------------------------- W13 the world menu and mounted capture
      if (want('W13') && desk) {
        const r = await ev(`
          const ready = await __hs.until(G => G.state.beat === 'w_free' && G.state.mode === 'play' && G.time.scale !== 0, 1200);
          if (ready < 0) return { ready: false };
          G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
          if (pl.mounted) { const d = pl.dismount(); if (d && d.catch) d.catch(() => {}); await __hs.until(G => !G.actors.player.mounted && G.actors.player.mode === 'foot', 900); }
          // A non-zero day proves that continue did not silently start a fresh world, even when W13 runs alone.
          if (W.progress.day === 0) {
            const f = G.world.level.current.poi('fire'); pl.teleport(f.x + 1.6, f.z + 2.4, Math.PI); G.actors.cam.snap(); await __hs.step(10);
            G.input.feed({ hold: ['interact'] }); await __hs.step(80); G.input.feed({ hold: [] });
            const slept = await __hs.until(G => W.progress.day > 0 && G.state.beat === 'w_free' && G.state.mode === 'play', 1800);
            if (slept < 0) return { ready: true, slept: false }; await __hs.step(60);
          }
          camel.place(-30, 40, 1); pl.teleport(camel.pos.x + Math.cos(camel.yaw) * 1.9, camel.pos.z - Math.sin(camel.yaw) * 1.9, 1); G.actors.cam.snap(); await __hs.step(10);
          const mountVerb = G.sys.interact.current && G.sys.interact.current.id;
          G.input.feed({ press: ['interact'] }); const mounted = await __hs.until(G => G.actors.player.mounted && G.actors.player.mode === 'mounted', 900);
          if (mounted < 0) return { ready: true, mountVerb, mounted: false };
          const expected = { day: W.progress.day, phase: W.progress.phase,
            p: { x: camel.pos.x + Math.cos(camel.yaw) * 1.45, z: camel.pos.z - Math.sin(camel.yaw) * 1.45, yaw: camel.yaw },
            c: { x: camel.pos.x, z: camel.pos.z, yaw: camel.yaw } };
          const visible = e => !!e && e.offsetParent !== null && getComputedStyle(e).display !== 'none';
          const press = key => { const b = [...document.querySelectorAll('.menu.on .opt')].find(x => visible(x) && x.textContent === G.t(key)); if (b) b.click(); return !!b; };
          const stored = () => JSON.parse(localStorage.getItem('${COPIES[0]}').slice(8));
          const n0 = __log.beats.length, s0 = __log.saves.length;
          G.setPaused(true); G.ui.menus.showPause(true); await __hs.step(2);
          const restartHidden = ![...document.querySelectorAll('.menu[data-id="pause"] .opt')].some(x => visible(x) && x.textContent === G.t('ui.restartBeat'));
          const main = press('ui.mainMenu'); await __hs.step(90);
          const captured = stored(), keep = () => { const w = stored(); return JSON.stringify(w.world) === JSON.stringify(captured.world) && w.progress.day === expected.day && w.progress.phase === expected.phase; };
          const titleState = () => ({ mode: G.state.mode, paused: G.time.scale === 0, title: !!document.querySelector('.menu[data-id="title"].on'),
            options: [...document.querySelectorAll('.menu[data-id="title"] .opt')].filter(visible).map(x => x.textContent),
            heading: (document.querySelector('.menu[data-id="title"] h1') || {}).textContent, beats: __log.beats.slice(n0) });
          const afterMain = titleState(), expectedOptions = ['وش تغيّر؟', G.t('w.menu.continue'), 'أنشطة المضرب', 'رحلة ضاري', G.t('ui.settings')], story = [localStorage.getItem('${STORY_KEY}')];
          const settings = press('ui.settings'); await __hs.step(2);
          const inSettings = G.ui.menus.settingsOpen && G.state.mode === 'title' && G.time.scale === 0;
          const master = document.querySelector('#set-master');
          if (master) { master.value = '0.35'; master.dispatchEvent(new Event('input', { bubbles: true })); master.dispatchEvent(new Event('change', { bubbles: true })); }
          await __hs.step(2); const afterSettings = { preserved: keep(), master: stored().profile.settings.master };
          Object.defineProperty(document, 'hidden', { value: true, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
          try { document.dispatchEvent(new Event('visibilitychange')); } finally { delete document.hidden; delete document.visibilityState; }
          document.dispatchEvent(new Event('visibilitychange')); await __hs.step(2);
          const afterHidden = { preserved: keep(), settings: G.ui.menus.settingsOpen, paused: G.time.scale === 0, mode: G.state.mode };
          const back = document.querySelector('.menu[data-id="settings"] .hdr-back'), backVisible = visible(back); if (backVisible) back.click(); await __hs.step(90);
          const afterBack = titleState(), backPreserved = keep(); story.push(localStorage.getItem('${STORY_KEY}'));
          const copiesPreserved = ['${COPIES[0]}', '${COPIES[1]}'].every(k => { const w = JSON.parse(localStorage.getItem(k).slice(8)); return JSON.stringify(w.world) === JSON.stringify(captured.world) && w.progress.day === expected.day && w.progress.phase === expected.phase; });
          const continued = press('w.menu.continue');
          const resumed = await __hs.until(G => G.state.beat === 'w_free' && G.state.mode === 'play' && !G.actors.player.mounted && G.actors.player.mode === 'foot', 1500); await __hs.step(70);
          const afterContinue = { mode: G.state.mode, beat: G.state.beat, paused: G.time.scale === 0, menuOpen: G.ui.menus.open, day: W.progress.day, phase: W.progress.phase, sky: G.world.sky.preset,
            mounted: !!pl.mounted, p: { x: pl.pos.x, z: pl.pos.z }, c: { x: camel.pos.x, z: camel.pos.z }, beats: __log.beats.slice(n0) };
          story.push(localStorage.getItem('${STORY_KEY}'));
          return { ready: true, mounted: true, mountVerb, restartHidden, main, expected, captured: { world: captured.world, day: captured.progress.day, phase: captured.progress.phase },
            afterMain, expectedOptions, worldHeading: G.t('w.menu.title'), settings, inSettings, afterSettings, afterHidden, backVisible, afterBack, backPreserved, copiesPreserved,
            continued, resumed: resumed >= 0, afterContinue, saves: __log.saves.slice(s0), story };
        `);
        const menuOk = m => m && m.mode === 'title' && m.paused && m.title && m.options.join() === r.expectedOptions.join() && m.heading === r.worldHeading && m.beats.length === 0;
        rec(tag('W13'), r.mounted && r.mountVerb === 'w_mount' && r.restartHidden && r.main && menuOk(r.afterMain) && r.expected.day > 0 &&
          Math.hypot(r.captured.world.player.x - r.expected.p.x, r.captured.world.player.z - r.expected.p.z) < 0.02 &&
          Math.hypot(r.captured.world.camel.x - r.expected.c.x, r.captured.world.camel.z - r.expected.c.z) < 0.02 &&
          r.settings && r.inSettings && r.afterSettings.preserved && r.afterSettings.master === 0.35 && r.afterHidden.preserved && r.afterHidden.settings && r.afterHidden.paused && r.afterHidden.mode === 'title' &&
          r.backVisible && menuOk(r.afterBack) && r.backPreserved && r.copiesPreserved && r.continued && r.resumed && r.afterContinue.mode === 'play' && r.afterContinue.beat === 'w_free' &&
          !r.afterContinue.paused && !r.afterContinue.menuOpen && !r.afterContinue.mounted && r.afterContinue.day === r.expected.day && r.afterContinue.phase === r.expected.phase && r.afterContinue.sky === r.expected.phase &&
          Math.hypot(r.afterContinue.p.x - r.expected.p.x, r.afterContinue.p.z - r.expected.p.z) < 0.3 && Math.hypot(r.afterContinue.c.x - r.expected.c.x, r.afterContinue.c.z - r.expected.c.z) < 0.3 &&
          r.afterContinue.beats.join() === 'w_free' && r.saves.includes('menu') && r.saves.includes('settings') && r.saves.includes('hidden') && r.story.every(s => s === PLANTED), r);
      }
      if (want('W13') && desk && flag('camel-audio')) {
        const result = await ev(`
          // W13 has just continued the real mounted save. It restores the camel and Dhari on foot.
          window.__G = G;
          const bytes = G.assets.audioData.bind(G.assets);
          G.assets.audioData = id => { const data = bytes(id); if (data) __hsDataId.set(data, id); return data; };
          // Effects already consumed by the live decoder have a detached input buffer.
          const pending = ['sfx_saddle_1', 'sfx_saddle_2'].filter(id => bytes(id)?.byteLength);
          G.audio.trace = true; G.audio.unlock(); await G.audio.installMotion();
          for (let i = 0; i < 500 && !pending.every(id => __hsDecoded.has(id)); i++) {
            await new Promise(resolve => setTimeout(resolve, 30));
          }
          if (pending.some(id => !__hsDecoded.has(id))) throw new Error('Saved world did not decode its saddle recording');
          const take = () => __hsSounds.filter(s => !s.cancelled && s.cue === 'saddle.stride');
          const loadedOnFoot = G.state.beat === 'w_free' && !pl.mounted;
          const prior = take().length; await __hs.step(180);
          const idle = take().length - prior;
          pl.teleport(camel.pos.x + Math.cos(camel.yaw)*1.9, camel.pos.z - Math.sin(camel.yaw)*1.9, camel.yaw);
          G.actors.cam.snap(); await __hs.step(10);
          G.input.feed({ press:['interact'] });
          const mounted = await __hs.until(G => !!G.actors.player.mounted && pl.mode === 'mounted', 900);
          if (mounted < 0) return { loadedOnFoot, idle, mounted:false };
          const turns = [], off = G.events.on('anim:contact', e => { if (e.kind === 'saddleRoll' && e.actor === camel) turns.push(G.time.now); });
          const start = take().length;
          for (let i=0; i<300; i++) { G.input.feed({ move:{x:0,y:.7} }); await __hs.step(1); }
          off(); G.input.feed({move:{x:0,y:0}});
          const peaks = take().slice(start).map(s => s.gt + Math.max(0,s.when-s.ct) + __hsPeak(s.buf,s.offset,s.dur)/s.rate);
          const maxMs = peaks.length === turns.length && turns.length ? Math.max(...peaks.map((t,i) => 1000*Math.abs(t-turns[i]))) : null;
          return { loadedOnFoot, idle, mounted:true, turns:turns.length, sounds:peaks.length, maxMs };
        `);
        rec(tag('W13.audio'), result.loadedOnFoot && result.idle === 0 && result.mounted && result.turns >= 2 && result.maxMs !== null && result.maxMs <= 20, result);
      }
      if (want('W14')) {
        await open();
        const r = await ev(`
          const origin = pl.pos.clone();
          G.input.feed({ move: { x: 0, y: 1 } });
          await __hs.step(120);
          G.input.feed({ move: { x: 0, y: 0 } });
          const expected = { x: pl.pos.x, z: pl.pos.z };
          const gl = G.renderer.getContext().getExtension('WEBGL_lose_context');
          const lost = new Promise(resolve => G.events.once('gl:lost', resolve));
          gl.loseContext();
          await lost;
          const copies = ${JSON.stringify(COPIES)}.map(key => localStorage.getItem(key));
          const stored = copies.map(raw => JSON.parse(raw.slice(8))).sort((a, b) => b.seq - a.seq)[0];
          return { moved: Math.hypot(expected.x - origin.x, expected.z - origin.z), expected,
            saved: stored.world.player, storyIntact: localStorage.getItem('${STORY_KEY}') === ${JSON.stringify(PLANTED)} };
        `);
        rec(tag('W14'), r.moved > 1 && r.saved && Math.hypot(r.saved.x - r.expected.x, r.saved.z - r.expected.z) < 0.02 && r.storyIntact, r);
      }
      if (want('W1') && errors.length) rec(tag('W-errors'), false, errors.slice(0, 5));
      await ctx.close();
    }
    if (want('W12')) {
      const idx = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8'), wh = fs.readFileSync(path.join(PUB, 'world.html'), 'utf8');
      const hdr = fs.readFileSync(path.join(PUB, '_headers'), 'utf8');
      const storyBoot = /src="game\.js[?\"]/.test(idx), worldBoot = /src="world\.js[?\"]/.test(wh);
      rec('W12', storyBoot && worldBoot && /noindex/.test(wh) && /X-Robots-Tag: noindex/.test(hdr), { storyBoot, worldBoot, worldMetaNoindex: /noindex/.test(wh), headersNoindex: /X-Robots-Tag: noindex/.test(hdr) });
    }
  } finally { await browser.close(); server.close(); }
  return items;
}

// an identifier in the tester line: same rule as tests/unit/world.test.js
const ID_KEYS = /^(id|uid|uuid|user|device|ua|agent|ip|email|name|seq|started|date|time|ts|clock|gpu|tz|lang|locale)$/i;
function scan(v, p, out) {
  if (Array.isArray(v)) v.forEach((x, i) => scan(x, p + '[' + i + ']', out));
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) { if (ID_KEYS.test(k)) out.push('key ' + p + '.' + k); scan(v[k], p + '.' + k, out); }
  else if (typeof v === 'number' && Math.abs(v) > 1e9) out.push('clock-sized number at ' + p);
  else if (typeof v === 'string' && (/mozilla|applewebkit|android|iphone|windows|macintosh|@|\d{1,3}(\.\d{1,3}){3}/i.test(v) || /^[a-z0-9]{12,}$/i.test(v))) out.push('identifier-like string at ' + p + ': ' + v);
}

(async () => {
  const only = arg('only', null) && arg('only').split(','), devices = flag('phone-only') ? ['phone'] : flag('desktop-only') ? ['desktop'] : ['desktop', 'phone'];
  let out, pass;
  if (flag('selftest')) {
    out = {};
    for (const [b, def] of Object.entries(BROKEN)) {
      process.stderr.write(`broken world: ${b} (its ${def.check} must fail)\n`);
      const r = await run({ broken: b, only: [def.check, 'W1'], devices: ['desktop'] });
      const k = def.check + '.desktop'; out['broken.' + b] = { pass: !!r[k] && r[k].pass === false, expect: `${k} FAIL`, got: r[k] };
    }
    pass = Object.values(out).every(v => v.pass);
  } else if (arg('broken', null)) {
    out = await run({ broken: arg('broken'), only, devices }); pass = Object.values(out).every(v => v.pass);
  } else { out = await run({ only, devices }); pass = Object.values(out).every(v => v.pass); }
  const line = JSON.stringify({ check: 'world', pass, items: out });
  if (arg('json', null)) fs.writeFileSync(arg('json'), line + '\n');
  console.log(line);
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error('check_world error', e); process.exit(2); });
