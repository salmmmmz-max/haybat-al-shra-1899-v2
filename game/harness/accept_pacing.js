/**
 * Acceptance checks of build group "p2_pacing" (brief P2-PACING: no dead stretch, stakes you feel) — the real chapters, stepped sim
 * time, the bot's / a player's hands fed per tick, real-time pacing (fastText off) unless an item says otherwise.
 *   node tools/shot.cjs "/harness/harness.html?m=accept_pacing&test=1&q=medium" --quiet \
 *     --until "window.__harness && (window.__harness.ready || window.__harness.error)" --print "await window.__harness.api.run()"
 * Prints { items: { id: { pass, detail } } }; &only=T-05,T-07 runs a subset. tools/accept_pacing.cjs adds the driver items
 * (T-01..T-04 dead time, the driver part of T-06 / T-10) and merges.
 *   T-05 thirst bites: below 30 the run is slower and heavy breaths are drawn (survival:breath → audio); below 20 a heat-haze
 *        mirage shows ahead and the eye dispels it (firasa:seen + survival:mirage 'dispelled')
 *   T-06 road events (in-page part): ch2's march in real time with its bot — mirage, viper, bones fire in order, each ≤ 60 s after the
 *        previous moment (chapter start → … → the ration choice), each finished by the bot; ch4's search with the generic bot — the
 *        mirage, the four cairns, the howl and the crest reveal fire and the chapter ends
 *   T-07 the jambiya: c3_fire sets flags.jambiya and the model sits in the hero's `hips` socket; a checkpoint reload (a new session's
 *        flags, the saved checkpoint) keeps the flag and the belt; the wolf fight would grapple with it
 *   T-08 ثامر: the `thamer` model in every ch5 beat he is in and in the cold open; his clips (idle walk talk standup sit ride) play:
 *        no T-pose (hands below the shoulders), head tilt ≤ 35° standing / ≤ 30° seated
 *   T-09 c5_signal peak triangles ≤ 250k and draw calls ≤ 120 on medium (real-time bot run through the whole beat, a probe every
 *        10 ticks), with the top contributors
 *   T-10 the playtest ids (in-page reproductions): C2-13 C2-16 C2-20 C2-21 C3-08 C4-07 C4-21 C5-10 P1-12 (C2-14, C4-09 and the dead
 *        time ids are the driver's: tools/accept_pacing.cjs)
 * p2_fix2 (the review's confirmed findings; F1/F2, the chapter chunks, are tools/accept_chunks.cjs on the production build):
 *   F3 a resumed ch4 / ch5 (the page never loaded 'jambiya' — F3 runs FIRST in the page): the real model on his belt, not the stand-in box
 *   F4 the belt listener from boot: a resumed «الفزعة» with the gift shows it; the cold open / ch1 / ch2 replayed with a save that has
 *      it (after a ch4 run in the session) show none
 *   F5 a restart (ch2, pause «أعد المشهد») / a thirst failure (ch4) while the scripted mirage is up: the new attempt gets no stale
 *      «سراب…» bark / toast and keeps its fresh state
 *   F6 the false dawn at the end of c3_suhail (real time): no light jumps in one frame (key / sky light per-tick ratio ≤ 1.05)
 *   F7 Thamer's stand-up (c5_words, real time): a slow reader (line up 8 s) sees no snap back to the crouch; a fast tapper sees the
 *      whole rise (≥ 2.7 s of the clip, hips up) before he walks
 *   F8 the ch2 sandstorm below 20 thirst (70 s): no heat-haze mirage nor its «لمعة ماء…» toast (it could not be seen nor dispelled)
 */
import * as THREE from 'three';
import { createHumanoid } from '../src/actors/humanoid.js';
import { jambiyaWorn, wearJambiya } from '../src/chapters/jambiya.js';

export const assets = ['thamer'];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const DT = 1 / 60;

export async function run(G, params) { return { run: () => check(G, params || {}) }; }

async function check(G, params) {
  const items = {};
  const only = params.only ? String(params.only).split(',') : null;
  const want = id => !only || only.includes(id);
  const rec = (id, pass, detail) => { items[id] = { pass: !!pass, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) }; };
  const flush = async () => { for (let k = 0; k < 10; k++) await null; };
  const pl = () => G.actors.player, sv = () => G.sys.survival;
  const r1 = v => (v === null || v === undefined ? v : Math.round(v * 10) / 10), r2 = v => Math.round(v * 100) / 100;
  const hyp = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const beatDef = () => (G.sys.director.current ? G.sys.director.current.beatDef : null);
  let ticks = 0, renderEvery = 0, onRender = null;
  async function tick(policy) {
    if (policy) policy();
    const draw = renderEvery > 0 && ticks % renderEvery === 0;
    G.loop.render = draw; G.loop.tick(DT); if (draw && onRender) onRender();
    await flush();
    if (++ticks % 240 === 0) await sleep(0);
  }
  async function runUntil(pred, sec, policy, each) { for (let i = 0, n = Math.round(sec / DT); i < n; i++) { if (pred()) return true; await tick(policy); if (each) each(); } return pred(); }
  async function start(ch, beat, { fast = false, flags = null } = {}) {
    G.sys.director.stop();
    G.save.data.cp = null; G.state.autoPlay = true; G.state.fastText = fast; G.state.beat = null;
    if (flags) { G.save.data.flags = Object.assign({}, G.save.data.flags || {}, flags); }
    G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
    let started = false; const off = G.events.on('beat:start', e => { if (e && (!beat || e.beat === beat) && e.chapter === ch) started = true; });
    G.sys.director.startChapter(ch, beat);
    if (flags) Object.assign(G.state.flags, flags);
    const t0 = performance.now();
    while (performance.now() - t0 < 120000 && !(started && G.state.mode !== 'loading')) { await sleep(20); G.loop.render = false; G.loop.tick(DT); await flush(); }
    off();
    if (flags) Object.assign(G.state.flags, flags);
  }
  const bot = () => window.__hs.bot;
  const botHands = () => bot().tick(DT);
  const walkToward = (p, mag = 1) => { const P = pl(), cy = G.actors.cam.yaw || 0, a = Math.atan2(p.x - P.pos.x, p.z - P.pos.z) - cy; return { x: -Math.sin(a) * mag, y: Math.cos(a) * mag }; };
  /** music spy: every G.audio.music call (id, sim time, beat) */
  const music = [];
  const realMusic = G.audio.music.bind(G.audio);
  let musicNow = null; const beatMusic = [];                       // per beat: the last music in force while it ran
  G.audio.music = (id, o) => { const last = music[music.length - 1], v = id || null; musicNow = v; if (!last || last.id !== v) music.push({ id: v, t: r1(G.time.now), beat: G.state.beat, ch: G.state.chapter }); const b = beatMusic[beatMusic.length - 1]; if (b && b.beat === G.state.beat) b.id = v; return realMusic(id, o); };
  G.events.on('beat:start', e => beatMusic.push({ beat: e && e.beat, ch: e && e.chapter, id: musicNow }));
  /** event log */
  const evs = [];
  for (const n of ['pace', 'dialogue:open', 'dialogue:bark', 'survival:mirage', 'survival:breath', 'firasa:seen', 'steady:start', 'steady:end', 'objective:set', 'beat:start', 'choice:made', 'survival:collapse', 'beat:fail'])
    G.events.on(n, e => evs.push({ n, t: G.time.now, beat: G.state.beat, ch: G.state.chapter, id: e && (e.id || e.key || e.state), kind: e && e.kind, e: e && e.state ? { state: e.state, id: e.id } : undefined }));
  const since = t0 => evs.filter(e => e.t >= t0);

  const still = () => G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
  const standIn = o => { let box = false; if (o) o.traverse(m => { if (m.isMesh && m.geometry && m.geometry.type === 'BoxGeometry') box = true; }); return box; };
  const belt = () => { const o = jambiyaWorn(); return { worn: !!o, standIn: standIn(o), socket: o && o.parent ? o.parent.name : null }; };

  // ------------------------------------------------------------------------------------------------ F3 resumed ch4/ch5: the real jambiya
  if (want('F3')) {
    const loadedBefore = !!G.assets.model('jambiya');                // a fresh page: only common + the chapter's group get loaded
    wearJambiya(G, false);
    await start(4, 'c4_search', { fast: true, flags: { jambiya: true, gaveWater: true } });
    const atStart = belt();
    const t0 = performance.now();                                    // the model may arrive in the background (a real fetch): wait, ticking
    while (performance.now() - t0 < 20000 && !(jambiyaWorn() && !standIn(jambiyaWorn()))) { await sleep(50); await tick(still); }
    const ch4 = { ...belt(), afterMs: Math.round(performance.now() - t0) };
    await start(5, 'c5_scout', { fast: true, flags: { jambiya: true, gaveWater: true } });
    await runUntil(() => false, 0.3, still);
    const ch5 = belt();
    rec('F3', !loadedBefore && ch4.worn && !ch4.standIn && /hips/i.test(ch4.socket || '') && ch5.worn && !ch5.standIn,
      { modelLoadedBefore: loadedBefore, ch4AtStart: atStart, ch4, ch5, before: 'the 5×24×2.5 cm tan box for the whole session' });
  }

  // ------------------------------------------------------------------------------------------------ F4 the belt in every chapter after ch3
  if (want('F4')) {
    await start(7, null, { fast: true, flags: { jambiya: true } });  // «أكمل الرحلة» into a raid after the gift (a fresh session)
    await runUntil(() => false, 0.3, still);
    const raid = belt();
    await start(4, 'c4_search', { fast: true, flags: { jambiya: true, gaveWater: true } });   // (a later chapter ran in this session)
    await runUntil(() => false, 0.3, still);
    const replay = {};
    for (const [ch, b] of [[1, null], [6, null], [2, 'c2_march']]) {   // chapter select with the save's flags (jambiya: true)
      await start(ch, b, { fast: true, flags: { jambiya: true } });
      await runUntil(() => false, 0.3, still);
      replay['ch' + ch] = { ...belt(), flag: !!G.state.flags.jambiya };
    }
    rec('F4', raid.worn && Object.values(replay).every(r => !r.worn), { resumedRaid: raid, replayBeforeTheGift: replay, before: 'raid: none; ch0–ch2 replays: worn' });
  }

  // ------------------------------------------------------------------------------------------------ F5 no stale mirage line after a restart
  if (want('F5')) {
    const toasts = [], realToast = G.ui.hud.toast;
    G.ui.hud.toast = (m, ...r) => { toasts.push({ t: G.time.now, text: typeof m === 'string' ? m : m && m.text }); return realToast.call(G.ui.hud, m, ...r); };
    // ch2: Pause → «أعد المشهد» while the march's mirage is up
    await start(2, 'c2_march', { fast: false });
    const shown2 = await runUntil(() => sv().mirageState === 'show', 200, botHands);
    let restarted = false; const offR = G.events.on('beat:start', e => { if (e && e.beat === 'c2_march') restarted = true; });
    const iR = evs.length; G.sys.director.restartBeat();             // (events from here on: the new attempt)
    await runUntil(() => restarted && G.state.mode !== 'loading', 30, still); offR();
    await runUntil(() => false, 4, still);
    const st = (G.sys.director.chapters[1].beats[0].state) || {};
    const stale2 = evs.slice(iR).filter(e => e.n === 'dialogue:bark' && /^c2_march\.bark\.mirage/.test(String(e.id))).map(e => e.id);
    const ch2 = { mirageShown: shown2, staleBarks: stale2, stateMirage: st.mirage === undefined ? null : st.mirage };
    // ch4: the thirst guard fails a giver while the search's mirage is up
    await start(4, 'c4_search', { fast: true, flags: { gaveWater: true } });
    const shown4 = await runUntil(() => sv().mirageState === 'show', 300, botHands);
    let retried = false; const offF = G.events.on('beat:start', e => { if (e && e.beat === 'c4_search') retried = true; });
    const iF = toasts.length; sv().thirst = 0;
    await runUntil(() => retried && G.state.mode === 'play', 60, () => G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: G.state.mode === 'dialogue' ? ['skip'] : [] })); offF();
    await runUntil(() => false, 3, still);
    const faded = G.t('c4_search.toast.mirage.faded');
    const ch4 = { mirageShown: shown4, retried, staleToasts: toasts.slice(iF).filter(x => x.text === faded).length };
    G.ui.hud.toast = realToast;
    rec('F5', shown2 && ch2.staleBarks.length === 0 && ch2.stateMirage !== 'gone' && shown4 && retried && ch4.staleToasts === 0, { ch2, ch4, before: 'the faded bark / toast in the new attempt\'s fade-in; ch2 state.mirage = gone' });
  }

  // ------------------------------------------------------------------------------------------------ F6 the false dawn lifts the dark smoothly
  if (want('F6')) {
    await start(3, 'c3_suhail', { fast: false });
    const sky = G.world.sky; let prev = null, maxK = 1, maxA = 1, night = null, at = null, n = 0;
    const each = () => {
      const k = sky.sunLight.intensity, a = sky.hemi.intensity;
      if (prev && (sky.preset === 'predawn' || at !== null)) { maxK = Math.max(maxK, k / Math.max(1e-3, prev.k)); maxA = Math.max(maxA, a / Math.max(1e-3, prev.a)); }
      if (sky.preset === 'predawn' && at === null) { at = r1(G.time.now); night = prev; }
      prev = { k, a }; if (at !== null) n++;
    };
    await runUntil(() => n > 180, 240, botHands, each);              // through the switch and 3 s of the 8 s blend
    const pass = at !== null && night && night.k <= 0.4 && maxK <= 1.05 && maxA <= 1.05;
    rec('F6', pass, { predawnAt: at, nightBefore: night && { key: r2(night.k), sky: r2(night.a) }, after3s: prev && { key: r2(prev.k), sky: r2(prev.a) }, maxPerTickRatio: { key: r2(maxK), sky: r2(maxA) }, before: 'key 0.35 → 1.6, sky 0.53 → 1.25 in one frame (×4.6 / ×2.4)' });
  }

  // ------------------------------------------------------------------------------------------------ F7 Thamer stands up once, fully
  if (want('F7')) {
    const probe = async holdLine => {
      await start(5, 'c5_words', { fast: false, flags: { gaveWater: true } });
      let lineAt = null, upAt = null, leftAt = null, hips = null, yLeft = null; const S = [];       // S: [t since the stand-up, hips height]
      const off = G.events.on('dialogue:line', e => { if (e && e.id === 'c5_words.rise' && e.i === 1) lineAt = G.time.now; });
      const hipsY = n => { if (!hips) n.actor.root.traverse(o => { if (!hips && o.isBone && /hips/i.test(o.name)) hips = o; }); if (!hips) return null; n.actor.root.updateMatrixWorld(true); return hips.getWorldPosition(new THREE.Vector3()).y - n.actor.root.getWorldPosition(new THREE.Vector3()).y; };
      const hands = () => { if (lineAt !== null && leftAt === null && G.time.now - lineAt < holdLine) still(); else botHands(); };
      const each = () => {
        const n = G.actors.npcs.get('thamer'); if (!n || lineAt === null || leftAt !== null) return;
        const c = n.actor.clip, y = hipsY(n); if (y === null) return;
        if (c === 'standup') { if (upAt === null) upAt = G.time.now; S.push([G.time.now - upAt, y]); }
        else if (upAt !== null) { leftAt = G.time.now; yLeft = y; }
      };
      await runUntil(() => leftAt !== null || G.state.beat !== 'c5_words', 150, hands, each); off();
      if (!S.length) return { held: holdLine, risePlayed: -1 };
      let iM = 0; for (let i = 1; i < S.length; i++) if (S[i][1] > S[iM][1]) iM = i;
      const hMax = S[iM][1], hLow = Math.min(...S.slice(1, iM + 1).map(x => x[1]).concat(hMax)), range = hMax - hLow;   // (sample 0: the seated pose)
      const later = S.filter(x => x[0] > S[iM][0] + 0.3).map(x => x[1]), hAfter = later.length ? Math.min(...later) : hMax;
      const trace = S.filter((x, i) => i % 30 === 0).map(x => [r1(x[0]), r2(x[1])]);
      return { held: holdLine, risePlayed: r2(leftAt !== null ? leftAt - upAt : -1), hipsRise: r2(range), maxAt: r1(S[iM][0]), snapBack: range > 0.15 ? r2((hMax - hAfter) / range) : 0,
        hLow: r2(hLow), hMax: r2(hMax), hipsWhenHeWalks: yLeft === null ? null : r2(yLeft), trace };
    };
    const slow = await probe(8), fast = await probe(0.2);
    // the fast tapper's hips when he turns to walk, as a fraction of the full rise (the slow reader's crouch → standing)
    const risen = fast.hipsWhenHeWalks === null || !(slow.hMax > slow.hLow) ? null : r2((fast.hipsWhenHeWalks - slow.hLow) / (slow.hMax - slow.hLow));
    const pass = slow.hipsRise > 0.15 && slow.snapBack < 0.3 && fast.risePlayed >= 2.7 && risen !== null && risen >= 0.8;
    rec('F7', pass, { slowReader: slow, fastTapper: { ...fast, risenWhenHeWalks: risen }, before: 'snapped back to the crouch every 6.2 s; a fast tap walked off 0.9 s into the rise' });
  }

  // ------------------------------------------------------------------------------------------------ F8 no haze in the sandstorm
  if (want('F8')) {
    await start(2, 'c2_storm', { fast: false, flags: { ration: 'child' } });
    const toasts = [], realToast = G.ui.hud.toast;
    G.ui.hud.toast = (m, ...r) => { toasts.push(typeof m === 'string' ? m : m && m.text); return realToast.call(G.ui.hud, m, ...r); };
    const t0 = G.time.now; let k = 0;
    await runUntil(() => G.state.beat !== 'c2_storm', 70, () => { if (k++ % 60 === 0) sv().set({ thirst: 18 }); still(); });
    G.ui.hud.toast = realToast;
    const hazes = since(t0).filter(e => e.n === 'survival:mirage' && e.e && e.e.id === 'haze' && e.e.state === 'show').length;
    const toastN = toasts.filter(x => x === G.t('thirst.toast.mirage')).length;
    rec('F8', G.state.beat === 'c2_storm' && hazes === 0 && toastN === 0, { beat: G.state.beat, seconds: r1(G.time.now - t0), visibility: r1(G.world.weather.visibility), eyeRange: G.sys.firasa.range, thirst: r1(sv().thirst), hazeShown: hazes, mirageToasts: toastN, before: 'a haze 34–40 m ahead every 35–50 s, unseen, toasted' });
  }

  // ------------------------------------------------------------------------------------------------ T-05 thirst bites
  if (want('T-05')) {
    await start(2, 'c2_dusk', { fast: false, flags: { ration: 'self' } });
    const P = pl(), west = { x: -60, z: -12 };
    const runAt = async thirst => {
      P.teleport(-8, -10, -Math.PI / 2); G.actors.cam.yaw = -Math.PI / 2; if (G.actors.cam.snap) G.actors.cam.snap();
      sv().set({ thirst });
      let sum = 0, n = 0;
      await runUntil(() => false, 2.4, () => G.input.feed({ move: walkToward(west, 1), hold: ['run'] }), () => { if (G.state.mode === 'play' && ++n > 60) sum += P.groundSpeed !== undefined ? Math.min(P.speed, P.groundSpeed) : P.speed; });
      return { speed: r2(sum / Math.max(1, n - 60)), thirst: r1(sv().thirst), parched: sv().parched };
    };
    const fresh = await runAt(45);
    const b0 = sv().breaths;
    const dry = await runAt(28);
    G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
    await runUntil(() => false, 3, () => G.input.feed({ move: { x: 0, y: 0 }, hold: [] }));
    const breaths = sv().breaths - b0;
    // below 20: a mirage ahead within its cool-down, then the eye on it
    sv().set({ thirst: 18 });
    const t0 = G.time.now;
    const shown = await runUntil(() => sv().mirageState === 'show', 60, () => G.input.feed({ move: { x: 0, y: 0 }, hold: [] }));
    const at = sv().mirageAt, showT = r1(G.time.now - t0);
    let dispelled = false; const off = G.events.on('survival:mirage', e => { if (e && e.state === 'dispelled') dispelled = true; });
    const look = () => { if (!at) return; const cam = G.actors.cam; cam.yaw = Math.atan2(at.x - P.pos.x, at.z - P.pos.z); cam.pitch = 0.08; G.input.feed({ move: { x: 0, y: 0 }, hold: ['firasa'] }); };
    await runUntil(() => dispelled, 8, look);
    off(); G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
    const seen = since(t0).some(e => e.n === 'firasa:seen' && String(e.id).startsWith('mirage:'));
    const pass = fresh.speed > 4 && dry.speed < fresh.speed * 0.85 && dry.parched && !fresh.parched && breaths >= 1 && shown && dispelled && seen;
    rec('T-05', pass, { runAt45: fresh, runAt28: dry, slower: r2(dry.speed / Math.max(0.01, fresh.speed)), heavyBreathsIn3s: breaths, mirageShownAfter: showT, mirageAt: at && { x: r1(at.x), z: r1(at.z), dist: r1(hyp(at, P.pos)) }, eyeDispelled: dispelled, firasaSeen: seen });
  }

  // ------------------------------------------------------------------------------------------------ T-06 road events (in-page part)
  if (want('T-06')) {
    // ch2: the march in real time with its own bot (the route, the brace, the eye now and then), on to the ration choice
    const t0c = G.time.now;
    await start(2, 'c2_march', { fast: false });
    const t0 = G.time.now; let chT = null;
    const offC = G.events.on('choice:made', () => { if (chT === null) chT = G.time.now; });
    const done = await runUntil(() => chT !== null, 260, botHands);
    offC();
    const st = (G.sys.director.chapters[1].beats[0].state) || {};
    const marks = [{ id: 'start', t: t0 }, ...st.events.map(e => ({ id: e.id, t: e.t })), { id: 'choice', t: chT }];
    const gaps = []; for (let i = 1; i < marks.length; i++) gaps.push({ from: marks[i - 1].id, to: marks[i].id, gap: marks[i].t !== null ? r1(marks[i].t - marks[i - 1].t) : null });
    const order = st.events.map(e => e.id).join(',') === 'mirage,viper,bones';
    const ch2ok = done && order && gaps.every(g => g.gap !== null && g.gap <= 60) && !!st.mirage && st.viper === 'held' && !!st.bones;
    // ch4: the search with the generic bot (the warps compress the time: the spacing is measured by the driver)
    const t4 = G.time.now;
    await start(4, 'c4_search', { fast: true, flags: { gaveWater: true } });
    let ended = false; const offE = G.events.on('chapter:end', () => { ended = true; });
    await runUntil(() => ended || G.state.chapter !== 4, 400, botHands);
    offE();
    const pc = since(t4).filter(e => e.n === 'pace' && e.ch === 4).map(e => e.id);
    const need = ['c4_mirage', 'c4_cairn1', 'c4_cairn2', 'c4_cairn3', 'c4_cairn4', 'c4_howl', 'c4_crest'];
    const mir = since(t4).filter(e => e.n === 'survival:mirage' && e.e && e.e.id === 'c4_mirage').map(e => e.e.state);
    const ch4ok = ended && need.every(k => pc.includes(k)) && mir.includes('show') && mir.some(s => s === 'dispelled' || s === 'faded' || s === 'gone');
    rec('T-06', ch2ok && ch4ok, { ch2: { reachedChoice: done, events: st.events, results: { mirage: st.mirage, viper: st.viper, bones: st.bones }, gaps }, ch4: { ended, pace: pc, mirage: mir } });
    void t0c;
  }

  // ------------------------------------------------------------------------------------------------ T-07 the jambiya
  if (want('T-07')) {
    G.save.data.flags = Object.assign({}, G.save.data.flags || {}, { jambiya: false });
    await start(3, 'c3_fire', { fast: true });
    const before = { flag: !!G.state.flags.jambiya, worn: !!jambiyaWorn() };
    await runUntil(() => G.state.beat === 'c3_polaris', 120, botHands);
    const o = jambiyaWorn();
    const after = { flag: G.state.flags.jambiya === true, worn: !!o, socket: o && o.parent ? o.parent.name : null, cpBeat: G.save.data.cp && G.save.data.cp.beat, cpFlag: !!(G.save.data.cp && G.save.data.cp.flags && G.save.data.cp.flags.jambiya) };
    // a checkpoint reload: a fresh session's flags (defaults), the saved checkpoint of c3_polaris
    const cp = G.save.data.cp ? JSON.parse(JSON.stringify(G.save.data.cp)) : null;
    G.sys.director.stop(); G.state.flags.jambiya = false; G.save.data.flags.jambiya = false; G.save.data.cp = cp;
    wearJambiya(G, false);
    let started = false; const off = G.events.on('beat:start', e => { if (e && e.beat === 'c3_polaris') started = true; });
    G.state.fastText = true; G.sys.director.startChapter(3, 'c3_polaris');
    const tw = performance.now(); while (performance.now() - tw < 60000 && !(started && G.state.mode !== 'loading')) { await sleep(20); G.loop.render = false; G.loop.tick(DT); await flush(); }
    off(); await runUntil(() => false, 0.5, botHands);
    const o2 = jambiyaWorn();
    const reload = { flag: G.state.flags.jambiya === true, worn: !!o2, socket: o2 && o2.parent ? o2.parent.name : null };
    const pass = !before.flag && after.flag && after.worn && /hips/.test(after.socket || '') && after.cpFlag && reload.flag && reload.worn && /hips/.test(reload.socket || '');
    rec('T-07', pass, { atStart: before, afterGift: after, checkpointReload: reload, wolfGrapple: reload.flag ? 'jambiya' : 'kick' });
  }

  // ------------------------------------------------------------------------------------------------ T-08 ثامر
  if (want('T-08')) {
    const seen = {};
    for (const b of ['c5_scout', 'c5_words', 'c5_stare', 'c5_verdict', 'c5_signal', 'c5_staff']) {
      await start(5, b, { fast: true, flags: { gaveWater: true, haybah: 2 } });
      await runUntil(() => false, 0.3, botHands);
      const n = G.actors.npcs.get('thamer');
      seen[b] = n ? { model: n.actor.modelId, real: !!n.actor.tintable, clip: n.actor.clip } : null;
    }
    // the stand-up at «قام الشيخ ثامر» (c5_words, real time)
    await start(5, 'c5_words', { fast: false, flags: { gaveWater: true } });
    let stood = false;
    await runUntil(() => stood || G.state.beat !== 'c5_words', 120, () => { botHands(); const n = G.actors.npcs.get('thamer'); if (n && n.actor.clip === 'standup') stood = true; });
    await start(6, 'c0_walk', { fast: true });
    await runUntil(() => false, 0.3, () => G.input.feed({ move: { x: 0, y: 0 }, hold: [] }));
    const c0 = G.actors.npcs.get('thamer');
    seen.c0_walk = c0 ? { model: c0.actor.modelId, real: !!c0.actor.tintable } : null;
    G.sys.director.stop();
    // the gallery metric on his clips (a lone actor on the current ground, sampled at three times)
    const a = createHumanoid(G, 'thamer', { name: 'thamer_probe' }); a.place(pl().pos.x + 30, pl().pos.z + 30, 0);
    const B = {}; a.root.traverse(o => { if (o.isBone && !B[o.name]) B[o.name] = o; });
    a.root.updateMatrixWorld(true);
    const bindHead = B.Head.getWorldQuaternion(new THREE.Quaternion()).premultiply(a.root.getWorldQuaternion(new THREE.Quaternion()).invert());
    const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3();
    const tilt = () => { a.root.updateMatrixWorld(true); B.Head.getWorldQuaternion(_q); _q2.copy(a.root.getWorldQuaternion(_q2)).multiply(bindHead).invert(); return V.copy(UP).applyQuaternion(_q.multiply(_q2)).angleTo(UP) * 57.3; };
    const P = n => B[n].getWorldPosition(new THREE.Vector3());
    const clips = {};
    for (const c of ['idle', 'walk', 'talk', 'standup', 'sit', 'ride']) {
      if (!a.has(c)) { clips[c] = 'missing'; continue; }
      a.play(c, { fade: 0 }); let tmax = 0, tpose = false;
      for (const n of [24, 54, 78]) {
        for (let i = 0; i < n; i++) a.update(DT);
        tmax = Math.max(tmax, tilt());
        // the bind pose: both arms straight out at shoulder height (a talking hand raised to the chest is not one)
        const tp = (s, h) => { const a = P(s), b = P(h); return Math.abs(b.y - a.y) < 0.15 && Math.hypot(b.x - a.x, b.z - a.z) > 0.45; };
        if (tp('LeftArm', 'LeftHand') && tp('RightArm', 'RightHand')) tpose = true;
      }
      clips[c] = { tilt: Math.round(tmax), tpose, limit: c === 'sit' || c === 'ride' ? 30 : 35 };
    }
    a.dispose && a.dispose(); if (a.root.parent) a.root.parent.remove(a.root);
    const all = Object.values(seen).every(s => s && s.model === 'thamer' && s.real);
    const clipOk = Object.values(clips).every(c => c !== 'missing' && !c.tpose && c.tilt <= c.limit);
    rec('T-08', all && clipOk && stood, { cast: seen, standupPlayed: stood, clips });
  }

  // ------------------------------------------------------------------------------------------------ T-09 c5_signal budget
  if (want('T-09')) {
    await start(5, 'c5_signal', { fast: false, flags: { gaveWater: true, haybah: 2 } });
    const peak = { tris: 0, calls: 0, beat: null, at: null, mode: null };
    let t = 0;
    renderEvery = 10;
    onRender = () => {
      if (G.state.beat !== 'c5_signal') return;
      const r = G.renderer.info.render;
      if (r.triangles > peak.tris) { peak.tris = r.triangles; peak.at = r1(t); peak.mode = G.state.mode; peak.cam = [G.camera.position.x, G.camera.position.y, G.camera.position.z].map(v => Math.round(v)); peak.top = topTris(G); }
      if (r.calls > peak.calls) peak.calls = r.calls;
    };
    await runUntil(() => G.state.beat !== 'c5_signal', 240, botHands, () => { t += DT; });
    renderEvery = 0; onRender = null;
    rec('T-09', peak.tris > 0 && peak.tris <= 250000 && peak.calls <= 120, { quality: G.quality.tier, peak, budget: { tris: 250000, calls: 120 } });
  }

  // ------------------------------------------------------------------------------------------------ T-10 the playtest ids (in-page part)
  if (want('T-10')) {
    const ids = {};
    // C2-16: the second objective is its own («اجلس مع أهلك حول النار») and the share starts on arrival (it waited 6–14 s)
    {
      await start(2, 'c2_ration', { fast: false });
      const t0 = G.time.now;
      await runUntil(() => evs.some(e => e.t >= t0 && e.n === 'dialogue:open' && e.id === 'c2_ration.share'), 80, botHands);
      const ev = since(t0), objs = ev.filter(e => e.n === 'objective:set').map(e => e.id);
      const sitT = (ev.find(e => e.n === 'objective:set' && e.id === 'c2_ration.sit.obj') || {}).t, shareT = (ev.find(e => e.n === 'dialogue:open' && e.id === 'c2_ration.share') || {}).t;
      const wait = sitT && shareT ? r1(shareT - sitT) : null;
      await runUntil(() => false, 2, () => G.input.feed({ move: { x: 0, y: 0 }, hold: [] }));          // (the first line still up)
      const seated = ['mani', 'moudi', 'misfer', 'fuhaid'].map(id => { const n = G.actors.npcs.get(id); return n && n.actor.clip; });
      const dhari = G.actors.player.actor && G.actors.player.actor.clip;
      ids['C2-16'] = { pass: objs.filter(k => k === 'c2_ration.obj').length === 1 && objs.includes('c2_ration.sit.obj') && wait !== null && wait <= 4 && seated.every(c => c === 'sit'),
        objectives: objs, sitObjectiveToShare: wait, familyClips2sIntoTheShare: seated, dhariClip: dhari, before: '6.1–14 s (driver 8.4 / 6.1 s)' };
    }
    // C2-20: موضي and فهيد shelter in the lee of the ring at «تلثّموا!»; no brace on the way back → «طاح وقام»; a collapse retry ≥ 45
    {
      await start(2, 'c2_wall', { fast: false });
      const t0 = G.time.now;
      await runUntil(() => evs.some(e => e.t >= t0 && e.n === 'objective:set' && e.id === 'c2_wall.obj'), 60, botHands);
      await runUntil(() => false, 6, botHands);
      const ring = G.sys.director.level.poi('ring'), mo = G.actors.npcs.get('moudi'), fu = G.actors.npcs.get('fuhaid');
      const lee = { moudi: mo && { clip: mo.actor.clip, d: r1(hyp(mo.pos, ring)) }, fuhaid: fu && { clip: fu.actor.clip, d: r1(hyp(fu.pos, ring)) } };
      const leeOk = lee.moudi && lee.moudi.clip === 'sit' && lee.fuhaid && lee.fuhaid.d < 4 && lee.fuhaid.clip === 'kneel';   // she goes down where she is, he into the ring's lee
      // the way back with no brace at all (the stick toward home only)
      await start(2, 'c2_return', { fast: false, flags: { ration: 'self' } });
      const home = G.sys.director.level.poi('camp'), t1 = G.time.now;
      const hands = () => G.input.feed({ move: G.state.mode === 'play' ? walkToward({ x: home.x + 10, z: home.z - 4 }, 0.9) : { x: 0, y: 0 }, hold: [], press: G.state.mode === 'dialogue' ? ['skip'] : [] });
      await runUntil(() => G.state.beat === 'c2_dusk', 200, hands);
      const t2 = G.time.now;
      await runUntil(() => evs.some(e => e.t >= t2 && e.n === 'dialogue:open' && String(e.id).startsWith('c2_dusk.back')), 60, botHands);
      const back = (since(t2).find(e => e.n === 'dialogue:open' && String(e.id).startsWith('c2_dusk.back')) || {}).id;
      const knocks = since(t1).filter(e => e.n === 'steady:end').length;
      // a thirst collapse on the way back: the retry starts at 45 or more (it restored the same 35)
      await start(2, 'c2_return', { fast: false, flags: { ration: 'child' } });
      sv().set({ thirst: 35 }); G.save.data.cp.thirst = 35;
      let reset = false; const offR = G.events.on('beat:start', e => { if (e && e.beat === 'c2_return') reset = true; });
      sv().thirst = 0;
      await runUntil(() => reset && G.state.mode === 'play', 60, () => G.input.feed({ move: { x: 0, y: 0 }, hold: [], press: ['skip'] }));
      offR();
      const retry = r1(sv().thirst);
      ids['C2-20'] = { pass: leeOk && back === 'c2_dusk.back.fell' && retry >= 45, lee, noBraceBlock: back, gustsMissed: knocks, collapseRetryThirst: retry, before: 'same «ثبت للهوا» line after 4 knockdowns; retry at 35' };
    }
    // C2-21 + C2-13 (self): the storm calls are spoken lines (name plates) answered by the calf; a self-drinker hears him hoarse
    {
      await start(2, 'c2_storm', { fast: true, flags: { ration: 'self' } });
      const t0 = G.time.now;
      await runUntil(() => G.state.beat !== 'c2_storm', 120, botHands);
      const barks = since(t0).filter(e => e.n === 'dialogue:bark').map(e => e.id);
      ids['C2-21'] = { pass: barks.includes('c2_storm.bark.call') && barks.includes('c2_storm.bark.answer.hoarse'), barks: [...new Set(barks)], before: 'toasts without a speaker; one drum hit for the Sheikh' };
    }
    // C2-13 (giver): below 30 on the way back فهيد notices; the run is slower; heavy breath (T-05)
    {
      await start(2, 'c2_return', { fast: false, flags: { ration: 'child' } });
      sv().set({ thirst: 31 });
      const t0 = G.time.now;
      await runUntil(() => evs.some(e => e.t >= t0 && e.n === 'dialogue:bark' && e.id === 'c2_return.bark.lips'), 60, botHands);
      await runUntil(() => false, 3.5, botHands);
      const lips = since(t0).some(e => e.n === 'dialogue:bark' && e.id === 'c2_return.bark.lips'), br = since(t0).filter(e => e.n === 'survival:breath').length;
      ids['C2-13'] = { pass: lips && br >= 1 && sv().parched, fuhaidNotices: lips, breaths: br, parched: sv().parched, thirst: r1(sv().thirst), before: 'a faint vignette and toasts only' };
    }
    // P1-12: the march theme no longer loops over the whole chapter (ch2 run with the fast bot: the music calls in order)
    {
      const m0 = music.length, b0 = beatMusic.length;
      await start(2, 'c2_march', { fast: true, flags: { ration: 'child' } });
      await runUntil(() => G.state.chapter !== 2, 400, botHands);
      const seq = music.slice(m0).filter(m => m.ch === 2).map(m => `${m.beat}:${m.id}`);
      const per = {}; for (const b of beatMusic.slice(b0)) if (b.ch === 2) per[b.beat] = b.id;   // the music in force in each beat
      const pass = per.c2_ration === null && per.c2_wall === null && per.c2_return === 'music_chase' && seq.filter(s => s.startsWith('c2_march:')).some(s => s.endsWith(':null'));
      ids['P1-12'] = { pass, sequence: seq, before: 'music_march from the card to the dusk (ration, wall included)' };
    }
    // C3-08: the moonless night — key / sky light dimmed while ch3's night is on, untouched elsewhere on L2
    {
      await start(3, 'c3_fire', { fast: true });
      await runUntil(() => false, 0.2, botHands);
      const sky = G.world.sky, ch3 = { key: r2(sky.sunLight.intensity), amb: r2(sky.hemi.intensity) };
      await start(7, null, { fast: true });
      await runUntil(() => false, 0.2, () => G.input.feed({ move: { x: 0, y: 0 }, hold: [] }));
      const raid = { preset: sky.preset, key: r2(sky.sunLight.intensity) };
      ids['C3-08'] = { pass: ch3.key <= 0.4 && ch3.amb <= 0.6 && raid.key > 0.4, ch3Night: ch3, raidSameLevel: raid, before: 'key 1.6, sky 1.25 (lit like a moonlit night)' };
    }
    // C4-07: the giver rides out dry (≤ 20) and the relief no longer cancels the riding drain (also after nightfall until the glow)
    {
      await start(4, 'c4_search', { fast: false, flags: { gaveWater: true } });
      await runUntil(() => G.sys.objectives.current && G.sys.objectives.current.key === 'c4_search.obj' && G.actors.player.mounted && !G.actors.player.mounted.kneeling, 40, botHands);
      await runUntil(() => false, 2, botHands);
      const atStart = r1(sv().thirst), rate1 = r2(sv().drainRate);
      await start(4, 'c4_search2', { fast: true, flags: { gaveWater: true } });
      await runUntil(() => G.world.sky.preset === 'night' || G.state.beat !== 'c4_search2', 200, botHands);
      const rateNight = G.world.sky.preset === 'night' && G.actors.player.mounted ? r2(sv().drainRate) : null;
      ids['C4-07'] = { pass: atStart <= 20.5 && rate1 >= 0.1 && (rateNight === null || rateNight >= 0.1), giverSearchStart: atStart, drainRiding: rate1, drainAfterNightfall: rateNight, before: 'giver 27 → 22 over the search; 0 after nightfall' };
    }
    // C4-21: the music answers the dying man, the choice and the fall
    {
      const m0 = music.length;
      await start(4, 'c4_stranger', { fast: true, flags: { gaveWater: true } });
      G.state.autoChoice = { c4_stranger: true };
      await runUntil(() => G.state.beat === 'c4_search', 300, botHands);
      const seq = music.slice(m0).filter(m => m.ch === 4).map(m => `${m.beat}:${m.id}`);
      const pass = seq.includes('c4_stranger:null') && seq.includes('c4_stranger:music_night') && seq.includes('c4_collapse:null');
      ids['C4-21'] = { pass, sequence: seq, before: 'music_march through the find, the choice and the fall' };
    }
    // C5-10: see T-08 (the model in every beat); repeated here so T-10 stands alone
    if (items['T-08']) { const d = JSON.parse(items['T-08'].detail); ids['C5-10'] = { pass: Object.values(d.cast).every(s => s && s.model === 'thamer'), cast: d.cast, before: 'جابر\'s model, tinted' }; }
    const pass = Object.values(ids).every(v => v.pass);
    rec('T-10', pass, ids);
  }

  G.audio.music = realMusic;
  G.sys.director.stop();
  return JSON.stringify({ items });
}

/** the biggest triangle contributors in view (frustum-tested like the renderer) */
function topTris(G) {
  const cam = G.camera; cam.updateMatrixWorld();
  const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const b = {};
  G.scene.traverseVisible(ob => {
    if (!ob.isMesh || !ob.geometry || (ob.frustumCulled && !fr.intersectsObject(ob))) return;
    const g = ob.geometry, tri = ((g.index ? Math.min(g.index.count, g.drawRange.count) : Math.min(g.attributes.position.count, g.drawRange.count)) / 3) * (ob.isInstancedMesh ? ob.count : 1);
    let p = ob, tag = ''; while (p && !tag) { if (p.name && !/^(Scene|AuxScene|Armature|root)$/i.test(p.name)) tag = p.name; p = p.parent; }
    tag = (ob.isSkinnedMesh ? 'S:' : ob.isInstancedMesh ? 'I:' : '') + (tag || ob.type); b[tag] = (b[tag] || 0) + tri;
  });
  return Object.entries(b).sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, v]) => k + '=' + Math.round(v / 100) / 10 + 'k').join(' ');
}
