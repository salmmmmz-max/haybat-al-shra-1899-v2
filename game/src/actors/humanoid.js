/**
 * Humanoid actor — wraps a rigged GLB (Meshy 24-bone skeleton) with clip playback, foot-synced locomotion blending,
 * an upper-body overlay layer, sockets, head look-at, sitting offsets, LOD, blob shadow.
 *
 *   const a = createHumanoid(G, 'dhari', { tint, scale, name, pinLod });   // pinLod: always the full mesh (the hero)
 *   a.place(x, z, yaw) · a.play('idle') · await a.playOnce('kneel') · a.locomotion(speed) · a.face(yaw) · a.faceTo(x, z)
 *   a.overlay('torch' | null, { fade }) · a.overlayOnce('swing', { hold }) · a.lookAt(target | null) · a.gesture(on)
 *   a.socket('handR'|'handL'|'back'|'head'|'hips') · a.sitOn(parent | null) · a.update(dt) (called by the owner)
 *   p2_combat: a.play(name, { from }) starts a fresh clip at `from` s · a.retime(speed) re-speeds the playing base clip (a strike's
 *   wind-up stretched over the telegraph) · a.locomotion(speed < 0) walks the cycle backwards (a retreat step, not a moonwalk)
 *
 * Layers: every clip is split into a lower part (hips + legs) and an upper part (spine and up, arms). Base weights sum
 * to 1; the overlay replaces the upper part only, so weights always stay normalised.
 * Seats (p1_anim): 'sit' is the cross-legged ground sit made by tools/assets.mjs (fitted to sloped sand here); seated on a
 * parent (or in the air while mounting) it plays the astride 'ride' clip. 'kneel' is held on its last frame. The torch
 * ('torch' overlay, 'swing' one-shot) is a procedural right-arm layer; the torch goes in socket('gripR').
 * P6-ANIMALS rider response (critique H4): seated on a saddle, the spine counter-rolls 60 % of the saddle's roll, the neck and head keep
 * level with the horizon, and the hips take the bob — animal.js's G.p6.rider (bones only: the saddle, the seat and the camera are
 * untouched, so the tuned ride feel stays).
 * P7-TIMING contacts: each clip's contact markers (manifest.markers — tools/sound_markers.mjs: foot plants, a blow's hand-speed peak,
 * the hips impact, the kick, a get-up's foot placed, the matchlock at the shoulder …) are emitted as `anim:contact` {actor, kind, foot,
 * clip, layer, in, at, x, z} a little BEFORE the clip reaches them: `in` = real seconds until the contact (the audio schedules on it),
 * `at` = G.time.now + in. Only an action whose target weight is ≥ 0.5 emits (a crossfade never doubles a contact); a one-shot emits each
 * marker once per play (the living hold's ping-pong never repeats one); a.realFor(clipSeconds) (the fight's hit-stop / slow motion,
 * set by the owner) predicts through the combat clock. The procedural torch / staff swing emits its arm's speed peak (+0.195 s).
 * A clip that lets go of a contact it announced but did not reach (a stop, a blow cut short) emits `anim:cancel` {actor, clip}.
 */
import * as THREE from 'three';
import { closedSwordHand } from './sword-hand.js';
import { SUPPORT_PALMS } from './sword.js';
import { createRifleSupport } from './rifle-support.js';
import { dampAngle, yawOf, dist2, clamp, smoothstep, wrapPi } from '../core/math.js';

// (p6_motion: every clip the fight asks for exists on each fighter — tools/check_anim.cjs — so it needs no fallback row; an unknown
// name still resolves to the idle, never throws)
const FALLBACK = { shoveRecoil: 'hit', run: 'walk', steady: 'idle', talk: 'idle', call: 'idle', torch: 'idle', aim: 'idle', wave: 'idle', drink: 'idle', kneel: 'sit', sit: 'idle', lie: 'sit', swing: 'idle', pull: 'idle', idle: 'walk', walk: 'idle' };
const BONES = { handR: 'RightHand', handL: 'LeftHand', head: 'Head', hips: 'Hips', back: 'Spine01' };
const POSES = { sit: 1, kneel: 1, lie: 1, ride: 1 };
const HOLD = { kneel: 1, down: 1, fall: 1, situp: 1 };   // ج٣: plays once and stays on its last frame (kneeling / p2_combat: knocked down / p6_motion: fallen, sat up to yield) until another clip
const PROC = { torch: 1, swing: 1 };           // أ٥: overlays done by the procedural right arm (armLayer)
const UPRIGHT = { idle: 1, walk: 1, run: 1, sit: 1, call: 1, steady: 1, talk: 1 }, HEAD_MAX = 0.52;   // ج٤: head ≤ 30° from vertical there
const LOWER = /^(Hips|.*UpLeg|.*Leg|.*Foot|.*ToeBase)$/;
const WALK_SPEED = 1.35, RUN_SPEED = 4.2;   // fallback strides (m/s at timeScale 1)
/** p4_move M1-03: the most gait cycles per second the legs ever show (a sprint ≈ 2.5–2.7 Hz) */
export const CADENCE_CAP = 2.7;

const _v = new THREE.Vector3(), _wp = new THREE.Vector3();
const _qa = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _qx = new THREE.Quaternion();
const _ax = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _h = new THREE.Vector3(), _k = new THREE.Vector3(), _f = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3();
const _qf = new THREE.Quaternion(), _qs = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _nrm = { x: 0, y: 1, z: 0 };
const SUPPORT_TURN = new THREE.Quaternion(Math.SQRT1_2, 0, Math.SQRT1_2, 0);
const LEGS = [['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase'], ['RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']];
const SEAT_CLEAR = [0, 0.05, 0.04, 0.02];     // أ٣: knee / ankle / toe joint at least this far above the sand under it
const _m1 = new THREE.Matrix4(), _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3();
// أ٥/ج١/ج٢ torch arm, actor space (x = actor's left, so the right side is −x), metres for an adult arm (scaled by arm
// length): wrist offset from the right shoulder joint · torch shaft (the grip's +Y) · chest yaw. HOLD: forearm forward and a
// little out, the brand leaning out to the right, its flame beside and above the head (≈ 0.7 m from the face). SWING:
// wind-up out to the right → apex with the arm out toward the target at 0.27 s → thrust held (the one-shot adds its hold);
// readable inside the 0.45 s lunge window.
const TORCH_HOLD = [-0.20, -0.24, 0.24, -0.30, 0.92, 0.24, 0];
const SWING = [[0, ...TORCH_HOLD], [0.12, -0.30, 0.06, 0.02, -0.45, 0.70, -0.55, -0.30], [0.27, -0.02, -0.06, 0.48, 0.05, 0.40, 0.92, 0.15], [0.45, 0, -0.10, 0.44, 0.06, 0.55, 0.83, 0.10]];
const SWING_T = 0.45, ARM_POLE = [-0.5, -0.8, -0.3];
const _a1 = new THREE.Vector3(), _a2 = new THREE.Vector3(), _a3 = new THREE.Vector3(), _a4 = new THREE.Vector3(), _a5 = new THREE.Vector3(), _a6 = new THREE.Vector3();
const _fa = new THREE.Vector3(), _fb = new THREE.Vector3(), _fc = new THREE.Vector3(), _qr = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _Z = new THREE.Vector3(0, 0, 1);
const _pa = new Float32Array(7), _pb = new Float32Array(7);
/** P7-TIMING: how far ahead (real s) a contact is announced — a foot plant (the gait can change speed: kept short) / a one-shot clip */
const LOOK_STEP = 0.022, LOOK_ONE = 0.1, LOOK_SWING = 0.05, LOCO = { walk: 1, run: 1, backstep: 1 }, SWING_PEAK = 0.195;
/** rotation whose basis is [u, n ⟂ u, u × n] */
function frameQuat(u, n, out) {
  _fa.copy(u).normalize(); _fb.copy(n).addScaledVector(_fa, -n.dot(_fa)).normalize(); _fc.crossVectors(_fa, _fb);
  return out.setFromRotationMatrix(_m1.makeBasis(_fa, _fb, _fc));
}
/** torch arm pose at swing time s (clamped to the keys) → out[7] */
function swingPose(s, out) {
  let i = 0; while (i < SWING.length - 2 && s >= SWING[i + 1][0]) i++;
  const A = SWING[i], B = SWING[i + 1], u = smoothstep(A[0], B[0], s);
  for (let k = 0; k < 7; k++) out[k] = A[k + 1] + (B[k + 1] - A[k + 1]) * u;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// per-model measurements (once per model id): stride of walk/run, stance phase, root offsets of sit/kneel/lie
const MEASURE = new Map(), MOTION_MEASURE = new WeakMap();
export function humanoidMeasure(G, id, motion) {
  const cache = motion ? MOTION_MEASURE : MEASURE;
  const key = motion || id;
  if (cache.has(key)) return cache.get(key);
  const M = { walk: { stride: WALK_SPEED, ph: 0 }, run: { stride: RUN_SPEED, ph: 0 }, ground: {}, seat: {}, ankle: 0.08, has: false };
  const inst = G.assets.instance(id);
  if (!inst) return M;                                   // stand-in: not cached, the real model may still arrive
  cache.set(key, M);
  try {
    const holder = new THREE.Group(); holder.add(inst); holder.updateMatrixWorld(true);
    const clips = {}; for (const c of motion?.animations || inst.userData.animations || []) clips[c.name] = c;
    const mixer = new THREE.AnimationMixer(inst); const bones = []; let hips = null, lf = null, rf = null;
    inst.traverse(o => { if (o.isBone) { bones.push(o); if (o.name === 'Hips') hips = o; if (o.name === 'LeftFoot') lf = o; if (o.name === 'RightFoot') rf = o; } });
    const sample = (clip, t) => { const a = mixer.clipAction(clip); a.play(); a.time = t; mixer.update(0); holder.updateMatrixWorld(true); return a; };
    const lowest = () => { let y = 1e9; for (const b of bones) { if (/end|front/.test(b.name)) continue; b.getWorldPosition(_v); if (_v.y < y) y = _v.y; } return y; };
    // lying / kneeling bodies rest on the back, side or knee (their joints sit inside the body): ground them by the skinned
    // mesh — 1 % of its vertices may touch the sand (the joint rule left مانع lying 54 % under the sand)
    let skin = null; inst.traverse(o => { if (o.isSkinnedMesh && !skin) skin = o; });
    const meshLow = () => { if (!skin) return lowest(); const P = skin.geometry.attributes.position, hs = []; for (let i = 0; i < P.count; i += 4) { _v.fromBufferAttribute(P, i); skin.applyBoneTransform(i, _v); _v.applyMatrix4(skin.matrixWorld); hs.push(_v.y); } hs.sort((a, b) => a - b); return hs[Math.floor(hs.length * 0.01)]; };
    const stride = (clip, fallback, k = 0.3) => {
      if (!clip || !lf) return { stride: fallback, ph: 0 };
      const N = 32, T = clip.duration, z = [], y = []; let best = 0;
      for (let i = 0; i < N; i++) { sample(clip, T * i / N); lf.getWorldPosition(_v); z.push(_v.z); y.push(_v.y); if (z[i] > z[best]) best = i; }
      const ymin = Math.min(...y), yr = Math.max(...y) - ymin; let sum = 0, n = 0;
      for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (y[i] < ymin + k * yr && y[j] < ymin + k * 1.5 * yr) { sum += -(z[j] - z[i]) / (T / N); n++; } }
      let s = n ? Math.abs(sum / n) : fallback; if (!(s > 0.3 && s < 9)) s = fallback;   // (abs: a back-step's planted foot moves forward)
      // p4_move M1-03: gait cycles in one loop of the clip (dhari's walk clip holds 3, the run 1) — the forward swings of the foot
      const zm = z.reduce((a, b) => a + b, 0) / N; let cyc = 0;
      for (let i = 0; i < N; i++) if (z[i] < zm && z[(i + 1) % N] >= zm) cyc++;
      cyc = Math.max(1, Math.min(4, cyc));
      mixer.stopAllAction();
      // stride = metres per gait cycle (not per clip loop); ph = cycle phase where the left foot is furthest forward; ankle = planted height
      return { stride: s * T / cyc, cycles: cyc, T, ph: (best / N * cyc) % 1, ankle: ymin };
    };
    // Measure only the planted part of the foot arc; heel lift made the stride too short and the cadence too fast.
    const w = stride(clips.walk, WALK_SPEED * (clips.walk ? clips.walk.duration : 1), 0.1), r = clips.run ? stride(clips.run, RUN_SPEED * clips.run.duration) : null;
    M.walk = { stride: w.stride, ph: w.ph, cycles: w.cycles || 1 }; if (w.ankle > 0 && w.ankle < 0.3) M.ankle = w.ankle;
    if (r) M.run = { stride: r.stride, ph: r.ph, cycles: r.cycles || 1 };
    // p6_motion: the back-step (Walk_Backward_with_Sword) has its own stride: a retreat plays it forward instead of the walk backwards
    // (p6_motion fix: its planted phase measured on the lowest 10 % of the foot's lift — at 30 % the heel lift and the end of the swing
    // were counted as planted and halved the speed: 0.90 m/cycle measured against ≈ 1.2 m stepped, the cadence 30 % fast, the feet slid)
    if (clips.backstep) { const b = stride(clips.backstep, WALK_SPEED * clips.backstep.duration * 0.8, 0.1); M.back = { stride: b.stride, cycles: b.cycles || 1 }; }
    // pose offsets: lowest joint of the pose vs the standing pose (ground); hips height/forward (saddle)
    const idle = clips.idle || clips.walk;
    const base = idle ? (sample(idle, 0), lowest()) : 0;
    const synth = (G.assets.meta(id) || {}).synth || [];
    M.synthSit = synth.includes('sit');
    for (const k in POSES) {
      const c = clips[k]; if (!c) continue;
      mixer.stopAllAction(); sample(c, c.duration * 0.98);        // each pose alone (it used to blend with the poses sampled before it)
      M.ground[k] = k === 'sit' && M.synthSit ? Math.max(0, -meshLow()) : k === 'ride' && synth.includes(k) ? 0 : k === 'lie' || k === 'kneel' ? -meshLow() : base - lowest();   // Ground the seated robe as well as the joints. Saddle fits use M.seat.
      if (hips) { hips.getWorldPosition(_v); M.seat[k] = { y: 0.1 - _v.y, z: -_v.z }; if (k === 'sit' && !M.synthSit) M.ground.sit = M.seat.sit.y + 0.2; }   // chair-style pose: sink into the sand
    }
    // V01: saddle seat from each pose clip ALONE; x centres the hips over the saddle (the clips carry a sideways hip offset)
    if (hips) for (const k in POSES) { const c = clips[k]; if (!c) continue; mixer.stopAllAction(); sample(c, c.duration * 0.98); hips.getWorldPosition(_v); M.seat[k] = { y: 0.1 - _v.y, z: -_v.z, x: -_v.x }; }
    M.has = true;
  } catch (e) { console.warn('[humanoid] measure failed', id, e); }
  return M;
}

// p4_stable PF-02: per-model spawn caches — the lower/upper clip split (per template animation list) and the skinned bounding
// sphere (per model + scale + mesh: SkinnedMesh.computeBoundingSphere skins every vertex, ≈ 7 ms of a ≈ 8 ms spawn on the Xeon)
const SPLIT = new WeakMap(), SPHERE = new Map();

/** Keep the hit above the hips and fit one authored backstep to the shove below them. */
export function addShoveRecoil(anims, seconds) {
  if (anims.some(clip => clip.name === 'shoveRecoil')) return;
  const hit = anims.find(clip => clip.name === 'hit'), step = anims.find(clip => clip.name === 'backstep');
  if (!hit || !step) return;
  const lower = track => LOWER.test(track.name.split('.')[0]);
  const tracks = hit.tracks.filter(track => !lower(track));
  for (const track of step.tracks.filter(lower)) {
    // All instances share these template clips and key values. Only the step timestamps change.
    const times = track.times.map(t => t * seconds / step.duration);
    tracks.push(new track.constructor(track.name, times, track.values, track.getInterpolation()));
  }
  anims.push(new THREE.AnimationClip('shoveRecoil', hit.duration, tracks));
}

/** p2_pacing: distance (m, before the quality scale 0.5 / 0.7 / 1) beyond which a character draws its LOD2 (≈ 2.4k triangles) */
export const FAR_LOD = 50;

export function createHumanoid(G, modelId, opts = {}) {
  const root = new THREE.Group(); root.name = opts.name || modelId;
  const inst = G.assets.instance(modelId);
  const meta = G.assets.meta(modelId) || {};
  const scale = opts.scale || 1;
  const height = (meta.height || 1.75) * scale;
  const M = inst ? humanoidMeasure(G, modelId, opts.motion) : null;
  let mixer = null, placeholder = null, lodReg = null, blob = null, farLod = null, far = false;
  const meshes = [], bones = {}, ownMats = [];
  let bareHand = null, swordHand = null, holdingSword = false, handRadius = 0, supportGrip = false;
  const raw = {};            // clip name -> { clip, L, U, O, dur, mk (contact markers), eu / oe (emitted up to: base / overlay), ls / os (sync) }
  const mkNames = [];        // P7-TIMING: the clips that carry contact markers
  const lodAt = { x: 0, z: 0 };

  if (inst) {
    inst.scale.multiplyScalar(scale);
    root.add(inst); root.updateMatrixWorld(true);
    mixer = new THREE.AnimationMixer(inst);
    inst.traverse(o => { if (o.isBone) bones[o.name] = o; if (o.isSkinnedMesh) meshes.push(o); });
    const anims = opts.motion?.animations || inst.userData.animations || [];
    if (opts.shoveSeconds) addShoveRecoil(anims, opts.shoveSeconds);
    let split = SPLIT.get(anims);
    if (!split || split.length !== anims.length) {      // (a clip lent later — ch1 gives mani dhari's 'pull' — rebuilds it)
      split = anims.map(clip => {
        const up = [], lo = [];
        for (const t of clip.tracks) (LOWER.test(t.name.split('.')[0]) ? lo : up).push(t);
        return [clip, new THREE.AnimationClip(clip.name + ':L', clip.duration, lo), new THREE.AnimationClip(clip.name + ':U', clip.duration, up)];
      });
      SPLIT.set(anims, split);
    }
    for (const [clip, cL, cU] of split) raw[clip.name] = { clip, dur: clip.duration || 1, L: mixer.clipAction(cL), U: mixer.clipAction(cU), O: null, mk: null, eu: 0, oe: 0, ls: true, os: true, lx: false, ox: false, lr: 0 };
    const MK = opts.motion?.markers || G.assets.manifest?.markers?.[modelId];
    if (MK) for (const n in raw) if (MK[n] && MK[n].length) { raw[n].mk = MK[n]; mkNames.push(n); }
    // explicit bounding spheres (inflated: animation raises arms) and LOD1 on the shared vertex buffers
    meshes.forEach((m, i) => {
      m.frustumCulled = true;
      const key = modelId + '|' + scale + '|' + i, bs = SPHERE.get(key);
      if (bs) { m.boundingSphere = bs.clone(); return; }
      try { m.computeBoundingSphere(); m.boundingSphere.radius = Math.max(m.boundingSphere.radius * 1.5, height * 0.9); SPHERE.set(key, m.boundingSphere.clone()); } catch (e) { m.frustumCulled = false; }
    });
    const geometryFor = opts.geometryFor;
    if (geometryFor) for (const mesh of meshes) mesh.geometry = geometryFor(mesh.geometry);
    if (meshes.length === 1) bareHand = meshes[0].geometry;
    const reduced = level => {
      const geo = G.assets.lodGeometry?.(modelId, level);
      return geo && geometryFor ? geometryFor(geo) : geo;
    };
    const lodGeo = reduced(1);
    if (lodGeo && meshes.length === 1 && G.lod) {
      const full = meshes[0].geometry;
      // p2_pacing (T-09, c5_signal 256k): a third, far level — LOD2 beyond FAR_LOD m (× the quality's LOD scale; the hero, who is
      // pinned, only beyond 70 m: a cinematic cut far from him). A wide shot no longer carries every distant man at 12–23k triangles.
      const lod2 = reduced(2), pinned = !!opts.pinLod;
      let svc = -1;
      const apply = () => {
        const base = far && lod2 && lod2 !== lodGeo ? lod2 : svc > 0 ? lodGeo : full;
        meshes[0].geometry = holdingSword ? swordHand(base) : base;
      };
      lodReg = G.lod.add({ at: lodAt, near: 18, pinned, set(level) { svc = level; apply(); } });   // F04: the hero passes pinLod
      farLod = { apply, pinned };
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
  // أ٥: the right arm's bind data (actor space) for the procedural torch layer, and the grip socket: palm centre, +Y = the
  // fist's thumb side (⟂ the hand) so a held shaft leaves the fist upright when the forearm points forward (the old handR
  // socket ran the torch along the hand, i.e. through the forearm, whenever the hand was turned up)
  const arm = bones.RightArm && bones.RightForeArm && bones.RightHand ? (() => {
    root.updateMatrixWorld(true); root.getWorldQuaternion(_qr).invert();
    const A = bones.RightArm, F = bones.RightForeArm, H = bones.RightHand, pa = new THREE.Vector3(), pf = new THREE.Vector3(), ph = new THREE.Vector3();
    A.getWorldPosition(pa); F.getWorldPosition(pf); H.getWorldPosition(ph);
    const q = o => o.getWorldQuaternion(new THREE.Quaternion()).premultiply(_qr);
    const rA = pf.clone().sub(pa).applyQuaternion(_qr).normalize(), rF = ph.clone().sub(pf).applyQuaternion(_qr).normalize();
    const rS = new THREE.Vector3(0, 0, 1).addScaledVector(rF, -rF.z).normalize(), a = pa.distanceTo(pf), b = pf.distanceTo(ph), k = (a + b) / 0.54;
    const g = new THREE.Object3D(); g.name = 'socket:gripR';
    const x = new THREE.Vector3().crossVectors(rS, rF), Qs = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, rS, rF));
    g.quaternion.copy(q(H).invert().multiply(Qs));
    H.getWorldScale(_v); root.getWorldScale(_wp); g.scale.set(_wp.x / _v.x, _wp.y / _v.y, _wp.z / _v.z);
    root.getWorldQuaternion(_qp);
    g.position.copy(H.worldToLocal(ph.clone().add(rF.clone().multiplyScalar(0.085 * k).add(x.clone().multiplyScalar(0.02 * k)).applyQuaternion(_qp))));
    H.add(g); sockets.gripR = g;
    return { A, F, H, a, b, k, qA: q(A), qF: q(F), qH: q(H), rA, rF, rS, w: 0, hold: false, swing: -1, swingW: 0 };
  })() : null;
  const support = SUPPORT_PALMS[modelId] && bones.LeftArm && bones.LeftForeArm && bones.LeftHand ? (() => {
    root.updateMatrixWorld(true); root.getWorldQuaternion(_qr).invert();
    const A = bones.LeftArm, F = bones.LeftForeArm, H = bones.LeftHand;
    A.getWorldPosition(_h); F.getWorldPosition(_k); H.getWorldPosition(_f);
    const k = (_h.distanceTo(_k) + _k.distanceTo(_f)) / .54;
    _u.subVectors(_f, _k).applyQuaternion(_qr).normalize();
    _w.set(0, 0, -1).addScaledVector(_u, _u.z).normalize(); _ax.crossVectors(_w, _u);
    _m1.makeBasis(_ax, _w, _u); _qs.setFromRotationMatrix(_m1);
    const g = new THREE.Object3D(); g.name = 'socket:gripL';
    H.getWorldQuaternion(_qi).premultiply(_qr).invert(); g.quaternion.copy(_qi.multiply(_qs));
    H.getWorldScale(_v); root.getWorldScale(_wp); g.scale.copy(_wp).divide(_v);
    root.getWorldQuaternion(_qp); _u.multiplyScalar(.085 * k).addScaledVector(_ax, .02 * k).applyQuaternion(_qp).add(_f);
    g.position.copy(H.worldToLocal(_u)); H.add(g); sockets.gripL = g;
    return { H, grip: g, inverse: g.quaternion.clone().invert(), chain: createRifleSupport(A, F, H) };
  })() : null;
  // clean clip pose of every bone: restored before each mixer update, so the layers applied after it (feet, seat, arm,
  // head look) never accumulate on tracks the mixer does not rewrite (it skips unchanged values: held / constant poses)
  const boneList = Object.values(bones), clean = boneList.map(b => b.quaternion.clone());
  const bindHead = bones.Head ? (root.updateMatrixWorld(true), bones.Head.getWorldQuaternion(new THREE.Quaternion()).premultiply(root.getWorldQuaternion(new THREE.Quaternion()).invert())) : null;

  // ---- state
  let curName = null, baseLoop = 'idle', yawTarget = 0, yawRate = 0, skip = false, acc = 0, lastX = 1e9, lastZ = 1e9;
  let drop = 0, dropT = 0, dropZ = 0, dropZT = 0, dropX = 0, dropXT = 0, seated = false, baseRate = 12;
  let loco = false, locoSpeed = 0, phase = 0, bphase = 0;
  // p6_motion: a "living hold" (the playing clip bounces between two of its own times at `rate` instead of freezing on a frame: the
  // rifle's aimed hold)
  const pp = { on: false, a: 0, b: 0, rate: 0.3 };
  // p4_stable P8: built in one go (keys added one by one put an object with more than ≈ 20 clips in V8's dictionary mode, where
  // every weight write allocated a number: ≈ 1 KB per fighter per frame)
  const bw = Object.fromEntries(Object.keys(raw).map(n => [n, 0])), bt = Object.fromEntries(Object.keys(raw).map(n => [n, 0]));   // base weights / targets (by raw clip name)
  const ow = {}, ot = {};          // overlay weights / targets
  // F21 foot placement: per-leg bones, damped ground offsets under each ankle, pelvis drop, blend weight
  const legs = LEGS.every(l => l.every(n => bones[n])) ? LEGS.map(l => l.map(n => bones[n])) : null;
  const footOff = [0, 0], planted = [0, 0]; let pelvis = 0, ikW = 0, fitW = 0, fitLift = 0;
  const FK = { lo: 0, ankle: 0.08, ry: 0 };       // p5_smooth S2: footIK's per-tick values for its per-leg functions (fields, in place)
  let ovRate = 8, ovName = null, onceTimer = 0, onceOn = null, onceBack = null, lookW = 0, lookWT = 0, lookYaw = 0, lookPitch = 0, lookTarget = null, gtime = G.vrng.next() * 10;
  let flT = 9, flA = 0, flY = 0;                 // p6_motion fix: the additive spine flinch (raiders' blows, Dhari's block)
  for (const n in raw) { bw[n] = bt[n] = 0; }
  const idleName = raw.idle ? 'idle' : raw.walk ? 'walk' : Object.keys(raw)[0];
  if (idleName) bw[idleName] = bt[idleName] = 1;
  for (const n in raw) { const r = raw[n]; r.L.play(); r.U.play(); r.L.enabled = r.U.enabled = bw[n] > 0; r.L.timeScale = r.U.timeScale = 1; }

  const resolve = name => {                 // logical → real clip name (never throws)
    let n = name, guard = 0;
    while (n && !raw[n] && guard++ < 4) n = FALLBACK[n];
    return raw[n] ? n : idleName;
  };
  const riderState = {};                                            // P6-ANIMALS: the rider response's own state (animal.js G.p6.rider)
  /** P1-10: a sit on a saddle (or in the air while mounting) is the astride 'ride' clip */
  const airborne = () => root.parent === G.scene && root.position.y > G.world.terrain.heightAt(root.position.x, root.position.z) + 0.05;
  const seatClip = name => (name === 'sit' && raw.ride && actor.astride && (seated || airborne()) ? 'ride' : name);
  const setDrop = name => {
    const pose = POSES[name] ? seatClip(name) : null;
    dropXT = 0;
    if (!pose || !M) { dropT = 0; dropZT = 0; return; }
    const real = raw[pose] ? pose : (pose === 'lie' || pose === 'kneel') && raw.sit ? 'sit' : pose;
    const extra = pose === 'lie' && !raw.lie && !M.synthSit ? -0.35 : 0;
    if ((seated || real === 'ride') && M.seat[real]) { dropT = M.seat[real].y + extra; dropZT = M.seat[real].z; dropXT = M.seat[real].x || 0; }   // V01: x = centred on the saddle
    else { dropT = (M.ground[real] || (raw[pose] ? 0 : (pose === 'kneel' ? -0.4 : -0.6))) + extra; dropZT = 0; }
  };
  const tScale = s => (G.state.fastText ? Math.min(s, 0.08) : s);

  /**
   * أ٣: the seated pelvis and legs follow the ground normal (≤ 22°) while the lower spine keeps the back upright.
   * On inclines the hem can settle downhill or rise uphill. Knee, ankle and toe clearances bound the descent.
   */
  let supportX = NaN, supportZ, supportYaw, clothLift = 0;
  function seatFit(dt) {
    fitW = M && M.synthSit && root.parent === G.scene && !seated && raw.sit ? bw.sit : 0;   // follows the sit clip's own blend
    if (fitW < 0.002) { fitW = 0; fitLift = 0; supportX = NaN; clothLift = 0; return; }
    const T = G.world.terrain, p = root.position, hips = bones.Hips, sp = bones.Spine02;
    T.normalAt(p.x, p.z, _nrm); _u.set(_nrm.x, _nrm.y, _nrm.z);
    const ang = _u.angleTo(_up); if (ang > 0.38) _u.lerpVectors(_up, _u, 0.38 / ang).normalize();
    _qs.setFromUnitVectors(_up, _u); _qf.identity().slerp(_qs, fitW);
    root.updateMatrixWorld(true);
    if (hips) { worldRotate(hips, _qf); hips.updateMatrixWorld(true); }
    if (sp) { _qi.copy(_qf).invert(); worldRotate(sp, _qi); sp.updateMatrixWorld(true); }
    const offset = inst.position.y - drop;    // measure from the authored pose, including any fading standing IK
    let need = -Infinity;
    for (const l of legs) for (let j = 1; j < 4; j++) { l[j].getWorldPosition(_v); need = Math.max(need, SEAT_CLEAR[j] - (_v.y - T.heightAt(_v.x, _v.z)) + offset); }
    // Check the posed garment once when a ground sitter settles on a new incline.
    const mesh = meshes[0];
    if (ang > 0.08 && fitW > 0.98 && Math.abs(drop - dropT) < 0.005 && mesh?.isSkinnedMesh) {
      if (p.x !== supportX || p.z !== supportZ || root.rotation.y !== supportYaw) {
        supportX = p.x; supportZ = p.z; supportYaw = root.rotation.y;
        const heights = [], count = mesh.geometry.attributes.position.count;
        for (let i = 0; i < count; i += Math.max(1, Math.floor(count / 256))) {
          mesh.getVertexPosition(i, _v); mesh.localToWorld(_v);
          heights.push(T.heightAt(_v.x, _v.z) - _v.y + offset);
        }
        heights.sort((a,b) => b-a);
        clothLift = heights[Math.floor(heights.length * 0.01)];
      }
      need = Math.max(need, clothLift);
    } else { supportX = NaN; clothLift = 0; need = Math.max(0, need); }
    fitLift = need > fitLift ? need : fitLift + (need - fitLift) * (1 - Math.exp(-2 * dt));
    inst.position.y = drop + fitLift; inst.updateMatrixWorld(true);
  }

  /**
   * F21: feet on sloped sand. Runs right after the mixer (the clip pose is fresh every update, so nothing accumulates).
   * Each ankle moves by the terrain height under it relative to the root (a foot in the air reaches down only as it
   * lands); the pelvis drops to the lowest foot's ground (plus a little knee slack on steep sand) so that leg can reach;
   * a two-bone IK (hip-knee-ankle, knee in its animated bend plane, soft reach) puts each ankle on its target; planted
   * soles tilt toward the ground normal. Only for actors standing on the terrain within 30 m of the camera; fades in/out
   * so poses, mounting arcs and knock-downs never pop.
   */
  function footIK(dt, cam) {
    const T = G.world.terrain, p = root.position, ry = p.y;
    const on = actor.footIK && curName !== 'sit' && root.parent === G.scene && !seated && dropT === 0 && Math.abs(root.rotation.x) < 0.01 && Math.abs(ry - T.heightAt(p.x, p.z)) < 0.05 && dist2(cam.x, cam.z, p.x, p.z) < 900;
    ikW += ((on ? 1 : 0) - ikW) * (1 - Math.exp(-8 * dt));
    if (ikW < 0.002) { ikW = 0; pelvis = footOff[0] = footOff[1] = 0; return; }
    root.updateMatrixWorld(true);
    FK.lo = 0; FK.ankle = M ? M.ankle : 0.08; FK.ry = ry;
    for (let i = 0; i < 2; i++) footGround(i);                            // p5_smooth S2: per-leg parts are small functions (FK: scratch)
    let lo = FK.lo;
    T.normalAt(p.x, p.z, _nrm);
    lo -= 0.1 * Math.min(1, Math.sqrt(Math.max(0, 1 - _nrm.y * _nrm.y)) / _nrm.y / 0.65);  // softer knees on steep sand
    pelvis = lo < pelvis ? Math.max(lo, pelvis - 2 * dt) : pelvis + (lo - pelvis) * (1 - Math.exp(-10 * dt));   // drops at once (≤ 2 m/s), rises softly
    inst.position.y = drop + pelvis * ikW; inst.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) legIK(i);
  }
  /** ground under leg i's ankle (a swinging foot also clears the ground under its toe; a planted sole tilts instead) → footOff[i], FK.lo */
  function footGround(i) {
    const T = G.world.terrain, ry = FK.ry, ankle = FK.ankle;
    legs[i][2].getWorldPosition(_f); legs[i][3].getWorldPosition(_k);
    const gA = T.heightAt(_f.x, _f.z), gT = T.heightAt(_k.x, _k.z);
    planted[i] = 1 - smoothstep(ankle + 0.02, ankle + 0.3, _f.y - ry);
    let off = clamp((gT > gA ? gA + (gT - gA) * (1 - planted[i]) : gA) - ry, -0.45, 0.45);
    if (off < FK.lo) FK.lo = off;                                         // the pelvis is lowered ahead of a landing foot …
    if (off < 0) off *= 0.3 + 0.7 * planted[i];                           // … which itself reaches down only as it lands
    footOff[i] = off;
  }
  /** two-bone IK of leg i onto its target (knee in its animated bend plane, soft reach), the sole tilted toward the slope while planted */
  function legIK(i) {
    const T = G.world.terrain, yaw = root.rotation.y;
    const up = legs[i][0], kn = legs[i][1], ft = legs[i][2];
    up.getWorldPosition(_h); kn.getWorldPosition(_k); ft.getWorldPosition(_f);
    ft.getWorldQuaternion(_qf);                                           // keep the clip's foot orientation through the IK
    _t.copy(_f); _t.y += (footOff[i] - pelvis) * ikW;
    if (actor.stepFootTarget) actor.stepFootTarget(i, _t, _qf);
    const a = _h.distanceTo(_k), b = _k.distanceTo(_f), s1 = (a + b) * 0.999, s0 = Math.min(Math.max((a + b) * 0.95, _h.distanceTo(_f)), s1 - 1e-3);
    let d = Math.max(_h.distanceTo(_t), Math.abs(a - b) + 1e-3);
    if (d > s0) d = s0 + (s1 - s0) * (1 - Math.exp(-(d - s0) / (s1 - s0)));   // soft reach beyond the clip's own: no knee snap
    _u.subVectors(_k, _h); _w.subVectors(_f, _k); _ax.crossVectors(_u, _w);
    // knee hinge: the animated bend plane, blended continuously toward the actor's left as the leg straightens (bend forward)
    _ax.multiplyScalar(1 / (a * b)); _ax.x += Math.cos(yaw) * 0.25; _ax.z -= Math.sin(yaw) * 0.25; _ax.normalize();
    const cur = Math.PI - _u.angleTo(_w), want = Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
    _qi.setFromAxisAngle(_ax, cur - want); worldRotate(kn, _qi); kn.updateMatrixWorld(true);
    ft.getWorldPosition(_f); _u.subVectors(_f, _h).normalize(); _w.subVectors(_t, _h).normalize();
    _qi.setFromUnitVectors(_u, _w); worldRotate(up, _qi); up.updateMatrixWorld(true);
    // sole: back to the clip's world orientation, tilted toward the slope while planted
    const pw = planted[i] * ikW;
    _w.set(_nrm.x, _nrm.y, _nrm.z); _qs.setFromUnitVectors(_up, _w); _qi.identity().slerp(_qs, pw);
    _qf.premultiply(_qi); kn.getWorldQuaternion(_qs); ft.quaternion.copy(_qs.invert().multiply(_qf)); ft.updateMatrixWorld(true);
    // a planted toe never ends under the sand (side-on to a steep slope the rolled sole swung the uphill toe ≈ 2 cm deep)
    if (pw > 0.01) {
      legs[i][3].getWorldPosition(_k); const gk = T.heightAt(_k.x, _k.z);
      if (_k.y < gk) { ft.getWorldPosition(_h); _u.subVectors(_k, _h); _w.copy(_u); _w.y += (gk - _k.y) * pw; _qi.setFromUnitVectors(_u.normalize(), _w.normalize()); worldRotate(ft, _qi); ft.updateMatrixWorld(true); }
    }
  }

  /**
   * أ٥/ج١/ج٢: the torch arm. Only the right arm (+ a little chest turn into the swing) is driven; legs, left arm and head
   * keep the base clip (the 'torch' / 'swing' clips drove the whole upper body: the free left arm stuck out palm-up, the
   * torso twisted, the generic two-handed Attack lunged with both arms over the head). Two-bone IK from the shoulder to a
   * wrist target in the actor's frame, elbow down-out-back; the forearm and hand roll so the grip's +Y is the shaft, the
   * hand ⟂ the shaft (a fist). Blended in/out; the swing returns to the hold over 0.25 s.
   */
  function armLayer(dt) {
    const A = arm;
    if (A.swing >= 0) A.swing += dt; else if (A.swingW > 0) A.swingW = Math.max(0, A.swingW - dt / 0.25);
    A.w += ((A.hold || A.swing >= 0 || A.swingW > 0 ? 1 : 0) - A.w) * (1 - Math.exp(-12 * dt));
    if (A.w < 0.002) { A.w = 0; return; }
    swingPose(A.swing >= 0 ? A.swing : SWING_T, _pa);
    const sw = A.swingW, w = A.w;
    for (let i = 0; i < 7; i++) _pb[i] = TORCH_HOLD[i] + (_pa[i] - TORCH_HOLD[i]) * sw;
    _pb[0] += Math.sin(gtime * 1.3) * 0.012 * (1 - sw); _pb[1] += Math.sin(gtime * 1.7) * 0.01 * (1 - sw);   // the hold breathes
    root.updateMatrixWorld(true); root.getWorldQuaternion(_qr);
    const ch = bones.Spine01, tw = _pb[6] * w;
    if (ch && Math.abs(tw) > 1e-3) { _qt.setFromAxisAngle(_a1.copy(_up).applyQuaternion(_qr), tw); worldRotate(ch, _qt); ch.updateMatrixWorld(true); }
    A.A.getWorldPosition(_a1);                                                                       // shoulder S
    _a2.set(_pb[0], _pb[1], _pb[2]).applyAxisAngle(_up, _pb[6] * 0.6).multiplyScalar(A.k).applyQuaternion(_qr).add(_a1);   // wrist target
    _a3.subVectors(_a2, _a1); let d = _a3.length(); _a3.multiplyScalar(1 / Math.max(d, 1e-6));
    const a = A.a, b = A.b; d = clamp(d, Math.abs(a - b) + 1e-3, (a + b) * 0.999);
    const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    _a4.set(ARM_POLE[0], ARM_POLE[1], ARM_POLE[2]).applyQuaternion(_qr); _a4.addScaledVector(_a3, -_a4.dot(_a3)).normalize();
    _a5.copy(_a1).addScaledVector(_a3, a * cosA).addScaledVector(_a4, a * sinA);                    // elbow
    _a6.copy(_a1).addScaledVector(_a3, d);                                                           // wrist
    _u.subVectors(_a5, _a1).normalize(); _w.subVectors(_a6, _a5).normalize();                       // upper arm, forearm
    _f.set(_pb[3], _pb[4], _pb[5]).applyAxisAngle(_up, _pb[6] * 0.6).applyQuaternion(_qr).normalize();   // shaft
    _t.copy(_w).addScaledVector(_u, -_w.dot(_u)); if (_t.lengthSq() < 1e-8) _t.copy(_a4);
    setArmBone(A.A, A.qA, A.rA, _Z, _u, _t, w);                                                      // front of the upper arm = the elbow's fold
    setArmBone(A.F, A.qF, A.rF, A.rS, _w, _f, w);                                                    // thumb side toward the shaft
    _h.copy(_w).addScaledVector(_f, -_w.dot(_f)).normalize();
    setArmBone(A.H, A.qH, A.rF, A.rS, _h, _f, w);
  }
  /** bone world rotation = frame(u1, n1) · frame(u0, n0)⁻¹ · bind (u0 / n0 / bind in actor space, turned by the root) */
  function setArmBone(bone, qBind, u0, n0, u1, n1, w) {
    _e1.copy(u0).applyQuaternion(_qr); _e2.copy(n0).applyQuaternion(_qr);
    frameQuat(_e1, _e2, _qa); frameQuat(u1, n1, _qd);
    _qd.multiply(_qa.invert()).multiply(_qt.copy(_qr).multiply(qBind));
    bone.parent.getWorldQuaternion(_qs); _qs.invert().multiply(_qd);
    bone.quaternion.slerp(_qs, w); bone.updateMatrixWorld(true);
  }

  // ---- P7-TIMING contacts (see the header). CT: one reused event object per actor (listeners read it at once, never keep it)
  const CT = { actor: null, kind: '', foot: null, clip: '', layer: '', in: 0, at: 0, x: 0, z: 0, model: modelId }, CX = { actor: null, clip: '' };
  /** P7 fix: a foot placement whose clip still blends in when it is reached (the in-fight get-up out of the fall's flung legs): it waits for the
   *  real foot — ankle or toe within 0.5 cm of the clip's own heights there (marker h; in game it rests ≈ 1 cm lower: ≈ 1.5 cm over its rest) —
   *  predicted on its fall speed, never before the clip's time */
  const PQ = { on: false, f: 'L', n: '', h: null, at: 0, t0: 0, lh: 0 };
  let ctNow = -1;
  function contact(kind, foot, clip, layer, inS) {
    if (root.parent === G.scene) { CT.x = root.position.x; CT.z = root.position.z; } else { root.getWorldPosition(_wp); CT.x = _wp.x; CT.z = _wp.z; }
    CT.actor = actor; CT.kind = kind; CT.foot = foot; CT.clip = clip; CT.layer = layer; CT.in = inS; CT.at = G.time.now + inS;
    G.events.emit('anim:contact', CT);
  }
  function contacts(step) {
    const now = G.time.now, realDt = ctNow < 0 || now - ctNow <= 0 ? Math.max(step, 1e-3) : now - ctNow, kRate = step / realDt; ctNow = now;
    for (let i = 0; i < mkNames.length; i++) {
      const n = mkNames[i], r = raw[n];
      scan(r, r.L, bt[n] >= 0.5 && r.L.enabled, n, false, kRate, realDt);
      if (r.O) scan(r, r.O, (ot[n] || 0) >= 0.5 && r.O.enabled, n, true, kRate, realDt);
    }
    if (PQ.on) {
      const sd = PQ.f === 'L' ? 'Left' : 'Right', T = G.world.terrain;
      bones[sd + 'Foot'].getWorldPosition(_a1); bones[sd + 'ToeBase'].getWorldPosition(_a2);
      const h = Math.min(_a1.y - T.heightAt(_a1.x, _a1.z) - PQ.h[0] * scale, _a2.y - T.heightAt(_a2.x, _a2.z) - PQ.h[1] * scale) - 0.005;   // (the foot rests ≈ 1 cm under the clip's own heights there)
      const v = (h - PQ.lh) / realDt; PQ.lh = h;
      const inS = Math.max(h <= 0 || now - PQ.t0 > 0.6 ? 0 : v < 0 ? h / -v : 9, PQ.at - now);
      if (inS <= realDt + LOOK_STEP) { PQ.on = false; contact('plant', PQ.f, PQ.n, 'base', inS); }
    }
  }
  const gaitW = w => (w.walk || 0) + (w.run || 0) + (w.backstep || 0);
  /** announce clip n's markers that the action reaches within the look-ahead (each once: r.eu / r.oe = the clip time announced up to) */
  function scan(r, a, on, n, ov, kRate, realDt) {
    const c = a.time, dur = r.dur, loop = a.loop === THREE.LoopRepeat, lo = loco && !ov && LOCO[n] === 1;
    let eu = ov ? r.oe : r.eu;
    if (!on || (ov ? r.os : r.ls)) {
      // a contact announced but not reached when its clip lets go (a stop, a blow cut short): anim:cancel — its scheduled sound never plays
      // (a gait clip handing over to the other gait keeps its step — both clips put the foot down on the one shared phase — only a stop cancels)
      // (once per letting go: a clip that has let go and keeps playing backwards — a hold's ping-pong, a feint's retime — re-armed it every tick)
      const keep = lo && loco && bt[idleName] < 0.5;
      if (!keep && !(ov ? r.os || r.ox : r.ls || r.lx) && eu > c + 1e-4 && !(loop && c < eu - dur * 0.5)) { CX.actor = actor; CX.clip = n; G.events.emit('anim:cancel', CX); }
      if (!on && !ov && PQ.n === n) PQ.on = false;                         // (a pending plant of a clip that let go never lands)
      if (ov) { r.oe = c; r.os = false; r.ox = !on; } else { r.eu = c; r.ls = false; r.lx = !on; } return;
    }
    if (ov) r.ox = false; else r.lx = false;
    if (loop && c < eu - dur * 0.5) eu -= dur;                             // the loop came round
    const ts = lo ? r.lr : a.timeScale, rate = lo ? ts : ts * kRate;
    if (!(ts > 1e-4)) { if (ov) r.oe = Math.max(eu, c); else r.eu = Math.max(eu, c); return; }   // paused or played backwards: nothing ahead
    // (kept short: a retime inside the look-ahead would misplace a contact — a raider's wind-up turns to 1:1 ≈ 0.12 s before his blow)
    const mk = r.mk, N = mk.length;
    out: for (let cyc = 0; cyc < (loop ? 2 : 1); cyc++) for (let i = 0; i < N; i++) {
      const m = mk[i].t + cyc * dur;
      if (m <= eu) continue;
      const inS = m <= c ? 0 : !lo && actor.realFor ? actor.realFor((m - c) / ts) : rate > 1e-6 ? (m - c) / rate : Infinity;
      if (inS > realDt + (lo ? LOOK_STEP : mk[i].k === 'swing' ? LOOK_SWING : LOOK_ONE)) break out;
      eu = m;
      if (lo && gaitW(bw) + (gaitW(bt) - gaitW(bw)) * (1 - Math.exp(-baseRate * inS)) < 0.5) continue;   // (a step while the gait is still under half its blend from standing: a shuffle, no plant)
      if (mk[i].h && !ov && bones.LeftToeBase && 1 - (1 - bw[n]) * Math.exp(-baseRate * inS) < 0.97) {   // a plant while its clip blends in: the real foot
        if (PQ.on) contact('plant', PQ.f, PQ.n, 'base', 0);
        PQ.on = true; PQ.f = mk[i].f; PQ.n = n; PQ.h = mk[i].h; PQ.at = G.time.now + inS; PQ.t0 = G.time.now; PQ.lh = NaN; continue;
      }
      contact(mk[i].k, mk[i].f || null, n, ov ? 'overlay' : 'base', inS);
    }
    if (ov) r.oe = eu; else r.eu = eu;
  }

  const actor = {
    root, modelId, height, tintable: !!inst, measure: M,
    /** P7-TIMING: the owner's clock → real seconds for `clipSeconds` of it (a fight's hit-stop / slow motion; null = real time) */
    realFor: null,
    pos: root.position,
    get yaw() { return root.rotation.y; },
    set yaw(v) { root.rotation.y = v; yawTarget = v; },
    get clip() { return curName; },
    get clipTime() { return raw[resolve(seatClip(curName))]?.L.time ?? 0; },
    get seated() { return seated; },
    get overlayClip() { return ovName; },
    /** 0 = full mesh, 1 = LOD1, -1 = no LOD registered */
    get lodLevel() { return lodReg ? (far && farLod ? 2 : lodReg.level) : -1; },
    /** F21 foot placement on slopes (on by default; fades out while seated, posed, airborne or far away) */
    footIK: true,
    /** V01 astride riding pose while seated on a saddle (on by default) */
    astride: true,
    has: name => !!raw[name],
    /** p6_motion fix: an additive spine bend toward world yaw y (the top goes away from a blow), a rad at its peak (≈ 0.06 s), settled in
     *  ≈ 0.3 s — a(t) = a·16t·e^(1−16t), exact at any dt; applied after the mixer each tick, so nothing piles up (was raiders.js feel()) */
    flinch(y, a) { flY = y; flA = a; flT = 0; },

    place(x, z, yaw) {
      if (root.parent === G.scene) root.position.set(x, G.world.terrain.heightAt(x, z), z);
      if (yaw !== undefined) { root.rotation.y = yaw; yawTarget = yaw; yawRate = 0; }
    },
    /** Loop a logical clip (ends locomotion mode). */
    play(name, { fade = 0.25, loop = true, speed = 1, from = 0 } = {}) {
      loco = false; pp.on = false;
      const n = resolve(seatClip(name));
      if (loop) baseLoop = name;
      curName = name; baseRate = 3 / Math.max(0.03, fade);
      setDrop(name);
      if (!mixer || !n) return;
      const r = raw[n];
      const fresh = bw[n] < 0.05 || !loop || bt[n] < 0.5, rep = loop && !HOLD[n];   // a held clip repeats play() without restarting
      for (const k in bt) bt[k] = k === n ? 1 : 0;
      if (fresh && r.mk) { r.eu = (from > 0 ? Math.min(from, r.dur) : 0) - 1e-4; r.ls = false; }   // P7: a marker at `from` itself is announced
      for (const a of [r.L, r.U]) {
        if (fresh) { a.reset(); a.time = from > 0 ? Math.min(from, r.dur) : 0; }
        a.setLoop(rep ? THREE.LoopRepeat : THREE.LoopOnce, rep ? Infinity : 1); a.clampWhenFinished = true; a.paused = false;
        a.timeScale = n === 'idle' || !FALLBACK[name] || raw[name] ? speed : speed * (name === 'run' ? 1.6 : 1);
      }
      // Jaber's authored take turns before settling at the shoulder. Once raised,
      // keep its breathing section alive instead of replaying that turn in a loop.
      if (modelId === 'jaber' && n === 'aim' && loop && speed) actor.holdBetween(1.0, 2.0, .25);
    },
    /** Play a clip once; resolves when finished (sim time). hold = stay on the last frame. */
    playOnce(name, { fade = 0.2, speed = 1, hold = false } = {}) {
      const back = baseLoop;
      actor.play(name, { fade, loop: false, speed });
      const n = resolve(seatClip(name));
      const dur = tScale(mixer && raw[n] ? raw[n].dur / Math.max(0.01, speed) : 1.0);
      let t = 0;
      return G.scope.task(dt => { t += dt; if (t < dur) return undefined; if (!hold) actor.play(back, { fade: 0.25 }); return true; });
    },
    /** p2_combat: change the speed of the playing base clip (no restart; p6_motion: a negative speed plays it back toward its start) */
    retime(speed) { if (!mixer || loco) return; pp.on = false; const r = raw[resolve(seatClip(curName))]; if (r) r.L.timeScale = r.U.timeScale = speed; },
    /** p6_motion: hold the playing clip alive — once it reaches `b` it plays back and forth between a and b at `rate` (the clip's own
     *  held stretch: breathing, sway) instead of a frozen frame */
    holdBetween(a, b, rate = 0.3) { const r = mixer && !loco ? raw[resolve(seatClip(curName))] : null; if (!r) return; pp.on = true; pp.a = a; pp.b = Math.min(b, r.dur - 0.05); pp.rate = rate; },
    /** p6_motion: the hips' travel the pipeline took out of a clip (manifest root.<clip>, metres, actor space: +z forward, +x its left)
     *  at clip time t → out {x, z} (zero when the clip has none) — the game replays it on the root so planted feet do not slide */
    rootAt(name, t, out) {
      const c = (opts.motion?.root || meta.root)?.[name]; out.x = 0; out.z = 0; if (!c || !c.length) return out;
      let i = 0; while (i < c.length - 2 && c[i + 1][0] <= t) i++;
      const A = c[i], B = c[Math.min(c.length - 1, i + 1)], u = B[0] > A[0] ? clamp((t - A[0]) / (B[0] - A[0]), 0, 1) : 0;
      out.x = (A[1] + (B[1] - A[1]) * u) * scale; out.z = (A[2] + (B[2] - A[2]) * u) * scale; return out;
    },
    /** Idle / walk / run blended by ground speed with a shared phase; call every tick while moving. */
    locomotion(speed) {
      if (!loco) { loco = true; pp.on = false; baseRate = 6; for (const k in bt) bt[k] = 0; if (mixer) for (const n of ['walk', 'run', 'idle', 'backstep']) if (raw[n]) { raw[n].L.reset(); raw[n].U.reset(); raw[n].L.timeScale = raw[n].U.timeScale = n === 'idle' ? 1 : 0; raw[n].ls = true; } }
      locoSpeed = speed; const sa = Math.abs(speed); curName = sa < 0.15 ? 'idle' : sa > 3.2 && raw.run ? 'run' : 'walk';
      dropT = 0; dropZT = 0; dropXT = 0;
    },
    /** Upper-body layer over the base (carry a torch, call, aim). null removes it. */
    overlay(name, { fade = 0.25 } = {}) {
      ovRate = 3 / Math.max(0.03, fade);
      for (const k in ot) ot[k] = 0;
      if (arm) { arm.hold = name === 'torch'; arm.swing = -1; }   // أ٥: the torch is held by the procedural right arm
      const n = name && raw[name] && !(arm && PROC[name]) ? name : null;
      ovName = arm && PROC[name] ? name : n; onceTimer++; onceOn = null;          // any overlay call supersedes a running one-shot
      if (!n || !mixer) return;
      const r = raw[n];
      if (!r.O) { r.O = mixer.clipAction(new THREE.AnimationClip(n + ':O', r.clip.duration, r.U.getClip().tracks)); r.O.play(); r.O.enabled = false; ow[n] = 0; }
      if ((ow[n] || 0) < 0.05) { r.O.reset(); r.O.time = 0; r.oe = -1e-4; r.os = false; }
      r.O.setLoop(THREE.LoopRepeat, Infinity); r.O.paused = false; r.O.timeScale = 1;
      ot[n] = 1;
    },
    /** Upper-body one-shot; resolves when finished (+hold seconds), then returns to the previous overlay. */
    overlayOnce(name, { fade = 0.12, hold = 0, speed = 1 } = {}) {
      const back = onceOn && onceOn === name ? onceBack : ovName, n = name && raw[name] ? name : null;   // a re-trigger keeps the overlay it returns to
      if (arm && PROC[name]) {                        // أ٥: the one-handed sweep toward where the actor faces, then its hold
        for (const k in ot) ot[k] = 0;
        const tok = ++onceTimer; onceOn = name; onceBack = back; arm.swing = 0; arm.swingW = 1;
        contact('swing', null, 'torch', 'overlay', actor.realFor ? actor.realFor(SWING_PEAK) : SWING_PEAK);   // P7: the arm's fastest point
        let t = 0; const dur = tScale(SWING_T / Math.max(0.01, speed) + hold);
        return G.scope.task(dt => {
          if (onceTimer !== tok) return true;         // superseded by another overlay call (or a re-trigger)
          t += dt; if (t < dur) return undefined;
          actor.overlay(back, { fade: 0.25 }); return true;
        });
      }
      if (!n || !mixer) return G.scope.sleep(tScale(0.35 + hold));
      actor.overlay(n, { fade }); onceOn = n; onceBack = back;
      const r = raw[n]; r.O.reset(); r.O.time = 0; r.O.setLoop(THREE.LoopOnce, 1); r.O.clampWhenFinished = true; r.O.timeScale = speed;   // restarts from frame 0
      r.oe = -1e-4; r.os = false;
      let t = 0; const dur = tScale(r.dur / Math.max(0.01, speed) + hold); const tok = ++onceTimer;
      return G.scope.task(dt => {
        if (onceTimer !== tok) return true;           // superseded by another overlay call
        t += dt; if (t < dur) return undefined;
        actor.overlay(back, { fade: 0.25 }); return true;
      });
    },
    /** Damped neck/head turn toward a target (point | Object3D | humanoid | fn) — ≤ 60° yaw, ≤ 30° pitch. */
    lookAt(target) { lookTarget = target || null; lookWT = target ? 1 : 0; },
    /** Small talking gesture while a dialogue line is theirs: the talk clip as an upper-body overlay (p6_motion: every humanoid has one) —
     *  never over another overlay (Dhari's torch arm, a fighter's stance): it would take the arm and drop that overlay at the line's end */
    gesture(on) { if (raw.talk && (on ? !ovName : ovName === 'talk')) actor.overlay(on ? 'talk' : null, { fade: 0.3 }); },
    face(yaw, rate = 8) { yawTarget = yaw; yawRate = rate; },
    faceTo(x, z, rate = 8) { yawTarget = yawOf(x - root.position.x, z - root.position.z); yawRate = rate; },
    setSwordHand(on) { actor.setHandGrip(on ? .0165 : 0); },
    /** A matched finger pose for this shaft's radius; release restores the donor geometry. */
    setHandGrip(radius, left = false) {
      left = !!(radius && left && support);
      if ((radius === handRadius && left === supportGrip) || !bareHand) return;
      const fit = radius ? closedSwordHand(modelId, bareHand, meshes[0], sockets.gripR, radius) : null;
      if (radius && !fit) return;
      const supportFit = left ? closedSwordHand(modelId, bareHand, meshes[0], sockets.gripL, radius, true) : null;
      handRadius = radius; holdingSword = radius > 0; supportGrip = left;
      if (fit) swordHand = supportFit ? base => supportFit(fit(base)) : fit;
      if (farLod) farLod.apply();
      else meshes[0].geometry = holdingSword ? swordHand(bareHand) : bareHand;
    },
    /** Put the support palm on the final rifle, including a scene's last aim correction. */
    supportRifle(item, along = .24, weight = 1, depth = 0) {
      if (!support) return;
      actor.setHandGrip(handRadius, !!item && weight > .25);
      if (!item || weight < .001) return;
      item.updateWorldMatrix(true, false); _t.set(0, along, depth).applyMatrix4(item.matrixWorld);
      item.getWorldQuaternion(_qr).multiply(SUPPORT_TURN).multiply(support.inverse);
      _u.fromArray(SUPPORT_PALMS[modelId]); _u.x += handRadius - .02;
      support.grip.localToWorld(_u); support.H.getWorldPosition(_h); _u.sub(_h);
      support.H.getWorldQuaternion(_qi).invert().premultiply(_qr); _u.applyQuaternion(_qi); _t.sub(_u);
      support.chain.fit(_t, _qr, weight);
    },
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
      if (dropX !== dropXT) dropX += (dropXT - dropX) * Math.min(1, dt * 6);
      if (inst) { inst.position.y = drop + fitLift; inst.position.z = dropZ; inst.position.x = dropX; }   // the seat lift holds on half-rate skipped ticks
      if (!mixer) {
        if (placeholder) placeholder.position.y = Math.abs(Math.sin(G.time.now * 8)) * (curName === 'walk' || curName === 'run' ? 0.05 : 0);
        return;
      }
      // half-rate animation for distant characters (not on the tick after a teleport: the new spot's seat / feet at once)
      let step = dt;
      const c = G.camera.position, jumped = dist2(lodAt.x, lodAt.z, lastX, lastZ) > 0.25;
      if (farLod) {                                                    // p2_pacing: the far level (±15 % hysteresis like the LOD service)
        const fd = farLod.pinned ? 70 : FAR_LOD * (G.quality ? G.quality.pick(0.5, 0.7, 1) : 1), d2 = dist2(c.x, c.z, lodAt.x, lodAt.z);
        const nf = far ? d2 > fd * fd * 0.7225 : d2 > fd * fd * 1.3225;
        if (nf !== far) { far = nf; farLod.apply(); }
      }
      if (dist2(c.x, c.z, lodAt.x, lodAt.z) > 1600 && !jumped) { acc += dt; skip = !skip; if (skip) return; step = acc; acc = 0; } else acc = 0;
      lastX = lodAt.x; lastZ = lodAt.z;

      // base weights
      const kb = 1 - Math.exp(-baseRate * step), ko = 1 - Math.exp(-ovRate * step);
      if (loco) {
        const s = Math.abs(locoSpeed), hasRun = !!raw.run;
        const kIdle = smoothstep(0.05, 0.6, s), kRun = hasRun ? smoothstep(2.6, 3.9, s) : 0;
        const wMove = Math.min(kIdle, 1);
        const tw = raw.walk ? wMove * (1 - kRun) : 0, tr = hasRun ? wMove * kRun : 0, ti = 1 - tw - tr;
        const back = locoSpeed < 0 && raw.backstep && M && M.back;   // p6_motion: a retreat steps back with the back-step clip
        for (const k in bt) bt[k] = 0;
        if (raw.idle) bt.idle = ti; else bt[idleName] += ti;
        if (back) bt.backstep += tw + tr; else { if (raw.walk) bt.walk += tw; if (hasRun) bt.run += tr; }
        // p4_move M1-03: ONE gait-cycle phase shared by both clips, strides per cycle (walk ≈ 0.84 m, run ≈ 2.43 m for dhari), cadence
        // capped at CADENCE_CAP — the feet follow the ground up to ≈ 6.5 m/s and the run's cadence is above the walk's
        const Lw = M ? M.walk.stride : WALK_SPEED, Lr = M ? M.run.stride : RUN_SPEED;
        const L = Lw + (Lr - Lw) * kRun, cw = M ? M.walk.cycles || 1 : 1, cr = M ? M.run.cycles || 1 : 1;
        const f = clamp(s / L, 0, CADENCE_CAP);                              // gait cycles per second
        phase = (phase + (locoSpeed < 0 ? 12 - (f * step) % 12 : f * step)) % 12;   // p2_combat: a negative speed steps backwards (12 = a multiple of 1…4 cycles)
        const fr = locoSpeed < 0 ? -f : f;                                    // P7: clip seconds per second of each gait clip (its markers' rate)
        if (raw.walk) { const a = raw.walk; a.L.time = a.U.time = ((phase / cw) % 1) * a.dur; a.lr = fr / cw * a.dur; }
        if (hasRun) { const a = raw.run, ph = ((phase + (M.run.ph - M.walk.ph) + 12) / cr) % 1; a.L.time = a.U.time = ph * a.dur; a.lr = fr / cr * a.dur; }
        if (back) { const a = raw.backstep, cb = M.back.cycles || 1, fb = clamp(s / M.back.stride, 0, CADENCE_CAP); bphase = (bphase + fb * step) % 12; a.L.time = a.U.time = ((bphase / cb) % 1) * a.dur; a.lr = fb / cb * a.dur; }
      }
      // P1-10: an astride pose never shows on the ground (an NPC's instant unride, a fast dismount, land while it blends out)
      if (raw.ride && bw.ride > 0 && !bt.ride && !seated && !airborne()) { let k = idleName, m = -1; for (const n in bt) if (bt[n] > m) { m = bt[n]; k = n; } bw[k] = Math.min(1, bw[k] + bw.ride); bw.ride = 0; }
      let sumO = 0;
      for (const n in ow) { ow[n] += ((ot[n] || 0) - ow[n]) * ko; if (ow[n] < 0.002 && !ot[n]) ow[n] = 0; sumO += ow[n]; }
      const oK = sumO > 1 ? 1 / sumO : 1, oSum = Math.min(1, sumO);
      for (const n in raw) {
        const r = raw[n];
        // p5_smooth S2: a clip that stays at zero and is already off needs no writes (no setEffectiveWeight every frame for every clip)
        if (bw[n] === 0 && bt[n] === 0 && !r.L.enabled && !r.U.enabled && (!r.O || (!r.O.enabled && !(ow[n] > 0)))) continue;
        bw[n] += (bt[n] - bw[n]) * kb; if (bw[n] < 0.002 && bt[n] === 0) bw[n] = 0;
        r.L.setEffectiveWeight(bw[n]); r.U.setEffectiveWeight(bw[n] * (1 - oSum));
        r.L.enabled = r.U.enabled = bw[n] > 0;
        if (r.O) { r.O.setEffectiveWeight(ow[n] * oK); r.O.enabled = ow[n] > 0; }
      }
      if (curName === 'sit' && !loco && raw.ride && bt[resolve(seatClip('sit'))] !== 1) actor.play('sit', { fade: 0.15 });   // P1-10: mounting arc → ride
      for (let i = 0; i < boneList.length; i++) boneList[i].quaternion.copy(clean[i]);
      mixer.update(step);
      for (let i = 0; i < boneList.length; i++) clean[i].copy(boneList[i].quaternion);
      // Keep the rifle pose facing the actor's target. The source Jaber clip turns
      // its entire skeleton ~90 degrees while raising the gun; rotating only the
      // prop left the barrel crossing the torso and the support hand behind it.
      if (modelId === 'jaber' && bw.aim > .002 && bones.Hips && bones.LeftHand && bones.RightHand) {
        root.updateMatrixWorld(true);
        bones.LeftHand.getWorldPosition(_h); bones.RightHand.getWorldPosition(_k); _h.sub(_k);
        root.getWorldQuaternion(_qr); _v.copy(_Z).applyQuaternion(_qr);
        _qi.setFromAxisAngle(_up, wrapPi(Math.atan2(_v.x, _v.z) - Math.atan2(_h.x, _h.z)) * smoothstep(.15, .85, bw.aim));
        worldRotate(bones.Hips, _qi); bones.Hips.updateMatrixWorld(true);
      }
      if (pp.on && !loco) {                                            // p6_motion: the living hold bounces inside [a, b]
        const r = raw[resolve(seatClip(curName))];
        if (r) { const t = r.L.time, ts = r.L.timeScale; if (ts >= 0 && t >= pp.b) r.L.timeScale = r.U.timeScale = -pp.rate; else if (ts < 0 && t <= pp.a) r.L.timeScale = r.U.timeScale = pp.rate; }
      }
      if (mkNames.length) contacts(step);
      if (actor.stepPose) actor.stepPose();
      if (legs) { footIK(step, c); seatFit(step); }
      if (arm) armLayer(step);

      if (flT < 0.6) { flT += step; const x = 16 * flT, k = -flA * x * Math.exp(1 - x); if (bones.Spine01) rotateWorld(bones.Spine01, 0, k * 0.6, flY); if (bones.Spine02) rotateWorld(bones.Spine02, 0, k * 0.4, flY); }
      if (G.p6 && bones.Spine01) G.p6.rider(riderState, root, bones, step, seated);   // (fades in on a sit, out on the dismount)
      // additive head look / talking gesture (only right after a mixer update, so it never accumulates)
      gtime += step;
      lookW += (lookWT - lookW) * (1 - Math.exp(-5 * step));
      const head = bones.Head;
      if (head && lookW > 0.01) {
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
        // (p6_motion: every humanoid has a talk clip now — the overlay is the gesture; the old sine head / forearm stand-in is gone)
        const yaw = lookYaw * lookW, pitch = lookPitch * lookW;
        if (bones.neck) rotateWorld(bones.neck, yaw * 0.4, pitch * 0.4, myaw);
        rotateWorld(head, yaw * 0.6, pitch * 0.6, myaw);
        // ج٤: looking at someone never tips an upright head past 30° (clip tilt + look pitch: a sitter looking at a kneeling man)
        if (UPRIGHT[curName] && bindHead) {
          (bones.neck || head).updateMatrixWorld(true); root.getWorldQuaternion(_qr); head.getWorldQuaternion(_qt);
          _qt.multiply(_qs.copy(_qr).multiply(bindHead).invert()); _u.copy(_up).applyQuaternion(_qt);
          const tilt = _u.angleTo(_up);
          if (tilt > HEAD_MAX) { _w.crossVectors(_u, _up).normalize(); _qi.setFromAxisAngle(_w, tilt - HEAD_MAX); worldRotate(head, _qi); }
        }
      }
      if (support) support.chain.capture();
    },
    dispose() {
      if (lodReg) lodReg.remove(); if (blob) blob.remove();
      if (mixer) { mixer.stopAllAction(); mixer.uncacheRoot(inst); }
      if (root.parent) root.parent.remove(root);
      for (const m of ownMats) m.dispose();
      // F18: each clone owns its Skeleton (its bone texture is created on first draw) — free it. Bones, bind matrices,
      // geometry and template materials stay shared with the G.assets template and are never disposed here.
      for (const m of meshes) if (m.skeleton) m.skeleton.dispose();
    },
  };
  CT.actor = actor;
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

/** Premultiply a world-space rotation q onto a bone's local rotation (bone world matrices of its parent must be current). */
function worldRotate(bone, q) {
  bone.parent.getWorldQuaternion(_qp);
  _qa.copy(_qp).invert().multiply(q).multiply(_qp);
  bone.quaternion.premultiply(_qa);
}
