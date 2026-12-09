#!/usr/bin/env node
/**
 * PF-06 — automatic budget gate (p4_base). Exit 0 = every check passes, 1 = a budget is broken, 2 = the gate itself failed.
 *   node tools/gate_budget.cjs                 static checks on app/public + every worst moment (scene results are cached in
 *                                              .cache/gate/scenes.json, keyed by a hash of src/, the gate files and the assets)
 *   node tools/gate_budget.cjs --static        static checks only (boot JS gzip, release build)          --pub <dir>  other public dir
 *   node tools/gate_budget.cjs --scenes        worst moments only      --only c5_signal,r_wave3      --fresh  ignore the cache
 *   node tools/gate_budget.cjs --release       also require that the newest build is a --release build (tools/pack.sh)
 *   node tools/gate_budget.cjs --release --browser webkit    same scene samples and limits in Playwright WebKit;
 *                                              uses .cache/gate-webkit. Install with `npx playwright install webkit`.
 *                                              HS_WEBKIT_EXECUTABLE optionally selects a matching Playwright WebKit launcher.
 *   node tools/gate_budget.cjs --selftest      T30: deliberately broken cases — a dev bundle, an oversize boot, and one scene with
 *                                              each overload — must each fail exactly their limit (exit 0 when they all do); S1-WORLD:
 *                                              a world entry over its cap, a missing world entry, a world bundle of another build, a
 *                                              story boot over its line (under the hard cap) — each fails exactly its own entry
 *                                              (--selftest --static: the static cases only)
 * Static (fast), per entry (ENTRIES — story index.html → game.js, world world.html → world.js, survival.html → azwah.js): each boot
 *   closure (the bundle + its static imports) gzip-9 within its own cap — the story ≤ its line 335,000 B and ≤ its base 334,770 B +
 *   1,024 B (GDD-P1 method 7), the world and Azwah ≤ their 335,000 B caps, all ≤ the hard cap 350,000 B —; release
 *   build: no inline source map, minified, the page not stamped "dev" and stamped like the newest chunks/builds.json entry, the bundle
 *   carrying that same stamp (it is in the bundle as __BUILD__: core/assets.js fetches manifest.json?t=<stamp>) — so a bundle from
 *   another build than its page (e.g. one a refused build wrote) fails (review R1) —, every statically imported chunk present, no
 *   eval( / new Function in shipped JS. Items: story `boot-gzip` + `release` (names kept), world `world-boot-gzip` + `world-release`.
 * Scenes (≈ 10 min, one browser, sequential): each worst moment of the study (§2.5/A1 §3) is played in a fresh page of a private
 *   harness build (node tools/build.mjs --dev --tag gate) by harness/gate_budget.js; limits (ARCHITECTURE §11): draw calls ≤ 120,
 *   triangles ≤ 250,000, skinned meshes drawn ≤ 12, live GPU textures ≤ 64 MiB. The study's tighter PF-06 targets are reported
 *   as warnings (draw calls > 100, triangles > 230,000, programs > 32, textures > 48 MiB) and never fail.
 * Output: one JSON line { pass, items: { <check>: { pass, … } } } (tools/verify_checks.sh style) + a short table on stderr.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const GAME = path.resolve(__dirname, '..');
const A = process.argv.slice(2);
const arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const flag = k => A.includes('--' + k);
const PUB = path.resolve(arg('pub', path.join(GAME, '../app/public')));
const BROWSER = arg('browser', 'chromium');
const TAG = BROWSER === 'webkit' ? 'gate-webkit' : 'gate';
const CACHE = path.join(GAME, '.cache', TAG);

const LIMIT = { bootGz: 350000, calls: 120, tris: 250000, skinned: 12, texMB: 64 };
/** S1-WORLD item 7: every entry's boot closure has its own cap (the hard cap above stays for all). `base` + `perRound`: GDD-P1 method 7
 *  (a round adds ≤ 1,024 B over its base unless the lead approves). The world cap is the builder's proposal from measurement (S1:
 *  world 334,565 B, story 334,940 B) — the lead sets it. Item keys: the story keeps its old names. */
const ENTRIES = [
  { id: 'story', page: 'index.html', js: 'game.js', cap: 335000, base: 334770, perRound: 1024, bootKey: 'boot-gzip', relKey: 'release' },
  { id: 'world', page: 'world.html', js: 'world.js', cap: 335000, bootKey: 'world-boot-gzip', relKey: 'world-release' },
  { id: 'azwah', page: 'survival.html', js: 'azwah.js', cap: 335000, bootKey: 'azwah-boot-gzip', relKey: 'azwah-release' },
];
const WARN = { calls: 100, tris: 230000, programs: 32, texMB: 48 };
/** the study's worst moment of each chapter (A1 §3.1; table.py names) */
const MOMENTS = [
  { id: 'c0_rifles', ch: 6, beat: null, sec: 30, label: 'cold open: walk → six rifle aims → both shots' },
  { id: 'c1_ridge', ch: 1, beat: 'c1_ridge', sec: 30, label: 'ch1 ridge wolf' },
  { id: 'c2_storm', ch: 2, beat: 'c2_storm', sec: 30, label: 'ch2 storm' },
  { id: 'c3_wolves', ch: 3, beat: 'c3_wolves', sec: 30, label: 'ch3 wolf night' },
  { id: 'r_wave3', ch: 7, beat: 'r_wadi', wave: 3, sec: 30, label: 'raid wave 3' },
  { id: 'r_duel', ch: 7, beat: 'r_duel', sec: 30, label: 'raid duel' },
  { id: 'c4_collapse', ch: 4, beat: 'c4_collapse', sec: 25, label: 'ch4 collapse' },
  { id: 'c5_signal', ch: 5, beat: 'c5_signal', sec: 25, label: 'ch5 c5_signal (caravan cast + beacon)' },
  // S1-WORLD item 7: the world entry's region — L1 free play at night with the camp and its family, the guest's camel ridden from the camp
  // to the ridge and the gravel flat, the ridge wolves (ch3's pack — proxies, the lent skin, the alpha — ringed on the ridge, as S2/S3
  // will bring them) and a full look round at the end (harness/gate_budget.js world())
  { id: 'w1_free', beat: 'w_free', world: true, sec: 30, label: 'world L1 free play (camp, ridge wolves, camel)' },
  { id: 'w1_night', beat: 'w_night', world: true, sec: 46, label: 'guest arrival, guards and camp' },
  { id: 'w1_ridge', beat: 'w_ridge', world: true, sec: 18, label: 'guest, Wadha and ridge wolf' },
  { id: 'w1_well', beat: 'w_well', world: true, sec: 20, label: 'guest and Wadha at Mani’s well' },
  { id: 'w1_stray', beat: 'w_stray', world: true, sec: 36, label: 'seeded trail and decoy fork' },
  { id: 'w1_catch', beat: 'w_stray', leg: 2, world: true, sec: 30, label: 'last trail and stray camel' },
];

// ------------------------------------------------------------------------------------------------ static checks
const gz = b => zlib.gzipSync(b, { level: 9 }).length;
function staticImports(pub, f) {
  const s = fs.readFileSync(path.join(pub, f), 'utf8'), out = [], re = /(?:import|export)\s*(?:[^"';]*?from\s*)?"\.\/([^"]+)"/g; let m;
  while ((m = re.exec(s))) out.push(path.normalize(path.join(path.dirname(f), m[1])));
  return out;
}
function closure(pub, f, seen = new Set(), missing = []) {
  if (seen.has(f)) return { seen, missing };
  if (!fs.existsSync(path.join(pub, f))) { missing.push(f); return { seen, missing }; }
  seen.add(f); for (const d of staticImports(pub, f)) closure(pub, d, seen, missing);
  return { seen, missing };
}
function checkStatic(pub, { requireRelease = false } = {}) {
  const items = {}, shipped = new Set(fs.existsSync(path.join(pub, 'chunks')) ? fs.readdirSync(path.join(pub, 'chunks')).filter(x => x.endsWith('.js')).map(x => 'chunks/' + x) : []);
  let log = null; try { log = JSON.parse(fs.readFileSync(path.join(pub, 'chunks/builds.json'), 'utf8')); } catch { /* none */ }
  const newest = Array.isArray(log) && log[0];
  for (const E of ENTRIES) {
    if (!fs.existsSync(path.join(pub, E.js))) { items[E.relKey] = { pass: false, problems: [`${E.js} missing`] }; items[E.bootKey] = { pass: false, problems: [`${E.js} missing`] }; continue; }
    const { seen, missing } = closure(pub, E.js); const boot = [...seen];
    const files = boot.map(f => { const b = fs.readFileSync(path.join(pub, f)); return { f, raw: b.length, gz: gz(b) }; });
    const bootGz = files.reduce((a, x) => a + x.gz, 0), bootRaw = files.reduce((a, x) => a + x.raw, 0);
    const limit = Math.min(LIMIT.bootGz, E.cap, E.base ? E.base + E.perRound : Infinity);
    items[E.bootKey] = { pass: bootGz <= limit, bytes: bootGz, limit, cap: E.cap, hardCap: LIMIT.bootGz, ...(E.base ? { base: E.base, overBase: bootGz - E.base } : {}), raw: bootRaw, files: files.map(x => `${x.f} ${x.gz}`) };
    const problems = [];
    for (const f of missing) problems.push(`statically imported chunk missing: ${f}`);
    for (const f of boot) {
      shipped.add(f);
      const s = fs.readFileSync(path.join(pub, f), 'utf8');
      if (/\/\/# sourceMappingURL=data:/.test(s)) problems.push(`${f}: inline source map (dev build)`);
      const modComments = (s.match(/^\/\/ (?:src|node_modules|\.\.)\//gm) || []).length;   // esbuild writes a "// <path>" line per module unless minified
      if (modComments > 0) problems.push(`${f}: not minified (${modComments} module-path comments)`);
    }
    let stamp = null;
    try { const html = fs.readFileSync(path.join(pub, E.page), 'utf8'); const re = new RegExp(E.js.replace('.', '\\.') + '\\?v=([\\w.-]+)'); const m = re.exec(html); stamp = m ? m[1] : null;
      if (!m) problems.push(`${E.page} does not load ${E.js}?v=<stamp>`); else if (stamp === 'dev') problems.push(`${E.page} is stamped "dev" (last build was --dev)`); }
    catch { problems.push(`${E.page} missing`); }
    if (newest && stamp && newest.stamp !== stamp) problems.push(`${E.page} stamp ${stamp} ≠ newest build ${newest.stamp} (stale page or bundle)`);
    const own = stamp && new RegExp(`(^|[^\\w.-])${stamp.replace(/[.-]/g, '\\$&')}(?![\\w.-])`);
    if (stamp && stamp !== 'dev' && !own.test(fs.readFileSync(path.join(pub, E.js), 'utf8'))) problems.push(`${E.js} does not carry the stamp ${stamp} that ${E.page} loads (${E.js} is from another build, e.g. a refused one)`);
    if (requireRelease && !(newest && newest.release)) problems.push('newest build is not a --release build (tools/pack.sh builds with --release)');
    items[E.relKey] = { pass: problems.length === 0, stamp, problems };
  }
  const evals = [];
  for (const f of shipped) { if (!fs.existsSync(path.join(pub, f))) continue; const s = fs.readFileSync(path.join(pub, f), 'utf8'); if (/\beval\(|new Function\b/.test(s)) evals.push(`${f}: eval( / new Function`); }
  if (evals.length) for (const E of ENTRIES) if (items[E.relKey]) { items[E.relKey].problems.push(...evals); items[E.relKey].pass = false; }
  return items;
}

// ------------------------------------------------------------------------------------------------ scenes
const TEX_HOOK = `(() => { const T = window.__gateTex = { live: 0, peak: 0, info: new WeakMap(), bound: {}, unit: 0x84C0 };
  const P = WebGL2RenderingContext.prototype;
  const BPP = { 0x8058: 4, 0x8C43: 4, 0x1908: 4, 0x8051: 3, 0x8C41: 3, 0x1907: 3, 0x822B: 2, 0x8227: 2, 0x8229: 1, 0x1903: 1, 0x1909: 1, 0x190A: 2,
    0x881A: 8, 0x8814: 16, 0x822E: 4, 0x822D: 2, 0x8230: 8, 0x8D62: 2, 0x8C3A: 4, 0x81A5: 2, 0x81A6: 4, 0x88F0: 4, 0x8CAC: 4, 0x8CAD: 8, 0x8D7C: 4 };
  const bpp = f => BPP[f] || 4;
  const tgt = t => (t >= 0x8515 && t <= 0x851A) ? 0x8513 : t;
  const cur = t => T.bound[T.unit + ':' + tgt(t)];
  const set = (tex, total) => { if (!tex) return; const i = T.info.get(tex) || { total: 0, levels: [] }; T.live += total - i.total; i.total = total; T.info.set(tex, i); if (T.live > T.peak) T.peak = T.live; };
  const oA = P.activeTexture; P.activeTexture = function (u) { T.unit = u; return oA.call(this, u); };
  const oB = P.bindTexture; P.bindTexture = function (t, tex) { T.bound[T.unit + ':' + t] = tex; return oB.call(this, t, tex); };
  const lv = (n, w, h, d, f, faces) => { let b = 0; for (let i = 0; i < n; i++) b += Math.max(1, w >> i) * Math.max(1, h >> i) * d * bpp(f); return b * faces; };
  const oS2 = P.texStorage2D; P.texStorage2D = function (t, n, f, w, h) { set(cur(t), lv(n, w, h, 1, f, t === 0x8513 ? 6 : 1)); return oS2.apply(this, arguments); };
  const oS3 = P.texStorage3D; P.texStorage3D = function (t, n, f, w, h, d) { set(cur(t), lv(n, w, h, d, f, 1)); return oS3.apply(this, arguments); };
  const oI2 = P.texImage2D; P.texImage2D = function (t, level, f) { const a = arguments; let w = 0, h = 0;
    if (typeof a[3] === 'number' && typeof a[4] === 'number' && a.length >= 8) { w = a[3]; h = a[4]; } else { const s = a[5] || a[a.length - 1]; w = s && (s.videoWidth || s.naturalWidth || s.width) || 0; h = s && (s.videoHeight || s.naturalHeight || s.height) || 0; }
    const tex = cur(t); if (tex) { const i = T.info.get(tex) || { total: 0, levels: [] }; const k = (t === 0x8513 ? 0 : t) + ':' + level; i.levels[k] = w * h * bpp(f); let tot = 0; for (const x in i.levels) tot += i.levels[x]; T.info.set(tex, i); set(tex, tot); }
    return oI2.apply(this, a); };
  const oD = P.deleteTexture; P.deleteTexture = function (tex) { const i = tex && T.info.get(tex); if (i) { T.live -= i.total; i.total = 0; } return oD.call(this, tex); };
})();`;

function playwright() {
  for (const p of ['playwright', path.join(GAME, 'node_modules/playwright'), '/opt/node-tools/node_modules/playwright']) { try { return require(p); } catch { /* next */ } }
  return require(path.join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright'));
}
function hashInputs() {
  const h = crypto.createHash('sha1'), walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { h.update(path.relative(GAME, p)); h.update(fs.readFileSync(p)); } } };
  walk(path.join(GAME, 'src'));
  for (const f of ['harness/gate_budget.js', 'tools/gate_budget.cjs']) h.update(fs.readFileSync(path.join(GAME, f)));
  const man = path.join(PUB, 'assets/manifest.json'); if (fs.existsSync(man)) h.update(fs.readFileSync(man));
  const md = path.join(PUB, 'assets/models'); if (fs.existsSync(md)) for (const f of fs.readdirSync(md).sort()) h.update(f + fs.statSync(path.join(md, f)).size);
  return h.digest('hex').slice(0, 16);
}
async function runScenes(list, { breaks = null, sec = null } = {}) {
  execFileSync(process.execPath, [path.join(GAME, 'tools/build.mjs'), '--dev', '--tag', TAG], { cwd: GAME, stdio: 'ignore' });
  const pw = playwright();
  const webkit = BROWSER === 'webkit';
  const launch = webkit ? { executablePath: process.env.HS_WEBKIT_EXECUTABLE } :
    { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] };
  const { createServer } = await import(path.join(GAME, 'tools/serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  const out = {};
  try {
    browser = await pw[BROWSER].launch(launch);
    for (const m of list) {
      const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'ar-SA',
        userAgent: webkit ? pw.devices['iPhone 13'].userAgent : 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' });
      if (webkit) await ctx.addInitScript(() => {
        // WPE on Linux accepts emulated touch but can report zero points to the game's stage and input code.
        if (!navigator.maxTouchPoints) Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
      });
      await ctx.addInitScript(TEX_HOOK);
      const page = await ctx.newPage(); const errors = [];
      page.on('pageerror', e => errors.push('pageerror: ' + String(e && e.message || e).slice(0, 300)));
      page.on('console', x => { if (x.type() === 'error') errors.push(x.text().slice(0, 300)); });
      const t0 = Date.now();
      try {
        await page.goto(`${base}/harness-${TAG}/harness.html?m=gate_budget&q=medium`, { waitUntil: 'load' });
        await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 180000 });
        const herr = await page.evaluate(() => window.__harness.error); if (herr) throw new Error(herr);
        const r = await page.evaluate(o => (o.world ? window.__harness.api.world(o) : window.__harness.api.moment(o)), { ch: m.ch, beat: m.beat, leg: m.leg, wave: m.wave || 0, sec: sec || m.sec, every: 1, breaks, world: !!m.world });
        out[m.id] = { ...r, errors: [...(r.errors || []), ...errors].slice(0, 6), wallS: Math.round((Date.now() - t0) / 1000) };
      } catch (e) { out[m.id] = { error: String(e).slice(0, 400), errors, wallS: Math.round((Date.now() - t0) / 1000) }; }
      await ctx.close();
      process.stderr.write(`  scene ${m.id}: ${out[m.id].error ? 'ERROR ' + out[m.id].error.slice(0, 120) : 'done'} (${out[m.id].wallS} s)\n`);
    }
  } finally { await browser?.close(); server.close(); }
  return out;
}
function judge(res) {
  if (!res || res.error) return { pass: false, error: (res && res.error) || 'no result' };
  const M = res.max, v = k => M[k].v, at = k => `${M[k].beat}/${M[k].mode}@${M[k].tick}`;
  const fails = [], warns = [];
  for (const k of ['calls', 'tris', 'skinned', 'texMB']) if (!(v(k) <= LIMIT[k])) fails.push(`${k} ${v(k)} > ${LIMIT[k]} (${at(k)})`);
  for (const k of ['calls', 'tris', 'programs', 'texMB']) if (v(k) > WARN[k]) warns.push(`${k} ${v(k)} > study target ${WARN[k]}`);
  if (res.errors && res.errors.length) fails.push('page errors: ' + res.errors.join(' | ').slice(0, 300));
  return { pass: fails.length === 0, calls: v('calls'), tris: v('tris'), skinned: v('skinned'), texMB: v('texMB'), programs: v('programs'),
    at: { calls: at('calls'), tris: at('tris'), skinned: at('skinned'), texMB: at('texMB') }, fails, warns, beats: res.beats, sim: res.sim, loadTexMB: res.load && res.load.texMB };
}

// ------------------------------------------------------------------------------------------------ T30 self-test
async function selftest() {
  const items = {}, tmp = path.join(CACHE, 'selftest'); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  // (a) a dev bundle (what the study found in the main tree): built with build.mjs's dev settings into a scratch public dir
  const devPub = path.join(tmp, 'devpub'); fs.mkdirSync(devPub, { recursive: true });
  const esbuild = require(path.join(GAME, 'node_modules/esbuild'));
  await esbuild.build({ bundle: true, format: 'esm', target: ['es2020', 'safari15'], define: { __DEV__: 'true', __BUILD__: '"dev"', __SPLIT__: 'true' },
    loader: { '.glsl': 'text', '.css': 'css', '.woff2': 'file' }, external: ['/fonts/*', 'fonts/*'], minify: false, sourcemap: 'inline', legalComments: 'none',
    splitting: true, chunkNames: 'chunks/[name]-[hash]', entryPoints: { game: path.join(GAME, 'src/main.js') }, outdir: devPub, logLevel: 'error' });
  fs.writeFileSync(path.join(devPub, 'index.html'), fs.readFileSync(path.join(PUB, 'index.html'), 'utf8').replace(/(game\.(?:js|css))\?v=[\w.-]*/g, '$1?v=dev'));
  const a = checkStatic(devPub);
  items['T30.dev-bundle'] = { pass: a.release.pass === false, expect: 'release fails', got: a.release.problems.slice(0, 4), bootGz: a['boot-gzip'].bytes };
  // (b) today's release build with 120 KB of incompressible data appended to game.js → boot gzip over 350,000 B
  const bigPub = path.join(tmp, 'bigpub'); fs.cpSync(PUB, bigPub, { recursive: true, filter: s => !s.includes(`${path.sep}assets`) });
  fs.appendFileSync(path.join(bigPub, 'game.js'), '\n/*' + crypto.randomBytes(90000).toString('base64') + '*/');
  const b = checkStatic(bigPub);
  items['T30.boot-oversize'] = { pass: b['boot-gzip'].pass === false, expect: 'boot-gzip fails', got: b['boot-gzip'].bytes };
  // (d) review R1: a game.js from another build than index.html (what a refused production build used to leave) → release fails
  const mixPub = path.join(tmp, 'mixpub'); fs.cpSync(PUB, mixPub, { recursive: true, filter: s => !s.includes(`${path.sep}assets`) });
  const st = (/game\.js\?v=([\w.-]+)/.exec(fs.readFileSync(path.join(mixPub, 'index.html'), 'utf8')) || [])[1] || '';
  const gj = path.join(mixPub, 'game.js'); fs.writeFileSync(gj, fs.readFileSync(gj, 'utf8').split(st).join('0.0.0-otherbuild'));
  const d = checkStatic(mixPub);
  items['T30.mixed-build'] = { pass: !!st && st !== 'dev' && d.release.pass === false && d.release.problems.some(x => x.startsWith('game.js does not carry')), expect: 'release fails (game.js ≠ the page\'s build)', got: d.release.problems.slice(0, 3) };
  // (e) S1-WORLD: each entry against its own cap — a broken world entry fails the world items only, the story stays green; the story
  // over its line (but under the hard cap) fails boot-gzip only
  const copyPub = n => { const d = path.join(tmp, n); fs.cpSync(PUB, d, { recursive: true, filter: x => !x.includes(`${path.sep}assets`) }); return d; };
  const only = (r, keys) => Object.keys(r).filter(k => !r[k].pass).sort().join(',') === keys.slice().sort().join(',');
  { const d = copyPub('worldbig');
    const remaining = ENTRIES[1].cap - checkStatic(d)['world-boot-gzip'].bytes;
    fs.appendFileSync(path.join(d, 'world.js'), '\n/*' + crypto.randomBytes(Math.max(0, remaining) + 1024).toString('base64') + '*/');
    const r = checkStatic(d); items['T30.world-oversize'] = { pass: only(r, ['world-boot-gzip']), expect: 'only world-boot-gzip fails', got: { world: r['world-boot-gzip'].bytes, story: r['boot-gzip'].bytes, failing: Object.keys(r).filter(k => !r[k].pass) } }; }
  { const d = copyPub('worldgone'); fs.rmSync(path.join(d, 'world.js'));
    const r = checkStatic(d); items['T30.world-missing'] = { pass: only(r, ['world-boot-gzip', 'world-release']), expect: 'only the world items fail', got: Object.keys(r).filter(k => !r[k].pass) }; }
  { const d = copyPub('worldmix'); const st2 = (/world\.js\?v=([\w.-]+)/.exec(fs.readFileSync(path.join(d, 'world.html'), 'utf8')) || [])[1] || '';
    const wj = path.join(d, 'world.js'); fs.writeFileSync(wj, fs.readFileSync(wj, 'utf8').split(st2).join('0.0.0-otherbuild'));
    const r = checkStatic(d); items['T30.world-mixed'] = { pass: !!st2 && st2 !== 'dev' && only(r, ['world-release']) && r['world-release'].problems.some(x => x.startsWith('world.js does not carry')), expect: 'only world-release fails (world.js ≠ its page\'s build)', got: r['world-release'].problems.slice(0, 2) }; }
  { const d = copyPub('storyline'); const before = checkStatic(d)['boot-gzip'].bytes, need = ENTRIES[0].cap - before + 400;
    if (need > 0) fs.appendFileSync(path.join(d, 'game.js'), '\n/*' + crypto.randomBytes(Math.ceil(need)).toString('base64') + '*/');
    const r = checkStatic(d), b2 = r['boot-gzip'].bytes;
    items['T30.story-line'] = { pass: only(r, ['boot-gzip']) && b2 > ENTRIES[0].cap && b2 < LIMIT.bootGz, expect: `only boot-gzip fails, between the line ${ENTRIES[0].cap} and the hard cap ${LIMIT.bootGz}`, got: b2 }; }
  // The new slice has an independent cap and build stamp; failures cannot hide
  // behind passing story/world closures or change either established limit.
  { const d = copyPub('azwahbig'), E = ENTRIES[2];
    const remaining = E.cap - checkStatic(d)[E.bootKey].bytes;
    fs.appendFileSync(path.join(d, E.js), '\n/*' + crypto.randomBytes(Math.max(0, remaining) + 1024).toString('base64') + '*/');
    const r = checkStatic(d); items['T30.azwah-oversize'] = { pass: only(r, [E.bootKey]), expect: 'only azwah-boot-gzip fails', got: r[E.bootKey].bytes }; }
  { const d = copyPub('azwahgone'), E = ENTRIES[2]; fs.rmSync(path.join(d, E.js));
    const r = checkStatic(d); items['T30.azwah-missing'] = { pass: only(r, [E.bootKey, E.relKey]), expect: 'only the Azwah items fail', got: Object.keys(r).filter(k => !r[k].pass) }; }
  { const d = copyPub('azwahmix'), E = ENTRIES[2];
    const stamp = (/azwah\.js\?v=([\w.-]+)/.exec(fs.readFileSync(path.join(d, E.page), 'utf8')) || [])[1] || '';
    const file = path.join(d, E.js); fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split(stamp).join('0.0.0-otherbuild'));
    const r = checkStatic(d); items['T30.azwah-mixed'] = { pass: !!stamp && stamp !== 'dev' && only(r, [E.relKey]) && r[E.relKey].problems.some(x => x.startsWith(E.js + ' does not carry')), expect: 'only azwah-release fails', got: r[E.relKey].problems.slice(0, 2) }; }
  if (flag('static')) { fs.rmSync(tmp, { recursive: true, force: true }); return items; }
  // (c) one real moment with each overload in its own phase: exactly that limit must fail
  const res = await runScenes([MOMENTS.find(m => m.id === 'c2_storm')], { breaks: ['calls', 'tris', 'skinned', 'tex'], sec: 1.5 });
  const r = res.c2_storm;
  for (const k of ['calls', 'tris', 'skinned', 'tex']) {
    const key = k === 'tex' ? 'texMB' : k, j = r && r.phases ? judge({ ...r.phases[k], errors: r.errors }) : { pass: true, error: r && r.error };
    const failedKeys = (j.fails || []).map(f => f.split(' ')[0]);
    items['T30.scene-' + k] = { pass: !j.pass && failedKeys.length === 1 && failedKeys[0] === key, expect: `only ${key} fails`, got: j.fails || j.error, values: j.error ? null : { calls: j.calls, tris: j.tris, skinned: j.skinned, texMB: j.texMB } };
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  return items;
}

// ------------------------------------------------------------------------------------------------ main
(async () => {
  if (BROWSER !== 'chromium' && BROWSER !== 'webkit') throw new Error('--browser must be chromium or webkit');
  const items = {};
  if (flag('selftest')) {
    Object.assign(items, await selftest());
  } else {
    if (!flag('scenes')) Object.assign(items, checkStatic(PUB, { requireRelease: flag('release') }));
    if (!flag('static')) {
      const only = arg('only', null), list = only ? MOMENTS.filter(m => only.split(',').includes(m.id)) : MOMENTS;
      const key = hashInputs(); let cached = null;
      try { cached = JSON.parse(fs.readFileSync(path.join(CACHE, 'scenes.json'), 'utf8')); } catch { /* none */ }
      const useCache = cached && cached.key === key && !flag('fresh');
      const todo = list.filter(m => !(useCache && cached.results[m.id] && !cached.results[m.id].error));
      if (useCache && todo.length < list.length) process.stderr.write(`  scenes: ${list.length - todo.length} cached (${cached.at}, inputs ${key})\n`);
      const fresh = todo.length ? await runScenes(todo) : {};
      const results = { ...(useCache ? cached.results : {}), ...fresh };
      fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(path.join(CACHE, 'scenes.json'), JSON.stringify({ key, at: new Date().toISOString(), results }, null, 1));
      for (const m of list) items[m.id] = { label: m.label, ...judge(results[m.id]) };
    }
  }
  const pass = Object.values(items).every(i => i.pass);
  for (const [k, v] of Object.entries(items)) {
    const d = v.bytes !== undefined ? `${v.bytes} B gzip-9 (limit ${v.limit})` : v.calls !== undefined ? `calls ${v.calls} · tris ${v.tris} · skinned ${v.skinned} · tex ${v.texMB} MiB · programs ${v.programs}${v.warns && v.warns.length ? ' · WARN ' + v.warns.join(', ') : ''}` : JSON.stringify(v.problems || v.got || v.error || '');
    process.stderr.write(`  ${v.pass ? 'PASS' : 'FAIL'}  ${k.padEnd(18)} ${d}${v.fails && v.fails.length ? '  ← ' + v.fails.join('; ') : ''}\n`);
  }
  console.log(JSON.stringify({ gate: 'budget', ...(flag('static') ? {} : { browser: BROWSER }), pass, items }));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error('gate_budget error', e); process.exit(2); });
