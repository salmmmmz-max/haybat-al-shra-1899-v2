/**
 * Movement acceptance checks — group p4_move (study §4.1 / §10, tests T1–T9 and T12 that run in simulation), in-page, deterministic
 * (sim time stepped at 1/60 s). Written FIRST, against the code of phase 0: they fail there and pass after M1-01 … M1-09.
 *   node tools/shot.cjs "/harness/harness.html?m=accept_move&test=1&q=medium" --quiet \
 *     --until "window.__harness && (window.__harness.ready || window.__harness.error)" --print "await window.__harness.api.run()"
 *   &only=T1,T4 runs a subset. tools/accept_move.cjs runs this page (+ the frame strips with --strips).
 * Items (thresholds = study §10 unless said):
 *   T1  circle drift: stick 45° then 15°, 6 s each, no look input → |yaw rate| < 1°/s in both (phase 0: −40°/s)
 *   T2  look steering kept: stick forward + a 211 px look drag → hero vs camera ≤ 2°; stick 90° for 6 s then 30° → stick-vs-screen
 *       mismatch ≤ 15° and no inversion (the hero turns toward the stick)
 *   T3  reversal: 180° flip while running → the camera turns < 5° in 1.5 s; a fight: holding left keeps the raider ±20° of the
 *       view centre for 3 s (the combat lock is untouched)
 *   T4  run gate: a thumb wobbling ±5 px around 50 and 44.8 px at 0.85 and 2 Hz (synthetic touch on the real stick) → ≤ 1 run flip in
 *       6 s and ≥ 95 % of the run speed; the gamepad magnitude gets the same hysteresis (0.80 ± 0.09 → ≤ 1 flip)
 *   T5  foot slide: stance-foot ground speed / body speed < 10 % at the run speed; run cadence > walk cadence (phase 0: 42 %)
 *   T6  camel pop / float / skate: saddle height change per tick < 2 cm; stance pads ±2 cm on the sand; stance pad slip < 5 cm,
 *       also while turning (walk 50°/s, pace 40°/s); saddle sideways ≤ ±5 cm at the walk and ≤ ±9 cm at the pace — free and ridden
 *   T7  camel cost: 0 skinned meshes, 1 draw call per camel, ≤ 0.05 ms CPU per camel update
 *   T8  camel control: stick (0.54, 0.84) keeps the pace, turning radius ≤ 7 m; a standing camel turned 180° then left 2 s →
 *       the camera ≤ 10° behind her
 *   T9  speed on screen: ground flow under the subject — pace ≥ 1.15 × the run on foot, gallop ≥ 1.3 ×
 *   S1  settings: «الكاميرا تتبع الحركة» off stops the camera's own turns and is saved; «تقليل الحركة» keeps the FOV at 55°; the
 *       gallop drains 0.30 water / s (M1-09, M1-07, M1-06)
 *   T12 ride / run lock: a 10-minute touch driver (thumb jitter, rim pushes, random releases) makes 0 locks; a release over the
 *       mark locks, a touch steers, pulling back cancels; a story limit (2.4 m/s, no run) still caps a locked camel
 * Strips (?strip=<fwalk|fpace|fgallop|rwalk|rpace|rgallop|kneel|rise|turn>&view=side|34): run() returns { png } — one stride (or the
 * pose) in 12 frames, 2 rows, for the owner and for review (tools/accept_move.cjs --strips).
 */
import * as THREE from 'three';
import { setupArena, ARENA, assets as arenaAssets } from './combat.js';

export const assets = [...new Set([...arenaAssets, 'dhari', 'camel'])];
const DT = 1 / 60, RAD = 180 / Math.PI;
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const wall = ms => new Promise(r => setTimeout(r, ms));
const angleDelta = (a, b) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };
const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

export async function run(G, params) {
  if (params.strip) return { run: () => strip(G, params) };
  const only = params.only ? String(params.only).split(',') : null;
  const want = id => !only || only.includes(id);
  const P = G.actors.player, C = G.actors.cam, T = G.world.terrain;
  let tk = 0;
  async function step(n = 1, before = null) {
    for (let i = 0; i < n; i++) { if (before) before(i); G.loop.render = false; G.loop.tick(DT); for (let k = 0; k < 10; k++) await null; if (++tk % 300 === 0) await wall(0); }
    G.loop.render = true;
  }
  /** stick for this tick; look: true = a tiny look (the camera's look-idle stays 0), a number = radians of yaw look */
  const feed = (x, y, look = false, hold = []) => G.input.feed({ move: { x, y }, hold, look: look === false ? undefined : { x: look === true ? 1e-7 : look, y: 0 } });
  const SP = (await import('../src/actors/player.js')).SPEEDS || { WALK: 2.0, RUN: 5.0, CAMEL_WALK: 2.4, CAMEL_PACE: 5.5, CAMEL_GALLOP: null };
  /** mount with the scripted waits shortened; the loop must tick for the mount to progress */
  async function mountNow(c) { G.state.fastText = true; P.mount(c); for (let i = 0; i < 600 && !(P.mounted === c && P.mode === 'mounted'); i++) await step(1, () => feed(0, 0, true)); G.state.fastText = false; }
  function flat() {
    T.build({ seed: 5, duneAmp: 0.4, duneScale: 90, flats: [{ x: 0, z: 0, r: 260, fall: 40 }] });
    G.world.sky.setPreset('morning', { duration: 0 });
    if (G.world.props.clear) G.world.props.clear();
    G.state.mode = 'play'; G.state.fastText = false;
  }
  async function reset(x = 0, z = 0, yaw = Math.PI) {
    if (P.mounted && P.onLevelUnload) P.onLevelUnload();
    P.setScripted(false); for (const l of P.limits.slice()) l.remove();
    feed(0, 0); P.spawn(x, z, yaw); C.yaw = yaw; C.snap();
    for (let i = 0; i < 30; i++) { feed(0, 0, true); await step(1); }
  }
  const items = {};
  const rec = (id, pass, detail) => { items[id] = { pass: !!pass, detail }; };
  flat(); P.spawn(0, 0, Math.PI); C.snap();
  return { run: async () => { await checks(); return { items, errors: (window.__hs && window.__hs.errors.slice(0, 5)) || [] }; } };
  async function checks() {

  // ---------------------------------------------------------------------------------------------- T1 circle drift
  if (want('T1')) {
    await reset(0, 0, Math.PI);
    const rate = async (deg, sec) => {
      const x = Math.sin(deg / RAD), y = Math.cos(deg / RAD); let y0 = null, acc = 0, prev = P.yaw, t = 0;
      await step(sec * 60, () => feed(x, y)); void y0;
      // measure over the last 4 s of the hold (the first 2 s include the turn onto the new heading)
      const rows = []; prev = P.yaw;
      for (let i = 0; i < 240; i++) { feed(x, y); await step(1); acc += angleDelta(prev, P.yaw); prev = P.yaw; t += DT; rows.push(P.yaw); }
      return acc * RAD / t;
    };
    const w45 = await rate(45, 2), w15 = await rate(15, 2);
    rec('T1', Math.abs(w45) < 1 && Math.abs(w15) < 1, `yaw rate with the stick held, no look: 45° ${r1(w45)}°/s · then 15° ${r1(w15)}°/s (need |ω| < 1°/s; phase 0 measured −40.1°/s)`);
  }

  // ---------------------------------------------------------------------------------------------- T2 look steering, no inversion
  if (want('T2')) {
    await reset(0, 0, Math.PI);
    await step(120, () => feed(0, 1, true));
    const drag = 211 * Math.PI / G.stage.w;                         // the stick's look scale: a full-width drag = 180°
    await step(30, () => feed(0, 1, drag / 30));
    await step(60, () => feed(0, 1, true));
    const dLook = Math.abs(angleDelta(C.yaw, P.yaw)) * RAD;
    await reset(0, 0, Math.PI);
    const mis = sa => Math.abs(angleDelta(-angleDelta(C.yaw, P.yaw), sa)) * RAD;   // hero direction on screen vs the stick's angle
    await step(360, () => feed(1, 0));
    const m90 = mis(Math.PI / 2), yawA = P.yaw, rel0 = angleDelta(C.yaw, P.yaw);
    const x30 = Math.sin(30 / RAD), y30 = Math.cos(30 / RAD);
    let minTurn = 0; let prev = P.yaw, cum = 0;
    for (let i = 0; i < 30; i++) { feed(x30, y30); await step(1); cum += angleDelta(prev, P.yaw); prev = P.yaw; minTurn = Math.min(minTurn, cum); }
    await step(150, () => feed(x30, y30));
    const m30 = mis(30 / RAD), turned = angleDelta(yawA, P.yaw) * RAD, relT = angleDelta(C.yaw, P.yaw);
    // the stick swung 60° toward screen-up: on screen the hero must swing toward it (rel −90° → −30°), never away
    const inverted = minTurn * RAD < -3 || (relT - rel0) * RAD < 0;
    rec('T2', dLook <= 2 && m90 <= 15 && m30 <= 15 && !inverted,
      `forward + 211 px look: hero vs camera ${r1(dLook)}° (≤ 2°) · stick 90° held 6 s: mismatch ${r1(m90)}° · then 30°: ${r1(m30)}° (≤ 15°) · hero turned ${r1(turned)}° (on screen ${r1(rel0 * RAD)}° → ${r1(relT * RAD)}°)${inverted ? ' — INVERTED' : ''}`);
  }

  // ---------------------------------------------------------------------------------------------- T3 reversal + combat lock
  if (want('T3')) {
    await reset(0, 0, Math.PI);
    await step(180, () => feed(0, 1));                                 // run, no look: the camera follows behind
    const c0 = C.yaw; let maxDev = 0;
    for (let i = 0; i < 90; i++) { feed(0, -1); await step(1); maxDev = Math.max(maxDev, Math.abs(angleDelta(c0, C.yaw)) * RAD); }
    const flipCam = Math.abs(angleDelta(c0, C.yaw)) * RAD;
    // a fight: hold the stick left 3 s — the raider stays near the view centre (the soft lock orbits with him)
    let lockWorst = null, lockNote = '';
    try {
      setupArena(G); G.state.mode = 'play';
      const CB = G.sys.combat, R = G.actors.raiders;
      if (CB.active) CB.active.end(); CB.onBeatEnd(); R.clear();
      P.setScripted(false); P.teleport(0, 4, Math.PI); P.equip('sword'); C.yaw = Math.PI; C.snap();
      const F = R.spawn('t3', { model: 'raider', weapon: 'sword', style: 'basic', x: 0, z: 0.5 });
      const f = CB.start({ id: 't3', foes: [F], arena: ARENA }); f.nextAttack = 1e9;
      await step(40, () => feed(0, 0));
      lockWorst = 0; const dir = new THREE.Vector3();
      for (let i = 0; i < 180; i++) {
        feed(-1, 0); await step(1);
        G.camera.getWorldDirection(dir); const fp = F.pos || F.root.position;
        const a = Math.abs(angleDelta(Math.atan2(dir.x, dir.z), Math.atan2(fp.x - G.camera.position.x, fp.z - G.camera.position.z))) * RAD;
        lockWorst = Math.max(lockWorst, a);
      }
      if (CB.active) CB.active.end(); CB.onBeatEnd(); R.clear(); P.equip(null);
    } catch (e) { lockNote = ' (fight: ' + String(e).slice(0, 120) + ')'; }
    flat();
    rec('T3', flipCam < 5 && lockWorst !== null && lockWorst <= 20,
      `180° flip at a run: camera turned ${r1(flipCam)}° in 1.5 s (max ${r1(maxDev)}°; need < 5°, phase 0 −30.6°) · fight, stick held left 3 s: raider ≤ ${lockWorst === null ? '?' : r1(lockWorst)}° off the view centre (≤ 20°)${lockNote}`);
  }

  // ---------------------------------------------------------------------------------------------- T4 run gate (touch + pad)
  if (want('T4')) {
    await reset(0, 0, Math.PI);
    const pad = document.querySelector('.touch .pad');
    const out = []; let fails = 0;
    const R = 56, ox = 240, oy = 250;
    const ev = (type, x, y) => { const e = new PointerEvent(type, { pointerId: 41, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, buttons: type === 'pointerup' ? 0 : 1 }); pad.dispatchEvent(e); };
    for (const [c, f] of [[50, 0.85], [50, 2], [44.8, 0.85], [44.8, 2]]) {
      await reset(0, 0, Math.PI);
      await step(2, () => feed(0, 0, true));
      if (!pad || !G.ui.touch || !G.ui.touch.active) { out.push('touch layer not active'); fails++; break; }
      ev('pointerdown', ox, oy);
      let flips = 0, last = null, sum = 0, n = 0, t = 0;
      for (let i = 0; i < 360; i++) {
        const r = c + 5 * Math.sin(2 * Math.PI * f * t);
        ev('pointermove', ox, oy - r);
        G.input.feed({ look: { x: 1e-7, y: 0 } });
        await step(1); t += DT;
        const run = G.input.held('run');
        if (last !== null && run !== last) flips++; last = run;
        if (t > 1) { sum += P.speed; n++; }
      }
      ev('pointerup', ox, oy - c);
      await step(20, () => feed(0, 0, true));
      const mean = sum / n, ok = flips <= 1 && mean >= 0.95 * SP.RUN;
      if (!ok) fails++;
      out.push(`${c} px ±5 @ ${f} Hz: ${flips} flips, mean ${r2(mean)} m/s`);
    }
    // the gamepad / analog magnitude: the same 0.80 / 0.62 hysteresis
    await reset(0, 0, Math.PI);
    let pflips = 0, plast = null, psum = 0, pn = 0, t = 0;
    for (let i = 0; i < 360; i++) {
      const m = 0.80 + 0.09 * Math.sin(2 * Math.PI * 2 * t); feed(0, m, true); await step(1); t += DT;
      const run = P.running !== undefined ? P.running : P.speed > (SP.WALK + SP.RUN) / 2;
      if (plast !== null && run !== plast) pflips++; plast = run;
      if (t > 1) { psum += P.speed; pn++; }
    }
    const pmean = psum / pn, pok = pflips <= 1 && pmean >= 0.95 * SP.RUN;
    if (!pok) fails++;
    out.push(`analog 0.80 ± 0.09 @ 2 Hz: ${pflips} flips, mean ${r2(pmean)} m/s`);
    rec('T4', fails === 0, out.join(' · ') + ` (need ≤ 1 flip and ≥ 95 % of the run ${SP.RUN} m/s)`);
  }

  // ---------------------------------------------------------------------------------------------- T5 foot slide + cadence
  // D's measure: the ground the legs cover per gait cycle (the clip's stride per cycle, actor.measure) against the ground the body
  // covers in one foot cycle (body speed / the foot's real cycle rate, from the minima of its height) → skate = 1 − stride / travel.
  // Phase 0: 4.35 m of travel per cycle against the run clip's 2.43 m (42–44 %). Also reported: the stance-foot ground speed.
  if (want('T5')) {
    const meas = async (mag, clip) => {
      await reset(0, 0, Math.PI);
      await step(150, () => feed(0, mag, true));
      const b = P.actor.root.getObjectByName('LeftFoot');
      if (!b) return null;
      const ys = [], xs = [], body = []; const v = new THREE.Vector3();
      for (let i = 0; i < 300; i++) {
        feed(0, mag, true); await step(1);
        P.actor.root.updateMatrixWorld(true); b.getWorldPosition(v); ys.push(v.y - T.heightAt(v.x, v.z)); xs.push({ x: v.x, z: v.z }); body.push({ x: P.pos.x, z: P.pos.z });
      }
      const bv = Math.hypot(body[body.length - 1].x - body[0].x, body[body.length - 1].z - body[0].z) / ((body.length - 1) * DT);
      // one contact per gait cycle: the foot goes down below 20 % of its height range after having been above 60 % (hysteresis —
      // a clip played slowly shows two dips per contact, heel and toe)
      const lo = Math.min(...ys), hi = Math.max(...ys), mins = [], slips = []; let up = false;
      for (let i = 1; i < ys.length - 1; i++) { if (ys[i] > lo + 0.6 * (hi - lo)) up = true; else if (up && ys[i] < lo + 0.2 * (hi - lo)) { mins.push(i); up = false; } }
      for (const i of mins) slips.push(Math.hypot(xs[i + 1].x - xs[i - 1].x, xs[i + 1].z - xs[i - 1].z) / (2 * DT));
      const cad = mins.length > 1 ? (mins.length - 1) / ((mins[mins.length - 1] - mins[0]) * DT) : 0;
      const M = P.actor.measure, stride = M && M[clip] ? M[clip].stride : null, travel = cad > 0 ? bv / cad : Infinity;
      return { speed: bv, cadence: cad, travel, stride, skate: stride ? Math.max(0, 1 - stride / travel) : null, footV: median(slips) };
    };
    const walk = await meas(0.6, 'walk'), runm = await meas(1.0, 'run');
    if (!walk || !runm || runm.skate === null) rec('T5', false, 'no foot bones / clip measure');
    else rec('T5', runm.skate < 0.10 && runm.cadence > walk.cadence,
      `run ${r2(runm.speed)} m/s: ${r2(runm.travel)} m of travel per foot cycle vs the clip's ${r2(runm.stride)} m stride → skate ${Math.round(runm.skate * 100)} % (< 10 %; phase 0: 42–44 %), cadence ${r2(runm.cadence)} Hz, stance-foot speed ${r2(runm.footV)} m/s · walk ${r2(walk.speed)} m/s: skate ${Math.round(walk.skate * 100)} %, cadence ${r2(walk.cadence)} Hz, foot ${r2(walk.footV)} m/s (the run's cadence must be above the walk's)`);
  }

  // ---------------------------------------------------------------------------------------------- T6 / T7 camel body
  /** drive a free camel: speed v (m/s), yaw rate w (rad/s), for sec; returns per-tick samples */
  async function camelRun(c, v, w, sec, ridden = false) {
    const rows = []; const sv = new THREE.Vector3(), pads = c.feet ? [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, stance: false })) : null;
    let yaw = c.yaw, x = c.pos.x, z = c.pos.z, sp = c.speed || 0;
    for (let i = 0; i < sec * 60; i++) {
      await step(1, () => { sp += (v - sp) * (1 - Math.exp(-4 * DT)); yaw += w * DT; x += Math.sin(yaw) * sp * DT; z += Math.cos(yaw) * sp * DT; c.place(x, z, yaw); c.setSpeed(sp); if (ridden) feed(0, 0); });
      c.root.updateMatrixWorld(true); c.saddle.getWorldPosition(sv);
      const lx = (sv.x - c.pos.x) * -Math.cos(yaw) + (sv.z - c.pos.z) * Math.sin(yaw);
      const r = { y: sv.y, lx, t: i * DT, gait: c.gait };
      if (pads) { c.feet(pads); r.p = pads.map(p => ({ x: p.x, y: p.y - T.heightAt(p.x, p.z), z: p.z, st: p.stance })); }
      rows.push(r);
    }
    return rows;
  }
  function camelStats(rows, from = 120) {
    const s = rows.slice(from); let pop = 0, hiF = -9, loF = 9, slip = 0; const lxs = s.map(r => r.lx);
    for (let i = 1; i < s.length; i++) pop = Math.max(pop, Math.abs(s[i].y - s[i - 1].y));
    let probe = !!(s[0] && s[0].p);
    if (probe) for (let k = 0; k < 4; k++) {
      let td = null;
      for (const r of s) {
        const p = r.p[k];
        if (p.st) { hiF = Math.max(hiF, p.y); loF = Math.min(loF, p.y); if (!td) td = p; slip = Math.max(slip, Math.hypot(p.x - td.x, p.z - td.z)); } else td = null;
      }
    }
    return { pop, sway: (Math.max(...lxs) - Math.min(...lxs)) / 2, float: probe ? hiF : null, sink: probe ? loF : null, slip: probe ? slip : null };
  }
  if (want('T6')) {
    await reset(30, 30, 0);
    const out = [], fails = [];
    const cases = [['walk', SP.CAMEL_WALK, 0, 0.05], ['pace', SP.CAMEL_PACE, 0, 0.09], ['walk turn 50°/s', SP.CAMEL_WALK, 50 / RAD, null], ['pace turn 40°/s', SP.CAMEL_PACE, 40 / RAD, null]];
    if (SP.CAMEL_GALLOP) cases.push(['gallop', SP.CAMEL_GALLOP, 0, null]);
    for (const [name, v, w, swayMax] of cases) {
      const c = G.actors.camels.spawn('t6', { x: 0, z: -40, yaw: 0 }); c.driven = true;
      const st = camelStats(await camelRun(c, v, w, 7));
      G.actors.camels.remove('t6');
      const f = [];
      if (st.pop >= 0.02) f.push('pop');
      if (st.float === null) f.push('no pad probe'); else { if (st.float > 0.02 || st.sink < -0.02) f.push('float/sink'); if (st.slip >= 0.05) f.push('slip'); }
      if (swayMax && st.sway > swayMax) f.push('saddle sway');
      if (f.length) fails.push(name + ': ' + f.join('+'));
      out.push(`${name} ${r1(v)} m/s: saddle Δy/tick ${r1(st.pop * 100)} cm, pads ${st.float === null ? '—' : r1(st.sink * 100) + '…+' + r1(st.float * 100)} cm, slip ${st.slip === null ? '—' : r1(st.slip * 100)} cm, saddle ±${r1(st.sway * 100)} cm`);
    }
    // ridden: the hero rides her with the stick (walk, then the run gate held = pace)
    try {
      await reset(0, -30, 0);
      const c = G.actors.camels.spawn('t6r', { x: 0, z: -27, yaw: 0 });
      await mountNow(c);
      for (let i = 0; i < 30; i++) { feed(0, 0, true); await step(1); }
      for (const [name, y, swayMax] of [['ridden walk', 0.5, 0.05], ['ridden pace', 1.0, 0.09]]) {
        const rows = []; const sv = new THREE.Vector3(), pads = c.feet ? [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0, stance: false })) : null;
        for (let i = 0; i < 420; i++) {
          feed(0, i % 50 === 0 && y > 0.9 ? 0.5 : y, true); await step(1);          // (a one-tick dip of the stick keeps the pace from breaking into the gallop)
          c.root.updateMatrixWorld(true); c.saddle.getWorldPosition(sv);
          const lx = (sv.x - c.pos.x) * -Math.cos(c.yaw) + (sv.z - c.pos.z) * Math.sin(c.yaw), r = { y: sv.y, lx };
          if (pads) { c.feet(pads); r.p = pads.map(p => ({ x: p.x, y: p.y - T.heightAt(p.x, p.z), z: p.z, st: p.stance })); }
          rows.push(r);
        }
        const st = camelStats(rows, 180), f = [];
        if (st.pop >= 0.02) f.push('pop');
        if (st.float === null) f.push('no pad probe'); else { if (st.float > 0.02 || st.sink < -0.02) f.push('float/sink'); if (st.slip >= 0.05) f.push('slip'); }
        if (st.sway > swayMax) f.push('saddle sway');
        if (f.length) fails.push(name + ': ' + f.join('+'));
        out.push(`${name} ${r1(P.speed)} m/s: saddle Δy/tick ${r1(st.pop * 100)} cm, pads ${st.float === null ? '—' : r1(st.sink * 100) + '…+' + r1(st.float * 100)} cm, slip ${st.slip === null ? '—' : r1(st.slip * 100)} cm, saddle ±${r1(st.sway * 100)} cm`);
      }
      P.onLevelUnload(); G.actors.camels.remove('t6r'); P.spawn(0, 0, 0);
    } catch (e) { fails.push('ridden: ' + String(e).slice(0, 120)); }
    rec('T6', fails.length === 0, out.join(' · ') + (fails.length ? ' · FAIL ' + fails.join(', ') : '') + ' (need Δy < 2 cm, pads ±2 cm, slip < 5 cm, saddle ≤ ±5 walk / ±9 pace)');
  }
  if (want('T7')) {
    await reset(30, 30, 0);
    const cs = []; for (let i = 0; i < 8; i++) { const c = G.actors.camels.spawn('t7_' + i, { x: -20 + i * 5, z: -40, yaw: 0 }); c.driven = true; cs.push(c); }
    let skinned = 0, meshes = 0;
    for (const c of cs) c.root.traverse(o => { if (o.isSkinnedMesh) skinned++; if (o.isMesh && o.visible) meshes++; });
    for (let i = 0; i < 60; i++) for (const c of cs) { c.place(c.pos.x, c.pos.z + 2.4 / 60, 0); c.setSpeed(2.4); c.update(DT); }   // warm the JIT
    const per = [];
    for (let b = 0; b < 5; b++) {
      const t0 = performance.now();
      for (let i = 0; i < 60; i++) for (const c of cs) { c.place(c.pos.x, c.pos.z + 2.4 / 60, 0); c.setSpeed(2.4); c.update(DT); }
      per.push((performance.now() - t0) / (60 * cs.length));
      await wall(0);
    }
    for (let i = 0; i < 8; i++) G.actors.camels.remove('t7_' + i);
    const ms = median(per);
    rec('T7', skinned === 0 && meshes === 8 && ms <= 0.05, `8 walking camels: ${skinned} skinned meshes, ${meshes} meshes (1 draw call each), ${r3(ms)} ms CPU per camel update (median of 5 × 480; need ≤ 0.05)`);
  }

  // ---------------------------------------------------------------------------------------------- T8 camel control
  if (want('T8')) {
    const out = [], fails = [];
    try {
      await reset(0, -30, 0);
      const c = G.actors.camels.spawn('t8', { x: 0, z: -27, yaw: 0 });
      await mountNow(c);
      await step(60, () => feed(0, 1, true));                         // up to the pace (1 s: before the held run zone breaks into the gallop)
      const g0 = c.gait; let lost = 0, n = 0; const pts = [];
      for (let i = 0; i < 360; i++) { feed(0.54, 0.84, true); await step(1); if (i > 120) { n++; if (c.gait !== g0 || P.speed < 0.9 * SP.CAMEL_PACE) lost++; pts.push({ x: c.pos.x, z: c.pos.z, yaw: c.yaw, s: P.speed }); } }
      let turn = 0; for (let i = 1; i < pts.length; i++) turn += Math.abs(angleDelta(pts[i - 1].yaw, pts[i].yaw));
      const w = turn / ((pts.length - 1) * DT), vm = pts.reduce((a, p) => a + p.s, 0) / pts.length, radius = w > 1e-3 ? vm / w : Infinity;
      out.push(`stick (0.54, 0.84) at the ${g0}: gait kept ${Math.round((1 - lost / n) * 100)} % of 4 s at ${r2(vm)} m/s, radius ${r1(radius)} m`);
      if (lost > 0) fails.push('gait lost'); if (!(radius <= 7)) fails.push('radius');
      await step(240, () => feed(0, 0, true));                         // stop
      const y0 = c.yaw; let t = 0;
      while (Math.abs(angleDelta(y0, c.yaw)) < Math.PI * 0.97 && t < 9) { feed(1, 0); await step(1); t += DT; }
      const turned = Math.abs(angleDelta(y0, c.yaw)) * RAD;
      await step(120, () => feed(0, 0));                               // let go: no look input for 2 s
      const behind = Math.abs(angleDelta(C.yaw, c.yaw)) * RAD;
      out.push(`standing turn ${r1(turned)}° in ${r1(t)} s (${r1(turned / Math.max(t, 1e-3))}°/s), camera ${r1(behind)}° off her heading 2 s later (≤ 10°)`);
      if (turned < 170) fails.push('standing turn'); if (behind > 10) fails.push('camera not behind');
      P.onLevelUnload(); G.actors.camels.remove('t8'); P.spawn(0, 0, 0);
    } catch (e) { fails.push(String(e).slice(0, 160)); }
    rec('T8', fails.length === 0, out.join(' · ') + (fails.length ? ' · FAIL ' + fails.join(', ') : ''));
  }

  // ---------------------------------------------------------------------------------------------- T9 speed on screen
  if (want('T9')) {
    const v = new THREE.Vector3(), H = G.renderer.domElement.clientHeight || 390;
    const flow = async (sec, f) => {
      let sum = 0, n = 0;
      for (let i = 0; i < sec * 60; i++) {
        const sub = P.mounted ? P.mounted.pos : P.pos, gx = sub.x, gz = sub.z, gy = T.heightAt(gx, gz);
        G.camera.updateMatrixWorld(); v.set(gx, gy, gz).project(G.camera); const ax = v.x, ay = v.y;
        f(); await step(1);
        G.camera.updateMatrixWorld(); v.set(gx, gy, gz).project(G.camera);
        sum += Math.hypot((v.x - ax) * H * G.camera.aspect / 2, (v.y - ay) * H / 2) / DT; n++;
      }
      return sum / n;
    };
    const out = []; let pass = true;
    try {
      await reset(0, 0, Math.PI);
      await step(150, () => feed(0, 1));
      const run = await flow(2, () => feed(0, 1)), runS = P.speed;
      await reset(0, -30, 0);
      const c = G.actors.camels.spawn('t9', { x: 0, z: -27, yaw: 0 });
      await mountNow(c);
      await step(30, () => feed(0, 0, true));
      // the pace: the stick dips below the run gate for one tick each second, so the held run zone never breaks into the gallop
      let n9 = 0; const dip = () => feed(0, ++n9 % 50 === 0 ? 0.5 : 1);
      const ride = async (lab, sec, f9) => { await step(sec * 60, f9); const f = await flow(1.5, f9); out.push(`${lab} ${r1(P.speed)} m/s ${Math.round(f)} px/s (${r2(f / run)}×)`); return f / run; };
      const kp = await ride('pace', 3, dip);
      if (!(kp >= 1.15)) pass = false;
      if (SP.CAMEL_GALLOP) { const kg = await ride('gallop', 4, () => feed(0, 1)); if (!(kg >= 1.3)) pass = false; } else { out.push('no gallop'); pass = false; }
      out.unshift(`run on foot ${r1(runS)} m/s ${Math.round(run)} px/s`);
      P.onLevelUnload(); G.actors.camels.remove('t9'); P.spawn(0, 0, 0);
    } catch (e) { pass = false; out.push(String(e).slice(0, 160)); }
    rec('T9', pass, out.join(' · ') + ' (ground flow under the subject; need pace ≥ 1.15×, gallop ≥ 1.3× the run)');
  }

  // ---------------------------------------------------------------------------------------------- S1 settings + W1 gallop water
  // S1 (M1-09 / M1-07): «الكاميرا تتبع الحركة» off → a standing camel turned 90° leaves the camera where it was; the choice is in the
  // saved settings (localStorage, survives a reload); «تقليل الحركة» on → the FOV stays 55° at the gallop
  // W1 (M1-06): galloping drains 0.30 / s (the pace keeps 0.16)
  if (want('S1') || want('W1')) {
    const out = [], fails = [];
    try {
      await reset(0, -30, 0);
      const c = G.actors.camels.spawn('s1', { x: 0, z: -27, yaw: 0 });
      await mountNow(c);
      const S = G.save.settings, keep = { f: S.camFollow, r: S.reduceMotion };
      S.camFollow = false; G.save.commit();
      const saved = (() => { try { return JSON.parse(localStorage.getItem('hs1899.save.v1')).settings.camFollow; } catch { return 'n/a'; } })();
      const cy0 = C.yaw; let t = 0; while (Math.abs(angleDelta(0, c.yaw)) < Math.PI / 2 && t < 6) { feed(1, 0); await step(1); t += DT; }
      await step(150, () => feed(0, 0));
      const moved = Math.abs(angleDelta(cy0, C.yaw)) * RAD;
      S.camFollow = keep.f !== undefined ? keep.f : true; G.save.commit();
      out.push(`follow off: camera moved ${r1(moved)}° while she turned ${r1(Math.abs(angleDelta(0, c.yaw)) * RAD)}°, saved camFollow=${saved}`);
      if (moved > 2 || saved !== false) fails.push('camFollow');
      S.reduceMotion = true;
      await step(300, () => feed(0, 1));                                  // up to the gallop
      const fovR = G.camera.fov, gait = c.gait, rate = G.sys.survival.drainRate;
      S.reduceMotion = keep.r || false;
      await step(60, () => feed(0, 1)); const fovN = G.camera.fov;
      out.push(`reduce motion on: FOV ${r1(fovR)}° at the ${gait} (off: ${r1(fovN)}°)`);
      if (Math.abs(fovR - 55) > 0.6) fails.push('reduceMotion');
      out.push(`water at the ${gait} ${r2(P.speed)} m/s: ${r2(rate)} / s`);
      if (want('W1') && (gait !== 'gallop' || Math.abs(rate - 0.30) > 0.005)) fails.push('gallop drain');
      P.onLevelUnload(); G.actors.camels.remove('s1'); P.spawn(0, 0, 0);
    } catch (e) { fails.push(String(e).slice(0, 160)); }
    rec('S1', fails.length === 0, out.join(' · ') + (fails.length ? ' · FAIL ' + fails.join(', ') : ''));
  }

  // ---------------------------------------------------------------------------------------------- T12 run / ride lock
  if (want('T12')) {
    const out = [], fails = [];
    const pad = document.querySelector('.touch .pad');
    const R = 56;
    const ev = (type, x, y, id = 42) => pad.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    const locked = () => !!G.input.cruise;
    try {
      // (a) 10 minutes of a jittery thumb: on foot and riding, steering, rim pushes (≤ 1.3 R), releases anywhere but on purpose
      await reset(0, 0, Math.PI);
      const c = G.actors.camels.spawn('t12', { x: 3, z: 3, yaw: 0 });
      let locks = 0, wasL = false, down = false, ang = 0, rad = 0, ox = 240, oy = 250, hold = 0;
      const rnd = (() => { let s = 12345; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
      for (let i = 0; i < 600 * 60; i++) {
        if (i === 300 * 60) { await mountNow(c); }
        if (!down && rnd() < 0.02) { down = true; ox = 140 + rnd() * 200; oy = 180 + rnd() * 140; ev('pointerdown', ox, oy); ang = (rnd() - 0.5) * 1.6; rad = 0; hold = 1 + rnd() * 6; }
        if (down) {
          hold -= DT; const want2 = hold > 0.6 ? (0.6 + rnd() * 0.7) * R : 0.4 * R; rad += (want2 - rad) * 0.15; ang += (rnd() - 0.5) * 0.08;
          const jx = (rnd() - 0.5) * 10, jy = (rnd() - 0.5) * 10;
          ev('pointermove', ox + Math.sin(ang) * rad + jx, oy - Math.cos(ang) * rad + jy);
          if (hold <= 0) { ev('pointerup', ox + Math.sin(ang) * rad, oy - Math.cos(ang) * rad); down = false; }
        }
        G.input.feed({ look: { x: 1e-7, y: 0 } });
        G.loop.render = false; G.loop.tick(DT); if (i % 4 === 0) { for (let k = 0; k < 10; k++) await null; } if (i % 600 === 0) await wall(0);
        const l = locked(); if (l && !wasL) locks++; wasL = l;
        if (Math.abs(P.pos.x) > 200 || Math.abs(P.pos.z) > 200) P.teleport(0, 0);
      }
      if (down) ev('pointerup', ox, oy);
      out.push(`10-min jitter driver (5 on foot + 5 riding): ${locks} locks`);
      if (locks) fails.push('false locks');
      // (b) the deliberate gesture: past the rim onto the mark (1.35 R up), release → locked; a touch steers; pulling back cancels
      for (let i = 0; i < 60; i++) { feed(0, 0, true); await step(1); }
      ev('pointerdown', 240, 250, 43);
      for (let k = 1; k <= 20; k++) { ev('pointermove', 240, 250 - 1.35 * R * k / 20, 43); feed(0, 0, true); await step(1); }
      await step(30, () => G.input.feed({ look: { x: 1e-7, y: 0 } }));
      ev('pointerup', 240, 250 - 1.35 * R, 43);
      await step(120, () => G.input.feed({ look: { x: 1e-7, y: 0 } }));
      const l1 = locked(), s1 = P.speed, gait1 = c.gait;
      ev('pointerdown', 240, 250, 44); for (let k = 1; k <= 10; k++) { ev('pointermove', 240 + 3 * k, 250, 44); await step(1); }
      const y0 = c.yaw; await step(60, () => G.input.feed({ look: { x: 1e-7, y: 0 } }));
      const steered = Math.abs(angleDelta(y0, c.yaw)) * RAD, l2 = locked();
      for (let k = 1; k <= 10; k++) { ev('pointermove', 240, 250 + 4 * k, 44); await step(1); }
      await step(20, () => G.input.feed({ look: { x: 1e-7, y: 0 } }));
      const l3 = locked(); ev('pointerup', 240, 290, 44);
      out.push(`release on the mark: locked ${l1} (${gait1} ${r1(s1)} m/s) · a touch steers ${r1(steered)}° and keeps it ${l2} · pull back: locked ${l3}`);
      if (!l1 || !l2 || l3 || steered < 5) fails.push('lock gesture');
      // (c) a story limit wins over the lock
      const lim = P.limit('t12', { speed: 2.4, run: false });
      ev('pointerdown', 240, 250, 45); for (let k = 1; k <= 20; k++) { ev('pointermove', 240, 250 - 1.35 * R * k / 20, 45); await step(1); }
      await step(30); ev('pointerup', 240, 250 - 1.35 * R, 45);
      let top = 0; for (let i = 0; i < 300; i++) { G.input.feed({ look: { x: 1e-7, y: 0 } }); await step(1); top = Math.max(top, P.speed); }
      lim.remove();
      out.push(`under a 2.4 m/s no-run limit the lock rides at ≤ ${r2(top)} m/s`);
      if (top > 2.45) fails.push('limit');
      ev('pointerdown', 240, 250, 46); for (let k = 1; k <= 10; k++) { ev('pointermove', 240, 250 + 4 * k, 46); await step(1); } ev('pointerup', 240, 290, 46);
      P.onLevelUnload(); G.actors.camels.remove('t12'); P.spawn(0, 0, 0);
    } catch (e) { fails.push(String(e).slice(0, 160)); }
    rec('T12', fails.length === 0, out.join(' · ') + (fails.length ? ' · FAIL ' + fails.join(', ') : ''));
  }

  }
}

// ------------------------------------------------------------------------------------------------ frame strips
async function strip(G, p) {
  const T = G.world.terrain, P = G.actors.player, kind = p.strip, view = p.view || 'side';
  T.build({ seed: 5, duneAmp: 0, duneScale: 90, flats: [{ x: 0, z: 0, r: 400, fall: 40 }] });
  G.world.sky.setPreset('morning', { duration: 0 }); if (G.world.props.clear) G.world.props.clear();
  G.state.mode = 'play'; G.state.fastText = false;
  if (G.ui.hud && G.ui.hud.show) G.ui.hud.show({ eye: false, water: false, strip: false });
  const step = async (n = 1, render = false) => { for (let i = 0; i < n; i++) { G.loop.render = render && i === n - 1; G.loop.tick(DT); for (let k = 0; k < 10; k++) await null; } G.loop.render = true; };
  const SP = (await import('../src/actors/player.js')).SPEEDS || { CAMEL_WALK: 2.4, CAMEL_PACE: 5.5, CAMEL_GALLOP: 5.5 };
  const speed = /walk|turn/.test(kind) ? SP.CAMEL_WALK : /pace/.test(kind) ? SP.CAMEL_PACE : /gallop/.test(kind) ? (SP.CAMEL_GALLOP || SP.CAMEL_PACE) : 0;
  const ridden = kind[0] === 'r' && kind !== 'rise';
  P.spawn(60, 60, 0);
  const c = G.actors.camels.spawn('strip', { x: 0, z: 0, yaw: 0 }); c.driven = true;
  if (ridden) { G.state.fastText = true; P.mount(c); for (let i = 0; i < 600 && !(P.mounted === c && P.mode === 'mounted'); i++) await step(1); G.state.fastText = false; c.ridden = true; }
  let x = 0, z = 0, yaw = 0, sp = 0;
  const cam = G.camera, fr = [], N = 12;
  const W = 420, Hh = 300, canvas = document.createElement('canvas'); canvas.width = W * 6; canvas.height = Hh * 2;
  const g2 = canvas.getContext('2d');
  const CP = new THREE.Vector3(), CL = new THREE.Vector3();
  const look = () => {
    const d = 8.5, h = 1.6, gy = T.heightAt(c.pos.x, c.pos.z); c.root.updateMatrixWorld(true);
    if (view === 'side') CP.set(c.pos.x + d * Math.cos(yaw), gy + h, c.pos.z - d * Math.sin(yaw));
    else if (view === 'rear') CP.set(c.pos.x - Math.sin(yaw) * 7.5, gy + 4.2, c.pos.z - Math.cos(yaw) * 7.5);
    else CP.set(c.pos.x + d * 0.7 * Math.cos(yaw) + Math.sin(yaw) * d * 0.55, gy + h * 1.8, c.pos.z - d * 0.7 * Math.sin(yaw) + Math.cos(yaw) * d * 0.55);
    CL.set(c.pos.x, gy + 1.4, c.pos.z);
  };
  const advance = () => { sp += (speed - sp) * (1 - Math.exp(-3 * DT)); if (kind === 'turn' || kind === 'rturn') yaw += 45 / RAD * DT; x += Math.sin(yaw) * sp * DT; z += Math.cos(yaw) * sp * DT; c.place(x, z, yaw); c.setSpeed(sp); if (ridden) G.input.feed({ move: { x: 0, y: 0 } }); };
  G.actors.cam.cut(() => CP, () => CL, p.fov ? +p.fov : 27);                        // the follow rig holds our lens (it follows the camel)
  const shot = async () => { look(); G.loop.render = true; G.loop.tick(0); const i = fr.length; const img = new Image(); img.src = G.renderer.domElement.toDataURL('image/png'); await img.decode(); fr.push(img); void i; };
  if (kind === 'kneel' || kind === 'rise') {
    if (kind === 'rise') { await c.pose('kneel', { duration: 0 }); await step(30); }
    const dur = kind === 'kneel' ? 2.4 : 2.0; const pr = c.pose(kind, { duration: dur });
    for (let i = 0; i < N; i++) { await step(Math.round(dur * 60 / (N - 1)) || 1, false); await shot(); }
    await pr;
  } else {
    for (let i = 0; i < 360; i++) { advance(); await step(1, false); }
    const per = c.stridePeriod ? c.stridePeriod() : 0.8;               // one stride
    const ticks = Math.max(1, per * 60 / N);
    let acc = 0;
    for (let i = 0; i < N; i++) {
      acc += ticks; const n = Math.round(acc); acc -= n;
      for (let k = 0; k < n; k++) { advance(); await step(1, false); }
      await shot();
    }
  }
  fr.forEach((img, i) => g2.drawImage(img, (img.width - W) / 2, (img.height - Hh) / 2, W, Hh, (i % 6) * W, Math.floor(i / 6) * Hh, W, Hh));
  g2.fillStyle = '#000'; g2.font = '20px sans-serif'; g2.fillText(`${kind} ${view} ${speed} m/s`, 8, 24);
  return { png: canvas.toDataURL('image/png'), frames: fr.length };
}
