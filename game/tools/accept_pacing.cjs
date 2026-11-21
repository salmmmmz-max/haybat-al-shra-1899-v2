#!/usr/bin/env node
/**
 * Acceptance checks of build group "p2_pacing" — no dead stretch, stakes you feel (brief P2-PACING, items T-01 … T-10).
 *   node tools/accept_pacing.cjs [--only T-01,T-05] [--nobuild] [--runs <dir>]
 * 1. builds the dev harness and a private tagged one for the playtest driver (unless --nobuild);
 * 2. runs the in-page checks (harness/accept_pacing.js: T-05 … T-10, quality medium);
 * 3. runs the human-like playtest driver on chapters 2, 3, 4, 5 in the `player` and `impatient` styles (no screenshots; choices:
 *    player {ration child, give, words a}, impatient {ration self, refuse}) and measures the longest stretch without an event with
 *    tools/deadtime.cjs: T-01 … T-04 ≤ 90 s each, against the numbers measured on the merge base before this group's work;
 *    the driver parts of T-06 (ch2 / ch4 road events: every gap between them ≤ 60 s, the player's pace) and T-10 (C2-14 the march,
 *    C4-09 no goal-less stretch after the fall, and the dead-time ids).
 *    --runs <dir>: measure existing driver runs (<dir>/ch<n>-<style>) instead of playing them again.
 * p2_fix2: the in-page items F3 … F8 (the review's confirmed findings, harness/accept_pacing.js) run with them (F3 first); F1/F2
 * (the chapter chunks) are tools/accept_chunks.cjs on the production build.
 * Prints { items: { id: { pass, detail } } } and exits 0 only when every item passes.
 */
const path = require('path'), fs = require('fs'), { execFileSync } = require('child_process');
const GAME = path.resolve(__dirname, '..');
const A = process.argv.slice(2), arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const only = arg('only', null), want = id => !only || only.split(',').includes(id);
const node = (args, timeout) => execFileSync(process.execPath, args, { cwd: GAME, encoding: 'utf8', timeout, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const items = {};
const rec = (id, pass, detail) => { items[id] = { pass: !!pass, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) }; };
const TAG = 'pacing';
/** measured on the merge base (2777a53 + docs) with the same driver, styles and choices, before this group's work (NOTES.md) */
const BEFORE = { 2: { player: 146.2, impatient: 139.2 }, 3: { player: 82.0, impatient: 48.2 }, 4: { player: 175.2, impatient: 151.8 }, 5: { player: 156.3, impatient: 96.7 } };
const CH = { 'T-01': 2, 'T-02': 3, 'T-03': 4, 'T-04': 5 };
const CHOICES = { player: '{"c2_ration":"child","c4_stranger":"give","c5_words.r1":"a"}', impatient: '{"c2_ration":"self","c4_stranger":"refuse"}' };
const drvItems = ['T-01', 'T-02', 'T-03', 'T-04', 'T-06', 'T-10'];
const needDriver = drvItems.some(want);

if (!A.includes('--nobuild')) {
  node(['tools/build.mjs', '--dev', '--harness'], 300000);
  if (needDriver && !arg('runs')) node(['tools/build.mjs', '--dev', '--tag', TAG], 300000);
}

// ---- in-page items
const inpage = ['F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'T-05', 'T-06', 'T-07', 'T-08', 'T-09', 'T-10'].filter(want);   // F3 first (p2_fix2: a page that never loaded the jambiya)
const inp = {};
if (inpage.length) {
  let out = '';
  try {
    out = node(['tools/shot.cjs', `/harness/harness.html?m=accept_pacing&test=1&q=medium&only=${inpage.join(',')}`, '--quiet',
      '--until', 'window.__harness && (window.__harness.ready || window.__harness.error)', '--print', 'window.__harness.error || await window.__harness.api.run()'], 3600000);
  } catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); }
  const line = out.split('\n').reverse().find(l => l.startsWith('[print]'));
  let res = null; try { res = JSON.parse(line.slice(8)); if (typeof res === 'string') res = JSON.parse(res); } catch { res = null; }
  if (!res || !res.items) for (const id of inpage) inp[id] = { pass: false, detail: 'in-page run failed: ' + out.slice(-400) };
  else Object.assign(inp, res.items);
}

// ---- driver runs (chapters 2–5 × player / impatient)
const driver = path.join(GAME, '.cache/playtest/driver.cjs');
const root = arg('runs') ? path.resolve(arg('runs')) : path.join(GAME, '.cache/playtest/runs/pacing');
const runs = {};
if (needDriver) {
  for (const ch of [2, 3, 4, 5]) for (const style of ['player', 'impatient']) {
    const out = path.join(root, `ch${ch}-${style}`);
    try {
      if (!arg('runs')) node([driver, '--tag', TAG, '--chapter', String(ch), '--out', out, '--style', style, '--choices', CHOICES[style], '--noshots', '--maxSec', '900'], 2400000);
      const dt = JSON.parse(node(['tools/deadtime.cjs', out, '--chapter', String(ch), '--json'], 60000));
      const c = dt.runs[0].chapters[String(ch)];
      const log = JSON.parse(fs.readFileSync(path.join(out, 'log.json'), 'utf8'));
      runs[`${ch}-${style}`] = { minutes: +(c.duration / 60).toFixed(2), events: c.events, longest: c.longest, ended: !!(log.final && log.final.ended), anomalies: log.anomalies, errors: log.errors.length, log };
    } catch (e) { runs[`${ch}-${style}`] = { error: String(e.message || e).slice(0, 300) }; }
  }
}
const brief = r => (r && !r.error ? { longest: r.longest && r.longest.gap, where: r.longest && `${r.longest.beat} (${r.longest.after} → ${r.longest.before})`, minutes: r.minutes, events: r.events, ended: r.ended, errors: r.errors } : r);

for (const id of Object.keys(CH)) {
  if (!want(id)) continue;
  const ch = CH[id], p = runs[`${ch}-player`], m = runs[`${ch}-impatient`];
  const ok = [p, m].every(r => r && !r.error && r.ended && r.longest && r.longest.gap <= 90 && r.errors === 0);
  rec(id, ok, { chapter: ch, player: { ...brief(p), before: BEFORE[ch].player }, impatient: { ...brief(m), before: BEFORE[ch].impatient }, max: 90 });
}

/** pace / authored events of one run, in order, with the gaps between them (and from the chapter start / to the ration choice) */
function roadGaps(r, ch, ids, endEv, startEv) {
  if (!r || r.error) return null;
  const ev = r.log.events.filter(e => e.ch === ch);
  const s0 = startEv ? ev.find(startEv) : null;
  const t0 = s0 ? s0.t : (ev.find(e => e.ev === 'beat:start') || ev[0] || { t: 0 }).t;
  const marks = [{ id: s0 ? s0.ev + (s0.k ? ':' + s0.k : '') : 'start', t: t0 }];
  for (const e of ev) if (e.t >= t0 && e.ev === 'pace' && ids.some(k => (e.k || '').endsWith(k))) marks.push({ id: e.k, t: e.t });
  const end = ev.find(endEv); if (end) marks.push({ id: end.ev + (end.k ? ':' + end.k : ''), t: end.t });
  const gaps = []; for (let i = 1; i < marks.length; i++) gaps.push({ to: marks[i].id, gap: +(marks[i].t - marks[i - 1].t).toFixed(1) });
  return { marks: marks.map(m => `${m.id}@${m.t}`), gaps, max: Math.max(...gaps.map(g => g.gap)) };
}

if (want('T-06')) {
  const pIn = inp['T-06'];
  const c2 = roadGaps(runs['2-player'], 2, ['c2_mirage', 'c2_bones'], e => e.ev === 'steady:start' && e.beat === 'c2_march');
  const c2b = roadGaps(runs['2-player'], 2, ['c2_mirage', 'c2_bones'], e => e.ev === 'choice:made');
  // ch4: the road to أم الحيا starts after the stranger (the choice); the stranger's own stretch is the dead-time item's (T-03)
  const c4 = roadGaps(runs['4-player'], 4, ['c4_fall', 'c4_mirage', 'c4_cairn1', 'c4_cairn2', 'c4_cairn3', 'c4_cairn4', 'c4_howl', 'c4_crest'], e => e.ev === 'chapter:end', e => e.ev === 'choice:made');
  // the viper is a steady:start inside the march (a brace), merged into the ch2 list
  let ch2 = null;
  if (runs['2-player'] && !runs['2-player'].error) {
    const ev = runs['2-player'].log.events.filter(e => e.ch === 2), t0 = (ev.find(e => e.ev === 'beat:start') || { t: 0 }).t;
    const m = [{ id: 'start', t: t0 }];
    for (const e of ev) {
      if (e.ev === 'pace' && /c2_(mirage|bones)/.test(e.k || '')) m.push({ id: e.k, t: e.t });
      if (e.ev === 'steady:start' && e.beat === 'c2_march') m.push({ id: 'viper(brace)', t: e.t });
      if (e.ev === 'choice:made') { m.push({ id: 'ration choice', t: e.t }); break; }
    }
    const gaps = []; for (let i = 1; i < m.length; i++) gaps.push({ to: m[i].id, gap: +(m[i].t - m[i - 1].t).toFixed(1) });
    ch2 = { gaps, max: Math.max(...gaps.map(g => g.gap)), n: m.length - 2 };
  }
  void c2; void c2b;
  const drvOk = ch2 && ch2.n >= 3 && ch2.max <= 60 && c4 && c4.max <= 60;
  rec('T-06', !!(pIn && pIn.pass) && drvOk, { inPage: pIn ? { pass: pIn.pass, detail: safe(pIn.detail) } : null, driverPlayer: { ch2, ch4: c4 && { gaps: c4.gaps, max: c4.max } }, maxGap: 60 });
}
for (const id of ['F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'T-05', 'T-07', 'T-08', 'T-09']) if (want(id) && inp[id]) items[id] = inp[id];

if (want('T-10')) {
  const pIn = inp['T-10'], ids = pIn ? safe(pIn.detail) : {};
  const d = id => { const r = runs[id]; return r && !r.error ? r : null; };
  // C2-14: the march — before: three toasts over 114 s of locked riding (the 146 s stretch); after: road events ≤ 60 s apart
  const p2 = d('2-player');
  if (p2) { const ev = p2.log.events.filter(e => e.ch === 2 && e.beat === 'c2_march' && (e.ev === 'pace' || e.ev === 'steady:start' || e.ev === 'firasa:seen')); ids['C2-14'] = { pass: ev.length >= 3 && runs['2-player'].longest.gap <= 60, marchEvents: ev.map(e => `${e.t} ${e.ev}:${e.k || ''}`), longestGapCh2: runs['2-player'].longest.gap, before: '0 events in the march, 146.2 s' }; }
  // C4-09: no goal-less play stretch after the fall (the driver flags 12 s with no objective / interaction)
  const c49 = ['4-player', '4-impatient'].map(k => d(k)).filter(Boolean);
  if (c49.length) ids['C4-09'] = { pass: c49.every(r => !r.anomalies.some(a => a.kind === 'no-goal' && /c4_collapse/.test(a.beat))), anomalies: c49.map(r => r.anomalies.filter(a => /c4_/.test(a.beat || ''))), before: '16 s no goal after the fall (phase 1 fixed it: re-checked here)' };
  // C4-07 driver part: the giver's / refuser's thirst at the crest (giver ≈ 8–12, never collapsing on the direct route)
  const th = (r, beat) => { const s = r && r.log.states.filter(x => x.chapter === 4 && x.beat === beat); return s && s.length ? s[s.length - 1].thirst : null; };
  if (d('4-player')) ids['C4-07.driver'] = { pass: (th(d('4-player'), 'c4_ridge') || 99) <= 16 && (th(d('4-player'), 'c4_ridge') || 0) >= 3, giverAtRidge: th(d('4-player'), 'c4_ridge'), refuserAtRidge: th(d('4-impatient'), 'c4_ridge'), before: 'giver 24 at the ridge (thirst never pressed)' };
  const pass = !!pIn && Object.values(ids).every(v => v && v.pass);
  rec('T-10', pass, ids);
}

function safe(s) { try { return JSON.parse(s); } catch { return s; } }
const all = Object.values(items).every(i => i.pass);
console.log(JSON.stringify({ items }));
process.exit(all ? 0 : 1);
