#!/usr/bin/env node
/**
 * Acceptance checks of build group "p2_opening" — the cold open and chapter 1 «الوضحا» (brief P2-OPENING, items O-01 … O-08).
 *   node tools/accept_opening.cjs [--only O-01,O-03] [--nobuild] [--keep]
 * 1. builds the dev harness (and a private tagged one for the playtest driver) unless --nobuild;
 * 2. runs the in-page checks (harness/accept_opening.js: O-01, O-02, O-04, O-05, O-06, O-07, O-09, O-10 and the story-order part of O-08);
 * 3. runs the human-like playtest driver on chapter 1 in the `player` and `impatient` styles (no screenshots) and measures the
 *    longest stretch without an event with tools/deadtime.cjs (O-03 ≤ 90 s) and the chapter's length with the player style
 *    (O-08: 3–9 min — the lead accepted a dense ≈ 3.5 min chapter 1 on 2026-11-20: excitement beats length; the dead-time rule
 *    of O-03 stays).
 * Prints { items: { id: { pass, detail } } } and exits 0 only when every item passes.
 */
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const GAME = path.resolve(__dirname, '..');
const A = process.argv.slice(2), arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const only = arg('only', null), want = id => !only || only.split(',').includes(id);
const node = (args, timeout) => execFileSync(process.execPath, args, { cwd: GAME, encoding: 'utf8', timeout, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const items = {};
const rec = (id, pass, detail) => { items[id] = { pass: !!pass, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) }; };
const TAG = 'opening';

if (!A.includes('--nobuild')) {
  node(['tools/build.mjs', '--dev', '--harness'], 300000);
  if (want('O-03') || want('O-08')) node(['tools/build.mjs', '--dev', '--tag', TAG], 300000);
}

// ---- in-page items
const inpage = ['O-01', 'O-02', 'O-04', 'O-05', 'O-06', 'O-07', 'O-08', 'O-09', 'O-10'].filter(want);
let inO8 = null;
if (inpage.length) {
  let out = '';
  try {
    out = node(['tools/shot.cjs', `/harness/harness.html?m=accept_opening&test=1&only=${inpage.join(',')}`, '--quiet',
      '--until', 'window.__harness && (window.__harness.ready || window.__harness.error)', '--print', 'window.__harness.error || await window.__harness.api.run()'], 1800000);
  } catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); }
  const line = out.split('\n').reverse().find(l => l.startsWith('[print]'));
  let res = null; try { res = JSON.parse(line.slice(8)); if (typeof res === 'string') res = JSON.parse(res); } catch { res = null; }
  if (!res || !res.items) for (const id of inpage) rec(id, false, 'in-page run failed: ' + out.slice(-400));
  else for (const id of Object.keys(res.items)) { if (id === 'O-08') inO8 = res.items[id]; else items[id] = res.items[id]; }
}

// ---- driver items: ch1 played like a person (player / impatient), dead time and length
const driver = path.join(GAME, '.cache/playtest/driver.cjs');
const runs = {};
if ((want('O-03') || want('O-08')) && fs.existsSync(driver)) {
  for (const style of want('O-03') ? ['player', 'impatient'] : ['player']) {
    const out = path.join(GAME, `.cache/playtest/runs/accept-${style}`);
    try {
      node([driver, '--tag', TAG, '--chapter', '1', '--out', out, '--style', style, '--noshots', '--maxSec', '900'], 2400000);
      const dt = JSON.parse(node(['tools/deadtime.cjs', out, '--chapter', '1', '--json'], 60000));
      const c = dt.runs[0].chapters['1'];
      const log = JSON.parse(fs.readFileSync(path.join(out, 'log.json'), 'utf8'));
      runs[style] = { minutes: +(c.duration / 60).toFixed(2), events: c.events, longest: c.longest, ended: !!(log.final && log.final.ended), anomalies: log.anomalies.length, errors: log.errors.length };
    } catch (e) { runs[style] = { error: String(e.message || e).slice(0, 300) }; }
  }
}
if (want('O-03')) {
  const ok = ['player', 'impatient'].every(s => runs[s] && !runs[s].error && runs[s].ended && runs[s].longest && runs[s].longest.gap <= 90);
  rec('O-03', ok, fs.existsSync(driver) ? runs : 'no playtest driver at .cache/playtest/driver.cjs');
}
if (want('O-08')) {
  const p = runs.player, len = p && !p.error ? p.minutes : null;
  const ok = !!(inO8 && inO8.pass) && len !== null && len >= 3 && len <= 9;
  rec('O-08', ok, { storyOrder: inO8 ? JSON.parse(inO8.detail) : null, storyOrderPass: !!(inO8 && inO8.pass), ch1MinutesPlayerDriver: len, target: '3–9 min (lead, 2026-11-20)' });
}

const all = Object.values(items).every(i => i.pass);
console.log(JSON.stringify({ items }));
process.exit(all ? 0 : 1);
