/**
 * Chapter 5 «الهيبة» — L3 «أم الحيا», night → dawn. The ridge, the walk down, the Sheikh's fire, the signal, the well.
 * Beats: c5_scout · c5_walk · c5_words · c5_stare · c5_verdict · c5_signal · c5_staff · c5_end   (DESIGN §5, SCRIPT ch5).
 * No Arabic literals here: every line is a story key.
 */
import STRINGS from '../content/story/c5.ar.js';   // p5_smooth S4: this chapter's lines and text ride in its chunk
import * as THREE from 'three';
import { LEVELS } from './levels.js';
import { at, yawTo, cast, camel, toast, prompt, hud, goal, use, steadyLadder, music, pause } from './kit.js';
import { clamp, yawOf, bearingDeg, pointOf } from '../core/math.js';
import { MEN, THAMER_TINT, WALK_SPEED, hAt, nearHero, isStub, rifleMesh, rifleman, fireShot, ECHO_ALONG, walkEcho } from './walk-lib.js';   // p2_opening: shared with the cold open
import { wearJambiya } from './jambiya.js';

// ---------------------------------------------------------------------------------------------------- places
const ORDER = ['c5_scout', 'c5_walk', 'c5_words', 'c5_stare', 'c5_verdict', 'c5_signal', 'c5_staff', 'c5_end'];
const STARE_FROM = { x: 2.8, z: 241 }, STARE_NEAR = { x: 1.5, z: 239.4 }, STARE_CLOSE = { x: 0.8, z: 238.9 };
const HERO_AT_FIRE = { x: 0, z: 237.6, yaw: 0 };
const RETRY_ALONG = 11;          // p1_flow C5-06: a walk retry starts here (m past the foot), just before the first shot — not at the foot
const WELL_FRONT = { x: 6.8, z: 251.6 };

// module state that outlives a beat (reset when the level loads)
let seen = new Set();            // riflemen counted by الفراسة in c5_scout (outlined later, shots telegraph earlier)
let staffGiven = false, camHoldFor = null;
let pileH = null, hungRifle = null, groundRifle = null, staffProp = null, daggerObj = null, titleShown = false, scoutPhase = '';
/** p2_pacing C5-10: ثامر is his own man (model 'thamer': grey beard, bisht; clips walk idle talk standup, synth sit ride) — the model he
 *  was cast with (until it has loaded he stands in as the tinted جابر, then the next beat start recasts him) */
let thamerModel = null;
const THAMER_RISE = 2.8;          // p2_fix2 F7: s into thamer.glb 'standup' when his hips are up (low 0–1.4 s, rising 1.4–2.8 s; clip 6.2 s)
const pace = (G, kind, id) => G.events.emit('pace', { kind, id });   // tools/deadtime.cjs: only ever WITH the moment

// ---------------------------------------------------------------------------------------------------- helpers

// ---- test bot: the kernel bot warps to `objectives.current.at`, which the public state does not carry — so beats say where to go
const BOT = { at: null, warp: 0, t: 0, lift: 0 };
/** objective + remember the target for the bot */
function g5(d, key, at, opts = {}) { BOT.at = at; goal(d, key, { at, ...opts }); }
function autoBot(G, bot) {
  if (!BOT.at) return false;
  const pl = player(G), p = pointOf(BOT.at), dx = p.x - pl.pos.x, dz = p.z - pl.pos.z, dist = Math.hypot(dx, dz);
  BOT.warp -= 1 / 60; BOT.t += 1 / 60;
  if (dist > 2.2 && BOT.warp <= 0) { const k = (dist - 1.6) / dist; pl.teleport(pl.pos.x + dx * k, pl.pos.z + dz * k, yawOf(dx, dz)); if (G.actors.cam.snap) G.actors.cam.snap(); BOT.warp = 0.5; }
  const ph = BOT.t % 3.4, req = G.sys.steady.activeRequest, v = G.sys.interact.verb;
  // a الثبات request or a hold in progress: the thumb stays down (never cycled off, that would be a flinch)
  const bt = G.state.botTest;                                  // tests: `botTest = { stareFlinch: n }` lifts the thumb n times mid-hold
  if (bt && bt.stareFlinch > 0 && req && G.sys.steady.progress > 0.3 && !(BOT.lift > 0)) { BOT.lift = 0.6; bt.stareFlinch--; }
  if (BOT.lift > 0) { BOT.lift -= 1 / 60; G.input.feed({ move: { x: 0, y: 0 }, hold: [] }); return true; }
  const hold = req || (v && v.kind && v.progress > 0 && v.progress < 1) ? ['interact'] : ph < 1.8 ? ['interact'] : ph >= 2.0 && ph < 3.2 ? ['firasa'] : [];
  G.input.feed({ move: { x: 0, y: 0 }, hold });
  return true;
}
/** bot: turn the camera onto a world point with thumb-drag-sized look input (what a player does); returns the remaining angle (rad) */
function aimAt(G, p, gain = 6) {
  const cam = G.actors.cam, pl = G.actors.player, dt = 1 / 60;
  const dx = p.x - pl.pos.x, dz = p.z - pl.pos.z, h = Math.hypot(dx, dz) || 1;
  const wantYaw = yawOf(dx, dz), dy = Math.atan2(Math.sin(wantYaw - cam.yaw), Math.cos(wantYaw - cam.yaw));
  const wantPitch = clamp(Math.atan2(G.camera.position.y - (p.y !== undefined ? p.y : pl.pos.y + 1.3), h), -0.25, 1.1), dp = wantPitch - cam.pitch;
  const lx = clamp(-dy * gain * dt, -0.12, 0.12), ly = clamp(-dp * gain * dt, -0.08, 0.08);
  G.input.feed({ look: { x: lx, y: ly } });
  return Math.hypot(dy, dp);
}
const P3 = (G, x, z, h = 0) => [x, hAt(G, x, z) + h, z];
/** a promise nobody awaits must not surface BeatAbort as an unhandled rejection when the beat ends */
const free = p => { if (p && p.catch) p.catch(() => {}); return p; };
const ar = a => (Array.isArray(a) ? a : [a]);
const player = G => G.actors.player;
const hdist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** C5-03: the hero stands at HERO_AT_FIRE, facing the fire, and the stick does not move him (the beat end releases it) */
function lockAtFire(G) {
  const pl = player(G); pl.setScripted(true);
  if (hdist(pl.pos, HERO_AT_FIRE) > 0.05) pl.teleport(HERO_AT_FIRE.x, HERO_AT_FIRE.z, HERO_AT_FIRE.yaw);
}
const fireP = L => at(L, 'fire');

/** a scene-level point that follows an npc's head (the ring of الثبات is drawn around it; camera aim uses world positions) */
function headOf(G, d, npc) {
  const e = new THREE.Object3D(), h = npc.actor.height * 0.9;
  e.position.set(npc.pos.x, npc.pos.y + h, npc.pos.z); G.scene.add(e);
  d.onEnd(() => { if (e.parent) e.parent.remove(e); });
  d.task(() => { e.position.set(npc.pos.x, npc.pos.y + h, npc.pos.z); return undefined; });
  return e;
}

function newMaterial(G, color) { const m = new THREE.MeshLambertMaterial({ color }); if (G.shade && G.shade.patch) G.shade.patch(m); return m; }

/** a dagger: hilt + a blade that can show an inch (blade.scale.z) */
function makeDagger(G) {
  const g = new THREE.Group();
  const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.13), newMaterial(G, 0x5a3a22)); hilt.position.z = 0.0;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.24), newMaterial(G, 0xb9bcc0)); blade.position.z = 0.19; blade.scale.z = 0.0001;
  g.add(hilt, blade); g.userData.blade = blade;
  return g;
}
/** where the dagger sits: 'sheath' (hip) | 'hand' (closed on the hilt). blade ∈ 0..1 of its length */
function daggerTo(G, thamer, where, blade = 0) {
  if (!daggerObj) daggerObj = makeDagger(G);
  const a = thamer.actor;
  const sock = a.socket && !isStub(a.socket) ? a.socket(where === 'hand' ? 'handR' : 'hips') : a.root;
  if (daggerObj.parent !== sock) sock.add(daggerObj);
  if (sock === a.root) daggerObj.position.set(0.25, a.height * 0.55, 0.12); else daggerObj.position.set(where === 'hand' ? 0 : 0.18, 0, where === 'hand' ? 0 : 0.08);
  daggerObj.rotation.set(where === 'hand' ? Math.PI / 2 : 0, 0, 0);
  daggerObj.userData.blade.scale.z = Math.max(0.0001, blade);
}

function hangRifle(G, wadha) {
  if (hungRifle) { if (hungRifle.parent) hungRifle.parent.remove(hungRifle); hungRifle = null; }
  if (!wadha || !wadha.saddle) return;
  hungRifle = rifleMesh(G);
  hungRifle.position.set(0.42, 0.18, 0.1); hungRifle.rotation.set(0.15, 0.3, 1.25);
  wadha.saddle.add(hungRifle);
}
function layRifle(G, x, z) {
  if (groundRifle && groundRifle.parent) groundRifle.parent.remove(groundRifle);
  groundRifle = rifleMesh(G);
  groundRifle.position.set(x, hAt(G, x, z) + 0.06, z); groundRifle.rotation.set(0, 0.7, Math.PI / 2);
  G.scene.add(groundRifle);
}
function clearRifles(G) {
  for (const r of [hungRifle, groundRifle]) if (r && r.parent) r.parent.remove(r);
  hungRifle = groundRifle = null;
}

function giveStaff(G, mani, on) {
  if (staffProp && staffProp.parent) staffProp.parent.remove(staffProp);
  staffProp = null;
  if (!on || !mani) return;
  staffProp = G.world.props.make('staff');
  const a = mani.actor, sock = a.socket && !isStub(a.socket) ? a.socket('handR') : null;
  if (sock) sock.add(staffProp); else { staffProp.position.set(0.35, a.height * 0.5 - 0.1, 0.1); a.root.add(staffProp); }
}

/** walk an npc to a point on a scope-owned tween (cancels with its branch) and face a target */
async function walkTo(d, npc, p, speed = 1.3, face = null) {
  const sx = npc.pos.x, sz = npc.pos.z, dist = Math.hypot(p.x - sx, p.z - sz), yaw = yawOf(p.x - sx, p.z - sz);
  if (dist > 0.05) await d.tween(dist / speed, k => { npc.place(sx + (p.x - sx) * k, sz + (p.z - sz) * k, yaw); npc.actor.locomotion(speed); });
  npc.actor.locomotion(0);
  if (face) npc.actor.faceTo(face.x, face.z, 6);
}

/** P1-01 / C5-09: the authored shot covers the block's first lines; from line `i` the dialogue camera films whoever speaks */
function talkFrom(G, d, block, i) {
  const off = G.events.on('dialogue:line', e => { if (e && e.id === block && e.i === i) G.actors.cam.release({ duration: 0.7 }); });
  d.onEnd(() => { if (off) off(); });
}

/** the crane's end frame high over the well (c5_staff rises to it, c5_end fades out on it) */
const craneEnd = (G, well, dur, cut) => ({ pos: P3(G, well.x - 8, well.z - 22, 34), look: P3(G, well.x + 2, well.z + 4, 4), dur, cut, skippable: false });

/** camera: hold a fixed shot until released (the beat releases it on end) */
function shotCut(G, d, pos, look) {
  const cam = G.actors.cam;
  cam.cut(pos, look);
  if (camHoldFor !== G.scope) { camHoldFor = G.scope; d.onEnd(() => cam.release({ duration: 0.6 })); }
}

// ---------------------------------------------------------------------------------------------------- staging
function people(G, L, idx, flags) {
  const N = G.actors.npcs, fire = fireP(L), th = at(L, 'thamer');
  const hero = player(G).pos;
  // --- riflemen ---
  MEN.forEach((m, i) => {
    let clip = 'idle', p = { x: m.x, z: m.z }, face = fire;
    if (idx <= 1) { clip = m.stand ? 'idle' : 'sit'; face = m.stand ? { x: 0, z: 218 } : fire; }
    else if (idx <= 4) { clip = 'idle'; face = idx === 2 ? hero : fire; }
    else if (idx === 5) { clip = 'idle'; face = fire; }
    else { p = { x: m.x * 0.8 + 3, z: m.z + 3 }; face = at(L, 'well'); }
    rifleman(G, i, p, face, clip);
  });
  // --- Sheikh ثامر ---
  let tp = th, tclip = 'sit';
  if (idx === 3) { tp = STARE_FROM; tclip = 'idle'; }
  else if (idx === 4) { tp = STARE_CLOSE; tclip = 'idle'; }
  else if (idx === 5) { tp = { x: 1.6, z: 244.4 }; tclip = 'idle'; }
  else if (idx >= 6) { tp = { x: -1.5, z: 250 }; tclip = 'idle'; }
  const want = G.assets.model('thamer') ? 'thamer' : 'jaber';
  if (thamerModel && thamerModel !== want) N.remove('thamer');
  thamerModel = want;
  const thamer = cast(G, 'thamer', want, tp, yawTo(tp, idx >= 6 ? at(L, 'well') : (idx >= 3 && idx <= 4 ? hero : { x: 0, z: 200 })), want === 'thamer' ? { clip: tclip } : { tint: THAMER_TINT, clip: tclip });
  daggerTo(G, thamer, idx === 4 ? 'hand' : 'sheath', idx === 4 && flags.haybah <= 1 ? 0.0001 : 0);
  // --- jaber: with ثامر once he has testified (gave) / at the well in the morning ---
  if (idx >= 5 && (flags.gaveWater || idx >= 6)) {
    const jp = idx >= 6 ? { x: -4.5, z: 249 } : { x: -2.6, z: 239.6 };
    cast(G, 'jaber', 'jaber', jp, yawTo(jp, idx >= 6 ? at(L, 'well') : fire), { clip: 'idle' });
  } else if (idx < 5 || !flags.gaveWater) G.actors.npcs.remove('jaber');
  // --- the caravan at the well (dawn) ---
  if (idx >= 6) {
    const w = at(L, 'well');
    const q = { mani: { x: 3.6, z: 251.4 }, misfer: { x: 9.6, z: 250.2 }, moudi: { x: 11.4, z: 252.6 }, fuhaid: { x: 6.6, z: 257.6 } };
    for (const id of Object.keys(q)) { const n = cast(G, id, id, q[id], yawTo(q[id], idx === 6 && id === 'mani' ? hero : w)); n.lookAtPlayer(id === 'mani' || id === 'fuhaid'); }
    camel(G, 'hwar', { x: 9.5, z: 258.5 }, 3.4, { scale: 0.55 });
    camel(G, 'p1', { x: 13.5, z: 255.5 }, 2.6, { tint: 0xc9a877 });
    camel(G, 'p2', { x: 15.5, z: 252 }, 2.9, { tint: 0xb08a5a });
    camel(G, 'p3', { x: 12, z: 260.5 }, 3.8, { tint: 0x9c7748 });
    giveStaff(G, G.actors.npcs.get('mani'), idx === 6 && !staffGiven);
  } else {
    for (const id of ['mani', 'misfer', 'moudi', 'fuhaid']) G.actors.npcs.remove(id);
    for (const id of ['hwar', 'p1', 'p2', 'p3', 'jcamel']) G.actors.camels.remove(id);
    giveStaff(G, null, false);
  }
}

function stage(G, L, id, resumed) {
  const idx = ORDER.indexOf(id), flags = G.state.flags, pl = player(G), W = G.world;
  wearJambiya(G, !!flags.jambiya);                                      // p2_pacing: the grandfather's jambiya at his belt
  // sky, weather, fires
  W.sky.setPreset(idx >= 7 ? 'sunrise_rain' : idx >= 6 ? 'dawn' : 'night', { duration: 0 });
  W.weather.setWind(240, id === 'c5_walk' ? 0.12 : 0.3);
  W.weather.storm(0, { duration: 0 }); W.weather.rain(idx >= 7 ? 0.5 : 0, { duration: 0 });
  if (L.fires.well) L.fires.well.setLit(true);
  if (pileH) { pileH.setLit(idx >= 6); if (idx >= 6 && pileH.setBeacon) pileH.setBeacon(0); }
  // hud + firasa: the eye is only needed to count the men
  const eye = id === 'c5_scout';
  hud(G, { eye, water: false, strip: true });
  G.sys.firasa.setAllowed(eye); G.sys.firasa.setRange(45);
  G.ui.hud.count(null); prompt(G, null);
  // music
  if (idx <= 2 || id === 'c5_signal') music(G, 'music_night'); else if (idx >= 6) music(G, 'music_haya'); else music(G, null, 1.5);
  if (id === 'c5_walk') music(G, null, 2);
  // the camel, the rifle, the hero
  const wp = at(L, 'crest', -2.8, -1.4);
  const wadha = camel(G, 'wadha', wp, 1.0);
  if (wadha.pose) free(wadha.pose('kneel', { duration: 0.01 }));
  const hung = idx >= 1 && flags.leftRifle;
  hangRifle(G, hung ? wadha : null);
  if (groundRifle && groundRifle.parent) { groundRifle.parent.remove(groundRifle); groundRifle = null; }
  if (idx >= 3 && !hung && id !== 'c5_scout') layRifle(G, -1.3, 237.9);
  const carry = idx <= 2 && !hung ? 'rifle' : null;
  if (pl.equip) pl.equip(carry);
  if (resumed) {
    const spots = {
      c5_scout: { ...at(L, 'crest', 0, 3.4), yaw: 0 }, c5_walk: { ...at(L, 'foot', 0, G.sys.steady.fails('c5_walk') > 0 ? RETRY_ALONG : 0), yaw: 0 },
      c5_words: HERO_AT_FIRE, c5_stare: HERO_AT_FIRE, c5_verdict: HERO_AT_FIRE, c5_signal: { x: 0, z: 238.4, yaw: 0 },
      c5_staff: { ...WELL_FRONT, yaw: 0 }, c5_end: { ...WELL_FRONT, yaw: 0 },
    };
    const s = spots[id]; pl.teleport(s.x, s.z, s.yaw);
    if (G.actors.cam.snap) G.actors.cam.snap();
  }
  people(G, L, idx, flags);
  if (id === 'c5_signal' && pl.equip) pl.equip(null);
  if (idx >= 6 && pl.equip) pl.equip(staffGiven || id === 'c5_end' ? 'staff' : null);
  if (G.actors.cam.frame && id === 'c5_scout') G.actors.cam.frame(fireP(L));
}

// (the shots — fireShot, muzzleFlash — live in walk-lib.js, shared with the cold open)

// ---------------------------------------------------------------------------------------------------- chapter
export default {
  strings: STRINGS,                          // p5_smooth S4: merged into STORY by chapters/index.js loadChapter
  id: 'ch5', index: 5, assets: 'ch5', level: LEVELS.haya, sky: 'night', lst: undefined, survival: { thirst: 100, sips: 0, drain: false },
  heroes: { camels: ['wadha'] },             // P6-ANIMALS: the level's skinned animals (director, at load)

  setup(G, L) {
    thamerModel = null;
    if (!G.assets.model('thamer') && G.assets.loadModel) G.assets.loadModel('thamer').catch(() => {});   // (also in the ch5 group of assets.sources.json)
    BOT.at = null; staffGiven = false; camHoldFor = null; seen = new Set(); titleShown = false; scoutPhase = ''; daggerObj = null; hungRifle = groundRifle = staffProp = null;
    const pile = at(L, 'pile');
    pileH = G.world.props.signalPile(pile.x, pile.z); pileH.setLit(false);
    // (the level-edge line c5.bounds / c5_staff.bounds is the director's: C5-17 — it showed twice)
    L.own({ remove() { for (const r of [hungRifle, groundRifle, staffProp]) if (r && r.parent) r.parent.remove(r); } });
  },

  beats: [
    // ------------------------------------------------------------------------------------------------ 1
    {
      id: 'c5_scout',
      enter(G, L, ctx) { stage(G, L, 'c5_scout', ctx.resumed); },
      bot(G, bot) {
        if (scoutPhase !== 'count') return autoBot(G, bot);
        // a player sweeps the eye over the basin: aim at the nearest man not yet counted, keep the eye held
        const pl = player(G), left = MEN.filter(m => !seen.has(m.id)).sort((a, b) => hdist(pl.pos, a) - hdist(pl.pos, b));
        if (left.length && !G.state.fastText) aimAt(G, { x: left[0].x, z: left[0].z, y: hAt(G, left[0].x, left[0].z) + 1.3 });
        G.input.feed({ move: { x: 0, y: 0 }, hold: ['firasa'] }); return true;
      },
      async run(G, L, d) {
        const fire = fireP(L), crest = at(L, 'crest'), foot = at(L, 'foot');
        const pl = player(G), wadha = G.actors.camels.get('wadha');
        d.flag('leftRifle', false);
        if (!titleShown) { titleShown = true; await d.card('c5'); }
        // ---- count the six with الفراسة (range lifted to 75 m: the men sit 45–70 m below the crest)
        seen = new Set(); scoutPhase = 'count';
        G.sys.firasa.setAllowed(true); G.sys.firasa.setRange(75);
        d.onEnd(() => { G.sys.firasa.setRange(45); scoutPhase = ''; });
        // p1_flow C5-01: he counts from the crest — no walking target on the fire (it led players down among the rifles and skipped
        // the walk under fire), only the camp's bearing on the strip; a soft edge with a sentry's whistle keeps him up here until the
        // six are counted
        BOT.at = null;
        goal(d, 'c5_scout.obj', { bearingFn: () => bearingDeg(yawOf(fire.x - pl.pos.x, fire.z - pl.pos.z)) });
        const look = { x: crest.x, z: crest.z - 2 }, ridge = pl.fence(look.x, look.z, 10);
        d.onEnd(() => ridge.remove());
        const whistle = d.spawn(async d2 => { let cool = 0; await d2.task(dt => { cool -= dt; if (cool <= 0 && pl.moving && hdist(pl.pos, look) > 9.4) { cool = 7; toast(G, 'c5_scout.toast.stay', 4); } return undefined; }); });
        prompt(G, 'c5_scout.prompt.count');
        MEN.forEach(m => {
          const n = G.actors.npcs.get(m.id);
          G.sys.firasa.addClue({ id: m.id, at: n.actor.root, type: 'creature', radius: 75, height: 1.3, onSeen: () => { seen.add(m.id); G.ui.hud.count(seen.size); } });
        });
        await d.until(() => seen.size >= MEN.length);
        ridge.remove(); whistle.cancel();
        scoutPhase = ''; BOT.at = null;
        prompt(G, null); d.objectiveDone();
        d.bark('c5_scout.bark.1');
        await pause(G, d, 2.2);
        G.ui.hud.count(null);
        // ---- hang the rifle on the saddle (hold 1 s) — or go down armed
        let hung = false;
        g5(d, 'c5_scout.rifle.obj', wadha.root);
        const h = G.sys.interact.add({ id: 'hang', at: wadha.root, radius: 3.2, label: 'c5_scout.label.hang', hold: 1, once: true, height: 1.3,
          onUse: () => { hung = true; } });
        d.own(h);
        let shown = false;
        d.spawn(async d2 => {
          for (;;) {
            const near = hdist(pl.pos, wadha.pos) < 5 && !hung;
            if (near && !shown) { prompt(G, 'c5_scout.prompt.hang'); shown = true; } else if (!near && shown) { prompt(G, null); shown = false; }
            await d2.wait(0.25);
          }
        });
        const how = await d.first({ hang: d.until(() => hung), down: d.until(() => pl.pos.z > foot.z - 4) });
        prompt(G, null);
        if (how === 'hang') {
          d.objectiveDone();
          d.flag('leftRifle', true);
          if (pl.equip) pl.equip(null);
          hangRifle(G, wadha);
          toast(G, 'c5_scout.toast.hung', 3.8);
          await pause(G, d, 2.4);
        } else {
          toast(G, 'c5_scout.toast.armed', 4.2);
          await pause(G, d, 1.2);
        }
      },
    },

    // ------------------------------------------------------------------------------------------------ 2
    {
      id: 'c5_walk',
      enter(G, L, ctx) { stage(G, L, 'c5_walk', ctx.resumed); },
      bot(G, bot) {
        const L = G.sys.director.level, pl = player(G), fire = fireP(L), foot = at(L, 'foot');
        if (G.state.mode !== 'play') return true;
        const w = bot._w || (bot._w = { z: pl.pos.z, n: 0 });
        if (pl.pos.z > w.z + 0.05 || pl.pos.z < w.z - 5) { w.z = pl.pos.z; w.n = 0; } else if (++w.n > 300) { pl.teleport(pl.pos.x, pl.pos.z + 2, pl.yaw); w.z = pl.pos.z; w.n = 0; }
        const bt = G.state.botTest, along = Math.hypot(pl.pos.x - foot.x, pl.pos.z - foot.z);
        if (bt && bt.walkFlinch > 0 && along > 10 + 8 * (3 - bt.walkFlinch) && !(bot._stop > 0)) { bot._stop = 0.9; bt.walkFlinch--; }   // tests: stand still for 0.9 s
        if (bot._stop > 0) { bot._stop -= 1 / 60; G.input.feed({ move: { x: 0, y: 0 }, hold: [] }); return true; }
        if (hdist(pl.pos, fire) > 3) bot.steer(fire, 0.75); else G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
        return true;
      },
      async run(G, L, d) {
        const pl = player(G), fire = fireP(L), foot = at(L, 'foot'), S = G.sys.steady;
        g5(d, 'c5_walk.obj', fire);
        const fails = S.fails ? S.fails('c5_walk') : 0;
        // the men's shots are telegraphed (0.4 s earlier for those the hero counted; a little longer after every failure)
        const leadOf = m => 0.6 + (seen.has(m.id) ? 0.4 : 0) + 0.25 * Math.min(fails, 3);
        // found men stay faintly outlined
        for (const m of MEN) if (seen.has(m.id)) {
          const n = G.actors.npcs.get(m.id);
          if (n) { const g = G.world.props.glow({ x: m.x, y: hAt(G, m.x, m.z) + 1.0, z: m.z }, { color: 0xffc64a, size: 2.2 }); g.set(0.35); d.own(g); }
        }
        // free descent from the crest to the foot
        await d.until(() => pl.pos.z >= foot.z - 1.5);
        prompt(G, 'c5_walk.prompt.pace');
        await d.until(() => pl.moving);                    // F03: the walk starts with the first step — the same "moving" the player uses
        d.onEnd(() => G.world.weather.setWind(240, 0.3));
        G.world.weather.setWind(240, 0.1);
        let w = null, lim = null;
        if (fails < 3) w = S.walk({ to: fire, radius: 4, speed: WALK_SPEED });
        else {                                             // the third failure: the walk is guided (no flinch) — and he is told so (C5-06)
          lim = d.own(pl.limit ? pl.limit('walk', { speed: WALK_SPEED, pace: WALK_SPEED, run: false, toward: fire }) : null);
          toast(G, 'c5_walk.toast.assist', 4.5);
        }
        const along = () => Math.hypot(pl.pos.x - foot.x, pl.pos.z - foot.z);
        // p2_opening: the cold open's frozen frame was taken here — reached and passed (a dip to grey and back, a heartbeat)
        d.spawn(async d2 => { if (along() > ECHO_ALONG) return; await d2.until(() => along() > ECHO_ALONG); await walkEcho(G, d2); });
        const watcher = d.spawn(async d2 => {
          if (along() <= 6) { await d2.until(() => along() > 6); d2.bark('c5_walk.bark.1'); }   // (a retry starts past it: RETRY_ALONG)
          prompt(G, null);
          await d2.until(() => along() > 12); d2.bark('c5_walk.bark.2');
          // shot 1 — 20 m, 3 m ahead-left of the hero
          await d2.until(() => along() > 20 - 1.5 * leadOf(MEN[0]));
          await fireShot(G, d2, L, MEN[0], () => nearHero(pl, 2.4, -2.1), leadOf(MEN[0]), w);          // 3 m ahead-left of him
          await d2.until(() => along() > 24); toast(G, 'c5_walk.toast.shot1', 3.6);
          await d2.until(() => along() > 30); d2.bark('c5_walk.bark.3');
          // shot 2 — 38 m, 0.6 m from his feet, with a shake
          await d2.until(() => along() > 38 - 1.5 * leadOf(MEN[1]));
          await fireShot(G, d2, L, MEN[1], () => nearHero(pl, 0.45, 0.4), leadOf(MEN[1]), w);           // 0.6 m from his feet
          await d2.until(() => along() > 39.8); toast(G, 'c5_walk.toast.shot2', 3.6);
          // the last 6 m: the men rise and nothing happens
          await d2.until(() => along() > 41.5);
          d2.bark('c5_walk.bark.4');
          for (const m of MEN) { const n = G.actors.npcs.get(m.id); if (n && !m.stand) n.play('idle'); if (n) n.actor.faceTo(pl.pos.x, pl.pos.z, 3); }
        });
        let ok = true;
        if (w) ok = await w.done; else await d.near(fire, 4);
        watcher.cancel(); prompt(G, null);
        // C5-06: the fail card says what he did (stopped / turned / froze at the shot)
        if (!ok) { if (S.fail) S.fail('c5_walk'); await d.failAndRestart(w && w.why ? 'c5_walk.fail.' + w.why : 'c5_walk.fail'); }
        pl.setScripted(true);                              // C5-03: he stops at the edge of the firelight (no walking into the fire)
        d.objectiveDone();
        for (const m of MEN) { const n = G.actors.npcs.get(m.id); if (n) { n.play('idle'); n.actor.faceTo(pl.pos.x, pl.pos.z, 3); } }
        void lim;
        await pause(G, d, 0.8);
      },
    },

    // ------------------------------------------------------------------------------------------------ 3
    {
      id: 'c5_words',
      bot: autoBot,
      enter(G, L, ctx) { stage(G, L, 'c5_words', ctx.resumed); },
      async run(G, L, d) {
        const fl = d.flags, pl = player(G), thamer = G.actors.npcs.get('thamer'), fire = fireP(L);
        const th = at(L, 'thamer');
        const A = () => shotCut(G, d, P3(G, -2.5, 240.6, 1.45), P3(G, 0.2, th.z, 0.95));       // past the flames onto Thamer (5 m: a seated man reads above the dialogue box)
        const B = () => shotCut(G, d, P3(G, 3.4, 242.9, 1.5), P3(G, 0.2, 238.3, 1.45));      // from the fire's side: Dhari's face
        // p1_flow C5-03: from the walk's end to the signal Dhari stands where every shot expects him (north of the fire) — the stick
        // no longer walks him into the flames or behind the Sheikh between the dialogue blocks (the cut hides the last half metre)
        lockAtFire(G);
        thamer.actor.faceTo(pl.pos.x, pl.pos.z, 3);
        // C5-09: shot A establishes the seated Sheikh for the narrator; from Dhari's greeting the dialogue camera films whoever
        // speaks, close over the other's shoulder (B stays on Dhari's face while he chooses)
        const talkCam = () => G.actors.cam.release({ duration: 0.7 });
        const open = fl.leftRifle ? 'c5_words.open.unarmed' : 'c5_words.open.armed';
        A(); talkFrom(G, d, open, 1);
        await d.talk(open);
        if (!fl.leftRifle) { layRifle(G, -1.3, 237.9); if (pl.equip) pl.equip(null); }
        // a rival keeps his manners: he leans in or back with each answer
        const lean = async (k) => {                         // k: +1 forward (toward the hero), −1 back
          const sx = thamer.pos.x, sz = thamer.pos.z, step = 0.45 * k;
          await d.tween(0.7, t => thamer.place(sx, sz - step * t * (1), yawOf(0, -1)));
          thamer.actor.faceTo(pl.pos.x, pl.pos.z, 4);
        };
        BOT.at = null; goal(d, 'c5_words.obj');               // (no walking target across the fire)
        let effect = d.flags.raid === 'spare' ? 1 : 0;     // phase 2: the فزعة's spared leader (+1) counts toward the verdict (from `raid`,
                                                           // not `haybah`: that keeps the last verdict, a ch5 replay would count it twice)
        // ---- exchange 1
        await d.talk('c5_words.r1.q');
        B();
        const r1 = await d.choice('c5_words.r1.ask', [
          { key: 'c5_words.r1.choice.a', value: 'a', confirm: true }, { key: 'c5_words.r1.choice.b', value: 'b', confirm: true }, { key: 'c5_words.r1.choice.c', value: 'c', confirm: true }]);
        effect += { a: 2, b: 1, c: -1 }[r1];
        talkCam(); await d.talk('c5_words.r1.' + r1);
        toast(G, 'c5_words.r1.' + r1 + '.circle', 4);
        await lean(r1 === 'c' ? 1 : r1 === 'a' ? -1 : 0);
        await pause(G, d, 1.0);
        // ---- exchange 2
        await d.talk('c5_words.r2.q');
        B();
        const r2 = await d.choice('c5_words.r2.ask', [
          { key: 'c5_words.r2.choice.a', value: 'a', confirm: true }, { key: 'c5_words.r2.choice.b', value: 'b', confirm: true }, { key: 'c5_words.r2.choice.c', value: 'c', confirm: true }]);
        effect += { a: -1, b: 2, c: 0 }[r2];
        d.flag('haybah', clamp(effect, 0, 4));
        talkCam(); await d.talk('c5_words.r2.' + r2);
        toast(G, 'c5_words.r2.' + r2 + '.circle', 4);
        await lean(r2 === 'a' ? 1 : r2 === 'b' ? -1 : 0);
        d.objectiveDone();
        await pause(G, d, 1.0);
        // ---- words are not enough: he rises and comes around the fire (C5-10: his own stand-up, on «قام الشيخ ثامر»)
        // p2_fix2 F7: the clip (6.2 s) plays ONCE and holds its last, standing frame however long the line stays up; he walks only
        // once the rise (hips up by 2.8 s of the clip) is done, however fast the line is tapped away
        let riseAt = -1;
        const offRise = G.events.on('dialogue:line', e => { if (e && e.id === 'c5_words.rise' && e.i === 1 && thamerModel === 'thamer') { thamer.play('standup', { loop: false }); riseAt = G.time.now; } });
        try { await d.talk('c5_words.rise'); } finally { if (offRise) offRise(); }
        if (riseAt >= 0) await pause(G, d, Math.max(0.05, THAMER_RISE - (G.time.now - riseAt)));   // the stand-up finishes before he walks
        thamer.play('idle');
        daggerTo(G, thamer, 'sheath');
        await walkTo(d, thamer, STARE_FROM, 1.5, pl.pos);
        G.actors.cam.release({ duration: 0.8 });
        void fire;
      },
    },

    // ------------------------------------------------------------------------------------------------ 4
    {
      id: 'c5_stare',
      bot: autoBot,
      enter(G, L, ctx) { stage(G, L, 'c5_stare', ctx.resumed); },
      async run(G, L, d) {
        const pl = player(G), S = G.sys.steady, thamer = G.actors.npcs.get('thamer'), hb = d.flags.haybah;
        music(G, null, 1.2);
        const secs = Math.max(5, 8 - 0.6 * hb);
        const look = () => thamer.actor.faceTo(pl.pos.x, pl.pos.z, 8);
        const reset = () => { thamer.place(STARE_FROM.x, STARE_FROM.z, yawTo(STARE_FROM, pl.pos)); daggerTo(G, thamer, 'sheath'); };
        const move = (d2, p, speed) => walkTo(d2, thamer, p, speed, pl.pos);
        lockAtFire(G);                                       // C5-03
        BOT.at = null; goal(d, 'c5_stare.obj');              // (the ring on his head is the target; no walking target across the fire)
        prompt(G, 'c5_stare.prompt.steady');
        const eye = headOf(G, d, thamer);
        const mv = [];
        const stage1 = () => mv.push(d.spawn(async d2 => { await move(d2, STARE_NEAR, 1.1); toast(G, 'c5_stare.toast.stage1', 3.6); }));
        const stage2 = () => mv.push(d.spawn(async d2 => { await move(d2, STARE_CLOSE, 0.8); daggerTo(G, thamer, 'hand', 0); toast(G, 'c5_stare.toast.stage2', 3.6); }));
        // the test window opens when the thumb is down: from then on a flinch fails the hold
        d.spawn(async d2 => {
          for (;;) {
            if (S.activeRequest && S.progress > 0.04) { prompt(G, null); if (!S.testing) S.tense(true); }
            await d2.wait(0.1);
          }
        });
        const fails = await steadyLadder(G, d, 'c5_stare', { target: eye, seconds: secs, labelKey: 'c5_stare.label.steady', breakOn: 'flinch', stages: [stage1, stage2] },
          { floor: 5, failKeys: ['c5_stare.fail.1', 'c5_stare.fail.2', 'c5_stare.fail.3'], onFail: async () => { S.tense(false); mv.forEach(m => m.cancel()); mv.length = 0; reset(); } });
        S.tense(false); prompt(G, null);
        if (fails >= 3) { await move(d, STARE_NEAR, 1.1); await move(d, STARE_CLOSE, 0.8); daggerTo(G, thamer, 'hand', 0); }   // the third failure auto-steadies
        // stage 3: when his words were poor, an inch of blade
        look();
        // the hold is won: a close side shot shows the two faces and his hand on the dagger (the hero would hide him from behind)
        shotCut(G, d, P3(G, 3.1, 238.7, 1.5), P3(G, 0.5, 238.7, 1.4));
        if (hb <= 1) { daggerTo(G, thamer, 'hand', 0.28); await pause(G, d, 0.5); toast(G, 'c5_stare.toast.stage3', 3.6); }
        d.objectiveDone();
        await pause(G, d, 1.8);
      },
    },

    // ------------------------------------------------------------------------------------------------ 5
    {
      id: 'c5_verdict',
      bot: autoBot,
      enter(G, L, ctx) { stage(G, L, 'c5_verdict', ctx.resumed); },
      async run(G, L, d) {
        const fl = d.flags, pl = player(G), thamer = G.actors.npcs.get('thamer'), cam = G.actors.cam;
        // Frame the two men at their actual meeting point, from Dhari's side with Thamer's face visible.
        const SIDE = () => shotCut(G, d, P3(G, -2.8, 238.0, 1.65), P3(G, 0.4, 238.25, 1.35));
        lockAtFire(G);                                       // C5-03
        SIDE();
        thamer.actor.faceTo(pl.pos.x, pl.pos.z, 4);
        const hb = fl.haybah;
        await d.talk(hb >= 3 ? 'c5_verdict.words.high' : hb === 2 ? 'c5_verdict.words.mid' : 'c5_verdict.words.low');
        cam.release({ duration: 0.6 });                        // the witness and replies use the existing speaker camera
        if (fl.gaveWater) {
          // جابر rides in from the dark on the Sheikh's own camel
          const start = at(L, 'crest', 5, 4), stop = { x: 3.6, z: 233.5 };
          const jc = camel(G, 'jcamel', start, 0, { tint: 0xb08a5a });
          const jab = cast(G, 'jaber', 'jaber', start, 0, { clip: 'sit' });
          jab.ride(jc);
          const ride = d.spawn(async d2 => { await jc.goTo(stop.x, stop.z, { speed: 4, stop: 1.2 }); });
          pace(G, 'surprise', 'c5_witness');                             // a rider out of the dark: the man he watered
          await d.talk('c5_verdict.gave');
          await ride.done;
          jab.unride(); free(jc.pose('kneel', { duration: 1 }));
          const jp = { x: -2.6, z: 239.6 };
          jab.place(jp.x, jp.z, yawTo(jp, fireP(L))); jab.play('idle');
          daggerTo(G, thamer, 'sheath');
          thamer.actor.faceTo(pl.pos.x, pl.pos.z, 4);
          await d.talk('c5_verdict.gave.oath');
        } else {
          daggerTo(G, thamer, 'sheath');
          await d.talk('c5_verdict.refused');
        }
        await d.talk('c5_verdict.signal');
        cam.release({ duration: 0.8 });
      },
    },

    // ------------------------------------------------------------------------------------------------ 6
    {
      id: 'c5_signal',
      bot: autoBot,
      enter(G, L, ctx) { stage(G, L, 'c5_signal', ctx.resumed); if (pileH) pileH.setLit(false); },
      async run(G, L, d) {
        const fl = d.flags, pl = player(G), fire = at(L, 'fire', 0, -1.4), pile = at(L, 'pile'), cam = G.actors.cam, W = G.world;
        // ---- take a brand from ثامر's fire
        g5(d, 'c5_signal.obj', fire);
        await use(G, d, { id: 'brand', at: fire, radius: 3.4, label: 'c5_signal.label.take', hold: 0.8, once: true, height: 1.0 });
        if (pl.equip) pl.equip('torch', { lit: true });
        d.objectiveDone();
        // ---- carry it ≤ 60 m up the ridge (running allowed; nothing fails)
        g5(d, 'c5_signal.obj', pile);
        await d.near(pile, 9);
        g5(d, 'c5_signal.light.obj', pile);
        prompt(G, 'c5_signal.prompt.light');
        await use(G, d, { id: 'light', at: pile, radius: 3.6, label: 'c5_signal.label.light', hold: 1.5, once: true, height: 1.2 });
        prompt(G, null); d.objectiveDone();
        pileH.setLit(true); if (pileH.setBeacon) pileH.setBeacon(520);
        pace(G, 'surprise', 'c5_beacon');                                  // the pile catches and the beacon stands up into the night
        const bigGlow = W.props.glow({ x: pile.x, y: hAt(G, pile.x, pile.z) + 12, z: pile.z }, { color: 0xffa648, size: 14 }); bigGlow.set(0.25);
        d.own(bigGlow);
        music(G, 'music_haya', 3);
        d.bark('c5_signal.bark.1');
        await pause(G, d, 2.4);                                            // p2_pacing: tightened (was 3.2)
        // ---- cinematic: the halted caravan sees the fire; dawn; the descent; the trough
        const camp = { x: 76, z: -26 };            // the halted caravan on a high plateau with a clear line to the ridge fire (firelight on the haze)
        const crew = { mani: { x: camp.x + 0.2, z: camp.z + 2.2 }, misfer: { x: camp.x - 2.8, z: camp.z + 1.4 }, moudi: { x: camp.x + 2.6, z: camp.z + 0.8 }, fuhaid: { x: camp.x + 4.4, z: camp.z + 1.9 } };
        for (const id of Object.keys(crew)) cast(G, id, id, crew[id], 0, { clip: 'idle' });
        camel(G, 'hwar', { x: camp.x + 6.4, z: camp.z + 2.6 }, 0.2, { scale: 0.55 });
        camel(G, 'p1', { x: camp.x - 8, z: camp.z + 5 }, 0.1, { tint: 0xc9a877 }); camel(G, 'p2', { x: camp.x + 9, z: camp.z + 6.5 }, -0.2, { tint: 0xb08a5a }); camel(G, 'p3', { x: camp.x - 5.5, z: camp.z + 9 }, 0.3, { tint: 0x9c7748 });
        if (!fl.gaveWater) cast(G, 'jaber', 'jaber', { x: camp.x - 5.2, z: camp.z + 2.6 }, 0.2, { clip: 'sit' });
        const camPos = P3(G, camp.x + 0.6, camp.z - 8.5, 1.5);
        const farLook = [pile.x, camPos[1] + 31, pile.z];
        d.onEnd(() => cam.release({ duration: 0.8 }));
        await d.cine([
          { pos: P3(G, pile.x + 6, pile.z - 7, 3.2), look: P3(G, pile.x, pile.z, 2.6), dur: 2.2, cut: true },
          { pos: P3(G, pile.x + 18, pile.z - 40, 15), look: P3(G, pile.x, pile.z, 3), dur: 4.2 },
        ]);
        bigGlow.set(0.9);
        await d.cine([{ pos: camPos, look: farLook, dur: 0.1, cut: true }]);
        const far = d.card('c5_far', { seconds: 3.6 });
        await far;
        // C5-23: the fire has been shown — each speaker of the halted caravan gets his face (occlusion-tested), not a silhouette under the panel
        const faceOn = e => { const n = e && e.id === 'c5_signal.far' && G.actors.npcs.get(e.who), f = n && cam.faceShot(n.actor, { px: 30, ny: 0.22 }); if (f) cam.cut(f.pos, f.look, f.fov); };
        const offFar = G.events.on('dialogue:line', faceOn);
        try { await d.talk('c5_signal.far'); } finally { if (offFar) offFar(); }
        // time-lapse to dawn; they rise and walk down to the well
        const dawn = W.sky.setPreset('predawn', { duration: G.state.fastText ? 0.05 : 7 });
        const well = at(L, 'well');
        const down = d.spawn(async d2 => {
          const cx = at(L, 'crest');
          const arrive = [['mani', { x: 3.6, z: 251.4 }, -1], ['misfer', { x: 9.6, z: 250.2 }, 3], ['moudi', { x: 11.4, z: 252.6 }, -3.5], ['fuhaid', { x: 6.6, z: 257.6 }, 6]];
          arrive.forEach(([id, p, dx], i) => { const n = G.actors.npcs.get(id); n.place(cx.x + dx, cx.z - 6 - i * 3, 0); free(n.goTo(p.x, p.z, { speed: 1.9, stop: 0.6 })); });
          const camels = [['hwar', { x: 9.5, z: 258.5 }], ['p1', { x: 13.5, z: 255.5 }], ['p2', { x: 15.5, z: 252 }], ['p3', { x: 12, z: 260.5 }]];
          camels.forEach(([id, p], i) => { const c = G.actors.camels.get(id); c.place(cx.x - 8 + i * 5, cx.z - 14 - i * 4, 0); free(c.goTo(p.x, p.z, { speed: 2.4, stop: 1 })); });
          const j = G.actors.npcs.get('jaber');
          if (j && !fl.gaveWater) { j.place(cx.x, cx.z - 22, 0); j.play('idle'); free(j.goTo(-4.5, 249, { speed: 1.9, stop: 0.6 })); }
          await d2.wait(1);
        });
        const dcard = free(d.card('c5_dawn', { seconds: 4.2 }));       // (free: an abort during the cine below must not leave it unhandled)
        await d.cine([
          { pos: P3(G, -26, 150, 5.5), look: P3(G, 0, 190, 3), dur: 3, cut: true },
          { pos: P3(G, -24, 181, 5.5), look: P3(G, 0, 232, 1), dur: 3 },          // over the crest (a straight line from the plain to the basin would run through the ridge)
          { pos: P3(G, -22, 212, 3.4), look: P3(G, 0, 236, 2), dur: 3.5 },
        ]);
        await dcard; await dawn;
        Promise.resolve(W.sky.setPreset('dawn', { duration: G.state.fastText ? 0.05 : 4 })).catch(() => {});
        down.cancel();
        // everyone is at the trough
        staffGiven = false; people(G, L, 6, fl);
        await d.cine([{ pos: P3(G, 1.5, 243.5, 2.3), look: P3(G, 7, 253.5, 1.5), dur: 0.1, cut: true }, { pos: P3(G, 3, 242.5, 2.4), look: P3(G, 8, 254, 1.5), dur: 3 }]);
        talkFrom(G, d, 'c5_signal.drink', 0);              // P1-01: after the wide arrival, each speaker at the trough is framed (Dhari is still up on the ridge)
        await d.talk('c5_signal.drink');
        // the two old men meet after eight years
        const th = G.actors.npcs.get('thamer'), mani = G.actors.npcs.get('mani');
        th.place(3.8, 246.8, yawTo({ x: 3.8, z: 246.8 }, { x: 5.6, z: 249 })); mani.place(5.8, 249.2, yawTo({ x: 5.8, z: 249.2 }, { x: 3.8, z: 246.8 })); mani.lookAtPlayer(false); th.lookAtPlayer(false);
        await d.cine([{ pos: P3(G, 8.6, 245.2, 1.7), look: P3(G, 4.8, 248, 1.5), dur: 0.1, cut: true }]);
        if (fl.gaveWater) await d.talk('c5_signal.gave');
        else {
          // P1-01: جابر's testimony is filmed on him (the dialogue camera); the two old men take their two-shot back for their answer
          const meet = e => { if (!e || e.id !== 'c5_signal.refused') return; if (e.i === 0) cam.release({ duration: 0.6 }); else if (e.i === 4) cam.cut(P3(G, 8.6, 245.2, 1.7), P3(G, 4.8, 248, 1.5)); };
          const offMeet = G.events.on('dialogue:line', meet);
          try { await d.talk('c5_signal.refused'); } finally { if (offMeet) offMeet(); }
          await d.talk('c5_signal.refused.sulh');
        }
        // the hero goes to the well
        pl.teleport(WELL_FRONT.x, WELL_FRONT.z, 0);
        cam.release({ duration: 1 });
        if (cam.snap) cam.snap();
      },
    },

    // ------------------------------------------------------------------------------------------------ 7
    {
      id: 'c5_staff',
      bot: autoBot,
      enter(G, L, ctx) { if (ctx.resumed) staffGiven = false; stage(G, L, 'c5_staff', ctx.resumed); },
      async run(G, L, d) {
        const fl = d.flags, pl = player(G), mani = G.actors.npcs.get('mani'), well = at(L, 'well'), W = G.world, cam = G.actors.cam;
        cam.frame(well);
        // ---- the same hold as the first morning — and this time it brings up water
        g5(d, 'c5_staff.obj', well);
        await use(G, d, { id: 'pull', at: well, radius: 3.6, label: 'c5_staff.label.pull', hold: 1.5, once: true, height: 1.2 });
        d.objectiveDone();
        pl.setScripted(true);                                // C5-03: he stays at the rope through the pause and the talks
        pl.yaw = yawOf(well.x - pl.pos.x, well.z - pl.pos.z);   // P1-17 / و٤: he turns to the rope under the cut (the camera after it stands on the open side)
        if (pl.actor) pl.actor.play('pull');
        G.audio.sfx('sfx_pulley');
        await cam.cine(cam.pullShot(well, { dur: 1.2 }));   // P1-17 / و٤: the pull side on (hands, rope, the well mouth), then the dialogue camera
        G.audio.sfx('sfx_water', { at: well });
        pace(G, 'discovery', 'c5_water');                                  // the bucket comes up full — the first water since the dying well
        cam.release({ duration: 0.8 });
        await d.talk('c5_staff.water');
        if (pl.actor) pl.actor.play('idle');
        // the old man and the boy over the well: from the north so both are in the upper half (the dialogue box covers the lower)
        shotCut(G, d, P3(G, 5.3, 246.4, 1.8), P3(G, 5.2, 252.4, 1.0));
        talkFrom(G, d, 'c5_staff.truth', 2);                 // P1-01: the others answer him — the dialogue camera films each of them
        await d.talk('c5_staff.truth');
        await d.talk('c5_staff.staff');
        staffGiven = true;
        giveStaff(G, mani, false); if (pl.equip) pl.equip('staff');
        if (fl.ration === 'child') await d.talk('c5_staff.ration.child'); else if (fl.ration === 'elder') await d.talk('c5_staff.ration.elder');
        await d.talk('c5_staff.haybah');
        await d.talk(fl.gaveWater ? 'c5_staff.gave' : 'c5_staff.refused');
        // ---- thunder from the south; the first drops
        G.audio.sfx('sfx_thunder'); cam.shake(0.12, 1.2); pace(G, 'surprise', 'c5_thunder');
        W.weather.rain(0.5, { duration: G.state.fastText ? 0.05 : 10 });
        Promise.resolve(W.sky.setPreset('sunrise_rain', { duration: G.state.fastText ? 0.05 : 8 })).catch(() => {});
        await d.talk('c5_staff.rain');
        await d.talk('c5_staff.last');
        // ---- the camera rises over the well, the rain, and the two clans at one trough
        // C5-13: the last image — a tap never skips the crane; the cinematic (no HUD, letterbox, the crane's end frame) holds through
        // both cards and into c5_end's fade (no release back to the follow camera); a tap only advances a card
        const cards = free((async () => { await pause(G, d, 2.5); await d.card('c5_rain', { seconds: 4.5 }); await d.card('epilogue', { seconds: 5 }); })());
        await d.cine([
          { pos: P3(G, well.x - 5, well.z - 9, 3.2), look: P3(G, well.x, well.z, 1.6), dur: 0.1, cut: true },
          craneEnd(G, well, 11, false),
        ], { hold: cards });
      },
    },

    // ------------------------------------------------------------------------------------------------ 8
    {
      id: 'c5_end',
      bot: autoBot,
      enter(G, L, ctx) { stage(G, L, 'c5_end', ctx.resumed); },
      async run(G, L, d) {
        // C5-13: fade out on the crane's last frame, still in the cinematic (a resumed c5_end cuts to that frame)
        const out = free((async () => { await d.fade(true, 2.2); await pause(G, d, 0.6); })());
        await d.cine([craneEnd(G, at(L, 'well'), 0.1, true)], { hold: out });
      },
    },
  ],
};
