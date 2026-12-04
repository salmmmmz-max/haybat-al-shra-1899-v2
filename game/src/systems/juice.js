/**
 * Juice (p2_combat) — `G.sys.juice`: the feel layer of the fights. Everything here is sim-time safe and allocation-free per frame.
 *
 *   juice.hitStop(ms = 60, victim?)          p4_combat C2-01: freeze the COMBAT clock for `ms` of UNSCALED sim time (the freeze is
 *                                            consumed from each tick's dt, the remainder of the last tick carried into the fight:
 *                                            the same ms at 20 / 30 / 60 / 120 Hz). `victim` (a raider handle): its body shakes
 *                                            sideways ±1.5 cm, the sign flipping every rendered frame, decaying with the freeze
 *                                            (juice.victimOffset(F) → metres; raiders.js adds it after the actor update)
 *   juice.slowmo(scale = 0.3, seconds = 0.25) combat clock at `scale` for `seconds` of (unscaled) sim time — after any freeze
 *   juice.shake(trauma 0..1)                 camera shake: adds trauma to juice.shaker (systems/shake.js, trauma², smooth noise)
 *   juice.sparks(at {x,y,z}, dir {x,y,z} | null, n = 14)   blade-clash sparks (ONE pooled additive Points, 64 sparks)
 *   juice.bladeContact(foe, player, kind)               short block, outward deflection or two-sided parry at the blade
 *   juice.clothImpact(at, attacker, target, heavy)       local grains of dust leaving a robe at the point of impact
 *   juice.scuff(actor, yaw)                               a missed swing brushes sand beneath the pivot foot
 *   juice.dust(at {x,z} | {x,y,z}, strength 0..1)        dust burst on dodges / falls / shots (ONE pooled Points, 96 grains)
 *   juice.smoke(at {x,y,z})                  a grey powder puff (the matchlock) — the dust pool, slower and greyer
 *   juice.flash(at {x,y,z}, seconds = 0.07)  one additive muzzle flash sprite
 *   juice.haptic(ms | [ms…])                 navigator.vibrate — Android only (never on iOS / desktop), respects settings.haptics
 *   juice.scale     the combat clock scale this tick: 0 during a hit-stop, the slow-mo scale, else 1 (a tick that ends a freeze or a
 *                   slow-mo is partial: the fraction of the tick the fight really advanced) · juice.slow = the slow-mo factor now
 *   juice.realFor(dc)  P7: real seconds until the combat clock has advanced dc (freeze left + slow-mo + 1:1)
 *   juice.dt(dt)    dt × scale — combat.js, raiders.js and wolves.js advance their fights with it (the world, the camera and the
 *                   UI keep real speed: a hit-stop freezes the two fighters, not the sky)
 *   juice.previewDt(dt)  same clock advance for a scope running before this tick's juice.update; does not consume time
 *   juice.enabled   false under ?test=1 until a test sets it true: then hitStop / slowmo / shake / haptic are no-ops and the
 *                   scale stays 1, so the deterministic checks never depend on the feel layer (particles still spawn: harmless)
 *   juice.stats     counters for the checks { hitStops, stopTicks (ticks touched by a freeze), stopMs (frozen ms), slowmos, sparks, dust,
 *                   haptics, vibrated }
 * The kernel loop is not touched: the combat clock is local (`dt(dt)`), owned here.
 */
import * as THREE from 'three';
import { SHADE_PARS_FRAGMENT, SHADE_FRAGMENT } from '../core/shade.js';
import { createShake } from './shake.js';

const NS = 64, ND = 96;
const VS = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying float vAlpha; varying vec3 vColor;
uniform float uScale;
attribute vec3 aAxis;
varying vec2 vAxis;
#include <fog_pars_vertex>
void main() {
  vAlpha = aAlpha; vColor = aColor;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aAlpha > 0.003 ? aSize * uScale / max(0.3, -mvPosition.z) : 0.0;
  vec2 screenAxis = (modelViewMatrix * vec4(aAxis, 0.0)).xy;
  float axisLength = length(screenAxis);
  vAxis = axisLength > 0.001 ? vec2(screenAxis.x, -screenAxis.y) / axisLength : vec2(0.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FS = `
varying float vAlpha; varying vec3 vColor;
uniform bool uSpark;
varying vec2 vAxis;
${SHADE_PARS_FRAGMENT}
#include <fog_pars_fragment>
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a;
  if (uSpark) {
    float radius = r;
    if (dot(vAxis, vAxis) > 0.5) {
      vec2 p = (gl_PointCoord - 0.5) * 2.0;
      radius = length(vec2(dot(p, vAxis), dot(p, vec2(-vAxis.y, vAxis.x)) * 3.0));
    }
    float core = 1.0 - smoothstep(0.0, 1.0, radius);
    a = core * core * vAlpha;
  } else {
    a = (1.0 - smoothstep(0.25, 1.0, r)) * vAlpha;
  }
  if (a < 0.004) discard;
  gl_FragColor = vec4(uSpark ? vColor * a : vColor, a);
  #include <fog_fragment>
  ${SHADE_FRAGMENT}
}`;

function pool(G, n, spark) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n), col = new Float32Array(n * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  const axis = spark ? new Float32Array(n * 3) : null;
  if (axis) geo.setAttribute('aAxis', new THREE.BufferAttribute(axis, 3).setUsage(THREE.DynamicDrawUsage));
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 300 } }]);
  uniforms.uSpark = { value: spark };
  uniforms.uFirasa = spark ? { value: 0 } : G.shade.uFirasa;
  const blending = spark ? THREE.AdditiveBlending : THREE.NormalBlending;
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending, fog: true });
  if (!spark) mat.defaultAttributeValues.aAxis = [0, 0, 0];
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = spark ? 60 : 50; pts.name = spark ? 'juiceSparks' : 'juiceDust';
  G.scene.add(pts);
  // per particle state (life, max, velocity, size growth)
  return { pts, pos, size, alpha, col, axis, n, life: new Float32Array(n), max: new Float32Array(n), vel: new Float32Array(n * 3), grow: new Float32Array(n), a0: new Float32Array(n), drag: new Float32Array(n), grav: new Float32Array(n), head: 0, live: 0 };
}

export function createJuice(G) {
  const test = !!(G.opts && G.opts.test);
  const S = pool(G, NS, true);
  const D = pool(G, ND, false);
  // the muzzle flash: one additive sprite (a radial texture made once)
  const fc = document.createElement('canvas'); fc.width = fc.height = 64;
  const fx = fc.getContext('2d'), gr = fx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.25, 'rgba(255,200,90,0.9)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
  fx.fillStyle = gr; fx.fillRect(0, 0, 64, 64);
  const flashTex = new THREE.CanvasTexture(fc); flashTex.colorSpace = THREE.SRGBColorSpace;
  const flashSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: true }));
  flashSpr.renderOrder = 60; flashSpr.visible = false; flashSpr.scale.set(0.9, 0.9, 1); flashSpr.name = 'muzzleFlash'; G.scene.add(flashSpr);
  let flashT = 0;

  let stopLeft = 0, stopTotal = 0, slowT = 0, slowScale = 1, scale = 1, victim = null, vSign = 1;
  const stats = { hitStops: 0, stopTicks: 0, stopMs: 0, slowmos: 0, sparks: 0, dust: 0, haptics: 0, vibrated: 0 };
  const android = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '') && !/iPhone|iPad|iPod/i.test(navigator.userAgent || '');

  const motionPreference = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reducedMotion = () => !!(G.save?.settings?.reduceMotion || motionPreference?.matches);
  const footPairs = new WeakMap(), left = new THREE.Vector3(), right = new THREE.Vector3();
  const heroBlade = new THREE.Ray(), foeBlade = new THREE.Line3();
  const heroEnd = new THREE.Vector3(), heroPoint = new THREE.Vector3(), foePoint = new THREE.Vector3(), techniqueAt = new THREE.Vector3();

  function emit(P, x, y, z, vx, vy, vz, life, size, grow, alpha, r, g, b, drag, grav) {
    const i = P.head; P.head = (P.head + 1) % P.n;
    P.pos[i * 3] = x; P.pos[i * 3 + 1] = y; P.pos[i * 3 + 2] = z;
    P.vel[i * 3] = vx; P.vel[i * 3 + 1] = vy; P.vel[i * 3 + 2] = vz;
    P.life[i] = life; P.max[i] = life; P.size[i] = size; P.grow[i] = grow; P.a0[i] = alpha; P.alpha[i] = alpha;
    P.col[i * 3] = r; P.col[i * 3 + 1] = g; P.col[i * 3 + 2] = b; P.drag[i] = drag; P.grav[i] = grav;
    if (P.axis) {
      P.axis[i * 3] = P.axis[i * 3 + 1] = P.axis[i * 3 + 2] = 0;
      P.pts.geometry.attributes.aAxis.needsUpdate = true;
    }
    return i;
  }
  function stepPool(P, dt, fadeIn) {
    let live = 0;
    for (let i = 0; i < P.n; i++) {
      if (P.life[i] <= 0) { if (P.alpha[i] !== 0) P.alpha[i] = 0; continue; }
      P.life[i] -= dt; live++;
      const k = Math.max(0, P.life[i] / P.max[i]), dk = Math.exp(-P.drag[i] * dt);
      P.vel[i * 3] *= dk; P.vel[i * 3 + 2] *= dk; P.vel[i * 3 + 1] = P.vel[i * 3 + 1] * dk - P.grav[i] * dt;
      P.pos[i * 3] += P.vel[i * 3] * dt; P.pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt; P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
      P.size[i] += P.grow[i] * dt;
      P.alpha[i] = P.a0[i] * (fadeIn ? Math.min(1, (1 - k) * 6) * k : k);
    }
    P.live = live;
    const g = P.pts.geometry.attributes;
    g.position.needsUpdate = true; g.aSize.needsUpdate = true; g.aAlpha.needsUpdate = true; g.aColor.needsUpdate = true;
  }

  function scuffAt(x, z, yaw) {
    const ground = G.world.terrain.heightAt(x, z), dx = Math.sin(yaw), dz = Math.cos(yaw);
    const reduced = reducedMotion(), rnd = G.vrng.next;
    for (let i = 0; i < (reduced ? 2 : 4); i++) {
      const speed = 0.2 + rnd() * 0.45, cross = (rnd() - 0.5) * 0.4;
      emit(D, x, ground + 0.025, z, -dx * speed + dz * cross, 0.1 + rnd() * 0.2, -dz * speed - dx * cross,
        0.14 + rnd() * 0.07, 0.065 + rnd() * 0.04, 0.18, 0.48, 0.8, 0.68, 0.5, 3.1, 1);
    }
    stats.dust++;
  }

  const shaker = createShake(G, () => J.enabled);
  const J = {
    get scale() { return scale; },
    shaker,
    enabled: !test,
    stats,
    dt(dt) { return dt * scale; },
    previewDt(dt) {
      const rem = Math.max(0, dt - stopLeft), slow = Math.min(rem, slowT);
      return slow * slowScale + rem - slow;
    },
    /** P7-TIMING: real (unscaled) seconds until the fight's clock has run `dc` seconds — the freeze left, then the slow motion, then 1:1
     *  (the actors' contact look-ahead predicts through a hit-stop with it) */
    realFor(dc) { let r = stopLeft; if (slowT > 0) { const c = slowT * slowScale; if (dc <= c) return r + dc / slowScale; r += slowT; dc -= c; } return r + Math.max(0, dc); },
    get slow() { return slowT > 0 ? slowScale : 1; },
    /** freeze the fighters for `ms` of unscaled time (C2-01: hit 60 · counter 110 · taken 80 · block 35 · deflect 35 · parry 70) */
    hitStop(ms = 60, who = null) {
      if (!J.enabled) return;
      const s = Math.max(0, ms) / 1000;
      if (s > stopLeft) { stopLeft = s; stopTotal = s; victim = who || null; }
      stats.hitStops++;
    },
    /** the victim's sideways shake now (metres): ±1.5 cm decaying over the freeze, the sign flips every rendered frame */
    victimOffset(F) { return F && F === victim && stopLeft > 0 && stopTotal > 0 && !reducedMotion() ? vSign * 0.015 * (stopLeft / stopTotal) : 0; },
    /** slow the fight to `s` for `seconds` (unscaled sim time) */
    slowmo(s = 0.3, seconds = 0.25) {
      if (!J.enabled) return;
      slowScale = Math.min(slowT > 0 ? slowScale : 1, s); slowT = Math.max(slowT, seconds); stats.slowmos++;
    },
    shake(trauma = 0.3) { if (J.enabled) shaker.add(Math.max(0, Math.min(1, trauma))); },
    sparks(at, dir = null, n = 14) {
      const dx = dir ? dir.x : 0, dy = dir ? dir.y : 0, dz = dir ? dir.z : 0;
      for (let i = 0; i < n; i++) {
        const r = G.vrng.next, sp = 2.5 + r() * 4.5;
        let vx = (r() - 0.5) * 2, vy = r() * 1.4 - 0.2, vz = (r() - 0.5) * 2; const l = Math.hypot(vx, vy, vz) || 1;
        vx = vx / l * sp + dx * 2.5; vy = vy / l * sp + dy * 2.5 + 1; vz = vz / l * sp + dz * 2.5;
        const hot = r();
        emit(S, at.x, at.y, at.z, vx, vy, vz, 0.18 + r() * 0.28, 0.05 + r() * 0.05, -0.05, 1, 1, 0.75 + 0.25 * hot, 0.35 + 0.4 * hot, 3.5, 9);
      }
      stats.sparks++;
    },
    bladeContact(foe, player, kind) {
      const outgoing = kind === 'deflect' || kind === 'break';
      foe.tip(foeBlade.end);
      let at = foeBlade.end;
      const item = player.itemObject;
      if (foe.wObj && item) {
        // Closest material points on the two finite blades. Where retargeted poses leave a
        // gap, the glint belongs on the guard that caught the blow, not halfway across air.
        foe.wObj.localToWorld(foeBlade.start.set(0, 0.16, 0));
        item.localToWorld(heroBlade.origin.set(0, 0.15, 0));
        item.localToWorld(heroEnd.set(0, player.item === 'jambiya' ? 0.33 : 0.93, 0));
        const length = heroEnd.distanceTo(heroBlade.origin);
        heroBlade.direction.subVectors(heroEnd, heroBlade.origin).normalize();
        heroBlade.distanceSqToSegment(foeBlade.start, foeBlade.end, heroPoint, foePoint);
        if (heroPoint.distanceToSquared(heroBlade.origin) > length * length) {
          heroPoint.copy(heroEnd);
          foeBlade.closestPointToPoint(heroPoint, true, foePoint);
        }
        at = outgoing ? foePoint : heroPoint;
        if (heroPoint.distanceToSquared(foePoint) < 0.04) at.lerp(outgoing ? heroPoint : foePoint, 0.5);
      }
      const from = outgoing ? player.pos : foe.pos;
      const to = outgoing ? foe.pos : player.pos;
      const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz) || 1;
      const nx = dx / len, nz = dz / len, parry = kind === 'parry', blocked = kind === 'block';
      const reduced = reducedMotion(), n = reduced ? 3 : parry ? 13 : kind === 'break' ? 10 : blocked ? 5 : 7;
      const rnd = G.vrng.next;
      for (let i = 0; i < n; i++) {
        // A held guard sheds a short downward scrape. A deflection carries across the guard.
        // The parry splits at the catch, leaving a fan on either side of the blades.
        const side = blocked ? 0.4 : parry && (i & 1) ? -1 : 1;
        const cross = side * (1.0 + rnd() * (parry ? 2.7 : 1.4));
        const along = (rnd() - 0.3) * 1.3, speed = reduced ? 0.45 : 1;
        const vx = (nx * along + nz * cross) * speed, vz = (nz * along - nx * cross) * speed;
        const vy = (blocked ? -0.25 - rnd() : 0.45 + rnd() * (parry ? 2.4 : 1.3)) * speed;
        const life = (parry ? 0.15 : 0.09) + rnd() * (reduced ? 0.04 : 0.09);
        const k = emit(S, at.x, at.y, at.z, vx, vy, vz, life, (reduced ? 0.10 : 0.17) + rnd() * 0.05, -0.16,
          reduced ? 0.62 : 0.94, 1, parry ? 0.9 : 0.70, parry ? 0.64 : 0.38, 2.7, 5.0) * 3;
        S.axis[k] = vx; S.axis[k + 1] = vy; S.axis[k + 2] = vz;
      }
      stats.sparks++;
    },
    clothImpact(at, from, to, heavy = false) {
      const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz) || 1;
      const nx = dx / len, nz = dz / len, reduced = reducedMotion(), n = reduced ? 3 : heavy ? 10 : 6;
      const rnd = G.vrng.next;
      for (let i = 0; i < n; i++) {
        const forward = (0.45 + rnd()) * (heavy ? 1.7 : 1) * (reduced ? 0.4 : 1);
        const cross = (rnd() - 0.5) * forward;
        emit(D, at.x, at.y + (rnd() - 0.5) * 0.12, at.z,
          nx * forward + nz * cross, 0.12 + rnd() * 0.46, nz * forward - nx * cross,
          (heavy ? 0.22 : 0.13) + rnd() * 0.08, 0.09 + rnd() * 0.07, 0.35,
          reduced ? 0.32 : 0.57, 0.75, 0.61, 0.45, 3, 0.5);
      }
      stats.dust++;
    },
    scuff(actor, yaw) {
      const root = actor.root, terrain = G.world.terrain;
      let feet = footPairs.get(root);
      if (!feet) {
        feet = [root.getObjectByName('LeftFoot'), root.getObjectByName('RightFoot')];
        footPairs.set(root, feet);
      }
      let foot = root.position;
      if (feet[0] && feet[1]) {
        feet[0].getWorldPosition(left); feet[1].getWorldPosition(right);
        const lh = left.y - terrain.heightAt(left.x, left.z), rh = right.y - terrain.heightAt(right.x, right.z);
        if (Math.min(lh, rh) > 0.18) return;
        foot = lh <= rh ? left : right;
      }
      scuffAt(foot.x, foot.z, yaw);
    },
    dust(at, strength = 0.5) {
      const y0 = typeof at.y === 'number' ? at.y : G.world.terrain.heightAt(at.x, at.z);
      const n = 6 + Math.round(10 * Math.max(0, Math.min(1, strength)));
      for (let i = 0; i < n; i++) {
        const r = G.vrng.next, a = r() * Math.PI * 2, sp = (0.6 + r() * 1.6) * (0.6 + strength);
        emit(D, at.x + Math.sin(a) * 0.2, y0 + 0.08 + r() * 0.15, at.z + Math.cos(a) * 0.2, Math.sin(a) * sp, 0.3 + r() * 0.7, Math.cos(a) * sp,
          0.6 + r() * 0.7, 0.25 + r() * 0.25, 0.9 + strength, 0.38 + 0.25 * strength, 0.80, 0.68, 0.50, 2.2, -0.15);
      }
      stats.dust++;
    },
    smoke(at) {
      for (let i = 0; i < 9; i++) {
        const r = G.vrng.next;
        emit(D, at.x + (r() - 0.5) * 0.1, at.y + (r() - 0.5) * 0.1, at.z + (r() - 0.5) * 0.1, (r() - 0.5) * 0.5, 0.2 + r() * 0.4, (r() - 0.5) * 0.5,
          1.2 + r() * 0.8, 0.25 + r() * 0.15, 0.9, 0.5, 0.78, 0.76, 0.72, 1.2, -0.2);
      }
    },
    flash(at, seconds = 0.07) { flashSpr.position.set(at.x, at.y, at.z); flashSpr.visible = true; flashT = seconds; flashSpr.material.rotation = G.vrng.next() * 6.28; },
    haptic(pattern) {
      if (!J.enabled) return;
      stats.haptics++;
      if (!android() || typeof navigator === 'undefined' || !navigator.vibrate) return;
      if (G.save && G.save.settings && G.save.settings.haptics === false) return;
      try { navigator.vibrate(pattern); stats.vibrated++; } catch (e) { /* not allowed before a gesture */ }
    },
    /** combat ended / beat reset: clear the clock (particles finish on their own) */
    reset() { stopLeft = 0; stopTotal = 0; victim = null; slowT = 0; slowScale = 1; scale = 1; shaker.reset(); },
    onBeatEnd() { J.reset(); },
    onLevelUnload() { J.reset(); for (const P of [S, D]) { P.life.fill(0); P.alpha.fill(0); } flashSpr.visible = false; },
    update(dt) {
      // the clock first (this runs before the player and the fight): the freeze takes its share of this tick's unscaled dt, then
      // the slow-mo, then normal time — the fight advances by exactly what is left (C2-01: no time is lost or added to a tick)
      let rem = dt, adv = 0;
      if (stopLeft > 0) { const s = Math.min(stopLeft, rem); stopLeft -= s; rem -= s; stats.stopTicks++; stats.stopMs += s * 1000; if (stopLeft < 1e-9) { stopLeft = 0; victim = null; } }
      if (rem > 0 && slowT > 0) { const s = Math.min(slowT, rem); slowT -= s; rem -= s; adv += s * slowScale; if (slowT < 1e-9) { slowT = 0; slowScale = 1; } }
      adv += rem;
      scale = dt > 0 ? adv / dt : (stopLeft > 0 ? 0 : slowT > 0 ? slowScale : 1);
      vSign = -vSign;
      const h = G.renderer && G.renderer.domElement ? G.renderer.domElement.height : 600;
      S.pts.material.uniforms.uScale.value = D.pts.material.uniforms.uScale.value = h * 0.5;
      stepPool(S, dt, false); stepPool(D, dt, true);
      if (flashT > 0) { flashT -= dt; if (flashT <= 0) flashSpr.visible = false; }
    },
    /** live particle counts (checks) */
    get live() { return { sparks: S.live, dust: D.live }; },
  };
  // A lateral landing can itself be the final foot outside the ring.
  const lastPlant = new WeakMap();
  function groundedFoot(e) {
    if (G.time.now - lastPlant.get(e.actor) < 0.08) return;
    lastPlant.set(e.actor, G.time.now);
    const surface = G.world.terrain.surfaceAt(e.x, e.z), yaw = e.actor.yaw;
    G.world.decals?.print(e.x, e.z, yaw, 'hero', { atFoot: true, sd: e.foot === 'right' ? 1 : 0, vis: surface === 'gravel' ? 0.3 : 1 });
    if (surface !== 'gravel') scuffAt(e.x, e.z, yaw);
  }
  G.events.on('combat:stepPlant', groundedFoot);
  G.events.on('combat:ringPoint', groundedFoot);
  // Technique feedback is earned only by resolved material contact, never by a button
  // press. A palm push has cloth/sand; breaking a raised sword guard has metal.
  G.events.on('combat:technique', e => {
    if (e.phase !== 'hit' || !e.foe) return;
    const p = G.actors.player, f = e.foe, shove = e.kind === 'shove';
    if (e.guarded) J.bladeContact(f, p, 'break');
    else {
      const dx = p.pos.x - f.pos.x, dz = p.pos.z - f.pos.z, k = .22 / (Math.hypot(dx, dz) || 1);
      techniqueAt.set(f.pos.x + dx * k, f.pos.y + 1.15, f.pos.z + dz * k);
      J.clothImpact(techniqueAt, p.pos, f.pos, !shove);
    }
    J.scuff(f.actor, p.actor.yaw);
    if (!reducedMotion()) {
      J.hitStop(shove ? 40 : 65, f);
      if (!G.save?.settings?.reduceShake) J.shake(shove ? .12 : .20);
    }
    J.haptic(shove ? 12 : 18);
  });
  G.events.on('combat:bump', e => {
    techniqueAt.copy(e.other.pos); techniqueAt.y += 1.1;
    J.clothImpact(techniqueAt, e.foe.pos, e.other.pos);
    J.scuff(e.other.actor, e.foe.actor.yaw);
  });
  // Only confirmed staff contact in the responsive duel earns this small impact.
  // The existing motion-audio listener owns the yelp and wood contact; do not layer another sound.
  G.events.on('wolf:repelled', e => {
    if (!J.enabled || !e?.responsive || e.kick || G.actors.player?.item !== 'staff') return;
    if (!reducedMotion()) {
      J.hitStop(e.final ? 70 : 45);
      if (!G.save?.settings?.reduceShake) J.shake(e.final ? 0.28 : 0.18);
    }
    J.haptic(e.final ? 24 : 12);
  });
  return J;
}
