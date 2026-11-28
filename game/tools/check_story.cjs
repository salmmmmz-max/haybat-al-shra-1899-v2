#!/usr/bin/env node
/**
 * p5_smooth S4 — the story text split per chapter: every chapter resolves every story key it uses from boot + its OWN chunk.
 * On the split build (node tools/build.mjs --dev: app/public, lazy chapter chunks, the ?test=1 API), one fresh page per chapter, with
 * the other chapters' chunks refused (so nothing can borrow their strings):
 *   S-1 static: the keys the chapter can ask for — every story key written in its source (the chapter module and the chapter libraries
 *       it imports), every key of its own content/story/<chapter>.ar.js, and the hint keys objectives.set derives from an objective
 *       (.hint1 / .hint2) — all resolve after the chapter is loaded (text: G.story.text[k], talk: G.story.talk[k]; G.t never ⟦k⟧);
 *       and no chapter's own keys are in the boot STORY (they come with the chunk)
 *   S-2 runtime: the bot plays the chapter (fast text) to its end or `--steps`: no '[strings] missing key' warning, no ⟦…⟧ anywhere
 *       in the UI at any of the sampled moments, no page error
 *   node tools/check_story.cjs [--nobuild] [--only 6,1] [--steps 30000]
 * Prints one JSON line { check:'story', pass, items } (tools/verify_checks.sh style); exit 1 on a failure.
 */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const GAME = path.resolve(__dirname, '..'), PUB = path.join(GAME, '../app/public');
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(execFileSync('npm root -g').toString().trim(), 'playwright'))); }
const A = process.argv.slice(2), arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const ONLY = arg('only', null) ? arg('only').split(',').map(Number) : null, STEPS = +arg('steps', 30000);
/** chapter number → its module, its strings part, the chunk name prefix */
const CH = { 6: ['ch0', 'c0'], 1: ['ch1', 'c1'], 2: ['ch2', 'c2'], 3: ['ch3', 'c3'], 7: ['raid', 'raid'], 4: ['ch4', 'c4'], 5: ['ch5', 'c5'] };
const LIBS = ['walk-lib', 'ch2-lib', 'ch4-fx', 'jambiya', 'kit'];

(async () => {
  if (!A.includes('--nobuild')) execFileSync(process.execPath, [path.join(GAME, 'tools/build.mjs'), '--dev'], { cwd: GAME, stdio: 'ignore' });
  const { pathToFileURL } = require('url');
  const boot = (await import(pathToFileURL(path.join(GAME, 'src/content/story.ar.js')).href)).STORY;
  const bootText = new Set(Object.keys(boot.text)), bootTalk = new Set(Object.keys(boot.talk));
  const parts = {}; for (const n in CH) parts[n] = (await import(pathToFileURL(path.join(GAME, 'src/content/story', CH[n][1] + '.ar.js')).href)).default;
  const allText = new Set([...bootText, ...Object.values(parts).flatMap(p => Object.keys(p.text))]), allTalk = new Set([...bootTalk, ...Object.values(parts).flatMap(p => Object.keys(p.talk))]);
  /** the story keys a chapter's code can ask for (static) */
  function wanted(n) {
    const files = [CH[n][0], ...LIBS.filter(l => fs.readFileSync(path.join(GAME, 'src/chapters', CH[n][0] + '.js'), 'utf8').includes(`'./${l}.js'`))];
    const text = new Set(Object.keys(parts[n].text)), talk = new Set(Object.keys(parts[n].talk));
    for (const f of files) {
      const s = fs.readFileSync(path.join(GAME, 'src/chapters', f + '.js'), 'utf8');
      for (const m of s.matchAll(/'([a-z0-9_]+(?:\.[a-zA-Z0-9_]+)+)'/g)) { const k = m[1]; if (allText.has(k)) text.add(k); if (allTalk.has(k)) talk.add(k); }
    }
    for (const k of [...text]) if (k.endsWith('.obj')) for (const h of ['hint1', 'hint2']) { const hk = k.slice(0, -3) + h; if (allText.has(hk)) text.add(hk); }
    return { text: [...text], talk: [...talk], files };
  }
  const { createServer } = await import(pathToFileURL(path.join(GAME, 'tools/serve.mjs')).href);
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const items = {};
  try {
    for (const n of [6, 1, 2, 3, 7, 4, 5]) {
      if (ONLY && !ONLY.includes(n)) continue;
      const W = wanted(n), own = [...Object.keys(parts[n].text), ...Object.keys(parts[n].talk)];
      const inBoot = own.filter(k => bootText.has(k) || bootTalk.has(k));
      const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'ar-SA' });
      const others = Object.entries(CH).filter(([k]) => +k !== n).map(([, v]) => v[0]);
      const refused = [];
      await ctx.route(/\/chunks\/(ch\d|raid)-[\w]+\.js/, r => { const f = r.request().url().replace(/^.*\/chunks\//, ''); if (others.some(o => f.startsWith(o + '-'))) { refused.push(f); return r.abort(); } return r.continue(); });
      const page = await ctx.newPage(), errors = [], missing = [];
      page.on('pageerror', e => errors.push(String(e && e.message || e).slice(0, 200)));
      page.on('console', m => { const t = m.text(); if (/\[strings\] missing key/.test(t)) missing.push(t.slice(0, 160)); });
      await page.goto(base + '/?test=1', { waitUntil: 'load' });
      await page.waitForFunction(() => window.__hs && window.__hs.G, null, { timeout: 120000 });
      // S-1: load the chapter (its code + strings), then resolve every key it can ask for
      const s1 = await page.evaluate(async ({ n, text, talk }) => {
        const api = window.__hs, G = api.G;
        await api.chapter(n);
        for (let i = 0; i < 2400 && (G.state.mode === 'loading' || G.state.mode === 'boot'); i++) { await new Promise(r => setTimeout(r, 25)); G.loop.render = false; G.loop.tick(1 / 60); }
        const badText = text.filter(k => G.story.text[k] === undefined || /⟦/.test(G.t(k))), badTalk = talk.filter(k => !Array.isArray(G.story.talk[k]));
        return { mode: G.state.mode, beat: G.state.beat, badText, badTalk };
      }, { n, text: W.text, talk: W.talk });
      items['S-1:' + n] = { pass: s1.badText.length === 0 && s1.badTalk.length === 0 && inBoot.length === 0 && s1.mode !== 'loading', keys: { text: W.text.length, talk: W.talk.length }, files: W.files, ...s1, inBoot: inBoot.slice(0, 5) };
      // S-2: play it with the bot; sample the UI for raw keys
      const s2 = await page.evaluate(async ({ n, steps }) => {
        const api = window.__hs, G = api.G, ui = document.getElementById('ui') || document.body; let raw = null, samples = 0;
        const off = G.events.on('beat:start', () => { samples++; if (!raw && /⟦[^⟧]*⟧/.test(ui.textContent)) raw = ui.textContent.match(/⟦[^⟧]*⟧/)[0] + ' @' + G.state.beat; });
        const scan = setInterval(() => { samples++; if (!raw && /⟦[^⟧]*⟧/.test(ui.textContent)) raw = ui.textContent.match(/⟦[^⟧]*⟧/)[0] + ' @' + G.state.beat; }, 50);
        const r = await api.bot.run(n, null, { maxSteps: steps, choices: { c2_ration: 'child', c4_stranger: true, 'c5_words.r1': 'a', 'c5_words.r2': 'a' } });
        clearInterval(scan); off();
        if (!raw && /⟦[^⟧]*⟧/.test(ui.textContent)) raw = ui.textContent.match(/⟦[^⟧]*⟧/)[0];
        return { steps: r.steps, beats: r.log.length, last: r.beat, timedOut: r.timedOut, ended: G.state.chapter !== n || G.state.mode === 'end' || r.log.length > 0, raw, samples, errors: r.errors };
      }, { n, steps: STEPS });
      items['S-2:' + n] = { pass: !s2.raw && missing.length === 0 && errors.length === 0 && s2.beats > 0, ...s2, missing: missing.slice(0, 5), pageErrors: errors.slice(0, 3), refused: [...new Set(refused)] };
      await ctx.close();
      process.stderr.write(`· ch ${n}: S-1 ${items['S-1:' + n].pass ? 'ok' : 'FAIL'} · S-2 ${items['S-2:' + n].pass ? 'ok' : 'FAIL'} (${s2.steps} steps, ${s2.beats} beats, last ${s2.last})\n`);
    }
  } finally { await browser.close(); server.close(); }
  const pass = Object.values(items).every(i => i.pass);
  console.log(JSON.stringify({ check: 'story', pass, items }));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error('check_story error', e); process.exit(2); });
