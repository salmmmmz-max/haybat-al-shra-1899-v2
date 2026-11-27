#!/usr/bin/env node
/**
 * Hitch + allocation gate (p4_stable: PF-02 / study T26, P8). Plays each worst moment of the study with tools/perf/cpu.cjs (private
 * harness build `--tag perf`: node tools/build.mjs --dev --tag perf; chapter loaded the normal way — real RAF, the director's warm-up —
 * then 25–80 game-seconds at a fixed 1/60 s, one tick per macrotask, per-tick main-thread THREAD CPU from the Chrome trace) and checks:
 *   T26  in play (every tick but the chapter hand-over behind the loading cover: a tick in mode 'loading' and the one before it):
 *        max tick CPU < 8 ms on this Xeon (stall ticks — the software GPU blocking > 200 ms of wall time — excluded, as in the study),
 *        0 program links, 0 MB of texture uploads
 *   P8   garbage per game-second (MB freed by the GC / sim seconds) ≤ half of the study's measurement of the same moment (A1 §3.3:
 *        the build before phase 1 — reproduced on this workspace's start: raid wave 3 3.76 MB/s)
 *   node tools/gate_hitch.cjs                 all 8 moments (≈ 15 min, sequential, one browser)     --only r_wave3,c5_signal
 *   node tools/gate_hitch.cjs --reuse         judge the last runs again (.cache/perf/runs/hitch_*.json) without playing
 * Output: one JSON line { gate:'hitch', pass, items } (tools/verify_checks.sh style) + a table on stderr. Exit 0 = pass, 1 = fail.
 * CPU timing on a shared machine moves by ±1–2 ms per tick between runs: re-run a failing moment alone before believing it.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const GAME = path.resolve(__dirname, '..');
const A = process.argv.slice(2);
const arg = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const flag = k => A.includes('--' + k);
const RUNS = path.join(GAME, '.cache/perf/runs');
const LIMIT = { tickMs: 8, links: 0, texMB: 0, gcFraction: 0.5 };
/** the study's moments (A1 §3.1 / PERF-BASELINE §3) + its garbage per game-second (A1 §3.3, MB) */
const MOMENTS = [
  { id: 'c0_full', args: ['--ch', '6', '--sec', '80'], gc0: 2.9 },
  { id: 'c1_ridge', args: ['--ch', '1', '--beat', 'c1_ridge', '--sec', '30'], gc0: 2.3 },
  { id: 'c2_storm', args: ['--ch', '2', '--beat', 'c2_storm', '--sec', '30'], gc0: 3.2 },
  { id: 'c3_wolves', args: ['--ch', '3', '--beat', 'c3_wolves', '--sec', '30'], gc0: 3.6 },
  { id: 'r_wave3', args: ['--ch', '7', '--beat', 'r_wadi', '--wave', '3', '--sec', '30'], gc0: 3.8 },
  { id: 'r_duel', args: ['--ch', '7', '--beat', 'r_duel', '--sec', '30'], gc0: 3.4 },
  { id: 'c4_collapse', args: ['--ch', '4', '--beat', 'c4_collapse', '--sec', '25'], gc0: 3.7 },
  { id: 'c5_signal', args: ['--ch', '5', '--beat', 'c5_signal', '--sec', '25'], gc0: 3.2 },
];
const only = arg('only', null);
const list = MOMENTS.filter(m => !only || only.split(',').includes(m.id));

fs.mkdirSync(RUNS, { recursive: true });
if (!flag('reuse')) execFileSync(process.execPath, [path.join(GAME, 'tools/build.mjs'), '--dev', '--tag', 'perf'], { cwd: GAME, stdio: 'ignore' });

function judge(m, file) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8')), s = d.sum, rows = d.rows, cpu = d.tickCpu;
  const handover = new Set(); rows.forEach((r, i) => { if (r[5] === 'loading') { handover.add(i); handover.add(i - 1); } });
  let max = 0, at = null, links = 0, tex = 0;
  for (let i = 0; i < rows.length; i++) {
    if (handover.has(i)) continue;
    const r = rows[i], c = cpu[i];
    if (c !== undefined && r[0] < 200 && c > max) { max = c; at = { tick: i, beat: r[4], mode: r[5] }; }
    if (i > 0) { links += Math.max(0, r[8] - rows[i - 1][8]); tex += Math.max(0, r[7] - rows[i - 1][7]); }
  }
  const gc = s.gc.freedKB / 1024 / Math.max(1e-6, s.sim);
  const t26 = max < LIMIT.tickMs && links === 0 && tex <= 0.005;
  const p8 = gc <= m.gc0 * LIMIT.gcFraction;
  return { pass: t26 && p8, t26, p8, maxTickMs: +max.toFixed(2), at, links, texMB: +tex.toFixed(2), gcMBs: +gc.toFixed(2), gcLimit: +(m.gc0 * LIMIT.gcFraction).toFixed(2), gc0: m.gc0,
    p95: s.cpuMsNoStall.p95, handoverMaxMs: Math.max(0, ...[...handover].filter(i => cpu[i] !== undefined).map(i => cpu[i])), errors: s.errors.slice(0, 2) };
}

const items = {};
for (const m of list) {
  const file = path.join(RUNS, `hitch_${m.id}.json`);
  if (!flag('reuse')) {
    process.stderr.write(`· ${m.id} …\n`);
    try { execFileSync(process.execPath, [path.join(GAME, 'tools/perf/cpu.cjs'), '--tag', 'perf', ...m.args, '--out', file], { cwd: GAME, stdio: ['ignore', 'ignore', 'inherit'], timeout: 900000 }); }
    catch (e) { items[m.id] = { pass: false, error: String(e.message).slice(0, 200) }; continue; }
  }
  try { items[m.id] = judge(m, file); } catch (e) { items[m.id] = { pass: false, error: String(e.message).slice(0, 200) }; }
}
const pass = Object.values(items).every(i => i.pass);
process.stderr.write('moment        max tick ms  links  tex MB  GC MB/s (limit)   T26  P8\n');
for (const [k, v] of Object.entries(items)) process.stderr.write(`${k.padEnd(13)} ${String(v.maxTickMs).padStart(9)}  ${String(v.links).padStart(5)}  ${String(v.texMB).padStart(6)}  ${String(v.gcMBs).padStart(6)} (${v.gcLimit})  ${v.t26 ? 'ok ' : 'NO '}  ${v.p8 ? 'ok' : 'NO'}\n`);
console.log(JSON.stringify({ gate: 'hitch', pass, items }));
process.exit(pass ? 0 : 1);
