/**
 * Raiders (p2_combat) — `G.actors.raiders`: the foes of «الفزعة». Humanoid actors (models `raider` / `leader`) holding a sword or a
 * matchlock, with the strike TELEGRAPH (an additive glint at the blade tip + a ground crescent under the attacker pointing at Dhari
 * + the `combat:telegraph` event → a grunt) and the per-foe fight brain that combat.js drives (combat.js owns the attack token).
 *
 *   const foe = raiders.spawn(id, { model: 'raider'|'leader', x, z, yaw, tint?, weapon: 'sword'|'rifle'|null,
 *                                   style: 'basic'|'feinter'|'leader', poise?: 100|160 })        idempotent per id (re-places)
 *   foe.id · foe.actor (humanoid) · foe.pos (live Vector3) · foe.yaw · foe.style · foe.weapon · foe.poise · foe.maxPoise
 *   foe.state   'idle'|'approach'|'circle'|'windup'|'strike'|'recover'|'guard'|'stagger'|'feint'|'down'|'yielded'|'flee'
 *   foe.out     true once down / yielded / fled (never fights again)
 *   foe.goTo(x, z, { speed = 1.4, stop = 0.4 }) → Promise<true>       scripted walk / run (speed > 3 runs); outside a fight
 *   foe.aimAt(target | null)    matchlock raised at a point / Object3D / humanoid (the 'aim' clip held, the gun between both hands)
 *   foe.fire(target?)           (extra) a raider's warning shot: flash + smoke + dust at the target; event 'raider:fire' {foe, x, z}
 *   foe.yield()                 sits up from a fall (or sits down) and yields — looks at Dhari, never fights again ('combat:yield')
 *   foe.flee(from, dist = 30) → Promise   runs away (from {x,z} | Object3D | humanoid), then hides
 *   foe.place(x, z, yaw) · foe.face(yaw) · foe.faceTo(x, z) · foe.lookAt(target) · foe.setVisible(b) · foe.remove()
 *   foe.tip(out)                world position of the blade tip / muzzle → out (Vector3)
 *   raiders.get(id) · raiders.all · raiders.clear()
 * Fight brain (combat.js only): foe.engage(ctx) · foe.disengage() · foe.attack(pattern) · foe.feint() · foe.guard(s) · foe.hurt(dmg)
 *   · foe.stagger(s) · foe.knockDown(dir) — patterns 'slash' | 'double' | 'thrust' (leader) | 'charge' (leader) | 'hitch' (feinter)
 * Timing comes from combat.js TIMING (one table). Strike frames were measured on the generated clips (slash impact 0.55 s, the
 * raider's slash2 fast swing 1.18 s, the leader's thrust 0.86 s): the wind-up plays the raise slowed over the telegraph, then the
 * swing at full speed so the blade meets Dhari exactly when the active window opens.
 * Pools (made at construction): 4 glint sprites, 4 crescents. Four lights forever: none added here.
 */
import * as THREE from 'three';
import { createHumanoid } from './humanoid.js';
import { attachSword, attachHandItem, handPalm, makeStandInSword, RIFLE_PALM } from './sword.js';
import { yawOf, dampAngle, clamp, wrapPi, DEG, pointOf, smoothstep, damp, pushContactFraction } from '../core/math.js';
import { TIMING } from '../systems/combat.js';

export { pushContactFraction } from '../core/math.js';

const MAXF = 4;
const SHOVE_SPEED = 3.2, SHOVE_RECOIL_RATE = 0.9;
/** p6_motion: the sit-up of a yield (Stand_Up1 1.8 → 4.2 s: from the back to seated upright, held) plays at this speed: seated ≈ 1.1 s after the yield */
const YIELD_SITUP = 2.1;
const RIFLE_GRIP = 0.40;
const TIP = { sword: 0.93, rifle: 1.52 };
// measured strike frames (clip seconds): raise from → raised → impact (tools/check_anim.cjs holds each hit to the hand-speed peak ± 2
// frames). p6_motion: slash2 is now a whole backhand (dhari's 97 Left_Slash retargeted by the pipeline), not the last 0.15 s of
// Charged_Slash; shove = the leader's charge impact (220 Shield_Push_Left, trimmed from 0.4 s: the shove peaks at 0.73 s, left hand)
export const CLIP = {
  slash: { from: 0.1, raised: 0.42, hit: 0.53 },
  slash2: { from: 0.57, hit: 0.80 },
  thrust: { from: 0.18, raised: 0.62, hit: 0.75 },   // p6_motion: hit 0.86 → 0.75 = the hand-speed peak (0.74 s; 0.86 was full extension, 3.6 frames late)
  shove: { from: 0.65, hit: 0.73 },
  warcry: { from: 0.2, raised: 0.9 },
  aim: { from: 0.4, hold: [0.62, 1.95], rate: 0.25 },
};
/* p6_motion clips (action → clip table in tools/check_anim.cjs, which proves each exists on raider + leader and that none serves two
 * actions): guard 147 (held) · parry 148 retargeted (the leader catches an open blow) · block Block5 retargeted (a blow lands on his
 * guard) · stagger 179 Hit_Reaction_1 (parried) · heavy 178 'hit' (the counter) · situp Stand_Up1's sit-up (the yield) · backstep 687
 * (a retreat) · aim 104 Side_Shot (matchlock raiders: kneeling, yawed 163°) · the leader's warcry 101 Sword_Shout and shove 220 */
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _z = new THREE.Vector3(), _qi = new THREE.Quaternion();
/** P7-TIMING: the yielded blade's fall (s) and its landing contact (one reused event object) */
const DROP_T = 0.35, DROP = { actor: null, kind: 'drop', foot: null, clip: 'drop', layer: 'prop', in: 0, at: 0, x: 0, z: 0, model: 'sword' };
const swallow = p => { if (p && p.catch) p.catch(() => {}); return p; };
const propStep = { x: 0, z: 0 };

/** Swept ordinary movement with tangent sliding. Three contacts handle a corner without teleporting or looping. */
export function slideAroundProps(x, z, vx, vz, colliders, out) {
  for (let pass = 0; pass < 3; pass++) {
    let fraction = 1, blocker = null;
    for (const c of colliders) {
      const t = pushContactFraction(x, z, vx, vz, c.x, c.z, c.r + 0.35);
      if (t < fraction) { fraction = t; blocker = c; }
    }
    if (!blocker) { x += vx; z += vz; break; }
    const travel = Math.max(0, fraction - 0.001 / (Math.hypot(vx, vz) || 1));
    x += vx * travel; z += vz * travel;
    const nx = x - blocker.x, nz = z - blocker.z, length = Math.hypot(nx, nz) || 1;
    vx *= 1 - fraction; vz *= 1 - fraction;
    const inward = Math.min(0, (vx * nx + vz * nz) / length);
    vx -= inward * nx / length; vz -= inward * nz / length;
    if (Math.hypot(vx, vz) < 1e-6) break;
  }
  out.x = x; out.z = z;
  return out;
}

const CRES_VS = `
attribute vec2 aUV; varying vec2 vUV;
#include <fog_pars_vertex>
void main() { vUV = aUV; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;
const CRES_FS = `
uniform float uFill; uniform float uAlpha; uniform vec3 uBase; uniform vec3 uFront; varying vec2 vUV;
#include <fog_pars_fragment>
void main() {
  float u = vUV.x, v = abs(vUV.y);
  float side = smoothstep(1.0, 0.72, v);
  float filled = step(u, uFill);
  float front = smoothstep(0.16, 0.0, abs(u - uFill)) * step(0.02, uFill);
  float rim = smoothstep(0.1, 0.0, u) + smoothstep(0.9, 1.0, u);
  float a = (filled * 0.5 + front * 0.6 + rim * 0.25) * side * uAlpha;
  if (a < 0.01) discard;
  vec3 c = mix(uBase, uFront, front);
  gl_FragColor = vec4(c, a);
  #include <fog_fragment>
}`;

function crescentGeometry(reach, arc) {
  const N = 14, r0 = 0.55, r1 = reach, half = arc * DEG / 2, pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const a = -half + 2 * half * i / N, s = Math.sin(a), c = Math.cos(a), v = -1 + 2 * i / N;
    pos.push(s * r0, 0, c * r0, s * r1, 0, c * r1); uv.push(0, v, 1, v);
    if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aUV', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
/** p4_combat C2-07: the unguardable blow's FULL ring under the attacker (u = radial 0..1, no side fade) — swapped in for the crescent */
function ringGeometry() {
  const N = 40, r0 = 0.55, r1 = 1.75, pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const a = 2 * Math.PI * i / N, s = Math.sin(a), c = Math.cos(a);
    pos.push(s * r0, 0, c * r0, s * r1, 0, c * r1); uv.push(0, 0, 1, 0);
    if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aUV', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
/** C2-07 telegraph language: AMBER = guard or parry it (every normal blow) · RED full ring + a rising glow + the war cry = it cannot
 *  be guarded, step aside (the leader's charge) · the الفراسة tint = the early glint that help gives (E4-02). Shape and sound carry it
 *  for colour-blind players (crescent vs full ring; the grunt vs the war cry). */
const TELE = {
  amber: { base: [0.78, 0.42, 0.06], front: [1.0, 0.8, 0.36], glint: 0xffc766 },
  red: { base: [0.72, 0.05, 0.03], front: [1.0, 0.3, 0.14], glint: 0xff3b24 },
  firasa: { glint: 0x9fdcff },
};
function glintTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 30); g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(0.18, 'rgba(255,236,170,0.85)'); g.addColorStop(1, 'rgba(255,200,120,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  x.globalCompositeOperation = 'lighter'; x.fillStyle = 'rgba(255,250,225,0.9)';
  x.beginPath(); x.moveTo(32, 1); x.lineTo(35, 29); x.lineTo(63, 32); x.lineTo(35, 35); x.lineTo(32, 63); x.lineTo(29, 35); x.lineTo(1, 32); x.lineTo(29, 29); x.closePath(); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// The leader's low-poly face and beard form one skinned surface, with no jaw bone.
// Mask the lower face in its quantized bind coordinates, before skinning. The coat,
// headwrap and hit-flash material continue to follow the normal character shader.
function fitShout(material, opening) {
  const base = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => key() + '|leader-jaw';
  material.onBeforeCompile = function(shader, renderer) {
    base.call(this, shader, renderer);
    shader.uniforms.uJaw = opening;
    const declarations = 'uniform float uJaw; varying vec3 vFace;\n';
    shader.vertexShader = declarations + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vFace = position;
      float chin = (1.0-smoothstep(.778,.796,position.y)) * smoothstep(.724,.762,position.y)
        * (1.0-smoothstep(.032,.071,abs(position.x))) * smoothstep(.10,.155,position.z);
      transformed.y -= .022 * chin * uJaw;
      transformed.z -= .006 * chin * uJaw;`);
    shader.fragmentShader = declarations + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec2 lip = vec2(vFace.x/.027,(vFace.y-.791+.003*uJaw)/(.002+.007*uJaw));
      float aperture = (1.0-smoothstep(.67,1.0,dot(lip,lip))) * smoothstep(.148,.163,vFace.z);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.026,.009,.008),aperture*uJaw);`);
  };
  material.needsUpdate = true;
}

export function createRaiders(G) {
  const foes = new Map(), all = [];
  // ---- pools (construction time: no lazily created materials)
  const cresGeo = crescentGeometry(TIMING.reach, TIMING.arc), thrustGeo = crescentGeometry(TIMING.thrustReach, TIMING.thrustArc);
  const glintMat = new THREE.SpriteMaterial({ map: glintTexture(), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, fog: false });
  const pool = [];
  for (let i = 0; i < MAXF; i++) {
    const mat = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uFill: { value: 0 }, uAlpha: { value: 0 } }]), vertexShader: CRES_VS, fragmentShader: CRES_FS,
      transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const cres = new THREE.Mesh(cresGeo, mat); cres.renderOrder = 40; cres.frustumCulled = false; cres.visible = false; cres.name = 'crescent' + i; G.scene.add(cres);
    const glint = new THREE.Sprite(glintMat.clone()); glint.renderOrder = 60; glint.visible = false; glint.name = 'glint' + i; glint.scale.set(0.3, 0.3, 1);
    G.scene.add(glint);                 // p4_stable PF-02: parked (hidden) in the scene, so the chapter's warm-up links its program and uploads its map
    pool.push({ cres, glint, used: false });
  }
  // p4_combat C2-07: per-slot colours (added after the pool so its lines stay as they are) and the ring for the charge
  const ringGeo = ringGeometry();
  for (const s of pool) Object.assign(s.cres.material.uniforms, { uBase: { value: new THREE.Vector3(...TELE.amber.base) }, uFront: { value: new THREE.Vector3(...TELE.amber.front) } });
  function teleLook(s, pattern) {
    const red = pattern === 'charge';
    const L = red ? TELE.red : TELE.amber, u = s.cres.material.uniforms;
    u.uBase.value.set(L.base[0], L.base[1], L.base[2]); u.uFront.value.set(L.front[0], L.front[1], L.front[2]);
    s.cres.geometry = red ? ringGeo : pattern === 'thrust' ? thrustGeo : cresGeo; s.glint.material.color.setHex(L.glint);
  }
  const juiceDt = dt => (G.sys.juice ? G.sys.juice.dt(dt) : dt);
  const ev = (n, p) => G.events.emit(n, p);
  const T = () => TIMING;

  function weaponObj(kind) {
    if (!kind) return null;
    const o = G.assets.instance(kind);
    if (o) return o;
    if (kind === 'sword') return makeStandInSword(G);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.55, 0.05), G.shade.patch(new THREE.MeshLambertMaterial({ color: 0x4a2f1b })));
    m.position.y = 1.55 / 2; const g = new THREE.Group(); g.add(m); return g;
  }

  /** @returns the foe handle */
  function make(id, o) {
    const model = o.model || 'raider', style = o.style || (model === 'leader' ? 'leader' : 'basic');
    const actor = createHumanoid(G, model, { name: id, tint: o.tint, shoveSeconds: TIMING.technique.shove.push / SHOVE_SPEED * SHOVE_RECOIL_RATE });
    const guardRng = G.rng.fork('raider-guard-' + id);
    let guardDecisionIn = 0;
    const F = {
      id, model, style, actor, pos: actor.root.position, slot: null,     // the telegraph slot is taken at the wind-up (takeSlot)
      weapon: null, wObj: null, poise: 0, maxPoise: o.poise || (model === 'leader' ? 160 : 100),
      state: 'idle', out: false, engaged: null, visible: true,
      // brain state
      t: 0, phase: 0, pattern: null, tele: 0, hits: 0, struck: 0, ang: 0, ringR: 3, orbit: 1, orbitT: 0, feintT: 0, guardT: 0, chain: 0,
      lastHitT: -99, streak: 0, moveV: 0, vx: 0, vz: 0, aim: null, job: null, downT: 0, slide: 0, slideX: 0, slideZ: 0, charge: null,
      reach: 0, arc: 0, tAct: 0, impactAt: 0, sound: 0,
      get yaw() { return actor.root.rotation.y; },
      place(x, z, yaw) { actor.place(x, z, yaw); putAway(F); },
      face(yaw) { actor.face(yaw, 8); },
      faceTo(x, z) { actor.faceTo(x, z, 8); },
      lookAt(t) { actor.lookAt(t); },
      setVisible(b) { F.visible = !!b; actor.setVisible(!!b); if (!b) { freeSlot(F); putAway(F); } },
      tip(out) { if (!F.wObj) return out.copy(F.pos).setY(F.pos.y + 1.4); F.wObj.updateWorldMatrix(true, false); return out.set(0, TIP[F.weapon] || 0.9, 0).applyMatrix4(F.wObj.matrixWorld); },
      goTo(x, z, { speed = 1.4, stop = 0.4 } = {}) {
        if (F.job) F.job.state = 2;
        const j = F.job = { x, z, speed, stop, state: 0 };
        F.state = 'approach';
        return G.scope.task(() => (j.state ? j.state === 1 : undefined));
      },
      aimAt(target) {
        F.aim = target || null;
        if (target) { actor.play('aim', { fade: 0.3, loop: false, from: CLIP.aim.from }); actor.holdBetween(CLIP.aim.hold[0], CLIP.aim.hold[1], CLIP.aim.rate); F.state = 'idle'; }   // p6_motion: kneeling aim (Side_Shot), held alive
        else actor.play(F.engaged ? 'stance' : 'idle', { fade: 0.4 });
      },
      fire(target) {
        F.tip(_v); if (G.sys.juice) { G.sys.juice.flash(_v); G.sys.juice.smoke(_v); }
        const p = target ? pointOf(target) : null;
        if (p) F.flinch(F.pos.x - p.x, F.pos.z - p.z, 9);                     // p6_motion: the shot's kick through his body (away from the target)
        if (p && G.sys.juice) G.sys.juice.dust({ x: p.x, z: p.z }, 0.6);
        ev('raider:fire', { foe: F, x: _v.x, z: _v.z, tx: p ? p.x : _v.x, tz: p ? p.z : _v.z });
      },
      yield() { if (F.state === 'yielded') return; if (F.state !== 'down') { actor.play('sit', { fade: 0.9 }); } F.downT = Math.max(F.downT, 99); doYield(F); },
      flee(from, dist = 30) {
        hideTele(F); freeSlot(F); F.out = true; F.state = 'flee'; F.aim = null;
        const p = pointOf(from && from.root ? from.root : from || G.actors.player.pos), fx = p.x, fz = p.z;
        let dx = F.pos.x - fx, dz = F.pos.z - fz; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const x = F.pos.x + dx * dist, z = F.pos.z + dz * dist;
        if (F.job) F.job.state = 2;
        const j = F.job = { x, z, speed: 4.2, stop: 0.6, state: 0, flee: true };
        actor.lookAt(null); ev('combat:flee', { foe: F });
        return G.scope.task(() => (j.state ? true : undefined));
      },
      remove() { R.remove(F.id); },
      // ---- fight brain API (combat.js)
      engage(ctx) {
        F.engaged = ctx; F.out = F.state === 'down' || F.state === 'yielded' || F.state === 'flee'; if (F.out) return;
        F.poise = ctx.poiseOf ? ctx.poiseOf(F) : F.maxPoise; F.maxPoise = F.poise;
        F.state = 'approach'; F.t = 0; F.ang = Math.atan2(F.pos.x - ctx.target().x, F.pos.z - ctx.target().z);
        F.ringR = T().ring[0] + G.rng.next() * (T().ring[1] - T().ring[0]); F.orbit = G.rng.next() < 0.5 ? -1 : 1; F.orbitT = 1 + G.rng.next() * 2; F.feintT = 3 + G.rng.next() * 4;
        guardDecisionIn = guardRng.range(0.6, 1.2);
        F.aim = null; if (F.job) { F.job.state = 2; F.job = null; }
        F.pushed = false; F.pushLeft = 0;
        actor.overlay(null); actor.play('stance', { fade: 0.3 });
      },
      disengage() { F.engaged = null; freeSlot(F); if (!F.out) { F.state = 'idle'; actor.play('idle', { fade: 0.5 }); actor.lookAt(null); } },
      get busy() { return F.state === 'windup' || F.state === 'strike' || F.state === 'chain' || F.state === 'recover' || (F.state === 'approach' && !!F.pattern); },
      attack(pattern, windup) {
        if (F.out || !F.engaged) return false;
        F.pattern = pattern; F.state = 'approach'; F.t = 0; F.charge = null; F.struck = 0;
        if (windup !== undefined) beginWindup(F, windup);
        return true;
      },
      feint() { if (F.out || F.busy || F.state === 'guard' || F.state === 'stagger') return; F.state = 'feint'; F.t = 0; actor.play('slash', { fade: 0.15, loop: false, from: CLIP.slash.from, speed: 0.9 }); ev('combat:feint', { foe: F }); },
      guard(sec) { if (F.out || F.busy) return false; F.state = 'guard'; F.guardT = sec; F.t = 0; F.caught = true; actor.play('guard', { fade: TIMING.foeGuardRaise }); return true; },
      considerGuard(dt, distance) {
        if (!TIMING.catch[style] || distance > TIMING.thrustReach) return false;
        guardDecisionIn -= dt;
        if (guardDecisionIn > 0) return false;
        guardDecisionIn = guardRng.range(0.9, 1.4);
        return guardRng.chance(TIMING.catch[style]) && F.guard(guardRng.range(...TIMING.foeGuardHold));
      },
      /** a deflected strike: p6_motion — a blow caught out of his ready stance (TIMING.catch) is a PARRY (148's blade catch); a blow on a
       *  guard he already held is a BLOCK: the guard stays and the blow rocks him back (p6_motion fix: the spine flinch away from Dhari —
       *  Block5 read as a boxer's cover-up with the blade trailing behind him, and no library sword clip absorbs a blow on the guard) */
      deflect() {
        const caught = F.caught && F.t < TIMING.foeGuardRaise + 0.1, p = G.actors.player.pos; F.caught = false;
        if (caught) actor.play('parry', { fade: 0.06, loop: false, from: TIMING.anim.parry.from }); else F.flinch(F.pos.x - p.x, F.pos.z - p.z, 12);
        F.guardT = Math.max(F.guardT, 0.45);
      },
      /** poise damage; returns 'down' | 'flinch' | 'armor' */
      hurt(dmg) {
        if (F.out) return 'out';
        F.poise = Math.max(F.engaged?.sparring ? 1 : 0, F.poise - dmg); F.lastHitT = G.time.now;
        F.streak = G.time.now - F.lastStreakT < 2.2 ? F.streak + 1 : 1; F.lastStreakT = G.time.now;
        if (F.poise <= 0) return 'down';
        // A hit during his guard raise deals full poise damage. If he is still standing, his blade keeps rising.
        // His committed attacks likewise continue through a normal hit.
        if (F.state === 'guard' || F.state === 'windup' || F.state === 'strike' || F.state === 'chain' || (F.state === 'approach' && F.pattern)) return 'armor';
        if (F.state === 'stagger' && F.t < F.staggerT) return 'flinch';            // no re-stagger inside a stagger (no stun-lock)
        F.stagger(0.35); return 'flinch';
      },
      lastStreakT: -99,
      stagger(sec, stepSpeed = 0.9) {
        if (F.out) return;
        hideTele(F); F.pattern = null; F.state = 'stagger'; F.t = 0; F.staggerT = sec;
        F.pushed = false; F.pushLeft = 0; F.staggerStep = stepSpeed;
        actor.play('stagger', { fade: 0.06, loop: false, from: 0.04, speed: sec > 0.5 ? 1.0 : 1.5 });   // p6_motion: Hit_Reaction_1 (the heavy counter keeps 'hit')
      },
      shove(dx, dz, distance) {
        if (F.out) return;
        F.stagger(TIMING.technique.shove.opening);
        const length = Math.hypot(dx, dz) || 1;
        F.pushed = true; F.pushX = dx / length; F.pushZ = dz / length; F.pushLeft = distance; F.heavyT = 0;
        actor.play('shoveRecoil', { fade: 0.05, loop: false, speed: SHOVE_RECOIL_RATE }); F.flinch(dx, dz, 12);
      },
      knockDown(dirX, dirZ) {
        hideTele(F); F.pattern = null; F.out = true; F.state = 'down'; F.t = 0; F.downT = 0; F.aim = null;
        actor.play('down', { fade: 0.1 }); actor.lookAt(null);
        const l = Math.hypot(dirX, dirZ) || 1; F.slideX = dirX / l; F.slideZ = dirZ / l; F.slide = 0;
        if (G.sys.juice) G.sys.juice.dust({ x: F.pos.x, z: F.pos.z }, 0.5);
      },
    };
    // p4_combat C2-02: own body materials made AT SPAWN (the 70 ms emissive flash never clones a material mid-fight; same programs)
    F.mats = []; F.fmats = []; F.flashT = 0; F.flashDur = 0; F.heavyT = 0;   // heavyT: metres of the counter's shove left
    const impactPatch = { value: new THREE.Vector4(0, 0, 0, 0) };
    if (model === 'leader') F.jaw = { value: 0 };
    actor.root.traverse(m => {
      if (!m.isSkinnedMesh || Array.isArray(m.material)) return;
      if (!m.userData.ownMat) { m.material = m.material.clone(); m.material.userData.hsShade = false; G.shade.patch(m.material); m.userData.ownMat = true; F.mats.push(m.material); }
      if (F.jaw) fitShout(m.material, F.jaw);
      if (m.material.emissive) { m.material.userData.hsImpact = impactPatch; F.fmats.push(m.material); }
    });
    F.flash = (sec, at) => {
      if (!F.fmats.length) return;
      if (at) impactPatch.value.set(at.x, at.y, at.z, 0.46);
      else impactPatch.value.set(F.pos.x, F.pos.y + 1.15, F.pos.z, 0.46);
      F.flashT = F.flashDur = sec;
    };
    /** (b) additive spine flinch away from the blow (bx, bz = Dhari → foe): ≈ 7° peak, critically damped, settled in ≈ 0.25 s
     *  (p6_motion fix: done by humanoid.flinch — Dhari's block uses the same bend) */
    F.flinch = (bx, bz, deg = 7) => actor.flinch(yawOf(bx, bz), deg * DEG);
    /** (c) the counter's heavy reaction: the hit clip from its start, a 0.6 m shove, the stagger 0.3 s longer (the window is spent) */
    F.heavy = (bx, bz) => {
      if (F.out) return;
      hideTele(F); F.pattern = null;
      if (F.state === 'stagger') F.staggerT += 0.3; else { F.state = 'stagger'; F.t = 0; F.staggerT = 0.6; }
      F.heavyT = 0.6; actor.play('hit', { fade: 0.04, loop: false, from: 0, speed: 0.85 }); F.flinch(bx, bz, 12);
    };
    attach(F, o.weapon === undefined ? 'sword' : o.weapon);
    actor.realFor = dc => (F.engaged && G.sys.juice ? G.sys.juice.realFor(dc) : dc);   // P7-TIMING: in a fight his contacts run on its clock
    actor.place(o.x || 0, o.z || 0, o.yaw || 0);
    actor.play('idle', { fade: 0 });
    return F;
  }

  function attach(F, kind) {
    if (F.wObj && F.wObj.parent) F.wObj.parent.remove(F.wObj);
    if (F.slot && F.slot.glint.parent) F.slot.glint.parent.remove(F.slot.glint);
    F.weapon = kind || null; F.wObj = weaponObj(kind);
    F.actor.setSwordHand(kind === 'sword');
    if (!F.wObj) return;
    if (kind === 'sword') attachSword(F.actor, F.model, F.wObj);
    else {
      attachHandItem(F.actor, F.model, F.wObj, RIFLE_GRIP, RIFLE_PALM.radius, Math.PI, F.wObj.userData.meta ? RIFLE_PALM.depth : 0);
    }
    if (F.slot) { F.wObj.add(F.slot.glint); F.slot.glint.position.set(0, TIP[kind], 0); }
  }
  function hideTele(F) { if (!F.slot) return; F.slot.cres.visible = false; F.slot.glint.visible = false; F.slot.cres.material.uniforms.uFill.value = 0; }
  /** p2_raid: only a foe who winds up holds a telegraph slot (taken at the wind-up); one who is out (yielded / fled), hidden or
   *  disengaged gives it back — the pool of MAXF serves a whole chapter of waves (1 + 2 + 3 raiders and the leader), and the
   *  hidden r_rifle drivers (the two-miss path) never keep one from wave 3 */
  function freeSlot(F) {
    const s = F.slot; if (!s) return;
    hideTele(F); if (s.glint.parent) s.glint.parent.remove(s.glint);
    s.used = false; F.slot = null;
  }
  function takeSlot(F) {
    const s = pool.find(p => !p.used); if (!s) return;
    s.used = true; F.slot = s;
    if (F.wObj) { F.wObj.add(s.glint); s.glint.position.set(0, TIP[F.weapon] || 0.9, 0); }
  }

  /** p2_raid: the generated 'down' clip dips the head, a hand or the toes under the sand during the fall (the pipeline only fixed
   *  the hips): while a foe falls and sits up, his root is lifted just enough that no joint is under the ground (spine / hips joints
   *  sit ≈ 0.1 m inside the body, the others ≈ 0.05 m) — on the wadi's sloped sand too (the terrain under each joint) */
  const CORE = /Spine|Hips/;
  function groundFall(F) {
    const r = F.actor.root; if (r.parent !== G.scene) return;
    if (!F.bones) { F.bones = []; r.traverse(o => { if (o.isBone) F.bones.push(o); }); }
    const T = G.world.terrain, base = T.heightAt(r.position.x, r.position.z); let lift = 0;
    r.position.y = base; r.updateMatrixWorld(true);
    for (let i = 0; i < F.bones.length; i++) { const b = F.bones[i]; b.getWorldPosition(_w); const need = T.heightAt(_w.x, _w.z) + (CORE.test(b.name) ? 0.1 : 0.05) - _w.y; if (need > lift) lift = need; }
    r.position.y = base + lift; F.lifted = lift > 0;
  }

  function doYield(F) {
    F.out = true; F.state = 'yielded'; hideTele(F); freeSlot(F); F.yieldT = G.time.now;
    // p6_motion: from lying he SITS UP (Stand_Up1's sit-up, held seated) — a fall that had not happened (yield() while standing) sits down
    if (F.actor.clip === 'down') F.actor.play('situp', { fade: 0.35, loop: false, speed: YIELD_SITUP }); else F.actor.play('sit', { fade: 1.1 });
    F.actor.lookAt(G.actors.player.actor || G.actors.player.pos);
    if (F.wObj) dropBlade(F);                                                 // P7-TIMING: the blade falls to the sand (was hidden on this frame)
    ev('combat:yield', { foe: F });
  }
  /** P7-TIMING (sheet B21): the yielded blade leaves his hand and falls ≈ 0.35 s to the sand beside him (or where F.bladeAt(F) → {x, z, q}
   *  says: the duel lays it between them), lying flat; its landing is announced as anim:contact 'drop' when it starts (in = the fall) — the
   *  drop sounds as it lands. It lies by its owner: a chapter that moves him (place) or hides him puts it away (fix stage: the yielded
   *  raiders moved to the rim left six blades in the middle of the arena, and the duel showed the chapter's blade beside his own) */
  function putAway(F) { if (F.wObj && F.wObj.parent === G.scene) F.wObj.visible = false; }
  function dropBlade(F) {
    const o = F.wObj; if (!o || !o.parent || o.parent === G.scene) return;
    o.updateWorldMatrix(true, false); o.matrixWorld.decompose(_v, _q, _x);
    G.scene.add(o); o.position.copy(_v); o.quaternion.copy(_q); o.scale.copy(_x); o.visible = true;
    F.actor.setSwordHand(false);
    const x0 = _v.x, y0 = _v.y, z0 = _v.z, q0 = _q.clone(), yaw = F.actor.yaw + 1.2, at = F.bladeAt ? F.bladeAt(F) : null;
    const tx = at ? at.x : x0 + Math.sin(F.actor.yaw) * 0.25 + Math.cos(F.actor.yaw) * 0.2, tz = at ? at.z : z0 + Math.cos(F.actor.yaw) * 0.25 - Math.sin(F.actor.yaw) * 0.2;
    const ty = G.world.terrain.heightAt(tx, tz) + 0.02, qT = at && at.q ? at.q : new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, yaw, 0.08, 'YXZ'));
    const d = G.state.fastText ? 0.05 : DROP_T;
    DROP.x = tx; DROP.z = tz; DROP.in = d; DROP.at = G.time.now + d; DROP.actor = F; G.events.emit('anim:contact', DROP);
    const p = G.scope.tween(d, k => { o.position.set(x0 + (tx - x0) * k, y0 + (ty - y0) * k * k, z0 + (tz - z0) * k); o.quaternion.slerpQuaternions(q0, qT, Math.min(1, k * 1.3)); });
    if (p && p.catch) p.catch(() => {});
  }

  // ------------------------------------------------------------------------------------------------ per-foe tick
  function strikeSpec(F, kind) {
    const Tm = T();
    if (kind === 'thrust') { F.reach = Tm.thrustReach; F.arc = Tm.thrustArc; } else { F.reach = Tm.reach; F.arc = Tm.arc; }
  }
  /** the wind-up length for this foe now (help, morale, style) */
  function teleOf(F) {
    const Tm = T(), r = Tm.tele[F.style] || Tm.tele.basic, ctx = F.engaged;
    let t = r[0] + G.rng.next() * (r[1] - r[0]);
    if (ctx) t += (ctx.teleAdd ? ctx.teleAdd(F) : 0);
    if (F.ringTactics && F.pattern === 'thrust') t += F.ringTactics.telegraph;
    return t;
  }
  function beginWindup(F, windup) {
    const Tm = T(), pat = F.pattern, ctx = F.engaged;
    F.state = 'windup'; F.t = 0; F.tele = windup ?? (pat === 'charge' ? Tm.charge.crouch + (ctx && ctx.teleAdd ? ctx.teleAdd(F) : 0) : teleOf(F) + (pat === 'hitch' ? Tm.hitch : 0));
    F.hits = pat === 'double' ? 2 : 1; F.struck = 0;
    strikeSpec(F, pat === 'thrust' ? 'thrust' : 'slash');
    const tgt = ctx.target();
    // p6_motion: the charge's crouch is the war cry (101 Sword_Shout: the blade goes up over his head as the crouch ends)
    if (pat === 'charge') { const W = CLIP.warcry; F.actor.play('warcry', { fade: 0.2, loop: false, from: W.from, speed: (W.raised - W.from) / Math.max(0.3, F.tele) }); }
    else {
      const c = pat === 'thrust' ? CLIP.thrust : CLIP.slash;
      // The leader's sweeping blade reaches the guard after the hand-speed peak.
      // The hitch already advances the clip during its hold. Keep the aim and
      // gameplay tell on raiseEnd while the animation releases earlier.
      const holdTravel = pat === 'hitch' ? Tm.hitch * 0.08 : 0;
      const contactLead = F.style === 'leader' && pat !== 'thrust' ? 0.095 - holdTravel : 0;
      const raiseT = Math.max(0.12, F.tele - (c.hit - c.raised) - (pat === 'hitch' ? Tm.hitch : 0));
      F.poseRelease = Math.max(0.12, raiseT - contactLead);
      F.actor.play(pat === 'thrust' ? 'thrust' : 'slash', { fade: 0.12, loop: false, from: c.from, speed: (c.raised - c.from) / F.poseRelease });
      F.raiseEnd = raiseT;
    }
    if (!F.slot) takeSlot(F);
    F.lead = ctx.helpLead ? Math.min(F.tele * 0.5, ctx.helpLead(F)) : 0;     // E4-02: the help shows as an early glint (الفراسة tint)
    if (F.slot) { teleLook(F.slot, pat); F.slot.glint.visible = true; F.slot.cres.visible = true; }
    F.impactAt = G.time.now + F.tele;
    // `in` = seconds until the blow lands; the charge lands after the crouch AND the run (constant speed, from here to his reach)
    const lands = pat === 'charge' ? F.tele + 0.04 + Math.max(0, Math.hypot(tgt.x - F.pos.x, tgt.z - F.pos.z) - Tm.charge.hit) / Tm.charge.speed : F.tele;   // +0.04: the run starts a couple of ticks after the crouch (measured)
    ev('combat:telegraph', { foe: F, in: lands, kind: pat });
    if (pat === 'charge') { F.shoutAge = 0; ev('combat:shout', { foe: F }); }
  }
  function tickFoe(F, dt) {
    const ctx = F.engaged, Tm = T();
    if (F.state === 'down') {                                                  // the fall slides the root back (travel.down ≈ 0.85 m)
      F.downT += dt;
      const k = smoothstep(0.15, 0.85, F.downT), d = k * 0.85 - F.slide; F.slide += d;
      if (d > 0) { F.actor.place(F.pos.x + F.slideX * d, F.pos.z + F.slideZ * d); }
      if (F.downT > 0.85 && F.downT - dt <= 0.85 && G.sys.juice) { G.sys.juice.dust({ x: F.pos.x, z: F.pos.z }, 0.7); ev('combat:bodyfall', { foe: F, x: F.pos.x, z: F.pos.z }); }
      if (F.downT >= Tm.yieldAfter) doYield(F);
      return;
    }
    if (F.state === 'yielded') return;
    if (F.job) { tickJob(F, dt); return; }
    if (!ctx) { if (F.aim) { const p = pointOf(F.aim.root ? F.aim.root : F.aim); F.actor.face(yawOf(p.x - F.pos.x, p.z - F.pos.z), 6); } return; }
    const tgt = ctx.target(), dx = tgt.x - F.pos.x, dz = tgt.z - F.pos.z, dist = Math.hypot(dx, dz) || 1e-3, toT = yawOf(dx, dz);
    F.t += dt;
    if (F.ringTactics) F.ringTactics.update(dt);
    let want = 0, mx = 0, mz = 0, faceYaw = toT, faceRate = 7;
    switch (F.state) {
      case 'approach': {
        if (F.pattern) {                                                       // the token holder closes in to strike distance
          const need = F.pattern === 'charge' ? Tm.charge.from : Tm.strikeAt;
          if (F.pattern === 'charge' ? Math.abs(dist - need) < 0.6 : dist <= need + 0.05) { beginWindup(F); break; }
          want = F.pattern === 'charge' && dist < need ? -1.6 : (dist > 6 ? 3.6 : 1.5);
          mx = dx / dist; mz = dz / dist;
          if (want < 0) { faceYaw = toT; } else if (want > 2) faceYaw = yawOf(dx, dz);
          if (F.t > 4) beginWindup(F);                                         // never stall the fight
          break;
        }
        // to the ring
        if (dist > (F.hangBack || F.ringR) + 0.5) { want = dist > 7 + (F.hangBack ? 6 : 0) ? 3.6 : 1.4; mx = dx / dist; mz = dz / dist; if (want > 2) faceYaw = toT; }
        else { F.state = 'circle'; F.t = 0; }
        break;
      }
      case 'circle': {
        if (F.considerGuard(dt, dist)) break;
        F.orbitT -= dt; if (F.orbitT <= 0) { F.orbitT = 1.5 + G.rng.next() * 2.5; if (G.rng.next() < 0.35) F.orbit = -F.orbit; F.pause = G.rng.next() < 0.3 ? 0.8 : 0; }
        if (F.pause > 0) F.pause -= dt;
        // tangential drift + radial correction toward the ring + separation from the other foes
        const ringR = F.hangBack || F.ringR, tx = -dz / dist * F.orbit, tz = dx / dist * F.orbit, rad = clamp(dist - ringR, -1, 1);
        mx = (F.pause > 0 ? 0 : tx * 0.55) + dx / dist * rad * 0.9; mz = (F.pause > 0 ? 0 : tz * 0.55) + dz / dist * rad * 0.9;
        for (let i = 0; i < all.length; i++) {
          const o = all[i]; if (o === F || o.out || !o.engaged) continue;
          const ox = F.pos.x - o.pos.x, oz = F.pos.z - o.pos.z, od = Math.hypot(ox, oz);
          if (od < 1.8 && od > 1e-3) { mx += ox / od * (1.8 - od) * 1.4; mz += oz / od * (1.8 - od) * 1.4; }
        }
        const ml = Math.hypot(mx, mz); want = Math.min(1.1, ml); if (ml > 1e-3) { mx /= ml; mz /= ml; }
        F.feintT -= dt;
        if (F.feintT <= 0) { F.feintT = (F.style === 'feinter' ? 2.5 : 5) + G.rng.next() * 4; if (!ctx.isAttacker(F) && ctx.mayFeint(F)) F.feint(); }
        break;
      }
      case 'feint': {                                                          // a step in, the blade up, no glint — then back off
        if (F.t < 0.3) { want = 1.2; mx = dx / dist; mz = dz / dist; }
        else if (F.t > 0.55 && F.t < 0.9) { want = 1.0; mx = -dx / dist; mz = -dz / dist; }
        if (F.t >= 0.32 && F.t - dt < 0.32) F.actor.retime(-0.9);          // p6_motion: the raise taken back (the same frames backwards), not frozen
        if (F.t >= 0.6 && F.t - dt < 0.6) F.actor.play('stance', { fade: 0.35 });
        if (F.t >= 0.95) { F.state = 'circle'; F.t = 0; }
        break;
      }
      case 'windup': {
        const k = F.t / F.tele;
        if (F.pattern === 'charge') {
          faceRate = 10;
          if (F.t >= F.tele) {                                                 // the run: locked on Dhari's spot, a little homing
            F.state = 'strike'; F.t = 0; F.charge = { x: tgt.x, z: tgt.z, done: false, len: 0 };
            hideTele(F); ev('combat:strike', { foe: F, kind: 'charge' });
          }
          break;
        }
        if (F.pattern === 'hitch' && F.t >= F.poseRelease && F.t - dt < F.poseRelease) F.actor.retime(0.08);              // the hitch: a held breath (p6_motion: barely moving, never a frozen frame)
        if (F.pattern === 'hitch' && F.t >= F.poseRelease + Tm.hitch && F.t - dt < F.poseRelease + Tm.hitch) F.actor.retime(1);
        if (F.pattern !== 'hitch' && F.t >= F.poseRelease && F.t - dt < F.poseRelease) F.actor.retime(1);
        // The fitted leader sweep crosses a front-facing guard at 634 ms. Further
        // along its arc the contact advances 36 ms per radian of target bearing.
        if (F.actor.modelId === 'leader' && F.weapon === 'sword' && F.pattern !== 'thrust' && F.tele - F.t <= 0.11) {
          let rate = 1;
          if (G.sys.combat?.player?.state === 'guard' && G.actors.player.item === 'sword') {
            const bearing = clamp(wrapPi(toT - F.yaw), -0.65, 0.65);
            const contact = 0.634 + 0.036 * bearing;
            // The pose entering the active step is the one held during hit-stop.
            const remaining = Math.max(1, 1 + Math.ceil((F.tele - F.t) / dt)) * dt;
            rate = clamp((contact - F.actor.clipTime) / remaining, 0.65, 1.35);
          }
          F.actor.retime(rate);
        }
        // A thrust reaches furthest. Once he sets its line, an ordinary sidestep can clear the point.
        // A sweep carries more width and can still turn until the blade starts down.
        const commitAt = F.pattern === 'thrust' ? F.tele * 0.25 : F.raiseEnd + (F.pattern === 'hitch' ? Tm.hitch : 0);
        faceRate = F.t >= commitAt ? 0 : k < 0.7 ? 8 : 2;
        if (F.t >= F.tele) { F.state = 'strike'; F.t = 0; F.struck++; F.tAct = 0; hideTele(F); ev('combat:strike', { foe: F, kind: F.pattern }); }
        break;
      }
      case 'strike': {
        if (F.pattern === 'charge') {
          const c = F.charge, cx = c.x - F.pos.x, cz = c.z - F.pos.z, cd = Math.hypot(cx, cz);
          c.x += (tgt.x - c.x) * Math.min(1, dt * 0.8); c.z += (tgt.z - c.z) * Math.min(1, dt * 0.8);   // slight homing
          want = Tm.charge.speed; mx = cx / (cd || 1); mz = cz / (cd || 1); faceYaw = yawOf(cx, cz); faceRate = 12;
          c.len += want * dt;
          // p6_motion: the impact — his shoulder and arm drive through (fix: the shove starts its 0.08 s before reach, so its left-hand peak
          // meets the hit instead of arriving 2.4 frames after it)
          if (!c.sh && dist < Tm.charge.hit + want * (CLIP.shove.hit - CLIP.shove.from)) { c.sh = 1; F.actor.play('shove', { fade: 0.08, loop: false, from: CLIP.shove.from }); }
          if (!c.done && dist < Tm.charge.hit) { c.done = true; ctx.onActive(F, 'charge'); }
          if (c.done || cd < 0.3 || c.len > Tm.charge.from + 3) {
            if (!c.done) { ctx.onActive(F, 'pass'); F.actor.play('stance', { fade: 0.25 }); }
            F.state = 'recover'; F.t = 0;
          }
          break;
        }
        if (F.tAct === 0 && F.actor.modelId === 'leader' && F.weapon === 'sword' && F.struck === 1 && F.pattern !== 'thrust') {
          F.actor.retime(1);
        }
        F.tAct += dt; faceRate = 0;
        ctx.onActive(F, F.pattern === 'thrust' ? 'thrust' : 'slash');                // combat resolves once per strike, inside the window
        if (F.tAct >= Tm.active) {
          // p6_motion fix: slash2 starts as the chain starts, from where its impact lands as the chain ends (the old start offset came out
          // at −1e−16 with the new clip, so the test after the first tick never fired and the backhand never played)
          if (F.struck < F.hits) { F.state = 'chain'; F.t = 0; F.actor.play('slash2', { fade: 0.08, loop: false, from: Math.max(0, CLIP.slash2.hit - Tm.double + Tm.active) }); }
          else { F.state = 'recover'; F.t = 0; }
        }
        break;
      }
      case 'chain': {                                                          // double: slash → slash2, 0.35 s between the impacts
        faceRate = 3;
        if (F.t >= Tm.double - Tm.active) { F.state = 'strike'; F.t = 0; F.tAct = 0; F.struck++; ev('combat:strike', { foe: F, kind: 'slash2' }); }
        break;
      }
      case 'recover': {
        faceRate = 1.5;
        if (F.t >= Tm.recover * 0.7 && F.t - dt < Tm.recover * 0.7) F.actor.play('stance', { fade: 0.3 });
        if (F.t >= Tm.recover) { F.pattern = null; F.state = 'circle'; F.t = 0; ctx.release(F); }
        break;
      }
      case 'guard': {
        F.guardT -= dt; faceRate = 9;
        if (F.guardT <= 0) { F.state = 'circle'; F.t = 0; F.actor.play('stance', { fade: 0.25 }); }
        else if (F.ringTactics?.recovering) {
          const step = F.ringTactics; want = Math.hypot(step.x, step.z);
          if (want) { mx = step.x / want; mz = step.z / want; }
        }
        break;
      }
      case 'stagger': {
        faceRate = 0; want = F.t < 0.25 ? (F.staggerStep ?? 0.9) : 0; mx = -dx / dist; mz = -dz / dist;   // parry opens the blade; a landed hit pushes the body
        if (F.pushed) {
          if (F.pushLeft <= 0 && F.actor.clip === 'shoveRecoil') {
            F.actor.play('hit', { fade: 0.16, loop: false, from: F.actor.clipTime, speed: SHOVE_RECOIL_RATE });
          }
          const s = Math.min(F.pushLeft, SHOVE_SPEED * dt); F.pushLeft -= s;
          want = dt > 0 ? s / dt : 0; mx = F.pushX; mz = F.pushZ;
        } else if (F.heavyT > 0) { const s = Math.min(F.heavyT, 2.4 * dt); F.heavyT -= s; want += dt > 0 ? s / dt : 0; }   // a counter: exactly 0.6 m more at any rate
        if (F.t >= F.staggerT) {
          const g = F.pendingGuard; F.pendingGuard = 0; F.state = 'circle'; F.t = 0;
          if (!(g && F.guard(1.1))) F.actor.play('stance', { fade: 0.2 });   // he may come up guarding
          if (ctx.isAttacker(F)) ctx.release(F);
        }
        break;
      }
      default: break;
    }
    // move: keep inside the arena, never inside Dhari (want < 0 = backing off along −m)
    if (want !== 0 && F.state !== 'down') {
      if (want < 0) { mx = -mx; mz = -mz; }
      const v = Math.abs(want);
      let nx = F.pos.x + mx * v * dt, nz = F.pos.z + mz * v * dt;
      if (F.pushed && F.state === 'stagger') {
        const sx = nx - F.pos.x, sz = nz - F.pos.z;
        let fraction = 1, other = null;
        for (const c of G.world.props.colliders) {
          const t = pushContactFraction(F.pos.x, F.pos.z, sx, sz, c.x, c.z, c.r + 0.35);
          if (t < fraction) { fraction = t; other = null; }
        }
        for (const o of all) if (o !== F && !o.out && o.visible && o.engaged === ctx) {
          const t = pushContactFraction(F.pos.x, F.pos.z, sx, sz, o.pos.x, o.pos.z, 0.8);
          if (t < fraction) { fraction = t; other = o; }
        }
        if (fraction < 1) {
          nx = F.pos.x + sx * Math.max(0, fraction - 0.01); nz = F.pos.z + sz * Math.max(0, fraction - 0.01); F.pushLeft = 0;
          if (other) {
            other.pendingGuard = 0; other.riposteAt = 0; other.stagger(0.4); ctx.release(other);
            ev('combat:bump', { foe: F, other });
          }
        }
      } else {
        slideAroundProps(F.pos.x, F.pos.z, nx - F.pos.x, nz - F.pos.z, G.world.props.colliders, propStep);
        nx = propStep.x; nz = propStep.z;
      }
      const ax = nx - tgt.x, az = nz - tgt.z, ad = Math.hypot(ax, az), minD = F.pattern === 'charge' ? 0.7 : 1.05;
      if (ad < minD && ad > 1e-3) { nx = tgt.x + ax / ad * minD; nz = tgt.z + az / ad * minD; }
      const A = ctx.arena;
      if (A) { const ex = nx - A.cx, ez = nz - A.cz, ed = Math.hypot(ex, ez); if (ed > A.r + 1.5) { nx = A.cx + ex / ed * (A.r + 1.5); nz = A.cz + ez / ed * (A.r + 1.5); } }
      const mv = Math.hypot(nx - F.pos.x, nz - F.pos.z); F.moveV = damp(F.moveV, dt > 0 ? mv / dt : 0, 10, dt);
      F.actor.place(nx, nz);
      // body: up to 50° toward the walk (head keeps Dhari); a run faces the run; a retreat walks the cycle backwards
      const my = yawOf(mx, mz), rel = wrapPi(my - toT);
      if (v > 2.2 || F.pattern === 'charge' && F.state === 'strike') faceYaw = my;
      else if (Math.abs(rel) > 2.0) { faceYaw = toT + clamp(wrapPi(rel - Math.PI), -0.6, 0.6); F.back = true; }
      else { faceYaw = toT + clamp(rel, -0.87, 0.87) * Math.min(1, F.moveV / 0.5); F.back = false; }
    } else { F.moveV = damp(F.moveV, 0, 10, dt); F.back = false; }
    const movingGuard = F.state === 'guard' && F.ringTactics?.recovering && want > 0;
    if (F.ringTactics && F.actor.overlayClip === 'guard' && !movingGuard) {
      F.actor.overlay(null, { fade: .06 });
      if (F.state === 'guard') F.actor.play('guard', { fade: .1 });
    }
    const locoOK = F.state === 'approach' || F.state === 'circle' || (F.state === 'strike' && F.pattern === 'charge' && !F.charge.sh) || (F.state === 'feint' && (F.t < 0.3 || F.t > 0.55)) || F.state === 'stagger';
    if (movingGuard) {
      F.actor.locomotion(F.back ? -F.moveV : F.moveV);
      if (F.actor.overlayClip !== 'guard') F.actor.overlay('guard', { fade: .1 });
    } else if (locoOK && F.state !== 'stagger' && F.state !== 'feint') {
      if (F.moveV > 0.12 || F.state === 'approach' || F.pattern === 'charge') { F.actor.locomotion(F.back ? -F.moveV : F.moveV); if (F.actor.overlayClip !== 'stance' && F.moveV < 2.5) F.actor.overlay('stance', { fade: 0.3 }); else if (F.moveV >= 2.5 && F.actor.overlayClip) F.actor.overlay(null, { fade: 0.2 }); }
      else if (F.actor.clip !== 'stance') { F.actor.overlay(null, { fade: 0.25 }); F.actor.play('stance', { fade: 0.3 }); }
    } else if (F.actor.overlayClip && (F.state === 'windup' || F.state === 'strike' || F.state === 'guard' || F.state === 'recover' || F.state === 'chain')) F.actor.overlay(null, { fade: 0.1 });
    F.actor.root.rotation.y = faceRate > 0 ? dampAngle(F.actor.root.rotation.y, faceYaw, faceRate, dt) : F.actor.root.rotation.y;
    F.actor.lookAt(G.actors.player.actor);
    // telegraph visuals
    if (F.slot && F.state === 'windup') {
      const k = clamp(F.t / F.tele, 0, 1), c = F.slot.cres;
      c.position.set(F.pos.x, G.world.terrain.heightAt(F.pos.x, F.pos.z) + 0.05, F.pos.z); c.rotation.y = F.yaw;
      c.material.uniforms.uFill.value = k; c.material.uniforms.uAlpha.value = Math.min(1, F.t * 8);
      const g = F.slot.glint, pulse = 0.75 + 0.25 * Math.sin(F.t * 26), red = F.pattern === 'charge', early = F.t < F.lead;
      const s = (red ? 0.4 + 0.8 * k : 0.26 + 0.34 * k * k) * pulse * (F.pattern === 'hitch' && F.t > F.raiseEnd && F.t < F.raiseEnd + T().hitch ? 0.55 : 1);
      g.scale.set(s, s, 1); g.material.opacity = Math.min(1, red ? 0.3 + 0.7 * k : 0.35 + F.t * 12);   // red: a glow that rises to the run
      if (!red) g.material.color.setHex(early ? TELE.firasa.glint : TELE.amber.glint);
      if (early) c.material.uniforms.uAlpha.value *= 0.35;
      g.material.rotation = F.t * 2.2;
    }
  }
  function tickJob(F, dt) {
    const j = F.job, dx = j.x - F.pos.x, dz = j.z - F.pos.z, d = Math.hypot(dx, dz);
    if (d <= j.stop || G.state.fastText) {
      if (G.state.fastText && d > j.stop) F.actor.place(j.x, j.z);
      j.state = 1; F.job = null; F.moveV = 0;
      if (j.flee) { F.setVisible(false); F.state = 'flee'; return; }
      F.state = F.engaged ? 'circle' : 'idle'; F.actor.locomotion(0); if (!F.engaged) F.actor.play('idle', { fade: 0.4 });
      return;
    }
    const v = Math.min(j.speed, 0.6 + d * 2), nx = F.pos.x + dx / d * v * dt, nz = F.pos.z + dz / d * v * dt;
    F.actor.place(nx, nz); F.moveV = v; F.actor.face(yawOf(dx, dz), 10); F.actor.locomotion(v);
    if (F.actor.overlayClip) F.actor.overlay(null, { fade: 0.2 });
  }
  /** p4_combat C2-01 / C2-02, after the actor update (the mixer re-poses every tick, so nothing piles up): the hit-stop shake of the
   *  victim (±1.5 cm sideways, the sign flips every rendered frame) and the emissive flash (real time); the additive spine flinch is
   *  humanoid.flinch (p6_motion fix) */
  function feel(F, dt) {
    const J = G.sys.juice, inst = F.actor.root.children[0];
    const off = J ? J.victimOffset(F) : 0;
    if (off && inst) inst.position.x += off;
    if (F.flashT > 0) {
      F.flashT = Math.max(0, F.flashT - dt); const k = F.flashT / (F.flashDur || 1);
      for (let i = 0; i < F.fmats.length; i++) F.fmats[i].emissive.setRGB(0.31 * k, 0.18 * k, 0.075 * k);
    }
  }
  /** a matchlock held in the aim pose: barrel from the right palm through the left hand */
  function fitRifle(F) {
    if (!F.wObj || F.weapon !== 'rifle') return;
    const grip = F.actor.socket('gripR'), lh = F.actor.socket('handL');
    const depth = F.wObj.userData.meta ? RIFLE_PALM.depth : 0;
    if (!F.aim) { F.wObj.rotation.set(0, Math.PI, 0); handPalm(F.model, F.wObj.position, RIFLE_PALM.radius).y -= RIFLE_GRIP; F.wObj.position.z += depth; return; }
    grip.updateWorldMatrix(true, false); grip.localToWorld(handPalm(F.model, _v, RIFLE_PALM.radius)); lh.getWorldPosition(_w);
    _w.sub(_v); if (_w.lengthSq() < 1e-6) return; _w.normalize();
    _z.set(0, 1, 0).addScaledVector(_w, -_w.y).normalize(); if (_z.lengthSq() < 0.5) _z.set(0, 0, 1);
    _x.crossVectors(_w, _z);
    _m.makeBasis(_x, _w, _z); _q.setFromRotationMatrix(_m);
    grip.getWorldQuaternion(_qi).invert(); _q.premultiply(_qi);
    F.wObj.quaternion.copy(_q); _v.set(0, -RIFLE_GRIP, -depth).applyQuaternion(_q); F.wObj.position.copy(_v).add(handPalm(F.model, _w, RIFLE_PALM.radius));
  }

  const R = {
    get all() { return all; },
    get(id) { return foes.get(id) || null; },
    spawn(id, o = {}) {
      let F = foes.get(id);
      if (F) {
        if ((o.weapon !== undefined && o.weapon !== F.weapon) || (F.wObj && F.wObj.parent === G.scene)) attach(F, o.weapon !== undefined ? o.weapon : F.weapon);
        if (o.tint !== undefined) F.actor.setTint(o.tint);
        F.place(o.x !== undefined ? o.x : F.pos.x, o.z !== undefined ? o.z : F.pos.z, o.yaw); F.setVisible(true);
        return F;
      }
      F = make(id, o); foes.set(id, F); all.push(F); return F;
    },
    remove(id) {
      const F = foes.get(id); if (!F) return;
      if (F.job) F.job.state = 2;
      freeSlot(F);
      for (const m of F.mats) m.dispose();                                    // p4_combat: the spawn clones (C2-02)
      if (F.wObj && F.wObj.parent === G.scene) G.scene.remove(F.wObj);          // P7: a blade he dropped on yielding
      F.actor.dispose(); foes.delete(id); const i = all.indexOf(F); if (i >= 0) all.splice(i, 1);
    },
    clear() { for (const id of Array.from(foes.keys())) R.remove(id); },
    onLevelUnload() { R.clear(); },
    update(dt) {
      for (let i = 0; i < all.length; i++) {
        const F = all[i]; if (!F.visible && F.state === 'flee' && !F.job) continue;
        if (F.state === 'yielded' && G.time.now - F.yieldT > 2.5 && !F.lifted) continue;   // p2_raid: his sit has settled — the pose holds, no more animation cost
        const d = F.engaged ? (G.state.mode === 'play' && G.actors.player.mode !== 'scripted' ? juiceDt(dt) : 0) : dt;   // a dialogue / cinematic / scripted hero freezes a fight
        if (F.stepContact) {
          // Hold the pose Dhari reached until the combat clock resumes, then play the full recoil.
          if (F.stepContact.at === G.time.now || !d) {
            const mesh = F.actor.root.children[0];
            if (mesh) mesh.position.x = F.stepContact.meshX; // feel adds this frame's shake to the unshaken pose
            feel(F, dt); continue;
          }
          F.stepContact = null;
        }
        const wasStriking = F.state === 'strike';
        if (d > 0) tickFoe(F, d);
        if (F.jaw && F.shoutAge != null) {
          const t = F.shoutAge += d;
          // The recorded voice rises at once, peaks at .3s and trails to room tone.
          F.jaw.value = Math.max(0, Math.min(1, t / .11, (.83 - t) / .48));
          if (!F.jaw.value && t >= .83) F.shoutAge = null;
        }
        // A parry can start hit-stop inside tickFoe. Hold the visible catch
        // before the remaining time from this tick blends toward recoil.
        const caught = wasStriking && F.state === 'stagger' && G.sys.juice?.enabled;
        F.actor.update(caught ? 0 : d);
        feel(F, dt);
        if (F.state === 'down' || (F.state === 'yielded' && G.time.now - F.yieldT < 1.5)) groundFall(F);   // p2_raid
        else if (F.lifted) { F.lifted = false; F.actor.root.position.y = G.world.terrain.heightAt(F.pos.x, F.pos.z); }
        if (F.weapon === 'rifle') fitRifle(F);
      }
    },
  };
  return R;
}
