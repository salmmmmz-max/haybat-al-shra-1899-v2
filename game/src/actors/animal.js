/**
 * P6-ANIMALS — the hero animal body: our own rigged camel / wolf (tools/blender/rig_*.py → models/<id>.glb, kind "animal") as ONE
 * SkinnedMesh, with the same API as quadruped.js's body (root · pos · yaw · place · face · setSpeed · update · pose · lookAt · saddle ·
 * head · kneeling · gait · speed · setScale · setTint · setVisible · freeze · dispose · feet · stridePeriod).
 *   createAnimal(G, id, { scale, tint, name }) → body (no animal model loaded: quadruped.js's crowd body, never throws)
 * Only the bodies a level declares at load are heroes (camels.heroes(), wolves.prepare(), ch1's ridge wolf); every other animal stays on
 * quadruped.js for the whole level (critique H1: no slots, no swaps).
 *
 * Camel (critique H2 / M1) — per frame, in this order:
 *   1 the mixer: the upper-body clips (idle · kneel_idle · head_down · head_up — neck, head, jaw, ears, tail; never a leg or the trunk);
 *   2 the trunk from rig B's solver (quadruped.js in hero mode moves `rig`, which carries the whole armature);
 *   3 the legs from the solver's IK against that final trunk: each leg bone = rest · its rig B angle about its own head (the bones sit
 *     on rig B's measured pivots, so the pads land exactly where the crowd's shader puts them; feet() is the solver's);
 *   4 the saddle counter-roll is the solver's own saddle object (unchanged: the ride and camera feel stay as tuned);
 *   5 the solver's head pitch / yaw (nod, look, the kneel's nose-down) spread down the neck, then a damped-spring chain: the neck
 *     counter-swings the trunk's roll (the pace), the tail lags it, the ears flop with the head and lie back at speed;
 *   (the skeleton matrices are three's, at render). kneel / rise are the solver's one timeline (any duration 0.6–2.4 s).
 * Wolf (critique H3) — no runtime IK: gait loops walk / trot / run / stalk (lower body) on ONE shared phase whose rate follows the
 *   ground speed over the blended stride length (the humanoid.js precedent: the planted pads move back at the ground speed); poses:
 *   crouch → stalk / a crouched stand (+ snarl head) · snarl · lunge · bite · hit (→ cower) · cower · neutral; a look and a tail / ear
 *   spring on top. lunge / hit / cower are split into lower + upper parts, like humanoid.js's layers.
 * No per-frame allocation (module scratch); every action exists from creation (weights only change).
 */
// (a lazy chunk with NO static import, so the boot's chunks stay exactly as they were: quadruped.js loadAnimal(G) calls init() with
// the three classes it uses (named: three stays tree-shaken), the solver's helpers and the math it needs, then puts this chunk's extras for EVERY body on G.p6 — the rig B knee pin and the
// rider response — which quadruped.js / humanoid.js call while it is loaded; every story level loads it at level load)
let THREE, createQuadruped, legFK, damp, dampAngle, clamp, clamp01, smoothstep, lerp, pointOf, yawOf, angleDelta;
let _q, _q2, _v, _w, _m, _c, _p, _e, AX, AY, AZ, _rq, _rv, _rf, _rw, _qa, _qp;
export function init(C, D) {                       // (positional: quadruped.js loadAnimal passes them in this order)
  if (THREE) return;
  const [Quaternion, Vector3, Matrix4, Euler, Sphere, Group, AnimationMixer, LoopOnce, LoopRepeat] = C;
  const T = THREE = { Quaternion, Vector3, Matrix4, Euler, Sphere, Group, AnimationMixer, LoopOnce, LoopRepeat };
  [createQuadruped, legFK, damp, dampAngle, clamp, clamp01, smoothstep, lerp, pointOf, yawOf, angleDelta] = D;
  _q = new T.Quaternion(); _q2 = new T.Quaternion(); _qa = new T.Quaternion(); _qp = new T.Quaternion(); _rq = new T.Quaternion();
  _v = new T.Vector3(); _w = new T.Vector3(); _c = new T.Vector3(); _p = new T.Vector3(); _rv = new T.Vector3(); _rf = new T.Vector3(); _rw = new T.Vector3();
  _m = new T.Matrix4(); _e = new T.Euler(0, 0, 0, 'XZY');
  AX = new T.Vector3(1, 0, 0); AY = new T.Vector3(0, 1, 0); AZ = new T.Vector3(0, 0, 1);
}
export const hooks = { pin: kneePin, rider: riderLayer };

// ------------------------------------------------------------------------------- the rig B knee pin (P6 phase 0, critique M2)
// From the moment the front fold is done each front carpus is held on its contact point — where the couched pose (both folds done,
// flat sand) puts it, root-local — and the cannon / pastern keep their angle to the ground there, while the trunk pitches back and
// settles; the girdle → elbow → carpus chain is solved to it (two-bone IK). Weight smoothstep(PIN_OFF, PIN_ON, kneelF): it lets go
// as the front rises. Contact points per model rig, computed once (R.pins). Returns how far the contact was out of reach (m).
const PIN_ON = 0.8, PIN_OFF = 0.35, DF = 0.93, DH = 1.02;
function pinsOf(R, foldA, roll) {
  if (R.pins) return R.pins;
  const pF = Math.atan2(DF - DH, R.Lfh); _e.set(pF, 0, 0, 'XZY'); _q.setFromEuler(_e); _c.set(0, roll, -0.15);
  R.pins = R.legs.map((lg, i) => {
    if (!lg.front) return null;
    const F = foldA[i], pn = {};
    legFK(lg, F, 0, lg.x, lg.ky, lg.kz, _v); _v.sub(_c).applyQuaternion(_q).add(_c); _v.y -= (DF + DH) / 2;
    pn.y = _v.y; pn.z = _v.z; pn.cw = F[0] + F[1] + F[2] - pF; pn.pw = pn.cw + F[3];
    legFK(lg, F, 0, lg.x, lg.ey, lg.ez, _p); legFK(lg, F, 0, lg.x, lg.ky, lg.kz, _v);
    pn.side = (_v.z - lg.gz) * (_p.y - lg.gy) - (_v.y - lg.gy) * (_p.z - lg.gz) >= 0 ? 1 : -1;
    pn.l1 = Math.hypot(lg.ez - lg.gz, lg.ey - lg.gy); pn.l2 = Math.hypot(lg.kz - lg.ez, lg.ky - lg.ey);
    pn.r1 = Math.atan2(lg.ez - lg.gz, lg.gy - lg.ey); pn.r2 = Math.atan2(lg.kz - lg.ez, lg.ey - lg.ky);
    return pn;
  });
  return R.pins;
}
/** front leg i of a rig B body: blend its fold angles A toward the chain solved to the contact point (foldA: every leg's couched angles) */
function kneePin(R, i, A, foldA, kneelF, pitchS, rigMatrix, roll) {
  if (kneelF <= PIN_OFF) return 0;
  const lg = R.legs[i], pn = pinsOf(R, foldA, roll)[i], l1 = pn.l1, l2 = pn.l2, w = smoothstep(PIN_OFF, PIN_ON, kneelF);
  _m.copy(rigMatrix).invert(); _v.set(0, pn.y, pn.z).applyMatrix4(_m);              // the contact point in body space
  // letting go, the carpus moves on the straight line from the contact to where the free leg puts it (blending the joint angles
  // instead swung it through an arc ≈ 3 cm into the sand), and the cannon / pastern turn from their ground angle to the free leg's
  const cw = A[0] + A[1] + A[2], pr = A[3];
  if (w < 1) _v.lerp(legFK(lg, A, 0, lg.x, lg.ky, lg.kz, _p), 1 - w);
  const Tz = _v.z - lg.gz, Ty = _v.y - lg.gy, D0 = Math.hypot(Tz, Ty), D = clamp(D0, Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
  const aT = Math.atan2(Tz, -Ty), al = Math.acos(clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1));
  const f1 = aT - pn.side * al, ez = lg.gz + l1 * Math.sin(f1), ey = lg.gy - l1 * Math.cos(f1);   // the elbow on the fold's side
  const f2 = Math.atan2(lg.gz + Tz / D0 * D - ez, ey - (lg.gy + Ty / D0 * D));
  const a0 = f1 - pn.r1, a1 = f2 - pn.r2 - a0;
  A[0] = a0; A[1] = a1; A[2] = lerp(cw, pn.cw + pitchS, w) - a0 - a1; A[3] = lerp(pr, pn.pw - pn.cw, w);
  return Math.abs(D0 - D);
}

// ------------------------------------------------------------------------------------ the rider response (critique H4)
// Seated on a saddle: the spine counter-rolls 60 % of the saddle's roll, the neck and head keep level with the horizon, the hips take
// the bob (the torso gives a little to the seat's vertical acceleration, the head does not). Bones only — the saddle, the seat and the
// camera are untouched (the tuned ride feel stays). rs: the actor's own state (filled here); root sits on the saddle unrotated.
// on: seated on a saddle now — the layer fades in on a sit and out on the dismount (≈ 0.2 s, no head snap), and each sit starts from
// fresh vertical state (no stale bob from the last ride); off the saddle the last values only fade.
function riderLayer(rs, root, bones, dt, on) {
  rs.w = rs.w || 0;
  if (!on && !rs.w) return;
  root.updateWorldMatrix(true, false); root.getWorldQuaternion(_rq);
  _rf.set(0, 0, 1).applyQuaternion(_rq); _rw.set(1, 0, 0).applyQuaternion(_rq);
  const roll = Math.asin(clamp(_rw.y, -1, 1)), ry = Math.atan2(_rf.x, _rf.z);
  if (on) {
    rs.pitch = Math.asin(clamp(-_rf.y, -1, 1)); root.getWorldPosition(_rv);
    if (!rs.on || dt <= 0) { rs.y = _rv.y; rs.vy = 0; rs.ay = 0; if (!rs.on) rs.roll = roll; }
    else { const vy = (_rv.y - rs.y) / dt; rs.y = _rv.y; const ay = (vy - rs.vy) / dt; rs.vy = vy; rs.ay += (clamp(ay, -40, 40) - rs.ay) * (1 - Math.exp(-14 * dt)); }
    rs.roll += (roll - rs.roll) * (1 - Math.exp(-20 * dt));
  }
  rs.on = on; rs.w = clamp01(rs.w + (on ? dt : -dt) / 0.2);
  const w = rs.w * rs.w * (3 - 2 * rs.w), r = rs.roll * w, give = clamp(-0.005 * rs.ay, -0.07, 0.07) * w;
  _rf.set(Math.sin(ry), 0, Math.cos(ry)); _rw.set(-Math.cos(ry), 0, Math.sin(ry));   // forward · the pitch axis (as humanoid.js rotateWorld)
  turnWorld(bones.Spine01, _rf, -0.35 * r); turnWorld(bones.Spine01, _rw, -give * 0.6);
  if (bones.Spine02) { turnWorld(bones.Spine02, _rf, -0.25 * r); turnWorld(bones.Spine02, _rw, -give * 0.4); }
  if (bones.neck) turnWorld(bones.neck, _rf, -0.2 * r);
  if (bones.Head) { turnWorld(bones.Head, _rf, -0.2 * r); turnWorld(bones.Head, _rw, rs.pitch * 0.7 * w + give); }
}
/** premultiply a world-space rotation (axis, angle) onto a bone's local rotation */
function turnWorld(bone, axis, a) {
  if (!a) return;
  bone.parent.getWorldQuaternion(_qp); _qa.setFromAxisAngle(axis, a);
  bone.quaternion.premultiply(_qp.invert().multiply(_qa).multiply(bone.parent.getWorldQuaternion(_q2)));
}
const LEGS = ['l_front', 'r_front', 'l_hind', 'r_hind'], SEG = ['_upper', '_lower', '_cannon', '_foot', '_foot_end'];
const NECK3 = [['neck_01', 0.45, 0.3], ['neck_02', 0.35, 0.35], ['neck_03', 0.2, 0.35]];
const NECK2 = [['neck_01', 0.55, 0.45], ['neck_02', 0.45, 0.55]];
const UPPER = /^(neck_|head|jaw|ear_)/;
/** wolf gait clips: design speed (m/s, = tools/blender/rig_wolf.py GT) — the stride length is speed × clip duration */
const WGAIT = { walk: 1.3, trot: 3.2, run: 8.0, stalk: 0.7 };

/** a damped spring (critically under-damped a little): x'' = ω²(target − x) − 2ζω x' */
function spring(s, target, w, z, dt) { const a = w * w * (target - s.x) - 2 * z * w * s.v; s.v += a * dt; s.x += s.v * dt; return s.x; }
const mkS = () => ({ x: 0, v: 0 });

/** rest data of the named bones: local rest quaternion and the body axes expressed in each bone's rest frame */
function boneInfo(inst, skel) {
  inst.updateMatrixWorld(true);
  const by = {};
  for (const b of skel.bones) {
    b.matrixWorld.decompose(_v, _q, _w);
    const inv = _q2.copy(_q).invert();
    by[b.name] = { b, rest: b.quaternion.clone(), x: AX.clone().applyQuaternion(inv), y: AY.clone().applyQuaternion(inv), z: AZ.clone().applyQuaternion(inv) };
  }
  return by;
}
/** bone.quaternion = rest · (axis, a) [· (axis2, a2)] — rotations about the bone's own head */
function setRot(I, ax, a, ax2, a2) {
  const q = I.b.quaternion.copy(I.rest);
  q.multiply(_q.setFromAxisAngle(ax, a));
  if (ax2) q.multiply(_q.setFromAxisAngle(ax2, a2));
}
/** post-multiply a rotation in the bone's rest frame (additive on top of whatever the mixer wrote) */
function addRot(I, ax, a) { if (a) I.b.quaternion.multiply(_q.setFromAxisAngle(ax, a)); }

export function createAnimal(G, modelId, opts = {}) {
  const meta = G.assets.meta && G.assets.meta(modelId);
  const inst = meta && meta.kind === 'animal' ? G.assets.instance(modelId) : null;
  let sk = null; if (inst) inst.traverse(o => { if (o.isSkinnedMesh && !sk) sk = o; });
  if (!sk) return createQuadruped(G, modelId, opts);                       // (stand-in: the crowd body)
  // own material per body (tint), the shared texture; firasa desaturation via G.shade
  const mat = sk.material.clone(); mat.userData.hsShade = false; G.shade.patch(mat);
  if (opts.tint) mat.color.set(opts.tint);
  sk.material = mat; sk.name = (opts.name || modelId) + ':skin';
  // culled by an explicit body-space sphere (the bind geometry is quantised: its own bounds are not metres) — off-screen it is not drawn
  const camelLike = (meta.spec || modelId) === 'camel';
  sk.frustumCulled = true; sk.boundingSphere = camelLike ? new THREE.Sphere(new THREE.Vector3(0, 1.3, 0.1), 2.1) : new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 0.95);
  // the bone texture is made and uploaded now (level load), not on the first frame the body is drawn (no texture upload in play: T26)
  sk.skeleton.computeBoneTexture(); if (G.renderer && G.renderer.initTexture) G.renderer.initTexture(sk.skeleton.boneTexture);
  const I = boneInfo(inst, sk.skeleton);
  const clips = {}; for (const c of inst.userData.animations || []) clips[c.name] = c;
  const mixer = new THREE.AnimationMixer(inst);
  return camelLike ? camelBody(G, modelId, opts, inst, sk, mat, I, clips, mixer) : wolfBody(G, modelId, opts, inst, sk, mat, I, clips, mixer);
}

/** an action for a clip (or a part of it: bones matching `keep`) — playing from creation, weight 0 */
function act(mixer, clip, loop, keep, name) {
  if (!clip) return null;
  let c = clip;
  if (keep) { c = clip.clone(); c.name = name; c.tracks = c.tracks.filter(t => keep(t.name.split('.')[0])); if (!c.tracks.length) return null; }
  const a = mixer.clipAction(c);
  a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop; a.enabled = true; a.setEffectiveWeight(0); a.play();
  return a;
}

// ------------------------------------------------------------------------------------------------------------------- the camel
function camelBody(G, modelId, opts, inst, sk, mat, I, clips, mixer) {
  const body = createQuadruped(G, modelId, { ...opts, hero: { inst } });
  const legI = LEGS.map(l => SEG.map(s => I[l + s]));
  const neck = NECK3.map(([n, p, y]) => ({ I: I[n], p, y })), headI = I.head, tail = [1, 2, 3, 4].map(k => I['tail_0' + k]).filter(Boolean);
  const ears = [I.ear_l, I.ear_r].filter(Boolean);
  const A = { idle: act(mixer, clips.idle, true), kneel: act(mixer, clips.kneel_idle, true), down: act(mixer, clips.head_down, false), up: act(mixer, clips.head_up, false) };
  // the head mark follows the head bone (look targets, the calm proxy, eyes): S.head converted to the bone's rest frame
  const head = body.head; head.removeFromParent(); headI.b.add(head);
  { inst.updateMatrixWorld(true); _m.copy(headI.b.matrixWorld).invert(); _v.fromArray(body.spec.head).applyMatrix4(_m); head.position.copy(_v); }
  const solver = { update: body.update.bind(body), pose: body.pose.bind(body), setVisible: body.setVisible.bind(body), dispose: body.dispose.bind(body) };
  let headPose = null, headRate = 8, wDown = 0, wUp = 0, wIdle = 0, wKneel = 0;
  // bones the look / springs add to: before each mixer update they get back the mixer's own last output (three writes a binding only
  // when its blended value changed — a held pose is not rewritten, so resetting them to rest would drop it)
  const clean = [...neck.map(n => n.I), headI, ...tail, ...ears], cleanQ = clean.map(c => c.rest.clone());
  const sNeck = mkS(), sTail = [mkS(), mkS(), mkS(), mkS()], sEar = mkS();
  let lastPitch = 0, lastRoll = 0;
  const tween = (d, fn) => (G.state.fastText || d <= 0 ? (fn(1), Promise.resolve()) : G.scope.tween(d, fn));

  body.hero = true; body.mixer = mixer; body.skin = sk;
  body.setTint = hex => mat.color.set(hex === null || hex === undefined ? 0xffffff : hex);
  body.pose = (name, o = {}) => {
    // head_down / head_up are clips on the hero (the solver's lowerHead / raiseHead pitch is not used): played over the given duration
    if (name === 'lowerHead' || name === 'raiseHead') {
      // a cross-fade from the pose she shows now: the other head clip fades out as this one fades in (both start from the neutral
      // pose); a clip still showing (holding its end, or fading out) is not restarted — a repeated raiseHead keeps the raised head
      const a = name === 'lowerHead' ? A.down : A.up, d = o.duration === undefined ? (a === A.down ? 1.0 : 0.7) : o.duration;
      if (!a) return tween(d, () => {});
      if ((a === A.down ? wDown : wUp) < 0.01) { a.reset(); a.play(); a.timeScale = a.getClip().duration / Math.max(0.05, d); if (G.state.fastText) a.time = a.getClip().duration; }
      headPose = a; headRate = clamp(3 / Math.max(0.05, d), 3, 12);
      return tween(d, () => {});
    }
    if (name === 'neutral') { headPose = null; if (o.duration === 0) body.freeze(false); }   // (the reset of a hero handed out again: never left frozen)
    return solver.pose(name, o);
  };
  body.setVisible = b => { solver.setVisible(b); };
  body.dispose = keep => { mixer.stopAllAction(); mixer.uncacheRoot(inst); if (!keep) mat.dispose(); sk.skeleton.dispose(); solver.dispose(true); };
  body.update = dt => {
    if (!body.root.visible) { solver.update(dt); return; }
    // 1 the mixer (upper body): kneel_idle while couched, idle while she stands still, a head pose over both
    const kk = smoothstep(0.55, 0.95, body.kneelK), still = 1 - smoothstep(0.12, 0.7, body.speed);
    const kh = headPose ? headRate : 4;
    wDown = damp(wDown, headPose === A.down ? 1 : 0, kh, dt); wUp = damp(wUp, headPose === A.up ? 1 : 0, kh, dt);
    wKneel = damp(wKneel, kk, 6, dt); wIdle = damp(wIdle, (1 - kk) * still, 4, dt);
    const rest = 1 - Math.min(1, wDown + wUp);
    if (A.kneel) A.kneel.setEffectiveWeight(wKneel * rest);
    if (A.idle) A.idle.setEffectiveWeight(wIdle * rest);
    if (A.down) A.down.setEffectiveWeight(wDown);
    if (A.up) A.up.setEffectiveWeight(wUp);
    for (let i = 0; i < clean.length; i++) clean[i].b.quaternion.copy(cleanQ[i]);
    mixer.update(dt);
    for (let i = 0; i < clean.length; i++) cleanQ[i].copy(clean[i].b.quaternion);
    // 2-3 the trunk and the leg IK (the solver), then 4 the legs onto the bones
    solver.update(dt);
    const P = body.pads;
    for (let i = 0; i < 4; i++) {
      const L = legI[i], pd = P[i], a = pd.A;
      setRot(L[0], L[0].z, pd.ab, L[0].x, -a[0]);
      setRot(L[1], L[1].x, -a[1]); setRot(L[2], L[2].x, -a[2]); setRot(L[3], L[3].x, -a[3]); setRot(L[4], L[4].x, -pd.tp);
    }
    // 5 the solver's head (nod, look, kneel nose-down) down the neck + the spring chain
    const U = body.rigU, pitch = U.uQHead.value.x, yaw = U.uQHead.value.y, roll = body.trunkRoll, amt = U.uQGait.value.w;
    const cy = spring(sNeck, -1.6 * roll, 9, 0.45, dt);                     // the neck counter-swings the trunk's roll
    for (let i = 0; i < neck.length; i++) { const n = neck[i]; addRot(n.I, n.I.x, pitch * n.p); addRot(n.I, n.I.y, yaw * n.y + cy * (i ? 0.5 : 0)); }
    addRot(headI, headI.y, -cy * 0.6);                                        // (the head stays on its line)
    const dRoll = dt > 0 ? (roll - lastRoll) / dt : 0; lastRoll = roll;
    let tgt = 1.3 * roll + 0.06 * Math.sin(U.uQTail.value) * amt - 0.05 * dRoll;
    for (let k = 0; k < tail.length; k++) { tgt = spring(sTail[k], tgt, 11 - k * 1.5, 0.35, dt); addRot(tail[k], tail[k].z, tgt * (k ? 0.6 : 1)); }
    const dP = dt > 0 ? (pitch - lastPitch) / dt : 0; lastPitch = pitch;
    const e = spring(sEar, clamp(0.25 * dP, -0.5, 0.5) + 0.35 * smoothstep(3, 9, body.speed), 14, 0.3, dt);
    for (let k = 0; k < ears.length; k++) addRot(ears[k], ears[k].x, e);
  };
  return body;
}

// -------------------------------------------------------------------------------------------------------------------- the wolf
const WSPEC = { saddle: [0, 0.72, 0], head: [0, 0.86, 0.5], blob: 0.5, lod: 14 };
function wolfBody(G, modelId, opts, inst, sk, mat, I, clips, mixer) {
  const root = new THREE.Group(); root.name = opts.name || modelId; root.rotation.order = 'YXZ';
  const rig = new THREE.Group(); root.add(rig); rig.add(inst);
  let scale = opts.scale || 1; root.scale.setScalar(scale);
  const saddle = new THREE.Group(); saddle.position.fromArray(WSPEC.saddle); saddle.scale.setScalar(1 / scale); rig.add(saddle);
  const head = new THREE.Group(); I.head.b.add(head);
  { inst.updateMatrixWorld(true); _m.copy(I.head.b.matrixWorld).invert(); _v.fromArray(WSPEC.head).applyMatrix4(_m); head.position.copy(_v); }
  G.scene.add(root);
  let blob = null, lodReg = null;
  if (G.world.decals && G.world.decals.blob) blob = G.world.decals.blob(root, WSPEC.blob * scale);
  const lodGeo = G.assets.lodGeometry(modelId), full = sk.geometry;
  if (lodGeo && G.lod) lodReg = G.lod.add({ at: root, near: WSPEC.lod, set(level) { sk.geometry = level ? lodGeo : full; } });
  const lower = n => !UPPER.test(n), upper = n => UPPER.test(n);
  const gaits = ['walk', 'trot', 'run', 'stalk'].map(n => ({ n, a: act(mixer, clips[n], true), v: WGAIT[n], len: clips[n] ? WGAIT[n] * clips[n].duration : 1, w: 0 }));
  for (const g of gaits) if (g.a) g.a.timeScale = 0;                     // (time is set from the shared phase)
  const crouchStand = act(mixer, clips.cower, false, lower, 'cowerStandL');
  const shots = {
    lunge: { L: act(mixer, clips.lunge, false, lower, 'lungeL'), U: act(mixer, clips.lunge, false, upper, 'lungeU') },
    hit: { L: act(mixer, clips.hit, false, lower, 'hitL'), U: act(mixer, clips.hit, false, upper, 'hitU') },
    cower: { L: act(mixer, clips.cower, false, lower, 'cowerL'), U: act(mixer, clips.cower, false, upper, 'cowerU') },
  };
  const shotList = [shots.lunge, shots.hit, shots.cower];
  const snarl = act(mixer, clips.snarl, true), bite = act(mixer, clips.bite, false);
  if (crouchStand) { crouchStand.time = crouchStand.getClip().duration; crouchStand.timeScale = 0; }
  const neck = NECK2.map(([n, p, y]) => ({ I: I[n], p, y })), tail = [1, 2, 3, 4].map(k => I['tail_0' + k]).filter(Boolean), ears = [I.ear_l, I.ear_r].filter(Boolean);
  let yaw = 0, yawTarget = null, yawRate = 6, speed = 0, speedCur = 0, phase = G.vrng.next(), frozen = false, visible = true, t = 0;
  let gi = 0; const gx = [1, 0, 0];                                        // the picked gait (walk / trot / run) and its cross-fade
  let crouch = 0, crouchT = 0, shot = null, shotW = 0, shotEnd = 0, shotD = 1, snarlW = 0, snarlT = 0, snarlUntil = 0, biteW = 0, cowerHold = 0, holdW = 0, lookTarget = null, headYaw = 0, headPitch = 0;
  const clean = [...neck.map(n => n.I), ...tail, ...ears], cleanQ = clean.map(c => c.rest.clone());   // (the mixer's last output: see the camel)
  const sTail = [mkS(), mkS(), mkS(), mkS()], sEar = mkS(); let lastYaw = 0;
  const tween = (d, fn) => (G.state.fastText || d <= 0 ? (fn(1), Promise.resolve()) : G.scope.tween(d, fn));
  const startShot = (name, d) => {
    const s = shots[name]; if (!s || !s.L) return;
    shot = s; shotW = Math.max(shotW, 0.01); const dur = s.L.getClip().duration, ts = dur / Math.max(0.05, d);
    for (const a of [s.L, s.U]) if (a) { a.reset(); a.play(); a.timeScale = ts; a.setEffectiveWeight(0); if (G.state.fastText) a.time = dur; }
    shotEnd = t + d; shotD = Math.max(0.05, d);
  };
  const body = {
    root, saddle, head, spec: WSPEC, modelId, hero: true, mixer, skin: sk,
    get pos() { return root.position; },
    get yaw() { return yaw; }, set yaw(v) { yaw = v; root.rotation.y = v; },
    get gait() { return speedCur < 0.25 ? 'idle' : speedCur > 4.5 ? 'run' : 'walk'; },
    get kneeling() { return crouch > 0.5; },
    get speed() { return speedCur; }, get phase() { return phase; }, get frozen() { return frozen; },
    /** tests: current gait weights {walk, trot, run, stalk} and the phase rate (strides / s) */
    gaitWeights(out) { for (const g of gaits) out[g.n] = g.w; return out; },
    place(x, z, y2) { root.position.set(x, G.world.terrain.heightAt(x, z), z); if (y2 !== undefined) { yaw = y2; root.rotation.y = y2; yawTarget = null; } },
    face(y2, rate = 6) { yawTarget = y2; yawRate = rate; },
    setSpeed(v) { speed = Math.max(0, v || 0); },
    setScale(s) { scale = s; root.scale.setScalar(s); saddle.scale.setScalar(1 / s); if (blob) blob.r = WSPEC.blob * s; },
    setTint(hex) { mat.color.set(hex === null || hex === undefined ? 0xffffff : hex); },
    setVisible(b) { visible = !!b; root.visible = visible; },
    freeze(b) { frozen = !!b; },
    lookAt(target) { lookTarget = target || null; },
    stridePeriod() { let L = 0, s = 0; for (let i = 0; i < gaits.length; i++) { L += gaits[i].len * gaits[i].w; s += gaits[i].w; } return s > 0 && speedCur > 0.1 ? (L / s) / speedCur : 0.8; },
    feet() { return null; },
    pose(name, o = {}) {
      const d = o.duration;
      switch (name) {
        case 'crouch': crouchT = 1; cowerHold = 0; snarlT = 0.7; return tween(d === undefined ? 0.5 : d, () => {});
        case 'snarl': snarlUntil = t + (d === undefined ? 0.4 : d) + 0.25; return tween(d === undefined ? 0.4 : d, () => {});
        case 'lunge': crouchT = 0; cowerHold = 0; snarlT = 0; startShot('lunge', d === undefined ? 0.6 : d); return tween(d === undefined ? 0.55 : d, () => {});
        case 'bite': if (bite) { bite.reset(); bite.play(); bite.timeScale = bite.getClip().duration / Math.max(0.05, d === undefined ? 0.5 : d); biteW = 1; } return tween(d === undefined ? 0.5 : d, () => {});
        case 'hit': crouchT = 1; snarlT = 0; startShot('hit', d === undefined ? 0.5 : d); cowerHold = 1; return tween(d === undefined ? 0.5 : d, () => {});
        case 'cower': crouchT = 1; snarlT = 0; startShot('cower', d === undefined ? 0.5 : d); cowerHold = 1; return tween(d === undefined ? 0.5 : d, () => {});
        case 'howl': return tween(d === undefined ? 1.2 : d, () => {});       // (no howl clip yet: deferred by the critique — nothing calls it)
        default: crouchT = 0; cowerHold = 0; snarlT = 0; shot = null; if (d === 0) frozen = false; return tween(d === undefined ? 0.5 : d, () => {});
      }
    },
    update(dt) {
      const p = root.position;
      p.y = G.world.terrain.heightAt(p.x, p.z);
      if (yawTarget !== null) { yaw = dampAngle(yaw, yawTarget, yawRate, dt); root.rotation.y = yaw; if (Math.abs(angleDelta(yaw, yawTarget)) < 0.002) yawTarget = null; }
      else yaw = root.rotation.y;
      if (frozen || !visible) return;
      t += dt;
      speedCur = damp(speedCur, speed, 6, dt);
      crouch = damp(crouch, crouchT, 6, dt);
      // gait: walk / trot / run picked with hysteresis and cross-faded in ≈ 0.3 s (a steady speed plays ONE clip, so its planted pads
      // never fight another clip's footfalls); crouched it creeps — the stalk — up to ≈ 1 m/s, faster it lopes with its head kept low
      const v = speedCur;
      if (gi === 0 && v > 2.3) gi = 1; else if (gi === 1 && v < 1.6) gi = 0;   // (wide: the duel's ≈ 2 m/s orbit never sits on an edge)
      if (gi === 1 && v > 6.0) gi = 2; else if (gi === 2 && v < 5.2) gi = 1;
      for (let i = 0; i < 3; i++) gx[i] = damp(gx[i], i === gi ? 1 : 0, 10, dt);
      const wm = smoothstep(0.08, 0.35, v), c = crouch, cs = c * (1 - smoothstep(1.0, 2.2, v)), gs = gx[0] + gx[1] + gx[2];
      for (let i = 0; i < 3; i++) gaits[i].w = wm * (1 - cs) * gx[i] / gs;
      gaits[3].w = wm * cs;
      let L = 0, sw = 0; for (let i = 0; i < gaits.length; i++) { L += gaits[i].len * gaits[i].w; sw += gaits[i].w; }
      if (sw > 1e-3) phase = (phase + (v / scale) / (L / sw) * dt) % 1;
      // one-shot (lower + upper) weight, fading in fast and out at its end
      const inShot = shot && t < shotEnd;
      shotW = damp(shotW, inShot ? 1 : 0, inShot ? 18 : 7, dt); if (!inShot && shotW < 0.01) { shotW = 0; shot = null; }
      const lo = 1 - shotW;
      for (let i = 0; i < gaits.length; i++) { const g = gaits[i]; if (g.a) { g.a.setEffectiveWeight(g.w * lo); g.a.time = phase * g.a.getClip().duration; } }
      if (crouchStand) crouchStand.setEffectiveWeight((1 - wm) * c * lo);
      // upper body: the one-shot's part · after a hit / cower the cower's upper end pose holds (ears flat, head low) while it circles ·
      // else the snarl (crouched or asked) · a bite over either
      holdW = damp(holdW, cowerHold ? 1 : 0, 8, dt);
      const cu = shots.cower.U;
      for (let i = 0; i < shotList.length; i++) { const s = shotList[i], w = s === shot ? shotW : 0; if (s.L) s.L.setEffectiveWeight(w); if (s.U && s.U !== cu) s.U.setEffectiveWeight(w); }
      if (cu) { if (shot !== shots.cower && holdW > 0) cu.time = cu.getClip().duration; cu.setEffectiveWeight(Math.max(shot === shots.cower ? shotW : 0, holdW * (1 - (shot && shot !== shots.cower ? shotW : 0)))); }
      snarlW = damp(snarlW, Math.max(t < snarlUntil ? 1 : 0, crouch * snarlT), 8, dt);
      const upFree = clamp01(1 - shotW - holdW);
      if (snarl) snarl.setEffectiveWeight(snarlW * upFree);
      if (bite) { biteW = bite.isRunning() ? 1 : damp(biteW, 0, 10, dt); bite.setEffectiveWeight(biteW * clamp01(1 - shotW)); }
      for (let i = 0; i < clean.length; i++) clean[i].b.quaternion.copy(cleanQ[i]);
      mixer.update(dt);
      for (let i = 0; i < clean.length; i++) cleanQ[i].copy(clean[i].b.quaternion);
      // the lunge's leap: the crowd body's hop (sin(πk) · 0.55 over the lunge, k its progress) — the cue the duel's swing is timed on
      const hk = shot === shots.lunge ? (t - shotEnd) / shotD + 1 : 1;
      rig.position.y = hk > 0 && hk < 1 ? Math.sin(Math.PI * hk) * 0.55 : 0;
      // look at a target (neck + head), the tail and ears on springs
      let hy = 0;
      if (lookTarget) { const q = pointOf(lookTarget); hy = clamp(angleDelta(yaw, yawOf(q.x - p.x, q.z - p.z)), -1.1, 1.1) * 0.85; }
      headYaw = damp(headYaw, hy, 5, dt); headPitch = damp(headPitch, 0.12 * c * (1 - shotW), 5, dt);
      for (let i = 0; i < neck.length; i++) { const n = neck[i]; addRot(n.I, n.I.y, headYaw * n.y); addRot(n.I, n.I.x, headPitch * n.p); }
      const wy = dt > 0 ? angleDelta(lastYaw, yaw) / dt : 0; lastYaw = yaw;
      let tg = clamp(-0.12 * wy * (0.3 + 0.2 * v), -0.6, 0.6);
      for (let k = 0; k < tail.length; k++) { tg = spring(sTail[k], tg, 12 - 2 * k, 0.35, dt); addRot(tail[k], tail[k].z, tg); }
      const e = spring(sEar, 0.3 * smoothstep(4, 8, v), 14, 0.35, dt);
      for (let k = 0; k < ears.length; k++) addRot(ears[k], ears[k].x, e);
    },
    dispose(keep) { if (lodReg) lodReg.remove(); if (blob) blob.remove(); mixer.stopAllAction(); mixer.uncacheRoot(inst); G.scene.remove(root); if (!keep) mat.dispose(); sk.skeleton.dispose(); },
  };
  body.place(0, 0, 0);
  return body;
}
