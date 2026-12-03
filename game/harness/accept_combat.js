/**
 * Acceptance checks — group p2_combat (K-01 … K-13) + p4_combat (K-14 feel matrix · K-15 «التنحّي» · K-16 telegraph colours, early
 * glint, shake · K-17 difficulty, saved help, the offer), in-page, deterministic (sim time stepped at 1/60 s, seeded rng).
 *   node tools/shot.cjs "/harness/harness.html?m=accept_combat&test=1&q=medium" --quiet \
 *     --until "window.__harness && (window.__harness.ready || window.__harness.error)" --print "await window.__harness.api.run()"
 * &only=K-01,K-03 runs a subset. Every item encodes what the fight SHOWED (clips that played, glint on screen, time scale,
 * events, distances), not only that code ran. tools/accept_combat.cjs adds real touch on a phone context (K-04 flick / drag,
 * K-12 layouts, K-11 vibrate on Android vs iOS user agents) and runs this page too.
 * Bots (also used by the arena checks): fencer = reacts to a telegraph after 0.25 s, guards 0.1 s before the impact (parry),
 * counters, strikes foes in recovery, dodges the leader's charge · masher = strike every 0.15 s, walks in, never guards.
 */
import * as THREE from 'three';
import { setupArena, ARENA, assets as arenaAssets } from './combat.js';
import { createShake } from '../src/systems/shake.js';

export const assets = arenaAssets;
const DT = 1 / 60;
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const wall = ms => new Promise(r => setTimeout(r, ms));

export async function run(G, params) {
  G.sys.combat.installQte((await import('../src/systems/qte.js')).createQte);   // p6_motion: the QTE / the matchlock are installed by their users
  G.sys.combat.installRifle((await import('../src/systems/rifle.js')).createRifle);
  const H = window.__hs;
  const only = params.only ? String(params.only).split(',') : null;
  const want = id => !only || only.includes(id);
  const C = G.sys.combat, R = G.actors.raiders, J = G.sys.juice, W = G.actors.wolves, pl = G.actors.player;
  let tk = 0;
  async function step(n = 1, render = false, dt = DT) {
    for (let i = 0; i < n; i++) { G.loop.render = render && i === n - 1; G.loop.tick(dt); for (let k = 0; k < 10; k++) await null; if (++tk % 300 === 0) await wall(0); }
    G.loop.render = true;
  }
  const idle = () => G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
  const on = (n, f) => G.events.on(n, f);
  const items = {};
  setupArena(G);
  G.state.mode = 'play';

  /** a clean arena: no fight, no foes, Dhari at the centre facing north (−z) */
  async function fresh({ juice = false } = {}) {
    if (C.active) C.active.end();
    C.onBeatEnd(); W.clear(); R.clear();
    G.state.fastText = false; J.enabled = juice; J.reset();
    pl.setScripted(false); pl.teleport(0, 4, Math.PI); pl.equip('sword'); G.actors.cam.yaw = Math.PI; G.actors.cam.snap();
    idle(); await step(2);
  }
  const spawn = (id, o) => R.spawn(id, { model: 'raider', weapon: 'sword', style: 'basic', ...o });
  const front = d => ({ x: 0, z: 4 - d });       // d metres in front of Dhari (he faces −z)

  // ------------------------------------------------------------------------------------------------ bots
  function fencer({ react = 0.25, aggressive = true, strike = true } = {}) {
    const plans = []; let lastTap = -9, counterUntil = -9;
    const offs = [
      on('combat:telegraph', e => {
        const now = C.clock, impact = now + e.in;
        if (e.kind === 'charge') plans.push({ t: impact - 0.16, dodge: true, foe: e.foe });
        else plans.push({ t: Math.max(now + react, impact - 0.1), until: impact + (e.kind === 'double' ? 0.55 : 0.22), foe: e.foe });
      }),
      on('combat:parry', () => { counterUntil = C.clock + C.TIMING.counter; }),   // the counter: strike while the real window is open
    ];
    return {
      tick() {
        const now = C.clock, f = C.active; let guard = false, dodge = null;
        for (let i = plans.length - 1; i >= 0; i--) {
          const p = plans[i];
          if (p.dodge) { if (now >= p.t) { dodge = { x: 1, y: 0 }; plans.splice(i, 1); } continue; }
          if (now >= p.t && now < p.until) guard = true;
          if (now >= p.until || (p.foe && p.foe.state === 'stagger' && now > p.t + 0.05)) plans.splice(i, 1);
        }
        const press = [];
        let move = { x: 0, y: 0 };
        if (f && !guard) {
          const P = pl.pos; let near = null, nd = 1e9;
          for (const F of f.foes) { if (F.out) continue; const d = Math.hypot(F.pos.x - P.x, F.pos.z - P.z); if (d < nd) { nd = d; near = F; } }
          const soon = plans.some(p => p.dodge || p.t - now < 0.45);        // a charge coming: hold the ground (its `in` assumes Dhari stands)
          if (near) {
            const open = near.state === 'recover' || near.state === 'stagger' || C.player.counter;
            const dodging = plans.some(p => p.dodge);                       // never swing into a charge: the dodge is planned
            if (strike && !dodging && now - lastTap > 0.24 && nd < 2.3 && (open || now < counterUntil || (aggressive && !soon && near.state !== 'guard'))) { press.push('strike'); lastTap = now; }
            if (nd > 2.1 && !soon) move = { x: 0, y: 0.8 };
          }
        }
        G.input.feed({ move, hold: guard ? ['guard'] : [], press, dodge: dodge || undefined });
      },
      off() { offs.forEach(o => o()); },
    };
  }
  function masher() {
    let last = -9;
    return {
      tick() {
        const now = C.clock, f = C.active, P = pl.pos; const press = []; let move = { x: 0, y: 0 };
        if (now - last >= 0.15) { press.push('strike'); last = now; }
        if (f) { let nd = 1e9; for (const F of f.foes) if (!F.out) nd = Math.min(nd, Math.hypot(F.pos.x - P.x, F.pos.z - P.z)); if (nd > 1.8 && nd < 1e8) move = { x: 0, y: 0.8 }; }
        G.input.feed({ move, hold: [], press });
      },
      off() {},
    };
  }
  /** run a fight with a bot until it resolves (or `max` s); returns { res, t } */
  async function botFight(fight, bot, max = 120, each) {
    let res = null; fight.done.then(r => { res = r; }, () => {});
    let n = 0;
    while (!res && n++ < max * 60) { bot.tick(); await step(1); if (each) each(); }
    bot.off(); idle();
    return res || { result: 'timeout', ...fight.stats };
  }

  // ------------------------------------------------------------------------------------------------ K-01
  async function K01() {
    await fresh();
    const F = spawn('k1', { x: 0, z: 2.2, yaw: 0 }); F.guard = () => false;           // a raider who never guards
    const f = C.start({ id: 'k01', foes: [F], arena: ARENA }); f.nextAttack = 1e9;      // and never attacks
    await step(30);
    const clips = [], swings = [], hits = [];
    const o1 = on('combat:swing', e => swings.push(e.combo)), o2 = on('combat:hit', e => { if (e.on !== 'player') hits.push(e.kind); });
    const tap = async () => { G.input.feed({ hold: [], press: ['strike'] }); await step(1); };
    // three taps 0.25 s apart: the chain
    for (let k = 0; k < 3; k++) { await tap(); for (let i = 0; i < 14; i++) { const c = pl.actor.clip; if (clips[clips.length - 1] !== c) clips.push(c); await step(1); } }
    for (let i = 0; i < 50; i++) { const c = pl.actor.clip; if (clips[clips.length - 1] !== c) clips.push(c); await step(1); }
    const poise3 = F.poise;
    // the fourth strike knocks him down
    let downT = null, yieldT = null; const t0 = G.time.now;
    const o3 = on('combat:down', () => { downT = G.time.now - t0; }), o4 = on('combat:yield', () => { yieldT = G.time.now - t0; });
    await tap();
    let hips = null; F.actor.root.traverse(o => { if (o.name === 'Hips') hips = o; });
    const hy = [], held = [];
    for (let i = 0; i < 60 * 3.2; i++) {
      await step(1);
      if (downT !== null && hips) { const v = hips.getWorldPosition(new THREE.Vector3()); const gy = G.world.terrain.heightAt(v.x, v.z); const t = G.time.now - t0 - downT; if (t > 0.95 && t < 1.6) { hy.push(v.y - gy); held.push(F.actor.clip); } }
    }
    o1(); o2(); o3(); o4();
    const order = clips.filter(c => c === 'slash' || c === 'slash2' || c === 'thrust');
    const ok = order.join(',') === 'slash,slash2,thrust' && swings.slice(0, 3).join(',') === '1,2,3' && poise3 === 25 && downT !== null && hy.length > 0 &&
      Math.max(...hy) < 0.5 && held.every(c => c === 'down') && yieldT !== null && F.state === 'yielded' && F.actor.clip === 'situp';   // p6_motion: he sits up from the fall (Stand_Up1's sit-up, held), no crossfade to the made sit
    return { pass: ok, detail: { clipsPlayed: order, swings: swings.slice(0, 4), hitsOnFoe: hits, poiseAfter3: poise3, downAfterStrike4: downT !== null ? r2(downT) : null,
      hipsWhileDown: hy.length ? [r2(Math.min(...hy)), r2(Math.max(...hy))] : null, clipWhileDown: [...new Set(held)], yieldAt: yieldT !== null ? r2(yieldT) : null, state: F.state, clip: F.actor.clip } };
  }

  // Give a rate comparison its own seeded arena, including when other cases ran first.
  async function withFightSeed(key, run) {
    const previous = G.rng;
    G.rng = previous.fork(key);
    try { return await run(); } finally { G.rng = previous; }
  }

  // ------------------------------------------------------------------------------------------------ K-02
  async function K02() {
    await fresh({ juice: true });
    const foes = [spawn('a', { x: -4, z: -1 }), spawn('b', { x: 4, z: -1, tint: 0xb4c0ff }), spawn('c', { x: 0, z: -4, style: 'feinter', tint: 0xf0d0b0 }),
      R.spawn('L', { model: 'leader', x: 0, z: 10, style: 'leader' })];
    const f = C.start({ id: 'k02', foes, arena: ARENA, maxAttackers: 1 });
    const tele = new Map(), rows = []; let bad = 0, glintOK = 0, glintN = 0;
    const o1 = on('combat:telegraph', e => tele.set(e.foe.id, { t: C.clock, in: e.in, kind: e.kind, glint: 0, cres: 0, ticks: 0, onScreen: 0 }));
    const o2 = on('combat:strike', e => {
      const T = tele.get(e.foe.id); if (!T) { bad++; rows.push({ foe: e.foe.id, kind: e.kind, tele: null }); return; }
      const dt = C.clock - T.t, min = e.foe.style === 'leader' ? 0.45 : 0.5;
      const ok = e.kind === 'slash2' ? dt >= min + 0.3 : dt >= min - 1e-3;
      if (e.kind === 'slash2' || e.kind === 'charge') { if (!ok) bad++; rows.push({ foe: e.foe.id, kind: e.kind, tele: r2(dt) }); return; }
      const gs = T.glint * DT, cs = T.cres * DT, need = Math.min(0.42, dt - 0.08);   // glint and crescent shown through (nearly) the whole wind-up
      glintN++; if (gs >= need && cs >= need) glintOK++;
      if (!ok || gs < need || cs < need) bad++;
      if (rows.length < 40) rows.push({ foe: e.foe.id, kind: e.kind, tele: r2(dt), glintSecs: r2(gs), crescentSecs: r2(cs), onScreen: r2(T.ticks ? T.onScreen / T.ticks : 0) });
    });
    const bot = fencer({ strike: false });                              // guards only: nobody falls, every foe keeps striking for 75 s
    const v = new THREE.Vector3();
    await botFight(f, bot, 75, () => {
      for (const F of foes) if (F.state === 'windup') {
        const T = tele.get(F.id); if (!T) continue; T.ticks++;
        if (F.slot && F.slot.glint.visible && F.slot.glint.material.opacity > 0.5) T.glint++;
        if (F.slot && F.slot.cres.visible) T.cres++;
        F.slot.glint.getWorldPosition(v); v.project(G.camera); if (v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) T.onScreen++;
      }
    });
    o1(); o2();
    const n = rows.length;
    return { pass: glintN >= 12 && bad === 0, detail: { strikes: n, windups: glintN, telegraphedWithGlintAndCrescent: glintOK, violations: bad, kinds: [...new Set(rows.map(r => r.kind))], sample: rows.slice(0, 12) } };
  }

  // ------------------------------------------------------------------------------------------------ K-03
  async function K03() {
    await fresh({ juice: true });
    const F = spawn('k3', { x: 0, z: 2.4, yaw: 0 }); F.guard = () => false;
    const f = C.start({ id: 'k03', foes: [F], arena: ARENA });
    const out = {};
    async function oneStrike(early, counterTap = false) {
      let tele = null, parry = false, block = false, hit = false, scaleLow = 0, staggered = false, counterOpen = false, prevP = C.player.poise, drop = null, parryT = null, tapped = false, cKind = null, cDmg = 0, fp = 0, minScale = 1, stopT = 0, ms0 = J.stats.stopMs;
      const req = new Set(), hs = J.hitStop; J.hitStop = function (ms, v) { req.add(ms); return hs.call(J, ms, v); };   // C2-01: the freezes asked for
      const oc = on('combat:hit', e => { if (e.on !== 'player' && tapped && cKind === null) { cKind = e.kind; cDmg = fp - F.poise; } });
      const o = [on('combat:telegraph', e => { if (!tele) tele = { t: C.clock, in: e.in, kind: e.kind }; }), on('combat:parry', () => { parry = true; }),
        on('combat:hit', e => { if (e.on === 'player') { if (e.kind === 'block') { block = true; if (drop === null) drop = prevP - C.player.poise; } else hit = true; } })];
      let n = 0;
      while ((F.busy || C.player.state !== 'ready') && n++ < 600) { idle(); await step(1); }   // start between two attacks
      tele = null; hit = false; block = false; drop = null; ms0 = J.stats.stopMs; req.clear();
      const p0 = C.player.poise;
      while (!tele && n++ < 1200) { idle(); await step(1); }
      if (!tele) { o.forEach(x => x()); return { error: 'no telegraph' }; }
      const impact = tele.t + tele.in;
      for (let i = 0; i < 120; i++) {
        const now = C.clock, g = now >= impact - early && now < impact + (tele.kind === 'double' ? 0.55 : 0.25);   // a double's second blow comes 0.35 s later
        if (parry && parryT === null) parryT = G.time.now;
        const tap = counterTap && parryT !== null && !tapped && G.time.now >= parryT + 0.1;   // the counter, 0.1 s after the clash
        if (tap) { tapped = true; fp = F.poise; }
        G.input.feed({ move: { x: 0, y: 0 }, hold: g && !tapped ? ['guard'] : [], press: tap ? ['strike'] : [] });
        prevP = C.player.poise; await step(1);
        if (J.scale === 0) stopT++; else if (J.slow < 1) { scaleLow++; minScale = Math.min(minScale, J.slow); }   // p4_combat: J.slow = the slow-mo running (the partial tick that ends a freeze is not slow-mo)
        if (parry && F.state === 'stagger') staggered = true;
        if (parry && C.player.counter) counterOpen = true;
        if (now > impact + 0.6 && G.time.now > (parryT || 0) + 0.6) break;
      }
      idle(); o.forEach(x => x()); oc(); J.hitStop = hs;
      return { pressedBeforeImpact: early, hitStopReq: [...req].sort((a, b) => a - b).join(','), parry, block, hit, poise: [r2(p0), r2(C.player.poise)], poiseDropAtBlock: drop === null ? null : r2(drop), slowmoSecs: r2(scaleLow * DT), slowmoScale: r2(minScale), hitStopTicks: stopT, hitStopMs: Math.round(J.stats.stopMs - ms0), staggered, counterOpen,
        counter: counterTap ? { kind: cKind, poiseDamage: cDmg } : undefined };
    }
    out.at01 = await oneStrike(0.1, true);                            // + the counter: one strike inside the window does triple poise damage
    out.counter = out.at01.counter;
    await step(90); F.poise = F.maxPoise;
    out.at05 = await oneStrike(0.5);
    f.end();
    const a = out.at01, b = out.at05;
    const ok = a.parry && !a.hit && a.slowmoSecs >= 0.2 && a.slowmoSecs <= 0.3 && a.slowmoScale <= 0.31 && a.staggered && a.counterOpen && out.counter.kind === 'counter' && out.counter.poiseDamage === 75 &&
      b.block && !b.parry && !b.hit && b.poiseDropAtBlock !== null && Math.abs(b.poiseDropAtBlock - 8) < 0.6;
    return { pass: ok, detail: out };
  }

  // ------------------------------------------------------------------------------------------------ K-04
  async function K04() {
    await fresh();
    const F = spawn('k4', { x: 0, z: 2.4, yaw: 0 });
    const f = C.start({ id: 'k04', foes: [F], arena: ARENA });
    let tele = null, evade = 0, hit = 0, dodges = 0;
    const o = [on('combat:telegraph', e => { if (!tele) tele = { t: C.clock, in: e.in }; }), on('combat:evade', () => evade++),
      on('combat:hit', e => { if (e.on === 'player' && e.kind === 'hit') hit++; }), on('combat:dodge', () => dodges++)];
    let n = 0; while (!tele && n++ < 600) { idle(); await step(1); }
    const impact = tele.t + tele.in, p0 = pl.pos.clone(), pz = C.player.poise;
    let dodged = false, iframeAtImpact = null;
    for (let i = 0; i < 90; i++) {
      const now = C.clock;
      if (!dodged && now >= impact - 0.1) { dodged = true; G.input.feed({ move: { x: 0, y: 0 }, hold: [], dodge: { x: 1, y: 0 } }); }   // a side step: still in his reach at the impact
      else idle();
      await step(1);
      if (iframeAtImpact === null && C.clock >= impact) iframeAtImpact = C.player.state === 'dodge';
    }
    const moved = r2(Math.hypot(pl.pos.x - p0.x, pl.pos.z - p0.z));
    // a slow drag on the look side never dodges (synthetic pointer events, real timestamps): 120 px over 0.45 s
    const pad = document.querySelector('.touch .pad'); const d0 = dodges; let yaw0 = G.actors.cam.yaw;
    const ptr = (type, x, y) => pad.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
    const W0 = window.innerWidth, H0 = window.innerHeight, sx = W0 * 0.7, sy = H0 * 0.5;
    ptr('pointerdown', sx, sy); for (let k = 1; k <= 10; k++) { await wall(45); ptr('pointermove', sx + k * 12, sy); await step(1); } ptr('pointerup', sx + 120, sy); await step(2);
    const slowDodged = dodges - d0, slowLooked = r3(Math.abs(G.actors.cam.yaw - yaw0));
    // a flick (60 px in ≈ 40 ms) does
    ptr('pointerdown', sx, sy); await wall(15); ptr('pointermove', sx - 30, sy); await wall(15); ptr('pointermove', sx - 60, sy); ptr('pointerup', sx - 60, sy); await step(3);
    const flickDodged = dodges - d0 - slowDodged;
    o.forEach(x => x()); f.end();
    const ok = evade >= 1 && hit === 0 && C.player.poise >= pz - 0.01 && iframeAtImpact === true && moved > 1.0 && slowDodged === 0 && slowLooked > 0.05 && flickDodged === 1;
    return { pass: ok, detail: { dodgeAt: 'impact-0.1s', evaded: evade, hitsTaken: hit, poise: [r2(pz), r2(C.player.poise)], movedM: moved, inDodgeAtImpact: iframeAtImpact, slowDrag: { dodges: slowDodged, lookRad: slowLooked }, flick: { dodges: flickDodged } } };
  }

  // ------------------------------------------------------------------------------------------------ K-05
  async function K05() {
    await fresh({ juice: true });
    const windows = []; let maxAtt = 0, fights = 0;
    const o = on('combat:strike', e => windows.push({ foe: e.foe.id + ':' + fights, a: G.time.now, b: G.time.now + 0.12 }));
    const t0 = G.time.now;
    while (G.time.now - t0 < 90) {
      fights++; R.clear();
      const foes = [spawn('x' + fights, { x: -4, z: -1 }), spawn('y' + fights, { x: 4, z: -1, tint: 0xb4c0ff }), spawn('z' + fights, { x: 0, z: -4, style: 'feinter', tint: 0xf0d0b0 })];
      pl.teleport(0, 4, Math.PI);
      const f = C.start({ id: 'k05', foes, arena: ARENA });
      await botFight(f, fencer({ aggressive: fights % 2 === 0 }), 90 - (G.time.now - t0), () => { if (C.active) maxAtt = Math.max(maxAtt, C.active.attackers.length); });
      if (C.active) C.active.end();
    }
    o();
    let overlaps = 0;
    for (let i = 0; i < windows.length; i++) for (let j = i + 1; j < windows.length; j++) { const A = windows[i], B = windows[j]; if (A.foe !== B.foe && A.a < B.b && B.a < A.b) overlaps++; }
    return { pass: overlaps === 0 && maxAtt <= 1 && windows.length >= 15, detail: { seconds: r2(G.time.now - t0), fights, strikeWindows: windows.length, overlaps, maxAttackersAtOnce: maxAtt } };
  }

  // ------------------------------------------------------------------------------------------------ K-06
  async function K06() {
    await fresh();
    C.setHelp('k06', 0);
    const run = async () => {
      R.clear(); pl.teleport(0, 4, Math.PI); pl.setScripted(false);
      const foes = [spawn('p', { x: -1.5, z: 1.5 }), spawn('q', { x: 1.5, z: 1.5, tint: 0xb4c0ff })];
      const f = C.start({ id: 'k06', foes, arena: ARENA });
      const tl = [], kd = [], poise = [];
      const T = new Map();
      const o = [on('combat:telegraph', e => T.set(e.foe.id, C.clock)), on('combat:strike', e => { const t = T.get(e.foe.id); if (t !== undefined && e.kind !== 'slash2') tl.push(C.clock - t); }),
        on('combat:knockdown', e => kd.push(r2(G.time.now))), on('combat:hit', e => { if (e.on === 'player') poise.push(r2(C.player.poise)); })];
      let res = null; f.done.then(r => { res = r; }, () => {});
      let n = 0; while (!res && n++ < 60 * 150) { idle(); await step(1); }
      o.forEach(x => x());
      return { help: f.help, res, tele: tl, kd, poise };
    };
    const a = await run();
    const b = await run();
    const mean = v => v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0;
    const dTele = mean(b.tele) - mean(a.tele);
    // help 1 = telegraph +0.2 s: every wind-up of the first run lies in the basic range, every one of the retry in that range + 0.2
    const [lo, hi] = C.TIMING.tele.basic, inR = (v, d) => v.length >= 3 && v.every(t => t >= lo + d - 0.02 && t <= hi + d + 0.02);
    const ok = a.res && a.res.result === 'defeat' && a.res.knockdowns === 3 && a.poise[0] === 70 && b.help === 1 && inR(a.tele, 0) && inR(b.tele, C.TIMING.helpTele) && C.helpOf('k06') >= 1;
    if (C.active) C.active.end();
    pl.setScripted(false);
    const span = v => v.length ? [r2(Math.min(...v)), r2(Math.max(...v))] : null;
    return { pass: ok, detail: { first: { result: a.res && a.res.result, knockdowns: a.res && a.res.knockdowns, poiseAfterHits: a.poise.slice(0, 5), windups: a.tele.length, teleSpan: span(a.tele), meanTele: r2(mean(a.tele)) },
      retry: { help: b.help, result: b.res && b.res.result, windups: b.tele.length, teleSpan: span(b.tele), meanTele: r2(mean(b.tele)) }, teleDelta: r2(dTele), baseRange: [lo, hi] } };
  }

  // ------------------------------------------------------------------------------------------------ K-07
  async function K07() {
    await fresh();
    const target = { x: 6, y: G.world.terrain.heightAt(6, -30) + 1.2, z: -30 };
    const fires = []; const o = on('rifle:fire', e => fires.push({ t: G.time.now, hit: e.hit, err: e.err }));
    const cam = G.actors.cam;
    /** aim the view off the target by `off` rad (converges through the camera's own update) */
    async function aim(off) {
      for (let k = 0; k < 40; k++) {
        const c = G.camera.position, dx = target.x - c.x, dz = target.z - c.z, dy = target.y - c.y;
        cam.yaw = Math.atan2(dx, dz) + off; cam.pitch = -Math.atan2(dy, Math.hypot(dx, dz));
        G.input.feed({ move: { x: 0, y: 0 }, hold: ['interact'] }); await step(1);
      }
    }
    let headX = null;                                                   // |screen x| (NDC) of Dhari's head while aiming: the reticle is
    async function shoot(off) {                                         // the screen centre — over his shoulder, never on his head
      let res = null; const p = C.rifle({ target, tolerance: 4, steady: 1.2 }); p.then(r => { res = r; }, () => {});
      await step(40);                                                   // the view eases near the target
      await aim(off); for (let i = 0; i < 80; i++) { G.input.feed({ hold: ['interact'] }); await step(1); }   // steady
      await aim(off);
      if (headX === null) { const hv = new THREE.Vector3(); const hs = pl.actor.socket && pl.actor.socket('head'); if (hs) hs.getWorldPosition(hv); else hv.set(pl.pos.x, pl.pos.y + 1.6, pl.pos.z); headX = r2(Math.abs(hv.project(G.camera).x)); }
      idle();                                                            // release = fire
      for (let i = 0; i < 90 && res === null; i++) await step(1);
      return res;
    }
    const a = await shoot(0);
    const t1 = G.time.now;
    // a second shot at once: hold / release for 5.5 s — nothing may fire before 6 s
    const second = C.rifle({ target, tolerance: 4, steady: 1.2 }); let secRes = null; second.then(r => { secRes = r; }, () => {});
    for (let i = 0; i < 60 * 5.5; i++) { G.input.feed({ hold: (i % 90) < 80 ? ['interact'] : [] }); await step(1); }
    const firedEarly = fires.filter(f => f.t > t1 + 0.01 && f.t < t1 + 6).length;
    // now off target (10°): the same rifle() call goes on after the reload
    await aim(10 * Math.PI / 180); for (let i = 0; i < 90; i++) { G.input.feed({ hold: ['interact'] }); await step(1); }
    await aim(10 * Math.PI / 180); idle(); await step(30);
    o();
    const ok = a === 'hit' && firedEarly === 0 && secRes === 'miss' && fires.length >= 2 && fires[1].t - fires[0].t >= 6 && headX !== null && headX >= 0.2;
    return { pass: ok, detail: { onTarget: a, secondShotBefore6s: firedEarly, offTarget: secRes, headOffCentre: headX, fires: fires.map(f => ({ t: r2(f.t - fires[0].t), hit: f.hit, errDeg: f.err })) } };
  }

  // ------------------------------------------------------------------------------------------------ K-08
  async function K08() {
    await fresh();
    const out = {}; pl.equip('torch', { lit: true });
    const ev = []; const names = ['wolf:telegraph', 'wolf:feint', 'wolf:lunge', 'wolf:repelled', 'wolf:bite', 'wolf:whiff', 'wolf:grapple', 'wolf:driven', 'player:swing', 'combat:qte'];
    const offs = names.map(n => on(n, e => ev.push({ n, t: G.time.now, feint: !!(e && e.feint), w: e && e.wolf, glint: !!(e && e.glint) })));
    const swingAt = (w) => { G.actors.cam.yaw = Math.atan2(w.x - pl.pos.x, w.z - pl.pos.z); pl.swing(); };
    // (a) feint rate over three waves of 8 (seeded): feints only between the first and the last lunge
    W.spawnPack({ cx: 0, cz: 4, radius: 9, arc: { centerYaw: Math.PI, width: 200 } });
    const plans = []; let probe = null;
    const oT = on('wolf:telegraph', e => {
      if (probe === 'feint' && e.feint) { plans.push({ t: G.time.now + 0.3, w: e.wolf, tag: 'feintSwing' }, { t: G.time.now + 0.6, w: e.wolf, tag: 'locked' }, { t: G.time.now + 1.16, w: e.wolf, tag: 'free' }); probe = 'done'; }
      else if (!e.feint) plans.push({ t: G.time.now + e.in + 0.3, w: e.wolf, tag: 'patient' });
    });
    const runWave = async o => { let res = null; W.wave({ target: pl, ...o }).then(r => { res = r; }, () => {}); let n = 0; while (!res && n++ < 60 * 120) { const now = G.time.now; for (let i = plans.length - 1; i >= 0; i--) if (now >= plans[i].t) { const p = plans.splice(i, 1)[0]; const s0 = ev.filter(x => x.n === 'player:swing').length; swingAt(p.w); p.swung = ev.filter(x => x.n === 'player:swing').length > s0; (out.lock = out.lock || []).push({ tag: p.tag, swung: p.swung }); } idle(); await step(1); } return res; };
    probe = 'feint';
    await runWave({ lunges: 6, gap: 2.2, feints: 0.5 });                   // real time: one feint is swung at (the lockout probe)
    oT();
    // the rate, seeded, over 24 waves of 8 (fast clock): a feint can come at the 6 inner places of a wave, repeatedly
    G.state.fastText = true; const waves = []; for (let k = 0; k < 24; k++) waves.push(await runWave({ lunges: 8, gap: 2.2, feints: 0.4 })); G.state.fastText = false;
    const feints = waves.reduce((s, r) => s + r.feints, 0), lunges = waves.reduce((s, r) => s + r.repelled + r.missed, 0);
    out.rate = { waves: waves.length, feints, lungesReal: lunges, draws: feints + waves.length * 6, rate: r2(feints / (feints + waves.length * 6)) };
    const lk = (out.lock || []).filter(x => x.tag !== 'patient');
    out.feintLock = lk;
    const whiffF = ev.filter(x => x.n === 'wolf:whiff' && x.feint).length;
    // (b) the real window: a swing 0.65 s before the landing is a whiff; 0.55 s before repels
    W.clear(); W.spawnPack({ cx: 0, cz: 4, radius: 9, arc: { centerYaw: Math.PI, width: 200 } });
    const win = [];
    for (const lead of [0.65, 0.55]) {
      let impact = null, wolf = null; const o1 = on('wolf:telegraph', e => { if (!e.feint && impact === null) { impact = G.time.now + e.in + 0.6; wolf = e.wolf; } });
      let res = null; W.wave({ target: pl, lunges: 1, gap: 2, feints: 0 }).then(r => { res = r; }, () => {});
      let swung = false, n = 0;
      while (!res && n++ < 60 * 30) { if (impact !== null && !swung && G.time.now >= impact - lead) { swung = true; swingAt(wolf); } idle(); await step(1); }
      o1(); win.push({ swingBeforeLanding: lead, repelled: res ? res.repelled : null, grapples: res ? res.grapples : null });
      await step(150);                                                   // let a pin end before the next lunge
    }
    out.window = win;
    // (c) a landed lunge → close quarters; the QTE won with the jambiya → the wolf flees
    W.clear(); W.spawnPack({ cx: 0, cz: 4, radius: 9, arc: { centerYaw: Math.PI, width: 200 } });
    let glintT = null; const og = on('combat:qte', e => { if (e.glint) glintT = G.time.now; });
    let res = null; W.wave({ target: pl, lunges: 1, gap: 2, feints: 0, grapple: 'jambiya' }).then(r => { res = r; }, () => {});
    let tapped = false, n = 0;
    while (!res && n++ < 60 * 30) { const press = glintT !== null && !tapped && G.time.now >= glintT + 0.12 ? ['strike'] : []; if (press.length) tapped = true; G.input.feed({ move: { x: 0, y: 0 }, hold: [], press }); await step(1); }
    og();
    out.grapple = { grapples: res && res.grapples, driven: res && res.driven, events: ev.filter(x => x.n === 'wolf:grapple' || x.n === 'wolf:driven').map(x => x.n.slice(5)) };
    await step(200);
    // (d) the ch1 duel: two good swings drive it off
    W.clear(); pl.equip('staff');
    const dplans = []; const od = on('wolf:telegraph', e => { if (!e.feint) dplans.push({ t: G.time.now + e.in + 0.3, w: e.wolf }); });
    let dres = null; W.duel({ wolf: { x: 0, z: -1 }, swings: 2, feints: 0.4 }).then(r => { dres = r; }, () => {});
    n = 0; while (!dres && n++ < 60 * 60) { const now = G.time.now; if (dplans.length && now >= dplans[0].t) { const p = dplans.shift(); G.actors.cam.yaw = Math.atan2(p.w.x - pl.pos.x, p.w.z - pl.pos.z); pl.swing(); } idle(); await step(1); }
    od(); offs.forEach(o => o());
    out.duel = dres;
    const rateOk = Math.abs(out.rate.rate - 0.4) <= 0.1;
    const lockOk = lk.length === 3 && lk[0].swung && !lk[1].swung && lk[2].swung && whiffF >= 1;
    const winOk = win[0].repelled === 0 && win[1].repelled === 1;
    const grOk = out.grapple.grapples === 1 && out.grapple.driven === 1;
    const duelOk = dres && dres.result === 'driven' && dres.swings === 2;
    return { pass: rateOk && lockOk && winOk && grOk && duelOk, detail: { ...out, whiffsInFeints: whiffF, ok: { rateOk, lockOk, winOk, grOk, duelOk } } };
  }

  // ------------------------------------------------------------------------------------------------ K-09
  async function skillMatch(rng) {
    const out = {};
    // An earlier group's defeat must not enable the retry assistance for the next seed.
    for (const id of ['k09a', 'k09b', 'k09c']) C.setHelp(id, 0);
    G.rng = rng.fork('fencer');
    await fresh({ juice: true });
    let foes = [spawn('f1', { x: -4, z: -1 }), spawn('f2', { x: 4, z: -1, tint: 0xb4c0ff }), spawn('f3', { x: 0, z: -4, style: 'feinter', tint: 0xf0d0b0 }), R.spawn('fl', { model: 'leader', x: 0, z: 11, style: 'leader' })];
    let res = await botFight(C.start({ id: 'k09a', foes, arena: ARENA }), fencer(), 240);
    out.fencerVs3PlusLeader = res;
    G.rng = rng.fork('single');
    await fresh({ juice: true });
    res = await botFight(C.start({ id: 'k09b', foes: [spawn('m1', { x: 0, z: -1 })], arena: ARENA }), masher(), 180);
    out.masherVs1 = res;
    G.rng = rng.fork('group');
    await fresh({ juice: true });
    foes = [spawn('n1', { x: -4, z: -1 }), spawn('n2', { x: 4, z: -1, tint: 0xb4c0ff }), spawn('n3', { x: 0, z: -4, tint: 0xf0d0b0 })];
    res = await botFight(C.start({ id: 'k09c', foes, arena: ARENA }), masher(), 180);
    out.masherVs3 = res;
    return out;
  }
  async function K09() {
    // Each AI style gets the same independent round regardless of which checks ran before it.
    const original = G.rng, rounds = [];
    try {
      for (let i = 0; i < 12; i++) {
        const rng = original.fork('skill-' + i);
        rounds.push({ seed: rng.seed, ...await skillMatch(rng) });
      }
    } finally { G.rng = original; }
    const wins = key => rounds.filter(r => r[key].result === 'won').length;
    const skilled = wins('fencerVs3PlusLeader'), solo = wins('masherVs1');
    const groupFalls = rounds.filter(r => r.masherVs3.knockdowns > 0).length;
    const result = victories => ({ result: victories === rounds.length ? 'won' : 'mixed', wins: victories });
    return {
      pass: skilled === rounds.length && solo === rounds.length && groupFalls >= rounds.length / 2,
      detail: { fencerVs3PlusLeader: result(skilled), masherVs1: result(solo),
        masherVs3: { wins: wins('masherVs3'), roundsWithKnockdown: groupFalls }, rounds },
    };
  }

  // ------------------------------------------------------------------------------------------------ K-10
  async function K10() {
    await fresh();
    const foes = [spawn('b1', { x: -2.6, z: 1.2 }), spawn('b2', { x: 2.6, z: 1.2, tint: 0xb4c0ff }), spawn('b3', { x: 0, z: 0.4, tint: 0xf0d0b0 }), R.spawn('bl', { model: 'leader', x: 1.2, z: -0.6, style: 'leader' })];
    const measure = async (label, frames) => {
      let calls = 0, tris = 0, skinned = 0, ms = 0;
      for (let i = 0; i < frames; i++) {
        const t = performance.now(); G.loop.render = true; G.loop.tick(DT); for (let k = 0; k < 10; k++) await null; ms += performance.now() - t;
        const r = G.renderer.info.render; calls = Math.max(calls, r.calls); tris = Math.max(tris, r.triangles);
        if (i === frames - 1) {
          const cam = G.camera; cam.updateMatrixWorld(); const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
          G.scene.traverseVisible(o => { if (o.isSkinnedMesh && (!o.frustumCulled || fr.intersectsObject(o))) skinned++; });
        }
      }
      return { label, calls, tris, skinned, msPerFrame: r2(ms / frames) };
    };
    // the same people without a fight (idle, framed by the follow camera) — after a warm-up (shader compiles), and again after the fight
    G.actors.cam.yaw = Math.PI; G.actors.cam.snap(); await step(10);
    await measure('warm-up', 20);
    const quiet = await measure('no combat', 40);
    const f = C.start({ id: 'k10', foes, arena: ARENA });
    await step(150); await measure('warm-up (fight)', 20);
    const fight = await measure('combat', 40);
    f.end(); await step(30);
    const quiet2 = await measure('no combat (after)', 40);
    const qms = (quiet.msPerFrame + quiet2.msPerFrame) / 2;
    const ok = fight.calls <= 120 && fight.tris <= 250000 && fight.skinned <= 12;
    return { pass: ok, detail: { tier: G.quality.tier, quiet, fight, quiet2, frameCostRatio: r2(fight.msPerFrame / Math.max(0.01, qms)), note: 'ms are SwiftShader (software GL) — relative only' } };
  }

  // ------------------------------------------------------------------------------------------------ K-11
  async function K11() {
    await fresh({ juice: true });
    const F = spawn('k11', { x: 0, z: 2.2, yaw: 0 }); F.guard = () => false;
    const f = C.start({ id: 'k11', foes: [F], arena: ARENA }); f.nextAttack = 1e9;
    await step(20);
    // p4_combat C2-01: the hit-stop in ms of unscaled time (T15: the same at 20 / 30 / 60 / 120 Hz) and the victim's alternating shake
    const s0 = J.stats.stopMs; let zeroTicks = 0, hitSeen = false, shakeSeen = 0, flips = 0, lastOff = 0;
    const o = on('combat:hit', e => { if (e.on !== 'player') hitSeen = true; });
    G.input.feed({ hold: [], press: ['strike'] }); await step(1);
    for (let i = 0; i < 40; i++) {
      idle(); await step(1); if (hitSeen && J.scale === 0) zeroTicks++;
      const off = J.victimOffset(F); if (off) { shakeSeen++; if (lastOff && Math.sign(off) !== Math.sign(lastOff)) flips++; lastOff = off; }
    }
    o();
    const stop = Math.round(J.stats.stopMs - s0);
    // sparks after a clash: a parry
    f.nextAttack = 0; let tele = null; const ot = on('combat:telegraph', e => { if (!tele) tele = { t: C.clock, in: e.in }; });
    let parried = false, sparksAfter = 0; const op = on('combat:parry', () => { parried = true; });
    for (let i = 0; i < 600; i++) {
      const g = tele && C.clock >= tele.t + tele.in - 0.08 && C.clock < tele.t + tele.in + 0.3;
      G.input.feed({ move: { x: 0, y: 0 }, hold: g ? ['guard'] : [] }); await step(1);
      if (parried) { for (let k = 0; k < 6; k++) { idle(); await step(1); } sparksAfter = J.live.sparks; break; }
    }
    ot(); op(); f.end();
    // haptics: the Android path calls navigator.vibrate, iOS never (user agent stubbed in-page; tools/accept_combat.cjs does it with real contexts)
    const calls = { android: 0, ios: 0 };
    const realUA = Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent'), realVib = navigator.vibrate;
    const tryUA = (ua, key) => {
      Object.defineProperty(navigator, 'userAgent', { get: () => ua, configurable: true });
      navigator.vibrate = () => { calls[key]++; return true; };
      J.haptic(20); J.haptic([10, 20]);
    };
    tryUA('Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36', 'android');
    tryUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1', 'ios');
    delete navigator.userAgent; if (realUA) void realUA; navigator.vibrate = realVib;
    const ok = Math.abs(stop - C.TIMING.hitStop.hit) <= 2 && zeroTicks >= 2 && zeroTicks <= 5 && shakeSeen >= 1 && sparksAfter > 0 && calls.android === 2 && calls.ios === 0;
    return { pass: ok, detail: { hitStopMs: stop, frozenTicksSeen: zeroTicks, victimShakeSeen: shakeSeen, victimShakeFlips: flips, parried, sparksAliveAfter6Ticks: sparksAfter, vibrateCalls: calls } };
  }

  // ------------------------------------------------------------------------------------------------ K-12 (in-page part; the .cjs runs the phone sizes)
  async function K12() {
    await fresh();
    const F = spawn('k12', { x: 0, z: 1.6 }); const f = C.start({ id: 'k12', foes: [F], arena: ARENA }); f.nextAttack = 1e9;
    await step(3, true);
    const rectOf = sel => { const e = document.querySelector(sel); if (!e || e.offsetParent === null && getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return r.width ? r : null; };
    const st = G.stage, P = { x: 0, y: 0 };
    const toStage = r => { const a = st.toLocal(r.left, r.top, { x: 0, y: 0 }), b = st.toLocal(r.right, r.bottom, { x: 0, y: 0 }); return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }; };
    void P;
    const L = {};
    for (const [k, sel] of Object.entries({ strike: '.tb.ctx', guard: '.tb.guard', pause: '.tb.pause', poise: '.chud .poise', obj: '.hud .obj' })) { const r = rectOf(sel); L[k] = r ? toStage(r) : null; }
    const over = (a, b) => a && b && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    const size = r => r ? Math.min(r.x1 - r.x0, r.y1 - r.y0) : 0;
    const stickZone = { x0: 0, y0: 0, x1: st.w * 0.45, y1: st.h };
    // keyboard / mouse bindings on the real listeners: J strikes, K guards, Space + A dodges to the left, right mouse guards
    const keys = {}; let swings = 0, dodge = null; const o1 = on('combat:swing', () => swings++), o2 = on('combat:dodge', e => { dodge = e; });
    const kd = (code, type = 'keydown') => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
    idle(); G.input.clearSource('feed'); await step(30);
    kd('KeyJ'); await step(1); kd('KeyJ', 'keyup'); await step(30); keys.J = swings;
    kd('KeyK'); await step(4); keys.K = C.player.state; kd('KeyK', 'keyup'); await step(30);
    const cy = G.actors.cam.yaw, lx = -Math.cos(cy), lz = Math.sin(cy);      // the camera's right; a left dodge goes the other way
    kd('KeyA'); kd('Space'); await step(2); kd('Space', 'keyup'); kd('KeyA', 'keyup'); await step(30);
    keys.SpaceA = dodge ? r2(-(dodge.x * lx + dodge.z * lz)) : null;          // 1 = straight to the left of the view
    const md = (type, button) => window.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse', button, buttons: button === 2 ? 2 : 1, bubbles: true }));
    md('pointerdown', 2); await step(4); keys.rightMouse = C.player.state; md('pointerup', 2); await step(20);
    md('pointerdown', 0); await step(1); md('pointerup', 0); await step(30); keys.leftMouseSwings = swings - keys.J;
    o1(); o2(); f.end();
    const keysOk = keys.J === 1 && keys.K === 'guard' && keys.SpaceA !== null && keys.SpaceA > 0.9 && keys.rightMouse === 'guard' && keys.leftMouseSwings === 1;
    const ok = keysOk && size(L.strike) >= 56 && size(L.guard) >= 56 && !over(L.strike, L.guard) && !over(L.strike, stickZone) && !over(L.guard, stickZone) && !over(L.strike, L.pause) && !over(L.guard, L.pause) && !over(L.guard, L.poise) && !over(L.strike, L.poise);
    return { pass: ok, detail: { stage: [st.w, st.h], strike: L.strike, guard: L.guard, sizes: [r2(size(L.strike)), r2(size(L.guard))], keys } };
  }

  // ------------------------------------------------------------------------------------------------ K-13
  /** a restart / quit during a wolf-grapple QTE frees the context button: the real teardown order (beat scope abort, then the
   *  director's teardown, then the QTE's own cleanup as a microtask), then a hold-use entry is held through the TOUCH button
   *  (pointer events on .tb.ctx) — it must send 'interact' and fire, not 'strike' (the c3_wolves «خذ جمرة» soft-lock) */
  async function K13() {
    const out = {};
    for (const how of ['restart', 'quit']) {
      await fresh(); pl.equip('torch', { lit: true });
      const sc = G.rootScope.child('k13'); G.scope = sc;
      W.spawnPack({ cx: 0, cz: 4, radius: 9, arc: { centerYaw: Math.PI, width: 200 } });
      W.wave({ target: pl, lunges: 1, gap: 2, feints: 0, grapple: 'jambiya' }).then(() => {}, () => {});
      let n = 0; while (!C.ui.qte && n++ < 60 * 30) { idle(); await step(1); }
      const during = { qte: !!C.ui.qte, strike: C.ui.strike };
      sc.abort(); G.scope = G.rootScope;
      if (how === 'quit') G.sys.director.stop(); else { for (const m of [C, W, G.sys.interact]) m.onBeatEnd(); }
      await step(3);
      const after = { strike: C.ui.strike, qte: !!C.ui.qte, owns: C.ownsButton };
      W.clear(); pl.setScripted(false); pl.teleport(0, 4, Math.PI); pl.equip(null); idle(); await step(30);
      let used = 0; const h = G.sys.interact.add({ id: 'k13', at: { x: 0, z: 3 }, radius: 2.8, label: 'c3_wolves.label.take', hold: 0.6, onUse: () => { used++; } });
      await step(5);
      const b = document.querySelector('.tb.ctx'), r = b.getBoundingClientRect(), xy = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      const pe = type => b.dispatchEvent(new PointerEvent(type, { pointerId: 71, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, ...xy }));
      pe('pointerdown'); await step(2);
      const held = { interact: G.input.held('interact'), strike: G.input.held('strike') };
      await step(60); pe('pointerup'); await step(5);
      h.remove();
      out[how] = { during, after, held, used };
    }
    const ok = ['restart', 'quit'].every(k => { const o = out[k]; return o.during.qte && o.during.strike && o.after.strike === null && !o.after.qte && !o.after.owns && o.held.interact && !o.held.strike && o.used === 1; });
    return { pass: ok, detail: out };
  }

  // ================================================================================================ p4_combat (K-14 … K-17)
  const until = async (fn, max = 600) => { let n = 0; while (!fn() && n++ < max) { idle(); await step(1); } return fn(); };
  /** a telegraphed attack of F; `act(dtToImpact)` → the input to feed each tick; resolves after the blow (+ `after` s) */
  async function attackOf(F, pattern, act, after = 0.5) {
    let tele = null; const o = on('combat:telegraph', e => { if (e.foe === F && !tele) tele = { t: C.clock, in: e.in, kind: e.kind }; });
    F.attack(pattern);
    await until(() => tele, 400);
    o(); if (!tele) return null;
    const impact = tele.t + tele.in;
    for (let i = 0; i < 300 && C.clock < impact + after; i++) { G.input.feed({ move: { x: 0, y: 0 }, hold: [], ...(act(impact - C.clock) || {}) }); await step(1); }
    idle(); return tele;
  }
  // ------------------------------------------------------------------------------------------------ K-14 (C2-02 / T16: every combat event is felt)
  async function targetHandover() {
    const contacts = {};
    for (const outcome of ['reachable', 'retreated', 'yielded']) {
      await fresh();
      const attacker = spawn('attacker', { ...front(1.75), yaw: 0 });
      const other = spawn('other', { x: 1, z: 2, yaw: 0 });
      const f = C.start({ id: 'targets', foes: [attacker, other], arena: ARENA });
      f.nextAttack = 1e9;
      f.attackers.push(attacker);
      let parried = false, tapped = false, contact = null;
      const parry = on('combat:parry', e => {
        if (e.foe !== attacker) return;
        parried = true;
        if (outcome === 'yielded') attacker.yield();
      });
      const hit = on('combat:hit', e => {
        if (e.on !== 'player') contact = { foe: e.on, kind: e.kind, poiseLost: e.foe.maxPoise - e.foe.poise };
      });
      // Stage another body within the sword cone. The original foe alone earns the opening.
      other.guard = () => false;
      await attackOf(attacker, 'slash', lead => {
        if (!parried) return { hold: lead < 0.10 ? ['guard'] : [] };
        other.pos.set(pl.pos.x + 0.12, pl.pos.y, pl.pos.z - 0.85);
        if (outcome === 'retreated') attacker.pos.z = pl.pos.z - 6;
        const press = !tapped;
        tapped = true;
        return { press: press ? ['strike'] : [] };
      }, 0.48);
      parry(); hit(); f.end();
      contacts[outcome] = { parried, contact };
    }
    await fresh();
    const left = spawn('left', { x: -1.99, z: 4, yaw: 0 });
    const right = spawn('right', { x: 2.01, z: 4, yaw: 0 });
    const f = C.start({ id: 'neutral-lock', foes: [left, right], arena: ARENA }); f.nextAttack = 1e9;
    const looksToward = async (leftDistance, rightDistance, sign) => {
      for (let i = 0; i < 40; i++) {
        left.pos.set(-leftDistance, pl.pos.y, pl.pos.z);
        right.pos.set(rightDistance, pl.pos.y, pl.pos.z);
        idle(); await step(1);
      }
      return sign * Math.sin(pl.yaw) > 0.9 && sign * Math.sin(G.actors.cam.yaw) > 0.9;
    };
    const acquired = await looksToward(1.99, 2.01, -1);
    const held = await looksToward(2.03, 1.98, -1);
    const switched = await looksToward(2.5, 1.6, 1);
    right.yield();
    const reacquired = await looksToward(2.5, 1.6, -1);
    f.end();
    await fresh();
    const double = spawn('double', { ...front(1.8), yaw: 0 });
    const reserve = spawn('reserve', { x: 0.4, z: 3, yaw: 0 });
    const chain = C.start({ id: 'double-lock', foes: [double, reserve], arena: ARENA });
    chain.nextAttack = 1e9; chain.attackers.push(double);
    const heldOnStrike = [];
    const strike = on('combat:strike', e => { if (e.foe === double) heldOnStrike.push(chain.attackers.includes(double)); });
    await attackOf(double, 'double', () => ({}), 0.5);
    strike(); chain.end();
    const pass = Object.values(contacts).every(c => c.parried) && contacts.reachable.contact?.foe === 'attacker' &&
      contacts.reachable.contact.kind === 'counter' && contacts.reachable.contact.poiseLost === C.TIMING.foe.counter &&
      ['retreated', 'yielded'].every(k => contacts[k].contact?.foe === 'other' && contacts[k].contact.kind === 'hit' && contacts[k].contact.poiseLost === C.TIMING.foe.strike) &&
      acquired && held && switched && reacquired && heldOnStrike.length === 2 && heldOnStrike.every(Boolean);
    return { pass, detail: { contacts, neutral: { acquired, held, switched, reacquired }, heldOnStrike } };
  }

  async function K14() {
    await fresh({ juice: true });
    const start = { mode: G.state.mode, hero: pl.mode };
    await until(() => pl.mode !== 'down', 900);                            // (a wolf knockdown left by an earlier item: let him get up)
    const F = spawn('k14', { x: 0, z: 2.2, yaw: 0 }), g0 = F.guard; F.guard = () => false;
    const f = C.start({ id: 'k14', foes: [F], arena: ARENA }); f.nextAttack = 1e9;
    await step(20, true);
    const prog0 = G.renderer.info.programs ? G.renderer.info.programs.length : -1, calls0 = G.renderer.info.render.calls;
    const stops = [], hs = J.hitStop, log = [];
    J.hitStop = function (ms, v) { stops.push(ms); return hs.call(J, ms, v); };
    const offs = ['combat:hit', 'combat:evade', 'combat:whiff', 'combat:parry', 'combat:shout'].map(n => on(n, e => log.push(n.slice(7) + (e && e.kind ? ':' + e.kind : '') + (e && e.perfect ? ':perfect' : '') + (e && e.by ? ':' + e.by : ''))));
    const snap = () => ({ dust: J.stats.dust, sparks: J.stats.sparks, slow: J.stats.slowmos });
    const take = s0 => { const s1 = snap(); const r = { stops: stops.splice(0), events: log.splice(0), dust: s1.dust - s0.dust, sparks: s1.sparks - s0.sparks, slowmo: s1.slow - s0.slow }; return r; };
    const rest = async () => { F.poise = F.maxPoise; await until(() => !F.busy && F.state !== 'stagger' && C.player.state === 'ready', 300); await step(10); stops.length = 0; log.length = 0; };
    const out = {}; let s0, flash = 0, callsFlash = -1;
    // (a) a normal hit on the circling foe: hit-stop 60 ms, an emissive flash (rendered: no extra draw call), a dust puff, the hit sound
    await rest(); s0 = snap(); G.input.feed({ hold: [], press: ['strike'] });
    let callsNoFlash = -1;
    for (let i = 0; i < 24; i++) {
      idle(); await step(1);
      if (F.fmats.length && F.fmats[0].emissive.r > 0.01) {
        flash++;
        if (callsFlash < 0) {                                              // the same frame drawn with the flash and without it
          G.renderer.render(G.scene, G.camera); callsFlash = G.renderer.info.render.calls;
          const keep = F.fmats.map(m => m.emissive.getHex()); F.fmats.forEach(m => m.emissive.setHex(0));
          G.renderer.render(G.scene, G.camera); callsNoFlash = G.renderer.info.render.calls; F.fmats.forEach((m, k) => m.emissive.setHex(keep[k]));
        }
      }
    }
    out.hit = { ...take(s0), flashTicks: flash };
    // (b) the committed foe (winding up): the spine flinch + hit-stop
    await rest(); s0 = snap(); let flinch = 0;
    await attackOf(F, 'slash', d => (d < 0.45 && d > 0.3 && !flinch ? (flinch = 1, { press: ['strike'] }) : { hold: d < 0.12 ? ['guard'] : [] }));
    out.armor = { ...take(s0), flinchDeg: r2(F.flA * 180 / Math.PI), flinchT: r2(F.flT) };
    // (c) parry → counter: 110 ms + the heavy reaction (stagger extended, a shove)
    await rest(); s0 = snap(); let pT = -1, tapped = false, heavy = 0;
    const op = on('combat:parry', () => { pT = C.clock; });
    await attackOf(F, 'slash', d => { const tap = pT >= 0 && !tapped && C.clock > pT + 0.1; if (tap) tapped = true; if (F.heavyT > 0) heavy = 1; return { hold: d < 0.1 && pT < 0 ? ['guard'] : [], press: tap ? ['strike'] : [] }; }, 0.8);
    op(); out.counter = { ...take(s0), heavy };
    // (d) a block (guard held early): 35 ms + sparks + the scrape
    await rest(); s0 = snap();
    await attackOf(F, 'slash', d => ({ hold: d < 0.5 ? ['guard'] : [] }));
    out.block = { ...take(s0) };
    // (e) a blow on his guard (deflect): 35 ms + sparks
    await rest(); s0 = snap(); g0(1.0); G.input.feed({ hold: [], press: ['strike'] }); for (let i = 0; i < 24; i++) { idle(); await step(1); }
    out.deflect = { ...take(s0) };
    // (f) the perfect dodge: sound + image + slow-mo · (g) a swing at the air: whoosh + dust
    F.riposteAt = 0; await rest(); pl.teleport(0, 4, Math.PI); F.place(0, 2.2, 0); await step(130); await rest(); s0 = snap(); let dodged = false;
    await attackOf(F, 'slash', d => (d < 0.1 && !dodged ? (dodged = true, { dodge: { x: 0, y: -1 } }) : {}));
    out.perfect = { ...take(s0) };
    await rest(); F.place(0, -6, 0); await step(5); s0 = snap(); G.input.feed({ hold: [], press: ['strike'] }); for (let i = 0; i < 24; i++) { idle(); await step(1); }
    out.whiff = { ...take(s0) };
    // Repeat a connected hit with reduced motion. The robe stays its normal colour,
    // while the contact feedback and the fight's timing still reach the player.
    const wasReduced = G.save.settings.reduceMotion;
    try {
      G.save.settings.reduceMotion = true;
      pl.teleport(0, 4, Math.PI); F.place(0, 2.2, 0);
      await rest(); s0 = snap();
      G.input.feed({ hold: [], press: ['strike'] });
      let tintTicks = 0;
      for (let i = 0; i < 24; i++) {
        idle(); await step(1);
        if (F.fmats.some(m => m.emissive.r > 0.01)) tintTicks++;
      }
      out.reduced = { ...take(s0), tintTicks };
    } finally { G.save.settings.reduceMotion = wasReduced; }
    J.hitStop = hs; offs.forEach(x => x()); f.end();
    const prog1 = G.renderer.info.programs ? G.renderer.info.programs.length : -1;
    const H = C.TIMING.hitStop, has = (o, ms) => o.stops.includes(ms);
    const ch = {   // the channels each event reached (≥ 2 each, T16)
      hit: [has(out.hit, H.hit), out.hit.flashTicks >= 2, out.hit.dust >= 1, out.hit.events.includes('hit:hit')].filter(Boolean).length,
      armor: [has(out.armor, H.hit), out.armor.flinchDeg >= 6 && out.armor.flinchDeg <= 8, out.armor.dust >= 1].filter(Boolean).length,
      counter: [has(out.counter, H.counter), out.counter.heavy === 1, out.counter.dust >= 1, out.counter.events.includes('hit:counter')].filter(Boolean).length,
      block: [has(out.block, H.block), out.block.sparks >= 1, out.block.events.includes('hit:block')].filter(Boolean).length,
      deflect: [has(out.deflect, H.deflect), out.deflect.sparks >= 1, out.deflect.events.includes('hit:block')].filter(Boolean).length,
      perfect: [out.perfect.events.includes('evade:perfect'), out.perfect.slowmo >= 1, out.perfect.dust >= 1].filter(Boolean).length,
      whiff: [out.whiff.events.includes('whiff:player'), out.whiff.dust >= 1].filter(Boolean).length,
    };
    const tintOk = wasReduced ? out.hit.flashTicks === 0 : callsFlash > 0 && callsFlash === callsNoFlash;
    const reducedOk = has(out.reduced, H.hit) && out.reduced.events.includes('hit:hit') && out.reduced.dust > 0 && out.reduced.tintTicks === 0;
    const metalContacts = out.counter.events.filter(e => e === 'parry' || e === 'hit:block').length;
    const metalOk = out.counter.sparks === metalContacts && out.hit.sparks === 0 && out.whiff.sparks === 0;
    const ok = Object.values(ch).every(n => n >= 2) && prog1 === prog0 && tintOk && reducedOk && metalOk;
    return { pass: ok, detail: { start, channels: ch, programs: [prog0, prog1], drawCalls: { fightStart: calls0, flashOn: callsFlash, flashOff: callsNoFlash }, ...out } };
  }
  // ------------------------------------------------------------------------------------------------ K-15 (C2-05 / T20: «التنحّي» back and side, 0.02–0.18 s)
  async function K15() {
    await fresh({ juice: false });
    const F = spawn('k15', { x: 0, z: 2.2, yaw: 0 }); F.guard = () => false;
    const f = C.start({ id: 'k15', foes: [F], arena: ARENA }); f.nextAttack = 1e9;
    await step(20);
    const rows = [];
    for (const dir of [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }]) for (const lead of [0.02, 0.1, 0.18]) {
      await until(() => !F.busy && F.state !== 'stagger' && C.player.state === 'ready', 300); await step(130);   // > 2 s: one per 2 s
      pl.teleport(0, 4, Math.PI); F.place(0, 2.2, 0); await step(3);
      let ev = null, hit = false, done = false;
      const o = [on('combat:evade', e => { ev = e; }), on('combat:hit', e => { if (e.on === 'player') hit = true; })];
      await attackOf(F, 'slash', d => (d <= lead && !done ? (done = true, { dodge: dir }) : {}), 0.3);
      o.forEach(x => x());
      rows.push({ dir: dir.y < 0 ? 'back' : dir.x > 0 ? 'right' : 'left', lead, perfect: !!(ev && ev.perfect), hit, counterOpen: !!C.player.counter || !!(ev && ev.perfect) });
    }
    f.end();
    const ok = rows.every(r => r.perfect && !r.hit);
    return { pass: ok, detail: { rows, reward: C.TIMING.perfect } };
  }
  // Compare the actual ground mesh, the fighter's rendered heading and the resolved hit.
  async function enemyLine(pattern, sidestep, hz = 60) {
    await fresh();
    const foe = spawn('line', { model: 'leader', style: 'leader', x: 0, z: 2.3, yaw: 0 });
    const f = C.start({ id: 'k16-line', foes: [foe], arena: ARENA });
    f.nextAttack = Infinity;
    foe.attack(pattern);
    await until(() => foe.state === 'windup', 60);
    const coords = foe.slot.cres.geometry.attributes.position;
    let reach = 0, halfAngle = 0;
    for (let i = 0; i < coords.count; i++) {
      const x = coords.getX(i), z = coords.getZ(i);
      reach = Math.max(reach, Math.hypot(x, z));
      halfAngle = Math.max(halfAngle, Math.abs(Math.atan2(x, z)) * 180 / Math.PI);
    }
    let cueError = 0, lateTurn = 0, releaseYaw, hit = 0, miss = 0, strikes = 0;
    const degrees = radians => Math.abs(Math.atan2(Math.sin(radians), Math.cos(radians))) * 180 / Math.PI;
    const events = [on('combat:hit', e => { if (e.on === 'player') hit++; }),
      on('combat:whiff', e => { if (e.foe === foe) miss++; }), on('combat:strike', () => strikes++)];
    for (let tick = 0; tick < 3 * hz && foe.state !== 'recover'; tick++) {
      const side = sidestep && (foe.state === 'windup' || foe.state === 'strike');
      G.input.feed({ move: { x: side ? 1 : 0, y: 0 }, hold: [] });
      await step(1, false, 1 / hz);
      if (foe.state === 'windup') {
        cueError = Math.max(cueError, degrees(foe.slot.cres.rotation.y - foe.yaw));
        if (foe.t >= foe.raiseEnd) {
          if (releaseYaw === undefined) releaseYaw = foe.yaw;
          lateTurn = Math.max(lateTurn, degrees(foe.yaw - releaseYaw));
        }
      }
    }
    const recovery = foe.state === 'recover';
    events.forEach(off => off()); f.end();
    return { pattern, sidestep, hz, reach: r2(reach), halfAngle: r2(halfAngle), cueError: r2(cueError), lateTurn: r2(lateTurn), hit, miss, strikes, recovery };
  }
  async function enemyGuard() {
    await fresh();
    const foe = spawn('k16-sentry', { model: 'leader', style: 'leader', x: 0, z: 2.3, yaw: 0, poise: 2000 });
    // The leader stays in sword range and has no attack token. First observe his choices while the player is idle.
    const f = C.start({ id: 'k16-guard', foes: [foe], arena: { cx: 0, cz: 4, r: 0.6 } });
    f.nextAttack = Infinity;
    let guardsWithoutInput = 0, previous = foe.state;
    for (let i = 0; i < 720; i++) {
      idle(); await step(1);
      if (foe.state === 'guard' && previous !== 'guard') guardsWithoutInput++;
      previous = foe.state;
    }
    f.end();
    let unknownBlocks = 0, blocked = 0, hits = 0;
    // Twelve neutral leaders, then one who has visibly raised his sword before the input.
    for (let round = 0; round <= 12; round++) {
      await fresh();
      const target = spawn('k16-open-' + round, { model: 'leader', style: 'leader', x: 0, z: 2.3, yaw: 0 });
      const fight = C.start({ id: 'k16-open', foes: [target], arena: ARENA });
      fight.nextAttack = Infinity;
      await step(2);
      if (round === 12) { target.guard(1); await step(12); }
      let previousGuardAge = 0;
      const off = on('combat:hit', e => {
        if (e.on !== target.id) return;
        if (e.kind === 'block') {
          blocked++;
          if (previousGuardAge < 0.099) unknownBlocks++;
        } else hits++;
      });
      for (let i = 0; i < 25; i++) {
        previousGuardAge = target.state === 'guard' ? target.t : 0;
        G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: i === 0 ? ['strike'] : [] });
        await step(1);
      }
      off(); fight.end();
    }
    await fresh();
    const lifting = spawn('k16-lifting', { model: 'leader', style: 'leader', x: 0, z: 2.3, yaw: 0 });
    const fight = C.start({ id: 'k16-lifting', foes: [lifting], arena: ARENA });
    fight.nextAttack = Infinity; await step(2);
    const raisingContacts = [];
    const off = on('combat:hit', e => {
      if (e.on === lifting.id) raisingContacts.push({ kind: e.kind, age: r3(lifting.t), poiseLost: lifting.maxPoise - lifting.poise });
    });
    // His sword starts rising 8 frames after the opener. The opener can land before it is up;
    // the second slash should meet the raised blade.
    for (let i = 0; i < 60; i++) {
      if (i === 8) lifting.guard(1.2);
      G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: i === 0 || i === 18 ? ['strike'] : [] });
      await step(1);
    }
    off(); fight.end();
    return { guardsWithoutInput, unknownBlocks, blocked, hits, raisingContacts };
  }
  // ------------------------------------------------------------------------------------------------ K-16 (C2-07 telegraph language · C2-12 shake · E4-02 the early glint)
  async function K16() {
    await fresh({ juice: false });
    const out = {};
    // the leader's charge: the RED full ring + a red glint + the war cry; his slash: the AMBER crescent
    const Lf = spawn('k16', { model: 'leader', style: 'leader', x: 0, z: -2, yaw: 0, poise: 400 }); Lf.guard = () => false;
    const f = C.start({ id: 'k16', foes: [Lf], arena: ARENA }); f.nextAttack = 1e9;
    await step(10);
    let shout = 0; const os = on('combat:shout', () => shout++);
    const look = () => { const s = Lf.slot; if (!s) return null; const c = s.glint.material.color; return { ring: s.cres.geometry.index.count, glint: [r2(c.r), r2(c.g), r2(c.b)] }; };
    let tele = null; const ot = on('combat:telegraph', e => { if (!tele) tele = e.kind; });
    Lf.attack('charge'); await until(() => tele, 400); await step(5);
    out.charge = { kind: tele, ...look(), warCry: shout };
    ot(); os(); f.end(); R.clear(); await step(5);
    const B = spawn('k16b', { x: 0, z: 2.2, yaw: 0 }); B.guard = () => false;
    C.setHelp('k16b', 1);
    const f2 = C.start({ id: 'k16b', foes: [B], arena: ARENA }); f2.nextAttack = 1e9; await step(10);
    let t2 = null; const o2 = on('combat:telegraph', e => { if (!t2) t2 = e.kind; });
    B.attack('slash'); await until(() => t2, 400); await step(2);
    const early = B.slot ? B.slot.glint.material.color.clone() : null;
    await until(() => B.state === 'windup' && B.t > B.lead + 0.05, 120);
    const later = B.slot ? B.slot.glint.material.color.clone() : null;
    out.slash = { crescent: B.slot ? B.slot.cres.geometry.index.count : null, lead: r2(B.lead), early: early && [r2(early.r), r2(early.g), r2(early.b)], later: later && [r2(later.r), r2(later.g), r2(later.b)] };
    o2(); f2.end(); C.setHelp('k16b', 0);
    // C2-12: the shake is a function of TIME (the same offsets at 30 / 60 / 120 Hz), mostly rotational ≤ 0.6°, none with «تقليل الاهتزاز»
    const cam = new THREE.PerspectiveCamera(), e = new THREE.Euler(0, 0, 0, 'YXZ');
    const shakeRun = hz => {
      const S = createShake(G, () => true); S.add(0.9); const pts = []; let t = 0, max = 0;
      for (let i = 0; i < Math.round(0.6 * hz); i++) {
        cam.position.set(0, 1, 0); cam.quaternion.identity(); S.apply(cam, 1 / hz); t += 1 / hz;
        e.setFromQuaternion(cam.quaternion, 'YXZ'); max = Math.max(max, Math.abs(e.y), Math.abs(e.x));
        if (Math.abs(t * 30 - Math.round(t * 30)) < 1e-6) pts.push([e.y, e.x, e.z]);
      }
      return { pts, maxDeg: max * 180 / Math.PI };
    };
    const s30 = shakeRun(30), s60 = shakeRun(60), s120 = shakeRun(120);
    const diff = (a, b) => { let m = 0; for (let i = 0; i < Math.min(a.pts.length, b.pts.length); i++) for (let k = 0; k < 3; k++) m = Math.max(m, Math.abs(a.pts[i][k] - b.pts[i][k])); return m; };
    const red0 = G.save.settings.reduceShake; G.save.settings.reduceShake = true; const sr = shakeRun(60); G.save.settings.reduceShake = red0;
    J.enabled = true; G.actors.cam.shake(0.3, 0.4); await step(2); const routed = J.shaker.trauma > 0; J.enabled = false; J.reset();
    out.shake = { samples: s60.pts.length, maxDiffRad30: +diff(s30, s60).toExponential(2), maxDiffRad120: +diff(s120, s60).toExponential(2), maxDeg: r2(s60.maxDeg), reducedMaxDeg: r2(sr.maxDeg), camShakeRouted: routed };
    const previousRng = G.rng;
    G.rng = previousRng.fork('K16-commitment');
    try {
      out.seed = G.rng.seed;
      out.lines = [];
      for (const [pattern, sidestep] of [['thrust', false], ['thrust', true], ['slash', true], ['double', false]]) {
        out.lines.push(await enemyLine(pattern, sidestep));
      }
      for (const hz of [30, 120]) out.lines.push(await enemyLine('thrust', true, hz));
      G.rng = previousRng.fork('K16-guard');
      out.guard = await enemyGuard();
    } finally { G.rng = previousRng; }
    const footprint = out.lines.every(line => line.reach === (line.pattern === 'thrust' ? C.TIMING.thrustReach : C.TIMING.reach) &&
      line.halfAngle === (line.pattern === 'thrust' ? C.TIMING.thrustArc : C.TIMING.arc) / 2 &&
      line.cueError < 0.01 && line.lateTurn < 0.01 && line.recovery);
    const thrustEscaped = out.lines.filter(line => line.pattern === 'thrust' && line.sidestep).every(line => line.miss === 1 && line.hit === 0);
    const contact = out.lines[0].hit === 1 && thrustEscaped && out.lines[2].hit === 1 && out.lines[3].strikes === 2;
    const [earlyHit, followUp] = out.guard.raisingContacts;
    const raise = earlyHit?.kind === 'hit' && earlyHit.poiseLost === C.TIMING.foe.strike && earlyHit.age > 0 && earlyHit.age < 0.1 &&
      followUp?.kind === 'block' && followUp.age >= 0.1 && followUp.poiseLost === earlyHit.poiseLost;
    const readableGuard = out.guard.guardsWithoutInput > 0 && out.guard.unknownBlocks === 0 && out.guard.blocked === 1 && out.guard.hits === 12 && raise;
    const ch = out.charge, sl = out.slash, sh = out.shake;
    const ok = footprint && contact && readableGuard && ch.kind === 'charge' && ch.ring === 240 && ch.glint[0] > 0.9 && ch.glint[1] < 0.4 && ch.warCry >= 1 &&
      sl.crescent === 84 && sl.lead > 0.15 && sl.early && sl.early[2] > 0.9 && sl.early[0] < 0.7 && sl.later && sl.later[0] > 0.9 && sl.later[2] < 0.5 &&
      sh.samples >= 15 && sh.maxDiffRad30 < 1e-6 && sh.maxDiffRad120 < 1e-6 && sh.maxDeg > 0.1 && sh.maxDeg <= 0.6 && sh.reducedMaxDeg === 0 && sh.camShakeRouted;
    return { pass: ok, detail: out };
  }
  // ------------------------------------------------------------------------------------------------ K-17 (E4-02 + C2-14: dignified difficulty)
  async function K17() {
    await fresh({ juice: false });
    const S = G.save, d0 = S.settings.difficulty, out = {};
    const setD = v => { S.settings.difficulty = v; G.events.emit('settings:changed', S.settings); };   // (S.load() replaces the settings object)
    // the help is saved per fight and survives a reload of the save; a new journey forgets it
    setD('balanced'); C.setHelp('k17', 2); S.commit(); S.load();
    out.saved = { afterReload: C.helpOf('k17'), inData: S.data.help && S.data.help.k17 };
    // «قصة»: help ≥ 2 everywhere, الثبات holds shorter (steady.hold decorated), the matchlock / wolf window / thirst eased
    setD('story');
    let req = null; const hp = G.sys.steady.hold({ seconds: 2, labelKey: 'steady.hold' }); await step(1); req = G.sys.steady.activeRequest; const reqSecs = req && r2(req.seconds);
    G.sys.steady.onBeatEnd && G.sys.steady.onBeatEnd(); if (hp && hp.catch) hp.catch(() => {});
    G.sys.survival.set({ drain: true }); pl.setScripted(false); idle(); await step(30);
    const drainStory = G.sys.survival.drainRate;
    setD('balanced'); await step(30); const drainBal = G.sys.survival.drainRate;
    setD('story');
    out.story = { helpNewFight: C.helpOf('k17new'), steadySeconds: reqSecs, rifleTol: C.assist.rifleTol, wolfWindow: C.assist.wolfWindow, drainStory: r3(drainStory), drainBalanced: r3(drainBal) };
    G.sys.survival.set({ drain: false });
    // «تحدٍّ»: no help, the saved help is cleared
    setD('challenge'); out.challenge = { help: C.helpOf('k17'), saved: Object.keys(S.data.help || {}).length };
    // the third defeat (balanced) → the retry opens with the grandfather's offer; the fight holds until it is answered
    setD('balanced'); S.data.storyOffered = false; C.setHelp('k17o', 2);
    const F = spawn('k17o', { x: 0, z: 2.2, yaw: 0 }); F.guard = () => false;
    let f = C.start({ id: 'k17o', foes: [F], arena: ARENA });
    let res = null; f.done.then(r => { res = r; }, () => {});
    for (let n = 0; !res && n < 60 * 120; n++) { if (C.player.state === 'ready' && C.player.poise > 5) C.player.poise = 5; idle(); await step(1); }
    out.defeat = { result: res && res.result, savedAfter: S.data.help.k17o };
    R.clear(); pl.teleport(0, 4, Math.PI); pl.setScripted(false);
    const F2 = spawn('k17o2', { x: 0, z: 2.2, yaw: 0 }); F2.guard = () => false;
    f = C.start({ id: 'k17o', foes: [F2], arena: ARENA });
    let tele = 0; const ot = on('combat:telegraph', () => tele++);
    await step(240);
    const offerShown = !!C.ui.offer, panel = !!document.querySelector('.chud .offer:not(.off)'), heldTele = tele;
    const yb = document.querySelector('.chud .offer button.yes'), yr = yb && yb.getBoundingClientRect();
    const tappable = !!yr && yr.width >= 44 && yb.contains(document.elementFromPoint(yr.left + yr.width / 2, yr.top + yr.height / 2));   // nothing above it
    C.answerOffer(true); await step(5);
    out.offer = { shown: offerShown, panel, tappable, telegraphsWhileOpen: heldTele, afterAccept: C.difficulty, help: f.help, maxAttackers: f.maxAttackers };
    ot(); f.end();
    // a new journey starts with no saved help
    S.reset(); out.newJourney = { help: Object.keys(S.data.help || {}).length, offered: S.data.storyOffered };
    S.settings.difficulty = d0 && d0 !== 'challenge' ? d0 : 'balanced'; G.events.emit('settings:changed', S.settings);
    const o = out;
    const ok = o.saved.afterReload === 2 && o.saved.inData === 2 && o.story.helpNewFight === 2 && o.story.steadySeconds === 1.5 && o.story.rifleTol > 1 && o.story.wolfWindow > 0 &&
      o.story.drainStory > 0 && Math.abs(o.story.drainStory / o.story.drainBalanced - C.TIMING.assist.story.thirst) < 0.05 && o.challenge.help === 0 && o.challenge.saved === 0 &&
      o.defeat.result === 'defeat' && o.defeat.savedAfter === 3 && o.offer.shown && o.offer.panel && o.offer.tappable && o.offer.telegraphsWhileOpen === 0 && o.offer.afterAccept === 'story' && o.offer.help >= 2 &&
      o.newJourney.help === 0 && o.newJourney.offered === false;
    return { pass: ok, detail: out };
  }

  const ALL = { 'K-01': K01, 'K-02': () => withFightSeed('K-02', K02), 'K-03': K03, 'K-04': K04, 'K-05': () => withFightSeed('K-05', K05), 'K-06': K06, 'K-07': K07, 'K-08': K08, 'K-09': K09, 'K-10': K10, 'K-11': K11, 'K-12': K12, 'K-13': K13,
    'K-14': K14, 'K-15': K15, 'K-16': K16, 'K-17': K17, 'K-Target': targetHandover };
  return {
    fencer, masher, botFight, fresh, step,
    async run() {
      for (const id of Object.keys(ALL)) {
        if (!want(id)) continue;
        const t = performance.now();
        try { items[id] = await ALL[id](); } catch (e) { items[id] = { pass: false, detail: 'threw: ' + String(e && e.stack || e).slice(0, 500) }; }
        items[id].wallSec = r2((performance.now() - t) / 1000);
      }
      if (C.active) C.active.end();
      G.state.fastText = true; J.enabled = false;
      return { items, errors: H.errors.slice(-5) };
    },
  };
}
