/**
 * Humanoid actor — wraps a rigged GLB (Meshy 24-bone skeleton) with clip playback, foot-synced locomotion blending,
 * an upper-body overlay layer, sockets, head look-at, sitting offsets, LOD, blob shadow.
 *
 *   const a = createHumanoid(G, 'dhari', { tint, scale, name });
 *   a.place(x, z, yaw) · a.play('idle') · await a.playOnce('kneel') · a.locomotion(speed) · a.face(yaw) · a.faceTo(x, z)
 *   a.overlay('torch' | null, { fade }) · a.overlayOnce('swing', { hold }) · a.lookAt(target | null) · a.gesture(on)
 *   a.socket('handR'|'handL'|'back'|'head'|'hips') · a.sitOn(parent | null) · a.update(dt) (called by the owner)
 *
 * Layers: every clip is split into a lower part (hips + legs) and an upper part (spine and up, arms). Base weights sum
 * to 1; the overlay replaces the upper part only, so weights always stay normalised.
 */
import * as THREE from 'three';
import { dampAngle, yawOf, dist2, clamp, smoothstep, wrapPi } from '../core/math.js';

export const CLIPS = ['idle', 'walk', 'run', 'sit', 'kneel', 'drink', 'torch', 'swing', 'call', 'steady', 'talk', 'lie', 'aim', 'wave'];
const FALLBACK = { run: 'walk', steady: 'idle', talk: 'idle', call: 'idle', torch: 'idle', aim: 'idle', wave: 'idle', drink: 'idle', kneel: 'sit', sit: 'idle', lie: 'sit', swing: 'idle', pull: 'idle', idle: 'walk', walk: 'idle' };
const BONES = { handR: 'RightHand', handL: 'LeftHand', head: 'Head', hips: 'Hips', back: 'Spine01' };
const POSES = { sit: 1, kneel: 1, lie: 1 };
const LOWER = /^(Hips|.*UpLeg|.*Leg|.*Foot|.*ToeBase)$/;
const WALK_SPEED = 1.35, RUN_SPEED = 4.2;   // fallback strides (m/s at timeScale 1)

const _v = new THREE.Vector3(), _wp = new THREE.Vector3();
const _qa = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _qx = new THREE.Quaternion();
const _ax = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------------------------------------------------------
// per-model measurements (once per model id): stride of walk/run, stance phase, root offsets of sit/kneel/lie
const MEASURE = new Map();
export function humanoidMeasure(G, id) {
  if (MEASURE.has(id)) return MEASURE.get(id);
  const M = { walk: { stride: WALK_SPEED, ph: 0 }, run: { stride: RUN_SPEED, ph: 0 }, ground: {}, seat: {}, has: false };
  MEASURE.set(id, M);
  const inst = G.assets.instance(id);
  if (!inst) return M;
  try {
    const holder = new THREE.Group(); holder.add(inst); holder.updateMatrixWorld(true);
    const clips = {}; for (const c of inst.userData.animations || []) clips[c.name] = c;
    const mixer = new THREE.AnimationMixer(inst); const bones = []; let hips = null, lf = null, rf = null;
    inst.traverse(o => { if (o.isBone) { bones.push(o); if (o.name === 'Hips') hips = o; if (o.name === 'LeftFoot') lf = o; if (o.name === 'RightFoot') rf = o; } });
    const sample = (clip, t) => { const a = mixer.clipAction(clip); a.play(); a.time = t; mixer.update(0); holder.updateMatrixWorld(true); return a; };
    const lowest = () => { let y = 1e9; for (const b of bones) { if (/end|front/.test(b.name)) continue; b.getWorldPosition(_v); if (_v.y < y) y = _v.y; } return y; };
    const stride = (clip, fallback) => {
      if (!clip || !lf) return { stride: fallback, ph: 0 };
      const N = 32, T = clip.duration, z = [], y = []; let best = 0;
      for (let i = 0; i < N; i++) { sample(clip, T * i / N); lf.getWorldPosition(_v); z.push(_v.z); y.push(_v.y); if (z[i] > z[best]) best = i; }
      const ymin = Math.min(...y), yr = Math.max(...y) - ymin; let sum = 0, n = 0;
      for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (y[i] < ymin + 0.3 * yr && y[j] < ymin + 0.45 * yr) { sum += -(z[j] - z[i]) / (T / N); n++; } }
      let s = n ? sum / n : fallback; if (!(s > 0.3 && s < 9)) s = fallback;
      mixer.stopAllAction();
      return { stride: s * T, T, ph: best / N };   // stride = metres per cycle
    };
    const w = stride(clips.walk, WALK_SPEED * (clips.walk ? clips.walk.duration : 1)), r = clips.run ? stride(clips.run, RUN_SPEED * clips.run.duration) : null;
    M.walk = { stride: w.stride, ph: w.ph };
    if (r) M.run = { stride: r.stride, ph: r.ph };
    // pose offsets: lowest joint of the pose vs the standing pose (ground); hips height/forward (saddle)
    const idle = clips.idle || clips.walk;
    const base = idle ? (sample(idle, 0), lowest()) : 0;
    for (const k in POSES) {
      const c = clips[k]; if (!c) continue;
      sample(c, c.duration * 0.98);
      M.ground[k] = base - lowest();
      if (hips) { hips.getWorldPosition(_v); M.seat[k] = { y: 0.1 - _v.y, z: -_v.z }; if (k === 'sit') M.ground.sit = M.seat.sit.y + 0.2; }   // chair-style pose: sink into the sand
    }
    M.has = true;
  } catch (e) { console.warn('[humanoid] measure failed', id, e); }
  return M;
}

export function createHumanoid(G, modelId, opts = {}) {
  const root = new THREE.Group(); root.name = opts.name || modelId;
  const inst = G.assets.instance(modelId);
  const meta = G.assets.meta(modelId) || {};
  const scale = opts.scale || 1;
  const height = (meta.height || 1.75) * scale;
  const M = inst ? humanoidMeasure(G, modelId) : null;
  let mixer = null, placeholder = null, lodReg = null, blob = null;
  const meshes = [], bones = {}, ownMats = [];
  const raw = {};            // clip name -> { clip, L, U, O, dur }
  const lodAt = { x: 0, z: 0 };

  if (inst) {
    inst.scale.multiplyScalar(scale);
    root.add(inst); root.updateMatrixWorld(true);
    mixer = new THREE.AnimationMixer(inst);
    inst.traverse(o => { if (o.isBone) bones[o.name] = o; if (o.isSkinnedMesh) meshes.push(o); });
    for (const clip of inst.userData.animations || []) {
      const up = [], lo = [];
      for (const t of clip.tracks) (LOWER.test(t.name.split('.')[0]) ? lo : up).push(t);
      raw[clip.name] = {
        clip, dur: clip.duration || 1,
        L: mixer.clipAction(new THREE.AnimationClip(clip.name + ':L', clip.duration, lo)),
        U: mixer.clipAction(new THREE.AnimationClip(clip.name + ':U', clip.duration, up)),
        O: null,
      };
    }
    // explicit bounding spheres (inflated: animation raises arms) and LOD1 on the shared vertex buffers
    for (const m of meshes) {
      m.frustumCulled = true;
      try { m.computeBoundingSphere(); m.boundingSphere.radius = Math.max(m.boundingSphere.radius * 1.5, height * 0.9); } catch (e) { m.frustumCulled = false; }
    }
    const lodGeo = G.assets.lodGeometry ? G.assets.lodGeometry(modelId) : null;
    if (lodGeo && meshes.length === 1 && G.lod) {
      const full = meshes[0].geometry;
      lodReg = G.lod.add({ at: lodAt, near: 18, set(level) { meshes[0].geometry = level ? lodGeo : full; } });
    }
  } else {
    // stand-in: capsule body + head, procedural bob
    placeholder = new THREE.Group();
    const k = height / 1.75;
    const mat = G.shade.patch(new THREE.MeshLambertMaterial({ color: opts.tint || 0xe8dcc0 }));
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22 * k, 0.9 * k, 4, 8), mat); body.position.y = 0.9 * k;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13 * k, 10, 8), G.shade.patch(new THREE.MeshLambertMaterial({ color: 0xb98a62 }))); head.position.y = 1.62 * k;
    placeholder.add(body, head); root.add(placeholder);
  }
  G.scene.add(root);
  const mkBlob = () => { blob = G.world.decals && G.world.decals.blob ? G.world.decals.blob(root, 0.45 * scale) : null; };
  mkBlob();

  // ---- sockets: bone children with world-unit scale and actor-aligned axes in the bind pose (computed before any animation)
  const sockets = {};
  const mkSocket = name => {
    const s = new THREE.Object3D(); s.name = 'socket:' + name;
    const bone = bones[BONES[name]];
    if (bone) {
      root.updateMatrixWorld(true);
      bone.getWorldQuaternion(_qa); root.getWorldQuaternion(_qp); _qa.premultiply(_qp.invert()).invert();   // = (root⁻¹ · bone)⁻¹
      s.quaternion.copy(_qa);
      bone.getWorldScale(_v); root.getWorldScale(_wp); s.scale.set(_wp.x / _v.x, _wp.y / _v.y, _wp.z / _v.z);
      bone.add(s);
    } else { root.add(s); s.position.y = name === 'head' ? height * 0.92 : name === 'back' ? height * 0.7 : name === 'hips' ? height * 0.55 : height * 0.5; }
    sockets[name] = s; return s;
  };
  if (inst) for (const n in BONES) mkSocket(n);

  // ---- state
  let curName = null, baseLoop = 'idle', yawTarget = 0, yawRate = 0, skip = false, acc = 0;
  let drop = 0, dropT = 0, dropZ = 0, dropZT = 0, seated = false, baseRate = 12;
  let loco = false, locoSpeed = 0, phase = 0, locoW = { idle: 1, walk: 0, run: 0 };
  const bw = {}, bt = {};          // base weights / targets (by raw clip name)
  const ow = {}, ot = {};          // overlay weights / targets
  let ovRate = 8, ovName = null, onceTimer = 0, gesW = 0, gesT = 0, lookW = 0, lookWT = 0, lookYaw = 0, lookPitch = 0, lookTarget = null, gtime = G.vrng.next() * 10;
  for (const n in raw) { bw[n] = bt[n] = 0; }
  const idleName = raw.idle ? 'idle' : raw.walk ? 'walk' : Object.keys(raw)[0];
  if (idleName) bw[idleName] = bt[idleName] = 1;
  for (const n in raw) { const r = raw[n]; r.L.play(); r.U.play(); r.L.enabled = r.U.enabled = bw[n] > 0; r.L.timeScale = r.U.timeScale = 1; }

  const resolve = name => {                 // logical → real clip name (never throws)
    let n = name, guard = 0;
    while (n && !raw[n] && guard++ < 4) n = FALLBACK[n];
    return raw[n] ? n : idleName;
  };
  const setDrop = name => {
    const k = POSES[name] ? name : (name === 'lie' ? 'sit' : null);
    const pose = POSES[name] ? name : null;
    if (!pose || !M) { dropT = 0; dropZT = 0; return; }
    const real = raw[pose] ? pose : (pose === 'lie' || pose === 'kneel') && raw.sit ? 'sit' : pose;
    const extra = pose === 'lie' && !raw.lie ? -0.35 : 0;
    if (seated && M.seat[real]) { dropT = M.seat[real].y + extra; dropZT = M.seat[real].z; }
    else { dropT = (M.ground[real] || (raw[pose] ? 0 : (pose === 'kneel' ? -0.4 : -0.6))) + extra; dropZT = 0; }
    void k;
  };
  const tScale = s => (G.state.fastText ? Math.min(s, 0.08) : s);

  const actor = {
    root, modelId, height, tintable: !!inst, measure: M,
    pos: root.position,
    get yaw() { return root.rotation.y; },
    set yaw(v) { root.rotation.y = v; yawTarget = v; },
    get clip() { return curName; },
    get seated() { return seated; },
    get overlayClip() { return ovName; },
    has: name => !!raw[name],

    place(x, z, yaw) {
      if (root.parent === G.scene) root.position.set(x, G.world.terrain.heightAt(x, z), z);
      if (yaw !== undefined) { root.rotation.y = yaw; yawTarget = yaw; yawRate = 0; }
    },
    /** Loop a logical clip (ends locomotion mode). */
    play(name, { fade = 0.25, loop = true, speed = 1 } = {}) {
      loco = false;
      const n = resolve(name);
      if (loop) baseLoop = name;
      curName = name; baseRate = 3 / Math.max(0.03, fade);
      setDrop(name);
      if (!mixer || !n) return;
      const r = raw[n];
      const fresh = bw[n] < 0.05 || !loop || bt[n] < 0.5;
      for (const k in bt) bt[k] = k === n ? 1 : 0;
      for (const a of [r.L, r.U]) {
        if (fresh) { a.reset(); a.time = 0; }
        a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1); a.clampWhenFinished = true; a.paused = false;
        a.timeScale = n === 'idle' || !FALLBACK[name] || raw[name] ? speed : speed * (name === 'run' ? 1.6 : 1);
      }
    },
    /** Play a clip once; resolves when finished (sim time). hold = stay on the last frame. */
    playOnce(name, { fade = 0.2, speed = 1, hold = false } = {}) {
      const back = baseLoop;
      actor.play(name, { fade, loop: false, speed });
      const n = resolve(name);
      const dur = tScale(mixer && raw[n] ? raw[n].dur / Math.max(0.01, speed) : 1.0);
      let t = 0;
      return G.scope.task(dt => { t += dt; if (t < dur) return undefined; if (!hold) actor.play(back, { fade: 0.25 }); return true; });
    },
    /** Idle / walk / run blended by ground speed with a shared phase; call every tick while moving. */
    locomotion(speed) {
      if (!loco) { loco = true; baseRate = 6; for (const k in bt) bt[k] = 0; if (mixer) for (const n of ['walk', 'run', 'idle']) if (raw[n]) { raw[n].L.reset(); raw[n].U.reset(); raw[n].L.timeScale = raw[n].U.timeScale = n === 'idle' ? 1 : 0; } }
      locoSpeed = speed; curName = speed < 0.15 ? 'idle' : speed > 3.2 && raw.run ? 'run' : 'walk';
      dropT = 0; dropZT = 0;
    },
    /** Upper-body layer over the base (carry a torch, call, aim). null removes it. */
    overlay(name, { fade = 0.25 } = {}) {
      ovRate = 3 / Math.max(0.03, fade);
      for (const k in ot) ot[k] = 0;
      const n = name && raw[name] ? name : null;
      ovName = n; onceTimer = 0;
      if (!n || !mixer) return;
      const r = raw[n];
      if (!r.O) { r.O = mixer.clipAction(new THREE.AnimationClip(n + ':O', r.clip.duration, r.U.getClip().tracks)); r.O.play(); r.O.enabled = false; ow[n] = 0; }
      if ((ow[n] || 0) < 0.05) { r.O.reset(); r.O.time = 0; }
      r.O.setLoop(THREE.LoopRepeat, Infinity); r.O.paused = false; r.O.timeScale = 1;
      ot[n] = 1;
    },
    /** Upper-body one-shot; resolves when finished (+hold seconds), then returns to the previous overlay. */
    overlayOnce(name, { fade = 0.12, hold = 0, speed = 1 } = {}) {
      const back = ovName, n = name && raw[name] ? name : null;
      if (!n || !mixer) return G.scope.sleep(tScale(0.35 + hold));
      actor.overlay(n, { fade });
      const r = raw[n]; r.O.setLoop(THREE.LoopOnce, 1); r.O.clampWhenFinished = true; r.O.timeScale = speed;
      let t = 0; const dur = tScale(r.dur / Math.max(0.01, speed) + hold); const tok = ++onceTimer;
      return G.scope.task(dt => {
        if (onceTimer !== tok) return true;           // superseded by another overlay call
        t += dt; if (t < dur) return undefined;
        actor.overlay(back, { fade: 0.25 }); return true;
      });
    },
    /** Damped neck/head turn toward a target (point | Object3D | humanoid | fn) — ≤ 60° yaw, ≤ 30° pitch. */
    lookAt(target) { lookTarget = target || null; lookWT = target ? 1 : 0; },
    /** Small talking gesture while a dialogue line is theirs (talk clip as overlay, else procedural head/hand). */
    gesture(on) {
      gesT = on ? 1 : 0;
      if (raw.talk) actor.overlay(on ? 'talk' : null, { fade: 0.3 });
    },
    face(yaw, rate = 8) { yawTarget = yaw; yawRate = rate; },
    faceTo(x, z, rate = 8) { yawTarget = yawOf(x - root.position.x, z - root.position.z); yawRate = rate; },
    /** Socket object parented to a bone; children use world units. */
    socket(name) { return sockets[name] || mkSocket(name); },
    /** Sit on a parent (camel saddle) or back on the terrain (null). */
    sitOn(parent) {
      if (parent) {
        parent.add(root); root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); yawTarget = 0; yawRate = 0;
        seated = true; if (blob) { blob.remove(); blob = null; }
        actor.play('sit', { fade: 0.2 });
      } else {
        if (root.parent !== G.scene) { root.getWorldPosition(_wp); G.scene.add(root); root.position.copy(_wp); }
        seated = false; if (!blob) mkBlob();
        actor.play('idle', { fade: 0.3 });
      }
    },
    setTint(hex) {
      if (!inst) return;
      for (const m of meshes) {
        if (!m.userData.ownMat) { m.material = m.material.clone(); m.material.userData.hsShade = false; G.shade.patch(m.material); m.userData.ownMat = true; ownMats.push(m.material); }
        m.material.color.set(hex === null || hex === undefined ? 0xffffff : hex);
      }
    },
    setVisible(b) { root.visible = b; },
    update(dt) {
      if (yawRate > 0) root.rotation.y = dampAngle(root.rotation.y, yawTarget, yawRate, dt);
      if (root.parent === G.scene) { lodAt.x = root.position.x; lodAt.z = root.position.z; } else { root.getWorldPosition(_wp); lodAt.x = _wp.x; lodAt.z = _wp.z; }
      if (drop !== dropT) drop += (dropT - drop) * Math.min(1, dt * 6);
      if (dropZ !== dropZT) dropZ += (dropZT - dropZ) * Math.min(1, dt * 6);
      if (inst) { inst.position.y = drop; inst.position.z = dropZ; }
      if (!mixer) {
        if (placeholder) placeholder.position.y = Math.abs(Math.sin(G.time.now * 8)) * (curName === 'walk' || curName === 'run' ? 0.05 : 0);
        return;
      }
      // half-rate animation for distant characters
      let step = dt;
      const c = G.camera.position;
      if (dist2(c.x, c.z, lodAt.x, lodAt.z) > 1600) { acc += dt; skip = !skip; if (skip) return; step = acc; acc = 0; } else acc = 0;

      // base weights
      const kb = 1 - Math.exp(-baseRate * step), ko = 1 - Math.exp(-ovRate * step);
      if (loco) {
        const s = locoSpeed, hasRun = !!raw.run;
        const kIdle = smoothstep(0.05, 0.6, s), kRun = hasRun ? smoothstep(2.6, 3.9, s) : 0;
        const wMove = Math.min(kIdle, 1);
        const tw = raw.walk ? wMove * (1 - kRun) : 0, tr = hasRun ? wMove * kRun : 0, ti = 1 - tw - tr;
        for (const k in bt) bt[k] = 0;
        if (raw.idle) bt.idle = ti; else bt[idleName] += ti;
        if (raw.walk) bt.walk += tw; if (hasRun) bt.run += tr;
        const Lw = M ? M.walk.stride : WALK_SPEED, Lr = M ? M.run.stride : RUN_SPEED;
        const L = Lw + (Lr - Lw) * kRun;
        const f = clamp(s / L, 0, 2.2 / Math.max(0.5, Lw / WALK_SPEED));     // cycles per second
        phase = (phase + f * step) % 1;
        if (raw.walk) { const a = raw.walk; a.L.time = a.U.time = phase * a.dur; }
        if (hasRun) { const a = raw.run, ph = (phase + (M.run.ph - M.walk.ph) + 1) % 1; a.L.time = a.U.time = ph * a.dur; }
      }
      let sumO = 0;
      for (const n in ow) { ow[n] += ((ot[n] || 0) - ow[n]) * ko; if (ow[n] < 0.002 && !ot[n]) ow[n] = 0; sumO += ow[n]; }
      const oK = sumO > 1 ? 1 / sumO : 1, oSum = Math.min(1, sumO);
      for (const n in raw) {
        const r = raw[n];
        bw[n] += (bt[n] - bw[n]) * kb; if (bw[n] < 0.002 && bt[n] === 0) bw[n] = 0;
        r.L.setEffectiveWeight(bw[n]); r.U.setEffectiveWeight(bw[n] * (1 - oSum));
        r.L.enabled = r.U.enabled = bw[n] > 0;
        if (r.O) { r.O.setEffectiveWeight(ow[n] * oK); r.O.enabled = ow[n] > 0; }
      }
      mixer.update(step);

      // additive head look / talking gesture (only right after a mixer update, so it never accumulates)
      gtime += step;
      lookW += (lookWT - lookW) * (1 - Math.exp(-5 * step));
      gesW += (gesT - gesW) * (1 - Math.exp(-4 * step));
      const head = bones.Head;
      if (head && (lookW > 0.01 || gesW > 0.01)) {
        let ty = 0, tp = 0;
        root.updateWorldMatrix(true, false); const me = root.matrixWorld.elements, myaw = Math.atan2(me[8], me[10]);
        if (lookTarget && lookW > 0.01) {
          const t = lookTarget; let px, py, pz;
          if (t.root) { t.root.getWorldPosition(_v); px = _v.x; py = _v.y + t.height * 0.9; pz = _v.z; }
          else if (t.isObject3D) { t.getWorldPosition(_v); px = _v.x; py = _v.y; pz = _v.z; }
          else { const q = typeof t === 'function' ? t() : (t.pos || t); px = q.x; py = q.y === undefined ? G.world.terrain.heightAt(q.x, q.z) + 1.6 : q.y; pz = q.z; }
          root.getWorldPosition(_wp);
          ty = clamp(wrapPi(yawOf(px - _wp.x, pz - _wp.z) - myaw), -1.05, 1.05);
          tp = clamp(Math.atan2(py - (_wp.y + height * 0.9), Math.hypot(px - _wp.x, pz - _wp.z)), -0.52, 0.52);
        }
        lookYaw += (ty - lookYaw) * (1 - Math.exp(-6 * step)); lookPitch += (tp - lookPitch) * (1 - Math.exp(-6 * step));
        const gy = Math.sin(gtime * 2.3) * 0.12 * gesW, gp = (Math.sin(gtime * 4.1) * 0.07 - 0.03) * gesW;
        if (raw.talk) { /* clip provides the gesture */ } else if (bones.RightForeArm) bones.RightForeArm.rotation.x += Math.sin(gtime * 3.3) * 0.25 * gesW;
        const yaw = lookYaw * lookW + gy * (raw.talk ? 0 : 1), pitch = lookPitch * lookW + gp * (raw.talk ? 0 : 1);
        if (bones.neck) rotateWorld(bones.neck, yaw * 0.4, pitch * 0.4, myaw);
        rotateWorld(head, yaw * 0.6, pitch * 0.6, myaw);
      }
    },
    dispose() {
      if (lodReg) lodReg.remove(); if (blob) blob.remove();
      if (mixer) { mixer.stopAllAction(); mixer.uncacheRoot(inst); }
      if (root.parent) root.parent.remove(root);
      for (const m of ownMats) m.dispose();
    },
  };
  if (opts.tint && inst) actor.setTint(opts.tint);
  actor.play('idle', { fade: 0 });
  return actor;
}

/** Premultiply a world-space yaw (about +Y, + = turn left) and pitch (+ = look up) onto a bone's local rotation. ry = actor yaw. */
function rotateWorld(bone, yaw, pitch, ry) {
  const p = bone.parent; if (!p) return;
  p.getWorldQuaternion(_qp);
  _qy.setFromAxisAngle(_up, yaw);
  _ax.set(-Math.cos(ry), 0, Math.sin(ry));
  _qx.setFromAxisAngle(_ax, pitch);
  _qd.copy(_qy).multiply(_qx);
  _qa.copy(_qp).invert().multiply(_qd).multiply(_qp);
  bone.quaternion.premultiply(_qa);
}
