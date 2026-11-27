#!/usr/bin/env node
/**
 * Acceptance checks of fix group "p2_fix2" for the lazy chapter chunks (F1, F2) — on the PRODUCTION split build (app/public).
 *   node tools/accept_chunks.cjs [--only F1-blip,F2] [--nobuild]
 * 1. builds the production bundle (unless --nobuild);
 * 2. F2  chunk retention (tools/build.mjs keepChunks; chunks/ and its log are restored afterwards): a planted live RELEASE's chunk
 *        survives the dev builds, the next release and a re-pack of it, and goes once two newer releases exist; a planted dev-build
 *        chunk is pruned at once (the old build deleted chunks/ every time);
 * 3. F1  the game in an emulated phone (Playwright, touch) with a route that fails the chapter chunk:
 *    F1-blip      a new journey, the cold open's chunk aborted ONCE: the loading screen asks (ui.loadFail, Retry only), Retry
 *                 recovers (in place, or the one reload → title → «ابدأ/أكمل الرحلة»), the chapter runs; never the fatal screen
 *    F1-online    the same, recovered by the 'online' event alone (no tap)
 *    F1-continue  «أكمل الرحلة» on a ch4 save while offline (assets AND code fail): the asset prompt, the connection back, the
 *                 code prompt, Retry → the chapter runs (Chromium keeps a failed module: recovered by the one reload)
 *    F1-guard     the chunk keeps failing (404, a removed release): exactly ONE automatic reload, then the prompt stays (no loop,
 *                 no fatal); the connection coming back (online) re-arms it and the chapter runs once the chunk is served
 * Prints { items: { id: { pass, detail } } } and exits 0 only when every item passes.
 */
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const GAME = path.resolve(__dirname, '..'), PUB = path.resolve(GAME, '../app/public'), CH = path.join(PUB, 'chunks');
const A = process.argv.slice(2), arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const only = arg('only', null), want = id => !only || only.split(',').includes(id);
const items = {};
const rec = (id, pass, detail) => { items[id] = { pass: !!pass, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) }; };
const build = (...a) => execFileSync(process.execPath, ['tools/build.mjs', ...a], { cwd: GAME, encoding: 'utf8', timeout: 300000, stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  // ------------------------------------------------------------------------------------------------ F2 chunk retention
  if (want('F2')) {
    const steps = [], tmp = fs.mkdtempSync(path.join(GAME, '.cache', 'chunks-bak-'));
    const logF = path.join(CH, 'builds.json'), has = f => fs.existsSync(path.join(CH, f));
    const plant = (log, files) => { for (const f of files) fs.writeFileSync(path.join(CH, f), 'export default {};\n'); fs.writeFileSync(logF, JSON.stringify(log)); };
    const ours = () => fs.readdirSync(CH).filter(f => /^(ch\d|raid|chunk)-/.test(f) && !/PREVREL|DEVOLD|OTHER/.test(f)).length;
    const R = (stamp, f) => ({ stamp, release: true, files: [f] });
    try {
      if (fs.existsSync(CH)) fs.cpSync(CH, tmp, { recursive: true });   // non-destructive: the real release log is put back after
      build();
      // the live release (as tools/pack.sh records it) and a leftover of a dev build, planted with distinct names
      plant([{ stamp: 'old-dev', release: false, files: ['ch4-DEVOLD01.js'] }, R('prev-release', 'ch4-PREVREL1.js')], ['ch4-DEVOLD01.js', 'ch4-PREVREL1.js']);
      build('--dev');                                                  // the lead's test builds before packing
      steps.push({ after: 'dev build', prevRelease: has('ch4-PREVREL1.js'), devLeftover: has('ch4-DEVOLD01.js'), current: ours() });
      build('--release');                                              // tools/pack.sh: the next release
      steps.push({ after: 'release build', prevRelease: has('ch4-PREVREL1.js'), current: ours() });
      build('--dev');
      steps.push({ after: 'dev build after it', prevRelease: has('ch4-PREVREL1.js'), current: ours() });
      build('--release');                                              // a re-pack of the same code is the same release
      steps.push({ after: 'same release packed again', prevRelease: has('ch4-PREVREL1.js'), current: ours() });
      // two newer releases than the planted one: it is older than the last two releases now → pruned
      plant([R('other-2', 'ch9-OTHER2X.js'), R('other-1', 'ch9-OTHER1X.js'), R('prev-release', 'ch4-PREVREL1.js')], ['ch9-OTHER2X.js', 'ch9-OTHER1X.js', 'ch4-PREVREL1.js']);
      build();
      steps.push({ after: 'two newer releases', prevRelease: has('ch4-PREVREL1.js'), newer: has('ch9-OTHER2X.js') && has('ch9-OTHER1X.js'), current: ours() });
      const [s1, s2, s3, s4, s5] = steps;
      const pass = s1.prevRelease && !s1.devLeftover && s2.prevRelease && s3.prevRelease && s4.prevRelease && !s5.prevRelease && s5.newer && steps.every(s => s.current >= 10);
      rec('F2', pass, { steps });
    } catch (e) { rec('F2', false, 'build failed: ' + String(e.stderr || e.message).slice(-400)); }
    fs.rmSync(CH, { recursive: true, force: true }); fs.cpSync(tmp, CH, { recursive: true }); fs.rmSync(tmp, { recursive: true, force: true });
    build();                                                           // a normal production build on the real release log
  } else if (!A.includes('--nobuild')) build();

  // ------------------------------------------------------------------------------------------------ F1 the game with a lost chunk
  const scen = ['F1-blip', 'F1-online', 'F1-continue', 'F1-guard'].filter(want);
  if (scen.length) {
    const { createServer } = await import(path.join(__dirname, 'serve.mjs')); const server = createServer(); await new Promise(r => server.listen(0, r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
    for (const id of scen) {
      let detail;
      try { detail = await scenario(b, base, id); } catch (e) { detail = { error: String(e && e.stack || e).slice(0, 500) }; }
      const pass = !detail.error && detail.everFatal === false && detail.prompts.length >= 1 && detail.running && detail.pageErrors.length === 0 &&
        detail.prompts.some(p => p.code) && detail.prompts.filter(p => p.code).every(p => p.ok) && detail.reloads <= 1 + (id === 'F1-guard' ? 1 : 0) &&
        (id !== 'F1-guard' || (detail.reloads === 2 && detail.heldWithoutReload)) && detail.reloadFlagAtEnd === null;
      rec(id, pass, detail);
    }
    await b.close(); server.close();
  }
  console.log(JSON.stringify({ items }));
  process.exit(Object.values(items).every(v => v.pass) ? 0 : 1);
})();

const UI = { fail: 'تعذّر تحميل بعض الشخصيات. تحقّق من الاتصال ثم أعد المحاولة.', retry: 'أعد المحاولة', skip: 'تابع بشخصيات بديلة' };

async function scenario(b, base, id) {
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'ar-SA',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  const save = { v: 2, id: 'acc', chapter: 4, beat: null, flags: { ration: 'child', gaveWater: false, jambiya: true }, cp: null, stats: { playSeconds: 0, retries: 0 }, done: false, finished: false, unlocked: 6, settings: {} };
  if (id === 'F1-continue') await ctx.addInitScript(s => { if (!sessionStorage.getItem('acc.seeded')) { sessionStorage.setItem('acc.seeded', '1'); localStorage.setItem('hs1899.save.v1', s); } }, JSON.stringify(save));
  const p = await ctx.newPage();
  const out = { prompts: [], reloads: 0, everFatal: false, pageErrors: [], chunk: [], running: false, steps: [] };
  const chunkRe = id === 'F1-continue' ? /\/chunks\/ch4-[A-Z0-9]+\.js/ : /\/chunks\/ch0-[A-Z0-9]+\.js/;
  let loads = 0, failMode = id === 'F1-guard' ? 'always' : id === 'F1-continue' ? 'untilOnline' : 'once', failed = 0;
  // (p4_stable PF-01: the title now prefetches the saved chapter — code too — so F1-continue keeps ch4's chunk failing from the page
  // load until the connection is back: the scenario stays «assets AND code fail», whatever the prefetch managed before going offline)
  p.on('load', () => { loads++; });                                       // full page loads (a history.pushState is not one)
  p.on('pageerror', e => out.pageErrors.push(String(e && e.message || e).slice(0, 200)));
  p.on('response', r => { if (chunkRe.test(r.url())) out.chunk.push(r.status()); });
  await ctx.route(chunkRe, route => {
    if (failMode === 'always') { failed++; return route.fulfill({ status: 404, body: 'not found' }); }
    if (failMode === 'untilOnline') { failed++; return route.abort('internetdisconnected'); }
    if (failMode === 'once' && failed === 0) { failed++; return route.abort('internetdisconnected'); }
    return route.continue();
  });
  const st = () => p.evaluate(() => {
    const vis = el => !!el && !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none';
    const ld = document.querySelector('#ui div.loading') || document.querySelector('div.loading'), prob = ld && ld.querySelector('.prob');
    const btns = vis(prob) ? [...prob.querySelectorAll('button')].map(x => x.textContent) : [];
    let flag = null; try { flag = sessionStorage.getItem('hs1899.codeReload'); } catch (e) { flag = 'err'; }
    return { fatal: vis(document.getElementById('hs-fatal')), loading: vis(ld), prob: vis(prob), text: vis(prob) ? prob.querySelector('.wis').textContent : null, btns,
      menu: !!document.querySelector('.menu.on'), start: [...document.querySelectorAll('.menu.on button')].map(x => x.textContent), flag };
  }).catch(() => null);
  const tapText = async re => {
    const box = await p.evaluate(src => { const r = new RegExp(src); const el = [...document.querySelectorAll('.menu.on button, div.loading .prob button')].find(x => r.test(x.textContent)); if (!el) return null; const q = el.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }, re.source).catch(() => null);
    if (box) await p.touchscreen.tap(box.x, box.y);
    return !!box;
  };
  /** poll until pred(state) (or the fatal screen), up to `sec` */
  const until = async (pred, sec) => {
    const t0 = Date.now();
    while (Date.now() - t0 < sec * 1000) { const s = await st(); if (s) { if (s.fatal) out.everFatal = true; if (s.fatal || pred(s)) return s; } await sleep(250); }
    return await st();
  };
  const titleUp = s => s.menu && s.start.some(t => /الرحلة/.test(t));
  const notePrompt = s => { const code = s.btns.length === 1; out.prompts.push({ code, text: s.text, btns: s.btns, ok: s.text === UI.fail && (code ? s.btns[0] === UI.retry : s.btns.length === 2) }); };
  const startJourney = async () => (await tapText(/أكمل الرحلة/)) || (await tapText(/ابدأ الرحلة/));
  /** the chapter runs: its chunk arrived (200) and the loading screen / menus / prompt are gone, still so 2.5 s later */
  const running = async () => { const s = await until(x => out.chunk.includes(200) && !x.loading && !x.menu && !x.prob, 150); if (!s || s.fatal || !out.chunk.includes(200) || s.loading || s.menu) return false; await sleep(2500); const s2 = await st(); if (s2 && s2.fatal) out.everFatal = true; return !!s2 && !s2.fatal && !s2.loading && !s2.prob && !s2.menu; };
  /** after a retry: the one reload (→ the title → start again) or the chapter recovered in place */
  const recover = async () => {
    const l0 = loads, t0 = Date.now();
    while (Date.now() - t0 < 150000) {
      if (loads > l0) { await until(titleUp, 90); out.steps.push('title after reload'); await startJourney(); break; }
      const x = await st(); if (x && x.fatal) { out.everFatal = true; break; }
      if (x && out.chunk.includes(200) && !x.loading && !x.menu && !x.prob) break;
      await sleep(250);
    }
    return running();
  };

  await p.goto(base + '/', { waitUntil: 'load' });
  let s = await until(titleUp, 90); out.steps.push('title:' + !!(s && titleUp(s)));
  if (id === 'F1-continue') await ctx.setOffline(true);
  await startJourney();
  // the first prompt (asset prompt when offline, else the code prompt)
  s = await until(x => x.prob, 150); if (!s || !s.prob) { out.steps.push('no prompt'); return finish(); }
  notePrompt(s);
  if (id === 'F1-continue') {
    await ctx.setOffline(false); failMode = 'none';                    // the connection is back: 'online' retries the assets by itself
    out.steps.push('online');
    await sleep(3000); const s1 = await st();                          // (an emulation that sends no 'online' event: send it)
    if (s1 && s1.prob && s1.btns.length === 2) { await p.evaluate(() => window.dispatchEvent(new Event('online'))); out.steps.push('online event sent'); }
    s = await until(x => x.prob && x.btns.length === 1, 120);          // the code: Chromium keeps the failed module → its prompt
    if (s && s.prob) { notePrompt(s); await tapText(/أعد المحاولة/); out.steps.push('retry'); }
  } else if (id === 'F1-online') {
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); out.steps.push('online');
  } else { await tapText(/أعد المحاولة/); out.steps.push('retry'); }
  if (id === 'F1-guard') {
    // the retry fails again → the one reload → the title → start → the prompt → retry → no second reload: the prompt stays
    const t0 = Date.now(); while (loads < 2 && Date.now() - t0 < 60000) await sleep(250);
    s = await until(titleUp, 90); out.steps.push('reloaded:' + (loads >= 2));
    await startJourney();
    s = await until(x => x.prob, 150); if (s && s.prob) notePrompt(s);
    await tapText(/أعد المحاولة/); out.steps.push('retry2');
    await sleep(6000);
    s = await st(); out.heldWithoutReload = loads === 2 && !!s && s.prob && !s.fatal; out.flagWhileHeld = s && s.flag;
    // the chunk is served again (the release is back / a fresh deploy) and the connection returns: re-armed, recovered
    failMode = 'none';
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); out.steps.push('online');
  }
  out.running = await recover();                                     // in place, or after the one reload (title → start again)
  return finish();

  async function finish() {
    const s2 = await st();
    out.reloads = Math.max(0, loads - 1); out.reloadFlagAtEnd = s2 ? s2.flag : 'n/a'; out.final = s2;
    await ctx.close();
    return out;
  }
}
