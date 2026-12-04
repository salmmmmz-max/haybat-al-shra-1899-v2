/**
 * Chapter 6 (story position 0) — the cold open «الافتتاحية» (docs/EXCITEMENT.md §1 row 0 · brief P2-OPENING Part A).
 * L3 at night, the crest above ربع ثامر's camp — the same place as c5_walk. ONE beat, ≤ 90 s, no teaching, cannot fail:
 *   black · wind · a heartbeat · the place card → fade in low behind Dhari on the crest; the six men rise and aim up the slope →
 *   one prompt (walk) at a locked pace: stopping only waits → two shots kick sand by him → «وقّف!» at 30 m (or 35 s) → FREEZE FRAME
 *   (G.time.scale = 0: the world stops; the colour drains through G.shade.uFirasa) → the title «هيبة الصحراء» over the still →
 *   black → «قبل ثلاث ليالٍ…» → chapter 1 (the director's normal hand-over; ch1's files were fetched in the background meanwhile).
 * Skip: from 3 s, a tap (or the skip key) during the opening shots — the «تجاوز» chip — goes straight to the title. Not during the
 * walk: there the screen is the stick, and Space is also «interact» on a keyboard.
 * The men, their rifles and the shots are ch5's (walk-lib.js). Text: story.ar.js keys c0_*.
 */
import STRINGS from '../content/story/c0.ar.js';   // p5_smooth S4: this chapter's lines and text ride in its chunk
import * as THREE from 'three';
import { LEVELS } from './levels.js';
import { at, yawTo, cast, camel, prompt, hud, music, pause } from './kit.js';
import { MEN, WALK_SPEED, hAt, nearHero, rifleman, fireShot } from './walk-lib.js';
import { lerp } from '../core/math.js';

const START = { x: 0, z: 180.2 };      // on the crest, facing south down to the fire (yaw 0 faces +Z)
const STOP_AT = 30, STOP_T = 35;       // «وقّف!»: 30 m down the slope, or 35 s after control
const SHOTS = [{ m: 0, along: 6, t: 6, ahead: 2.4, right: -2.1 }, { m: 1, along: 15, t: 15, ahead: 0.6, right: 0.5 }];
const P3 = (G, x, z, h) => [x, hAt(G, x, z) + h, z];

const FREEZE_GREY = 1.35, DRAIN = 1.1, TITLE = 3.8, BLACK = 0.9;
/**
 * The freeze frame (brief: time scale 0 on the world). G.time.scale = 0 stops every scope, actor, flame and grain of dust; this
 * system runs while the world is paused and plays the frozen moment on the paused clock: the colour drains through G.shade.uFirasa
 * (raised past the eye's own 35 % until the night is almost grey, DRAIN s), the title «هيبة الصحراء» over the still (TITLE s, a tap
 * skips it after 0.8 s), black (BLACK s) — then the clock runs again. Added once per game at level setup (main.js does the same
 * for the title backdrop). The pause menu holds it (nothing advances while it is open) and closing the menu keeps the world at
 * scale 0 while the freeze is on.
 */
const freezer = {
  runWhenPaused: true, on: false, done: false, k: 0, ph: 0, t1: 0, G: null,
  start(G) { Object.assign(this, { on: true, done: false, k: 0, ph: 0 }); G.time.scale = 0; },
  stop(G) { if (!this.on) return; this.on = false; G.time.scale = 1; G.ui.cards.hide(); G.input.unlock('card'); },
  update(dt) {
    if (!this.on) return;
    const G = this.G;
    if (G.ui.menus && G.ui.menus.pauseOpen) return;                   // the pause menu holds the still (and its clock) where it is
    this.k += dt;
    G.shade.uFirasa.value = FREEZE_GREY * Math.min(1, this.k / DRAIN);   // held: firasa.update does not run while paused
    if (this.ph === 0 && this.k >= DRAIN + 0.2) {
      this.ph = 1; this.t1 = this.k; state.phase = 'title';
      G.input.lock('card'); G.ui.cards.show(G.story.cards.c0_title); G.events.emit('card:show', { id: 'c0_title' });
    } else if (this.ph === 1) {
      const t = this.k - this.t1;
      if (t >= TITLE || (t > 0.8 && G.input.pressed('skip'))) { this.ph = 2; this.t1 = this.k; G.ui.cards.hide(); G.input.unlock('card'); }
    } else if (this.ph === 2) {
      const a = Math.min(1, (this.k - this.t1) / BLACK); G.ui.cards.setFade(a);
      if (a >= 1) { this.on = false; this.done = true; G.time.scale = 1; }
    }
  },
};

/**
 * The rifles on him: the clip's aim is level and he is 10 m up the slope, so each aiming man's rifle (+Y = the barrel, in his right
 * hand) is turned onto Dhari's chest every frame — and a cold glint rides its muzzle (moonlight on the barrel: from the crest the
 * six rifles read as six points of light trained on him). The glints are made once per actor when the men are cast (stage).
 */
const _rp = new THREE.Vector3(), _rd = new THREE.Vector3(), _rq = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
function aimRifle(n, tx, ty, tz) {
  const r = n.actor.userData && n.actor.userData.rifle; if (!r || !r.parent) return;
  r.getWorldPosition(_rp); _rd.set(tx - _rp.x, ty - _rp.y, tz - _rp.z).normalize();
  _rq.setFromUnitVectors(_Y, _rd); r.parent.getWorldQuaternion(_pq); r.quaternion.copy(_pq.invert().multiply(_rq));
  n.actor.supportRifle(r, .24, Math.min(1, n.actor.clipTime / .35));
}
/** turns every aiming rifle onto him AFTER the men's animation has posed their hands this tick (npcs: order 30) — from a beat task the
 *  hand would move after the rifle was set and the barrel would trail the clip by a frame (level-lifetime, added once at setup) */
const aimer = {
  on: false, G: null,
  update() {
    if (!this.on) return;
    const G = this.G, pl = G.actors.player;
    for (const m of MEN) { const n = G.actors.npcs.get(m.id); if (n && n.actor.clip === 'aim') aimRifle(n, pl.pos.x, pl.pos.y + 1.3, pl.pos.z); }
  },
};
function glintOf(G, n) {
  const a = n.actor, r = a.userData && a.userData.rifle; if (!r) return null;
  if (!a.userData.glint) { const o = new THREE.Object3D(); o.position.y = 0.88; r.add(o); a.userData.glint = G.world.props.glow(o, { color: 0xf4f7ff, size: 1.05, pulse: true }); }
  return a.userData.glint;
}
/** the camera behind rf1's rifle butt, a hand above the barrel: down his barrel at the man on the crest — on the line from his grip
 *  to Dhari's chest (where `aimer` points the barrel), so the camera never swings with the clip's raise */
const _bc = [0, 0, 0], _gp = new THREE.Vector3(), _gd = new THREE.Vector3();
function barrelCam(G, n, back = 0.46, up = 0.075) {
  const r = n && n.actor.userData && n.actor.userData.rifle; if (!r) return null;
  const pl = G.actors.player;
  r.getWorldPosition(_gp); _gd.set(pl.pos.x - _gp.x, pl.pos.y + 1.3 - _gp.y, pl.pos.z - _gp.z).normalize();
  _bc[0] = _gp.x - _gd.x * back; _bc[1] = _gp.y - _gd.y * back + up; _bc[2] = _gp.z - _gd.z * back;
  return _bc;
}

/** the beat's live state (tests read it: __hs.G.sys.director.current.beatDef.state) */
const state = { phase: '', skipped: false, shots: 0, stopAt: null, along: 0, freezeAt: null };

function stage(G, L, resumed) {
  const W = G.world, pl = G.actors.player, cam = G.actors.cam, fire = at(L, 'fire');
  W.sky.setPreset('night', { duration: 0 });
  W.weather.setWind(240, 0.2); W.weather.storm(0, { duration: 0 }); W.weather.rain(0, { duration: 0 });
  if (L.fires.well) L.fires.well.setLit(true);
  hud(G, { eye: false, water: false, strip: false });
  G.sys.firasa.setAllowed(false);
  prompt(G, null);
  if (pl.equip) pl.equip(null);                                     // he comes down unarmed
  // الوضحا kneels on the crest behind him (as she does in c5)
  const w = camel(G, 'wadha', at(L, 'crest', -2.8, -1.4), 1.0);
  if (w.pose) { const r = w.pose('kneel', { duration: 0.01 }); if (r && r.catch) r.catch(() => {}); }
  // the camp: two sentries standing, four men at the fire; ثامر sits by it (his own model — P2-PACING T-08)
  MEN.forEach((m, i) => { const n = rifleman(G, i, { x: m.x, z: m.z }, m.stand ? { x: 0, z: 200 } : fire, m.stand ? 'idle' : 'sit'); const g = glintOf(G, n); if (g) g.set(0); });
  const th = at(L, 'thamer');
  cast(G, 'thamer', 'thamer', th, yawTo(th, { x: 0, z: 200 }), { clip: 'sit' });
  if (resumed) { pl.teleport(START.x, START.z, 0); cam.yaw = 0; cam.pitch = 0.1; if (cam.snap) cam.snap(); }
}

async function run(G, L, d) {
  const pl = G.actors.player, cam = G.actors.cam, fire = at(L, 'fire'), fast = !!G.state.fastText;
  const N = id => G.actors.npcs.get(id);
  Object.assign(state, { phase: 'black', skipped: false, shots: 0, stopAt: null, along: 0, freezeAt: null });
  const t0 = G.time.now;
  // ---- black, wind, a heartbeat; the place card
  await d.fade(true, 0);
  G.audio.heartbeat(64, 0.6);                              // P6: one beat sample at 64 bpm (was a looped 3 s file with a gap)
  d.onEnd(() => G.audio.heartbeat(0));
  d.onEnd(() => { cam.setDistance(null); cam.setFov(null, 0.3); });
  // from 3 s, a skip during the opening shots (a tap anywhere — the chip says so — or the skip key) goes straight to the title
  d.spawn(async d2 => {
    await d2.wait(3);
    if (state.phase === 'black' || state.phase === 'open') prompt(G, 'c0_walk.label.skip');
    await d2.until(() => (G.input.pressed('skip') && G.state.mode !== 'play' && state.phase === 'open') || state.phase !== 'black' && state.phase !== 'open');
    if (state.phase === 'open') state.skipped = true;
  });
  await d.wait(fast ? 0.01 : 0.8);                                   // a breath of black: the wind and the heart only
  await d.card('intro', { seconds: 2.2 });                          // «الربع الخالي — صيف ١٨٩٩م» over black
  // ---- fade in low behind Dhari on the crest; the fires below; a sentry raises his rifle; over his shoulder, up the slope at
  //      the man on the crest; back behind Dhari as the six train their rifles on him
  state.phase = 'open';
  music(G, 'music_coldopen', 2.5);
  d.fade(false, 1.6);
  const ME = [0, 0, 0], hx = pl.pos.x, hz = pl.pos.z, me = () => { ME[0] = pl.pos.x; ME[1] = pl.pos.y + 1.5; ME[2] = pl.pos.z; return ME; };   // (reused per frame)
  const rf1 = MEN[0], toHero = Math.atan2(hx - rf1.x, hz - rf1.z), fx = Math.sin(toHero), fz = Math.cos(toHero);
  /** a point near rf1: `ahead` m toward the hero, `side` m to rf1's right, `up` m above his feet */
  const nearMan = (ahead, side, up) => [rf1.x + fx * ahead - fz * side, hAt(G, rf1.x, rf1.z) + up, rf1.z + fz * ahead + fx * side];
  const SHOT1 = 3.6;
  // every aiming rifle stays on his chest (cine and walk alike; the freeze stops it with the world: `aimer` is not runWhenPaused)
  aimer.on = true; d.onEnd(() => { aimer.on = false; });
  d.spawn(async d2 => {                                              // they rise in turn and train their rifles on him
    await d2.wait(fast ? 0.05 : SHOT1 + 0.35);
    const order = [0, 1, 5, 2, 4, 3];
    for (const i of order) {
      const n = N(MEN[i].id); if (n) { n.play('aim', { fade: 0.35 }); n.actor.faceTo(pl.pos.x, pl.pos.z, 6); const g = glintOf(G, n); if (g) g.set(0.9); }
      G.events.emit('pace', { kind: 'danger', id: 'c0_aim' + i });     // the first aimed rifle (O-01 measures it)
      await d2.wait(fast ? 0.01 : i === 0 ? 1.1 : 0.32);
    }
  });
  if (!state.skipped) {
    await d.cine([
      { pos: P3(G, hx + 1.3, hz - 4.5, 1.1), look: P3(G, hx - 1.0, 236, 0.5), dur: 0.02, cut: true, fov: 44 },
      { pos: P3(G, hx + 1.15, hz - 3.9, 1.05), look: P3(G, hx - 0.9, 236, 0.5), dur: SHOT1, fov: 42 },   // low behind him: the fires below
      { pos: nearMan(2.5, -1.3, 1.55), look: nearMan(0, 0, 1.45), dur: 0.02, cut: true, fov: 40 },      // a sentry raises his rifle
      { pos: nearMan(2.3, -1.15, 1.5), look: nearMan(0, 0, 1.5), dur: 2.4 },
      { pos: () => barrelCam(G, N(rf1.id)) || nearMan(-0.8, 0.55, 1.78), look: me, dur: 0.02, cut: true, fov: 12 },   // down his barrel:
      { pos: () => barrelCam(G, N(rf1.id), 0.5, 0.07) || nearMan(-0.7, 0.52, 1.8), look: me, dur: 2.8, fov: 10, cut: true },   // the man on the
      // crest (cut: the camera rides the live point every frame — the clip is still raising the rifle — instead of easing after it)
      { pos: P3(G, hx + 0.75, hz - 3.9, 2.3), look: P3(G, 0, 228, 0.6), dur: 0.02, cut: true, fov: 42 },  // back behind him: six rifles
      { pos: P3(G, hx + 0.65, hz - 3.5, 2.2), look: P3(G, 0, 228, 0.6), dur: 2.3, fov: 46 },              // (six glints) — widening into play
    ]);
  }
  // ---- the walk: one prompt, a locked pace, no flinch (stopping only waits)
  let tCtl = G.time.now;
  const along = () => Math.hypot(pl.pos.x - START.x, pl.pos.z - START.z);
  if (!state.skipped) {
    state.phase = 'walk';
    cam.yaw = 0; cam.pitch = 0.1;
    cam.release({ duration: 0.8 });
    prompt(G, 'c0_walk.prompt.walk');
    d.objective('c0_walk.obj', { at: fire, hints: [], mark: 'never' });        // (no hints: the prompt is the only teaching)
    d.own(pl.limit('walk', { speed: WALK_SPEED, pace: WALK_SPEED, run: false, toward: fire }));
    tCtl = G.time.now;
    // the men keep their aim on him
    d.task(() => { for (const m of MEN) { const n = N(m.id); if (n) n.actor.faceTo(pl.pos.x, pl.pos.z, 4); } return undefined; });
    // the camera creeps in as he goes down; the heart beats harder
    d.task(() => { const k = Math.min(1, along() / STOP_AT); cam.setDistance(lerp(3.7, 2.7, k)); if (state.phase === 'walk') G.audio.heartbeat(64 + 16 * k, 0.6 + 0.4 * k); return undefined; });   // P6: faster and louder until «وقّف!» (two numbers: no allocation)
    cam.setFov(47, 24);
    // a gentle prompt again after 6 s standing still
    d.spawn(async d2 => {
      await d2.until(() => pl.moving); prompt(G, null);
      for (;;) {
        await d2.until(() => !pl.moving); const s = G.time.now;
        await d2.until(() => pl.moving || G.time.now - s > 6);
        if (!pl.moving) { prompt(G, 'c0_walk.prompt.walk'); await d2.until(() => pl.moving); prompt(G, null); }
      }
    });
    // two shots kick sand by him (6 m or 6 s, 15 m or 15 s) — the musket and the ball's whistle
    const shots = d.spawn(async d2 => {
      for (const s of SHOTS) {
        await d2.until(() => along() >= s.along || G.time.now - tCtl >= s.t);
        await fireShot(G, d2, L, MEN[s.m], () => nearHero(pl, s.ahead, s.right), 0.6, null, { sound: 'sfx_musket', whiz: true, hold: true });
        state.shots++;
        G.events.emit('pace', { kind: 'danger', id: 'c0_shot' + state.shots });
      }
    });
    await d.until(() => state.skipped || along() >= STOP_AT || G.time.now - tCtl >= STOP_T);
    state.along = along();
    shots.cancel();
  }
  prompt(G, null); G.sys.objectives.clear();
  // ---- «وقّف!» — the man nearest the fire — and the world stops
  state.phase = 'stop'; state.stopAt = G.time.now - t0;
  if (!state.skipped) {
    d.bark('c0_walk.bark.stop', 2.4);
    G.events.emit('pace', { kind: 'surprise', id: 'c0_stop' });
    const s = N(MEN[5].id); if (s) s.actor.faceTo(pl.pos.x, pl.pos.z, 12);
    await pause(G, d, 0.45);
  }
  music(G, null, 0.12); G.audio.heartbeat(0);
  pl.setScripted(true);
  if (pl.pose) pl.pose(state.skipped ? 'idle' : 'walk', { speed: 0, fade: 0 });
  for (const m of MEN) { const n = N(m.id); if (n) n.play(n.actor.clip === 'sit' ? 'sit' : 'aim', { speed: 0, fade: 0.05 }); }
  { const th = N('thamer'); if (th) th.play('sit', { speed: 0, fade: 0 }); }
  { const w = G.actors.camels.get('wadha'); if (w && w.freeze) w.freeze(true); }
  G.world.weather.setWind(240, 0);
  // hold the camera exactly where it is (cine mode: no HUD, the letterbox closes on the still)
  const cp = G.camera.position, look = [cp.x, cp.y, cp.z], dir = [0, 0, 0];
  { const v = G.camera.getWorldDirection(G.camera.position.clone()); dir[0] = cp.x + v.x * 10; dir[1] = cp.y + v.y * 10; dir[2] = cp.z + v.z * 10; }
  const cineHold = d.cine([{ pos: look, look: dir, dur: 0.02, cut: true }], { hold: new Promise(() => {}) });
  if (cineHold && cineHold.catch) cineHold.catch(() => {});
  // ---- FREEZE: the paused clock plays the still, the title over it and the black (see `freezer`)
  state.freezeAt = G.time.now - t0;
  G.audio.thump(0.9);
  d.onEnd(() => freezer.stop(G));
  if (fast) { state.phase = 'title'; G.shade.uFirasa.value = FREEZE_GREY; await d.card('c0_title', { seconds: TITLE }); }
  else { freezer.start(G); await d.until(() => freezer.done); }
  await d.fade(true, 0);                                             // (the director's fade level follows the freezer's black)
  state.phase = 'before';
  await d.card('c0_before', { seconds: 2.8 });
  state.phase = 'done';
}

export default {
  strings: STRINGS,                          // p5_smooth S4: merged into STORY by chapters/index.js loadChapter
  id: 'ch0', index: 6, assets: 'coldopen', level: LEVELS.haya, sky: 'night', lst: undefined,
  heroes: { camels: ['wadha'] },             // P6-ANIMALS: the level's skinned animals (director, at load)
  survival: { thirst: 100, sips: 0, drain: false },
  setup(G, L) {
    // «fires below»: a second, smaller fire by the tent (L3's level fire burns at the Sheikh's place)
    const w = at(L, 'well');
    G.world.props.fire(w.x - 20, w.z + 8, { size: 0.7, lit: true, logs: true });
    freezer.G = G; aimer.G = G; aimer.on = false;
    if (!G.loop.systems.some(s => s.sys === freezer)) {
      G.loop.add(freezer, 97);
      G.events.on('pause', e => { if (freezer.on && e && !e.paused) G.time.scale = 0; });   // closing the pause menu must not run the frozen world
    }
    if (!G.loop.systems.some(s => s.sys === aimer)) G.loop.add(aimer, 31);       // after the npcs' animation (30)
  },
  beats: [{
    id: 'c0_walk', startBlack: true, state,
    enter(G, L, ctx) { stage(G, L, ctx.resumed); },
    run,
    /** test bot: walk down toward the fire like a player holding the stick forward (no warps) */
    bot(G, bot) { if (G.state.mode !== 'play') return false; bot.steer({ x: 0, z: 242 }, 0.8); return true; },
  }],
};
