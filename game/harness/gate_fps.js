/**
 * C2-10 + M1-11 frame-rate gate — in-page part (p4_base). tools/gate_fps.cjs loads this scene once per rate and suite:
 *   /harness-gate/harness.html?m=gate_fps&test=1&q=medium&hz=<20|30|60|120>&suite=combat|move[&break=1][&only=K-03,K-04]
 *   → await __harness.api.run()  →  { hz, suite, items | metrics }
 * The simulation is stepped as a device at <hz> steps it: every G.loop.tick(1/60) the checks make (their own 60 Hz clock, also
 * __hs.step) becomes whole ticks of dt = 1/hz through an accumulator — 120 Hz: two ticks of 1/120 per call; 30 Hz: one tick of
 * 1/30 every second call; 20 Hz: one of 1/20 every third call (the loop's dt clamp, i.e. any slower device). Inputs fed between
 * calls are sampled at the next real tick, as on a device; G.time.frame counts real ticks.
 *   suite=combat: accept_combat (K-01…K-13) unchanged, minus K-10 (frame cost, SwiftShader ms) and K-12 (touch layout): neither
 *     depends on the simulation rate.
 *   suite=move: on-foot and riding feel on flat sand (the study's T10 metrics: 0→50/90/99 % run, walk, stop time + slide, 90° turn,
 *     180° flip + carry-on, recenter drift with a diagonal stick, camera lag, camel trot, stop and steering), sampled every call.
 *   hz=rt (move only, page WITHOUT test=1): the real RAF loop runs (variable dt from requestAnimationFrame, drawing off so the
 *     software renderer does not stretch the frames) and the suite samples once per animation frame.
 *   suite=combat also returns `pace` (review R7), per fight id, in combat-clock seconds: the wait from a strike to the next wind-up
 *     (recovery + the attack-token gap + the approach) and the wind-up length (telegraph → strike), with their counts — the fight
 *     pacing that K-02 / K-05 only count, measured directly so a gap counted in ticks shows at every rate.
 *   Movement crossing times (review R6) are interpolated between samples (linear in the sampled value), so they are compared at the
 *     study's ±5 % instead of "± one tick"; the stop to exactly 0 m/s (a snap below 0.02 m/s) stays a tick event.
 * &break=1 plants a deliberately frame-dependent bug, to prove the gate catches one: move → the player is updated with a fixed
 * dt of 1/60 whatever the tick (frame-locked movement); combat → juice.dt (the fight clock of the hero's hook, the raiders and the
 * wolves) advances a fixed 1/60 per tick (frame-counted fight clock). &break=gap (combat, review R7): every attack wait the fight
 * schedules (fight.nextAttack) is scaled by 60·dt — a gap counted in ticks, the reviewer's mutation of combat.js release().
 * &nohitstop=1 (diagnosis): juice.hitStop becomes a no-op, to tell the tick-counted hit-stop (C2-01) from other causes.
 */
import { run as combatRun, assets as combatAssets } from './accept_combat.js';

export const assets = [...new Set([...combatAssets, 'dhari', 'camel'])];
const RAD = 180 / Math.PI;
const r3 = v => Math.round(v * 1000) / 1000;
const angleDelta = (a, b) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };

/** turn every G.loop.tick(dt) into whole ticks of 1/hz (accumulator) */
function installRate(G, hz) {
  const real = G.loop.tick, h = 1 / hz; let acc = 0;
  G.loop.tick = dt => { acc += dt; while (acc >= h - 1e-9) { acc -= h; real(h); } };
  return () => { G.loop.tick = real; };
}

export async function run(G, params) {
  const rt = params.hz === 'rt', hz = rt ? 'rt' : +(params.hz || 60), suite = params.suite || 'combat', brk = params.break === '1', brkGap = params.break === 'gap';
  const H = window.__hs;
  if (!rt) installRate(G, hz);
  if (suite === 'combat') {
    const only = params.only || 'K-01,K-02,K-03,K-04,K-05,K-06,K-07,K-08,K-09,K-11,K-13';
    const api = await combatRun(G, { ...params, only });
    const C = G.sys.combat;
    if (brk) { const J = G.sys.juice, jd = J.dt; J.dt = function () { return jd.call(this, 1 / 60); }; }   // frame-counted fight clock
    if (brkGap) {                                                          // the attack wait counted in ticks (60·dt × the seconds asked)
      const st = C.start; C.start = function (o) {
        const f = st.call(this, o); let v = f.nextAttack;
        Object.defineProperty(f, 'nextAttack', { configurable: true, enumerable: true, get: () => v, set: x => { v = C.clock + (x - C.clock) * 60 * G.time.dt; } });
        return f;
      };
    }
    if (params.nohitstop === '1') G.sys.juice.hitStop = () => {};          // diagnosis only: takes the tick-counted hit-stop (C2-01) out
    const pace = paceMeter(G, C);
    return { hz, suite, run: async () => ({ hz, suite, break: brk ? '1' : brkGap ? 'gap' : false, ...(await api.run()), pace: pace.summary() }) };
  }
  return { hz, suite, run: () => moveSuite(G, H, hz, brk) };
}

/** fight pacing per fight id, in combat-clock seconds (C.clock): strike → next telegraph, and telegraph → strike of the same foe */
function paceMeter(G, C) {
  const per = {}; let fid = null, lastStrike = null; const tele = new Map();
  const P = id => per[id] || (per[id] = { wait: [], windup: [] });
  G.events.on('combat:start', e => { fid = e.id; lastStrike = null; tele.clear(); });
  G.events.on('combat:end', () => { fid = null; lastStrike = null; tele.clear(); });
  G.events.on('combat:telegraph', e => { if (!fid) return; if (lastStrike !== null) P(fid).wait.push(C.clock - lastStrike); lastStrike = null; tele.set(e.foe, C.clock); });
  G.events.on('combat:strike', e => {
    if (!fid) return; lastStrike = C.clock;
    const t = tele.get(e.foe); if (t !== undefined && e.kind !== 'slash2') { P(fid).windup.push(C.clock - t); tele.delete(e.foe); }
  });
  const mean = v => (v.length ? r3(v.reduce((a, b) => a + b, 0) / v.length) : null);
  return { summary: () => Object.fromEntries(Object.entries(per).map(([id, x]) => [id, { waits: x.wait.length, waitMean: mean(x.wait), windups: x.windup.length, windupMean: mean(x.windup) }])) };
}

async function moveSuite(G, H, hz, brk) {
  const T = G.world.terrain, P = G.actors.player, C = G.actors.cam;
  T.build({ seed: 5, duneAmp: 3, duneScale: 90, flats: [{ x: 0, z: 0, r: 70, fall: 30 }] });
  G.world.sky.setPreset('morning'); G.state.mode = 'play';
  P.spawn(0, 0, 0); C.snap();
  if (brk) { const u = P.update; P.update = function () { return u.call(this, 1 / 60); }; }
  const raf = () => new Promise(r => requestAnimationFrame(() => r()));
  const step = hz === 'rt'
    ? async (n = 1) => { G.loop.render = false; for (let i = 0; i < n; i++) await raf(); }
    : async (n = 1) => { G.loop.render = false; for (let i = 0; i < n; i++) { G.loop.tick(1 / 60); for (let k = 0; k < 10; k++) await null; } };
  /** a stick for one call; hold = a tiny look every call keeps the camera from recentring (look idle stays 0) */
  const feed = (x, y, hold = true) => G.input.feed({ move: { x, y }, hold: [], look: hold ? { x: 1e-7, y: 0 } : undefined });
  const M = {};
  const put = (k, v, kind, q = 0) => { M[k] = { v: v === null ? null : r3(v), kind, q }; };
  async function reset(z = 30) { feed(0, 0); P.setScripted(false); P.teleport(0, z, Math.PI); C.yaw = Math.PI; C.snap(); for (let i = 0; i < 40; i++) { feed(0, 0); await step(1); } }
  /** run the stick for `sec`, sampling every call */
  async function sample(sec, x, y, hold = true) {
    const out = []; const t0 = G.time.now;
    while (G.time.now - t0 < sec - 1e-6) { feed(x, y, hold); await step(1); out.push({ t: G.time.now - t0, s: P.speed, yaw: P.yaw, x: P.pos.x, z: P.pos.z, cy: C.yaw }); }
    return out;
  }
  const first = (rows, f) => { const r = rows.find(f); return r ? r.t : null; };            // a tick event (no interpolation)
  /** time the sampled value v(row) first crosses `level` (rising or falling), linear between the two samples around it; the row
   *  before the first sample is the state at t = 0 (v0) */
  const cross = (rows, v, level, v0) => {
    let pt = 0, pv = v0;
    for (const r of rows) { const cv = v(r); if ((pv < level) !== (cv < level) || cv === level) return pv === cv ? r.t : pt + (r.t - pt) * (level - pv) / (cv - pv); pt = r.t; pv = cv; }
    return null;
  };

  // ---- 1. on foot: 0 → run, then release
  await reset();
  const acc = await sample(3, 0, 1); const top = acc[acc.length - 1].s, S = r => r.s;
  put('run.top', top, 'speed'); put('run.t50', cross(acc, S, 0.5 * top, 0), 'time'); put('run.t90', cross(acc, S, 0.9 * top, 0), 'time'); put('run.t99', cross(acc, S, 0.99 * top, 0), 'time');
  const p0 = { x: P.pos.x, z: P.pos.z }, stop = await sample(1.5, 0, 0);
  put('stop.t10', cross(stop, S, 0.1 * top, top), 'time'); put('stop.t0', first(stop, r => r.s === 0), 'event');
  put('stop.slide', Math.hypot(P.pos.x - p0.x, P.pos.z - p0.z), 'dist', top);
  // ---- 2. walk (stick at 0.6)
  await reset();
  const wk = await sample(2.5, 0, 0.6); const wtop = wk[wk.length - 1].s;
  put('walk.top', wtop, 'speed'); put('walk.t90', cross(wk, S, 0.9 * wtop, 0), 'time');
  // ---- 3. 90° turn while running (camera held)
  await reset(); await sample(2, 0, 1);
  const ty0 = P.yaw, tr = await sample(1.5, 1, 0); const yF = tr[tr.length - 1].yaw, off = yaw => Math.abs(angleDelta(yaw, yF)) * RAD;
  put('turn90.t', cross(tr, r => off(r.yaw), 5, off(ty0)), 'time');
  put('turn90.minSpeed', Math.min(...tr.filter(r => r.t <= 0.75).map(r => r.s)), 'speed');
  put('turn90.yaw', Math.abs(angleDelta(Math.PI, yF)) * RAD, 'angle');
  // ---- 4. 180° flip while running (camera held): time, carry-on along the old heading, slowest speed, overshoot
  await reset(); await sample(2, 0, 1);
  const f0 = { x: P.pos.x, z: P.pos.z }, fy0 = P.yaw, fl = await sample(1.5, 0, -1), fF = fl[fl.length - 1].yaw, foff = yaw => Math.abs(angleDelta(yaw, fF)) * RAD;
  put('flip.t', cross(fl, r => foff(r.yaw), 5, foff(fy0)), 'time');
  put('flip.carry', Math.max(0, ...fl.map(r => f0.z - r.z)), 'dist', top);     // heading north = −z
  put('flip.minSpeed', Math.min(...fl.map(r => r.s)), 'speed');
  const fd = fl.find(r => Math.abs(angleDelta(Math.PI, r.yaw)) > 0.1), dir = fd ? Math.sign(angleDelta(Math.PI, fd.yaw)) : 1;   // turn direction
  const fr = fl.findIndex(r => Math.abs(angleDelta(r.yaw, fF)) < 5 / RAD);                                                          // first within 5°
  put('flip.overshoot', fr < 0 ? null : Math.max(0, ...fl.slice(fr).map(r => dir * angleDelta(fF, r.yaw))) * RAD, 'angle');
  // ---- 5. recentre drift: diagonal stick, no look input (the camera recentres behind the hero)
  await reset();
  const dr = await sample(6, 0.7071, 0.7071, false);
  const d0 = dr.findIndex(r => r.t >= 2); let un = 0; for (let i = d0 + 1; i < dr.length; i++) un += angleDelta(dr[i - 1].yaw, dr[i].yaw);
  put('drift.yawRate', un * RAD / (dr[dr.length - 1].t - dr[d0].t), 'rate');
  // ---- 6. camera lag at a steady run (held): camera–hero distance running vs standing
  await reset(); const dIdle = Math.hypot(G.camera.position.x - P.pos.x, G.camera.position.z - P.pos.z);
  await sample(2.5, 0, 1); const dRun = Math.hypot(G.camera.position.x - P.pos.x, G.camera.position.z - P.pos.z);
  put('cam.lag', dRun - dIdle, 'dist', top);                                  // an exponential follow lags ≈ v·dt/2 less at a coarser tick
  // ---- 7. riding: trot, release, steer
  await reset(); feed(0, 0);
  const camel = G.actors.camels.spawn('gate', { x: 0, z: 33 }); P.mount(camel);
  for (let i = 0; i < 60 * 4; i++) { feed(0, 0); await step(1); }
  const rs = P.speed, rd = await sample(5, 0, 1); const rtop = rd[rd.length - 1].s;
  put('ride.top', rtop, 'speed'); put('ride.t90', cross(rd, S, 0.9 * rtop, rs), 'time');
  const steer = await sample(2, 1, 1); let st = 0; for (let i = 1; i < steer.length; i++) st += angleDelta(steer[i - 1].yaw, steer[i].yaw);
  put('ride.steerRate', Math.abs(st) * RAD / (steer[steer.length - 1].t - steer[0].t), 'rate');
  const rs0 = { x: P.pos.x, z: P.pos.z }, rstop = await sample(3, 0, 0);
  put('ride.stop.t10', cross(rstop, S, 0.1 * rtop, rtop), 'time'); put('ride.stop.slide', Math.hypot(P.pos.x - rs0.x, P.pos.z - rs0.z), 'dist', rtop);
  return { hz, suite: 'move', break: brk, metrics: M, frames: G.time.frame, sim: r3(G.time.now), errors: H.errors.slice(-5) };
}
