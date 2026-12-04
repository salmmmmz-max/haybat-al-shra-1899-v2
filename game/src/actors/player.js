/**
 * Player controller (Dhari). On foot / mounted / scripted / down. Numbers: DESIGN §4 (p4_move: walk 2.0, run 6.0 with the
 * 0.80 / 0.62 run gate; camel walk 2.4 / pace 7.0 / gallop 10.0, steer 75 / 60 / 45°/s; turn 540°/s). Contract: ARCHITECTURE §5
 * player.js, SPEC people/player.js.
 * p4_move: SPEEDS (export) · running · rideGait ('stand'|'walk'|'pace'|'gallop') · gallopHold · windRush (0..1, audio hook) ·
 *   the on-foot stick is read against cam.moveYaw (M1-01) · input.cruise (touch lock, M1-08) keeps the riding gait it was set at ·
 *   each step's distance is the exact integral of the exponential speed approach (T10) · A/B flags in ./ab.js (docs/AB-TESTS.md).
 *
 *   spawn(x,z,yaw) teleport(x,z,yaw) push(vx,vz) limit(tag,{speed,speedMul,run}) → {remove()} mount(camel) dismount()
 *   knockdown(s,{slide}) equip(item|null,{lit}) swing() setScripted(on) moveTo(x,z,{speed,stop}) trail.behind(d,out)
 *   fence(x,z,r) → {remove()}   soft edge (camp at night): outward steps beyond r are resisted, the overshoot eases back
 *   moving       true while the stick drives the hero (|stick| > MOVE_STICK) — the ONE definition of "moving" (steady.walk, ch5)
 *   limit(tag,{pace})            pace (m/s): any stick that moves the hero moves him at exactly this speed (c5_walk)
 *   limit(tag,{toward})          p1_flow C5-07: on foot the stick only sets the pace — he keeps to the line toward that point whatever
 *                                the camera does (a stick pulled back more than TOWARD_BACK away from it still turns him)
 *   groundSpeed                  the speed actually reached after the colliders (survival drains by it, C2-04)
 *   A kneeling camel never moves under the rider's stick (p1_flow أ٤ / C4-09).
 * Operations (mount / dismount) own a token: a beat end cancels the running one cleanly (onBeatEnd), and a stale
 * cancellation never touches a newer operation. The swing is time-gated (SWING_RECOVER), never tied to the clip's end.
 * p2_combat:
 *   player.combat = hook | null   while a hook is set and the hero is on foot, hook.update(dt) runs instead of the stick logic
 *                                 (G.sys.combat owns him in a fight: it moves him with drive() and animates his actor)
 *   drive(vx, vz, yaw, dt)        move by (vx, vz) m/s this tick with the usual colliders, fences, bounds, steps and trail
 *   lockSwing(s)                  a whiff (wolves.js): no swing for s seconds, presses meanwhile are dropped (not buffered)
 *   equip('sword'|'jambiya'|'rifle', { hand })   the real models (G.assets) in the palm grip; the rifle is slung on the back
 *                                 unless hand: true (aim); a missing model falls back to a small procedural stand-in
 *   itemObject                    the Object3D of the held item (combat fits the rifle between both hands)
 *   rise(after = 0)               end a running knockdown early: he starts getting up `after` s from now (a won grapple)
 *   responsiveWolfDuel()          scoped guard controls: strike facing never redirects the stick; both bodies share hit-stop
 * P7-TIMING: steps come from the feet, not from distance — player:step {x, z, yaw, foot, surface, run, camel, plant, in} is emitted for each
 *   anim:contact of HIS actor (a foot plant of the walk / run / back-step, a dodge's or a get-up's foot placed: the real foot, L / R) and of
 *   the camel he rides (each pad's touchdown, LF RF LH RH) — `in` = real seconds until the contact (announced a little ahead). The mount /
 *   dismount announce 'mount' (he reaches the saddle: the end of the hop) and 'land' (his feet on the sand: the end of the hop) as anim:contact.
 */
import * as THREE from 'three';
import { createHumanoid } from './humanoid.js';
import { attachSword, attachHandItem, makeStandInSword, RIFLE_PALM } from './sword.js';
import { damp, turnToward, fwd, right, yawOf, clamp, DEG, angleDelta, smoothstep, pointOf, lerp } from '../core/math.js';
import { ab } from './ab.js';

/** p4_move M1-06: the speed ladder (DESIGN §4) — hero walk 2.0 / run 6.0; camel walk 2.4 / pace 7.0 / gallop 10.0 (m/s) */
const WALK = 2.0, RUN = 6.0, CAMEL_WALK = 2.4, CAMEL_GALLOP = 10.0;
const CAMEL_PACE = () => ab('pace');                   // 7.0; A/B ?ab=pace:6.5
/** the run zone held this long while pacing (within ±50° of ahead) breaks her into the gallop */
export const GALLOP_HOLD = 1.2;
/** …with the stick within this of straight ahead (a hard turn keeps the pace; once galloping she may turn) — the study said ±50°,
 *  narrowed so that steering at the pace (T8: stick 0.54 / 0.84 = 33°) keeps the pace */
const GALLOP_CONE = 25 * Math.PI / 180;
export const SPEEDS = { WALK, RUN, CAMEL_WALK, get CAMEL_PACE() { return CAMEL_PACE(); }, CAMEL_GALLOP };
/** p4_move M1-02: run gate on an analog magnitude (gamepad, tests) — the touch stick has the same gate on its raw throw (touch.js) */
const RUN_IN = 0.80, RUN_OUT = 0.62;
const ACC_UP = 9, ACC_DOWN = 14;                      // on foot: speed approach (1/s) speeding up / slowing down
/** exact distance covered in dt while the speed approaches `target` exponentially (λ) from v0 — dt-independent (T10) */
const travel = (v0, target, lambda, dt) => target * dt + (v0 - target) * (1 - Math.exp(-lambda * dt)) / lambda;
/** F03: the stick moves the hero above this magnitude (effective, after the touch dead zone) — shared by steady.walk and ch5 */
export const MOVE_STICK = 0.08;
/** F06: a new swing is possible this long after the last one; a press during it is buffered and fires when it ends */
export const SWING_RECOVER = 0.45;
const EDGE_RELAX = 4, EDGE_SOFT = 0.6;              // F29 fence: overshoot relaxes at 4/s; outward push fades over ~0.6 m
const TOWARD_BACK = 120 * DEG;                       // limit {toward}: a stick within this of the line walks the line
const swallow = p => { if (p && p.catch) p.catch(() => {}); return p; };
/** p2_combat: real weapon models (tip up, grip end on y = 0) — grip centre height from the bottom, metres */
const REAL = { jambiya: 0.05, rifle: 0.40 };
/**
 * p6_motion: a knockdown outside the fight is a real fall and a real get-up (no more a held kneel frame tilted 77°): 'fall' (366
 * falling_down: on the back by ≈ 0.95 s), held, then 'getup' (344 Stand_Up1 from the back, 4.4 s at ×GETUP_SPEED, its hips' travel
 * replayed on the root). The rise starts so that he is up at T + 0.4 s as before, but never before the fall has landed. A won grapple
 * kicks the wolf off from the ground ('kick' = 217 Sweeping_Kick's ground phase: he rolls into the sweep and comes up with it) or
 * stabs up from his back (the jambiya: the thrust's upper body over the fall), then rises.
 */
/* p6_motion fix: the fall starts from 0.45 s (its first 0.35 s stand still — he skated upright through the knock-back slide); it lands
 * 0.5 s later and is settled by 0.9 s, when the get-up may start (it started mid-landing). The fall ends turned ≈ 50° from where the
 * get-up starts lying: the root turns those 0.88 rad in step with the 0.4 s blend (same exponential rate), so the body stays where it lies.
 * The kick win blends from lying into Sweeping_Kick's low phase (0.35 s: propped on both hands, the leg lashing up and forward at the wolf
 * over him, then the spin up to a crouch) — its start pose stood in a crouch at 0.72 m and he popped up off the ground. */
const FALL = { from: 0.45, land: 0.5, up: 0.9 }, GETUP_SPEED = 3.6, GETUP_DUR = 4.4 / GETUP_SPEED, GETUP_FADE = 0.4, GETUP_TURN = 0.88;
export const KICK = { from: 0.35, speed: 1.25, fade: 0.4, turn: 0.25, dur: (1.47 - 0.35) / 1.25 }, STAB = { dur: 0.6, speed: 1.8 };
const _rt = { x: 0, z: 0 };
const _f = { x: 0, y: 0, z: 0 }, _r = { x: 0, y: 0, z: 0 }, _o = { x: 0, z: 0 };
const _w = new THREE.Vector3(), _w2 = { x: 0, z: 0 }, _dp = { x: 0, z: 0 };

export function createPlayer(G) {
  /** @type {any} */
  let actor = null;
  const pos = new THREE.Vector3();
  const pv = { x: 0, z: 0 };                       // decaying push impulse (m/s)
  const limits = [];
  const trail = { n: 64, xs: new Float32Array(64), zs: new Float32Array(64), head: 0, count: 0, lx: 1e9, lz: 1e9,
    /** point `d` metres back along the walked path (from the hero) → out {x,z} */
    behind(d, out) {
      let px = pos.x, pz = pos.z, rem = d;
      for (let i = 0; i < trail.count; i++) {
        const k = (trail.head - 1 - i + trail.n * 2) % trail.n, x = trail.xs[k], z = trail.zs[k];
        const seg = Math.hypot(x - px, z - pz);
        if (seg >= rem && seg > 1e-6) { const t = rem / seg; out.x = px + (x - px) * t; out.z = pz + (z - pz) * t; return out; }
        rem -= seg; px = x; pz = z;
      }
      out.x = px; out.z = pz; return out;
    },
    reset(x, z) { trail.head = 0; trail.count = 0; trail.lx = x; trail.lz = z; },
  };
  let yaw = 0, speed = 0, mode = 'foot', mounted = null;
  let heldPose = null, job = null, aim = null, dn = null, itemName = null, itemObj = null, flameH = null, boundsT = -99, seq = 0;
  let op = null;                                   // running mount/dismount { kind, tok, camel, wasRidden, wasKneel }
  let swingT = -99, swingQ = false, swingTok = 0, swingAnim = false, swingLockT = -99, swingLockDur = 0, hook = null, gutter = false;
  let wolfControl = null;
  const swingNow = () => wolfControl ? wolfControl.clock : G.time.now;
  let fence = null, moving = false, gs = 0;        // gs = ground speed actually achieved after collisions (steps, gait)
  let lmSpeed = Infinity, lmMul = 1, lmRun = true, lmPace = Infinity, lmToward = null;
  let runGate = false, running = false;            // p4_move M1-02: analog run gate (hysteresis) · the hero runs now
  let rideGate = false, rideTier = 0, cruiseTier = 0, gallopT = 0, yawRate = 0, rideGait = 'stand';   // M1-05 / M1-08 riding state

  const tw = (d, fn) => (G.state.fastText ? G.scope.tween(0.05, fn) : G.scope.tween(d, fn));
  let realModel = false;     // the hero was built from the real model (false: capsule stand-in because the model had failed to load)
  const ensure = () => { if (!actor) { realModel = !!G.assets.model(P.modelId); actor = createHumanoid(G, P.modelId, { pinLod: true, motion: P.motion, geometryFor: P.geometryFor }); actor.root.rotation.order = 'YXZ'; } return actor; };

  function aggregate() {
    lmSpeed = Infinity; lmMul = 1; lmRun = true; lmPace = Infinity; lmToward = null;
    for (let i = 0; i < limits.length; i++) {
      const l = limits[i];
      if (l.toward) lmToward = l.toward;
      if (l.speed !== undefined && l.speed < lmSpeed) lmSpeed = l.speed;
      if (l.pace !== undefined && l.pace < lmPace) lmPace = l.pace;
      if (l.speedMul !== undefined) lmMul *= l.speedMul;
      if (l.run === false) lmRun = false;
    }
  }
  function levelBounds() { const L = G.world.level && G.world.level.current; return L && L.bounds; }
  /** push (x,z) out of props / NPCs / camels (hero radius included) */
  function collide(o, skipCamel) {
    const cols = G.world.props.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i], r = c.r + 0.35, dx = o.x - c.x, dz = o.z - c.z, d2 = dx * dx + dz * dz;
      if (d2 < r * r && d2 > 1e-8) { const d = Math.sqrt(d2); o.x = c.x + dx / d * r; o.z = c.z + dz / d * r; }
    }
    const np = G.actors.npcs && G.actors.npcs.all;
    if (np) for (let i = 0; i < np.length; i++) {
      const n = np[i]; if (n.riding) continue;
      const p = n.pos, dx = o.x - p.x, dz = o.z - p.z, d2 = dx * dx + dz * dz, r = 0.6;
      if (d2 < r * r && d2 > 1e-8) { const d = Math.sqrt(d2); o.x = p.x + dx / d * r; o.z = p.z + dz / d * r; }
    }
    const cm = G.actors.camels && G.actors.camels.all;
    if (cm) for (let i = 0; i < cm.length; i++) {
      const c = cm[i]; if (c === skipCamel || c.ridden) continue;
      const s = Math.sin(c.yaw), co = Math.cos(c.yaw);
      for (let k = -1; k <= 1; k += 2) {
        const cx = c.pos.x + s * 0.7 * k, cz = c.pos.z + co * 0.7 * k, dx = o.x - cx, dz = o.z - cz, d2 = dx * dx + dz * dz, r = 0.95;
        if (d2 < r * r && d2 > 1e-8) { const d = Math.sqrt(d2); o.x = cx + dx / d * r; o.z = cz + dz / d * r; }
      }
    }
    return o;
  }
  /** soft boundary: ease back inside and emit player:bounds (≤ once per 6 s) */
  function bounds(px, pz, dt) {
    const B = levelBounds(); if (!B) return;
    const dx = px - B.x, dz = pz - B.z, d = Math.hypot(dx, dz);
    if (d <= B.r) return;
    const k = Math.min(1, dt * 1.5) * (d - B.r + 0.5);
    _o.x -= dx / d * k; _o.z -= dz / d * k;
    if (G.time.now - boundsT > 6) { boundsT = G.time.now; G.events.emit('player:bounds', { x: px, z: pz, r: B.r }); }
  }
  /** F29: soft edge of a fence — first-order and dt-stable: no bounce with constant input, easy to walk back in */
  function edge(px, pz, dt) {
    const F = fence; if (!F) return;
    const dx = _o.x - F.x, dz = _o.z - F.z, d = Math.hypot(dx, dz);
    if (d <= F.r || d < 1e-6) return;
    const o0 = Math.max(0, Math.hypot(px - F.x, pz - F.z) - F.r), step = d - F.r - o0;     // overshoot before, radial step now
    let o = o0 * Math.exp(-EDGE_RELAX * dt) + (step > 0 ? step * Math.exp(-o0 / EDGE_SOFT) : step);
    if (o < 0) o = 0;
    const k = (F.r + o) / d; _o.x = F.x + dx * k; _o.z = F.z + dz * k;
  }
  /** F02: undo the running mount/dismount (beat end / abort) — leaves hero and camel in one consistent state */
  function cancelOp() {
    const o = op; if (!o) return;
    op = null; seq++;
    if (job) { job.state = 2; job = null; }
    const c = o.camel; speed = 0;
    if (mounted === c) {                                   // already in the saddle: stay mounted, she stands up
      if (actor && actor.root.parent !== c.saddle) actor.sitOn(c.saddle);
      c.ridden = true; yaw = c.yaw; pos.copy(c.pos); mode = 'mounted';
      if (c.kneeling) swallow(c.pose('rise', { duration: 0.5 }));
    } else {                                               // on foot: she is free again (as the mount found her)
      if (actor) { if (actor.seated) actor.sitOn(null); actor.root.rotation.x = 0; actor.place(pos.x, pos.z, yaw); actor.play('idle', { fade: 0.2 }); }
      c.ridden = o.kind === 'mount' ? o.wasRidden : false; mode = 'foot';
      if (c.kneeling && !(o.kind === 'mount' && o.wasKneel)) swallow(c.pose('rise', { duration: 0.5 }));
    }
  }
  /** the swing itself (gameplay event + restartable upper-body clip) */
  function doSwing() {
    swingQ = false; swingT = swingNow();
    const w = G.actors.wolves && G.actors.wolves.next; let a = null;
    if (w && w.pos) {
      const ay = yawOf(w.pos.x - pos.x, w.pos.z - pos.z);
      if (Math.abs(angleDelta(G.actors.cam.yaw, ay)) <= 60 * DEG) a = ay;
    }
    if (a === null) a = speed < 0.5 && !mounted ? G.actors.cam.yaw : yaw;
    aim = { yaw: a, t: 0.25 };
    G.events.emit('player:swing', { x: pos.x, z: pos.z, yaw: a });
    const tok = ++swingTok; swingAnim = true;
    const end = () => { if (swingTok === tok) swingAnim = false; };
    const p = actor.overlayOnce('swing', { hold: 0.5 }); p.then(end, end);
    return p;
  }
  function cancelSwing() {
    aim = null; swingQ = false; swingT = -99; swingLockT = -99; swingLockDur = 0;
    swingAnim = false; swingTok++;
    if (gutter && flameH) flameH.setLit(true);
    gutter = false;
    if (actor) actor.overlay(itemName === 'torch' ? 'torch' : null, { fade: 0.1 });
  }
  /** P7-TIMING: one step = one contact of his foot (or of his camel's pad); `inS` = real s until it lands (one reused event object) */
  // P9 merges close pad sounds. Prints and dust follow the separate physical touchdown.
  const STEP = { x: 0, z: 0, yaw: 0, foot: 'L', surface: 'sand', run: false, camel: false, plant: false, in: 0, clip: '', merged: false };
  function stepEvent(f, run, camel, inS, plant, clip, merged) {
    const surface = G.world.terrain.surfaceAt(pos.x, pos.z);
    STEP.x = pos.x; STEP.z = pos.z; STEP.yaw = yaw; STEP.foot = f || 'L'; STEP.surface = surface; STEP.run = !!run; STEP.camel = !!camel; STEP.plant = !!plant; STEP.in = inS || 0; STEP.clip = clip || ''; STEP.merged = !!merged;
    G.events.emit('player:step', STEP);
    // p4_move M1-07: a small dust puff from his feet at the run
    // — not in A/B speedcam:off
    if (!camel && run && surface !== 'gravel' && G.sys.juice && G.sys.juice.dust && ab('speedcam', G) === 'on') { _dp.x = pos.x - Math.sin(yaw) * 0.6; _dp.z = pos.z - Math.cos(yaw) * 0.6; G.sys.juice.dust(_dp, 0); }
  }
  G.events.on('player:pad-down', e => {
    if (gs > 3.5 && (e.foot === 'LH' || e.foot === 'RH') && G.world.terrain.surfaceAt(e.x, e.z) !== 'gravel' && ab('speedcam', G) === 'on') G.sys.juice?.dust?.(e, 0);
  });
  /** P7-TIMING: the mount / dismount moments as contacts of his actor (MC: one reused event object) */
  const MC = { actor: null, kind: '', foot: null, clip: '', layer: 'base', in: 0, at: 0, x: 0, z: 0, model: 'dhari' };
  function moment(kind, inS, x, z) { MC.actor = actor; MC.model = P.modelId; MC.kind = kind; MC.clip = kind; MC.in = inS; MC.at = G.time.now + inS; MC.x = x; MC.z = z; G.events.emit('anim:contact', MC); }
  G.events.on('anim:contact', e => {
    if (!actor || !e) return;
    if (e.actor === actor && (e.kind === 'step' || e.kind === 'plant')) stepEvent(e.foot, e.clip === 'run', false, e.in, e.kind === 'plant', e.clip);
    else if (mounted && e.actor === mounted && e.kind === 'pad') stepEvent(e.foot, gs > 3.5, true, e.in, false, 'pad', e.merged);
  });
  function record() {
    if (Math.hypot(pos.x - trail.lx, pos.z - trail.lz) >= 0.5) {
      trail.xs[trail.head] = pos.x; trail.zs[trail.head] = pos.z; trail.head = (trail.head + 1) % trail.n;
      if (trail.count < trail.n) trail.count++;
      trail.lx = pos.x; trail.lz = pos.z;
    }
  }
  function leftOf(camel, out, d) { right(camel.yaw, _r); out.x = camel.pos.x - _r.x * d; out.z = camel.pos.z - _r.z * d; return out; }
  function hop(toX, toY, toZ, dur) {          // world-space arc for the actor root
    const r = actor.root; const x0 = r.position.x, y0 = r.position.y, z0 = r.position.z;
    return tw(dur, k => { r.position.set(x0 + (toX - x0) * k, y0 + (toY - y0) * k + Math.sin(k * Math.PI) * 0.45, z0 + (toZ - z0) * k); });
  }

  /** p2_combat: a weapon whose model failed to load — a plain blade / stick (tip up, grip on y = 0), built once per item */
  const stand = {};
  function standIn(item) {
    if (stand[item]) return stand[item];
    if (item === 'sword') return (stand[item] = makeStandInSword(G));
    const len = item === 'jambiya' ? 0.33 : 1.55;
    const m = new THREE.Mesh(new THREE.BoxGeometry(item === 'rifle' ? 0.05 : 0.03, len, item === 'rifle' ? 0.07 : 0.05), G.shade.patch(new THREE.MeshLambertMaterial({ color: item === 'rifle' ? 0x4a2f1b : 0xb8b4a8 })));
    m.position.y = len / 2; const g = new THREE.Group(); g.add(m); g.name = 'item:' + item; return (stand[item] = g);
  }
  const P = {
    modelId: 'dhari',
    motion: null,
    get actor() { return actor; },
    pos,
    get yaw() { return yaw; }, set yaw(v) { yaw = v; },
    get speed() { return speed; },
    get mode() { return mode; },
    get mounted() { return mounted; },
    /** World races keep both riders' momentum across a saved pause. The caller owns `out`. */
    captureRide(out) {
      if (!mounted || mode !== 'mounted' || !out) return false;
      out.speed = speed; out.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw)); out.yawRate = yawRate;
      out.rideTier = rideTier; out.gallopT = Math.min(GALLOP_HOLD, gallopT);
      return true;
    },
    restoreRide(s) {
      if (!mounted || mode !== 'mounted' || mounted.kneeling || !s ||
          !Number.isFinite(s.speed) || s.speed < 0 || s.speed > 12 || !Number.isFinite(s.yaw) || Math.abs(s.yaw) > 100 ||
          !Number.isFinite(s.yawRate) || Math.abs(s.yawRate) > 4 || !Number.isInteger(s.rideTier) || s.rideTier < 0 || s.rideTier > 3 ||
          !Number.isFinite(s.gallopT) || s.gallopT < 0 || s.gallopT > 10) return false;
      speed = gs = s.speed; yaw = s.yaw; yawRate = s.yawRate; rideTier = s.rideTier;
      rideGate = rideTier >= 2; gallopT = Math.min(GALLOP_HOLD, s.gallopT); cruiseTier = 0;
      mounted.place(pos.x, pos.z, yaw); mounted.setSpeed(speed);
      return true;
    },
    get item() { return itemName; },
    get trail() { return trail; },
    get limits() { return limits; },
    /** p2_combat: the fight's hook (see the header) */
    get combat() { return hook; }, set combat(h) { hook = h || null; },
    get itemObject() { return itemObj; },
    /** The world guard opts in; story movement and swing timing keep their original defaults. */
    responsiveWolfDuel() {
      if (wolfControl) wolfControl.remove();
      ensure(); cancelSwing();
      const previousClock = actor.realFor;
      const control = { clock: G.time.now, moveYaw: yaw, remove() {
        if (wolfControl !== control) return;
        wolfControl = null; cancelSwing(); actor.realFor = previousClock;
        // Leaving the activity during its pin must not carry a fall or a buffered strike into the camp.
        if (mode === 'down') { dn = null; mode = mounted ? 'mounted' : 'foot'; actor.root.rotation.x = 0; actor.play(mounted ? 'sit' : 'idle', { fade: 0.2 }); }
        speed = 0; gs = 0; pv.x = pv.z = 0;
      } };
      wolfControl = control;
      actor.realFor = seconds => G.sys.juice ? G.sys.juice.realFor(seconds) : seconds;
      G.scope.onEnd(control.remove);
      return control;
    },

    spawn(x, z, y = 0) {
      if (actor && !realModel && G.assets.model(P.modelId)) { actor.dispose(); actor = null; }   // the failed model arrived: swap the stand-in at the level (re)build
      ensure();
      P.onLevelUnload();
      G.scene.add(actor.root);
      P.teleport(x, z, y);
      actor.play('idle', { fade: 0 });
    },
    teleport(x, z, y) {
      heldPose = null;
      if (mounted) { mounted.place(x, z, y === undefined ? mounted.yaw : y); pos.copy(mounted.pos); if (y !== undefined) yaw = y; return; }
      pos.set(x, G.world.terrain.heightAt(x, z), z);
      if (y !== undefined) yaw = y;
      if (actor) actor.place(x, z, yaw);
      trail.reset(x, z); speed = 0;
    },
    push(vx, vz) { pv.x += vx; pv.z += vz; },
    /** stackable movement limit — the strictest wins, multipliers multiply */
    limit(tag, { speed: s, speedMul, run, pace, toward } = {}) {
      const l = { tag, speed: s, speedMul, run, pace, toward, remove() { const i = limits.indexOf(l); if (i >= 0) limits.splice(i, 1); aggregate(); } };
      limits.push(l); aggregate(); return l;
    },

    /** Walk to her left side, kneel, climb on, rise (≈ 3 s). */
    async mount(camel) {
      if (mounted || op || !camel || !ensure()) return;
      const o = op = { kind: 'mount', tok: ++seq, camel, wasRidden: !!camel.ridden, wasKneel: !!camel.kneeling };
      try {
        mode = 'scripted'; job = null; speed = 0; camel.ridden = true; camel.setSpeed(0);
        const kneel = camel.kneeling ? Promise.resolve() : camel.pose('kneel', { duration: 1.1 });
        leftOf(camel, _w2, 1.45);
        await P.moveTo(_w2.x, _w2.z, { speed: 2.2, stop: 0.15 });
        if (op !== o) return;
        mode = 'scripted';                                          // (moveTo hands control back on arrival: not while she kneels)
        actor.face(yawOf(camel.pos.x - pos.x, camel.pos.z - pos.z), 12);
        await kneel;
        if (op !== o) return;
        camel.saddle.getWorldPosition(_w);
        actor.play('sit', { fade: 0.2 });
        if (!G.state.fastText) moment('mount', 0.4, _w.x, _w.z);              // P7: he reaches the saddle as the hop ends
        await hop(_w.x, _w.y, _w.z, 0.4);
        if (op !== o) return;
        actor.sitOn(camel.saddle); mounted = camel; yaw = camel.yaw; pos.copy(camel.pos);   // QA4: yaw first — update() places the camel with `yaw` while she rises (she snapped to the walking heading)
        await camel.pose('rise', { duration: 1.1 });
        if (op !== o) return;
        yaw = camel.yaw; speed = 0; mode = 'mounted'; op = null;
        G.events.emit('player:mounted', { camel });
      } catch (e) { if (op === o) cancelOp(); throw e; }          // aborted mid-way: only the owner cleans up
    },
    /** Reverse of mount; leaves Dhari standing on her left. */
    async dismount() {
      if (!mounted || op) return;
      const camel = mounted, o = op = { kind: 'dismount', tok: ++seq, camel, wasRidden: true, wasKneel: !!camel.kneeling };
      try {
        mode = 'scripted'; job = null; speed = 0; camel.setSpeed(0);
        if (!G.state.fastText) await G.scope.until(() => camel.speed < 0.3, { timeout: 1.5 });
        if (op !== o) return;
        await camel.pose('kneel', { duration: 1.0 });
        if (op !== o) return;
        camel.saddle.getWorldPosition(_w);
        actor.sitOn(null); actor.root.position.copy(_w);
        leftOf(camel, _w2, 1.4);
        const lx = _w2.x, lz = _w2.z, gy = G.world.terrain.heightAt(lx, lz);
        if (!G.state.fastText) moment('land', 0.4, lx, lz);                   // P7: his feet on the sand as the hop ends
        await hop(lx, gy, lz, 0.4);
        if (op !== o) return;
        mounted = null; yaw = camel.yaw; pos.set(lx, gy, lz); rideTier = 0; cruiseTier = 0; gallopT = 0; yawRate = 0;
        actor.place(lx, lz, yaw); actor.play('idle'); trail.reset(lx, lz);
        await camel.pose('rise', { duration: 1.0 });
        if (op !== o) return;
        camel.ridden = false; mode = 'foot'; op = null;
        G.events.emit('player:dismounted', { camel });
      } catch (e) { if (op === o) cancelOp(); throw e; }
    },
    /** QA3: hold a body pose ('sit') on the spot: the hero does not run locomotion until pose(null), teleport or setScripted(false) */
    pose(name, o) { heldPose = name || null; if (actor) actor.play(name || 'idle', { fade: 0.3, ...o }); },
    setScripted(on) { if (!on) heldPose = null; if (mode === 'down') return; mode = on ? 'scripted' : (mounted ? 'mounted' : 'foot'); if (on) { speed = 0; } else job = null; },
    /** Scripted walk to a point (hero moves under the same collision rules). Resolves true on arrival. */
    moveTo(x, z, { speed: sp = WALK, stop = 0.3 } = {}) {
      if (job) job.state = 2;
      const j = job = { x, z, sp, stop, state: 0, t: 0, best: 1e9, stuck: 0, prev: mode === 'scripted' ? (mounted ? 'mounted' : 'foot') : mode };
      mode = 'scripted';
      return G.scope.task(() => (j.state ? j.state === 1 : undefined));
    },
    knockdown(seconds = 2.5, { slide = 1.5 } = {}) {
      if (!ensure() || dn) return G.scope.sleep(seconds);
      if (wolfControl) cancelSwing();
      const T = G.state.fastText ? 0.08 : seconds, vl = Math.hypot(pv.x, pv.z);
      let dx = vl > 0.1 ? pv.x / vl : -Math.sin(yaw), dz = vl > 0.1 ? pv.z / vl : -Math.cos(yaw);
      if (slide && typeof slide === 'object') {            // a vector slide {x,z} (metres, e.g. downwind): direction + length
        const sl = Math.hypot(slide.x || 0, slide.z || 0);
        if (sl > 1e-3) { dx = slide.x / sl; dz = slide.z / sl; }
        slide = sl;
      }
      const fast = !!G.state.fastText, upAt = fast ? T : Math.max(FALL.up, T + 0.4 - GETUP_DUR);
      dn = { t: 0, T, dx, dz, slide: mounted ? 0 : slide, prev: mode, fast, upAt, up: -1, rx: 0, rz: 0, strike: null, tw: 0, tr: 0 };
      mode = 'down'; speed = 0; job = null;
      if (!mounted) actor.play('fall', { fade: 0.2, from: FALL.from });   // p6_motion: he falls (a rider stays in the saddle pose)
      G.events.emit('player:knockdown', { seconds, slide });
      return G.scope.sleep(mounted || fast ? T + 0.4 : upAt + GETUP_DUR);   // resolves when he is back on his feet
    },
    /** p2_combat: end a running knockdown early (he starts to get up after `after` s) */
    rise(after = 0) { if (dn) { dn.T = Math.min(dn.T, dn.t + Math.max(0, after)); dn.upAt = dn.fast ? dn.T : Math.max(FALL.up, Math.min(dn.upAt, dn.T)); } },
    /** p6_motion: a won close-quarters fight (wolves.js grapple): 'kick' = the sweep from the ground that brings him up; 'stab' = the
     *  jambiya driven up from his back, then the get-up */
    groundStrike(kind) {
      if (!dn || mounted || !actor || dn.strike || dn.up >= 0) return;
      dn.strike = { kind, t: Math.max(dn.t, FALL.land), on: 0 };     // (fix: once the fall has landed — the update starts it)
    },
    /** Equip a hand prop or blade, sling the rifle unless requested in hand, or put the item away. */
    equip(item, { lit = true, hand = false } = {}) {
      ensure();
      if (flameH) { flameH.remove(); flameH = null; } gutter = false;
      if (itemObj && itemObj.parent) itemObj.parent.remove(itemObj);
      itemObj = null; itemName = null; actor.overlay(null);
      const sword = item === 'sword';
      actor.setSwordHand(sword);
      if (!item) return;
      const real = sword || REAL[item] !== undefined ? (G.assets.instance(item) || standIn(item)) : null;
      const obj = real || G.world.props.make(item); if (!obj) return;
      itemObj = obj; itemName = item;
      if (sword) { attachSword(actor, P.modelId, obj); }
      else if (real && (item !== 'rifle' || hand)) {                    // p2_combat: in the palm, blade / barrel along the grip, edge to the knuckles
        attachHandItem(actor, P.modelId, obj, REAL[item], item === 'rifle' ? RIFLE_PALM.radius : .0165, Math.PI, item === 'rifle' && obj.userData.meta ? RIFLE_PALM.depth : 0);
      } else if (real) { actor.socket('back').add(obj); obj.position.set(-0.18, -0.43, -0.17); obj.rotation.set(0.06, 0, -0.4); }   // slung: butt at the right hip, muzzle up behind the left shoulder
      else if (item === 'rifle') { actor.socket('back').add(obj); obj.position.set(0.1, 0.05, -0.13); obj.rotation.set(0.1, 0, 0.5); }
      else {
        if (item === 'torch' || item === 'staff') attachHandItem(actor, P.modelId, obj, 0, item === 'staff' ? .024 : .019, 0);
        else { actor.socket('handR').add(obj); obj.rotation.set(.25, 0, 0); }
        if (item === 'torch') {
          const tip = new THREE.Group(); tip.position.y = 0.6; obj.add(tip);
          flameH = G.world.props.flame(tip, { size: 0.35 }); if (flameH && flameH.setLit) flameH.setLit(lit !== false);
          actor.overlay('torch');
        }
      }
    },
    /**
     * One swing: auto-aim at the next wolf within ±60° of the view, emit player:swing, brand stays raised 0.5 s.
     * F06: a new swing is possible SWING_RECOVER s after the last (the clip restarts); a press inside that is buffered.
     */
    swing() {
      if (!ensure() || mode === 'down') return Promise.resolve();
      if (swingNow() < swingLockT) return Promise.resolve();                 // p2_combat: a whiff — the press is dropped
      if (swingNow() - swingT < SWING_RECOVER) { swingQ = true; return Promise.resolve(); }
      return doSwing();
    },
    get swinging() { return swingAnim; },
    /** p2_combat: a whiff locks the brand for s seconds (its flame gutters meanwhile); presses meanwhile are dropped */
    lockSwing(sec) { swingLockDur = sec; swingLockT = swingNow() + sec; swingQ = false; if (flameH && flameH.lit) { flameH.setLit(false); gutter = true; } },
    get swingLocked() { return swingNow() < swingLockT; },
    /** Remaining recovery, including an early swing's lock: 1 just started, 0 ready. */
    get swingRecovery() { const now = swingNow(); return clamp(Math.max((SWING_RECOVER - (now - swingT)) / SWING_RECOVER, (swingLockT - now) / Math.max(0.001, swingLockDur)), 0, 1); },
    /** p2_combat: the fight moves the hero — usual colliders, fences, bounds, steps and trail; returns metres moved */
    drive(vx, vz, y, dt) {
      if (!actor) return 0;
      const bx = pos.x, bz = pos.z;
      _o.x = bx + (vx + pv.x) * dt; _o.z = bz + (vz + pv.z) * dt;
      edge(bx, bz, dt); collide(_o); bounds(_o.x, _o.z, dt);
      pos.x = _o.x; pos.z = _o.z; pos.y = G.world.terrain.heightAt(pos.x, pos.z);
      const mv = Math.hypot(pos.x - bx, pos.z - bz); gs = damp(gs, dt > 0 ? mv / dt : 0, 10, dt); speed = Math.hypot(vx, vz); moving = speed > 0.05;
      record(); pv.x *= Math.exp(-6 * dt); pv.z *= Math.exp(-6 * dt);
      yaw = y; actor.place(pos.x, pos.z, yaw);
      return mv;
    },
    get moving() { return moving; },
    get groundSpeed() { return gs; },
    /** p4_move: true while the run gate is open and allowed (touch stick past 0.80 until below 0.62 / lift, run key, analog stick);
     *  riding: true at the pace or the gallop */
    get running() { return running; },
    /** p4_move: the ridden camel's gait 'stand' | 'walk' | 'pace' | 'gallop' (by speed; camera and cues read it) */
    get rideGait() { return mounted ? rideGait : null; },
    /** p4_move M1-07: 0..1 wind rush of speed ((speed − 3) / 7) — for the audio wind bed (audio.js reads it: lead hook) */
    get windRush() { return ab('speedcam', G) === 'on' ? clamp((Math.max(speed, gs) - 3) / 7, 0, 1) : 0; },
    /** p4_move: seconds the run zone has been held at the pace (→ gallop at GALLOP_HOLD) */
    get gallopHold() { return gallopT; },
    fence(x, z, r) { const f = { x, z, r, remove() { if (fence === f) fence = null; } }; fence = f; return f; },
    onBeatEnd() {
      if (wolfControl) wolfControl.remove();
      for (let i = limits.length - 1; i >= 0; i--) if (!String(limits[i].tag).startsWith('level:')) limits.splice(i, 1);
      aggregate();
      cancelOp();                                                  // F02: a beat that ends mid-mount leaves no half state
      if (job) { job.state = 2; job = null; }
      if (mode === 'scripted') mode = mounted ? 'mounted' : 'foot';
      aim = null; swingQ = false; swingT = -99; swingLockT = -99;
      if (swingAnim) { swingAnim = false; swingTok++; if (actor) actor.overlay(itemName === 'torch' ? 'torch' : null, { fade: 0.15 }); }
    },
    onLevelUnload() {
      if (wolfControl) wolfControl.remove();
      limits.length = 0; aggregate();
      if (op && op.camel !== mounted && op.kind === 'mount') op.camel.ridden = op.wasRidden;
      op = null; seq++;
      if (job) { job.state = 2; job = null; }
      if (mounted) { if (actor) { actor.sitOn(null); G.scene.add(actor.root); } mounted.ridden = false; mounted = null; }
      if (actor) { P.equip(null); actor.root.rotation.x = 0; actor.setVisible(true); }
      mode = 'foot'; speed = 0; gs = 0; dn = null; aim = null; pv.x = pv.z = 0; fence = null;
      rideGate = false; rideTier = 0; cruiseTier = 0; gallopT = 0; yawRate = 0; runGate = false; running = false;
      swingQ = false; swingT = -99; swingAnim = false; swingTok++; swingLockT = -99; hook = null;
    },

    update(dt, readPresses = true) {
      if (!actor) return;
      moving = false;
      if (wolfControl) {
        dt = G.state.mode === 'play' && !G.input.locked ? (G.sys.juice ? G.sys.juice.dt(dt) : dt) : 0;
        wolfControl.clock += dt;
      }
      if (gutter && swingNow() >= swingLockT) { gutter = false; if (flameH) flameH.setLit(true); }   // p2_combat: the whiff is over
      if (hook && mode === 'foot' && !mounted && !heldPose && hook.update(dt, readPresses)) return;   // p2_combat: the fight drives him
      if (heldPose && mode !== 'down') { actor.place(pos.x, pos.z, yaw); actor.update(dt); return; }
      const play = G.state.mode === 'play';
      if (swingQ && swingNow() - swingT >= SWING_RECOVER) { if (play && mode !== 'down' && mode !== 'scripted') doSwing(); else swingQ = false; }   // the buffered press
      let mx = 0, my = 0, mag = 0;
      if (play && mode !== 'scripted' && mode !== 'down') { mx = G.input.move.x; my = G.input.move.y; mag = Math.hypot(mx, my); }
      const camYaw = G.actors.cam.yaw;
      // p4_move M1-01: the movement basis — the camera's heading with its automatic turns left out while the stick stays held
      const moveYaw = G.actors.cam.moveYaw !== undefined ? G.actors.cam.moveYaw : camYaw;
      if (mag <= MOVE_STICK) { runGate = false; running = false; }
      _o.x = pos.x; _o.z = pos.z;

      if (mode === 'down') {
        const d = dn; d.t += dt;
        const u = d.t - 0.12, sl = u > 0 && u < 0.7 ? d.slide * 2 * (1 - u / 0.7) / 0.7 : 0;   // (fix: the knock-back slide waits for the fall to leave his feet)
        _o.x += (d.dx * sl + pv.x) * dt; _o.z += (d.dz * sl + pv.z) * dt;
        let done = mounted || d.fast ? d.t >= d.T + 0.4 : false;
        if (!mounted && !d.fast) {
          const st = d.strike;
          if (st && !st.on && d.t >= st.t) {
            st.on = 1;
            if (st.kind === 'kick') { actor.play('kick', { fade: KICK.fade, loop: false, from: KICK.from, speed: KICK.speed }); d.tw = KICK.turn; d.tr = 3 / KICK.fade; }
            else { actor.overlayOnce('thrust', { fade: 0.06, speed: STAB.speed }); d.upAt = Math.max(d.t, FALL.up); }   // the thrust's arm drives up at the wolf (peak ≈ 0.44 s); fix: the get-up's sit-up under it (over the side-lying fall the overlay pressed his head into the sand)
          }
          if (st && st.kind === 'kick') { if (d.t >= st.t + KICK.dur) done = true; }      // the sweep ends on his feet
          else {
            if (st && st.on === 1 && d.t >= st.t + STAB.dur) { st.on = 2; actor.overlay(null, { fade: 0.2 }); }   // the stab's arm back
            if (d.up < 0 && d.t >= d.upAt && !(st && !st.on)) { d.up = d.t; d.rx = d.rz = 0; d.tw = GETUP_TURN; d.tr = 3 / GETUP_FADE; actor.play('getup', { fade: GETUP_FADE, loop: false, speed: GETUP_SPEED }); }
            if (d.up >= 0) {                                                              // the get-up's hips travel, replayed on the root
              actor.rootAt('getup', (d.t - d.up) * GETUP_SPEED, _rt);
              const ddz = _rt.z - d.rz, ddx = _rt.x - d.rx, sy = Math.sin(yaw), cy = Math.cos(yaw); d.rz = _rt.z; d.rx = _rt.x;
              _o.x += sy * ddz + cy * ddx; _o.z += cy * ddz - sy * ddx;
              if (d.t >= d.up + GETUP_DUR) done = true;
            } else if (actor.clip !== 'fall' && !st) actor.play('fall', { fade: 0.1, from: 9 });   // (re-issued only if something else took the clip: lying, not its standing start)
          }
          if (d.tw) { const k = d.tw * (1 - Math.exp(-d.tr * dt)); d.tw -= k; yaw += k; }   // the root turns in step with the blend
        }
        edge(pos.x, pos.z, dt); collide(_o); bounds(_o.x, _o.z, dt);
        pos.x = _o.x; pos.z = _o.z; pos.y = G.world.terrain.heightAt(pos.x, pos.z);
        if (!mounted) actor.place(pos.x, pos.z, yaw);
        if (done) { actor.root.rotation.x = 0; actor.play(mounted ? 'sit' : 'idle', { fade: 0.45 }); mode = mounted ? 'mounted' : (d.prev === 'down' ? 'foot' : d.prev === 'scripted' ? 'foot' : d.prev); dn = null; }
        pv.x = pv.z = 0; actor.update(dt); return;
      }

      const jb = job && job.state === 0 ? job : null;
      if (jb && G.state.fastText) { P.teleport(jb.x, jb.z); jb.state = 1; job = null; mode = jb.prev; actor.update(dt); return; }

      if (mounted) {
        const camel = mounted;
        let target = 0, lam = 3, turn = 0;
        rideGait = 'stand';
        if (jb) {
          const dx = jb.x - camel.pos.x, dz = jb.z - camel.pos.z, d = Math.hypot(dx, dz);
          if (d <= jb.stop) { jb.state = 1; job = null; mode = 'mounted'; } else { yaw = turnToward(yaw, yawOf(dx, dz), 75 * DEG * dt); target = jb.sp; lam = 2.2; }
          yawRate = 0;
        } else if (mode === 'mounted' && !camel.kneeling) {                 // C4-09: a kneeling camel is never steered or driven
          // p4_move M1-05 control map: the stick's length picks the gait while it points within ±75° of ahead (walk; the run gate =
          // the pace; the gate held 1.2 s at the pace within ±50° = the gallop), its x turns her (75 / 60 / 45°/s by gait, damped,
          // 35°/s stepping on the spot), pulled back = brake. A/B ?ab=steer:cam: she turns toward the camera-relative stick instead.
          // M1-08: a touch lock (input.cruise) keeps the gait it was set at; a touch steers it, pulling back cancels (touch.js).
          const cruise = !!G.input.cruise, camRel = ab('steer', G) === 'cam', ang = Math.atan2(mx, my);
          rideGate = rideGate ? mag >= RUN_OUT : mag >= RUN_IN;
          const runOn = (rideGate || G.input.held('run')) && lmRun;
          let ahead = mag > 0.2 && Math.abs(ang) <= 75 * DEG, offAxis = Math.abs(ang);
          if (camRel && mag > MOVE_STICK) {
            const th = moveYaw - ang, err = angleDelta(yaw, th);
            turn = clamp(err * 3, -1, 1); offAxis = Math.abs(err); ahead = mag > 0.2 && offAxis <= 75 * DEG;
          } else if (!camRel) turn = clamp(-mx * 1.85, -1, 1);           // full turn rate from |x| ≈ 0.54 (T8: pace radius ≤ 7 m)
          const brake = my < -0.5 && !camRel;
          let tier = 0;                                                     // 0 stop · 1 walk · 2 pace · 3 gallop
          if (cruise && !brake) { if (!cruiseTier) cruiseTier = Math.max(2, rideTier); tier = lmRun ? cruiseTier : 1; ahead = true; }
          else {
            cruiseTier = 0;
            if (ahead) tier = runOn ? 2 : 1;
            if (tier === 2 && offAxis < GALLOP_CONE && speed >= 0.85 * CAMEL_PACE()) gallopT += dt; else if (!runOn || tier < 2) gallopT = 0;
            if (tier === 2 && gallopT >= GALLOP_HOLD) tier = 3;
          }
          rideTier = tier;
          if (brake) { target = 0; lam = 4.5; }
          else if (tier === 1) { target = CAMEL_WALK * (0.5 + 0.5 * smoothstep(0.2, 0.6, cruise ? 1 : mag)); lam = target > speed ? 2.2 : 3; }
          else if (tier === 2) { target = CAMEL_PACE(); lam = target > speed ? 2.2 : 3; }
          else if (tier === 3) { target = CAMEL_GALLOP; lam = speed < CAMEL_PACE() * 0.9 ? 2.2 : 1.0; }
          const rate = speed < 0.3 ? 35 : speed <= CAMEL_WALK ? 75 : speed <= CAMEL_PACE() ? lerp(75, 60, (speed - CAMEL_WALK) / (CAMEL_PACE() - CAMEL_WALK)) : lerp(60, 45, clamp((speed - CAMEL_PACE()) / (CAMEL_GALLOP - CAMEL_PACE()), 0, 1));
          yawRate = damp(yawRate, turn * rate * DEG, 4, dt);
          yaw += yawRate * dt;
        } else yawRate = 0;
        if (target > 0) {
          const sx = Math.sin(yaw), sz = Math.cos(yaw);
          const dh = G.world.terrain.heightAt(camel.pos.x + sx * 1.5, camel.pos.z + sz * 1.5) - G.world.terrain.heightAt(camel.pos.x, camel.pos.z);
          target *= (1 - 0.2 * clamp(dh / 1.0, 0, 1)) * (1 - 0.1 * G.world.terrain.softAt(camel.pos.x, camel.pos.z));
          target = Math.min(target * lmMul, lmSpeed);
          if (!lmRun) target = Math.min(target, CAMEL_WALK);                // run:false (the eye, a lead, thirst): no pace, no gallop
        }
        if (camel.kneeling && !jb) { speed = 0; target = 0; pv.x = pv.z = 0; }   // C4-09: she does not slide on her belly
        const d0 = travel(speed, target, lam, dt);                          // T10: exact distance of the step
        speed = damp(speed, target, lam, dt);
        if (speed < 0.02 && target === 0) speed = 0;
        rideGait = speed < 0.3 ? 'stand' : speed < (CAMEL_WALK + CAMEL_PACE()) / 2 ? 'walk' : speed < (CAMEL_PACE() + CAMEL_GALLOP) / 2 ? 'pace' : 'gallop';
        fwd(yaw - yawRate * dt * 0.5, _f);
        const bx = camel.pos.x, bz = camel.pos.z;
        _o.x = bx + _f.x * d0 + pv.x * dt; _o.z = bz + _f.z * d0 + pv.z * dt;
        edge(bx, bz, dt);
        const cols = G.world.props.colliders;
        for (let i = 0; i < cols.length; i++) {
          const c = cols[i], r = c.r + 0.9, ddx = _o.x - c.x, ddz = _o.z - c.z, d2 = ddx * ddx + ddz * ddz;
          if (d2 < r * r && d2 > 1e-8) { const d = Math.sqrt(d2); _o.x = c.x + ddx / d * r; _o.z = c.z + ddz / d * r; }
        }
        bounds(_o.x, _o.z, dt);
        // F20: gait and steps follow the distance actually covered after the colliders, not the asked-for speed
        const mv = Math.hypot(_o.x - bx, _o.z - bz); gs = damp(gs, dt > 0 ? mv / dt : 0, 10, dt);
        // F20 + M1-05: pushed into a wall (less than half the step got through) she stops — her speed falls to what the
        // colliders let through, so no pace / gallop builds up against it (no steps, no gallop drain, standing turn rate) and
        // she does not shoot off its end at full pace; a grazing wall (more than half through) still slides her along
        if (d0 > 1e-4 && mv < d0 * 0.5) speed = Math.min(speed, mv / dt);
        camel.place(_o.x, _o.z, yaw); camel.setSpeed(Math.min(speed, gs));
        pos.copy(camel.pos);
        record(); pv.x *= Math.exp(-6 * dt); pv.z *= Math.exp(-6 * dt);
        running = rideTier >= 2 && speed > CAMEL_WALK + 0.5;
        actor.update(dt); return;
      }

      // ---- on foot (input or scripted job)
      let target = 0; const yaw0 = yaw;
      if (jb) {
        const dx = jb.x - pos.x, dz = jb.z - pos.z, d = Math.hypot(dx, dz);
        jb.t += dt;
        if (d < jb.best - 0.02) { jb.best = d; jb.stuck = 0; } else jb.stuck += dt;
        if (d <= jb.stop || jb.stuck > 2.5) { if (d > jb.stop) { pos.x = jb.x; pos.z = jb.z; } jb.state = 1; job = null; mode = jb.prev; target = 0; }
        else { yaw = turnToward(yaw, yawOf(dx, dz), 540 * DEG * dt); target = Math.min(jb.sp, 0.6 + d * 2.5); }
      } else if (mag > MOVE_STICK) {
        moving = true;
        fwd(moveYaw, _f); right(moveYaw, _r);
        let ty = yawOf(_f.x * my + _r.x * mx, _f.z * my + _r.z * mx);
        if (lmToward) { const q = pointOf(lmToward), wy = yawOf(q.x - pos.x, q.z - pos.z); if (Math.abs(angleDelta(ty, wy)) <= TOWARD_BACK) ty = wy; }   // C5-07
        const diff = wolfControl ? 0 : Math.abs(angleDelta(yaw, ty));
        if (wolfControl) wolfControl.moveYaw = ty;
        if (!aim) yaw = turnToward(yaw, ty, 540 * DEG * dt);
        runGate = runGate ? mag >= RUN_OUT : mag >= RUN_IN;
        const run = (runGate || G.input.held('run')) && lmRun;
        running = run;
        target = lmPace < Infinity ? lmPace : run ? RUN : WALK * Math.min(1, mag / 0.6);     // F03: a paced beat locks the speed
        target *= 1 - 0.5 * smoothstep(1.0, 2.6, diff);
      }
      if (aim) { aim.t -= dt; yaw = turnToward(yaw, aim.yaw, 900 * DEG * dt); if (aim.t <= 0) aim = null; }
      if (jb) running = false;
      if (target > 0) {
        if (jb || lmPace === Infinity) {
          const sx = Math.sin(yaw), sz = Math.cos(yaw);
          const dh = G.world.terrain.heightAt(pos.x + sx, pos.z + sz) - pos.y;
          target *= (1 - 0.35 * clamp(dh / 0.65, 0, 1)) * (1 - 0.15 * G.world.terrain.softAt(pos.x, pos.z));
        }
        if (!jb) target = Math.min(target * lmMul, lmSpeed);
      }
      // T10: the distance of the step is the exact integral of the exponential speed approach, along the mid-step heading
      const lam = target > speed ? (target > WALK + 0.1 && speed > WALK * 0.9 ? ab('runacc', G) : ACC_UP) : ACC_DOWN, d0 = travel(speed, target, lam, dt);   // OSS-05 A/B: walk → run λ
      speed = damp(speed, target, lam, dt);
      if (speed < 0.02 && target === 0) speed = 0;
      // A strike turns his upper body toward the wolf without pulling a retreat/side-step into its jaws.
      const travelYaw = wolfControl && !jb ? wolfControl.moveYaw : yaw0 + angleDelta(yaw0, yaw) * 0.5;
      fwd(travelYaw, _f);
      const bx = pos.x, bz = pos.z;
      _o.x = bx + _f.x * d0 + pv.x * dt; _o.z = bz + _f.z * d0 + pv.z * dt;
      edge(bx, bz, dt); collide(_o); bounds(_o.x, _o.z, dt);
      pos.x = _o.x; pos.z = _o.z; pos.y = G.world.terrain.heightAt(pos.x, pos.z);
      // F20: the gait (and so the feet's contacts: steps, prints, sounds) follows the distance actually covered after the colliders
      const mv = Math.hypot(pos.x - bx, pos.z - bz); gs = damp(gs, dt > 0 ? mv / dt : 0, 10, dt);
      record();
      pv.x *= Math.exp(-6 * dt); pv.z *= Math.exp(-6 * dt);
      actor.place(pos.x, pos.z, yaw);
      // QA4: a scripted pose (kneel / sit / talk …) set by a chapter must survive — locomotion() overwrote it every tick
      const pose = mode === 'scripted' && !jb && speed === 0 && actor.clip && actor.clip !== 'idle' && actor.clip !== 'walk' && actor.clip !== 'run';
      if (!pose) actor.locomotion(Math.min(speed, gs) * (wolfControl && Math.cos(travelYaw - yaw) < -0.35 ? -1 : 1));
      actor.update(dt);
    },
  };
  return P;
}
