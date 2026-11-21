/**
 * Acceptance checks of build group "p2_opening" (the cold open + chapter 1 «الوضحا») — the real chapters, stepped sim time, inputs
 * fed per tick the way a player's thumbs would (stick, button, taps through dialogue), real-time pacing (fastText off).
 *   node tools/shot.cjs "/harness/harness.html?m=accept_opening&test=1" --quiet \
 *     --until "window.__harness && (window.__harness.ready || window.__harness.error)" --print "await window.__harness.api.run()"
 * Prints { items: { id: { pass, detail } } }; &only=O-01,O-04 runs a subset. tools/accept_opening.cjs runs this page plus the
 * driver measures (O-03, the O-08 length) and merges them.
 *   O-01 first threat ≤ 60 s from «ابدأ الرحلة» (a player holding the stick forward): first aimed-rifle frame + first shot < 60 s;
 *        the cold open ends ≤ 90 s; a skip after 3 s goes straight to the title and on to chapter 1
 *   O-02 the cold open cannot fail: 20 s standing still — no failure, no soft lock (it goes on by itself); walking finishes it
 *   O-04 the wind: her prints vanish from the far end over time (front recedes, hidden pieces all beyond it); with the eye the near
 *        prints are marked within 6 m only (none beyond, none without the eye after the afterglow); the race can be won (on her line
 *        at a run he reaches the sheltered prints before the front) and the wind can win without a fail (the trail is lost, the
 *        signs give it back, the beat goes on to the ledge)
 *   O-05 the ridge wolf (wolves.duel): two good swings at the leap (its last 0.6 s) drive it off; a swing during a feint does not
 *        count; the wolf turns on him from where it circled her (its body never jumps: ≤ 0.6 m per tick) and is on screen when it leaps
 *   O-06 the calm: the ring visibly slips back when she pulls (≥ 2 drops) and still finishes for a steady player
 *   O-07 the bucket: during the pull the Sheikh's hands, the rope and the bucket are in frame together and not hidden
 *   O-08 (in-page part) the whole story from the start visits the cold open, then every ch1 beat in order (bot.runAll)
 *   O-09 «استراحة» over the freeze frame holds it (world at scale 0, chapter 1 not started behind the menu; closing keeps it frozen)
 *   O-10 a restart / quit during the bucket pull leaves no rope or bucket up (the next try starts clean), no unhandled rejection
 */
import * as THREE from 'three';
import { FIRST_CHAPTER } from '../src/chapters/index.js';

export const assets = [];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const DT = 1 / 60;
const C1 = ['c1_scream', 'c1_chase', 'c1_trail', 'c1_ridge', 'c1_calm', 'c1_ride', 'c1_mud'];

export async function run(G, params) { return { run: () => check(G, params || {}) }; }

async function check(G, params) {
  const items = {};
  const only = params.only ? String(params.only).split(',') : null;
  const want = id => !only || only.includes(id);
  const rec = (id, pass, detail) => { items[id] = { pass: !!pass, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) }; };
  const flush = async () => { for (let k = 0; k < 10; k++) await null; };
  const pl = () => G.actors.player;
  const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
  const hyp = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const beatDef = () => (G.sys.director.current ? G.sys.director.current.beatDef : null);
  let ticks = 0;
  async function tick(policy) {
    if (policy) policy();
    G.loop.render = false; G.loop.tick(DT); await flush();
    if (++ticks % 240 === 0) await sleep(0);
  }
  async function runUntil(pred, sec, policy, each) { for (let i = 0, n = Math.round(sec / DT); i < n; i++) { if (pred()) return true; await tick(policy); if (each) each(); } return pred(); }
  /** cold start of a beat (real loading time, then stepped time); returns the wall-clock loading ms */
  async function start(ch, beat, { fast = false } = {}) {
    G.sys.director.stop();
    G.save.data.cp = null; G.state.autoPlay = true; G.state.fastText = fast; G.state.beat = null;
    G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
    let started = false; const off = G.events.on('beat:start', e => { if (e && (!beat || e.beat === beat) && e.chapter === ch) started = true; });
    G.sys.director.startChapter(ch, beat);
    const t0 = performance.now();
    while (performance.now() - t0 < 120000 && !(started && G.state.mode !== 'loading')) { await sleep(20); G.loop.render = false; G.loop.tick(DT); await flush(); }
    off();
    return performance.now() - t0;
  }
  const walkToward = (p, mag = 1) => { const P = pl(), cy = G.actors.cam.yaw || 0, a = Math.atan2(p.x - P.pos.x, p.z - P.pos.z) - cy; return { x: -Math.sin(a) * mag, y: Math.cos(a) * mag }; };
  /** a player: taps through dialogue every `tap` s; `move()` = the stick, `hold()` = the buttons, `press()` = taps this tick */
  function player({ tap = 1.0, move = null, hold = null, press = null } = {}) {
    let tT = 0;
    return () => {
      tT += DT;
      const p = [];
      if (G.state.mode === 'dialogue' && tT > tap) { p.push('skip'); tT = 0; }
      const extra = press && press(); if (extra) p.push(...extra);
      G.input.feed({ move: (G.state.mode === 'play' && move && move()) || { x: 0, y: 0 }, hold: (hold && hold()) || [], press: p });
    };
  }
  /** follows the objective with the stick (runs when far), the button next to it like the test bot */
  const follow = () => { const o = G.sys.objectives.current; if (!o || !o.at) return null; const p = o.at.position || o.at; const d = hyp(p, pl().pos); return d > 2.2 ? walkToward(p, d > 6 ? 1 : 0.6) : null; };
  const inFrame = (cam, p, m = 0.97) => { const v = new THREE.Vector3(p.x, p.y, p.z).project(cam); return v.z < 1 && Math.abs(v.x) <= m && Math.abs(v.y) <= m; };

  // ------------------------------------------------------------------------------------------------ O-01 first threat, length, skip
  if (want('O-01')) {
    // «ابدأ الرحلة» on a fresh save = director.startChapter(FIRST_CHAPTER) (main.js 'ui:start'): the cold open
    G.save.reset();
    const R = { aimFrame: null, aimEvent: null, shot: null, stop: null, end: null, fails: 0 };
    let t = 0;
    const offs = [
      G.events.on('pace', e => { if (e && e.id === 'c0_aim0' && R.aimEvent === null) R.aimEvent = t; if (e && e.id === 'c0_stop') R.stop = t; }),
      G.events.on('shot:impact', () => { if (R.shot === null) R.shot = t; }),
      G.events.on('beat:fail', () => { R.fails++; }),
      G.events.on('beat:start', e => { if (e && e.chapter === 1 && R.end === null) R.end = t; }),
    ];
    const loadMs = await start(FIRST_CHAPTER, null, { fast: false });
    const fire = { x: 0, z: 242 };
    const each = () => {
      t += DT;
      if (R.aimFrame === null && G.state.chapter === 6) {        // a rifleman in the aim pose, on screen
        for (const id of ['rf1', 'rf2', 'rf3', 'rf4', 'rf5', 'rf6']) {
          const n = G.actors.npcs.get(id); if (!n || n.actor.clip !== 'aim') continue;
          const p = n.pos; if (inFrame(G.camera, { x: p.x, y: p.y + 1.3, z: p.z })) { R.aimFrame = t; R.aimBy = id; break; }
        }
      }
    };
    await runUntil(() => R.end !== null, 150, player({ move: () => walkToward(fire, 1) }), each);
    offs.forEach(f => f());
    const ok = R.aimFrame !== null && R.aimFrame < 60 && R.shot !== null && R.shot < 60 && R.end !== null && R.end <= 90 && R.fails === 0;
    // the skip: a tap 3.6 s in (during the opening shots: the «تجاوز» chip) → the title at once, then chapter 1
    G.save.reset();
    let t2 = 0, skipAt = null, ch1At = null, skipped = false;
    const off2 = G.events.on('beat:start', e => { if (e && e.chapter === 1 && ch1At === null) ch1At = t2; });
    await start(FIRST_CHAPTER, null, { fast: false });
    await runUntil(() => ch1At !== null, 60, () => {
      const st = beatDef() && beatDef().state;
      const press = t2 >= 3.6 && skipAt === null ? ['skip'] : [];
      if (press.length) skipAt = t2;
      G.input.feed({ move: { x: 0, y: 0 }, hold: [], press });
    }, () => { t2 += DT; const st = beatDef() && beatDef().state; if (st && st.skipped) skipped = true; });
    off2();
    const skipOk = skipped && ch1At !== null && ch1At - skipAt < 15;
    rec('O-01', ok && skipOk, { aimedRifleOnScreen: R.aimFrame && r1(R.aimFrame), by: R.aimBy, firstAimEvent: R.aimEvent && r1(R.aimEvent), firstShot: R.shot && r1(R.shot),
      stopShout: R.stop && r1(R.stop), coldOpenEnds: R.end && r1(R.end), fails: R.fails, loadingWallMs: Math.round(loadMs),
      skip: { tapAt: skipAt && r1(skipAt), skipped, chapter1At: ch1At && r1(ch1At), afterTap: ch1At && skipAt ? r1(ch1At - skipAt) : null } });
  }

  // ------------------------------------------------------------------------------------------------ O-02 cannot fail
  if (want('O-02')) {
    let fails = 0, ch1 = false;
    const offs = [G.events.on('beat:fail', () => { fails++; }), G.events.on('beat:start', e => { if (e && e.chapter === 1) ch1 = true; })];
    await start(6, 'c0_walk', { fast: false });
    const ctl = await runUntil(() => beatDef() && beatDef().state && beatDef().state.phase === 'walk', 40, player());
    const p0 = { x: pl().pos.x, z: pl().pos.z };
    await runUntil(() => false, 20, player());                                    // 20 s: the thumb off the stick
    const st = beatDef() && beatDef().state;
    const still = { phase: st && st.phase, beat: G.state.beat, moved: r2(hyp(p0, pl().pos)), fails, mode: G.state.mode };
    const fire = { x: 0, z: 242 };
    const done = await runUntil(() => ch1, 60, player({ move: () => walkToward(fire, 1) }));
    offs.forEach(f => f());
    const pass = ctl && fails === 0 && still.beat === 'c0_walk' && (still.phase === 'walk' || still.phase === 'stop' || still.phase === 'title') && done;
    rec('O-02', pass, { control: ctl, after20sStill: still, walkingFinishes: done, shots: st && st.shots });
  }

  // ------------------------------------------------------------------------------------------------ O-04 the wind on her trail
  if (want('O-04')) {
    await start(1, 'c1_trail', { fast: false });
    const ts = () => beatDef() && beatDef().state, T = () => ts() && ts().tr;
    await runUntil(() => T(), 5, player());
    const tr = T(), L = tr.length, fronts = [], bad = [], shelterFrom = r1(tr.shelter);
    const shown0 = tr.pieces.filter(q => q.shown).length;
    // stand still 12 s: the front comes back from the far end; every hidden piece lies beyond it
    for (let k = 0; k < 3; k++) {
      await runUntil(() => false, 4, player());
      fronts.push(r1(tr.front));
      for (const q of tr.pieces) if (!q.shown && q.b <= tr.front - 0.01) bad.push(r1(q.a));
    }
    const shown1 = tr.pieces.filter(q => q.shown).length;
    const recedes = fronts[0] < L - 15 && fronts[1] < fronts[0] && fronts[2] < fronts[1];
    // the eye: put him on her line, hold the eye 1.5 s → marks only within 6 m; let go, wait out the afterglow → none
    const a0 = Math.min(tr.front - 12, 14), p = tr.pointAt(a0), q = tr.pointAt(a0 + 4);
    pl().teleport(p.x, p.z, Math.atan2(q.x - p.x, q.z - p.z)); G.actors.cam.yaw = pl().yaw; G.actors.cam.snap();
    await runUntil(() => false, 1.5, player({ hold: () => ['firasa'] }));
    const litEye = tr.nearLit, far = litEye.filter(m => hyp(m, pl().pos) > 6.05), eyeMax = r2(Math.max(0, ...litEye.map(m => hyp(m, pl().pos))));
    // a print 7–9 m away exists and is NOT marked
    const pr = tr.prints; let farPrint = 0;
    for (let i = 0; i < pr.n; i++) { const d = Math.hypot(pr.xs[i] - pl().pos.x, pr.zs[i] - pl().pos.z); if (d > 7 && d < 9 && !(pr.arcs[i] > tr.front && pr.arcs[i] < tr.shelter)) farPrint++; }
    await runUntil(() => false, 7.5, player());
    const litAfter = tr.nearLit.length;
    const eyeOk = recedes && bad.length === 0 && shown1 < shown0 && litEye.length >= 3 && far.length === 0 && farPrint > 0 && litAfter === 0;
    // the race can be won: a cold start, a player on her line at a run (he follows the objective; at the fork it goes on along hers)
    await start(1, 'c1_trail', { fast: false });
    let tw = 0;
    await runUntil(() => { const st = ts(); return !!(st && (st.won || st.lost)) || G.state.beat !== 'c1_trail'; }, 120, player({ move: follow }), () => { tw += DT; });
    const sW = ts() || {}, race = { won: !!sW.won, lost: !!sW.lost, at: r1(tw) };
    // the wind can win and it is never a fail: on her line 24 m short of the front, the thumb off the stick until the trail is lost;
    // then the signs (a dropping, a twig) give it back and the beat goes on to the ledge
    let fails = 0; const offF = G.events.on('beat:fail', () => { fails++; });
    await start(1, 'c1_trail', { fast: false });
    await runUntil(() => T(), 5, player());
    await runUntil(() => false, 3.5, player());                            // (the front sets off after its delay)
    const tl = T(), aL = Math.max(20, tl.front - 24), pL = tl.pointAt(aL), qL = tl.pointAt(aL + 3);
    pl().teleport(pL.x, pL.z, Math.atan2(qL.x - pL.x, qL.z - pL.z)); G.actors.cam.yaw = pl().yaw; G.actors.cam.snap();
    let tl0 = 0, tl1 = 0;
    const gotLost = await runUntil(() => !!(ts() && ts().lost), 120, player(), () => { tl0 += DT; });
    const signsObj = G.sys.objectives.current && G.sys.objectives.current.key;
    const onToLedge = await runUntil(() => G.state.beat === 'c1_ridge', 150, player({ move: follow, hold: () => (G.sys.interact.current ? ['interact'] : []) }), () => { tl1 += DT; });
    offF();
    const windWins = { lost: gotLost, lostAfter: r1(tl0), objective: signsObj, signsThenLedge: onToLedge, after: r1(tl1), fails };
    const pass = eyeOk && race.won && !race.lost && gotLost && signsObj === 'c1_trail.signs.obj' && onToLedge && fails === 0;
    rec('O-04', pass, { length: r1(L), shelterFrom, fronts4_8_12s: fronts, piecesShown: [shown0, shown1], hiddenBeforeFront: bad,
      eyeMarks: litEye.length, eyeMarksMaxDist: eyeMax, marksBeyond6m: far.length, printsAt7to9mUnmarked: farPrint, marksAfterAfterglow: litAfter,
      raceAtARun: race, windWins });
  }

  // ------------------------------------------------------------------------------------------------ O-05 the ridge wolf
  if (want('O-05')) {
    // the real beat, cold, real time; a player who swings into every feint and at every leap (0.15 s in). The duel's feints are
    // random (0.4, never the first attack): the beat is replayed (the seeded draws go on) until a feint has been swung into — at
    // most 10 runs (a run without a feint is 0.6 likely: 0.6^10 < 1 %); every run must be won by exactly two good swings
    const runs = [];
    let wolfBody = null;
    for (let k = 0; k < 10 && !runs.some(r => r.swingsIntoFeints > 0); k++) {
      await start(1, 'c1_ridge', { fast: false });
      wolfBody = G.scene.getObjectByName('ridgeWolf');            // the ridge wolf's body (ch1 makes it at level setup)
      let lunge = -1, feintTele = false, inFeintSwings = 0, repelled = 0, feints = 0, bites = 0, t = 0, awaitLunge = false, feintCounted = false;
      let leaps = 0, leapsOnScreen = 0;
      const offs = [
        G.events.on('wolf:telegraph', e => { if (e && e.feint) feintTele = true; }),
        G.events.on('wolf:feint', () => { feints++; }),
        G.events.on('wolf:lunge', e => { if (!(e && e.feint)) { lunge = t; awaitLunge = false; leaps++; if (wolfBody && inFrame(G.camera, { x: wolfBody.position.x, y: wolfBody.position.y + 0.5, z: wolfBody.position.z }, 0.9)) leapsOnScreen++; } }),
        G.events.on('wolf:repelled', () => { repelled++; if (awaitLunge) feintCounted = true; }),
        G.events.on('wolf:bite', () => { bites++; }),
      ];
      const state = () => beatDef() && beatDef().state;
      await runUntil(() => !!state() && state().res === null, 3, player());   // (the beat's run clears the last result)
      // where its body is every tick: it must never jump (the duel starts where it circled her)
      let prevW = null, maxStep = 0, duelStartStep = null;
      const watch = () => {
        t += DT;
        if (!wolfBody || !wolfBody.visible) { prevW = null; return; }
        const q = wolfBody.position;
        if (prevW) { const st = Math.hypot(q.x - prevW.x, q.z - prevW.z); maxStep = Math.max(maxStep, st); if (duelStartStep === null && G.actors.wolves.fighting) duelStartStep = st; }
        prevW = { x: q.x, z: q.z };
      };
      await runUntil(() => G.state.beat !== 'c1_ridge' || (state() && state().res), 90, player({
        press: () => {
          if (G.state.mode !== 'play') return null;
          if (feintTele) { feintTele = false; inFeintSwings++; awaitLunge = true; return ['interact']; }   // a swing into the feint
          if (lunge >= 0 && t - lunge > 0.15) { lunge = -1; return ['interact']; }                        // a swing at the leap
          return null;
        },
      }), watch);
      const res = state() && state().res;
      await runUntil(() => G.state.beat !== 'c1_ridge', 10, player());
      offs.forEach(f => f());
      runs.push({ result: res && res.result, swings: res && res.swings, whiffs: res && res.whiffs, repelledEvents: repelled, feints, swingsIntoFeints: inFeintSwings,
        feintSwingCounted: feintCounted, bites, leaps, leapsOnScreen, wolfMaxStepPerTick: r2(maxStep), wolfStepAtDuelStart: duelStartStep === null ? null : r2(duelStartStep),
        nextBeat: G.state.beat });
    }
    const runOk = r => r.result === 'driven' && r.swings === 2 && r.nextBeat === 'c1_calm' && !r.feintSwingCounted && r.wolfMaxStepPerTick <= 0.6 &&
      r.wolfStepAtDuelStart !== null && r.leaps > 0 && r.leapsOnScreen === r.leaps;
    rec('O-05', !!wolfBody && runs.every(runOk) && runs.some(r => r.swingsIntoFeints > 0 && r.whiffs > 0), { runs });
  }

  // ------------------------------------------------------------------------------------------------ O-06 the calm wobbles
  if (want('O-06')) {
    await start(1, 'c1_calm', { fast: false });
    const S = G.sys.steady, w = G.actors.camels.get('wadha');
    let peak = 0, low = 1, falling = false, drops = [], ended = null, t = 0;
    const off = G.events.on('steady:end', e => { ended = { ok: !!(e && e.ok), t }; });
    await runUntil(() => ended !== null || G.state.beat !== 'c1_calm', 40, player({
      move: () => (S.activeRequest ? null : walkToward(w.pos, 0.55)),
      hold: () => (S.activeRequest ? ['interact'] : []),
    }), () => {
      t += DT;
      if (!S.activeRequest) return;
      const p = S.progress;                                          // one entry per slip: from the peak before it to the low after it
      if (!falling) { if (p > peak) peak = p; else if (peak - p > 0.04) { falling = true; low = p; } }
      else if (p < low) low = p;
      else if (p > low + 0.03) { drops.push(r2(peak - low)); falling = false; peak = p; }
    });
    off();
    rec('O-06', drops.filter(x => x >= 0.08).length >= 2 && ended && ended.ok, { slips: drops, finished: ended, holdSeconds: ended && r1(ended.t) });
  }

  // ------------------------------------------------------------------------------------------------ O-07 the bucket staging
  if (want('O-07')) {
    await start(1, 'c1_mud', { fast: false });
    const st = () => (G.state.beat === 'c1_mud' && beatDef() ? beatDef().state : null);
    const mani = () => G.actors.npcs.get('mani');
    const ray = new THREE.Raycaster(), tmp = new THREE.Vector3(), hR = new THREE.Vector3(), hL = new THREE.Vector3(), b = new THREE.Vector3();
    ray.camera = G.camera;                                           // (sprites in the scene — the combat core's glints — need it)
    let frames = 0, good = 0, worst = null;
    const visible = (p, own) => {                                    // nothing solid between the lens and the point
      tmp.copy(p).sub(G.camera.position); const dist = tmp.length(); tmp.normalize();
      ray.set(G.camera.position, tmp); ray.far = dist - 0.12;
      const hits = ray.intersectObjects(G.scene.children, true).filter(h => h.object.visible && h.object.isMesh && !h.object.isSkinnedMesh && !(h.object.material && h.object.material.transparent) && !own(h.object));
      return hits.length === 0;
    };
    const isMani = o => { for (let q = o; q; q = q.parent) if (mani() && q === mani().actor.root) return true; return false; };
    const isBucket = o => { const bk = st() && st().bucket; for (let q = o; q; q = q.parent) if (q === bk) return true; return false; };
    await runUntil(() => G.state.beat !== 'c1_mud' || (st() && st().pulling && frames > 150), 120, player({ move: follow }), () => {
      const s = st(); if (!s || !s.pulling) return;
      const a = mani().actor; a.socket('handR').getWorldPosition(hR); a.socket('handL').getWorldPosition(hL);
      s.bucket.getWorldPosition(b);
      const mid = new THREE.Vector3().addVectors(hR, hL).multiplyScalar(0.5).lerp(s.top, 0.5);
      G.camera.updateMatrixWorld();
      const f = { hands: inFrame(G.camera, hR) && inFrame(G.camera, hL), rope: inFrame(G.camera, mid), bucket: inFrame(G.camera, b) };
      const v = { hands: visible(hR, isMani) || visible(hL, isMani), bucket: visible(b, isBucket) };
      frames++;
      const ok = f.hands && f.rope && f.bucket && v.hands && v.bucket;
      if (ok) good++; else if (!worst) worst = { f, v };
    });
    rec('O-07', frames > 30 && good / Math.max(1, frames) >= 0.8, { framesDuringPull: frames, allTogether: good, share: r2(good / Math.max(1, frames)), firstBad: worst });
  }

  // ------------------------------------------------------------------------------------------------ O-08 the story from the start
  if (want('O-08')) {
    G.save.reset(); G.sys.director.stop(); G.state.fastText = true; G.state.autoPlay = false;
    const r = await G.dev.test.bot.runAll({ maxSteps: 7000, choices: { c2_ration: 'child', c4_stranger: true } });   // (through ch1)
    const beats = r.log.map(s => s.split(':')[1]);
    const i0 = beats.indexOf('c0_walk'), order = C1.map(b => beats.indexOf(b));
    const inOrder = i0 === 0 && order.every((x, k) => x > i0 && (k === 0 || x > order[k - 1]));
    rec('O-08', inOrder && r.errors.length === 0, { firstBeats: beats.slice(0, 10), coldOpenFirst: i0 === 0, ch1InOrder: inOrder, errors: r.errors, steps: r.steps, reached: r.chapter + ':' + r.beat });
  }

  // ------------------------------------------------------------------------------------------------ O-09 pause during the freeze
  if (want('O-09')) {
    // «استراحة» opened over the freeze frame (the way ui.js opens it): the still holds while the menu is up (the world stays at time
    // scale 0, chapter 1 does not start behind the menu); closing the menu does not run the frozen world; then the freeze plays out
    await start(6, 'c0_walk', { fast: false });
    const st = () => (G.state.chapter === 6 && beatDef() ? beatDef().state : null);
    let ch1 = false; const off = G.events.on('beat:start', e => { if (e && e.chapter === 1) ch1 = true; });
    const fire = { x: 0, z: 242 };
    const froze = await runUntil(() => st() && st().freezeAt !== null && G.time.scale === 0, 120, player({ move: () => walkToward(fire, 1) }));
    const phase0 = st() && st().phase;
    G.setPaused(true); G.ui.menus.showPause(true);
    let running = 0, n = 0;
    await runUntil(() => false, 9, () => G.input.feed({ move: { x: 0, y: 0 }, hold: [] }), () => { n++; if (G.time.scale !== 0) running++; });
    const during = { ticks: n, ticksWorldRan: running, chapter: G.state.chapter, ch1Started: ch1, phase: st() && st().phase };
    G.ui.menus.showPause(false); await tick();
    const afterClose = { scale: G.time.scale, phase: st() && st().phase };
    let titleSeen = false;
    const done = await runUntil(() => ch1, 60, player(), () => { if (st() && st().phase === 'title') titleSeen = true; });
    off();
    const pass = froze && during.ticksWorldRan === 0 && during.chapter === 6 && !during.ch1Started && afterClose.scale === 0 && titleSeen && done;
    rec('O-09', pass, { freezeReached: froze, phaseAtPause: phase0, menuOpen9s: during, afterClose, titleSeenAfter: titleSeen, chapter1After: done });
  }

  // ------------------------------------------------------------------------------------------------ O-10 abort during the pull
  if (want('O-10')) {
    // a restart or a quit while the Sheikh pulls the bucket: the rope and the bucket are gone (not left hanging into the next try)
    const out = {}, unhandled = [];
    const onRej = e => unhandled.push(String(e && e.reason && (e.reason.message || e.reason)).slice(0, 120));   // an abort leaves no promise unhandled
    window.addEventListener('unhandledrejection', onRej);
    for (const how of ['restart', 'quit']) {
      await start(1, 'c1_mud', { fast: false });
      const st = () => (G.state.beat === 'c1_mud' && beatDef() ? beatDef().state : null);
      const pulling = await runUntil(() => st() && st().pulling, 120, player({ move: follow }));
      const shownInPull = await runUntil(() => !!(st() && st().bucket && st().bucket.visible), 1, player());   // the rig follows his hands
      await runUntil(() => false, 0.5, player());                                                             // mid-pull
      const bk = st() && st().bucket;
      let seen = 0, n = 0;
      const cur = () => (st() && st().bucket) || bk;                   // (the same level-lifetime rig unless the level was rebuilt)
      if (how === 'restart') {
        let back = false; const off = G.events.on('beat:start', e => { if (e && e.beat === 'c1_mud') back = true; });
        G.sys.director.restartBeat();
        await runUntil(() => back && G.state.mode !== 'loading', 60, null);
        off();
        await runUntil(() => !!(st() && st().pulling), 1.5, player(), () => { n++; if (cur().visible) seen++; });   // until the next pull
      } else {
        G.sys.director.stop();
        await runUntil(() => false, 1.5, null, () => { n++; if (cur().visible) seen++; });
      }
      out[how] = { pulling, shownInPull, ticksAfter: n, ticksBucketShown: seen };
    }
    await sleep(50); window.removeEventListener('unhandledrejection', onRej);
    const pass = ['restart', 'quit'].every(k => out[k].pulling && out[k].shownInPull && out[k].ticksAfter > 30 && out[k].ticksBucketShown === 0) && unhandled.length === 0;
    rec('O-10', pass, { ...out, unhandledRejections: unhandled });
  }

  G.sys.director.stop();
  return { items };
}
