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
 *   crouch → stalk / a crouched stand (+ snarl head) · snarl · coil · lunge · bite · hit {side, heavy, thrown} (→ cower) · cower · flee ·
 *   neutral; a look and a tail / ear spring on top. The one-shots are split into lower + upper parts, like humanoid.js's layers.
 *   P8-WOLF: shots cross-fade from the one they replace; after a blow lands the legs go back to the gait, which steps back when the body is
 *   carried back; a light ground compensation keeps planted gait pads from skating (crab, turn, speed); flee = tail tucked, ears back, a
 *   wheel on the haunches. P8 fix stage: the compensation is a two-bone leg solve (pads keep their height: none sinks into the sand), the
 *   fades are smoothsteps that sum to one (head and legs apart: a blow's head snaps in, its legs follow), a bite with no lunge before it
 *   reaches and opens its jaw first, the walk turns from forward to back through a zero rate, a body shown again starts fresh.
 * No per-frame allocation (module scratch); every action exists from creation (weights only change).
 * P7-TIMING: the wolf announces `anim:contact` {actor: body, kind, foot, in, at, x, z} — 'pad' (each paw's touchdown, from manifest.markers
 *   of the dominant gait clip, on the shared phase, 15 ms (+ the frame) before it lands), 'bark' (the lunge's jaw opening) and 'bite' (the bite's
 *   jaw closing), `in` in real seconds (body.realFor: the fight's clock). The snarl opens the jaw procedurally while it plays (its clip
 *   moves the jaw ≈ 5°); the camel's 'bellow' pose (P7, sheet E6) raises the head and opens the jaw for the bellow's length.
 */
// (a lazy chunk with NO static import, so the boot's chunks stay exactly as they were: quadruped.js loadAnimal(G) calls init() with
// the three classes it uses (named: three stays tree-shaken), the solver's helpers and the math it needs, then puts this chunk's extras for EVERY body on G.p6 — the rig B knee pin and the
// rider response, P9: the camel pads' touchdowns ahead — which quadruped.js / humanoid.js call while it is loaded; every story level loads it
// at level load)
let THREE, createQuadruped, legFK, damp, dampAngle, clamp, clamp01, smoothstep, lerp, pointOf, yawOf, angleDelta;
let _q, _q2, _v, _w, _m, _c, _p, _e, AX, AY, AZ, _rq, _rv, _rf, _rw, _qa, _qp;
let _iq0, _iq1, _iq2, _iq3, _gq0, _gq1, _ia, _ib, _ic, _id, _ie, _if, _ig;   // (P8 fix: the wolf's leg solver)
let GT, GOFF, LAND, LOOK_PAD, PAD_ON, PAD_CO, W2P, P2W, P2G, G2P;              // (P9: the camel solver's gait tables and thresholds)
export function init(C, D, E) {                    // (positional: quadruped.js loadAnimal passes them in this order)
  if (THREE) return;
  [GT, GOFF, LAND, LOOK_PAD, PAD_ON, PAD_CO, W2P, P2W, P2G, G2P] = E;
  const [Quaternion, Vector3, Matrix4, Euler, Sphere, Group, AnimationMixer, LoopOnce, LoopRepeat] = C;
  const T = THREE = { Quaternion, Vector3, Matrix4, Euler, Sphere, Group, AnimationMixer, LoopOnce, LoopRepeat };
  [createQuadruped, legFK, damp, dampAngle, clamp, clamp01, smoothstep, lerp, pointOf, yawOf, angleDelta] = D;
  _q = new T.Quaternion(); _q2 = new T.Quaternion(); _qa = new T.Quaternion(); _qp = new T.Quaternion(); _rq = new T.Quaternion();
  _v = new T.Vector3(); _w = new T.Vector3(); _c = new T.Vector3(); _p = new T.Vector3(); _rv = new T.Vector3(); _rf = new T.Vector3(); _rw = new T.Vector3();
  _m = new T.Matrix4(); _e = new T.Euler(0, 0, 0, 'XZY');
  AX = new T.Vector3(1, 0, 0); AY = new T.Vector3(0, 1, 0); AZ = new T.Vector3(0, 0, 1);
  [_iq0, _iq1, _iq2, _iq3, _gq0, _gq1] = [0, 0, 0, 0, 0, 0].map(() => new T.Quaternion());
  [_ia, _ib, _ic, _id, _ie, _if, _ig] = [0, 0, 0, 0, 0, 0, 0].map(() => new T.Vector3());
}
export const hooks = { pin: kneePin, rider: riderLayer, pads: padAhead };

// ------------------------------------------------------------------------- P9: the rig B camel's pad touchdowns, ahead (every body)
// quadruped.js updateB asks, for each swinging pad that rose above PAD_UP: when will its height be back within PAD_ON of the sand — timed
// between that frame and the one before, as tools/check_sync.cjs reads the pad heights — and is that touchdown a sound of its own or the
// second pad of a couplet (within PAD_CO of the last sounded touchdown, kT)? updateB's own steps run ahead frame by frame: speed and gait
// speed damped toward the root's speed on its trend, the gait switch (hysteresis), the weights easing to it, cadence, duty, offset, the
// swing's lift as padFoot makes it. Called ahead only when the same swing PAD_DT ahead / behind (a touchdown near a frame's edge moves a
// whole frame) and PAD_M of error agree; else 3 (decided on the pad's last frame in the air, where this frame's height makes it exact).
const PAD_N = 4, PAD_M = 0.004, PAD_DT = 0.002, PW = [0, 0, 0], ORD = [0, 0, 0, 0], TC = [0, 0, 0, 0], TJ = [0, 0, 0, 0];
/** Q (quadruped.js QB: dt v vn dv f ph gi vg sc) → Q.tc (the touchdown, game s), Q.tj (frames ahead, 1 = the next); false: not within PAD_N */
function padPredict(Q, fr, h0, gw, i, d, now) {
  const dt = Q.dt, a3 = 1 - Math.exp(-3 * dt), a6 = 1 - Math.exp(-6 * dt), a10 = 1 - Math.exp(-10 * dt);
  let ph = Q.ph + d, hp = h0, gi = Q.gi, vs = Q.v, vg = Q.vg;
  PW[0] = gw[0]; PW[1] = gw[1]; PW[2] = gw[2];
  for (let j = 1; j <= PAD_N; j++) {
    const vn = Math.max(0, Q.vn + Q.dv * j * dt);
    vs += (vn - vs) * a10; vg += (vn - vg) * a3;
    if (gi === 0 && vg > W2P) gi = 1; else if (gi === 1 && vg < P2W) gi = 0;
    if (gi === 1 && vg > P2G) gi = 2; else if (gi === 2 && vg < G2P) gi = 1;
    let sw = 0, f = 0, duty = 0, of = 0, lift = 0;
    for (let k = 0; k < 3; k++) { const w = PW[k] += ((k === gi ? 1 : 0) - PW[k]) * a6, g = GT[k]; sw += w; f += g.f(vs) * w; duty += g.duty(vs) * w; of += GOFF[k][i] * w; lift += g.lift[fr] * w; }
    duty /= sw; ph = (ph + f / sw * dt) % 1;
    const lp = ((ph - of / sw) % 1 + 1) % 1, s = (lp - duty) / (1 - duty);
    const h = lp < duty || s >= LAND ? 0 : lift / sw * Q.sc * clamp01(vs / 1.2) * Math.pow(Math.sin(Math.PI * s / LAND), 0.8);
    if (h <= PAD_ON) { Q.tc = now + dt * (j - 1 + (hp > h ? clamp01((hp - PAD_ON) / (hp - h)) : 1)); Q.tj = j; return true; }
    hp = h;
  }
  return false;
}
/** this frame's pads that may sound (pads[i].ok; dec 2 = deferred): each one's touchdown predicted, then the couplets called in TOUCHDOWN
 *  order (the rule is one of time: a pad's sound depends on the pads that land before it, and the solver's pad order — the pace's hinds land
 *  first — is not that order; P9 verify): beyond LOOK_PAD + the frame not yet (nor the later ones), its own sound / merged → emit(i, tc,
 *  merged), too close to PAD_CO to call ahead → deferred, and the later pads wait for it */
function padAhead(Q, legs, pads, gw, kT, now, emit) {
  let n = 0;
  for (let i = 0; i < 4; i++) {
    if (!pads[i].ok || !padPredict(Q, legs[i].front ? 0 : 1, pads[i].h, gw, i, 0, now)) continue;
    let k = n++; while (k > 0 && TC[ORD[k - 1]] > Q.tc) { ORD[k] = ORD[k - 1]; k--; }
    ORD[k] = i; TC[i] = Q.tc; TJ[i] = Q.tj;
  }
  for (let k = 0; k < n; k++) {
    const i = ORD[k], pd = pads[i], tc = TC[i], fr = legs[i].front ? 0 : 1;
    if (pd.dec !== 2 && tc - now > Q.dt + LOOK_PAD) return;
    let lo = tc, hi = tc, ok = true;
    if (TJ[i] > 1) for (let m = -1; m < 2 && ok; m += 2) { if (!padPredict(Q, fr, pd.h, gw, i, m * Q.f * PAD_DT, now)) ok = false; else { lo = Math.min(lo, Q.tc - PAD_M); hi = Math.max(hi, Q.tc + PAD_M); } }
    const r = !ok ? 3 : lo - kT >= PAD_CO ? 1 : hi - kT < PAD_CO ? 2 : 3;
    if (r === 3) { pd.dec = 2; return; }
    pd.dec = 1; emit(i, tc, r === 2); if (r === 1) kT = tc;
  }
}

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

/** P7-TIMING: a jaw's opening axis (bone rest frame) — from the clip key furthest from rest (the bite's open jaw, the camel's chewing) */
function jawAxis(I, clip) {
  if (!I || !clip) return null;
  const tr = clip.tracks.find(t => t.name === I.b.name + '.quaternion'); if (!tr) return null;
  const v = tr.values, inv = I.rest.clone().invert(); let best = 0, ax = null;
  for (let i = 0; i + 3 < v.length; i += 4) {
    _q.set(v[i], v[i + 1], v[i + 2], v[i + 3]).premultiply(inv); if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
    const a = 2 * Math.acos(Math.min(1, _q.w)); if (a > best && a > 1e-3) { best = a; ax = new THREE.Vector3(_q.x, _q.y, _q.z).normalize(); }
  }
  return ax;
}
/** P7-TIMING: one reused contact event per body */
function contactOf(body, model) { return { actor: body, kind: '', foot: null, clip: '', layer: 'base', in: 0, at: 0, x: 0, z: 0, model }; }
function emitContact(G, CT, kind, foot, clip, clockS) {
  const b = CT.actor, inS = b.realFor ? b.realFor(clockS) : clockS;
  CT.kind = kind; CT.foot = foot; CT.clip = clip; CT.in = inS; CT.at = G.time.now + inS; CT.x = b.root.position.x; CT.z = b.root.position.z;
  G.events.emit('anim:contact', CT);
}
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
  const jawI = I.jaw || null, jawAx = jawAxis(jawI, clips.idle);         // P7: the bellow's jaw (the chewing gives its axis)
  const clean = [...neck.map(n => n.I), headI, ...tail, ...ears, ...(jawI && jawAx ? [jawI] : [])], cleanQ = clean.map(c => c.rest.clone());
  const sNeck = mkS(), sTail = [mkS(), mkS(), mkS(), mkS()], sEar = mkS();
  let bellowT = 0, bellowD = 0, bellowTok = 0;
  const CT = contactOf(body, 'camel');
  let lastPitch = 0, lastRoll = 0, breathPhase = 0;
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
    if (name === 'bellow') {                                            // P7 (sheet E6): head up, the jaw open for the bellow's length
      const d = Math.max(0.3, o.duration || 1.2), tok = ++bellowTok;
      bellowT = 0; bellowD = d; emitContact(G, CT, 'bellow', null, 'bellow', 0);
      if (A.up && wUp < 0.01) { A.up.reset(); A.up.play(); A.up.timeScale = A.up.getClip().duration / 0.35; }
      headPose = A.up || headPose; headRate = 9;
      return tween(d, () => {}).then(() => { if (tok === bellowTok && headPose === A.up) headPose = null; });
    }
    if (name === 'neutral') { headPose = null; bellowD = 0; if (o.duration === 0) body.freeze(false); }   // (the reset of a hero handed out again: never left frozen)
    return solver.pose(name, o);
  };
  body.setVisible = b => { solver.setVisible(b); };
  body.dispose = keep => { mixer.stopAllAction(); mixer.uncacheRoot(inst); if (!keep) mat.dispose(); sk.skeleton.dispose(); solver.dispose(true); };
  body.update = dt => {
    if (!body.root.visible) { solver.update(dt); return; }
    // 1 the mixer (upper body): kneel_idle while couched, idle while she stands still, a head pose over both
    const kk = smoothstep(0.55, 0.95, body.kneelK), still = 1 - smoothstep(0.12, 0.7, body.speed);
    // Soft neck rise and nasal release share the same breathing cycle at rest.
    // A finished head raise/lower is held in place and can breathe again.
    const resting = body.id === 'wadha' && body.speed < 0.12 && !bellowD && (!headPose || headPose.paused) && body.kneelK < 0.02;
    const previousPhase = breathPhase;
    breathPhase = resting ? (breathPhase + dt / 4.8) % 1 : 0;
    if (previousPhase < 0.48 && breathPhase >= 0.48) emitContact(G, CT, 'breath', null, 'idle', 0);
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
    const neckV = sNeck.v;
    const cy = spring(sNeck, -1.6 * roll, 9, 0.45, dt);                     // the neck counter-swings the trunk's roll
    // The brass clapper strikes on one reversal of the neck's actual side-to-side swing.
    if (body.id === 'wadha' && amt > 0.4 && body.speed > 0.3 && neckV > 0 && sNeck.v <= 0) emitContact(G, CT, 'bellSwing', null, 'bellSwing', 0);
    for (let i = 0; i < neck.length; i++) { const n = neck[i]; addRot(n.I, n.I.x, pitch * n.p); addRot(n.I, n.I.y, yaw * n.y + cy * (i ? 0.5 : 0)); }
    if (resting) addRot(headI, headI.x, 0.018 * Math.sin(Math.PI * breathPhase) ** 2);
    addRot(headI, headI.y, -cy * 0.6);                                        // (the head stays on its line)
    const dRoll = dt > 0 ? (roll - lastRoll) / dt : 0; lastRoll = roll;
    let tgt = 1.3 * roll + 0.06 * Math.sin(U.uQTail.value) * amt - 0.05 * dRoll;
    for (let k = 0; k < tail.length; k++) { tgt = spring(sTail[k], tgt, 11 - k * 1.5, 0.35, dt); addRot(tail[k], tail[k].z, tgt * (k ? 0.6 : 1)); }
    const dP = dt > 0 ? (pitch - lastPitch) / dt : 0; lastPitch = pitch;
    const e = spring(sEar, clamp(0.25 * dP, -0.5, 0.5) + 0.35 * smoothstep(3, 9, body.speed), 14, 0.3, dt);
    for (let k = 0; k < ears.length; k++) addRot(ears[k], ears[k].x, e);
    if (bellowD > 0 && jawI && jawAx) {                                      // the bellow: open fast, a gurgling tremor, shut at its end
      bellowT += dt; const k = bellowT / bellowD;
      if (k >= 1) bellowD = 0; else addRot(jawI, jawAx, 0.3 * smoothstep(0, 0.12, k) * (1 - smoothstep(0.82, 1, k)) * (0.85 + 0.15 * Math.sin(bellowT * 31)));
    }
  };
  return body;
}

// -------------------------------------------------------------------------------------------------------------------- the wolf
const WSPEC = { saddle: [0, 0.72, 0], head: [0, 0.86, 0.5], blob: 0.5, lod: 14 };
// P8-WOLF — the gait tables of tools/blender/rig_wolf.py GT (touchdown offsets [LF, RF, LH, RH] and duty): each leg's planted phase, for the
// ground compensation below (keep in step with the script)
const WTAB = { walk: { off: [0.25, 0.75, 0, 0.5], duty: 0.6 }, trot: { off: [0.5, 0, 0, 0.5], duty: 3 / 7 }, run: { off: [0.5, 0.4, 0, 0.1], duty: 0.3 }, stalk: { off: [8 / 30, 23 / 30, 0, 15 / 30], duty: 22 / 30 } };
// Material points on each sole, in the toe-end bone's local frame. These vertices are fully
// weighted to that bone on the shipped wolf. Their lower height follows heel/toe roll.
const WOLF_SOLE = [
  [[-0.00162, 0.01217, 0.01276], [0.01295, 0.01963, 0.00689], [0.01156, 0.00375, 0.01704]],
  [[-0.02327, -0.01541, 0.02378], [0.01584, 0.02101, 0.00639]],
  [[-0.00479, -0.03405, 0.03143], [0.00371, 0.02238, 0.00590]],
  [[0.02759, -0.01916, 0.02536], [0.00034, 0.01184, 0.01070], [0.00832, -0.04223, 0.03414]],
];
// In reverse the right hind can roll onto its outer edge. These four fully weighted
// sole vertices supplement the contact detector; the leg solver uses its original support.
const WOLF_RH_CONTACT = [
  ...WOLF_SOLE[3], [-0.00003, 0.02217, 0.00480], [-0.02464, -0.01969, 0.02517],
  [-0.01658, 0.00021, 0.01645], [-0.00471, -0.01420, 0.02335],
];
const PADX = [0.09, -0.09, 0.09, -0.09], PADZ = [0.33, 0.33, -0.34, -0.34], OMAX = 0.27, SWV = 2.5;   // (SWV, P8 fix 2: a swinging pad's offset speed cap, body m/s)
// the lunge's push-off (rig_wolf.py TP / LT): the hop starts when the hinds leave the sand
const PUSH = 0.15, HOP = 0.55;
const RECOVERY_STEP = 0.25;
/** P8: the shot (a one-shot clip split into legs + upper) for a pose name and its options */
const hitName = o => (o.heavy || o.thrown ? 'hit_heavy' : 'hit') + (o.side < 0 ? '_r' : '');
/** P8 fix: a shot's fade-in [upper, legs] (s, a smoothstep — no first-frame jump); the shot it replaces fades out over the same times, so
 *  the two always sum to one (no gait or bind pose leaks in between); a blow's head snaps in over 0.08 s (owner tweak: eased over 3-4
 *  frames, fastest 0.05-0.067 s after the blow, not in one frame — the yelp still starts on the blow), its legs follow */
const FADE = { coil: [0.10, 0.12], lunge: [0.08, 0.08], bite: [0.08, 0.10], hit: [0.08, 0.10], cower: [0.12, 0.12] };
const fadeK = (f, dtt) => (f > 0 ? smoothstep(0, f, dtt) : 1);
/** P8 fix: a bone's rotation in the model (body) frame — its own and its ancestors' local rotations up to the model's root */
function chainQ(bone, top, out) { out.identity(); for (let b = bone; b && b !== top; b = b.parent) out.premultiply(b.quaternion); return out; }
/** P8 fix 2: x, but past da it approaches da + ds exponentially (slope 1 at da: no corner) */
const softReach = (x, da, ds) => (x > da ? da + ds * (1 - Math.exp((da - x) / ds)) : x);
/** P8 fix (review defect 3): the wolf's leg solver for the ground compensation — the hock / carpus (and the pad under it) shifted by
 *  (dx, dz) in the body's horizontal plane by a two-bone solve of upper + lower about the girdle; the cannon keeps its orientation, so the
 *  pad keeps its height: it never goes under the sand (out of reach, the leg straightens short of the target and the pad rises).
 *  C: [upper, lower, cannon] bones; qB: the girdle bone's rotation in the body frame; front: the elbow bends back (the stifle forward) */
function legIK(C, qB, dx, dz, front, lift = 0) {
  const U = C[0], Lo = C[1], Ca = C[2], l1 = Lo.position.length(), l2 = Ca.position.length();
  const e0 = _ia.copy(Lo.position).applyQuaternion(U.quaternion).applyQuaternion(qB);                   // the knee, from the girdle (body frame)
  const h0 = _ib.copy(Ca.position).applyQuaternion(Lo.quaternion).add(Lo.position).applyQuaternion(U.quaternion).applyQuaternion(qB);   // the hock
  const H0 = h0.length(), ht = _ic.set(h0.x + dx, h0.y + lift, h0.z + dz), D = ht.length(); if (H0 < 1e-4 || D < 1e-4) return;
  // (P8 fix 2: a soft reach — near full extension the knee angle runs away with the distance (its derivative is infinite at the straight
  // leg), so a pad dragged to the end of its reach straightened the leg and it snapped bent again a frame later; the last 6 % of the reach
  // is approached exponentially, measured from the clip's own pose, so a leg with no offset keeps the clip's angle)
  const LL = l1 + l2, ds = 0.06 * LL;
  // The hind stifle needs some flex even when the authored pose starts near lockout.
  const reach = softReach(D, LL - ds, ds);
  const Dc = clamp(front ? H0 + reach - softReach(H0, LL - ds, ds) : reach, Math.abs(l1 - l2) + 1e-4, LL - 1e-4);
  // When the planted target lies past the leg's reach, shorten its horizontal stride first.
  // Scaling the whole girdle-to-hock vector pulled the supporting pad up off the sand.
  const horizontal = Math.hypot(ht.x, ht.z);
  ht.y = clamp(lerp(ht.y * Dc / D, ht.y, 0.45), -Dc, Dc);
  const ratio = horizontal > 1e-5 ? Math.sqrt(Math.max(0, Dc * Dc - ht.y * ht.y)) / horizontal : 0;
  ht.x *= ratio; ht.z *= ratio;
  _iq0.setFromUnitVectors(_id.copy(h0).divideScalar(H0), _ie.copy(ht).divideScalar(Dc));             // the triangle swung onto the target line
  const e1 = _if.copy(e0).applyQuaternion(_iq0), n = _ig.crossVectors(_ie, e1);
  if (n.lengthSq() < 1e-10) n.set(front ? 1 : -1, 0, 0); else n.normalize();
  const a0 = Math.acos(clamp((l1 * l1 + H0 * H0 - l2 * l2) / (2 * l1 * H0), -1, 1)), a1 = Math.acos(clamp((l1 * l1 + Dc * Dc - l2 * l2) / (2 * l1 * Dc), -1, 1));
  _iq1.setFromAxisAngle(n, a1 - a0).multiply(_iq0);                                                  // Ru: the upper (girdle angle opened / closed)
  const eN = _if.copy(e0).applyQuaternion(_iq1), hR = _id.copy(h0).applyQuaternion(_iq1).sub(eN).normalize(), hT = _ie.multiplyScalar(Dc).sub(eN).normalize();
  _iq2.setFromUnitVectors(hR, hT);                                                                   // Rl: the lower, about the knee
  _iq3.copy(qB).invert(); _iq1.premultiply(_iq3).multiply(qB); _iq2.premultiply(_iq3).multiply(qB);   // (into the girdle's frame)
  _iq0.copy(U.quaternion).multiply(Lo.quaternion);                                                   // W0: the lower's frame in the girdle's
  U.quaternion.premultiply(_iq1);
  _iq3.copy(_iq2).multiply(_iq1).multiply(_iq0);                                                     // W1 = Rl · Ru · W0
  Lo.quaternion.copy(U.quaternion).invert().multiply(_iq3);
  Ca.quaternion.premultiply(_iq0).premultiply(_iq3.invert());                                        // the cannon: W1⁻¹ · W0 · C0
}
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
  const gaits = ['walk', 'trot', 'run', 'stalk'].map(n => ({ n, a: act(mixer, clips[n], true), v: WGAIT[n], len: clips[n] ? WGAIT[n] * clips[n].duration : 1, w: 0, pw: 0, tab: WTAB[n] }));
  for (const g of gaits) if (g.a) g.a.timeScale = 0;                     // (time is set from the shared phase)
  const crouchStand = act(mixer, clips.cower, false, lower, 'cowerStandL');
  // one-shots, each split into its legs + upper body (P8: the legs part of the bite is 'bite_legs' — sync's observer reads the bite's jaw
  // marker from 'biteU' only); a clip the model lacks falls back to the plain 'hit'
  const shotOf = (n, legs) => { const c = clips[n] || (n.startsWith('hit') ? clips.hit : null); return c ? { n, L: act(mixer, c, false, lower, legs || n + 'L'), U: act(mixer, c, false, upper, n + 'U') } : null; };
  const shots = {}; for (const n of ['coil', 'lunge', 'hit', 'hit_r', 'hit_heavy', 'hit_heavy_r', 'cower']) shots[n] = shotOf(n);
  shots.bite = shotOf('bite', 'bite_legs');
  const shotList = Object.values(shots).filter(Boolean);
  const snarl = act(mixer, clips.snarl, true);
  if (crouchStand) { crouchStand.time = crouchStand.getClip().duration; crouchStand.timeScale = 0; }
  const neck = NECK2.map(([n, p, y]) => ({ I: I[n], p, y })), tail = [1, 2, 3, 4].map(k => I['tail_0' + k]).filter(Boolean), ears = [I.ear_l, I.ear_r].filter(Boolean);
  // P8: the leg chains (upper · lower · cannon) and their girdle bones for the ground compensation (P8 fix: a two-bone solve, legIK)
  const legC = LEGS.map(l => SEG.slice(0, 3).map(s => I[l + s])), legP = legC.map(c => (c[0] ? c[0].b.parent : null));
  const legOk = legC.every(c => c.every(Boolean)) && legP.every(Boolean);
  for (const c of legC) for (let i = 0; i < c.length; i++) c[i] = c[i] && c[i].b;
  const toes = LEGS.map(l => I[l + '_foot_end']?.b);
  const reversePads = [false, false, false, false];
  const footNames = ['LF', 'RF', 'LH', 'RH'];
  // A crouched wolf can reverse its clip before a trailing hind gets a swing. Give that paw one step
  // onto the sand ahead of the haunch, then hold it there until the gait's ordinary lift-off.
  const recovery = { leg: -1, ready: true, start: 0, announced: false, sx: 0, sy: 0, sz: 0, x: 0, y: 0, z: 0 };
  const plants = toes.map(() => ({ x: 0, y: 0, z: 0, down: false }));
  const rigRotation = new THREE.Quaternion(), groundToRig = new THREE.Quaternion();
  const soleOffset = new THREE.Vector3();
  const ox = [0, 0, 0, 0], oz = [0, 0, 0, 0], o0x = [0, 0, 0, 0], o0z = [0, 0, 0, 0], spr = [0, 0, 0, 0], inSw = [false, false, false, false], tgx = [0, 0, 0, 0], tgz = [0, 0, 0, 0];
  let yaw = 0, yawTarget = null, yawRate = 6, speed = 0, speedCur = 0, phase = G.vrng.next(), frozen = false, visible = true, t = 0;
  let gi = 0; const gx = [1, 0, 0], gxN = [0, 0, 0];                     // the picked gait (walk / trot / run) and its cross-fade (gxN: next frame's)
  let shotT1 = 0, fU = 0.1, fL = 0.1, shotWU = 0, shotWL = 0, prevWU = 0, prevWL = 0, pU0 = 0, pL0 = 0, pT0 = 0, pFU = 0.1, pFL = 0.1;   // (the shots' fades)
  let crouch = 0, crouchT = 0, shot = null, shotEnd = 0, shotD = 1, shotT0 = 0, prev = null, snarlW = 0, snarlT = 0, snarlUntil = 0, cowerHold = 0, holdW = 0, lookTarget = null, headYaw = 0, headPitch = 0;
  let legsEnd = 1e9, arcT0 = -9, arcD = 0, arcA = 0, hopT0 = -9, hopD = 0, rear = 0, fear = 0, fearT = 0, pivX = 0, pivZ = 0, lpx = 0, lpz = 0, lpOk = false, vF = 0, vL = 0, wYaw = 0, turnS = 0, wmS = 0, dir = 1, dphS = 0, fresh = false;
  const jawI = I.jaw || null, jawAx = jawAxis(jawI, clips.bite);           // P7: the snarl's jaw opens about the bite's axis
  const clean = [...neck.map(n => n.I), I.head, ...tail, ...ears, ...(jawI && jawAx ? [jawI] : []), ...(legOk ? legC.flatMap(c => c.map(b => I[b.name])) : [])], cleanQ = clean.map(c => c.rest.clone());   // (the mixer's last output: see the camel)
  const headQ0 = new THREE.Quaternion();
  // P8 fear: the tail's tucked pose (rest hang curled forward under the belly), slerped to by `fear` whatever the gait clip does with it
  const tuckQ = tail.map((ti, k) => ti.rest.clone().multiply(new THREE.Quaternion().setFromAxisAngle(ti.x, -(k ? 0.22 : 0.35))));
  // P7-TIMING: the gait clips' paw touchdowns as phase values (manifest.markers.wolf), the lunge's jaw opening, the bite's closing
  const MKW = (G.assets.manifest && G.assets.manifest.markers && G.assets.manifest.markers[modelId]) || {};
  const padsOf = g => (MKW[g.n] && clips[g.n] ? MKW[g.n].filter(m => m.k === 'pad').map(m => ({ p: m.t / clips[g.n].duration, f: m.f })) : []);
  for (const g of gaits) g.pads = padsOf(g);
  const mkT = (clip, k) => { const m = (MKW[clip] || []).find(x => x.k === k); return m ? m.t : -1; };
  const barkT = mkT('lunge', 'bark'), biteT = mkT('bite', 'bite');
  let pAbs = phase, pEu = phase, pGait = -1, CT = null; const CX = { actor: null, clip: '' };
  const sTail = [mkS(), mkS(), mkS(), mkS()], sEar = mkS(); let lastYaw = 0;
  const tween = (d, fn) => (G.state.fastText || d <= 0 ? (fn(1), Promise.resolve()) : G.scope.tween(d, fn));
  /** the share of the legs a shot still holds at time tt (after a blow lands / 0.2 s into a landed bite they go back to the gait) */
  const legKAt = tt => 1 - smoothstep(legsEnd - 0.05, legsEnd + 0.1, tt);
  /** start a shot over d s; `cut`: the new clip's first frame IS the old one's last (coil → lunge, lunge → bite), so no cross-fade;
   *  `hold`: s its end pose is held before it fades (the coil, until the lunge takes it over); `lead`: s the clip waits on its first frame
   *  while it fades in (P8 fix: the bite without a lunge — the reach and the jaw opening before the snap) */
  const startShot = (name, d, cut, hold = 0, lead = 0) => {
    const s = shots[name]; if (!s || !(s.L || s.U)) return;
    const ld = G.state.fastText ? 0 : lead, F = FADE[name.startsWith('hit') ? 'hit' : name] || FADE.lunge;
    if (cut) { prev = null; prevWU = prevWL = 0; } else if (shot && shot !== s) { prev = shot; pU0 = shotWU; pL0 = shotWL * legKAt(t); pT0 = t; }
    fU = cut ? 0 : ld > 0 ? ld : F[0]; fL = cut ? 0 : F[1]; pFU = fU; pFL = fL;   // (with a lead the head reaches and the jaw opens as it fades in)
    shot = s; shotT1 = t; shotWU = fU > 0 ? 0 : 1; shotWL = fL > 0 ? 0 : 1;
    const dur = (s.L || s.U).getClip().duration, ts = dur / Math.max(0.05, d);
    if (name === 'lunge' && barkT >= 0 && !G.state.fastText) emitContact(G, CT, 'bark', null, 'lunge', barkT / ts);   // P7: the jaw opens
    if (name === 'bite' && biteT >= 0 && !G.state.fastText) emitContact(G, CT, 'bite', null, 'bite', ld + biteT / ts);     // P7: the jaw closes
    for (const a of [s.L, s.U]) if (a) { a.reset(); a.play(); a.timeScale = ts; a.setEffectiveWeight(a === s.L ? shotWL : shotWU); if (ld > 0) a.startAt(mixer.time + ld); if (G.state.fastText) a.time = dur; }
    shotT0 = t + ld; shotEnd = t + ld + d + hold; shotD = Math.max(0.05, d); legsEnd = 1e9;
    if (name === 'lunge') { hopT0 = t; hopD = shotD; }                       // (the leap lands on its own clock, whatever replaces the shot)
  };
  /** P8: the body thrown a little off the sand by a blow (a short arc over d s): its paws leave the sand while it is carried back */
  const arc = (d, a) => { arcT0 = t; arcD = d; arcA = G.state.fastText ? 0 : a; legsEnd = t + d + 0.05; };   // (the legs go back to the gait once it has landed)
  // Clearance of the actual sole vertices used to time a pad sound. During IK the
  // offset estimates the new location before the bones have been rotated.
  function soleClearance(k, toe, offset) {
    toe.updateWorldMatrix(true, false);
    let clearance = Infinity;
    for (const sample of k === 3 && !offset ? WOLF_RH_CONTACT : WOLF_SOLE[k]) {
      _p.fromArray(sample).applyMatrix4(toe.matrixWorld);
      if (offset) _p.add(offset);
      clearance = Math.min(clearance, _p.y - G.world.terrain.heightAt(_p.x, _p.z));
    }
    return clearance;
  }

  function startHindStep(k, foot, weight, sn, cs) {
    foot.getWorldPosition(_p);
    const r = recovery, length = 0.45 * gaits[3].len * scale;   // just under half of a stalking stride
    r.sx = _p.x + scale * weight * (cs * ox[k] + sn * oz[k]);
    r.sz = _p.z + scale * weight * (cs * oz[k] - sn * ox[k]);
    r.sy = _p.y;
    r.x = r.sx + sn * length; r.z = r.sz + cs * length;
    r.y = G.world.terrain.heightAt(r.x, r.z) + 0.018 * scale; // the wolf's toe joint sits above the sole
    r.leg = k; r.start = t; r.ready = false; r.announced = false;
    inSw[k] = false; plants[k].down = false;
  }

  function placeRecoveringHind(k, foot, dt) {
    const r = recovery, left = RECOVERY_STEP - (t - r.start);
    const u = clamp01(1 - left / RECOVERY_STEP), progress = smoothstep(0, 1, u);
    foot.getWorldPosition(_p);
    _v.set(lerp(r.sx, r.x, progress) - _p.x,
      lerp(r.sy, r.y, progress) + scale * 0.055 * Math.sin(Math.PI * u) - _p.y,
      lerp(r.sz, r.z, progress) - _p.z);
    rig.getWorldQuaternion(_q).invert();
    _v.applyQuaternion(_q).divideScalar(scale);
    ox[k] = _v.x; oz[k] = _v.z;
    legIK(legC[k], _gq1, ox[k], oz[k], false, _v.y);
    if (!r.announced && left <= dt) {
      r.announced = true;
      emitContact(G, CT, 'pad', k === 2 ? 'LH' : 'RH', 'stalk', Math.max(0, left));
    }
  }
  const body = {
    root, saddle, head, spec: WSPEC, modelId, hero: true, mixer, skin: sk,
    /** P7-TIMING: the owner's clock → real seconds (wolves.js: the fight's juice clock) */
    realFor: null,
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
    setVisible(b) {
      const was = visible; visible = !!b; root.visible = visible;
      if (!visible) { reversePads.fill(false);                              // (hidden: its announced paws will not land — the audio drops them)
        lpOk = false; if (was && pGait >= 0 && pEu > pAbs + 1e-4) { CX.actor = body; CX.clip = gaits[pGait].n; G.events.emit('anim:cancel', CX); } pEu = pAbs; pGait = -1; return;
      }
      if (was) return;
      // P8 fix (review defect 4): shown again (ch3's lent skin goes to the next wolf) it starts from its new owner's state, not the last wolf's
      vF = vL = wYaw = 0; speedCur = 0; wmS = 0; dphS = 0; dir = 1; gi = 0; gx[0] = 1; gx[1] = gx[2] = 0; crouch = 0; fear = 0; holdW = 0;
      crouchT = 0; fearT = 0; cowerHold = 0; snarlT = 0;                      // (neutral until its owner poses it: a flee's fear does not come back)
      for (let k = 0; k < 4; k++) { ox[k] = oz[k] = o0x[k] = o0z[k] = spr[k] = tgx[k] = tgz[k] = 0; plants[k].down = false; inSw[k] = false; }
      recovery.leg = -1; recovery.ready = true;
      pivX = pivZ = rear = turnS = 0; shot = prev = null; shotWU = shotWL = prevWU = prevWL = 0; hopD = 0; arcD = 0; pGait = -1; pEu = pAbs; for (const g of gaits) g.pw = 0;
      fresh = true;                                                         // (its yaw / position history: from the first frame it is placed)
    },
    freeze(b) { frozen = !!b; if (frozen) reversePads.fill(false); },
    lookAt(target) { lookTarget = target || null; },
    stridePeriod() { let L = 0, s = 0; for (let i = 0; i < gaits.length; i++) { L += gaits[i].len * gaits[i].w; s += gaits[i].w; } return s > 0 && speedCur > 0.1 ? (L / s) / speedCur : 0.8; },
    feet() { return null; },
    /** poses: crouch · snarl · coil (P8: the last 0.2 s of a telegraph) · lunge · bite · hit {side: +1 the blow from its left / −1 right / 0,
     *  heavy: the driving blow, thrown: the kick's shove} · cower · flee {stabbed, side} (P8: tail tucked, ears back, wheels on its haunches) */
    pose(name, o = {}) {
      const d = o.duration;
      switch (name) {
        case 'crouch': crouchT = 1; cowerHold = 0; snarlT = 0.7; fearT = 0; return tween(d === undefined ? 0.5 : d, () => {});
        case 'snarl': snarlUntil = t + (d === undefined ? 0.4 : d) + 0.25; return tween(d === undefined ? 0.4 : d, () => {});
        case 'coil': crouchT = 1; startShot('coil', d === undefined ? 0.2 : d, false, 0.05); return tween(d === undefined ? 0.2 : d, () => {});   // (held until the lunge takes it: no gap frame)
        case 'lunge': crouchT = 0; cowerHold = 0; snarlT = 0; fearT = 0; startShot('lunge', d === undefined ? 0.6 : d, shot === shots.coil && t >= shotT0 + shotD - 0.034); return tween(d === undefined ? 0.55 : d, () => {});
        case 'bite': {
          // landed (the lunge's last pose is the bite's first): cut over, the legs step with the body after 0.2 s; P8 fix (review defect 1):
          // a bite with no lunge before it (a lost grapple) reaches and opens its jaw over 0.14 s on the clip's first frame, then snaps —
          // the head and jaw only (the legs stay on what they do)
          const dd = d === undefined ? 0.5 : d, cut = shot === shots.lunge && t < shotEnd + 0.05;
          startShot('bite', dd, cut, 0, cut ? 0 : 0.14); legsEnd = cut ? t + 0.2 : t - 1; crouchT = 0;
          if (!cut && !G.state.fastText) { arcT0 = t + 0.2; arcD = 0.4; arcA = 0.12; }   // (then it springs back off him: its paws leave the sand as it is carried back)
          return tween(dd, () => {});
        }
        case 'hit': {
          const dd = d === undefined ? 0.5 : d, heavy = !!(o.heavy || o.thrown);
          crouchT = 1; snarlT = 0; startShot(hitName(o), dd); cowerHold = 1; fearT = o.heavy && !o.thrown ? 1 : 0;
          arc(o.thrown ? 0.38 : heavy ? 0.3 : 0.28, o.thrown ? 0.28 : heavy ? 0.16 : 0.12);
          return tween(dd, () => {});
        }
        case 'cower': crouchT = 1; snarlT = 0; startShot('cower', d === undefined ? 0.5 : d); cowerHold = 1; if (o.hop) arc(o.hop, 0.16);   // (P8 fix: a feint's hop back leaves the sand, as the rim silhouette's does — not a slide)
          return tween(d === undefined ? 0.5 : d, () => {});
        case 'flee':
          if (o.stabbed) { startShot(hitName({ heavy: true, side: o.side }), 0.45); arc(0.22, 0.12); }
          crouchT = 0; snarlT = 0; cowerHold = 1; fearT = 1; return tween(d === undefined ? 1.2 : d, () => {});
        case 'howl': return tween(d === undefined ? 1.2 : d, () => {});       // (no howl clip yet: deferred by the critique — nothing calls it)
        default:                                                                // (neutral: a running shot fades out under the gait; 0 s = a reset)
          crouchT = 0; cowerHold = 0; snarlT = 0; fearT = 0;
          if (d === 0) { shot = prev = null; shotWU = shotWL = prevWU = prevWL = 0; hopD = 0; arcD = 0; frozen = false; fear = 0; pivX = pivZ = 0; }
          else if (shot) { prev = shot; pU0 = shotWU; pL0 = shotWL * legKAt(t); pT0 = t; pFU = pFL = 0.2; shot = null; shotWU = shotWL = 0; }
          return tween(d === undefined ? 0.5 : d, () => {});
      }
    },
    update(dt) {
      const p = root.position;
      p.y = G.world.terrain.heightAt(p.x, p.z);
      if (yawTarget !== null) { yaw = dampAngle(yaw, yawTarget, yawRate, dt); root.rotation.y = yaw; if (Math.abs(angleDelta(yaw, yawTarget)) < 0.002) yawTarget = null; }
      else yaw = root.rotation.y;
      if (frozen || !visible) return;
      t += dt;
      if (fresh) {                                                           // (shown again: no turn / speed from where the last owner left it —
        fresh = false; lastYaw = yaw; lpOk = false; speedCur = speed; wmS = smoothstep(0.08, 0.35, speed);   //  it starts at its new owner's speed and gait: its first frame shown)
        gi = speed > 6.0 ? 2 : speed > 2.3 ? 1 : 0; for (let i = 0; i < 3; i++) gx[i] = i === gi ? 1 : 0;
      }
      // P8: the body's own velocity in its frame (forward / toward its left) and turn rate, from where it was placed (a jump resets)
      const wy = dt > 0 ? angleDelta(lastYaw, yaw) / dt : 0; lastYaw = yaw;
      if (lpOk && dt > 0) {
        const dx = (p.x - lpx) / dt, dz = (p.z - lpz) / dt, sn = Math.sin(yaw), cs = Math.cos(yaw);
        if (dx * dx + dz * dz < 900) { vF = damp(vF, dx * sn + dz * cs, 14, dt); vL = damp(vL, dx * cs - dz * sn, 14, dt); }
      }
      lpx = p.x; lpz = p.z; lpOk = true; wYaw = damp(wYaw, wy, 14, dt);
      speedCur = damp(speedCur, speed, 6 + 8 * fear, dt);                    // (P8 fix: bolting, the legs catch up with the body sooner)
      crouch = damp(crouch, crouchT, 6, dt);
      fear = damp(fear, fearT, 6, dt);
      // gait: walk / trot / run picked with hysteresis and cross-faded in ≈ 0.3 s (a steady speed plays ONE clip, so its planted pads
      // never fight another clip's footfalls); crouched it creeps — the stalk — up to ≈ 1 m/s, faster it lopes with its head kept low.
      // P8: it also steps when it turns on the spot (the pads swing round ≈ 0.33 m from the middle), and steps BACKWARD when carried back
      turnS = damp(turnS, Math.abs(wYaw) * 0.33 * scale, 6, dt);           // (P8 fix: eased like the speed — a sudden turn snapped the walk on in a frame)
      const v = Math.max(speedCur, Math.min(turnS, 1.5));                       // (turning on the spot it steps at a walk)
      dir = vF < -0.3 && vF < -0.6 * Math.abs(vL) ? -1 : vF > 0.3 || turnS > speedCur ? 1 : dir;
      if (gi === 0 && v > 2.3) gi = 1; else if (gi === 1 && v < 1.6) gi = 0;   // (wide: the duel's ≈ 2 m/s orbit never sits on an edge)
      if (gi === 1 && v > 6.0) gi = 2; else if (gi === 2 && v < 5.2) gi = 1;
      if (dir < 0) gi = 0;                                                     // (stepping back: walk steps, ≤ 2.6 strides / s; the reach takes the rest)
      for (let i = 0; i < 3; i++) gx[i] = damp(gx[i], i === gi ? 1 : 0, 10, dt);
      wmS = damp(wmS, smoothstep(0.08, 0.35, v), 9, dt);                     // (P8 fix: the gait's share eased — a sudden turn or start no longer pops the legs)
      const wm = wmS, c = crouch, cs = c * (1 - smoothstep(1.0, 2.2, v)), gs = gx[0] + gx[1] + gx[2];
      for (let i = 0; i < 3; i++) gaits[i].w = wm * (1 - cs) * gx[i] / gs;
      gaits[3].w = wm * cs;
      let L = 0, sw = 0; for (let i = 0; i < gaits.length; i++) { L += gaits[i].len * gaits[i].w; sw += gaits[i].w; }
      // strides / s (< 0: stepping back): a gallop ≤ 2.9 /s once the run carries half the legs, any forward gait ≤ 3.0 /s (R9: 2.46 /s ± 20 %,
      // speed comes from a longer reach; the run clip is authored at 3.0 /s for 8 m/s — P8 fix, review defect 8: 3.0 only at a 90 % run share
      // let the bolt gallop at 3.1-3.4 /s); P8 fix (review defect 5): the rate passes through zero when the walk turns from forward to back,
      // never flips in one frame (the legs popped)
      const runSh = gaits[2].w / Math.max(sw, 1e-3), cap = dir < 0 ? 2.6 : 3.0 - 0.1 * smoothstep(0.15, 0.45, runSh);
      const dphT = sw > 1e-3 ? dir * Math.min((v / scale) / (L / sw), cap) : 0, tgtR = dphS * dphT < 0 ? 0 : dphT;
      dphS = damp(dphS, tgtR, 25, dt); if (tgtR === 0 && dphT !== 0 && Math.abs(dphS) < 0.05) dphS = 0;
      const dph = dphS;
      if (sw > 1e-3) { phase = ((phase + dph * dt) % 1 + 1) % 1; pAbs += dph * dt; }
      // one-shot (legs + upper) weight, fading in fast and out at its end; the shot it replaced fades out under it (no pose pop)
      const inShot = shot && t < shotEnd;
      if (shot) {
        if (inShot) { shotWU = fadeK(fU, t - shotT1); shotWL = fadeK(fL, t - shotT1); }
        else { shotWU = damp(shotWU, 0, 7, dt); shotWL = damp(shotWL, 0, 7, dt); if (shotWU < 0.01 && shotWL < 0.01) { shotWU = shotWL = 0; shot = null; } }   // (P8 fix, review defect 6: `shot = null` was inside a comment)
      }
      if (prev) { const kU = fadeK(pFU, t - pT0), kL = fadeK(pFL, t - pT0); prevWU = pU0 * (1 - kU); prevWL = pL0 * (1 - kL); if (kU >= 1 && kL >= 1) { prev = null; prevWU = prevWL = 0; } }
      const shotAll = Math.min(1, shotWU + prevWU), legK = legKAt(t), lo = 1 - Math.min(1, shotWL * legK + prevWL);
      for (let i = 0; i < gaits.length; i++) { const g = gaits[i]; if (g.a) { g.a.setEffectiveWeight(g.w * lo); g.a.time = phase * g.a.getClip().duration; } }
      // P7-TIMING: the heaviest gait's paw touchdowns (≥ 0.3: the gaits blend three or four ways, where none reaches 0.5 — fix stage: its paws
      // were then silent). Predict through the next frame, whose weights follow from the current dampers. A contact beyond that frame
      // can disappear when a wolf stops, recoils or leaves. Its paw sample now has an 8 ms attack, so one frame is enough lead.
      const inN = shot && t + dt < shotEnd, shotWn = !shot ? 0 : inN ? fadeK(fL, t + dt - shotT1) : damp(shotWL, 0, 7, dt);
      const loN = 1 - Math.min(1, shotWn * legKAt(t + dt) + (prev ? pL0 * (1 - fadeK(pFL, t + dt - pT0)) : 0));
      const vN = Math.max(damp(speedCur, speed, 6 + 8 * fear, dt), Math.min(damp(turnS, Math.abs(wYaw) * 0.33 * scale, 6, dt), 1.5));   // (next frame's v, gait pick, shares)
      let giN = gi; if (giN === 0 && vN > 2.3) giN = 1; else if (giN === 1 && vN < 1.6) giN = 0; if (giN === 1 && vN > 6.0) giN = 2; else if (giN === 2 && vN < 5.2) giN = 1; if (dir < 0) giN = 0;
      let gsN = 0; for (let i = 0; i < 3; i++) { gxN[i] = damp(gx[i], i === giN ? 1 : 0, 10, dt); gsN += gxN[i]; }
      const wmN = damp(wmS, smoothstep(0.08, 0.35, vN), 9, dt), csN = damp(crouch, crouchT, 6, dt) * (1 - smoothstep(1.0, 2.2, vN));
      let gd = -1, domN = 0;
      for (let i = 0; i < gaits.length; i++) { const g = gaits[i]; g.pw = (i < 3 ? wmN * (1 - csN) * gxN[i] / gsN : wmN * csN) * loN; domN = Math.max(domN, g.pw); }   // (pw: next frame's weight)
      for (let i = 0; i < gaits.length; i++) { const g = gaits[i]; if (g.w * lo >= 0.3 && g.pw >= 0.3 && g.pw >= domN - 1e-6 && g.pads.length) gd = i; }
      if (gd >= 0 && gd !== pGait && dph > 1e-4) { if (pGait >= 0 && pEu > pAbs + 1e-4) { CX.actor = body; CX.clip = gaits[pGait].n; G.events.emit('anim:cancel', CX); } pEu = pAbs; pGait = gd; }
      if (gd < 0 || dph <= 1e-4) { if (pGait >= 0 && pEu > pAbs + 1e-4) { CX.actor = body; CX.clip = gaits[pGait].n; G.events.emit('anim:cancel', CX); } pEu = pAbs; pGait = gd; }   // (announced paws that will not land)
      else {
        const P = gaits[gd].pads, k0 = Math.floor(pAbs), look = G.time.dt || dt;   // (P8: real seconds — in the grapple's slow motion the body's dt is shorter than the frame)
        for (let c2 = 0; c2 < 2; c2++) for (let i = 0; i < P.length; i++) {
          const m = k0 + c2 + P[i].p; if (m <= pEu || m < pAbs - 0.25) continue;
          const inC = Math.max(0, (m - pAbs) / dph); if ((body.realFor ? body.realFor(inC) : inC) > look) continue;
          pEu = Math.max(pEu, m);
          if (recovery.leg < 0 || footNames[recovery.leg] !== P[i].f) emitContact(G, CT, 'pad', P[i].f, gaits[gd].n, inC);
        }
      }
      if (crouchStand) crouchStand.setEffectiveWeight((1 - wm) * c * lo);
      // upper body: the one-shot's part · after a hit / cower the cower's upper end pose holds (ears flat, head low) while it circles ·
      // else the snarl (crouched or asked)
      holdW = damp(holdW, cowerHold ? 1 : 0, 8, dt);
      const cu = shots.cower && shots.cower.U;
      for (let i = 0; i < shotList.length; i++) {
        const s = shotList[i], wU = s === shot ? shotWU : s === prev ? prevWU : 0, wL = s === shot ? shotWL * legK : s === prev ? prevWL : 0;
        if (s.L) s.L.setEffectiveWeight(wL); if (s.U && s.U !== cu) s.U.setEffectiveWeight(wU);
      }
      if (cu) { if (shot !== shots.cower && holdW > 0) cu.time = cu.getClip().duration; cu.setEffectiveWeight(Math.max(shot === shots.cower ? shotWU : prev === shots.cower ? prevWU : 0, holdW * (1 - (shot && shot !== shots.cower ? shotAll : 0)))); }
      snarlW = damp(snarlW, Math.max(t < snarlUntil ? 1 : 0, crouch * snarlT), 8, dt);
      const upFree = clamp01(1 - shotAll - holdW);
      if (snarl) snarl.setEffectiveWeight(snarlW * upFree);
      for (let i = 0; i < clean.length; i++) clean[i].b.quaternion.copy(cleanQ[i]);
      headQ0.copy(I.head.b.quaternion);
      mixer.update(dt);
      for (let i = 0; i < clean.length; i++) cleanQ[i].copy(clean[i].b.quaternion);
      // P7 (sheet D4): the snarl bares the teeth — the jaw opens ≈ 11° with a tremor while the snarl plays (its clip moves it ≈ 5°)
      if (jawI && jawAx && snarlW * upFree > 0.02) addRot(jawI, jawAx, snarlW * upFree * (0.19 + 0.03 * Math.sin(t * 23)));
      // the lunge's leap (the cue the duel's swing is timed on): P8 — no lift while the hinds push (the first 15 % of the lunge), then one
      // arc of 0.55 m that comes down as the fronts reach the sand at contact; a blow throws the body off the sand in a short arc
      const sk0 = hopD > 0 ? (t - hopT0) / hopD : 1, hk = (sk0 - PUSH) / (1 - PUSH);      // (its own clock: a feint's neutral mid-leap still lands)
      const ak = arcD > 0 ? (t - arcT0) / arcD : 1;
      rig.position.y = (sk0 < 1 && hk > 0 ? Math.sin(Math.PI * hk) * HOP : 0) + (ak > 0 && ak < 1 ? Math.sin(Math.PI * ak) * arcA : 0);
      // P8 flee: it wheels on its haunches — the hind pads stay where they were while the root turns (an offset that the run then takes up)
      if (fear > 0.05 && Math.abs(wy) > 0.5) {
        const a0 = yaw - wy * dt, hz = -0.3 * scale;
        pivX -= hz * (Math.sin(yaw) - Math.sin(a0)); pivZ -= hz * (Math.cos(yaw) - Math.cos(a0));
      }
      const pd = Math.exp(-(fear > 0.05 && Math.abs(wy) > 0.5 ? 1.5 : 5) * dt); pivX *= pd; pivZ *= pd;
      { const sn = Math.sin(yaw), cs2 = Math.cos(yaw); rig.position.x = (pivX * cs2 - pivZ * sn) / scale; rig.position.z = (pivX * sn + pivZ * cs2) / scale; }
      rear = damp(rear, 0.32 * fear * smoothstep(1.5, 5, Math.abs(wy)), 12, dt);   // (the forequarters lift and swing round: the hinds carry the wheel)
      const snYaw = Math.sin(yaw), csYaw = Math.cos(yaw);
      _v.set(0, 1, 0);
      G.world.terrain.normalAt?.(p.x, p.z, _v);
      const nx = csYaw * _v.x - snYaw * _v.z, nz = snYaw * _v.x + csYaw * _v.z;
      rig.rotation.x = clamp(Math.atan2(nz, _v.y), -0.55, 0.55) - rear;
      rig.rotation.z = -Math.asin(clamp(nx, -0.52, 0.52));
      rig.position.y += 0.34 * Math.sin(rear);
      // P8: ground compensation (a light leg solver for the gait clips): a planted pad does not skate when the body crabs sideways, turns,
      // or moves faster / slower than the clip's stride — each leg's pad is offset by what the ground did under it since it landed, and the
      // offset is carried back during its swing to where the next stance starts. P8 fix (review defect 3): the offset is placed by a two-bone
      // solve (legIK), which keeps the pad at the clip's height — swinging the whole leg about its girdle sank pads 3-25 cm into the sand
      if (legOk) {
        let gdm = 0, gwm = 0; for (let i = 0; i < gaits.length; i++) if (gaits[i].w > gwm) { gwm = gaits[i].w; gdm = i; }
        const tab = gaits[gdm].tab, gwt = sw * lo, Tst = tab.duty / Math.max(Math.abs(dph), 0.8), OM = OMAX + 0.11 * gaits[2].w, w = Math.min(1, gwt);
        if (sw > 0.9 && vF < -0.3) recovery.ready = true;
        if (lo < 0.9) recovery.leg = -1;
        const crouchedGait = crouchT > 0.9 && lo > 0.99 && !shot;
        if (crouchedGait) groundToRig.copy(rig.getWorldQuaternion(rigRotation)).invert();
        chainQ(legP[0], inst, _gq0); chainQ(legP[2], inst, _gq1);           // (the girdles as the clips pitch / flex them)
        for (let k = 0; k < 4; k++) {
          const ux = vL / scale + wYaw * PADZ[k], uz = vF / scale - wYaw * PADX[k] - dph * (L / Math.max(sw, 1e-3));
          const lp = ((phase - tab.off[k]) % 1 + 1) % 1;
          const pin = plants[k], foot = toes[k];
          // At a crouched stop the stalking forepad still supports the body while the gait fades.
          // Store the position actually reached by its weighted IK, then solve back to that point.
          const foreSupport = k < 2 && gdm === 3 && lo > 0.99 && crouch > 0.9;
          // The body blends toward a crouched stand while reversing. The paw opposite
          // the recovery step still supports its weight during this blend.
          const pinThreshold = crouchedGait ? 0.22 : foreSupport ? 0.55 : 0.85;
          const contactWeight = foreSupport || crouchedGait ? w : 1;
          let lift = 0;
          // A hind already trailing by a fifth of its offset limit would exhaust its reach during
          // the remaining half of its support. Its mate is half a cycle away and supports the body.
          if (k >= 2 && foot && recovery.ready && dir < 0 && vF > 0.01 && crouch > 0.9 && lo > 0.99 &&
              sw < 0.7 && oz[k] < -OMAX * 0.2 && lp < tab.duty * 0.5) {
            startHindStep(k, foot, w, snYaw, csYaw);
          }
          if (recovery.leg === k) {
            if (t - recovery.start < RECOVERY_STEP || lp < tab.duty) {
              placeRecoveringHind(k, foot, dt);
              continue;
            }
            recovery.leg = -1;
          }
          if (lp >= tab.duty || gwt < pinThreshold || !foot) pin.down = false;
          if (gwt < 0.02) { ox[k] *= 0.85; oz[k] *= 0.85; inSw[k] = false; }
          else if (lp < tab.duty) {
            inSw[k] = false;
            if (gwt >= pinThreshold && foot) {
              // Lock the clip's actual pad to the sand. The toe sweeps a changing radius as the knee
              // bends, so integrating the turn at a nominal pad position made it skate on curves.
              foot.getWorldPosition(_p);
              const sn = snYaw, cs = csYaw;
              if (!pin.down) {
                pin.y = _p.y;
                pin.x = _p.x + scale * contactWeight * (cs * ox[k] + sn * oz[k]);
                pin.z = _p.z + scale * contactWeight * (cs * oz[k] - sn * ox[k]);
                pin.down = true;
              }
              const dx = (pin.x - _p.x) / scale, dz = (pin.z - _p.z) / scale;
              if (crouchedGait) {
                // Hold the world height as the tilted trunk travels across the slope.
                _v.set(dx, (pin.y - _p.y) / scale, dz).applyQuaternion(groundToRig);
                // The two-bone IK limits reach. Clipping the target here would drag the support on the sand.
                ox[k] = _v.x / w;
                oz[k] = _v.z / w;
                lift = _v.y;
              } else {
                ox[k] = clamp((cs * dx - sn * dz) / contactWeight, -OM, OM);
                oz[k] = clamp((sn * dx + cs * dz) / contactWeight, -OM, OM);
              }
            } else {
              ox[k] = clamp(ox[k] - ux * dt, -OM, OM); oz[k] = clamp(oz[k] - uz * dt, -OM, OM);
            }
          }
          else {
            const txT = clamp(ux * Tst * 0.5, -OM, OM), tzT = clamp(uz * Tst * 0.5, -OM, OM);
            if (!inSw[k]) { inSw[k] = true; o0x[k] = ox[k]; o0z[k] = oz[k]; spr[k] = 0; tgx[k] = txT; tgz[k] = tzT; }
            spr[k] += Math.abs(dph) * dt / (1 - tab.duty); const e = smoothstep(0, 1, spr[k]);   // (the swing's own progress: forward or stepping back)
            // (P8 fix 2: the swing's target is eased and a swinging pad's offset moves ≤ SWV a second — a sudden turn (a telegraph's start)
            // moved the target by most of OM in a frame late in the swing, and the paw jumped 7-10 cm)
            tgx[k] = damp(tgx[k], txT, 10, dt); tgz[k] = damp(tgz[k], tzT, 10, dt);
            const mv = SWV * dt;
            ox[k] += clamp(o0x[k] + (tgx[k] - o0x[k]) * e - ox[k], -mv, mv); oz[k] += clamp(o0z[k] + (tgz[k] - o0z[k]) * e - oz[k], -mv, mv);
          }
          if (crouchedGait && w > 1e-3 && foot) {
            soleOffset.set(ox[k] * w, lift, oz[k] * w).applyQuaternion(rigRotation).multiplyScalar(scale);
            const gap = soleClearance(k, foot, soleOffset);
            const swing = lp < tab.duty ? 0 : Math.sin(Math.PI * (lp - tab.duty) / (1 - tab.duty));
            lift += Math.max(0, 0.03 * swing - gap / scale);
          }
          if (w > 1e-3 && (ox[k] || oz[k] || lift)) legIK(legC[k], k < 2 ? _gq0 : _gq1, ox[k] * w, oz[k] * w, k < 2, lift);
        }
      }
      // Reversing the clip swaps lift-off and touchdown. Read the toe after leg IK so
      // an unloaded foot or a small shuffle at the change of direction stays quiet.
      for (let k = 0; k < toes.length; k++) {
        if (dph >= -0.001 || lo < 0.9 || !toes[k] || recovery.leg === k) { reversePads[k] = false; continue; }
        const height = soleClearance(k, toes[k]);
        if (height > 0.032 * scale) reversePads[k] = true;
        else if (reversePads[k] && height <= 0.015 * scale) {
          reversePads[k] = false;
          emitContact(G, CT, 'pad', footNames[k], gaits[gd >= 0 ? gd : 0].n, 0);
        }
      }
      // look at a target (neck + head), the tail and ears on springs; P8 — fear (the flee): tail tucked, ears flat, head low; the ears
      // flop and the tail lags when the head snaps or the body is thrown (follow-through)
      let hy = 0;
      if (lookTarget) { const q = pointOf(lookTarget); hy = clamp(angleDelta(yaw, yawOf(q.x - p.x, q.z - p.z)), -1.1, 1.1) * 0.85 * (1 - fear) * (1 - shotAll); }
      headYaw = damp(headYaw, hy, shot ? 14 : 5, dt); headPitch = damp(headPitch, 0.12 * c * (1 - shotWU) + 0.22 * fear, 5, dt);
      for (let i = 0; i < neck.length; i++) { const n = neck[i]; addRot(n.I, n.I.y, headYaw * n.y); addRot(n.I, n.I.x, headPitch * n.p); }
      const snap = dt > 0 ? headQ0.angleTo(I.head.b.quaternion) / dt : 0;  // (the head's own turn this frame: the hit's snap)
      let tg = clamp(-0.12 * wy * (0.3 + 0.2 * v), -0.6, 0.6);
      for (let k = 0; k < tail.length; k++) { tg = spring(sTail[k], tg, 12 - 2 * k, 0.35, dt); addRot(tail[k], tail[k].z, tg); }
      if (fear > 0.01) for (let k = 0; k < tail.length; k++) tail[k].b.quaternion.slerp(tuckQ[k], 0.9 * fear);   // (tucked under, against the run clip's lift)
      const e = spring(sEar, -0.15 * smoothstep(4, 8, v) * (1 - holdW) - clamp(0.02 * snap, 0, 0.4) - 0.2 * fear, 14, 0.35, dt);   // (− = back: the old sign tipped them forward)
      for (let k = 0; k < ears.length; k++) addRot(ears[k], ears[k].x, e);
    },
    dispose(keep) { if (lodReg) lodReg.remove(); if (blob) blob.remove(); mixer.stopAllAction(); mixer.uncacheRoot(inst); G.scene.remove(root); if (!keep) mat.dispose(); sk.skeleton.dispose(); },
  };
  CT = contactOf(body, 'wolf');
  body.place(0, 0, 0);
  return body;
}
