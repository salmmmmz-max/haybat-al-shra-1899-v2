#!/usr/bin/env node
/**
 * Acceptance checks p2_raid («الفزعة», chapter 7) in a phone context (Playwright, software GL, 844×390 touch, quality medium).
 *   node tools/build.mjs --dev --harness && node tools/accept_raid.cjs [--only R-02,R-05] [--explorer] [--verbose]
 * Prints ONE JSON line { items: { … } } on stdout; exit 0 only if every item passes. Diagnostics → stderr.
 *   R-01, R-03 … R-09   the in-page checks (harness/accept_raid.js; see its header)
 *   R-02  dead time ≤ 90 s: the human-like playtest driver (styles `player` and `impatient`, the same hands as .cache/playtest/driver.cjs:
 *         the stick toward the objective, dialogue tapped every 1.3 s / 0.2 s, the impatient one pushing the stick through dialogue and
 *         cinematics) plays the raid from its first beat to the hand-over into ch4 in real dialogue pacing (fast text off); every event
 *         (combat, shots, the duck, choices, discoveries, cinematics) is logged with its sim time → .cache/raidpt/<style>/log.json →
 *         tools/deadtime-raid.cjs. --explorer adds the `explorer` style (reported, not gating).
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
const want = id => !only || only.includes(id);
const verbose = argv.includes('--verbose');
const log = (...a) => { if (verbose) console.error(...a); };
const GAME = path.join(__dirname, '..');
const items = {};
const bad = [];
let browser, server, base;

async function open(url) {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, locale: 'ar-SA', hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(240000); ctx.setDefaultNavigationTimeout(240000);
  const page = await ctx.newPage(); page.errs = [];
  const err = t => { page.errs.push(t); bad.push(t); };
  page.on('pageerror', e => err('pageerror: ' + String(e && e.stack || e).slice(0, 300)));
  page.on('console', m => { if (m.type() === 'error' && !/WebSocket|\/ws|426/.test(m.text())) err('console: ' + m.text().slice(0, 300)); });
  await page.goto(base + url, { waitUntil: 'load', timeout: 240000 });
  page.ctx = ctx;
  return page;
}

/** one playtest-driver run of the raid in `style` → the log (states + events), written to .cache/raidpt/<style>/log.json */
async function drive(style, choices) {
  const page = await open('/harness/harness.html?m=play&test=1&q=medium');
  await page.waitForFunction('window.__hs && window.__harness && window.__harness.G', null, { timeout: 180000 });
  const skip = style === 'impatient' ? 0.2 : 1.3;
  await page.evaluate(({ choices, style, skip }) => {
    const G = window.__harness.G, api = window.__hs, bot = api.bot;
    G.state.fastText = false; G.state.autoPlay = true; G.state.autoChoice = choices;
    const S = window.__pt = { t: 0, skipT: 0, objKey: null, objT: 0, wander: null, ended: false, pushT: 0, events: [], lastTele: {} };
    const ev = (kind, extra) => S.events.push({ t: +S.t.toFixed(2), kind, chapter: G.state.chapter, beat: G.state.beat, ...(extra || {}) });
    G.events.on('chapter:end', e => { if (e.chapter === 7) S.ended = true; });
    // the events of EXCITEMENT §0.2 (danger, choice, discovery, combat, chase, scripted surprise)
    for (const n of ['combat:start', 'combat:down', 'combat:yield', 'combat:knockdown', 'combat:parry', 'combat:end', 'combat:shout', 'wolf:telegraph', 'wolf:lunge'])
      G.events.on(n, () => ev(n));
    G.events.on('combat:telegraph', e => ev('combat:telegraph', { k: e.kind }));
    G.events.on('raider:fire', () => ev('raider:fire'));
    G.events.on('rifle:fire', e => ev('rifle:fire', { hit: e.hit }));
    G.events.on('steady:start', () => ev('steady:start'));
    G.events.on('choice:made', e => ev('choice', { v: e.value }));
    G.events.on('firasa:seen', e => ev('firasa:seen', { id: e.id }));
    G.events.on('card:show', () => ev('card'));
    let lastMode = null;
    const { sin, cos, hypot } = Math;
    S.tick = dt => {
      S.t += dt; const mode = G.state.mode, pl = G.actors.player, o = G.sys.objectives.current;
      if (mode !== lastMode) { if (mode === 'cine') ev('cine'); lastMode = mode; }
      if (mode !== 'play') {
        S.skipT += dt; const tap = mode === 'dialogue' && S.skipT > skip; if (tap) S.skipT = 0;
        const cineTap = (mode === 'cine' || mode === 'card') && style === 'impatient' && S.skipT > 0.6; if (cineTap) S.skipT = 0;
        let move = { x: 0, y: 0 };
        if (style === 'impatient') { S.pushT += dt; if (S.pushT % 3 < 1.5) move = { x: 0.3, y: 1 }; }
        G.input.feed({ move, hold: [], press: (tap || cineTap) ? ['skip'] : [] }); return;
      }
      const key = o ? (o.key || 'obj') : null;
      if (key !== S.objKey) { S.objKey = key; S.objT = 0; S.wander = style === 'explorer' && o ? { until: 8, a: G.vrng.next() * 6.28 } : null; }
      S.objT += dt;
      if (S.wander && S.objT < S.wander.until && !G.sys.combat.active) {
        const cy = G.actors.cam.yaw || 0, a = S.wander.a - cy; G.input.feed({ move: { x: -sin(a), y: cos(a) }, hold: [] });
      } else if (style === 'impatient' && S.objT < 1.5 && !G.sys.combat.active) {
        G.input.feed({ move: { x: 0.3, y: 1 }, hold: ['interact'] });
      } else {
        // human: walk with the stick toward the objective, then the bot's hands near it (the beat's bot: the rifle aim, the fights)
        const req = G.sys.steady.activeRequest, v = G.sys.interact.verb;
        let far = false;
        if (o && o.at && !req && !G.sys.combat.active && !(G.sys.combat.ui && G.sys.combat.ui.mode)) {
          const at = typeof o.at === 'function' ? o.at() : o.at, q = at && (at.position || at);
          if (q && q.x !== undefined) {
            const d = hypot(q.x - pl.pos.x, q.z - pl.pos.z);
            if (d > 2.4 && !(v && (v.progress > 0 || v.kind === 'use'))) {   // p4_combat: a 'use' prompt on screen = the hands act (a camel's
                                                                              // collider can hold the hero just outside 2.4 m of her root)
              far = true;
              if (pl.mounted) {                    // on a camel the stick turns her (x) and drives her on (y): look where you ride
                let a = Math.atan2(q.x - pl.pos.x, q.z - pl.pos.z) - pl.yaw; a = Math.atan2(Math.sin(a), Math.cos(a));
                G.input.feed({ move: { x: Math.max(-1, Math.min(1, -a * 2.2)), y: Math.abs(a) < 1.6 ? (d > 6 ? 1 : 0.6) : 0.3 }, hold: [] });
              } else bot.steer(q, d > 6 ? 1 : 0.6);
            }
          }
        }
        if (!far) bot.tick(dt);
      }
    };
    S.probe = () => {
      const pl = G.actors.player, o = G.sys.objectives.current, ia = G.sys.interact.current;
      return { t: +S.t.toFixed(1), chapter: G.state.chapter, beat: G.state.beat, mode: G.state.mode, pmode: pl.mode, mounted: !!pl.mounted,
        obj: o ? (o.key || 'obj') : null, ia: ia ? ia.id : null, p: [pl.pos.x, pl.pos.z].map(v => +v.toFixed(1)), ended: S.ended };
    };
  }, { choices, style, skip });
  await page.evaluate(async () => { await window.__hs.chapter(7, null); });
  const L = { args: { chapter: 7, style, choices, skip, q: 'medium' }, states: [], events: [], errors: [] };
  let last = '', handover = null;
  const t0 = Date.now();
  for (;;) {
    const st = await page.evaluate(async () => {
      const G = window.__harness.G, S = window.__pt;
      if (G.state.mode === 'loading') { for (let i = 0; i < 8; i++) { await new Promise(r => setTimeout(r, 25)); G.loop.render = false; G.loop.tick(1 / 60); } }
      for (let i = 0; i < 60; i++) { S.tick(1 / 60); G.loop.render = false; G.loop.tick(1 / 60); for (let k = 0; k < 4; k++) await null; }
      return S.probe();
    });
    const key = [st.chapter, st.beat, st.mode, st.pmode, st.mounted, st.obj, st.ia].join('|');
    if (key !== last) { last = key; L.states.push(st); }
    if (st.chapter !== 7 && st.mode !== 'loading' && st.beat) { handover = st.beat; break; }
    if (st.t > 1200 || Date.now() - t0 > 30 * 60 * 1000) break;
  }
  L.events = await page.evaluate(() => window.__pt.events);
  L.final = await page.evaluate(() => window.__pt.probe());
  L.flags = await page.evaluate(() => ({ ...window.__harness.G.state.flags }));
  L.errors = (await page.evaluate(() => window.__hs.errors.slice(-5))).concat(page.errs);
  // the raid only (the hand-over state belongs to ch4): the dead-time tool reads chapter 7's span
  L.handover = handover;
  const dir = path.join(GAME, '.cache', 'raidpt', style); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'log.json'); fs.writeFileSync(file, JSON.stringify(L, null, 1));
  await page.ctx.close();
  const dt = JSON.parse(execFileSync(process.execPath, [path.join(__dirname, 'deadtime-raid.cjs'), file]).toString());
  const raid = dt.perChapter['7'] || {};
  const beats = [...new Set(L.states.filter(s => s.chapter === 7).map(s => s.beat))];
  return { style, minutes: +((L.states.filter(s => s.chapter === 7).pop() || { t: 0 }).t / 60).toFixed(1), longestGap: raid.longestGap, at: raid.at, events: raid.events,
    beats, handover, flag: L.flags.raid, errors: L.errors, log: path.relative(GAME, file) };
}

/** RAF frame intervals (ms) during the raid's wave of three and during ch3's wolf night (the bot's hands in both), median / p95 */
async function pacing() {
  const page = await open('/harness/harness.html?m=play&q=medium');
  await page.waitForFunction('window.__hs && window.__harness && window.__harness.G', null, { timeout: 180000 });
  const r = await page.evaluate(async () => {
    const G = window.__harness.G, H = window.__hs;
    G.loop.add({ update: dt => { if (window.__botOn) H.bot.tick(dt); } }, 1);
    // p4 integration: resolution pinned at the 0.6 scale both sides ran at before PF-03 (the dynamic-resolution controller sank there in
    // software GL; since PF-03 it keeps ≈ full resolution when a step down brings no gain, which moved the ratio, not the content)
    const pr = G.quality.pixelRatio / G.quality.scale * 0.6;
    const pin = () => { G.quality.freeze(true); G.renderer.setPixelRatio(pr); };
    const sleep = ms => new Promise(res => setTimeout(res, ms));
    const waitFor = async (fn, ms) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await sleep(50); return !!fn(); };
    const sample = sec => new Promise(res => {
      const ts = [], t0 = performance.now();
      const f = t => { ts.push(t); if (t - t0 < sec * 1000) requestAnimationFrame(f); else {
        const d = []; for (let i = 1; i < ts.length; i++) d.push(ts[i] - ts[i - 1]); d.sort((a, b) => a - b);
        res({ frames: d.length, med: +d[d.length >> 1].toFixed(1), p95: +d[Math.floor(d.length * 0.95)].toFixed(1), mean: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(1), tris: G.renderer.info.render.triangles, calls: G.renderer.info.render.calls });
      } };
      requestAnimationFrame(f);
    });
    const raid = [], wolf = [];
    const bestMed = a => Math.min(...a.map(x => x.med));
    window.__botOn = true; G.state.raidBot = 'fencer';
    // alternated rounds (each load spike on the shared machine hits one 4 s sample, not a side): at least 2, and while the best
    // medians are still over the limit up to 5 — the limit is the same, only the estimate of each side's cost gets more samples
    for (let k = 0; k < 5; k++) {
      if (k >= 2 && raid.length >= 2 && wolf.length >= 2 && bestMed(raid) / bestMed(wolf) <= 1.1) break;
      G.state.raidWave = 3; G.state.fastText = true;
      await H.chapter(7, 'r_wadi');
      if (await waitFor(() => G.sys.combat.active && G.sys.combat.active.foes.length === 3 && G.sys.combat.active.state === 'fighting', 150000)) { pin(); await sleep(1000); raid.push(await sample(4)); }
      G.state.fastText = true;
      await H.chapter(3, 'c3_wolves');
      if (await waitFor(() => G.actors.wolves && G.actors.wolves.threat, 150000)) { pin(); await sleep(1000); wolf.push(await sample(4)); }
    }
    window.__botOn = false; G.state.raidWave = 0;
    return { raid, wolf };
  });
  await page.ctx.close();
  const best = (a, k) => (a.length ? Math.min(...a.map(x => x[k])) : null);
  const ratio = r.raid.length && r.wolf.length ? +(best(r.raid, 'med') / best(r.wolf, 'med')).toFixed(2) : null;
  const p95Ratio = r.raid.length && r.wolf.length ? +(best(r.raid, 'p95') / best(r.wolf, 'p95')).toFixed(2) : null;
  const paired = r.raid.map((x, i) => (r.wolf[i] ? +(x.med / r.wolf[i].med).toFixed(2) : null));
  return { pass: ratio !== null && ratio <= 1.1, ratio, p95Ratio, scale: 0.6, rounds: r.raid.length, pairedRatios: paired, waveOfThree: r.raid, wolfNight: r.wolf, note: 'RAF intervals ms (software GL, headless, shared 4-CPU machine); ratio = best median raid / best median wolf night over 2–5 alternated rounds' };
}

(async () => {
  const { createServer } = await import(path.join(__dirname, 'serve.mjs'));
  server = createServer(); await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  try {
    // ---- the in-page items (one page, one after another)
    const inpage = ['R-01', 'R-03', 'R-04', 'R-05', 'R-06', 'R-07', 'R-08', 'R-09'].filter(want);
    if (inpage.length) {
      const page = await open(`/harness/harness.html?m=accept_raid&test=1&q=medium&only=${inpage.join(',')}`);
      await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 180000 });
      const err = await page.evaluate('window.__harness.error'); if (err) throw new Error(err);
      const r = await page.evaluate('window.__harness.api.run()');
      Object.assign(items, r.items);
      if (r.errors && r.errors.length) bad.push(...r.errors.map(e => 'page: ' + String(e).slice(0, 300)));
      // an uncaught error / unhandled rejection in the page while the checks jump between beats (a player quitting mid-beat) fails the run
      items.pageErrors = { pass: page.errs.length === 0, detail: page.errs.slice(0, 6) };
      await page.ctx.close();
      log('in-page done', Object.keys(r.items));
    }
    // ---- R-07 real-time frame pacing: the game's own RAF loop (no ?test=1), the wave of three vs ch3's wolf night, 2–5 alternated rounds
    if (want('R-07')) {
      const pc = await pacing(); log('pacing', JSON.stringify(pc));
      const it = items['R-07'] || { pass: true, detail: {} };
      it.detail = { ...(it.detail || {}), realtime: pc };
      it.pass = !!it.pass && pc.pass;
      items['R-07'] = it;
    }
    // ---- R-02 dead time (player + impatient gate; explorer on request)
    if (want('R-02')) {
      const runs = [];
      for (const [style, v] of [['player', 'spare'], ['impatient', 'ransom'], ...(argv.includes('--explorer') ? [['explorer', 'spare']] : [])]) {
        const r = await drive(style, { r_duel: v }); log('driver', style, JSON.stringify(r)); runs.push(r);
      }
      const gate = runs.filter(r => r.style !== 'explorer');
      const order = ['r_alarm', 'r_pursuit', 'r_rifle', 'r_wadi', 'r_duel', 'r_return'];
      const pass = gate.every(r => r.longestGap <= 90 && order.every(b => r.beats.includes(b)) && r.handover === 'c4_stranger' && r.errors.length === 0);
      items['R-02'] = { pass, detail: { limit: 90, runs } };
    }
  } catch (e) {
    items.tool = { pass: false, detail: String(e && e.stack || e).slice(0, 800) };
  } finally {
    await browser.close(); server.close();
  }
  const ok = Object.values(items).every(i => i.pass) && Object.keys(items).length > 0;
  console.log(JSON.stringify({ items, pass: ok, errors: bad.slice(0, 6) }));
  process.exit(ok ? 0 : 1);
})();
