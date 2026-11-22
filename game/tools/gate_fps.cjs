#!/usr/bin/env node
/**
 * C2-10 + M1-11 — frame-rate gate (p4_base). Behaviour must not depend on the device's refresh rate: the combat acceptance checks
 * (harness/accept_combat.js) and the movement checks (harness/gate_fps.js) run with the simulation stepped as at 20, 30, 60 and 120 Hz
 * (one page per rate, private harness build: node tools/build.mjs --dev --tag gate) and must give the same outcomes as at 60 Hz.
 *   node tools/gate_fps.cjs                    both suites, all rates            --suite move|combat    --hz 30,120
 *   node tools/gate_fps.cjs --selftest         T10/T30 proof: the same runs with deliberately frame-dependent bugs (&break=1:
 *                                              frame-locked movement, frame-counted fight clock; &break=gap: the attack gap
 *                                              counted in ticks, review R7) must FAIL the comparison (exit 0 when they all do)
 * Exit 0 = pass, 1 = a difference, 2 = the gate itself failed. One JSON line { gate:'fps', pass, items } on stdout.
 * Rules (study T10 and §8 C2-10):
 *   move (gated at 30/60/120 Hz; 20 Hz and real-time rAF reported): every metric within ±5 % of the 60 Hz value (study T10) —
 *     crossing times are interpolated between samples (harness), so time is ±5 % (≥ 4 ms); distance ±5 % (+ 5 mm); angle ±5 % (≥ 2°);
 *     speed and rates ±5 %. Only the stop to exactly 0 m/s (a snap, not a crossing) is "± one tick". No allowance for the tick size
 *     (review R6): a distance that depends on dt is a KNOWN entry below, with its owner and a bound, not a wider tolerance.
 *   combat (gated at 20/30/60/120 Hz): RULES below, per K item — the pass flag, the mechanical outcomes that must be EQUAL (parry,
 *     block, counter, dodge, combo, rifle hit/miss, restart/quit state), timings within one tick of the coarser rate (1/hz + 1/60 s),
 *     slow-mo and hit-stop durations in seconds. Fight pacing (review R7): K-02's strike count ±max(1, 5 %), K-05's strike windows
 *     ±max(2, 10 %) and fights ±1, and the harness's `pace` per fight (k02, k05; combat-clock seconds): the mean wait from a strike to
 *     the next wind-up ±15 %, the mean wind-up ±8 % (both at least one coarse tick), their counts ±max(2, 15 %) — see PACE. Measured
 *     today the four rates agree within those bands; a gap counted in ticks fails at 30 and at 120 Hz (selftest T10-gap).
 *   KNOWN = frame dependences that exist today, each owned by a roadmap item: reported, never hidden, not failing — a move entry only
 *   up to its bound (a change that makes it worse fails). Remove an entry when its item lands — the gate then guards it.
 *   REPORTED = checks that are not rate-stable for another reason (said why).
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const GAME = path.resolve(__dirname, '..');
const A = process.argv.slice(2);
const arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const flag = k => A.includes('--' + k);
const RATES = (arg('hz', '20,30,120')).split(',').map(Number).filter(h => h !== 60);
const SUITES = arg('suite', 'move,combat').split(',');
const GATED = { move: [30, 120], combat: [20, 30, 120] };            // move at 20 Hz is reported only (T10 names 30/60/120)
const OUT = path.join(GAME, '.cache/gate');

/** frame dependences known today: [suite, item, detail path ('pass' = the item's pass flag), owner + why] */
const KNOWN = [
  ['combat', 'K-11', 'pass', 'C2-01: juice.hitStop(frames) freezes the fight for N loop TICKS (3 ticks = 25 ms at 120 Hz, 150 ms at 20 Hz)'],
  ['combat', 'K-11', 'frozenTicksSeen', 'C2-01 (same hit-stop, seen in 1/60 s steps)'],
  ['combat', 'K-03', 'at01.hitStopTicks', 'C2-01 (the parry clash hit-stop: 50 ms at 120 Hz … 300 ms at 20 Hz)'],
  // review R6 — movement distances that depend on dt today (phase 1 owns them: T10 is its exit test). [suite, metric, null, why, bound
  // = the largest |Δ| / 60 Hz value accepted at a gated rate; measured 2026-11-22: 30 Hz / 120 Hz]
  ['move', 'stop.slide', null, 'M1 (phase 1, T10): player.js moves by the end-of-step speed (speed = damp(…); pos += speed·dt) — semi-implicit Euler shortens an exponential stop by ≈ v·dt/2 (−11.7 % / +6.0 %); exact: pos += target·dt + (v0 − target)(1 − e^(−λdt))/λ', 0.15],
  ['move', 'flip.carry', null, 'M1 (phase 1, T10): the same end-of-step integration while braking through the 180° flip (−12.0 % / +6.1 %)', 0.15],
  ['move', 'cam.lag', null, 'M1-07 (phase 1, T10): camera.js focus = damp(focus, hero, 18, dt) after the hero moved — an exponential follow lags v·dt·a/(1 − a), not v/λ (−14.7 % / +8.0 %)', 0.18],
];
const known = (suite, item, key) => KNOWN.find(([s, i, p]) => s === suite && i === item && p === key);
const knownMove = key => KNOWN.find(([s, i]) => s === 'move' && i === key);
/** combat comparison per K item: exact = equal at every rate · time = within one coarse tick (s) · ticks = 1/60-s step counts compared
 *  as seconds · dist = [path, speed m/s] · band = [path, ±fraction] for counts over a fixed time · pass: 'gate' | 'reported' (with
 *  why) · passFrom: the item's own criterion re-derived */
/** review R7: the fight pacing measured by the harness (`pace`, per fight id, combat-clock seconds): [path, ±fraction, kind] — time:
 *  ±max(fraction, one coarse tick); count: ±max(2, fraction). Measured 2026-11-22 at 20/30/120 vs 60 Hz: k02 wait −3.1/−5.7/−1.4 %,
 *  k05 wait −8.9/−1.8/−8.2 % (its bot fights drift by a strike or two), wind-ups +7.9/+5.4/+1.5 % (k02: one 20 Hz tick) and ≤ 3 %
 *  (k05). A wait counted in ticks moves by ≈ ±30–60 % at 120 / 30 Hz (the gap is ≈ 0.75 s of a ≈ 1.3 s wait). */
const PACE = [['k02.waitMean', 0.15, 'time'], ['k02.windupMean', 0.08, 'time'], ['k02.waits', 0.15, 'count'],
  ['k05.waitMean', 0.15, 'time'], ['k05.windupMean', 0.08, 'time'], ['k05.waits', 0.15, 'count']];
const RULES = {
  'K-01': { exact: ['clipsPlayed', 'swings', 'hitsOnFoe', 'poiseAfter3', 'clipWhileDown', 'state', 'clip'], time: ['downAfterStrike4', 'yieldAt'] },
  'K-02': { band: [['strikes', 0.05, 1]] },                                // review R7: was the pass flag only
  'K-03': { exact: ['at01.parry', 'at01.block', 'at01.hit', 'at01.staggered', 'at01.counterOpen', 'at01.slowmoScale', 'counter.kind', 'counter.poiseDamage',
    'at05.parry', 'at05.block', 'at05.hit', 'at05.staggered', 'at05.counterOpen', 'at05.slowmoSecs', 'at05.hitStopTicks'], time: ['at01.slowmoSecs'], ticks: ['at01.hitStopTicks'] },
  'K-04': { exact: ['evaded', 'hitsTaken', 'inDodgeAtImpact', 'flick.dodges', 'slowDrag.dodges'], dist: [['movedM', 6]] },
  'K-05': { exact: ['overlaps', 'maxAttackersAtOnce'], band: [['strikeWindows', 0.10, 2], ['fights', 0, 1]] },   // review R7: was ±25 %
  'K-06': { exact: ['first.result', 'retry.result', 'retry.help'] },
  // K-07's pass also needs the off-target rifle() promise to settle within a fixed 30 x 1/60 s window after the release; the reload
  // pause is 0.45 s, so at 20/30 Hz it settles one or two coarse ticks later (offTarget null). Compared on the shots themselves.
  'K-07': { exact: ['onTarget', 'secondShotBefore6s', 'headOffCentre', 'fires.0.hit', 'fires.1.hit', 'fires.1.errDeg'], time: ['fires.1.t'],
    passFrom: d => d.onTarget === 'hit' && d.secondShotBefore6s === 0 && d.fires.length >= 2 && d.fires[1].hit === false && d.fires[1].t >= 6 && d.headOffCentre >= 0.2 },
  'K-08': {},
  // K-09 plays whole fights with test bots: the masher's ">= 0.15 s since the last tap" becomes 0.2 s at 20 Hz, and "the masher is
  // knocked down at least once vs 3" flips even at 60 Hz when only the random state changes (only=K-09: 0 knockdowns instead of 1).
  'K-09': { pass: 'reported', exact: ['fencerVs3PlusLeader.result', 'masherVs1.result'] },
  'K-11': { exact: ['parried', 'hitStopTicks'], ticks: ['frozenTicksSeen'] },
  'K-13': { exact: ['restart', 'quit'] },
};
function playwright() {
  for (const p of ['playwright', path.join(GAME, 'node_modules/playwright'), '/opt/node-tools/node_modules/playwright']) { try { return require(p); } catch { /* next */ } }
  return require(path.join(execFileSync('npm', ['root', '-g']).toString().trim(), 'playwright'));
}

async function runAll(jobs) {
  execFileSync(process.execPath, [path.join(GAME, 'tools/build.mjs'), '--dev', '--tag', 'gate'], { cwd: GAME, stdio: 'ignore' });
  const { chromium } = playwright();
  const { createServer } = await import(path.join(GAME, 'tools/serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const res = {};
  try {
    for (const j of jobs) {
      const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'ar-SA' });
      const page = await ctx.newPage(); const errors = []; const t0 = Date.now();
      page.on('pageerror', e => errors.push('pageerror: ' + String(e && e.message || e).slice(0, 300)));
      page.on('console', x => { if (x.type() === 'error') errors.push(x.text().slice(0, 300)); });
      const q = new URLSearchParams({ m: 'gate_fps', ...(j.hz === 'rt' ? {} : { test: '1' }), q: 'medium', hz: String(j.hz), suite: j.suite, ...(j.break ? { break: j.break === true ? '1' : j.break } : {}), ...(j.only ? { only: j.only } : {}) });
      try {
        await page.goto(`${base}/harness-gate/harness.html?${q}`, { waitUntil: 'load' });
        await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 180000 });
        const herr = await page.evaluate(() => window.__harness.error); if (herr) throw new Error(herr);
        page.setDefaultTimeout(0);
        const r = await page.evaluate(() => window.__harness.api.run());
        res[j.key] = { ...r, pageErrors: errors.slice(0, 5), wallS: Math.round((Date.now() - t0) / 1000) };
      } catch (e) { res[j.key] = { error: String(e).slice(0, 500), pageErrors: errors.slice(0, 5), wallS: Math.round((Date.now() - t0) / 1000) }; }
      await ctx.close();
      process.stderr.write(`  ${j.key}: ${res[j.key].error ? 'ERROR ' + res[j.key].error.slice(0, 160) : 'done'} (${res[j.key].wallS} s)\n`);
    }
  } finally { await browser.close(); server.close(); }
  return res;
}

// ------------------------------------------------------------------------------------------------ comparison
const tick = hz => (hz === 'rt' ? 3 / 60 : 1 / hz + 1 / 60) + 1e-6;     // rt: rAF jitter, two frames + the reference's one
const span = hz => (hz === 'rt' ? 2 / 60 : Math.abs(1 / hz - 1 / 60));
/** → [{ key, msg, rel }] (rel = Δ / |60 Hz value|) */
function cmpMove(ref, cur, hz) {
  const diffs = [];
  for (const [k, m] of Object.entries(ref.metrics)) {
    const c = cur.metrics[k]; if (!c) { diffs.push({ key: k, msg: `${k}: missing`, rel: Infinity }); continue; }
    if (m.v === null || c.v === null) { if (m.v !== c.v) diffs.push({ key: k, msg: `${k}: ${c.v} vs ${m.v} @60`, rel: Infinity }); continue; }
    const d = Math.abs(c.v - m.v), rel = 0.05 * Math.abs(m.v);
    const tol = hz === 'rt'                                                      // rAF: variable frames, reported only
      ? (m.kind === 'time' || m.kind === 'event' ? Math.max(rel, tick(hz)) : m.kind === 'dist' ? rel + 0.6 * (m.q || 0) * span(hz) + 0.005 : m.kind === 'angle' ? Math.max(rel, 2) : Math.max(rel, 0.01))
      : m.kind === 'time' ? Math.max(rel, 0.004) : m.kind === 'event' ? tick(hz) : m.kind === 'dist' ? rel + 0.005 : m.kind === 'angle' ? Math.max(rel, 2) : Math.max(rel, 0.01);
    if (d > tol) diffs.push({ key: k, msg: `${k}: ${c.v} vs ${m.v} @60 (${c.v >= m.v ? '+' : '−'}${(100 * d / Math.max(1e-9, Math.abs(m.v))).toFixed(1)} %, |Δ| ${+d.toFixed(3)} > ${+tol.toFixed(3)})`, rel: d / Math.max(1e-9, Math.abs(m.v)) });
  }
  return diffs;
}
const at = (o, p) => p.split('.').reduce((x, k) => (x === undefined || x === null ? undefined : x[k]), o);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function cmpCombat(ref, cur, hz) {
  const out = {};
  for (const [id, r] of Object.entries(ref.items || {})) {
    const c = (cur.items || {})[id], R = RULES[id] || {}, d = [];
    if (!c) { out[id] = [{ key: 'pass', msg: 'missing' }]; continue; }
    const pr = R.passFrom ? R.passFrom(r.detail) : !!r.pass, pc = R.passFrom ? R.passFrom(c.detail) : !!c.pass;
    if (pr !== pc) d.push({ key: 'pass', msg: `pass ${pc} vs ${pr} @60${R.passFrom ? ' (re-derived)' : ''}` });
    for (const k of R.exact || []) if (!same(at(c.detail, k), at(r.detail, k))) d.push({ key: k, msg: `${k}: ${JSON.stringify(at(c.detail, k))} vs ${JSON.stringify(at(r.detail, k))} @60` });
    const num = (k, a, b, tol, unit = '') => { if (typeof a !== 'number' || typeof b !== 'number' || Math.abs(a - b) > tol) d.push({ key: k, msg: `${k}: ${a}${unit} vs ${b}${unit} @60 (tol ${+tol.toFixed(3)})` }); };
    for (const k of R.time || []) { const a = at(c.detail, k), b = at(r.detail, k); num(k, a, b, Math.max(0.05 * Math.abs(b || 0), tick(hz)), ' s'); }
    for (const k of R.ticks || []) { const a = at(c.detail, k), b = at(r.detail, k); num(k, typeof a === 'number' ? +(a / 60).toFixed(3) : a, typeof b === 'number' ? +(b / 60).toFixed(3) : b, tick(hz), ' s'); }
    for (const [k, v] of R.dist || []) { const a = at(c.detail, k), b = at(r.detail, k); num(k, a, b, 0.05 * Math.abs(b || 0) + 0.6 * v * span(hz) + 0.005, ' m'); }
    for (const [k, f, min = 0] of R.band || []) { const a = at(c.detail, k), b = at(r.detail, k); num(k, a, b, Math.max(min, f * Math.abs(b || 0))); }
    if (d.length) out[id] = d;
  }
  const d = [];                                                                  // review R7: fight pacing, measured directly
  for (const [k, f, kind] of PACE) {
    const a = at(cur.pace, k), b = at(ref.pace, k); if (a === undefined && b === undefined) continue;   // that fight did not run (--only)
    const tol = kind === 'time' ? Math.max(f * Math.abs(b || 0), tick(hz)) : Math.max(2, f * Math.abs(b || 0));
    if (typeof a !== 'number' || typeof b !== 'number' || Math.abs(a - b) > tol) d.push({ key: k, msg: `pace ${k}: ${a}${kind === 'time' ? ' s' : ''} vs ${b} @60 (tol ${+tol.toFixed(3)})` });
  }
  if (d.length) out.pace = d;
  return out;
}

function judge(results, suites, rates, { selftest = false } = {}) {
  const items = {};
  for (const s of suites) {
    const ref = results[`${s}@60`];
    if (!ref || ref.error) { items[`${s}@60`] = { pass: false, error: ref ? ref.error : 'no result' }; continue; }
    if (s === 'combat' && !selftest) {
      const failing = Object.entries(ref.items || {}).filter(([, v]) => !v.pass).map(([k]) => k);
      items['combat@60'] = { pass: failing.length === 0, failing, note: 'reference run: accept_combat as it is at 60 Hz' };
    }
    if (s === 'move') items['move@60'] = { pass: !(ref.errors && ref.errors.length), metrics: Object.fromEntries(Object.entries(ref.metrics).map(([k, m]) => [k, m.v])), errors: ref.errors };
    for (const hz of rates) {
      const cur = results[`${s}@${hz}`], key = `${s}@${hz}`;
      if (hz === 'rt' && !cur) continue;
      if (!cur || cur.error) { items[key] = { pass: hz === 'rt', gated: hz !== 'rt', error: cur ? cur.error : 'no result' }; continue; }
      const gated = selftest || GATED[s].includes(hz);
      if (s === 'move') {
        const errs = cur.errors && cur.errors.length ? cur.errors : [], hard = [], soft = {};
        for (const x of cmpMove(ref, cur, hz)) {                                  // selftest too: the bug must show beyond the known ones
          const kn = knownMove(x.key);
          if (kn && x.rel <= kn[4]) soft[x.key] = `${x.msg} (known, ≤ ${Math.round(kn[4] * 100)} %: ${kn[3]})`;
          else hard.push(kn ? `${x.msg} — beyond its known bound ${Math.round(kn[4] * 100)} %` : x.msg);
        }
        items[key] = { pass: !gated || (hard.length === 0 && !errs.length), gated, diffs: hard, known: soft, errors: errs, metrics: Object.fromEntries(Object.entries(cur.metrics).map(([k, m]) => [k, m.v])) };
      } else {
        const per = cmpCombat(ref, cur, hz), hard = {}, soft = {}, reported = {};
        for (const [id, list] of Object.entries(per)) for (const x of list) {
          const kn = known('combat', id, x.key), rep = (RULES[id] || {}).pass === 'reported' && x.key === 'pass';   // selftest too: the bug must show beyond them
          const bucket = kn ? soft : rep ? reported : hard; (bucket[id] = bucket[id] || []).push(kn ? `${x.msg} (known: ${kn[3]})` : x.msg);
        }
        items[key] = { pass: !gated || Object.keys(hard).length === 0, gated, diffs: hard, known: soft, reported, passed: Object.entries(cur.items || {}).filter(([, v]) => v.pass).map(([k]) => k) };
      }
    }
  }
  return items;
}

(async () => {
  let items;
  if (flag('selftest')) {
    // the deliberately broken builds (frame-locked movement; frame-counted fight clock) must fail at another rate
    const jobs = [
      { key: 'move@60', suite: 'move', hz: 60, break: true }, { key: 'move@120', suite: 'move', hz: 120, break: true }, { key: 'move@30', suite: 'move', hz: 30, break: true },
      { key: 'combat@60', suite: 'combat', hz: 60, break: true, only: 'K-01,K-03,K-04,K-05' }, { key: 'combat@120', suite: 'combat', hz: 120, break: true, only: 'K-01,K-03,K-04,K-05' },
      // review R7: the attack gap counted in ticks — must fail at 30 AND 120 Hz (it used to show only at 20 Hz)
      { key: 'gap@60', suite: 'combat', hz: 60, break: 'gap', only: 'K-02,K-05' }, { key: 'gap@30', suite: 'combat', hz: 30, break: 'gap', only: 'K-02,K-05' },
      { key: 'gap@120', suite: 'combat', hz: 120, break: 'gap', only: 'K-02,K-05' },
    ];
    const res = await runAll(jobs); fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'fps-selftest.json'), JSON.stringify(res, null, 1));
    const j = judge(res, ['move', 'combat'], [120, 30].filter(h => res[`move@${h}`] || res[`combat@${h}`]), { selftest: true });
    const gap = {}; for (const [k, v] of Object.entries(res)) if (k.startsWith('gap@')) gap[k.replace('gap@', 'combat@')] = v;
    const jg = judge(gap, ['combat'], [120, 30], { selftest: true });
    items = {};
    for (const [k, v] of Object.entries(j)) if (!k.endsWith('@60') && (res[k])) items['T10-break.' + k] = { pass: !v.pass && !v.error, expect: 'the broken build differs from its own 60 Hz run', got: v.diffs || v.error };
    for (const [k, v] of Object.entries(jg)) if (!k.endsWith('@60')) items['T10-gap.' + k] = { pass: !v.pass && !v.error, expect: 'a tick-counted attack gap differs from its own 60 Hz run', got: v.diffs || v.error };
  } else {
    const jobs = [];
    for (const s of SUITES) for (const hz of [60, ...RATES, ...(s === 'move' && !flag('nort') ? ['rt'] : [])]) jobs.push({ key: `${s}@${hz}`, suite: s, hz });
    const res = await runAll(jobs); fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'fps.json'), JSON.stringify(res, null, 1));
    items = judge(res, SUITES, [...RATES, 'rt']);
  }
  const pass = Object.values(items).every(i => i.pass);
  for (const [k, v] of Object.entries(items)) {
    const d = v.error ? 'ERROR ' + v.error.slice(0, 200) : v.diffs ? (Array.isArray(v.diffs) ? v.diffs : Object.entries(v.diffs).map(([a, b]) => a + ': ' + b.join(', '))).slice(0, 6).join(' | ') : v.failing ? 'failing: ' + v.failing.join(',') : '';
    const kn = (v.known && Object.keys(v.known).length ? '  known: ' + Object.keys(v.known).join(',') : '') + (v.reported && Object.keys(v.reported).length ? '  reported: ' + Object.entries(v.reported).map(([a, b]) => a + ' ' + b.join(', ')).join('; ') : '');
    process.stderr.write(`  ${v.pass ? 'PASS' : 'FAIL'}  ${k.padEnd(24)} ${v.gated === false ? '(reported, not gated) ' : ''}${d.slice(0, 600)}${kn}${v.got ? JSON.stringify(v.got).slice(0, 300) : ''}\n`);
  }
  console.log(JSON.stringify({ gate: 'fps', pass, items }));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error('gate_fps error', e); process.exit(2); });
