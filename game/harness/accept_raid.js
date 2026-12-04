/**
 * Acceptance checks — group p2_raid («الفزعة», chapter 7), in-page, deterministic (sim time stepped at 1/60 s, seeded rng).
 *   node tools/shot.cjs "/harness/harness.html?m=accept_raid&test=1&q=medium" --quiet \
 *     --until "window.__harness && (window.__harness.ready || window.__harness.error)" --print "await window.__harness.api.run()"
 * &only=R-01,R-05 runs a subset. tools/accept_raid.cjs runs this page and adds R-02 (dead time: a human-like driver + tools/deadtime.cjs).
 * Every item encodes what the chapter SHOWED (beats visited, events, foe states, strike windows, flags, renderer numbers):
 *   R-01 flow: every r_* beat in order for both choices, errors []; runAll from ch3 passes c3 → raid → c4 → end
 *   R-03 waves: 1 → 2 → 3 foes, never two strike windows at once, a fallen foe never fights again, ≤ 3 active foes in view,
 *        every wind-up shows its glint + crescent — from r_wadi cold and after r_rifle's two misses (hidden drivers)
 *   R-04 rifle: a hit scatters the drivers (they flee) and halts the herd; two misses still go on (no dead end), 6 s reload
 *   R-05 duel: the leader feints and charges; poise break → «في وجهك» → the choice → the flag saved → read in r_return
 *   R-06 difficulty: fencer wins every fight without help; masher loses wave 3 / the duel at least once at help 0, then wins
 *        with help; at help 3 the masher wins every fight (the retry loop never traps a weak player)
 *   R-07 budget at the worst moments (medium tier); the stepped frame cost of the wave of three vs ch3's wolf night is reported here,
 *        the real-time frame pacing (RAF, ≤ +10 %) is measured by tools/accept_raid.cjs and joined into R-07 there
 *   R-08 ch2 / ch3 unchanged: L2 rebuilt without the `raid` terrain features is identical where they play; their staged
 *        actors stand on identical ground; ch2 / ch3 bot runs clean
 *   R-09 Wadha's lane: earn and retry wave two, hold the passage, pause, restore the crossing, and advance to the duel
 */
import { checkPassage } from './wadha-passage-check.mjs';

export const assets = [];
const DT = 1 / 60;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const r2 = v => Math.round(v * 100) / 100;
const BEATS = ['r_alarm', 'r_pursuit', 'r_rifle', 'r_wadi', 'r_duel', 'r_return'];
/** mulberry32 like core/rng.js (the fights reseed G.rng per attempt: seed sweeps) */
function mkRng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const api = { seed: s, next, range: (a, b) => a + (b - a) * next(), int: (a, b) => a + Math.floor(next() * (b - a + 1)), pick: a => a[Math.floor(next() * a.length)], chance: p => next() < p, fork: l => mkRng(s ^ String(l).length * 7919) };
  return api;
}

export async function run(G, params) { return { run: () => check(G, params || {}) }; }

async function check(G, params) {
  const H = window.__hs, C = G.sys.combat, R = G.actors.raiders, J = G.sys.juice;
  const only = params.only ? String(params.only).split(',') : null, want = id => !only || only.includes(id);
  const items = {};
  const on = (n, f) => G.events.on(n, f);
  let ticks = 0;
  const flush = async () => { for (let k = 0; k < 8; k++) await null; };
  /** a per-tick probe while bot runs go on (a system in the loop, removed again) */
  function probe(fn) { const sys = { lateUpdate: fn }; G.loop.add(sys, 98); return () => { const i = G.loop.systems.findIndex(s => s.sys === sys); if (i >= 0) G.loop.systems.splice(i, 1); }; }
  function cleanSave() { G.save.data.cp = null; G.save.data.flags = {}; G.state.flags = { ration: 'self', gaveWater: false, sawWolfPrint: false, leftRifle: false, haybah: 0 }; }
  function resetHelp() { for (const id of ['r_wadi.1', 'r_wadi.2', 'r_wadi.3', 'r_duel']) C.setHelp(id, 0); }
  /** start ch7 at a beat and tick (bot hands, fast text) until cond() or maxSec of sim time; render only when asked */
  async function runTo(beat, cond, { maxSec = 240, fast = true, from = null } = {}) {
    G.state.fastText = true; G.state.autoPlay = false;
    await H.chapter(7, from || beat);
    const t0 = performance.now();
    while ((G.state.mode === 'loading' || G.state.mode === 'boot') && performance.now() - t0 < 120000) { await sleep(20); G.loop.render = false; G.loop.tick(DT); }
    let t = 0;
    for (; t < maxSec; t += DT) {
      G.state.fastText = G.state.beat === beat ? fast : true; G.state.autoPlay = !G.state.fastText;
      if (G.state.beat === beat && cond()) return true;
      H.bot.tick(DT); G.loop.render = false; G.loop.tick(DT); await flush();
      if (++ticks % 300 === 0) await sleep(0);
    }
    return false;
  }
  /** after a chapter's end: tick through the next chapter's load until its first beat runs → that beat id */
  async function settle(maxMs = 120000) {
    const t0 = performance.now();
    while (performance.now() - t0 < maxMs) {
      if (G.state.chapter !== 7 && G.state.mode !== 'loading' && G.state.mode !== 'boot' && G.sys.director.current) return G.state.beat;
      await sleep(20); G.loop.render = false; G.loop.tick(DT); await flush();
    }
    return G.state.beat;
  }
  /** keep the bot ticking `sec` more seconds */
  async function more(sec, each) { for (let t = 0; t < sec; t += DT) { H.bot.tick(DT); G.loop.render = false; G.loop.tick(DT); await flush(); if (each) each(); if (++ticks % 300 === 0) await sleep(0); } }

  // ------------------------------------------------------------------------------------------------ R-01 flow
  async function R01() {
    const out = { runs: {} }; let ok = true;
    // every text the chapter shows exists (strings.js warns once per missing key)
    const missing = [], cw = console.warn; console.warn = (...a) => { if (/missing key/.test(String(a[0]))) missing.push(a[1]); cw.apply(console, a); };
    try { return await R01run(out, ok, missing); } finally { console.warn = cw; }
  }
  async function R01run(out, ok, missing) {
    for (const v of ['spare', 'ransom']) {
      cleanSave(); resetHelp(); G.state.raidBot = 'fencer';
      const talks = []; const off = on('dialogue:open', e => talks.push(e.id));
      const r = await H.bot.run(7, null, { until: 'end', maxSteps: 120000, choices: { r_duel: v } });
      off();
      const beats = r.log.map(s => s.split(':')[1]), idx = BEATS.map(b => beats.indexOf(b));
      const inOrder = idx.every((x, i) => x >= 0 && (i === 0 || x > idx[i - 1]));
      const handover = beats[beats.indexOf('r_return') + 1] || await settle();
      const read = talks.includes('r_return.' + v), saved = G.save.data.flags && G.save.data.flags.raid === v;
      const pass = inOrder && handover === 'c4_stranger' && r.errors.length === 0 && !r.timedOut && r.flags.raid === v && saved && read;
      ok = ok && pass;
      out.runs[v] = { pass, log: r.log, handover, flags: r.flags, savedFlag: G.save.data.flags.raid, readInReturn: read, errors: r.errors, timedOut: r.timedOut };
    }
    // the whole story from ch3 (one session, natural hand-overs): ch3's end → r_alarm, r_return → ch4's first beat, … → the end
    cleanSave(); resetHelp();
    const all = await H.bot.runAll({ from: 3, choices: { c2_ration: 'child', c4_stranger: true, r_duel: 'spare' }, maxSteps: 200000 });
    // (p4_stable: consecutive repeats collapsed — the hand-over behind the loading cover now spans ticks (prewarm), so the log can show
    // '4:r_return' between '7:r_return' and '4:c4_stranger': the chapter number switches first, the beat when ch4 starts)
    const seq = all.log.map(s => s.split(':')[1]).filter((b, i, a) => i === 0 || b !== a[i - 1]);
    const iA = seq.indexOf('r_alarm'), iR = seq.indexOf('r_return');
    const allOk = all.mode === 'end' && all.errors.length === 0 && !all.timedOut && iA > 0 && seq[iA - 1] === 'c3_suhail' && iR > iA && seq[iR + 1] === 'c4_stranger';
    out.runAll = { pass: allOk, mode: all.mode, minutes: all.minutes, around: [seq[iA - 1], seq[iA], seq[iR], seq[iR + 1]], beats: seq.length, errors: all.errors, timedOut: all.timedOut };
    out.missingText = missing.filter(k => /^r_|^raid|^combat\./.test(String(k)));
    return { pass: ok && allOk && out.missingText.length === 0, detail: out };
  }

  // ------------------------------------------------------------------------------------------------ R-03 waves
  /** twice: from r_wadi cold, and through r_rifle's two-miss path (the hidden drivers must not keep telegraph slots from wave 3);
   *  every strike that starts a wind-up must have shown its glint AND crescent through ≥ 80 % of that wind-up */
  async function R03() {
    const a = await R03run('r_wadi', 0), b = await R03run('r_rifle', 2);
    return { pass: a.pass && b.pass, detail: { fromWadi: a, afterTwoMisses: b } };
  }
  async function R03run(from, miss) {
    cleanSave(); resetHelp(); G.state.raidBot = 'fencer'; G.state.raidBotMiss = miss; J.enabled = true;
    const waves = [], windows = [], fell = new Set(), returned = [], telegraphFrom = new Set(), wind = new Map(), blind = [];
    let maxView = 0, maxEngaged = 0, strikes = 0;
    const offs = [
      on('combat:start', e => { if (C.active) waves.push({ id: e.id, foes: C.active.foes.length, ids: C.active.foes.map(F => F.id) }); }),
      on('combat:strike', e => {
        windows.push({ foe: e.foe.id, a: G.time.now, b: G.time.now + C.TIMING.active }); if (fell.has(e.foe.id)) returned.push(e.foe.id);
        if (e.kind === 'slash2') return;                                  // the double's second blow: no wind-up of its own
        strikes++; const W = wind.get(e.foe); wind.delete(e.foe);
        if (!W || W.ticks === 0 || W.shown / W.ticks < 0.8) blind.push({ foe: e.foe.id, kind: e.kind, windupTicks: W ? W.ticks : 0, shown: W ? W.shown : 0, wave: waves.length });
      }),
      on('combat:telegraph', e => { telegraphFrom.add(e.foe.id); wind.set(e.foe, { ticks: 0, shown: 0 }); if (fell.has(e.foe.id)) returned.push(e.foe.id); }),
      on('combat:down', e => fell.add(e.foe.id)),
    ];
    const cam = G.camera, v = cam.position.clone();
    const unprobe = probe(() => {
      for (const [F, W] of wind) if (F.state === 'windup') { W.ticks++; if (F.slot && F.slot.glint.visible && F.slot.cres.visible) W.shown++; }
      const f = C.active; if (!f) return;
      let n = 0, e = 0;
      for (const F of f.foes) if (!F.out && F.visible) e++;
      for (const F of R.all) { if (F.out || !F.visible) continue; v.copy(F.pos).setY(F.pos.y + 1.0).project(cam); if (v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) n++; }
      if (n > maxView) maxView = n; if (e > maxEngaged) maxEngaged = e;
    });
    const r = await H.bot.run(7, from, { until: 'r_duel', maxSteps: 90000 });
    unprobe(); offs.forEach(o => o()); J.enabled = false; G.state.raidBotMiss = 0;
    let overlaps = 0;
    for (let i = 0; i < windows.length; i++) for (let j = i + 1; j < windows.length; j++) { const A = windows[i], B = windows[j]; if (A.foe !== B.foe && A.a < B.b && B.a < A.b) overlaps++; }
    // every wave raider is out: knocked down (he sits up and yields ≈ 1.7 s later — fast text may end the beat first) or run off
    // after Dhari's three perfect parries in a row (the combat core's morale rule: «الهيبة» without words)
    const sat = R.all.filter(F => /^w\d$/.test(F.id)).map(F => F.state), fled = sat.filter(s => s === 'flee').length;
    const counts = waves.map(w => w.foes);
    const drivers = ['driverA', 'driverB'].map(id => { const F = R.get(id); return F ? { visible: F.visible, slot: !!F.slot } : null; });
    const pass = counts.join() === '1,2,3' && overlaps === 0 && returned.length === 0 && fell.size + fled === 6 && sat.length === 6 && sat.every(s => s === 'yielded' || s === 'down' || s === 'flee') &&
      maxView <= 3 && maxEngaged <= 3 && strikes >= 6 && blind.length === 0 && r.errors.length === 0 && r.log.some(s => s.endsWith(':r_duel'));
    return { pass, from, rifleMisses: miss, foesPerWave: counts, strikeWindows: windows.length, overlaps, strikesWithWindup: strikes, strikesWithoutGlintOrCrescent: blind,
      knockedDown: fell.size, ranOff: fled, foughtAgainAfterOut: returned, statesAfter: sat, drivers, maxActiveFoesInView: maxView, maxEngaged, log: r.log, errors: r.errors };
  }

  // ------------------------------------------------------------------------------------------------ R-04 rifle
  async function R04() {
    const out = {};
    for (const miss of [0, 2]) {
      cleanSave(); resetHelp(); G.state.raidBotMiss = miss;
      const fires = []; const off = on('rifle:fire', e => fires.push({ t: G.time.now, hit: e.hit, err: e.err }));
      // 1.2 s after the decisive shot (the hit, or the second miss): the drivers' states and where they are; 3 s after: the herd
      let drivers = null, from = null, moved = null, herdSpeed = null;
      const pos = () => ['driverA', 'driverB'].map(id => { const F = R.get(id); return F ? { x: F.pos.x, z: F.pos.z } : null; });
      const unprobe = probe(() => {
        const last = fires.length && (!miss || fires.length >= 2) ? fires[fires.length - 1].t : null;
        if (last === null) return;
        if (!from) from = pos();
        if (drivers === null && G.time.now - last > 1.2) {
          drivers = ['driverA', 'driverB'].map(id => { const F = R.get(id); return F ? F.state : null; });
          moved = pos().map((p, i) => p && from[i] ? r2(Math.hypot(p.x - from[i].x, p.z - from[i].z)) : null);
        }
        if (herdSpeed === null && G.time.now - last > 3) herdSpeed = Math.max(...['wadha', 'camelC', 'herd1', 'herd2', 'herd3'].map(id => { const c = G.actors.camels.get(id); return c ? c.speed || 0 : 0; }));
      });
      const r = await H.bot.run(7, 'r_rifle', { until: 'r_wadi', maxSteps: 30000, realtime: true });   // real pauses: the aftermath is seen
      unprobe(); off(); G.state.fastText = true; G.state.autoPlay = false;
      const reached = r.log.some(s => s.endsWith(':r_wadi'));
      const gap = fires.length >= 2 ? r2(fires[1].t - fires[0].t) : null;
      const pass = miss === 0 ? fires.length === 1 && fires[0].hit && drivers && drivers.every(s => s === 'flee') && herdSpeed !== null && herdSpeed < 0.2 && reached && r.errors.length === 0
        : fires.length === 2 && fires.every(f => !f.hit) && gap >= 6 && reached && drivers && drivers.every(s => s !== 'flee') && moved.every(m => m > 1) && r.errors.length === 0;
      out[miss ? 'twoMisses' : 'hit'] = { pass, fires: fires.map(f => ({ hit: f.hit, errDeg: f.err })), secondShotAfter: gap, driversAfter: drivers, driversMovedM: moved, herdMaxSpeedAfter: herdSpeed === null ? null : r2(herdSpeed), reachedWadi: reached, errors: r.errors };
    }
    G.state.raidBotMiss = 0;
    return { pass: out.hit.pass && out.twoMisses.pass, detail: out };
  }

  // ------------------------------------------------------------------------------------------------ R-05 duel
  async function R05() {
    const out = {}; let ok = true;
    for (const v of ['spare', 'ransom']) {
      cleanSave(); resetHelp(); G.state.raidBot = 'fencer'; J.enabled = true;
      const kinds = [], feints = [], downs = [], talks = [], choices = [];
      const offs = [on('combat:telegraph', e => { if (e.foe.id === 'leader') kinds.push(e.kind); }), on('combat:feint', e => { if (e.foe.id === 'leader') feints.push(G.time.now); }),
        on('combat:down', e => downs.push(e.foe.id)), on('dialogue:open', e => talks.push(e.id)), on('choice:made', e => choices.push(e))];
      const r = await H.bot.run(7, 'r_duel', { until: 'end', maxSteps: 80000, choices: { r_duel: v } });
      offs.forEach(o => o()); J.enabled = false;
      const iY = talks.indexOf('r_duel.yield'), choice = choices.find(c => /^r_duel\.choice\./.test(c.key));
      const feinted = kinds.includes('hitch') || feints.length > 0, charged = kinds.includes('charge');
      const pass = feinted && charged && downs.includes('leader') && iY >= 0 && choice && choice.value === v && r.flags.raid === v && G.save.data.flags.raid === v &&
        (r.flags.haybah | 0) === 0 && talks.includes('r_return.' + v) && r.errors.length === 0;
      ok = ok && pass;
      out[v] = { pass, leaderAttacks: kinds, circleFeints: feints.length, feinted, charged, leaderDown: downs.includes('leader'), yieldLine: iY >= 0, choice: choice && choice.key,
        flag: r.flags.raid, saved: G.save.data.flags.raid, haybah: r.flags.haybah, readLater: talks.includes('r_return.' + v), errors: r.errors };
    }
    return { pass: ok, detail: out };
  }

  // ------------------------------------------------------------------------------------------------ R-06 difficulty
  /** one fight beat with a bot from help `help`, seed `seed`: the natural retry loop runs (defeat → the beat restarts, help + 1) */
  async function fight(kind, { bot, seed, help = 0 }) {
    cleanSave(); resetHelp(); G.state.raidBot = bot; J.enabled = true;
    const id = kind === 'duel' ? 'r_duel' : 'r_wadi.' + kind; C.setHelp(id, help);
    if (kind !== 'duel') G.state.raidWave = kind;
    const tries = []; let n = 0;
    const offs = [on('combat:start', e => { if (e.id === id) { G.rng = mkRng(seed * 977 + n++ * 131); tries.push({ help: e.help, kd: 0, t0: G.time.now }); } }),
      on('combat:knockdown', () => { if (C.active && C.active.id === id && tries.length) { const t = tries[tries.length - 1]; t.kd++; (t.kdBy = t.kdBy || []).push(t.lastKind); } }),
      on('combat:telegraph', e => { if (C.active && C.active.id === id && tries.length) { const t = tries[tries.length - 1]; t.lastKind = e.kind; t.kinds = t.kinds || {}; t.kinds[e.kind] = (t.kinds[e.kind] || 0) + 1; } }),
      on('combat:end', e => { if (e.id === id && tries.length) Object.assign(tries[tries.length - 1], { r: e.result, sec: Math.round(G.time.now - tries[tries.length - 1].t0) }); })];
    const st = []; const offK = on('combat:end', e => { if (e.id === id && C.active === null) st.push(e.result); });
    const r = await H.bot.run(7, kind === 'duel' ? 'r_duel' : 'r_wadi', { until: kind === 'duel' ? 'r_return' : (kind === 3 ? 'r_duel' : 'never'), maxSteps: kind === 3 || kind === 'duel' ? 90000 : 60000,
      choices: { r_duel: 'spare' } });
    offs.forEach(o => o()); offK(); J.enabled = false; G.state.raidWave = 0;
    // a wave < 3 run goes on into the next wave: only this wave's tries count
    return { tries: tries.map(t => (t.r || '?')[0] + t.help + '/kd' + t.kd + '/' + t.sec + 's').join(' '), won: tries.length > 0 && tries[tries.length - 1].r === 'won' || (kind !== 3 && kind !== 'duel' && tries.some(t => t.r === 'won')),
      attacks: tries.map(t => t.kinds), kdBy: tries.map(t => t.kdBy || []),
      lostAtHelp0: tries.filter(t => t.r === 'defeat' && t.help === 0).length, maxHelp: Math.max(0, ...tries.map(t => t.help)), errors: r.errors };
  }
  async function R06() {
    const out = { fencer: [], masherW3: [], masherDuel: [], masherHelp3: [] };
    // the telegraph reader wins every fight without help (three waves and the duel, 2 seeds)
    for (const seed of [1, 2]) {
      cleanSave(); resetHelp(); G.state.raidBot = 'fencer'; J.enabled = true;
      const res = []; let n = 0, t0 = 0, kd = 0, par = 0;
      const offs = [on('combat:start', () => { G.rng = mkRng(seed * 31 + n++); t0 = G.time.now; kd = 0; par = 0; }), on('combat:knockdown', () => kd++), on('combat:parry', () => par++),
        on('combat:end', e => res.push(e.id + ':' + e.result + '@' + (C.helpOf(e.id)) + ' ' + Math.round(G.time.now - t0) + 's kd' + kd + ' parries' + par))];
      const r = await H.bot.run(7, 'r_wadi', { until: 'r_return', maxSteps: 120000, choices: { r_duel: 'spare' } });
      offs.forEach(o => o()); J.enabled = false;
      out.fencer.push({ seed, fights: res, errors: r.errors });
    }
    const fencerOk = out.fencer.every(f => f.fights.length === 4 && f.fights.every(s => /:won@0 /.test(s)));
    // the masher: wave 3 and the duel from help 0 over six seeds — lost at least once there, then won with help (≤ 3)
    const NS = Array.from({ length: +(params.seeds || 6) }, (_, i) => i + 1);
    for (const seed of NS) out.masherW3.push({ seed, ...(await fight(3, { bot: 'masher', seed })) });
    for (const seed of NS) out.masherDuel.push({ seed, ...(await fight('duel', { bot: 'masher', seed })) });
    // never a trap: at help 3 the masher wins every fight (waves 1–3 and the duel, two seeds)
    for (const kind of [1, 2, 3, 'duel']) for (const seed of [7, 8]) { const f = await fight(kind, { bot: 'masher', seed, help: 3 }); out.masherHelp3.push({ kind, seed, tries: f.tries, won: f.won }); }
    const w3Lost = out.masherW3.filter(x => x.lostAtHelp0 > 0).length, duelLost = out.masherDuel.filter(x => x.lostAtHelp0 > 0).length;
    const thenWon = [...out.masherW3, ...out.masherDuel].every(x => x.won && x.maxHelp <= 3 && x.errors.length === 0);
    const help3 = out.masherHelp3.every(x => x.won && /^w/.test(x.tries));
    out.summary = { fencerAllWonAtHelp0: fencerOk, masherLostWave3Seeds: w3Lost + '/' + NS.length, masherLostDuelSeeds: duelLost + '/' + NS.length, masherThenWonWithHelp: thenWon, masherWinsAtHelp3: help3 };
    return { pass: fencerOk && w3Lost >= 1 && duelLost >= 1 && thenWon && help3, detail: out };
  }

  // ------------------------------------------------------------------------------------------------ R-07 budget + frame pacing
  async function R07() {
    const cam = G.camera, THREE = cam.position.constructor;
    async function measure(frames = 24) {
      let calls = 0, tris = 0, skinned = 0, ms = 0, cpu = 0, full = 0; const per = [];
      const Rd = G.renderer, rr = Rd.render, gl = Rd.getContext(); let rms = 0;
      Rd.render = function (a, b) { const t = performance.now(); rr.call(Rd, a, b); rms += performance.now() - t; };
      for (let i = 0; i < frames; i++) {
        H.bot.tick(DT);
        // a whole frame: update + draw submission + the raster itself (gl.finish waits for the GPU — here the software rasterizer)
        const r0 = rms, t = performance.now(); G.loop.render = true; G.loop.tick(DT); const dt = performance.now() - t; gl.finish(); const ft = performance.now() - t; full += ft; per.push(ft); ms += dt; cpu += dt - (rms - r0); await flush();
        const r = G.renderer.info.render; calls = Math.max(calls, r.calls); tris = Math.max(tris, r.triangles);
        if (i === frames - 1) {                            // skinned meshes whose body is in (or at the edge of) the view
          let n = 0; const p = new THREE();
          G.scene.traverseVisible(o => { if (!o.isSkinnedMesh) return; o.getWorldPosition(p); p.y += 0.9; p.project(cam); if (p.z < 1 && Math.abs(p.x) < 1.25 && Math.abs(p.y) < 1.3) n++; });
          skinned = n;
        }
      }
      Rd.render = rr;
      per.sort((a, b) => a - b);
      return { calls, tris, skinned, ms: r2(ms / frames), cpuMs: r2(cpu / frames), frameMs: r2(full / frames), medMs: r2(per[per.length >> 1]), p95Ms: r2(per[Math.floor(per.length * 0.95)]) };
    }
    const moments = {};
    cleanSave(); resetHelp(); G.state.raidBot = 'fencer';
    if (await runTo('r_alarm', () => G.state.mode === 'cine', { fast: false })) { await more(1.5); moments.alarmDust = await measure(); }
    if (await runTo('r_pursuit', () => G.actors.player.mode === 'mounted' && G.time.now > 0, { fast: true })) { await more(2); moments.pursuit = await measure(); }
    if (await runTo('r_rifle', () => C.ui && C.ui.mode === 'rifle', { fast: false })) { moments.rifleAim = await measure(); }
    G.state.raidWave = 3;
    let waveMs = [];
    if (await runTo('r_wadi', () => C.active && C.active.foes.length === 3 && C.active.state === 'fighting', { fast: true })) { await more(1.5); moments.waveOfThree = await measure(); }
    G.state.raidWave = 0;
    if (await runTo('r_duel', () => C.active && C.active.id === 'r_duel', { fast: true })) { await more(1.5); moments.duel = await measure(); }
    if (await runTo('r_return', () => G.state.mode === 'dialogue' && G.actors.caravan.members.length > 0 && Math.hypot(G.actors.player.pos.x, G.actors.player.pos.z + 16) < 30, { fast: true, maxSec: 400 })) moments.returnCamp = await measure();
    // frame cost: the wave of three vs ch3's wolf night (the same software renderer, alternated three times; medians)
    const wolfMs = [];
    for (let k = 0; k < 3; k++) {
      G.state.raidWave = 3;
      if (await runTo('r_wadi', () => C.active && C.active.foes.length === 3 && C.active.state === 'fighting', { fast: true })) { await more(1.0); waveMs.push(await measure(60)); }
      G.state.fastText = true; await H.chapter(3, 'c3_wolves');
      const t0 = performance.now(); while ((G.state.mode === 'loading') && performance.now() - t0 < 120000) { await sleep(20); G.loop.render = false; G.loop.tick(DT); }
      for (let t = 0; t < 30 && !(G.actors.wolves && G.actors.wolves.threat); t += DT) { H.bot.tick(DT); G.loop.render = false; G.loop.tick(DT); await flush(); }
      await more(1.0); wolfMs.push(await measure(60));
    }
    G.state.raidWave = 0;
    // the least-contended of three samples is the best estimate of each scene's own cost on a machine others share
    const best = (a, k) => a.length ? Math.min(...a.map(x => x[k])) : null;
    const worst = Object.values(moments).reduce((m, x) => ({ calls: Math.max(m.calls, x.calls), tris: Math.max(m.tris, x.tris), skinned: Math.max(m.skinned, x.skinned) }), { calls: 0, tris: 0, skinned: 0 });
    const ratio = best(waveMs, 'medMs') && best(wolfMs, 'medMs') ? r2(best(waveMs, 'medMs') / best(wolfMs, 'medMs')) : null;
    const p95Ratio = best(waveMs, 'p95Ms') && best(wolfMs, 'p95Ms') ? r2(best(waveMs, 'p95Ms') / best(wolfMs, 'p95Ms')) : null;
    const cpuRatio = best(waveMs, 'cpuMs') && best(wolfMs, 'cpuMs') ? r2(best(waveMs, 'cpuMs') / best(wolfMs, 'cpuMs')) : null;
    // the gate here is the budget; frame PACING is measured in real time (the game's own RAF loop) by tools/accept_raid.cjs, which
    // joins it into R-07 — these stepped costs (no vsync, software GL) are reported for reference only
    const pass = Object.keys(moments).length >= 6 && worst.calls <= 120 && worst.tris <= 250000 && worst.skinned <= 12;
    return { pass, detail: { tier: G.quality.tier, moments, worst, frame: { waveOfThree: waveMs.map(x => [x.medMs, x.p95Ms, x.cpuMs, x.tris]), wolfNight: wolfMs.map(x => [x.medMs, x.p95Ms, x.cpuMs, x.tris]), ratio, p95Ratio, cpuRatio },
      note: '[median whole-frame ms (update + draw + gl.finish) over 60 frames, p95 ms, CPU ms (update + submission), triangles]; ratio = best median of 3 alternated samples, wave of three / wolf night — SwiftShader (software GL) on a shared 4-CPU machine: relative only' } };
  }

  // ------------------------------------------------------------------------------------------------ R-08 ch2 / ch3 unchanged
  async function R08() {
    const def = G.sys.director.chapters[1].level, T = G.world.terrain;
    const strip = o => (o || []).filter(x => !x.raid);
    const full = { seed: def.seed, ...def.terrain }, bare = { ...full, flats: strip(def.terrain.flats), ridges: strip(def.terrain.ridges), soft: strip(def.terrain.soft), gravel: strip(def.terrain.gravel) };
    const raidFeatures = (def.terrain.flats.length - bare.flats.length) + (def.terrain.ridges.length - bare.ridges.length);
    // the ground where ch2 and ch3 play (their pois, the march, the storm leg east, the camp) — a 4 m grid and every poi
    const pts = [];
    for (let z = -330; z <= 50; z += 4) for (let x = -90; x <= 125; x += 4) pts.push([x, z]);
    const raidPois = ['raidEdge', 'chase1', 'chase2', 'chase3', 'chase4', 'ridgeShooter', 'wadiMouth', 'spur', 'rifleSpot', 'rockFace', 'wadiFoot', 'wadi', 'herdHold', 'homeEdge'];
    for (const k in def.pois) if (!raidPois.includes(k)) pts.push([def.pois[k].x, def.pois[k].z]);
    // staged actors of every ch2 / ch3 beat (cold starts)
    const staged = [];
    for (const n of [2, 3]) for (const b of G.sys.director.chapters[n - 1].beats) {
      G.state.fastText = true; await H.chapter(n, b.id);
      const t0 = performance.now(); while ((G.state.mode === 'loading' || G.state.beat !== b.id) && performance.now() - t0 < 120000) { await sleep(20); G.loop.render = false; G.loop.tick(DT); }
      for (let i = 0; i < 4; i++) { G.loop.render = false; G.loop.tick(DT); await flush(); }
      const add = (id, p) => staged.push({ beat: b.id, id, x: p.x, y: p.y, z: p.z });
      add('player', G.actors.player.pos); for (const a of G.actors.npcs.all) if (!a.riding) add(a.id, a.pos); for (const c of G.actors.camels.all) add(c.id, c.pos);
    }
    const hFull = pts.map(([x, z]) => T.heightAt(x, z)), yFull = staged.map(s => T.heightAt(s.x, s.z));
    T.build(bare);
    const hBare = pts.map(([x, z]) => T.heightAt(x, z)), yBare = staged.map(s => T.heightAt(s.x, s.z));
    T.build(full);
    let diffs = 0, maxD = 0; for (let i = 0; i < pts.length; i++) { const d = Math.abs(hFull[i] - hBare[i]); if (d > 0) diffs++; if (d > maxD) maxD = d; }
    let sdiff = 0; for (let i = 0; i < staged.length; i++) if (yFull[i] !== yBare[i]) sdiff++;
    // the raid's own props (rocks, colliders) exist only in the raid: ch3's level has none of them
    const cols = G.world.props.colliders.filter(c => c.x > 150 && c.x < 240 && c.z > -170 && c.z < -80).length;
    // bot runs of ch2 and ch3 (fast) stay clean
    cleanSave();
    const b2 = await H.bot.run(2, null, { until: 'end', maxSteps: 60000, choices: { c2_ration: 'child' } });
    const b3 = await H.bot.run(3, null, { until: 'end', maxSteps: 60000 });
    const pass = raidFeatures === 3 && diffs === 0 && sdiff === 0 && cols === 0 && b2.errors.length === 0 && !b2.timedOut && b3.errors.length === 0 && !b3.timedOut && b2.chapter !== 2 && b3.chapter !== 3;
    return { pass, detail: { raidTerrainFeatures: raidFeatures, groundPoints: pts.length, heightDiffs: diffs, maxDiff: maxD, stagedActors: staged.length, stagedGroundDiffs: sdiff, raidCollidersInCh3: cols,
      ch2: { beats: b2.log.length, end: b2.beat, errors: b2.errors }, ch3: { beats: b3.log.length, end: b3.beat, errors: b3.errors } } };
  }

  const ALL = { 'R-01': R01, 'R-03': R03, 'R-04': R04, 'R-05': R05, 'R-06': R06, 'R-07': R07, 'R-08': R08,
    'R-09': () => checkPassage(G, { runTo, cleanSave, resetHelp }) };
  for (const id of Object.keys(ALL)) {
    if (!want(id)) continue;
    const t = performance.now();
    try { items[id] = await ALL[id](); } catch (e) { items[id] = { pass: false, detail: 'threw: ' + String(e && e.stack || e).slice(0, 600) }; }
    items[id].wallSec = r2((performance.now() - t) / 1000);
    G.state.raidBot = null; G.state.raidWave = 0; G.state.raidBotMiss = 0; J.enabled = false;
  }
  G.state.fastText = true;
  return { items, errors: H.errors.slice(-6) };
}
