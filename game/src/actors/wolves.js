/**
 * Wolves (ch3 by the fire, ch1 on the ridge) — p2_combat upgrade, the old API keeps working.
 *   spawnPack({cx,cz,radius,arc:{centerYaw,width}}) · next · threat · alpha · clear() · prepare() (make the duel body at level setup)
 *   wave({ target, lunges = 3, gap = 6, feints = 0, grapple = false, double, tele = 1.2, calm = 0 })
 *     → Promise<{ repelled, missed, feints, whiffs, grapples, driven }>
 *     feints   chance (seeded G.rng) that a telegraph ends in a hop back instead of a lunge ('wolf:feint')
 *     grapple  false | 'kick' | 'jambiya': a lunge that gets through to Dhari (on him, or within 3.5 m of where it lands) becomes
 *              close quarters ('wolf:grapple'): he is pinned (knockdown pose), slow motion, a glint QTE (combat.qte: tap strike
 *              within 0.5 s, two tries). Win: the jambiya makes it yelp and run ('wolf:driven'); a kick shoves it off. Lose: the old
 *              knockdown and 'wolf:bite'.
 *   duel({ wolf: {x, z} | body, swings = 2, feints = 0.4, grapple = 'kick', tele = 1.0 }) → Promise<{ result: 'driven', swings, whiffs,
 *     feints, grapples, bites }>     ch1: a lone wolf circles Dhari (staff); two good swings and it is driven off. Each failure
 *     (a bite) gives help: telegraph +0.2 s, feints −0.1. A passed body starts where it stands, facing as it was (no jump) and
 *     closes in at a lope (≤ 3.5 m/s); its first crouch waits until it is within ≈ 5.6 m. The swing auto-aims at it only within
 *     ±60° of the view: keep the camera on it (ch1 soft-locks the view on the wolf).
 *     Optional maxBites / maxSeconds bound a world activity; defaults stay infinite for story fights. A bounded failed attempt
 *     ends with result:'retreated', the same flee animation and cleanup, and no wolf:driven award event.
 *     responsive:true is the world guard profile: local staff contact, a real side-step can evade the committed leap, and scoped
 *     player movement stays under the stick while the swing faces its target. Story duels keep their original rules.
 *   duelState {active,responsive,phase,hits,required,recovery} is reused for HUD reads; a feint is not revealed before its retreat.
 * THE SWING RULE (C3-03): a lunge is repelled only by a swing in its last WINDOW = 0.6 s before it lands (toward it, within REACH of
 * the leap). A swing while a wolf crouches or feints and none is in its window is a WHIFF: in a feint the brand / staff is locked
 * for WHIFF = 0.8 s (player.lockSwing; presses meanwhile are dropped); too early in a real wolf's crouch it stays locked until that
 * lunge has landed (the wolf read the swing) — mashing loses, waiting for the leap wins. A swing when no wolf moves is free. With the eye held a feinting wolf's eyes waver
 * (the eye reads intent, C3-04). The first lunger of a wave starts inside the view (C3-26). Rim wolves trot (instanced leg swing in
 * the vertex shader) and turn smoothly — no sliding, no snaps (C3-09). The fights run on the juice clock (slow motion in the grapple).
 *   alphaEnter() · alphaFeint() (a later alphaLunge / flee / clear cancels it, C3-18) · alphaLunge() · flee() (idempotent, C3-20)
 * Events: wolf:telegraph {wolf,x,z,in} · wolf:lunge · wolf:repelled · wolf:bite {target:'player'|'other'} · wolf:feint · wolf:whiff ·
 *   wolf:grapple · wolf:driven
 * The pack = 5-6 "proxy" wolves at the firelight rim: ONE instanced eye mesh + ONE instanced dark silhouette mesh. Exactly one full
 * skinned wolf (the "skin") is lent to whichever wolf is stepping into the light / lunging.
 * P6-ANIMALS: the full wolves are hero bodies (animal.js: our rigged wolf with gait and fight clips) made at level load —
 *   prepare() the duel body, prepare({ pack: true }) also the lent "skin" and the alpha (ch3); spawnPack / clear then reuse / hide
 *   them. Poses: a repelled lunge plays 'hit' (the clip's flinch replaces most of the whole-body roll), a landed one 'bite'.
 */
import * as THREE from 'three';
import { createQuadruped, skinBind, loadAnimal } from './quadruped.js';
import { yawOf, wrapPi, damp, lerp, pointOf, DEG, clamp, smoothstep } from '../core/math.js';

const MAXW = 6, ALPHA = MAXW, EYES = (MAXW + 1) * 2;
const SKIN = { name: 'wolfFull', tint: 0x6e6258 }, ALPHA_O = { name: 'alpha', scale: 1.3, tint: 0x8a8078 };
export const WINDOW = 0.6;       // a lunge is repelled only by a swing in its last 0.6 s (was 1.1 s)
export const WHIFF = 0.8;        // a swing at nothing / in a feint / too early: no swing for 0.8 s
const TURN_MAX = 10;             // rad/s — the fastest any wolf turns (C3-09)
const EYE_VS = `
attribute float aGlow; varying float vGlow; varying vec2 vUv;
#include <fog_pars_vertex>
void main(){
  vGlow = aGlow; vUv = position.xy * 2.0;
  float s = length(instanceMatrix[0].xyz);
  vec4 mvPosition = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
  s *= 1.0 + 0.045 * max(0.0, -mvPosition.z);
  mvPosition.xy += position.xy * 2.0 * s;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const EYE_FS = `
varying float vGlow; varying vec2 vUv;
#include <fog_pars_fragment>
void main(){
  float d = length(vUv); float core = smoothstep(0.55, 0.0, d); float halo = smoothstep(1.0, 0.0, d) * 0.35;
  float a = (core + halo) * vGlow;
  gl_FragColor = vec4(mix(vec3(1.0, 0.72, 0.18), vec3(1.0, 0.95, 0.7), core * core), a);
  if (a < 0.003) discard;
  #include <fog_fragment>
}`;

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _m = new THREE.Matrix4(), _h = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
export const REACH = 8;          // F22: m from the swing to the wolf's leap path — anywhere around the fire; 10 m+ is out of the light
const GUARD_REACH = 2.6, GUARD_CONTACT = 0.195, GUARD_ACTIVE = 0.255, GUARD_BODY = 1.3;
const NSW = 4;                   // recent swings remembered (two lunges 0.6 s apart need two separate swings)
// P8-WOLF: travel profiles (raw progress k → 0..1; the times — telegraph, impact, WINDOW — are unchanged, only the path inside them):
// the lunge accelerates over the hinds' push-off (15 %) then flies at one speed into him (it strikes at full speed, no easing out);
// a blow throws the body back fast and it slows (thrown, not slid); a bolt is slow while it wheels, then one gallop speed (not 20 m/s)
const LP = 0.15, LV = 1 / (1 - LP / 2);
const lungeP = k => (k < LP ? LV * k * k / (2 * LP) : LV * (k - LP / 2));
const throwP = k => Math.sin(k * Math.PI / 2);
const boltP = k => (k < 0.5 ? (4 / 3) * k * k : (4 / 3) * (k - 0.25));
/** Pure: distance from (px,pz) to the segment (ax,az)→(bx,bz) */
export function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2)) : 0;
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

function boxWolfGeometry() {   // fallback silhouette: merged boxes, feet on y = 0, facing +Z
  const parts = [[0.34, 0.4, 0.95, 0, 0.62, 0], [0.2, 0.22, 0.3, 0, 0.78, 0.6], [0.1, 0.1, 0.34, 0, 0.55, -0.62], [0.08, 0.46, 0.08, -0.12, 0.23, 0.32], [0.08, 0.46, 0.08, 0.12, 0.23, 0.32], [0.08, 0.46, 0.08, -0.12, 0.23, -0.32], [0.08, 0.46, 0.08, 0.12, 0.23, -0.32]];
  const pos = [], idx = []; let base = 0;
  for (const [w, h, d, x, y, z] of parts) {
    const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z);
    const p = g.attributes.position.array; for (let i = 0; i < p.length; i++) pos.push(p[i]);
    const ix = g.index.array; for (let i = 0; i < ix.length; i++) idx.push(ix[i] + base);
    base += p.length / 3; g.dispose();
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export function createWolves(G) {
  // ---- shared render meshes (created once, count 0 while unused) -----------------------------------------
  const eyeGeo = new THREE.PlaneGeometry(1, 1);
  const glowAttr = new THREE.InstancedBufferAttribute(new Float32Array(EYES), 1); glowAttr.setUsage(THREE.DynamicDrawUsage);
  eyeGeo.setAttribute('aGlow', glowAttr);
  const eyeMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), vertexShader: EYE_VS, fragmentShader: EYE_FS,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
  });
  const eyes = new THREE.InstancedMesh(eyeGeo, eyeMat, EYES); eyes.frustumCulled = false; eyes.renderOrder = 60; eyes.count = 0; eyes.name = 'wolfEyes';
  eyes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  G.scene.add(eyes);
  // C3-09: the rim wolves trot — a per-instance (phase, amount) drives a leg swing in the vertex shader (diagonal pairs)
  const trotAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAXW * 2), 2); trotAttr.setUsage(THREE.DynamicDrawUsage);
  let silGeo = null;
  const lod = G.assets.lodGeometry && G.assets.lodGeometry('wolf');
  silGeo = lod && lod.attributes && lod.attributes.position ? lod.clone() : boxWolfGeometry();
  silGeo.setAttribute('aTrot', trotAttr);
  const silBase = new THREE.MeshBasicMaterial({ color: 0x0c0a09 });
  silBase.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute vec2 aTrot;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { float legK = smoothstep(0.42, 0.1, position.y) * aTrot.y; float ph = aTrot.x + ((position.z > 0.0) == (position.x > 0.0) ? 0.0 : 3.14159);
        transformed.z += sin(ph) * 0.12 * legK; transformed.y += max(0.0, cos(ph)) * 0.05 * legK; }`);
  };
  silBase.customProgramCacheKey = () => 'wolf-trot';
  const silMat = G.shade.patch(silBase);
  const sils = new THREE.InstancedMesh(silGeo, silMat, MAXW); sils.frustumCulled = false; sils.count = 0; sils.name = 'wolfSil';
  sils.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  G.scene.add(sils);

  // the model is not loaded when this module is constructed: bake the real silhouette (metres, feet on y = 0, facing +Z) on first use
  let silReal = false;
  function ensureSilhouette() {
    if (silReal) return;
    const inst = G.assets.instance && G.assets.instance('wolf'); if (!inst) return;
    inst.updateMatrixWorld(true);
    let mesh = null; inst.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
    if (!mesh) return;
    const src = (G.assets.lodGeometry && G.assets.lodGeometry('wolf')) || mesh.geometry, pos = src.attributes.position, n = pos.count;
    const out = new Float32Array(n * 3), v = new THREE.Vector3(), M = mesh.isSkinnedMesh ? skinBind(mesh, new THREE.Matrix4()) : mesh.matrixWorld;   // (P6: a skinned wolf's metres are its bind)
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(out, 3)); if (src.index) g.setIndex(src.index);
    g.setAttribute('aTrot', trotAttr);
    sils.geometry = g; silReal = true;
  }

  // ---- state ----------------------------------------------------------------------------------------------
  let cx = 0, cz = 0, radius = 14, centerYaw = 0, width = Math.PI;
  const pack = []; let skin = null, skinOwner = null, skinWaiters = 0, alphaW = null, alphaBody = null, duelBody = null, heroSkin = null, heroAlpha = null;
  const rollK = b => (b.hero ? 0.15 : 1);                       // a hero's hit clip flinches: most of the old whole-body roll goes (P8 fix: 0.3 → 0.15, the clip's
                                                                 // dropped near hip — its buckling hind — reads instead of the root tipping it back up)
  const swings = []; for (let i = 0; i < NSW; i++) swings.push({ t: -99, contact: -99, x: 0, z: 0, yaw: 0, used: true });
  let swHead = 0, wt = 0, alphaGen = 0, fleeP = null, fled = false;
  const duelState = { active: false, responsive: false, phase: 'ready', hits: 0, required: 0, recovery: 0 };
  let duelOwner = null, duelRelease = null;
  // the running waves / duels (tokens, not a counter: a wave aborted by a beat restart finishes its `finally` AFTER the next beat's
  // wave began — a stale decrement must never switch the next fight's swing rule off)
  const running = new Set();
  const curRes = () => { let r = null; for (const t of running) r = t; return r; };
  const lunging = [];              // real lunges in the air: { w, impact, sx, sz }
  const crouching = [];            // real telegraphs before their leap: { w, impact }
  const feinting = [];             // feints under way: { w, until }
  const D = s => (G.state.fastText ? Math.min(s, 0.1) : s);
  const ev = (n, p) => G.events.emit(n, p);
  const swallow = p => { if (p && p.catch) p.catch(() => {}); return p; };
  const pose = (b, n, o) => { if (b && b.pose) swallow(b.pose(n, o)); };
  /** P8 fix (review defect 10): the P8 poses (coil, flee, the kick's thrown hit) and travel profiles are for the hero wolf (animal.js) only —
   *  the crowd body (quadruped.js) and the rim silhouettes keep their old paths */
  const isHero = b => !!(b && b.hero);
  const poseH = (b, n, o) => { if (isHero(b)) pose(b, n, o); };
  const jdt = dt => (G.sys.juice ? G.sys.juice.dt(dt) : dt);
  const fightDt = (dt, upcoming = false) => {
    if (duelState.active && duelState.responsive) {
      if (G.state.mode !== 'play' || G.input.locked) return 0;
      if (upcoming && G.sys.juice?.previewDt) return G.sys.juice.previewDt(dt);
    }
    return jdt(dt);
  };
  /** P7-TIMING: the fight bodies run on the juice clock — their contacts are predicted through it */
  const juiceReal = dc => (G.sys.juice ? G.sys.juice.realFor(dc) : dc);
  // P7-TIMING: a rim wolf's paws (the silhouette's diagonal pairs land at trot phase π/2 + kπ) — one reused contact event
  const WCT = { actor: null, kind: 'pad', foot: null, clip: 'trot', layer: 'base', in: 0, at: 0, x: 0, z: 0, model: 'wolf' };
  /** a tween on the wolves' (juice) clock */
  const stween = (sec, fn) => { let t = 0; const s = Math.max(1e-3, sec); return G.scope.task(dt => { const d = fightDt(dt, true); t += d; const k = Math.min(1, t / s); fn(k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2, k, d); return k >= 1 ? true : undefined; }); };
  /** C3-09: turn w toward `to` (rad) — exponential at `rate`/s, never faster than TURN_MAX rad/s (a 180° wheel ≥ 0.3 s, never a snap) */
  const turn = (w, to, rate, d) => { const e = wrapPi(to - w.yaw), s = e * (1 - Math.exp(-rate * d)), m = TURN_MAX * d; w.yaw += s > m ? m : s < -m ? -m : s; };
  const ssleep = sec => { let t = 0; return G.scope.task(dt => { t += jdt(dt); return t >= sec ? true : undefined; }); };
  const res0 = () => ({ repelled: 0, missed: 0, feints: 0, whiffs: 0, grapples: 0, driven: 0 });
  // p4_combat C2-14: «قصة» widens the swing window and lengthens the crouch (G.sys.combat.assist; balanced / challenge: + 0)
  const assist = () => (G.sys.combat && G.sys.combat.assist) || null;
  const win = () => WINDOW + ((assist() && assist().wolfWindow) || 0);

  // a swing while wolves press: good (inside a lunge's last WINDOW s) or a whiff (0.8 s lockout)
  G.events.on('player:swing', e => {
    const s = swings[swHead]; swHead = (swHead + 1) % NSW; s.t = wt; s.contact = wt + D(GUARD_CONTACT); s.x = e.x; s.z = e.z; s.yaw = e.yaw; s.used = false;
    if (!running.size) return;
    let good = false;
    for (let i = 0; i < lunging.length; i++) { const L = lunging[i]; if (wt >= L.impact - win() - 1e-6 && wt <= L.impact + 1e-6) { good = true; break; } }
    if (good || (!crouching.length && !feinting.length)) return;       // inside a window, or nothing coming: a free swing
    s.used = true;                                                     // a whiff never repels anything
    let lock = WHIFF; for (let i = 0; i < crouching.length; i++) lock = Math.max(lock, crouching[i].impact - wt + 0.05);   // too early: until it lands
    const pl = G.actors.player; if (pl && pl.lockSwing) pl.lockSwing(lock);
    const cur = curRes(); if (cur) cur.whiffs++;
    ev('wolf:whiff', { x: e.x, z: e.z, feint: feinting.length > 0 });
  });
  // The procedural staff announces its real hand-speed peak as it starts. Convert that prediction back to the shared combat
  // clock, so a future hit-stop/paused menu cannot make the confirmation outrun the hand. Stand-ins use the authored 0.195 s.
  G.events.on('anim:contact', e => {
    if (!duelState.active || !duelState.responsive || e.actor !== G.actors.player.actor || e.kind !== 'swing') return;
    const s = swings[(swHead + NSW - 1) % NSW];
    if (s.used || Math.abs(s.t - wt) > 0.05) return;
    const J = G.sys.juice; let delay = Math.max(0, e.in || 0);
    if (J && J.realFor) {
      let lo = 0, hi = delay;
      for (let i = 0; i < 14; i++) { const mid = (lo + hi) * 0.5; if (J.realFor(mid) < delay) lo = mid; else hi = mid; }
      delay = (lo + hi) * 0.5;
    }
    s.contact = wt + D(delay);
  });
  G.events.on('player:knockdown', () => {
    if (duelState.active && duelState.responsive) for (const s of swings) s.used = true;
  });

  function mk(i, ang, r) {
    return { id: 'wolf' + i, ang, r, baseR: r, dir: G.rng.next() < 0.5 ? -1 : 1, vs: 0.035 + G.rng.next() * 0.03, tAng: ang, glide: false, busy: false, ctrl: false, hidden: false, teleT: -99,
      full: false, out: 0, flare: 0, crouch: 0, roll: 0, lift: 0, vel: 0, x: 0, z: 0, yaw: 0, tYaw: ang, px: 0, pz: 0, blink: 1 + G.vrng.next() * 4, blinkOn: 0, eyeK: 1, body: null, isAlpha: false, stare: false,
      trot: G.vrng.next() * 6.28, padK: undefined, turnHold: 0, feint: false, pos: { x: 0, y: 0, z: 0 } };
  }
  function polar(w) { w.x = cx + Math.sin(w.ang) * w.r; w.z = cz + Math.cos(w.ang) * w.r; }
  function toPolar(w) { w.ang = Math.atan2(w.x - cx, w.z - cz); w.r = Math.hypot(w.x - cx, w.z - cz); }
  function claim(w) {
    if (!skin || skinOwner) return false;
    skinOwner = w; w.full = true; skin.setVisible(true); pose(skin, 'crouch', { duration: 0.3 }); return true;
  }
  function release(w) { if (skinOwner !== w) return; w.full = false; skinOwner = null; if (skin) { skin.setVisible(false); skin.setSpeed(0); skin.root.rotation.z = 0; } }

  // ---- per-frame ------------------------------------------------------------------------------------------
  function eyePos(w, side, out) {
    const b = w.full ? (w.duel ? duelBody : skin) : w.isAlpha ? alphaBody : null;
    if (b && b.head && b.head.getWorldPosition) {
      b.head.getWorldPosition(out); out.y += 0.03;
    } else { const s = 1 - 0.3 * w.crouch; out.set(w.x + Math.sin(w.yaw) * 0.55, w.pos.y + 0.7 * s, w.z + Math.cos(w.yaw) * 0.55); }
    out.x += Math.cos(w.yaw) * 0.075 * side; out.z -= Math.sin(w.yaw) * 0.075 * side; return out;
  }
  function updateWolf(w, dt) {
    if (!w.ctrl && !w.isAlpha) {
      if (!w.busy) {
        if (w.glide) { w.ang += wrapPi(w.tAng - w.ang) * (1 - Math.exp(-1.0 * dt)); if (Math.abs(wrapPi(w.tAng - w.ang)) < 0.01) w.glide = false; }
        else if (w.turnHold > 0) w.turnHold -= dt;                         // C3-09: a pause to turn round at the end of the arc
        else {
          const rel = wrapPi(w.ang - centerYaw), half = width * 0.5;
          const ease = 0.25 + 0.75 * smoothstep(0, 0.25, half - Math.abs(rel));   // slows toward the ends
          w.ang += w.dir * w.vs * ease * dt;
          if (rel > half) { w.ang = centerYaw + half; w.dir = -1; w.turnHold = 0.8; } else if (rel < -half) { w.ang = centerYaw - half; w.dir = 1; w.turnHold = 0.8; }
        }
        w.r = damp(w.r, w.baseR, 1.2, dt);
        w.crouch = damp(w.crouch, 0, 3, dt);
      }
      polar(w);
      if (!w.busy) { w.tYaw = yawOf(Math.cos(w.ang) * w.dir, -Math.sin(w.ang) * w.dir); turn(w, w.tYaw, 4, dt); }   // C3-09: ≈ 0.6 s turns (a busy wolf is turned by its tween)
    }
    const gy = G.world.terrain.heightAt(w.x, w.z);
    w.pos.x = w.x; w.pos.z = w.z; w.pos.y = gy + w.lift;
    const mv = Math.hypot(w.x - w.px, w.z - w.pz); w.px = w.x; w.pz = w.z;
    w.vel = damp(w.vel, dt > 0 ? mv / dt : 0, 8, dt);
    const tr0 = w.trot;
    w.trot += mv / 1.1 * Math.PI * 2;                                   // one stride cycle per 1.1 m
    // P7: a diagonal pair lands at trot phase π/2 + kπ — announced up to the frame + 15 ms ahead at this frame's stride rate (fix stage: it was
    // heard on the frame after the crossing, 9–30 ms late); a crossing passed unannounced (a sudden start) sounds at once
    const kN = Math.floor((w.trot - Math.PI / 2) / Math.PI) + 1, rate = dt > 0 ? (w.trot - tr0) / dt : 0;
    if (w.padK === undefined || w.full || w.hidden || w.vel <= 0.1) w.padK = kN - 1;
    else for (let k = w.padK + 1; k <= kN; k++) {
      const inS = k < kN ? 0 : rate > 1e-3 ? (Math.PI / 2 + k * Math.PI - w.trot) / rate : 9;
      if (inS > dt + 0.015) break;
      w.padK = k; WCT.actor = w; WCT.foot = k & 1 ? 'LF' : 'RF'; WCT.x = w.x; WCT.z = w.z; WCT.in = inS; WCT.at = G.time.now + inS; G.events.emit('anim:contact', WCT);
    }
    w.flare = damp(w.flare, w.flareT || 0, 6, dt);
    w.blink -= dt; if (w.blink < 0) { w.blinkOn = 0.12; w.blink = 2 + G.vrng.next() * 5; } if (w.blinkOn > 0) w.blinkOn -= dt;
  }
  function render(t) {
    const fa = G.sys.firasa ? G.sys.firasa.amount || 0 : 0;
    const n = pack.length;
    const list = alphaW ? n + 1 : n;
    for (let i = 0; i < list; i++) {
      const w = i < n ? pack[i] : alphaW;
      const slot = w.isAlpha ? ALPHA : i;
      if (!w.isAlpha) {
        if (w.hidden || w.full) sils.setMatrixAt(i, ZERO);
        else {
          _e.set(0, w.yaw, w.roll); _q.setFromEuler(_e); _v.set(w.x, w.pos.y, w.z); _s.set(1, 1 - 0.3 * w.crouch, 1);
          sils.setMatrixAt(i, _m.compose(_v, _q, _s));
        }
        trotAttr.array[i * 2] = w.trot; trotAttr.array[i * 2 + 1] = clamp(w.vel / 0.35, 0, 1);
      }
      let g = w.hidden ? 0 : 0.6 + 0.2 * fa;
      if (w.isAlpha) g = w.hidden ? 0 : 0.8;
      if (W.next === w) g = 0.55 + fa * 0.45 * (0.75 + 0.25 * Math.sin(t * 9));
      g = Math.max(g, w.flare * 1.25);
      if (w.feint && fa > 0.25) g *= 0.45 + 0.35 * Math.sin(t * 23);    // C3-04: the eye sees a feint waver
      g *= w.eyeK * (w.blinkOn > 0 ? 0.1 : 1);
      const rad = (0.08 + 0.06 * Math.min(1, w.flare)) * (w.hidden ? 0 : 1) * (w.isAlpha ? 1.3 : 1);
      for (let s = 0; s < 2; s++) {
        eyePos(w, s ? 1 : -1, _h); _s.set(rad, rad, rad);
        eyes.setMatrixAt(slot * 2 + s, _m.compose(_h, _q.identity(), _s)); glowAttr.array[slot * 2 + s] = g;
      }
    }
    eyes.count = alphaW ? EYES : n * 2; eyes.instanceMatrix.needsUpdate = true; glowAttr.needsUpdate = true;
    sils.count = n; sils.instanceMatrix.needsUpdate = true; trotAttr.needsUpdate = true;
  }

  // ---- attacks -----------------------------------------------------------------------------------------------
  /** the earliest unused swing inside this lunge's window, toward it and within reach of its leap → consumed */
  function swingHits(w, sx, sz, impact) {
    const lim = 60 * DEG; let best = null;
    for (let i = 0; i < NSW; i++) {
      const s = swings[i];
      if (s.used || s.t < impact - win() - 1e-6 || s.t > impact + 1e-6 || (best && s.t >= best.t)) continue;
      if (segDist(s.x, s.z, sx, sz, w.x, w.z) > REACH) continue;
      const a = yawOf(w.x - s.x, w.z - s.z), b = yawOf(sx - s.x, sz - s.z);
      if (Math.abs(wrapPi(a - s.yaw)) <= lim || Math.abs(wrapPi(b - s.yaw)) <= lim) best = s;
    }
    if (best) best.used = true;
    return !!best;
  }
  /** A committed guard press is live through its staff sweep, but only physical contact can confirm it. */
  function guardSwing(w, L, now, ready = true) {
    const p = G.actors.player.pos;
    if (Math.hypot(w.x - p.x, w.z - p.z) > GUARD_REACH) return null;
    let best = null;
    for (const s of swings) {
      if (s.used || s.t < L.impact - win() - 1e-6 || s.t > L.impact + 1e-6 || now > s.contact + D(GUARD_ACTIVE) + 1e-6) continue;
      if (ready && now + 1e-6 < s.contact) continue;
      if (Math.abs(wrapPi(yawOf(w.x - p.x, w.z - p.z) - s.yaw)) > 60 * DEG) continue;
      if (!best || s.t < best.t) best = s;
    }
    return best;
  }
  /** P8: the blow's side in the wolf's frame — Dhari strikes from his right (the swing's wind-up, the kick, the jambiya): +1 it lands on
   *  the wolf's left, −1 on its right, 0 straight on */
  function blowSide(w) {
    const pl = G.actors.player, p = pl && pl.pos; if (!p) return 1;
    const py = pl.yaw || 0, bx = p.x - Math.cos(py) * 0.5 - w.x, bz = p.z + Math.sin(py) * 0.5 - w.z, s = bx * Math.cos(w.yaw) - bz * Math.sin(w.yaw);
    return s > 0.15 ? 1 : s < -0.15 ? -1 : 0;
  }
  function tgtXZ(target, out) { const p = pointOf(target && target.actor ? target.actor.root : target); out.x = p.x; out.z = p.z; return out; }
  const TT = { x: 0, z: 0 };
  const isPlayer = t => !!t && (t === G.actors.player || t === G.actors.player.actor || (G.actors.player.actor && t === G.actors.player.actor.root));

  /** close quarters: pinned, slow motion, the glint QTE. Returns true when Dhari wins it. */
  async function grappleWith(w, body, mode) {
    const pl = G.actors.player, p = pl.pos, J = G.sys.juice, C = G.sys.combat;
    const pin = { wolf: w, x: p.x, z: p.z };
    ev('wolf:grapple', pin);
    const cur = curRes(); if (cur) cur.grapples++;
    const yaw = yawOf(w.x - p.x, w.z - p.z);
    w.x = p.x + Math.sin(yaw) * 0.55; w.z = p.z + Math.cos(yaw) * 0.55; w.yaw = yaw + Math.PI; w.lift = 0.25;
    pl.yaw = yaw; swallow(pl.knockdown(G.state.fastText ? 0.1 : 3.2, { slide: 0.3 }));
    if (J) { J.slowmo(0.4, 0.7); J.shake(0.7); J.haptic([40, 40, 60]); }
    pose(body, 'snarl', { duration: 0.5 });
    let won = false;
    try {
      if (C && C.qte) {
        const head = body && body.head ? body.head : null;
        won = await C.qte({ at: head || { x: w.x, y: p.y + 0.6, z: w.z }, window: 0.5, tries: 2, label: mode === 'jambiya' ? 'combat.qte.stab' : 'combat.qte.kick' });
      }
    } finally {
      ev('wolf:release', pin);    // the same pin ends on success, timeout or a cancelled beat
    }
    if (won && pl.groundStrike) pl.groundStrike(mode === 'jambiya' ? 'stab' : 'kick');   // p6_motion: he kicks / stabs it off from the ground
    if (pl.rise) pl.rise(won ? 0 : 0.9);
    return won;
  }

  async function strike(w, target, res, tele = 1.2, o = {}) {
    // telegraph (a feint looks the same until it hops back before the window)
    const feint = !!o.feint;
    tele += (assist() && assist().wolfTele) || 0;                         // C2-14
    w.busy = true; w.flareT = 1; w.hidden = false; w.teleT = wt; w.feint = feint;
    toPolar(w); const r0 = w.r, a0 = w.ang;
    claim(w);                                                           // (first: the telegraph's snarl is the claimed, full wolf's — fix stage)
    ev('wolf:telegraph', { wolf: w, x: w.x, z: w.z, in: D(tele), feint });
    const rTo = r0 - 3.5;
    const CR = { w, impact: wt + D(tele) + D(0.6) };
    if (feint) feinting.push({ w }); else crouching.push(CR);
    tgtXZ(target, TT); const ax = TT.x, az = TT.z;
    let coiled = false; const TD = D(feint ? tele - 0.12 : tele), TC = D(tele) - D(0.2);
    await stween(TD, (k, raw, d) => { w.r = lerp(r0, rTo + (feint ? 1.2 : 0), k); w.crouch = k; w.tYaw = yawOf(ax - w.x, az - w.z); turn(w, w.tYaw, 14, d);
      if (!coiled && raw * TD >= TC - 1e-6) { coiled = true; poseH(skinOwner === w ? skin : null, 'coil', { duration: D(0.2) }); } });   // P8: the coil, the telegraph's last 0.2 s (P8 fix: a feint coils too, until it hops back — it looks the same until then)
    if (feint) {                                                        // the hop back: no lunge — a swing now was a whiff
      ev('wolf:feint', { wolf: w, x: w.x, z: w.z }); res.feints++;
      pose(skinOwner === w ? skin : null, 'cower', { duration: 0.3, hop: D(0.42) });   // (P8 fix: the hero hops back off the sand too)
      const rr = w.r;
      await stween(D(0.42), (k, raw) => { w.r = lerp(rr, r0, k); w.lift = Math.sin(raw * Math.PI) * 0.25; w.crouch = 1 - k; });
      w.lift = 0; w.flareT = 0; w.feint = false;
      const i = feinting.findIndex(f => f.w === w); if (i >= 0) feinting.splice(i, 1);
      if (skinOwner === w) release(w);
      toPolar(w); w.busy = false; w.crouch = 0;
      return;
    }
    // lunge
    { const i = crouching.indexOf(CR); if (i >= 0) crouching.splice(i, 1); }
    if (!w.full) { skinWaiters++; await G.scope.until(() => !skinOwner); skinWaiters--; claim(w); }
    tgtXZ(target, TT);
    const onPlayer = isPlayer(target);
    const sx = w.x, sz = w.z; let dx = TT.x - sx, dz = TT.z - sz; const dd = Math.hypot(dx, dz) || 1; dx /= dd; dz /= dd;
    const ex = TT.x - dx * (onPlayer ? 0.9 : 1.3), ez = TT.z - dz * (onPlayer ? 0.9 : 1.3), startX = w.x, startZ = w.z;
    const flight = D(0.6), L = { w, impact: wt + flight, sx, sz };
    lunging.push(L);
    ev('wolf:lunge', { wolf: w, x: sx, z: sz });
    W.next = w;                                                    // the swing auto-aims at the wolf that is leaping now
    pose(skin, 'lunge', { duration: 0.6 });
    w.ctrl = true; w.crouch = 0;
    const HS = isHero(skin);
    await stween(flight, (k, raw, d) => { const q = HS ? lungeP(raw) : k; w.x = lerp(startX, ex, q); w.z = lerp(startZ, ez, q); w.lift = Math.sin(raw * Math.PI) * 0.8; w.tYaw = yawOf(dx, dz); turn(w, w.tYaw, 20, d); });
    w.lift = 0;
    // impact
    const hit = swingHits(w, sx, sz, L.impact);
    { const i = lunging.indexOf(L); if (i >= 0) lunging.splice(i, 1); }
    const ix = w.x, iz = w.z, bx = cx + Math.sin(a0) * (r0 + 3), bz = cz + Math.cos(a0) * (r0 + 3);
    if (W.next === w) W.next = null;
    w.flareT = 0;
    let driven = false;
    let kicked = false; const side = blowSide(w);
    if (hit) { res.repelled++; ev('wolf:repelled', { wolf: w, x: ix, z: iz }); pose(skin, 'hit', { duration: 0.45, side }); }
    else {
      const pl = G.actors.player, near = Math.hypot(pl.pos.x - ix, pl.pos.z - iz) < 3.5;
      if (o.grapple && (onPlayer || near) && pl.mode !== 'down') {
        const won = await grappleWith(w, skin, o.grapple);
        if (won) { driven = o.grapple === 'jambiya'; if (driven) { res.driven++; ev('wolf:driven', { wolf: w, x: w.x, z: w.z }); poseH(skin, 'flee', { duration: 1.1, stabbed: true, side: blowSide(w) }); } else { kicked = true; res.repelled++; ev('wolf:repelled', { wolf: w, x: w.x, z: w.z, kick: true }); poseH(skin, 'hit', { duration: 0.7, thrown: true, side: blowSide(w) }); } }
        else { res.missed++; ev('wolf:bite', { wolf: w, x: w.x, z: w.z, target: 'player' }); pose(skin, 'bite', { duration: 0.5 }); }
      } else {
        res.missed++; ev('wolf:bite', { wolf: w, x: ix, z: iz, target: onPlayer ? 'player' : 'other' }); pose(skin, 'bite', { duration: 0.5 });
        if (onPlayer && pl.mode !== 'down') swallow(pl.knockdown(1.4));
      }
    }
    if (skinWaiters) release(w);
    const HF = HS && w.full;                                        // (released to a waiting wolf: the rim silhouette keeps its old path)
    const fx = w.x, fz = w.z;
    const far = driven ? 2.5 : 1;                                   // a stabbed wolf runs far out of the light
    const tx = cx + Math.sin(a0) * (r0 + 3 * far), tz = cz + Math.cos(a0) * (r0 + 3 * far);
    w.lift = 0;
    await stween(D(hit ? 0.55 : driven ? 1.1 : 0.8), (k, raw, d) => {
      const q = !HF ? k : hit || kicked ? throwP(raw) : driven ? boltP(raw) : k;    // P8: thrown back by a blow / a kick, slow then bolting when stabbed
      w.x = lerp(fx, tx, q); w.z = lerp(fz, tz, q); w.tYaw = yawOf(tx - fx, tz - fz); turn(w, w.tYaw, 6.3, d);   // C3-09: wheels round in ≈ 0.4 s, never a snap
      if (hit || driven) { w.roll = Math.sin(raw * Math.PI) * 1.2 * (driven ? 0.5 : 1) * (HF && side < 0 ? -1 : 1); w.lift = Math.sin(raw * Math.PI) * (driven ? 0.2 : 0.45); }
    });
    void bx; void bz;
    w.roll = 0; w.lift = 0; release(w);
    toPolar(w); w.ctrl = false; w.busy = false; w.crouch = 0;
    if (driven) { await stween(D(0.4), k => { w.eyeK = 1 - k; }); w.hidden = true; }
  }
  const glideTo = (w, slot) => { w.tAng = slot; w.glide = true; };

  const W = {
    threat: false, next: null,
    duelState,
    get alpha() { return alphaBody; },
    get pack() { return pack; },
    /** live counters of the running fight (tests / HUD) */
    get fighting() { return running.size > 0; },
    get clock() { return wt; },
    /** tests: what presses now (counts) */
    get debug() { return { fights: running.size, crouching: crouching.length, feinting: feinting.length, lunging: lunging.length, wt }; },
    /** the level's hero wolves (animal.js, a lazy chunk) — awaited by the director at level load: the duel body, or with { pack } the
     *  lent full wolf and the alpha (ch3: it has no duel — no skeleton made for nothing) */
    prepare({ pack = false } = {}) {
      return loadAnimal(G).then(A => {
        if (!pack && !duelBody) { duelBody = A.createAnimal(G, 'wolf', { name: 'wolfDuel' }); duelBody.setVisible(false); duelBody.realFor = juiceReal; }
        if (pack && !heroSkin) { heroSkin = A.createAnimal(G, 'wolf', SKIN); heroAlpha = A.createAnimal(G, 'wolf', ALPHA_O); heroSkin.setVisible(false); heroAlpha.setVisible(false); heroSkin.realFor = juiceReal; }
      });
    },
    spawnPack({ cx: x = 0, cz: z = 0, radius: r = 14, arc } = {}) {
      ensureSilhouette();
      W.clear();
      cx = x; cz = z; radius = r; centerYaw = arc && arc.centerYaw !== undefined ? arc.centerYaw : 0;
      width = arc && arc.width ? arc.width : Math.PI; if (width > 6.5) width *= DEG;
      const n = G.quality.pick(5, 6, 6);
      for (let i = 0; i < n; i++) {
        const a = centerYaw + ((i + 0.5) / n - 0.5) * width + (G.rng.next() - 0.5) * 0.1;
        const w = mk(i, a, radius + (G.rng.next() - 0.5) * 2); polar(w); w.yaw = w.tYaw = a; w.px = w.x; w.pz = w.z; pack.push(w);
      }
      skin = heroSkin || createQuadruped(G, 'wolf', SKIN); skin.setVisible(false); skin.place(cx, cz + radius + 8, 0);   // C3-09: a darker coat (SKIN) — no brown pop among the black shapes
      alphaBody = heroAlpha || createQuadruped(G, 'wolf', ALPHA_O); alphaBody.setVisible(false);
      if (skin.pose) pose(skin, 'neutral', { duration: 0 }); if (alphaBody.pose) pose(alphaBody, 'neutral', { duration: 0 });
      alphaW = mk(ALPHA, 0, radius + 8); alphaW.isAlpha = true; alphaW.body = alphaBody; alphaW.hidden = true; alphaW.ctrl = true;
      alphaW.x = cx + Math.sin(centerYaw) * (radius + 8); alphaW.z = cz + Math.cos(centerYaw) * (radius + 8); alphaW.yaw = centerYaw + Math.PI;
      W.threat = true; fled = false; fleeP = null;
    },
    async wave({ target, lunges = 3, gap = 6, double = false, tele = 1.2, calm = 0, feints = 0, grapple = false } = {}) {
      const res = res0();
      if (!pack.length) return res;
      let prev = null;
      // C3-26: the first lunger of a wave starts inside the view (the camera's heading, clamped into the arc)
      const viewSlot = () => {
        const cam = G.actors.cam, p = G.actors.player.pos;
        const ay = cam ? cam.yaw : 0, tx = p.x + Math.sin(ay) * radius, tz = p.z + Math.cos(ay) * radius;
        let a = Math.atan2(tx - cx, tz - cz); const rel = clamp(wrapPi(a - centerYaw), -width / 2 + 0.15, width / 2 - 0.15); a = centerYaw + rel;
        return a;
      };
      const pickSlot = first => {
        if (first) return viewSlot() + (G.rng.next() - 0.5) * 0.3;
        let a = centerYaw;
        for (let t = 0; t < 10; t++) {
          a = centerYaw + (G.rng.next() - 0.5) * width;
          if (prev === null || Math.abs(wrapPi(a - prev)) <= 100 * DEG) return a;
        }
        return prev + Math.sign(wrapPi(centerYaw - prev) || 1) * 90 * DEG;
      };
      const pickWolf = slot => { let best = null, bd = 9; for (const w of pack) if (!w.busy && !w.hidden) { const d = Math.abs(wrapPi(w.ang - slot)); if (d < bd) { bd = d; best = w; } } return best; };
      running.add(res);
      try {
        for (let i = 0; i < lunges;) {
          await G.scope.sleep(D((i === 0 ? 1.0 : Math.max(0.2, gap - 4.5)) + calm));
          const pair = double && i === lunges - 2;
          const s1 = pickSlot(i === 0); prev = s1; const w1 = pickWolf(s1); if (!w1) { i++; continue; }
          let w2 = null;
          if (pair) {
            let s2 = s1 + (G.rng.next() < 0.5 ? -1 : 1) * 35 * DEG; if (Math.abs(wrapPi(s2 - centerYaw)) > width / 2) s2 = s1 - (s2 - s1);
            w1.busy = true; w2 = pickWolf(s2); w1.busy = false;
            if (w2) { glideTo(w2, s2); prev = s2; }
          }
          glideTo(w1, s1); W.next = w1;
          await G.scope.sleep(D(Math.min(2.5, Math.max(1.2, gap - 0.5))));      // shorter gaps really press harder
          // a feint never comes first in a wave, never in a pair, never as the last one (each wave ends on a real lunge)
          const fe = i > 0 && !pair && i < lunges - 1 && G.rng.next() < feints;
          if (pair && w2) {
            const pa = strike(w1, target, res, tele, { grapple });
            await G.scope.sleep(D(0.6));
            const pb = strike(w2, target, res, tele, { grapple });
            await Promise.all([pa, pb]); i += 2;
          } else if (fe) { await strike(w1, target, res, tele, { feint: true }); }          // (a feint does not count as a lunge)
          else { await strike(w1, target, res, tele, { grapple }); i++; }
        }
      } finally { running.delete(res); }
      return res;
    },
    /** ch1: the lone wolf on the ledge — two good swings drive it off; failures give help */
    async duel({ wolf = null, swings: need = 2, feints = 0.4, grapple = 'kick', tele = 1.0,
      maxBites = Infinity, maxSeconds = Infinity, responsive = false } = {}) {
      const res = { result: null, swings: 0, whiffs: 0, feints: 0, grapples: 0, bites: 0, repelled: 0, missed: 0, driven: 0 };
      const pl = G.actors.player;
      let body = wolf && wolf.root ? wolf : null;
      if (!body) body = duelBody || (duelBody = createQuadruped(G, 'wolf', { name: 'wolfDuel' }));   // (no prepared hero: the crowd body)
      // a passed body turns on him from where it stands, facing as it was (no jump, no snap); a point is where the wolf appears
      const p0 = body === wolf ? wolf.pos : wolf || { x: pl.pos.x + Math.sin(pl.yaw) * 5, z: pl.pos.z + Math.cos(pl.yaw) * 5 };
      const w = mk(9, 0, 4.5); w.duel = true; w.full = true; w.ctrl = true; w.x = w.px = p0.x; w.z = w.pz = p0.z;
      w.yaw = body === wolf ? wolf.yaw : yawOf(pl.pos.x - w.x, pl.pos.z - w.z);
      body.setVisible(true); body.place(w.x, w.z, w.yaw); if (body.lookAt) body.lookAt(pl.pos);   // (its eyes stay on him)
      W.threat = true; W.next = w; duelW = w; duelB = body;
      duelOwner = res;
      duelState.active = true; duelState.responsive = responsive; duelState.phase = 'ready'; duelState.hits = 0; duelState.required = need; duelState.recovery = 0;
      const control = responsive && pl.responsiveWolfDuel ? pl.responsiveWolfDuel() : null;
      const phase = value => { if (duelOwner === res) duelState.phase = value; };
      let fails = 0, orbit = G.rng.next() < 0.5 ? 1 : -1;
      const HB = isHero(body);
      // World defence is a bounded attempt; story duels retain their unbounded default.
      // A paused game and a modal input lock never consume the optional time budget.
      let playSeconds = 0;
      const clock = Number.isFinite(maxSeconds) ? G.scope.task(dt => {
        if (G.state.mode === 'play' && !G.input.locked) playSeconds += dt;
      }) : null;
      running.add(res);
      const release = () => {
        running.delete(res);
        if (duelOwner !== res) return;
        if (control) control.remove();
        body.setVisible(false); if (body.lookAt) body.lookAt(null);
        duelOwner = null; duelRelease = null; duelW = null; duelB = null;
        W.threat = false; if (W.next === w) W.next = null;
        duelState.active = false; duelState.responsive = false; duelState.phase = 'ready'; duelState.hits = 0; duelState.required = 0; duelState.recovery = 0;
        lunging.length = 0; feinting.length = 0; crouching.length = 0;
        if (responsive) for (const s of swings) s.used = true;
      };
      duelRelease = release; G.scope.onEnd(release);
      const circle = sec => {                                           // trot round him at 4–5 m, facing him
        phase('circle');
        let t = 0; const r = 4.4;
        return G.scope.task(dt => {
          const d = responsive ? fightDt(dt, true) : jdt(dt); t += d;
          // from afar it closes in at a lope (≤ 3.5 m/s in, ≈ 2 m/s round: never a dash across the sand) and faces its way in;
          // the first crouch waits until it is in range (≤ r + 1.2 m, at most 6 s more)
          const p = pl.pos, dist = Math.hypot(w.x - p.x, w.z - p.z), k = Math.min(1, r / Math.max(dist, 1e-3));
          const a = Math.atan2(w.x - p.x, w.z - p.z) + orbit * 0.45 * k * d, rr = dist - clamp(dist - damp(dist, r, 1.5, d), -3.5 * d, 3.5 * d);
          w.x = p.x + Math.sin(a) * rr; w.z = p.z + Math.cos(a) * rr;
          const face = yawOf(p.x - w.x, p.z - w.z) - orbit * 1.2 * k; turn(w, face, 5, d);   // (turned toward its way round: it sidles, never backs; P8 1.2 rad: less crab, its eyes stay on him by the look)
          return t >= sec && (rr < r + 1.2 || t >= sec + 6 || G.state.fastText) ? true : undefined;
        });
      };
      try {
        while (res.swings < need && res.bites < maxBites && playSeconds < maxSeconds) {
          await circle(D(1.2 + G.rng.next() * 1.2)); if (G.rng.next() < 0.3) orbit = -orbit;
          if (res.bites >= maxBites || playSeconds >= maxSeconds) break;
          const T = tele + 0.2 * Math.min(2, fails), fp = Math.max(0, feints - 0.1 * fails);
          const fe = res.swings + res.grapples > 0 && G.rng.next() < fp;     // the first attack is always real
          // telegraph: crouch, snarl, eyes flare
          phase('crouch');
          w.flareT = 1; w.feint = fe; pose(body, 'crouch', { duration: Math.min(0.5, T) });
          ev('wolf:telegraph', { wolf: w, x: w.x, z: w.z, in: D(T), ...(responsive ? {} : { feint: fe }) });
          const x0 = w.x, z0 = w.z, CR = { w, impact: wt + D(T) + D(0.6) };
          if (fe) feinting.push({ w }); else crouching.push(CR);
          let coiled = false; const TD = D(fe ? T - 0.1 : T), TC = D(T) - D(0.2);
          await stween(TD, (k, raw, fd) => { const p = pl.pos, dx = p.x - x0, dz = p.z - z0, d = Math.hypot(dx, dz) || 1; w.x = x0 + dx / d * k * 0.8; w.z = z0 + dz / d * k * 0.8; turn(w, yawOf(dx, dz), 16, fd);
            if (!coiled && raw * TD >= TC - 1e-6) { coiled = true; poseH(body, 'coil', { duration: D(0.2) }); } });   // P8: the coil, the telegraph's last 0.2 s (a feint too, until its hop)
          if (fe) {
            phase('recoil');
            res.feints++; ev('wolf:feint', { wolf: w, x: w.x, z: w.z }); pose(body, 'cower', { duration: 0.3, hop: D(0.42) });
            const fx = w.x, fz = w.z;
            await stween(D(0.42), (k, raw) => { w.x = lerp(fx, x0, k); w.z = lerp(fz, z0, k); w.lift = Math.sin(raw * Math.PI) * 0.25; });
            w.lift = 0; w.flareT = 0; w.feint = false; feinting.length = 0;
            continue;
          }
          // the lunge at Dhari
          { const i = crouching.indexOf(CR); if (i >= 0) crouching.splice(i, 1); }
          const p = pl.pos, sx = w.x, sz = w.z; let dx = p.x - sx, dz = p.z - sz; const dd = Math.hypot(dx, dz) || 1; dx /= dd; dz /= dd;
          const ex = p.x - dx * 0.9, ez = p.z - dz * 0.9, flight = D(0.6), L = { w, start: wt, impact: wt + flight, sx, sz };
          phase('lunge');
          lunging.push(L); ev('wolf:lunge', { wolf: w, x: sx, z: sz }); pose(body, 'lunge', { duration: 0.6 });
          let hit = false;
          if (responsive) {
            let elapsed = 0, landingSampled = false;
            hit = await G.scope.task(dt => {
              const d = fightDt(dt, true); if (d <= 0) return undefined; elapsed += d;
              const raw = Math.min(1, elapsed / flight), k = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
              const q = HB ? lungeP(raw) : k;
              w.x = lerp(sx, ex, q); w.z = lerp(sz, ez, q); w.lift = Math.sin(raw * Math.PI) * 0.7; w.yaw = yawOf(dx, dz);
              const now = L.start + elapsed, s = guardSwing(w, L, now);
              if (s) { s.used = true; return true; }
              if (raw < 1) return undefined;
              // Scopes run before the input consumer. Let this landing tick's already-sampled press reach player:swing once;
              // the fixed L.impact cutoff still rejects every press on a later tick.
              if (!landingSampled) { landingSampled = true; phase('recoil'); return undefined; }
              // A last-moment press finishes its actual sweep at the landing; it cannot be replaced by a later press.
              const pending = guardSwing(w, L, now, false);
              if (pending && now < pending.contact) { phase('recoil'); return undefined; }
              return false;
            });
          } else {
            await stween(flight, (k, raw) => { const q = HB ? lungeP(raw) : k; w.x = lerp(sx, ex, q); w.z = lerp(sz, ez, q); w.lift = Math.sin(raw * Math.PI) * 0.7; w.yaw = yawOf(dx, dz); });
            hit = swingHits(w, sx, sz, L.impact);
          }
          const impactLift = responsive && hit ? w.lift : 0;
          w.lift = impactLift; w.flareT = 0;
          { const i = lunging.indexOf(L); if (i >= 0) lunging.splice(i, 1); }
          if (hit) {
            phase('recoil');
            res.swings++; res.repelled++; duelState.hits = res.swings;
            ev('wolf:repelled', { wolf: w, x: w.x, z: w.z, ...(responsive ? { responsive: true, hits: res.swings, required: need, final: res.swings >= need } : {}) });
            const side = blowSide(w); pose(body, 'hit', { duration: 0.45, side, heavy: res.swings >= need });   // P8: the driving blow is the heavy one
            const fx = w.x, fz = w.z, bx = fx - dx * 3.2, bz = fz - dz * 3.2;
            await stween(D(0.6), (k, raw) => { const q = HB ? throwP(raw) : k; w.x = lerp(fx, bx, q); w.z = lerp(fz, bz, q); w.roll = Math.sin(raw * Math.PI) * 1.0 * (HB && side < 0 ? -1 : 1); w.lift = impactLift * (1 - raw) + Math.sin(raw * Math.PI) * 0.4; });
            w.roll = 0; w.lift = 0;
          } else if (responsive && (segDist(pl.pos.x, pl.pos.z, sx, sz, ex, ez) > GUARD_BODY || Math.hypot(w.x - pl.pos.x, w.z - pl.pos.z) > GUARD_BODY)) {
            phase('recoil');
            ev('wolf:evaded', { wolf: w, x: w.x, z: w.z, responsive: true });
            // The leap was committed to the old position. Land there, then regroup; dodging earns breathing room, not a hit.
            pose(body, 'cower', { duration: 0.3 });
            await stween(D(0.35), () => {});
          } else {
            phase('grapple');
            const won = await grappleWith(w, body, grapple);
            if (won) { res.repelled++; ev('wolf:repelled', { wolf: w, x: w.x, z: w.z, kick: true }); poseH(body, 'hit', { duration: 0.7, thrown: true, side: blowSide(w) }); }   // P8: shoved off: thrown
            else { res.bites++; res.missed++; fails++; ev('wolf:bite', { wolf: w, x: w.x, z: w.z, target: 'player' }); pose(body, 'bite', { duration: 0.5 }); }
            const fx = w.x, fz = w.z, bx = fx - dx * 3.5, bz = fz - dz * 3.5;
            await stween(D(0.7), (k, raw) => { const q = won && HB ? throwP(raw) : k; w.x = lerp(fx, bx, q); w.z = lerp(fz, bz, q); w.roll = won ? Math.sin(raw * Math.PI) * 0.9 : 0; w.lift = 0; });
            w.roll = 0;
            if (!G.state.fastText) await G.scope.until(() => pl.mode !== 'down', { timeout: 4 });
          }
        }
        // driven off: a yelp, it runs from the ledge
        const fleeTime = HB ? 2.55 : 1.4;
        phase('flee');
        res.result = res.swings >= need ? 'driven' : 'retreated';
        if (res.result === 'driven') { res.driven = 1; ev('wolf:driven', { wolf: w, x: w.x, z: w.z }); }
        poseH(body, 'flee', { duration: fleeTime });
        const away = yawOf(w.x - pl.pos.x, w.z - pl.pos.z), fx = w.x, fz = w.z;
        // Plant the hind feet for the turn, then accelerate up to the gallop clip's 8 m/s.
        await stween(D(fleeTime), (k, raw, fd) => {
          turn(w, away, HB ? 8 : 12, fd);
          const q = HB ? boltP(Math.max(0, (raw * fleeTime - 0.2) / (fleeTime - 0.2))) : k;
          w.x = fx + Math.sin(away) * 14 * q; w.z = fz + Math.cos(away) * 14 * q;
        });
      } finally {
        if (clock) clock.cancel();
        release();
      }
      return res;
    },
    async alphaEnter(speed = 1.1) {
      if (!alphaW) return;
      const pl = G.actors.player.pos; const b = alphaBody;
      const w = alphaW; w.hidden = false; w.ctrl = true; w.stare = false;
      w.x = cx + Math.sin(centerYaw) * (radius + 7); w.z = cz + Math.cos(centerYaw) * (radius + 7);
      let dx = pl.x - w.x, dz = pl.z - w.z; const d0 = Math.hypot(dx, dz) || 1; dx /= d0; dz /= d0;
      const ex = pl.x - dx * 6, ez = pl.z - dz * 6; w.yaw = yawOf(dx, dz);
      b.setVisible(true);
      if (G.state.fastText) { w.x = ex; w.z = ez; await G.scope.sleep(0.1); }
      else {
        await G.scope.task(dt => {
          const rx = ex - w.x, rz = ez - w.z, d = Math.hypot(rx, rz);
          if (d < 0.2) return true;
          const s = Math.min(d, speed * dt); w.x += rx / d * s; w.z += rz / d * s; w.yaw = yawOf(rx, rz); return undefined;
        });
      }
      w.stare = true; if (b.lookAt) b.lookAt(G.actors.player.pos);
    },
    /** C3-18: a feint stops the moment a lunge / flee / clear takes the alpha (generation token) */
    async alphaFeint() {
      if (!alphaW || alphaW.hidden) return;
      const w = alphaW, b = alphaBody, gen = ++alphaGen;
      const live = () => gen === alphaGen;
      const tw = (sec, fn) => { let t = 0; return G.scope.task(dt => { if (!live()) return false; t += dt; const k = Math.min(1, t / sec); fn(k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2); return k >= 1 ? true : undefined; }); };
      ev('wolf:telegraph', { wolf: w, x: w.x, z: w.z, in: 1.2 });
      w.flareT = 1; pose(b, 'crouch', { duration: 1.2 });
      await tw(D(1.2), () => {}); if (!live()) return;
      ev('wolf:lunge', { wolf: w, x: w.x, z: w.z, feint: true }); pose(b, 'lunge', { duration: 0.4 });
      const x0 = w.x, z0 = w.z, pl = G.actors.player.pos; const yaw = yawOf(pl.x - x0, pl.z - z0); const fx = Math.sin(yaw), fz = Math.cos(yaw);
      await tw(D(0.3), k => { w.x = x0 + fx * k; w.z = z0 + fz * k; }); if (!live()) return;
      poseH(b, 'neutral', { duration: 0.25 });                        // P8 fix (review defect 2): it turns back with its mouth shut (the lunge fades out)
      await tw(D(0.7), k => { w.x = x0 + fx * (1 - k); w.z = z0 + fz * (1 - k); }); if (!live()) return;
      w.flareT = 0;
    },
    async alphaLunge() {
      if (!alphaW || alphaW.hidden) return;
      alphaGen++;                                                     // cancels a running feint
      const w = alphaW, b = alphaBody; w.stare = false;
      const pl = G.actors.player.pos, x0 = w.x, z0 = w.z; let dx = pl.x - x0, dz = pl.z - z0; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      const ex = pl.x - dx * 1.2, ez = pl.z - dz * 1.2; w.flareT = 1; w.yaw = yawOf(dx, dz); pose(b, 'lunge', { duration: isHero(b) ? 0.45 : 0.5 });   // (P8 fix: the hero's leap lands with its travel)
      await G.scope.tween(D(0.45), (k, raw) => { w.x = lerp(x0, ex, k); w.z = lerp(z0, ez, k); w.lift = Math.sin(raw * Math.PI) * 0.6; });
      w.lift = 0; ev('wolf:bite', { wolf: w, x: w.x, z: w.z, target: 'player' }); poseH(b, 'bite', { duration: 0.5 });   // P8 fix (review defect 2): the jaw shuts on contact
      await G.scope.sleep(D(0.4));
      await G.scope.tween(D(1.0), k => { w.x = lerp(ex, x0, k); w.z = lerp(ez, z0, k); });
      w.flareT = 0; w.stare = true;
    },
    /** C3-20: idempotent — a second call returns the running flight (or resolves at once once they are gone) */
    flee() {
      if (fleeP) return fleeP;
      if (fled || (!pack.length && !alphaW)) { W.threat = false; W.next = null; return Promise.resolve(); }
      alphaGen++;
      const p = fleeP = (async () => {
        const w = alphaW;
        if (w && !w.hidden) {
          w.stare = false; const pl = G.actors.player.pos; const away = yawOf(w.x - pl.x, w.z - pl.z); w.flareT = 0;
          { let t = 0; await G.scope.task(dt => { t += dt; if (t > D(0.25)) turn(w, away, 8, dt); return t >= D(0.7) ? true : undefined; }); }   // C3-09: he turns away (no snap)
          const fx = Math.sin(away), fz = Math.cos(away);
          const walk = G.state.fastText ? G.scope.sleep(0.1) : G.scope.tween(3.2, (k, raw) => { w.x += fx * 0.06 * (1 + raw * 3); w.z += fz * 0.06 * (1 + raw * 3); });
          const out = (async () => {
            for (const q of pack) { await G.scope.sleep(D(0.5)); await G.scope.tween(D(0.35), k => { q.eyeK = 1 - k; }); q.hidden = true; }
          })();
          await Promise.all([walk, out]);
          w.hidden = true; if (alphaBody) alphaBody.setVisible(false);
        } else {
          for (const q of pack) { await G.scope.sleep(D(0.5)); q.hidden = true; }
        }
        W.threat = false; W.next = null; fled = true;
      })();
      p.then(() => { if (fleeP === p) fleeP = null; }, () => { if (fleeP === p) fleeP = null; });
      return p;
    },
    clear() {
      if (duelRelease) duelRelease();
      alphaGen++;
      for (const w of pack) { w.hidden = true; }
      pack.length = 0;
      for (const b of [skin, alphaBody]) if (b) { if (b.hero) b.setVisible(false); else b.dispose(); }   // (hero bodies stay for the level)
      skin = null; skinOwner = null; skinWaiters = 0; alphaBody = null; alphaW = null; W.next = null; W.threat = false;
      for (let i = 0; i < NSW; i++) swings[i].used = true;
      lunging.length = 0; feinting.length = 0; crouching.length = 0; fleeP = null; fled = false;
      if (duelBody) duelBody.setVisible(false);
      eyes.count = 0; sils.count = 0;
    },
    onBeatEnd() { W.clear(); running.clear(); },
    onLevelUnload() {
      W.clear(); running.clear(); if (duelBody) { duelBody.dispose(); duelBody = null; }
      for (const b of [heroSkin, heroAlpha]) if (b) b.dispose(); heroSkin = heroAlpha = null;
    },
    update(dt) {
      const dd = fightDt(dt);
      wt += dd;
      if (duelState.active) duelState.recovery = G.actors.player.swingRecovery || 0;
      if (duelW && duelB) { const w = duelW; w.pos.x = w.x; w.pos.z = w.z; w.pos.y = G.world.terrain.heightAt(w.x, w.z) + w.lift;   // (the swing marker sits on it)
        const mv = Math.hypot(w.x - w.px, w.z - w.pz); w.px = w.x; w.pz = w.z; w.vel = damp(w.vel, dt > 0 ? mv / Math.max(1e-4, jdt(dt) || dt) : 0, 8, dt); w.flare = damp(w.flare, w.flareT || 0, 6, dt);
        duelB.place(w.x, w.z, w.yaw); duelB.root.position.y += w.lift; duelB.root.rotation.z = w.roll * rollK(duelB); duelB.setSpeed(w.vel > 0.3 ? w.vel : 0); duelB.update(dd); }
      if (!pack.length && !alphaW) return;
      for (let i = 0; i < pack.length; i++) updateWolf(pack[i], dt);
      if (alphaW) {
        const w = alphaW;
        if (w.stare && !w.hidden) { const pl = G.actors.player.pos; w.yaw = dampAng(w.yaw, yawOf(pl.x - w.x, pl.z - w.z), 3, dt); }
        updateWolf(w, dt);
        if (!w.hidden) { alphaBody.place(w.x, w.z, w.yaw); alphaBody.root.position.y += w.lift; alphaBody.setSpeed(w.vel > 0.15 ? w.vel : 0); alphaBody.update(dt); }
      }
      if (skinOwner) { const w = skinOwner; skin.place(w.x, w.z, w.yaw); skin.root.position.y += w.lift; skin.root.rotation.z = w.roll * rollK(skin); skin.setSpeed(w.vel > 0.3 ? w.vel : 0); skin.update(jdt(dt)); }
      render(G.time.now);
    },
  };
  let duelW = null, duelB = null;
  const dampAng = (a, b, l, dt) => a + wrapPi(b - a) * (1 - Math.exp(-l * dt));
  return W;
}
