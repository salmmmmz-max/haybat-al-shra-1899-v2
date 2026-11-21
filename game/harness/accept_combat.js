/**
 * Acceptance checks — group p2_combat (K-01 … K-13), in-page, deterministic (sim time stepped at 1/60 s, seeded rng).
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

export const assets = arenaAssets;
const DT = 1 / 60;
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const wall = ms => new Promise(r => setTimeout(r, ms));

export async function run(G, params) {
  const H = window.__hs;
  const only = params.only ? String(params.only).split(',') : null;
  const want = id => !only || only.includes(id);
  const C = G.sys.combat, R = G.actors.raiders, J = G.sys.juice, W = G.actors.wolves, pl = G.actors.player;
  let tk = 0;
  async function step(n = 1, render = false) {
    for (let i = 0; i < n; i++) { G.loop.render = render && i === n - 1; G.loop.tick(DT); for (let k = 0; k < 10; k++) await null; if (++tk % 300 === 0) await wall(0); }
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
      Math.max(...hy) < 0.5 && held.every(c => c === 'down') && yieldT !== null && F.state === 'yielded' && F.actor.clip === 'sit';
    return { pass: ok, detail: { clipsPlayed: order, swings: swings.slice(0, 4), hitsOnFoe: hits, poiseAfter3: poise3, downAfterStrike4: downT !== null ? r2(downT) : null,
      hipsWhileDown: hy.length ? [r2(Math.min(...hy)), r2(Math.max(...hy))] : null, clipWhileDown: [...new Set(held)], yieldAt: yieldT !== null ? r2(yieldT) : null, state: F.state, clip: F.actor.clip } };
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
      let tele = null, parry = false, block = false, hit = false, scaleLow = 0, staggered = false, counterOpen = false, prevP = C.player.poise, drop = null, parryT = null, tapped = false, cKind = null, cDmg = 0, fp = 0, minScale = 1, stopT = 0;
      const oc = on('combat:hit', e => { if (e.on !== 'player' && tapped && cKind === null) { cKind = e.kind; cDmg = fp - F.poise; } });
      const o = [on('combat:telegraph', e => { if (!tele) tele = { t: C.clock, in: e.in, kind: e.kind }; }), on('combat:parry', () => { parry = true; }),
        on('combat:hit', e => { if (e.on === 'player') { if (e.kind === 'block') { block = true; if (drop === null) drop = prevP - C.player.poise; } else hit = true; } })];
      let n = 0;
      while ((F.busy || C.player.state !== 'ready') && n++ < 600) { idle(); await step(1); }   // start between two attacks
      tele = null; hit = false; block = false; drop = null;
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
        if (J.scale > 0 && J.scale < 1) { scaleLow++; minScale = Math.min(minScale, J.scale); } else if (J.scale === 0) stopT++;
        if (parry && F.state === 'stagger') staggered = true;
        if (parry && C.player.counter) counterOpen = true;
        if (now > impact + 0.6 && G.time.now > (parryT || 0) + 0.6) break;
      }
      idle(); o.forEach(x => x()); oc();
      return { pressedBeforeImpact: early, parry, block, hit, poise: [r2(p0), r2(C.player.poise)], poiseDropAtBlock: drop === null ? null : r2(drop), slowmoSecs: r2(scaleLow * DT), slowmoScale: r2(minScale), hitStopTicks: stopT, staggered, counterOpen,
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
  async function K09() {
    const out = {};
    await fresh({ juice: true });
    let foes = [spawn('f1', { x: -4, z: -1 }), spawn('f2', { x: 4, z: -1, tint: 0xb4c0ff }), spawn('f3', { x: 0, z: -4, style: 'feinter', tint: 0xf0d0b0 }), R.spawn('fl', { model: 'leader', x: 0, z: 11, style: 'leader' })];
    let res = await botFight(C.start({ id: 'k09a', foes, arena: ARENA }), fencer(), 240);
    out.fencerVs3PlusLeader = res;
    await fresh({ juice: true });
    res = await botFight(C.start({ id: 'k09b', foes: [spawn('m1', { x: 0, z: -1 })], arena: ARENA }), masher(), 180);
    out.masherVs1 = res;
    await fresh({ juice: true });
    foes = [spawn('n1', { x: -4, z: -1 }), spawn('n2', { x: 4, z: -1, tint: 0xb4c0ff }), spawn('n3', { x: 0, z: -4, tint: 0xf0d0b0 })];
    res = await botFight(C.start({ id: 'k09c', foes, arena: ARENA }), masher(), 180);
    out.masherVs3 = res;
    const ok = out.fencerVs3PlusLeader.result === 'won' && out.masherVs1.result === 'won' && out.masherVs3.knockdowns >= 1;
    return { pass: ok, detail: out };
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
    const s0 = J.stats.stopTicks; let zeroTicks = 0, hitSeen = false;
    const o = on('combat:hit', e => { if (e.on !== 'player') hitSeen = true; });
    G.input.feed({ hold: [], press: ['strike'] }); await step(1);
    for (let i = 0; i < 40; i++) { idle(); await step(1); if (hitSeen && J.scale === 0) zeroTicks++; }
    o();
    const stop = J.stats.stopTicks - s0;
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
    const ok = stop >= 3 && stop <= 4 && zeroTicks >= 3 && zeroTicks <= 4 && sparksAfter > 0 && calls.android === 2 && calls.ios === 0;
    return { pass: ok, detail: { hitStopTicks: stop, frozenTicksSeen: zeroTicks, parried, sparksAliveAfter6Ticks: sparksAfter, vibrateCalls: calls } };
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

  const ALL = { 'K-01': K01, 'K-02': K02, 'K-03': K03, 'K-04': K04, 'K-05': K05, 'K-06': K06, 'K-07': K07, 'K-08': K08, 'K-09': K09, 'K-10': K10, 'K-11': K11, 'K-12': K12, 'K-13': K13 };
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
