/**
 * Acceptance checks of fix group "p1_flow" (chapter logic, fairness, progress) — the real chapters, stepped sim time, inputs fed
 * per tick the way a player's thumbs would (stick, button, taps through dialogue); real-time pacing (fastText off) where it matters.
 *   node tools/shot.cjs "/harness/harness.html?m=accept_p1_flow&test=1" --quiet \
 *     --until "window.__harness && (window.__harness.ready || window.__harness.error)" --print "await window.__harness.api.run()"
 * One item or a few: add &only=C4-09,C3-06 to the URL. Prints { items: { id: { pass, detail } } }.
 */
import * as THREE from 'three';
import { pointOf } from '../src/core/math.js';

export const assets = [];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const DT = 1 / 60;
const fwdV = new THREE.Vector3();

export async function run(G, params) { return { run: () => check(G, params || {}) }; }

async function check(G, params) {
  const items = {};
  const only = params.only ? String(params.only).split(',') : null;
  const want = id => !only || only.includes(id);
  const rec = (id, pass, detail) => { items[id] = { pass: !!pass, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) }; };
  const flush = async () => { for (let k = 0; k < 10; k++) await null; };
  const pl = () => G.actors.player;
  const r2 = v => Math.round(v * 100) / 100, r1 = v => Math.round(v * 10) / 10;
  const hyp = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  let ticks = 0;
  /** one 1/60 s tick: the policy feeds the input first (as a thumb would), then the game advances */
  async function tick(policy) {
    if (policy) policy();
    G.loop.render = false; G.loop.tick(DT); await flush();
    if (++ticks % 240 === 0) await sleep(0);
  }
  async function runFor(sec, policy, each) { for (let i = 0, n = Math.round(sec / DT); i < n; i++) { await tick(policy); if (each && each() === true) return true; } return false; }
  async function runUntil(pred, sec, policy, each) { for (let i = 0, n = Math.round(sec / DT); i < n; i++) { if (pred()) return true; await tick(policy); if (each) each(); } return pred(); }
  /** cold start of a beat (real loading time, then stepped time) */
  async function start(ch, beat, { flags = {}, fast = false, choices = {} } = {}) {
    G.sys.director.stop();
    G.save.data.cp = null; G.save.data.flags = { ...(G.save.data.flags || {}), ...flags };
    G.state.autoChoice = choices; G.state.autoPlay = true; G.state.fastText = fast; G.state.beat = null;
    G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
    let started = false; const off = G.events.on('beat:start', e => { if (e && e.beat === beat) started = true; });
    G.sys.director.startChapter(ch, beat);
    const t0 = performance.now();
    while (performance.now() - t0 < 120000 && !(started && G.state.mode !== 'loading')) { await sleep(20); G.loop.render = false; G.loop.tick(DT); await flush(); }
    off();
    Object.assign(G.state.flags, flags);
    G.loop.render = false; G.loop.tick(DT); await flush();      // (sim time moves on: this run's marks never equal the last run's events)
    return started;
  }
  /** stick toward a point on foot (relative to the camera, like the touch stick) */
  const walkToward = (p, mag = 1) => {
    const P = pl(), cy = G.actors.cam.yaw || 0, a = Math.atan2(p.x - P.pos.x, p.z - P.pos.z) - cy;
    return { x: -Math.sin(a) * mag, y: Math.cos(a) * mag };
  };
  /** stick toward a point in the saddle (x steers, y = pace) */
  const rideToward = (p, pace = 1) => {
    const P = pl(), want = Math.atan2(p.x - P.pos.x, p.z - P.pos.z);
    let e = want - P.yaw; e = Math.atan2(Math.sin(e), Math.cos(e));
    return { x: Math.max(-1, Math.min(1, -e * 2.5)), y: pace };
  };
  /** a player policy: taps through dialogue every `tap` s, the stick from `move()`, buttons from `hold()` */
  function player({ tap = 0.6, move = null, hold = null } = {}) {
    let tT = 0;
    return () => {
      tT += DT;
      const dlg = G.state.mode === 'dialogue';
      const press = dlg && tT > tap ? ['skip'] : [];
      if (press.length) tT = 0;
      G.input.feed({ move: (move && move()) || { x: 0, y: 0 }, hold: (hold && hold()) || [], press });
    };
  }
  /** follows the objective like a player (stick to its target, the button held next to it); `idle()` = the thumb when there is
   *  nothing to follow (impatient: pushed forward), `nonPlay()` = the thumb during dialogue / cinematics */
  function follower({ tap = 0.6, idle = null, nonPlay = null, near = 2.0, hold = null } = {}) {
    return player({
      tap,
      move: () => {
        if (G.state.mode !== 'play') return nonPlay ? nonPlay() : null;
        const o = G.sys.objectives.current;
        if (o && o.at) { const q = pointOf(o.at), p = { x: q.x, z: q.z }; if (hyp(pl().pos, p) > near) return pl().mounted ? rideToward(p, 1) : walkToward(p, 1); return null; }
        return idle ? idle() : null;
      },
      hold: () => {
        if (hold) { const h = hold(); if (h) return h; }
        const o = G.sys.objectives.current, req = G.sys.steady.activeRequest, cur = G.sys.interact.current;
        if (req) return ['interact'];
        // a hold entry is held (re-pressed when it is not filling: it only arms on a press that starts while it is the verb), a tap entry tapped
        if (cur) return cur.hold > 0 ? (G.sys.interact.verb.progress > 0 || (G.time.now % 2.4) < 2.0 ? ['interact'] : []) : (G.time.now % 0.5) < 0.25 ? ['interact'] : [];
        if (o && o.at) { const q = pointOf(o.at); if (hyp(pl().pos, { x: q.x, z: q.z }) <= near + 1.5) return (G.time.now % 0.5) < 0.25 ? ['interact'] : []; }
        return [];
      },
    });
  }
  const toasts = [];
  const hud = G.ui.hud, toast0 = hud.toast.bind(hud);
  hud.toast = (msg, s) => { toasts.push({ t: G.time.now, text: typeof msg === 'string' ? msg : (msg && msg.text) || '' }); return toast0(msg, s); };
  const evlog = [];
  for (const n of ['beat:start', 'beat:fail', 'beat:end', 'steady:start', 'steady:end', 'weather:gustWarn', 'dialogue:open', 'player:dismounted', 'player:mounted'])
    G.events.on(n, e => evlog.push({ n, t: G.time.now, beat: G.state.beat, e: e && (n === 'beat:fail' ? e.textKey : (e.beat || e.id || (e.ok !== undefined ? String(e.ok) : ''))) }));
  const evSince = (t0, n) => evlog.filter(x => x.t >= t0 && x.n === n);

  // ============================================================================================ C4-09 / أ٤
  if (want('C4-09')) {
    const out = {};
    let fadeA = 0; const sf0 = G.ui.cards.setFade.bind(G.ui.cards);
    G.ui.cards.setFade = a => { fadeA = a; return sf0(a); };
    /** an impatient thumb through c4_collapse: the stick pushed forward the whole time (dialogue, cinematics, after them),
     *  dialogue tapped every 0.2 s. Dead time counts only while the screen is visible (fade < 0.5); an unasked walk = the hero
     *  moving on his own (scripted, on foot) before the mount objective — the asked-for mount approach and the hop are not walks. */
    const collapse = async () => {
      let slide = 0, prevC = null, dead = 0, deadMax = 0, autoWalk = 0, prevP = null, kneelMounted = 0, mountObj = false; const segs = [], deads = [];
      const push = () => ({ x: 0.3, y: 1 });
      const pol = follower({ tap: 0.2, idle: push, nonPlay: push });
      const t0 = G.time.now;
      await runUntil(() => G.state.beat !== 'c4_collapse', 150, pol, () => {
        const P = pl(), c = P.mounted, o = G.sys.objectives.current;
        if (o && o.key === 'c4_collapse.obj') mountObj = true;
        if (c && c.kneeling) { kneelMounted += DT; if (prevC) slide += Math.hypot(c.pos.x - prevC.x, c.pos.z - prevC.z); prevC = { x: c.pos.x, z: c.pos.z }; } else prevC = null;
        const play = G.state.mode === 'play';
        const idle = play && fadeA < 0.5 && !o && !G.sys.interact.current && !G.sys.steady.activeRequest;
        dead = idle ? dead + DT : 0; if (dead > deadMax) deadMax = dead;
        if (prevP && play && fadeA < 0.5 && !mountObj && P.mode === 'scripted' && !P.mounted) { const m = Math.hypot(P.pos.x - prevP.x, P.pos.z - prevP.z); if (m < 0.3) { autoWalk += m; if (m > 0.001) segs.push(r1(G.time.now - t0) + ':' + (o ? o.key : '-') + ':' + r2(m)); } }
        if (idle && dead === DT) deads.push(r1(G.time.now - t0) + ':' + G.state.beat);
        prevP = { x: P.pos.x, z: P.pos.z };
      });
      return { slide: r2(slide), kneelMounted: r1(kneelMounted), deadGap: r1(deadMax), autoWalkInPlay: r1(autoWalk), endBeat: G.state.beat, secs: r1(G.time.now - t0), mounted: !!pl().mounted, segs: segs.slice(0, 12), deads: deads.slice(0, 8) };
    };
    try {
      // (1) the natural way in: c4_stranger (fast; he gives the water) hands over to c4_collapse, played in real time
      let inC = false; const offB = G.events.on('beat:start', e => { if (e && e.beat === 'c4_collapse') { inC = true; G.state.fastText = false; } });
      await start(4, 'c4_stranger', { fast: true, choices: { c4_stranger: true } });
      await runUntil(() => inC, 120, follower({ tap: 0.2 }));
      offB();
      out.played = inC ? await collapse() : { error: 'c4_collapse never started', beat: G.state.beat };
      // (2) a checkpoint (cold) start of the beat
      await start(4, 'c4_collapse', { flags: { gaveWater: true } });
      out.cold = await collapse();
    } catch (e) { out.exception = String(e && e.stack || e).split('\n').slice(0, 3).join(' | '); }
    G.ui.cards.setFade = sf0;
    const ok = r => r && r.slide < 0.05 && r.deadGap <= 3 && r.autoWalkInPlay < 0.5 && r.endBeat === 'c4_search';
    rec('C4-09', !out.exception && ok(out.played) && ok(out.cold), out);
  }

  // ============================================================================================ C4-01
  if (want('C4-01')) {
    const out = {};
    try {
      await start(4, 'c4_ridge', { fast: true });
      const fire = G.sys.director.level.poi('fire');
      let revealAt = null; const off = G.events.on('dialogue:open', e => { if (e && e.id === 'c4_ridge.see' && !revealAt) revealAt = { x: r1(pl().pos.x), z: r1(pl().pos.z) }; });
      let minFire = 1e9;
      // ride straight at the glow over the fire (what the toast invites)
      await runUntil(() => revealAt || G.state.beat !== 'c4_ridge', 80, player({ tap: 0.3, move: () => (G.state.mode === 'play' ? rideToward(fire, 1) : null) }),
        () => { minFire = Math.min(minFire, hyp(pl().pos, fire)); });
      off();
      Object.assign(out, { revealAt, minFireDist: r1(minFire), beat: G.state.beat });
    } catch (e) { out.exception = String(e && e.stack || e).split('\n').slice(0, 3).join(' | '); }
    rec('C4-01', !out.exception && out.revealAt && out.revealAt.z <= 182, out);
  }

  // ============================================================================================ C4-06 / P1-15 / C5-17
  if (want('BOUNDS')) {
    const res = {};
    const one = async (ch, beat, key) => {
      await start(ch, beat, { fast: true });
      await runFor(0.5, player());
      const B = G.world.level.current.bounds, P = pl();
      const n0 = toasts.length;
      const dx = 1, x = B.x + (B.r + 6) * dx;
      P.teleport(x, B.z, Math.PI / 2); G.actors.cam.snap();
      await runFor(7, player({ move: () => walkToward({ x: x + 50, z: B.z }, 1) }));
      const mine = toasts.slice(n0).filter(t => t.text === G.t(key) || /بعيد|تأبى|صفير/.test(t.text));
      const sameTime = mine.length ? Math.max(...mine.map(a => mine.filter(b => Math.abs(b.t - a.t) < 0.5).length)) : 0;
      return { n: mine.length, stacked: sameTime, texts: [...new Set(mine.map(m => m.text))] };
    };
    try {
      res.c1 = await one(1, 'c1_trail', 'c1.bounds');
      res.c4 = await one(4, 'c4_search', 'c4.bounds');
      res.c5 = await one(5, 'c5_signal', 'c5.bounds');
      res.c5day = await one(5, 'c5_staff', 'c5.bounds');
    } catch (e) { res.exception = String(e && e.stack || e).split('\n').slice(0, 3).join(' | '); }
    const ok = k => res[k] && res[k].n >= 1 && res[k].stacked === 1;
    rec('C4-06', !res.exception && ok('c4'), res.c4 || res);
    rec('P1-15', !res.exception && ok('c1'), res.c1 || res);
    rec('C5-17', !res.exception && ok('c5') && ok('c5day') && res.c5day.texts.every(t => !/العتمة/.test(t)), { night: res.c5, day: res.c5day });
  }

  // ============================================================================================ C3-06 (every campfire)
  if (want('C3-06')) {
    const res = {};
    const foot = async (ch, beat, fireKey) => {
      await start(ch, beat, { fast: true });
      const L = G.sys.director.level, f = L.poi(fireKey);
      await runFor(0.3, player());
      pl().setScripted(false);
      pl().teleport(f.x + 4.5, f.z + 0.3, -Math.PI / 2); G.actors.cam.snap(); G.actors.cam.yaw = -Math.PI / 2;
      let min = 1e9;
      await runFor(4, player({ move: () => walkToward(f, 1) }), () => { min = Math.min(min, hyp(pl().pos, f)); });
      const cols = G.world.props.colliders.filter(c => hyp(c, f) < 0.4);
      return { minDist: r2(min), colliders: cols.map(c => r2(c.r)) };
    };
    try {
      res.L1_camp = await foot(1, 'c1_scream', 'fire');                // p2_opening: was c1_wake
      res.L2_jal = await foot(3, 'c3_wolves', 'fire');
      res.L3_haya = await foot(5, 'c5_signal', 'fire');
      // the camel too: ride at the camp fire (L1, c1_mud: mounted, the Sheikh is at the well — p2_opening: was c1_decision) — every
      // fire carries the same campfire collider (in ch4 the crest reveal now fires 62 m before the basin fire: C4-01)
      await start(1, 'c1_mud', { fast: true });
      const f = G.sys.director.level.poi('fire');
      await runUntil(() => pl().mode === 'mounted', 10, player());
      pl().teleport(f.x + 9, f.z - 0.5, -Math.PI / 2); G.actors.cam.snap();
      let min = 1e9;
      await runFor(6, player({ move: () => (G.state.mode === 'play' ? rideToward(f, 0.6) : null) }), () => { min = Math.min(min, hyp(pl().pos, f)); });
      res.L1_camel = { minDist: r2(min) };
    } catch (e) { res.exception = String(e && e.stack || e).split('\n').slice(0, 3).join(' | '); }
    const okF = k => res[k] && res[k].minDist >= 0.9;
    rec('C3-06', !res.exception && okF('L1_camp') && okF('L2_jal') && okF('L3_haya') && res.L1_camel && res.L1_camel.minDist >= 1.5, res);
  }

  const ex = e => String(e && e.stack || e).split('\n').slice(0, 3).join(' | ');
  /** steady's fail counters persist through a chapter: a fake chapter change clears them (each probe starts fresh) */
  const freshFails = () => G.events.emit('beat:start', { chapter: -1, beat: '__probe' });
  const sfxLog = [];
  const sfx0 = G.audio.sfx.bind(G.audio);
  G.audio.sfx = (id, o) => { sfxLog.push({ id, t: G.time.now, p: { x: pl().pos.x, z: pl().pos.z } }); return sfx0(id, o); };
  const glints = []; const glint0 = hud.glint.bind(hud);
  hud.glint = b => { glints.push({ t: G.time.now, b }); return glint0(b); };
  const impacts = [];
  const glowF = G.world.props.glow.bind(G.world.props);
  G.world.props.glow = (p, o) => { if (o && o.color === 0xc9a877 && G.state.chapter === 5) impacts.push({ t: G.time.now, x: p.x, z: p.z, hx: pl().pos.x, hz: pl().pos.z, yaw: pl().yaw, src: 'glow' }); return glowF(p, o); };
  G.events.on('shot:impact', e => impacts.push({ t: G.time.now, x: e.x, z: e.z, hx: pl().pos.x, hz: pl().pos.z, yaw: pl().yaw, src: 'event' }));
  /** the impact in the hero's frame at that moment: ahead (+ in front), side (+ right), dist */
  const rel = i => { const fx = Math.sin(i.yaw), fz = Math.cos(i.yaw), dx = i.x - i.hx, dz = i.z - i.hz; return { ahead: r2(dx * fx + dz * fz), right: r2(dx * -Math.cos(i.yaw) + dz * Math.sin(i.yaw)), dist: r2(Math.hypot(dx, dz)) }; };
  const impactsOf = t0 => { const ev = impacts.filter(i => i.t >= t0 && i.src === 'event'); return ev.length ? ev : impacts.filter(i => i.t >= t0 && i.src === 'glow'); };

  // ============================================================================================ C4-02
  if (want('C4-02')) {
    const out = {};
    try {
      await start(4, 'c4_search', { fast: true, flags: { gaveWater: false } });
      const L = G.sys.director.level, well = L.poi('well'), crest = L.poi('crest');
      let tCross = null, revealT = null; const t0 = G.time.now;
      const off = G.events.on('dialogue:open', e => { if (e && e.id === 'c4_ridge.see' && revealT === null) revealT = G.time.now; });
      // the qata fly to the water: ride straight at the well, as the objective «اتبع القطا» says
      await runUntil(() => revealT !== null || (tCross !== null && G.time.now - tCross > 20), 260,
        player({ tap: 0.3, move: () => (G.state.mode === 'play' ? rideToward(well, 1) : null) }),
        () => { if (tCross === null && pl().pos.z >= crest.z - 4) { tCross = G.time.now; out.crossBeat = G.state.beat; out.objAtCross = G.sys.objectives.current && G.sys.objectives.current.key; } });
      off();
      Object.assign(out, { tCross: tCross && r1(tCross - t0), revealAfter: revealT !== null && tCross !== null ? r1(revealT - tCross) : null, beat: G.state.beat, p: [r1(pl().pos.x), r1(pl().pos.z)], thirst: r1(G.sys.survival.thirst) });
    } catch (e) { out.exception = ex(e); }
    rec('C4-02', !out.exception && out.revealAfter !== null && out.revealAfter <= 6, out);
  }

  // ============================================================================================ C5-01
  if (want('C5-01')) {
    const out = {};
    try {
      freshFails();
      await start(5, 'c5_scout');
      const L = G.sys.director.level, foot = L.poi('foot'), fire = L.poi('fire');
      const axis = { x: fire.x - foot.x, z: fire.z - foot.z }, al = Math.hypot(axis.x, axis.z); axis.x /= al; axis.z /= al;
      const along = p => (p.x - foot.x) * axis.x + (p.z - foot.z) * axis.z;
      let maxZcount = -1e9, maxZscout = -1e9, walkStart = null, walkEnd = null, sweep = 0;
      const barks = []; const offB = G.events.on('dialogue:bark', e => { if (e && /^c5_walk\.bark/.test(e.id)) barks.push({ id: e.id.slice(-1), along: r1(along(pl().pos)) }); });
      const offS = G.events.on('steady:start', () => { if (G.state.beat === 'c5_walk' && walkStart === null) walkStart = { t: G.time.now, along: r1(along(pl().pos)) }; });
      const offE = G.events.on('steady:end', e => { if (G.state.beat === 'c5_walk' && walkEnd === null) walkEnd = { t: G.time.now, ok: e.ok }; });
      const t0 = G.time.now;
      // a player who follows the marker; with nothing to walk to he sweeps the basin with the eye held
      const pol = follower({
        tap: 0.6,
        idle: () => null,
        hold: () => (G.state.beat === 'c5_scout' && G.sys.objectives.current && G.sys.objectives.current.key === 'c5_scout.obj' ? ['firasa'] : null),
      });
      // with the eye held he drags the view onto each man still uncounted (thumb-sized look input, like the chapter's own bot)
      const look = () => {
        if (!(G.state.beat === 'c5_scout' && G.state.mode === 'play' && G.sys.objectives.current && G.sys.objectives.current.key === 'c5_scout.obj')) return;
        const o = G.sys.objectives.current; if (o.at) { const q = pointOf(o.at); if (hyp(pl().pos, { x: q.x, z: q.z }) > 2.0) return; }
        const P = pl(), left = G.sys.firasa.clues.filter(c => c.type === 'creature' && !c.seen).sort((a, b) => hyp(P.pos, a) - hyp(P.pos, b));
        if (!left.length) return; const m = left[0]; sweep += DT;
        // the thumb drags the view centre onto him: errors measured from the real camera (position + forward), like an eye would
        const cp = G.camera.position, f = G.camera.getWorldDirection(fwdV), dx = m.x - cp.x, dyv = m.y - cp.y, dz = m.z - cp.z, dl = Math.hypot(dx, dyv, dz) || 1;
        const ey = Math.atan2(Math.sin(Math.atan2(dx, dz) - Math.atan2(f.x, f.z)), Math.cos(Math.atan2(dx, dz) - Math.atan2(f.x, f.z)));
        const ee = Math.asin(Math.max(-1, Math.min(1, dyv / dl))) - Math.asin(Math.max(-1, Math.min(1, f.y)));
        G.input.feed({ look: { x: Math.max(-0.12, Math.min(0.12, -ey * 8 * DT)), y: Math.max(-0.08, Math.min(0.08, ee * 8 * DT)) } });
      };
      const walkPol = player({ tap: 0.6, move: () => (G.state.mode === 'play' ? walkToward(fire, 1) : null) });
      await runUntil(() => G.state.beat === 'c5_words' || G.time.now - t0 > 240, 250, () => { if (G.state.beat === 'c5_walk') walkPol(); else { pol(); look(); } }, () => {
        if (G.state.beat === 'c5_scout') { maxZscout = Math.max(maxZscout, pl().pos.z); if (G.sys.objectives.current && G.sys.objectives.current.key === 'c5_scout.obj') maxZcount = Math.max(maxZcount, pl().pos.z); }
      });
      offB(); offS(); offE();
      const shots = sfxLog.filter(x => x.t >= t0 && x.id === 'sfx_shot').map(x => r1(along(x.p)));
      Object.assign(out, { maxZcount: r1(maxZcount), maxZscout: r1(maxZscout), footZ: foot.z, walkStart, walkSecs: walkStart && walkEnd ? r1(walkEnd.t - walkStart.t) : null, walkOk: walkEnd && walkEnd.ok, barks, shotsAlong: shots, beat: G.state.beat });
      if (G.state.beat === 'c5_scout') { const F = G.sys.firasa, o = G.sys.objectives.current; out.diag = { amt: F.amount, active: F.active, allowed: F.allowed, range: F.range, obj: o && o.key, sweep: r1(sweep), mode: G.state.mode, pmode: pl().mode, pos: [r1(pl().pos.x), r1(pl().pos.z)], wadha: G.actors.camels.get('wadha') && [r1(G.actors.camels.get('wadha').pos.x), r1(G.actors.camels.get('wadha').pos.z)], cur: G.sys.interact.current && G.sys.interact.current.id, verb: G.sys.interact.verb.kind, entries: (G.sys.interact.entries || []).map(e => e.id), mv: [G.input.move.x, G.input.move.y], held: G.input.held('interact'), lim: pl().limits.map(l => l.tag), moving: pl().moving, speed: pl().speed, clues: F.clues.map(c => c.id + (c.seen ? '+' : '-') + Math.round(G.actors.cam.aimError({ x: c.x, y: c.y, z: c.z }) * 57.3)) }; }
    } catch (e) { out.exception = ex(e); }
    rec('C5-01', !out.exception && out.maxZcount <= out.footZ - 4 && out.walkStart && out.walkStart.along < 3 && out.shotsAlong.length === 2 && out.shotsAlong[0] >= 15 && out.shotsAlong[1] >= 30 && out.walkSecs >= 20, out);
  }

  // ============================================================================================ C5-03
  if (want('C5-03')) {
    const out = {};
    try {
      freshFails();
      await start(5, 'c5_walk', { choices: { 'c5_words.r1': 'a', 'c5_words.r2': 'b' } });
      const L = G.sys.director.level, fire = L.poi('fire'), spot = { x: 0, z: 237.6 }, behind = { x: -1.7, z: 252 };
      let minFire = 1e9, wander = 0, walked = false; const t0 = G.time.now; const beats = new Set();
      // an impatient thumb: the stick stays pushed (toward the fire while walking, then toward the dark behind the Sheikh)
      const pol = player({ tap: 0.2, move: () => {
        if (G.state.beat === 'c5_walk') return walkToward(fire, 1);
        if (G.sys.steady.activeRequest) return null;
        return walkToward(behind, 1);
      }, hold: () => (G.sys.steady.activeRequest ? ['interact'] : []) });
      await runUntil(() => G.state.beat === 'c5_signal' || G.time.now - t0 > 260, 270, pol, () => {
        const b = G.state.beat; beats.add(b);
        if (b === 'c5_walk' && G.sys.objectives.current === null) walked = true;
        if (b !== 'c5_walk' || walked) minFire = Math.min(minFire, hyp(pl().pos, fire));
        if (b === 'c5_words' || b === 'c5_stare' || b === 'c5_verdict') wander = Math.max(wander, hyp(pl().pos, spot));
      });
      Object.assign(out, { minFireDist: r2(minFire), wanderFromSpot: r2(wander), beats: [...beats], beat: G.state.beat });
    } catch (e) { out.exception = ex(e); }
    rec('C5-03', !out.exception && out.beat === 'c5_signal' && out.minFireDist >= 1.0 && out.wanderFromSpot <= 0.6, out);
  }

  // ============================================================================================ C5-05
  if (want('C5-05')) {
    const out = {};
    try {
      freshFails();
      await start(5, 'c5_walk');
      const fire = G.sys.director.level.poi('fire'); const t0 = G.time.now;
      await runUntil(() => G.state.beat !== 'c5_walk' || G.time.now - t0 > 90, 95, player({ move: () => (G.state.mode === 'play' ? walkToward(fire, 0.8) : null) }));
      const im = impactsOf(t0).map(rel);
      Object.assign(out, { impacts: im, beat: G.state.beat });
    } catch (e) { out.exception = ex(e); }
    const im = out.impacts || [];
    rec('C5-05', !out.exception && im.length === 2 && im[0].ahead >= 1.0 && im[1].ahead >= 0 && im[1].dist <= 1.5, out);
  }

  // ============================================================================================ C5-07
  if (want('C5-07')) {
    const out = {};
    try {
      freshFails();
      await start(5, 'c5_walk');
      const L = G.sys.director.level, t0 = G.time.now;
      const shooter = { x: 15, z: 222 };
      let lookT = null, maxTurn = 0;
      // a naive thumb: the stick straight up the whole walk; when the edge glints for a shot he swipes the view onto the shooter
      const pol = player({ move: () => ({ x: 0, y: 1 }) });
      await runUntil(() => G.state.beat !== 'c5_walk' || evSince(t0, 'beat:fail').length > 0 || G.time.now - t0 > 90, 95, () => {
        pol();
        const g = glints.find(x => x.t >= t0);
        if (g && lookT === null) lookT = G.time.now;
        if (lookT !== null && G.time.now - lookT < 2.0) {
          const P = pl(), want = Math.atan2(shooter.x - P.pos.x, shooter.z - P.pos.z);
          let d = want - G.actors.cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
          G.input.feed({ look: { x: Math.max(-0.08, Math.min(0.08, -d * 0.25)), y: 0 } });
          maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(Math.sin(G.actors.cam.yaw - P.yaw), Math.cos(G.actors.cam.yaw - P.yaw))));
        }
      });
      const fail = evSince(t0, 'beat:fail')[0];
      Object.assign(out, { looked: lookT !== null, camVsHeroMaxDeg: Math.round(maxTurn * 57.3), fail: fail ? fail.e : null, beat: G.state.beat });
    } catch (e) { out.exception = ex(e); }
    rec('C5-07', !out.exception && out.looked && out.camVsHeroMaxDeg >= 30 && !out.fail && out.beat === 'c5_words', out);
  }

  // ============================================================================================ C5-06
  if (want('C5-06')) {
    const out = {};
    try {
      freshFails();
      // (a) a two-frame thumb slip 0.2 s after the first shot
      await start(5, 'c5_walk');
      let fire = G.sys.director.level.poi('fire'); let t0 = G.time.now; let slipAt = null;
      await runUntil(() => G.state.beat !== 'c5_walk' || evSince(t0, 'beat:fail').length > 0 || G.time.now - t0 > 90, 95, () => {
        const s1 = sfxLog.find(x => x.t >= t0 && x.id === 'sfx_shot');
        const slip = s1 && G.time.now >= s1.t + 0.2 && G.time.now < s1.t + 0.2 + 2 * DT + 1e-6;
        if (slip && slipAt === null) slipAt = G.time.now;
        G.input.feed({ move: slip ? { x: 0, y: 0 } : G.state.mode === 'play' ? walkToward(fire, 1) : { x: 0, y: 0 }, hold: [], press: G.state.mode === 'dialogue' ? ['skip'] : [] });
      });
      out.slip = { slipped: slipAt !== null, fail: (evSince(t0, 'beat:fail')[0] || {}).e || null, beat: G.state.beat };
      // (b) why it failed — the card names it: he stops for a second / pulls the stick back toward the crest (turns away) /
      // freezes 0.3 s when the first shot hits. (A sideways stick no longer turns him: C5-07 — checked there.)
      const failOnce = async (how) => {
        freshFails();
        await start(5, 'c5_walk');
        fire = G.sys.director.level.poi('fire'); const L = G.sys.director.level, foot = L.poi('foot'); const t1 = G.time.now; let doneAt = null, shotAt = null;
        await runUntil(() => evSince(t1, 'beat:fail').length > 0 || G.time.now - t1 > 60, 65, () => {
          const along = pl().pos.z - foot.z;
          let move = G.state.mode === 'play' ? walkToward(fire, 1) : { x: 0, y: 0 };
          if (how === 'shot') {
            if (shotAt === null && sfxLog.some(x => x.t >= t1 && x.id === 'sfx_shot')) shotAt = G.time.now;
            if (shotAt !== null && G.time.now - shotAt < 0.3) move = { x: 0, y: 0 };
          } else {
            if (along > 8 && doneAt === null) doneAt = G.time.now;
            if (doneAt !== null) move = how === 'stop' ? { x: 0, y: 0 } : { x: 0, y: -1 };
          }
          G.input.feed({ move, hold: [], press: [] });
        });
        const f = evSince(t1, 'beat:fail')[0];
        return f ? f.e : null;
      };
      out.causes = { stop: await failOnce('stop'), turn: await failOnce('back'), shot: await failOnce('shot') };
      out.causeTexts = Object.fromEntries(Object.entries(out.causes).map(([k, v]) => [k, v ? G.t(v) : null]));
      // (c) the retry starts close to the first shot; (d) after the third failure the guided walk says so
      freshFails();
      await start(5, 'c5_walk');
      const L = G.sys.director.level, foot = L.poi('foot'); fire = L.poi('fire');
      const retries = []; let tries = 0, assistToast = null; const tA = G.time.now; let fails = 0;
      for (let k = 0; k < 4 && G.time.now - tA < 200; k++) {
        const tk = G.time.now;
        // each try: walk 3 m past where the walk started (its first step; the guided 4th has no request), then stand still (a flinch)
        let startAlong = null, failed = false;
        await runUntil(() => G.state.beat !== 'c5_walk' || (failed = evSince(tk, 'beat:fail').length > 0) || G.time.now - tk > 60, 65, () => {
          if (G.state.mode !== 'play') { G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: G.state.mode === 'dialogue' ? ['skip'] : [] }); return; }
          const along = pl().pos.z - foot.z, req = G.sys.steady.activeRequest;
          if (startAlong === null && ((req && req.kind === 'walk') || (k === 3 && G.sys.objectives.current))) startAlong = along;
          const stop = k < 3 && startAlong !== null && along > startAlong + 3;
          G.input.feed({ move: stop ? { x: 0, y: 0 } : walkToward(fire, 1), hold: [], press: [] });
        });
        retries.push({ startAlong: startAlong === null ? null : r1(startAlong), failed });
        if (failed) { fails++; await runUntil(() => evSince(tk, 'beat:start').some(e => e.e === 'c5_walk' && e.t > tk + 0.5), 12, player()); }
        if (k === 3) { const T = toasts.filter(t => t.t >= tk).map(t => t.text); assistToast = T.find(t => t === G.t('c5_walk.toast.assist')) || null; out.toastsTry4 = T.slice(0, 4); }
        tries++;
      }
      out.retries = retries; out.assist = assistToast;
    } catch (e) { out.exception = ex(e); }
    const c = out.causes || {};
    rec('C5-06', !out.exception && out.slip && out.slip.slipped && !out.slip.fail && c.stop === 'c5_walk.fail.still' && c.turn === 'c5_walk.fail.turn' && c.shot === 'c5_walk.fail.shot'
      && out.retries && out.retries.length === 4 && out.retries.slice(0, 3).every(r => r.failed) && out.retries.slice(1).every(r => r.startAlong >= 10) && !!out.assist, out);
  }

  // ============================================================================================ C3-02
  if (want('C3-02')) {
    const out = {};
    try {
      await start(3, 'c3_polaris');
      const V = { x: 0, y: 0, z: 0, set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; } };
      let lines = null; G.scene.traverse(o => { if (o.isLineSegments && o.renderOrder === 31) lines = o; });
      const aim = id => { G.world.sky.stars.dir(id, V); G.actors.cam.yaw = Math.atan2(V.x, V.z); G.actors.cam.pitch = -Math.asin(Math.max(-1, Math.min(1, V.y))); };
      let jadyT = null, seg = [];
      const t0 = G.time.now;
      await runUntil(() => G.state.beat !== 'c3_polaris' || (jadyT !== null && G.time.now - jadyT > 3.2), 120, player({ tap: 0.5, hold: () => (G.sys.stars.active ? ['firasa'] : []) }), () => {
        const a = G.sys.stars.active; if (!a) return;
        if (a.star === 'megrez') aim('megrez');
        if (a.star === 'polaris') {
          if (jadyT === null) jadyT = G.time.now;
          const dt = G.time.now - jadyT;
          if (dt < 2.5) { aim('megrez'); if (dt > 0.5) seg.push(lines ? lines.geometry.drawRange.count / 2 : -1); }      // he looks at the Dipper to follow its pointers
          else aim('polaris');
        }
      });
      Object.assign(out, { banatSegments: G.world.sky.stars.asterism('banat_nash').length, drawnWhileFollowing: seg.length ? { min: Math.min(...seg), max: Math.max(...seg) } : null, jady: jadyT !== null, beat: G.state.beat });
    } catch (e) { out.exception = ex(e); }
    rec('C3-02', !out.exception && out.drawnWhileFollowing && out.drawnWhileFollowing.min >= out.banatSegments, out);
  }

  // ============================================================================================ C3-11 / C3-12
  if (want('C3-11') || want('C3-12')) {
    const out = {};
    try {
      freshFails();
      await start(3, 'c3_alpha');
      const t0 = G.time.now; let swingT = 0, holdStart = null, moved = 0, prev = null, overlays = new Set(), ok = null;
      const offS = G.events.on('steady:start', () => { if (holdStart === null) holdStart = { t: G.time.now, x: pl().pos.x, z: pl().pos.z }; });
      const offE = G.events.on('steady:end', e => { if (ok === null) ok = e.ok; });
      // the thumb on the button the whole stare, the other one nudging the stick forward (below the 0.5 flinch line)
      const pol = player({ tap: 0.4, move: () => (G.sys.steady.activeRequest ? { x: 0, y: 0.45 } : null), hold: () => (G.sys.steady.activeRequest ? ['interact'] : []) });
      await runUntil(() => ok !== null || G.time.now - t0 > 60, 65, pol, () => {
        if (holdStart === null && G.state.mode === 'play' && G.sys.interact.verb.kind === 'swing') swingT += DT;
        if (holdStart !== null && G.sys.steady.activeRequest) {
          if (prev) moved += Math.hypot(pl().pos.x - prev.x, pl().pos.z - prev.z);
          prev = { x: pl().pos.x, z: pl().pos.z };
          if (G.sys.steady.progress > 0.1) overlays.add(String(pl().actor.overlayClip));
        }
      });
      offS(); offE();
      Object.assign(out, { swingVerbSecsBeforeHold: r1(swingT), movedDuringHold: r2(moved), overlayDuringHold: [...overlays], holdOk: ok, fail1: G.t('c3_alpha.fail.1') });
    } catch (e) { out.exception = ex(e); }
    rec('C3-11', !out.exception && out.holdOk === true && out.movedDuringHold <= 0.3, out);
    rec('C3-12', !out.exception && out.swingVerbSecsBeforeHold === 0 && out.overlayDuringHold && !out.overlayDuringHold.includes('torch') && !/رفعتَ الشهاب/.test(out.fail1 || ''), out);
  }

  // ============================================================================================ UX-05
  if (want('UX-05')) {
    const out = {};
    const pauseResume = async () => {
      G.input.feed({ move: { x: 0, y: 0 }, hold: [] });          // the menu takes the thumbs (touch.reset)
      G.setPaused(true); G.ui.menus.showPause(true);
      for (let i = 0; i < 30; i++) await tick();
      G.ui.menus.showPause(false);                                // «أكمل»
    };
    try {
      // (a) the alpha stare, inside a feint window
      freshFails();
      await start(3, 'c3_alpha');
      let t0 = G.time.now;
      await runUntil(() => G.sys.steady.testing || G.time.now - t0 > 40, 45, player({ tap: 0.4, hold: () => (G.sys.steady.activeRequest ? ['interact'] : []) }));
      out.alpha = { testing: G.sys.steady.testing, fails0: G.sys.steady.fails('alpha') };
      let tR = G.time.now; await pauseResume();
      // he resettles: thumb off for half a second, then back on the button
      await runFor(3.5, player({ tap: 0.4, hold: () => (G.time.now - tR > 0.5 && G.sys.steady.activeRequest ? ['interact'] : []) }));
      out.alpha.fail = (evSince(tR, 'beat:fail')[0] || {}).e || null;
      out.alpha.restarted = evSince(tR, 'beat:start').some(e => e.e === 'c3_alpha');
      out.alpha.fails1 = G.sys.steady.fails('alpha');
      // (b) the walk under fire
      freshFails();
      await start(5, 'c5_walk');
      const fire = G.sys.director.level.poi('fire'); t0 = G.time.now;
      await runUntil(() => G.sys.steady.activeRequest && pl().pos.z > 205 || G.time.now - t0 > 40, 45, player({ move: () => (G.state.mode === 'play' ? walkToward(fire, 1) : null) }));
      tR = G.time.now; await pauseResume();
      await runFor(3.5, player({ move: () => (G.time.now - tR > 0.6 && G.state.mode === 'play' ? walkToward(fire, 1) : null) }));
      out.walk = { fail: (evSince(tR, 'beat:fail')[0] || {}).e || null, restarted: evSince(tR, 'beat:start').some(e => e.e === 'c5_walk') };
      // (c) a gust brace, paused 0.2 s after the impact (the menu takes the thumb); the thumb is back 0.4 s after «أكمل»
      await start(2, 'c2_return');
      const P2 = G.sys.director.level.poi('camp'), home = { x: P2.x + 10, z: P2.z - 4 };
      let warnT = null, knocks = 0, braceOk = null; t0 = G.time.now;
      const offW = G.events.on('weather:gustWarn', () => { if (warnT === null) warnT = G.time.now; });
      const offK = G.events.on('player:knockdown', () => { if (warnT !== null) knocks++; });
      const offE = G.events.on('steady:end', e => { if (warnT !== null && braceOk === null) braceOk = e.ok; });
      await runUntil(() => warnT !== null || G.time.now - t0 > 60, 65, player({ move: () => (G.state.mode === 'play' ? walkToward(home, 1) : null) }));
      if (warnT !== null) {
        await runUntil(() => G.time.now - warnT >= 2.7, 5, player({ hold: () => (G.time.now - warnT > 0.3 ? ['interact'] : []) }));
        tR = G.time.now; await pauseResume();
        await runFor(3, player({ hold: () => (G.time.now - tR > 0.4 ? ['interact'] : []) }));
      }
      offW(); offK(); offE();
      out.brace = { warned: warnT !== null, knockdowns: knocks, braceOk, restarted: evSince(tR, 'beat:start').some(e => e.e === 'c2_return') };
    } catch (e) { out.exception = ex(e); }
    rec('UX-05', !out.exception && out.alpha && out.alpha.testing && !out.alpha.fail && out.alpha.restarted && out.alpha.fails1 === out.alpha.fails0 && out.walk && !out.walk.fail && out.walk.restarted
      && out.brace && out.brace.warned && out.brace.knockdowns === 0 && out.brace.braceOk === true && !out.brace.restarted, out);
  }

  // ============================================================================================ P1-02
  if (want('P1-02')) {
    const out = {};
    try {
      // a straight play-through from the calm (the test bot through the early beats), the ride home and the council in real time
      // (p2_opening: ch1 «الوضحا» — the council is c1_mud's: at the well (green), then round the fire (rahil))
      await start(1, 'c1_calm', { fast: true });
      const t0 = performance.now();
      while (G.state.beat !== 'c1_ride' && performance.now() - t0 < 120000) {
        if (G.state.mode === 'loading') { await sleep(20); G.loop.tick(DT); continue; }
        G.dev.test.bot.tick(DT); await tick();
      }
      G.state.fastText = false;
      let blk = null; const offO = G.events.on('dialogue:open', e => { blk = e && e.id; });
      const lines = []; const offL = G.events.on('dialogue:line', e => {
        if (G.state.beat !== 'c1_mud' || !/^c1_mud\.(green|rahil)$/.test(blk || '')) return;                // the council
        const N = G.actors.npcs, m = N.get('mani').pos, row = { who: e.who };
        for (const id of ['misfer', 'moudi', 'fuhaid']) { const n = N.get(id); row[id] = r1(hyp(n.pos, m)); if (id === 'moudi') row.moudiClip = n.actor.clip; }
        lines.push(row);
      });
      const t1 = G.time.now;
      await runUntil(() => G.state.beat !== 'c1_ride' && G.state.beat !== 'c1_mud' || G.state.mode === 'end' || G.time.now - t1 > 150, 160, follower({ tap: 0.8, near: 3.5 }));
      offL(); offO();
      const far = lines.reduce((m, r) => Math.max(m, r.misfer, r.moudi, r.fuhaid), 0);
      // (p2_opening: round the fire the family sits with the Sheikh — the old fault was موضي left sitting at her tent, 19–34 m away)
      Object.assign(out, { lines: lines.length, farthestFromSheikh: far, moudiSat: lines.some(r => r.moudiClip === 'sit'), first: lines[0], beat: G.state.beat });
    } catch (e) { out.exception = ex(e); }
    rec('P1-02', !out.exception && out.lines >= 6 && out.farthestFromSheikh <= 7.5, out);
  }

  // ============================================================================================ C2-04
  if (want('C2-04')) {
    const out = {};
    try {
      await start(2, 'c2_wall', { fast: true });
      await runUntil(() => G.state.mode === 'play' && G.sys.objectives.current, 30, player({ tap: 0.2 }));
      const rock = G.sys.director.level.poi('rock');
      pl().teleport(rock.x, rock.z - 6.2, 0); G.actors.cam.snap(); G.actors.cam.yaw = 0;
      await runFor(1.5, player({ move: () => walkToward(rock, 1) }));
      const th0 = G.sys.survival.thirst, p0 = { x: pl().pos.x, z: pl().pos.z }; let rate = 0, n = 0;
      await runFor(6, player({ move: () => walkToward(rock, 1) }), () => { rate += G.sys.survival.drainRate; n++; });
      Object.assign(out, { drainPerSec: r2((th0 - G.sys.survival.thirst) / 6), meanRate: r2(rate / n), moved: r2(hyp(pl().pos, p0)), askedSpeed: r1(pl().speed) });
    } catch (e) { out.exception = ex(e); }
    rec('C2-04', !out.exception && out.moved < 1 && out.drainPerSec <= 0.08, out);
  }

  // ============================================================================================ C2-06
  if (want('C2-06')) {
    const out = {};
    try {
      await start(2, 'c2_storm');
      const L = G.sys.director.level, bush = L.poi('bush'), home = { x: L.poi('camp').x + 10, z: L.poi('camp').z - 4 };
      await runUntil(() => G.state.mode === 'play', 20, player({ tap: 0.3 }));
      pl().teleport(bush.x - 11, bush.z, Math.PI / 2); G.actors.cam.snap();
      let playAt = null, warnAt = null, knock = 0; const offK = G.events.on('player:knockdown', () => { if (G.state.beat === 'c2_return') knock++; });
      const t0 = G.time.now;
      // reaches the boy, reads the reunion, and the moment control returns he heads for home
      await runUntil(() => warnAt !== null || G.time.now - t0 > 90, 95, player({ tap: 0.6, move: () => (G.state.mode !== 'play' ? null : G.state.beat === 'c2_storm' ? walkToward(bush, 1) : walkToward(home, 1)) }), () => {
        if (G.state.beat === 'c2_return' && G.state.mode === 'play' && playAt === null) playAt = G.time.now;
        if (playAt !== null && warnAt === null && evSince(playAt, 'weather:gustWarn').length) warnAt = G.time.now;
      });
      await runFor(4, player({ move: () => walkToward(home, 1) }));
      offK();
      Object.assign(out, { controlToFirstWarn: playAt !== null && warnAt !== null ? r1(warnAt - playAt) : null, knockdowns: knock, beat: G.state.beat });
    } catch (e) { out.exception = ex(e); }
    rec('C2-06', !out.exception && out.controlToFirstWarn !== null && out.controlToFirstWarn >= 4, out);
  }

  G.audio.sfx = sfx0; hud.glint = glint0; G.world.props.glow = glowF;
  hud.toast = toast0;
  return { items };
}
