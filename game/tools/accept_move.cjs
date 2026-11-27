#!/usr/bin/env node
/**
 * Acceptance run for group p4_move (movement, run and the camel: study §4.1, tests T1–T9 + T12). Needs a dev harness build:
 *   node tools/build.mjs --dev --harness && node tools/accept_move.cjs [--only T1,T4] [--ab steer:cam,…]
 * Runs the in-page checks of harness/accept_move.js (see its header for every item and threshold) on a phone-sized page
 * (844 × 390, touch) and prints ONE JSON line { items } — exit 0 only if every item passes.
 *   --strips [dir] [--label after]   frame strips for the owner instead: the camel walk / pace / gallop free and ridden, the turn,
 *                                    the kneel and the rise, side and 3/4 views (+ rear for the ridden pace) → <dir>/<label>_<kind>_<view>.png
 *                                    and <dir>/<label>_contact.png (default dir: <ws>/shots/p4_move). --kinds fwalk,rpace / --views side limit them.
 * One heavy browser job: run it alone (generous timeouts; the 10-minute T12 driver takes a few minutes of wall time).
 */
const path = require('path'); const fs = require('fs');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }
const GAME = path.resolve(__dirname, '..');
const A = process.argv.slice(2);
const arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 && A[i + 1] && !A[i + 1].startsWith('--') ? A[i + 1] : d; };
const flag = k => A.includes('--' + k);

(async () => {
  const { createServer } = await import(path.join(__dirname, 'serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ready = 'window.__harness && (window.__harness.ready || window.__harness.error)';
  const ab = arg('ab', '') ? '&ab=' + encodeURIComponent(arg('ab', '')) : '';
  let code = 0;
  try {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, deviceScaleFactor: 1 });
    if (flag('strips')) {
      const dir = path.resolve(arg('strips', path.resolve(GAME, '../shots/p4_move'))), label = arg('label', 'after');
      fs.mkdirSync(dir, { recursive: true });
      const kinds = arg('kinds', 'fwalk,fpace,fgallop,rwalk,rpace,rgallop,turn,kneel,rise').split(',');
      const files = [];
      for (const kind of kinds) {
        for (const view of (arg('views', '') ? arg('views', '').split(',') : kind === 'rpace' ? ['side', '34', 'rear'] : kind === 'turn' ? ['34'] : ['side', '34'])) {
          const page = await ctx.newPage(); const errs = [];
          page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
          await page.goto(`${base}/harness/harness.html?m=accept_move&test=1&q=${arg('q', 'high')}&strip=${kind}&view=${view}${ab}`);
          await page.waitForFunction(ready, null, { timeout: 180000 });
          const r = await page.evaluate(`window.__harness.error ? { error: window.__harness.error } : window.__harness.api.run()`);
          if (r.error || !r.png) { console.error(kind, view, r.error || 'no image', errs.join(' | ')); code = 1; await page.close(); continue; }
          const f = path.join(dir, `${label}_${kind}_${view}.png`);
          fs.writeFileSync(f, Buffer.from(r.png.split(',')[1], 'base64')); files.push(f);
          process.stderr.write(`  ${path.basename(f)}${errs.length ? ' errors: ' + errs.join(' | ') : ''}\n`);
          await page.close();
        }
      }
      try {                                                                 // contact sheet: every strip scaled to 1/3, stacked
        const sharp = require(path.join(GAME, 'node_modules/sharp'));
        const tiles = await Promise.all(files.map(f => sharp(f).resize(840).png().toBuffer()));
        const metas = await Promise.all(tiles.map(t => sharp(t).metadata()));
        const H = metas.reduce((a, m) => a + m.height, 0);
        let y = 0; const comp = tiles.map((t, i) => { const c = { input: t, left: 0, top: y }; y += metas[i].height; return c; });
        await sharp({ create: { width: 840, height: H, channels: 3, background: '#ffffff' } }).composite(comp).png().toFile(path.join(dir, `${label}_contact.png`));
        console.log(JSON.stringify({ strips: files.map(f => path.basename(f)), contact: `${label}_contact.png`, dir }));
      } catch (e) { console.log(JSON.stringify({ strips: files.map(f => path.basename(f)), contactError: String(e).slice(0, 200), dir })); }
    } else {
      const page = await ctx.newPage(); const errors = [];
      page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
      const only = arg('only', '') ? '&only=' + arg('only', '') : '';
      await page.goto(`${base}/harness/harness.html?m=accept_move&test=1&q=medium${only}${ab}`);
      await page.waitForFunction(ready, null, { timeout: 180000 });
      page.setDefaultTimeout(0);
      const r = await page.evaluate('window.__harness.error ? { error: window.__harness.error } : window.__harness.api.run()');
      const items = r.error ? { harness: { pass: false, detail: r.error.slice(0, 300) } } : r.items;
      if (r.errors && r.errors.length) items.errors = { pass: false, detail: r.errors.join(' | ').slice(0, 400) };
      if (errors.length) items.pageerrors = { pass: false, detail: errors.join(' | ').slice(0, 400) };
      console.log(JSON.stringify({ items }));
      code = Object.values(items).length && Object.values(items).every(i => i.pass) ? 0 : 1;
    }
  } catch (e) { console.log(JSON.stringify({ items: { tool: { pass: false, detail: String(e).slice(0, 300) } } })); code = 1; }
  finally { await browser.close(); server.close(); }
  process.exit(code);
})();
