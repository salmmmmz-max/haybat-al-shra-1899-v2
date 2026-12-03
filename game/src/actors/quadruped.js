/**
 * Quadruped body (camel, wolf) — the GLBs are static meshes; legs, neck and tail are animated in the VERTEX SHADER and the trunk
 * moves on the CPU. One plain Mesh per animal (1 draw call, 0 skinned meshes).
 *   createQuadruped(G, modelId, { scale, tint, name }) → body
 *   body.root · pos · yaw · place(x, z, yaw?) · face(yaw, rate=6) · update(dt) · setScale · setTint · setVisible · dispose · freeze(b)
 *   body.setSpeed(mps) · gait · saddle (Object3D, seat point, world scale 1) · head (Object3D) · kneeling
 *   body.pose(name, { duration }) → Promise     camel: kneel rise shake raiseHead lowerHead neutral · wolf: crouch lunge snarl howl cower neutral
 *   body.lookAt(target | null)
 * The owner (camels.js / wolves.js / the rider) moves `root` in x/z; this module keeps y on the terrain and animates.
 *
 * p4_move M1-04 — the camel rig ("option B" of the study, docs/study/D-motion-diagnosis.json):
 *   - four joints per leg from the mesh's own landmarks (measured once per model at load: girdle 1.45 / 1.60 m, elbow / stifle 1.12,
 *     carpus / hock 0.72, fetlock 0.25), each a rotation about its rest pivot in the leg's plane, plus a sideways swing at the girdle;
 *     per-vertex attributes aLeg (which leg) and aLegW (girdle weight: 1 on the leg, fading through the belly band) on the shared
 *     geometry (full and LOD1 share the vertex buffers);
 *   - correct flexion: the front carpus folds the cannon BACK (knee forward), the hind hock swings the cannon FORWARD (point of the
 *     hock to the rear); the elbow / stifle follow the carpus / hock (one "flex" per leg, coupled);
 *   - pads PLANTED in world space from touchdown to lift-off (IK: flex from a per-leg reach table, girdle angle, sideways swing,
 *     fetlock keeps the sole flat), swing pads land at the predicted spot (velocity + yaw rate), so turning does not skate;
 *   - separate gaits on ONE phase: walk (4-beat lateral sequence), pace (lateral couplets), gallop (transverse) with hysteresis
 *     (walk→pace 3.0 / 2.7 m/s, pace→gallop 8.0 / 7.5) and a 0.5 s blend; cadence and duty from tables, not pendulum geometry;
 *   - trunk: spring-mass bob at the pace (lowest mid-stance), vault at the walk, gallop pitch; roll about the belly (≈ 1.1 m) toward
 *     the swinging side, sway toward the stance side, lean into turns; height held so every planted pad is reached (no single-tick
 *     pops); slope pitch from the ground under the front and hind legs (also while ridden);
 *   - standing: feet that are out of place (after a stop, or while she turns on the spot) step back under her, one front and one
 *     hind at a time; kneel folds the front legs first (onto the carpi, nose down), then the hind; rise lifts the rump first;
 *   - the rider's seat counters: the saddle group rolls back half the trunk roll and leans back against the kneel / rise pitch.
 *   body.feet(out[4]) → world positions of the four pad soles (the same maths the shader runs) + .stance — for tests;
 *   body.stridePeriod() → seconds per stride of the current gait.
 * The wolf keeps the older rig (hip swing + knee from one phase) with two cheap fixes: no flight-phase pop, hind hock folds forward.
 * P6-ANIMALS: the camel / wolf GLBs are skinned now (kind "animal"); this crowd body draws their geometry as a plain Mesh (the skin is
 *   ignored: 0 skinned meshes, 1 draw). opts.hero = { inst } — animal.js's skinned body: this module then only measures the rig on it
 *   and runs the solver (trunk into `rig`, leg angles into body.pads, head / tail into body.rigU); animal.js writes the bones.
 *   Phase 0: the knee pin, the tail's own clock, crouched wolves keep stepping; the head turns TOWARD a look target (the sign was
 *   inverted: uQHead.y is the yaw itself).
 * P7-TIMING (rig B): the solver announces `anim:contact` {actor: body, kind, foot, in, at, x, z} — 'pad' at each pad's touchdown (its
 *   phase reaching the touchdown offset, LF RF LH RH; the standing re-steps too), a little before it lands (`in` real s); the kneel:
 *   'groan' at its start, 'knee' (front carpi on the sand) and 'hind' (the hind fold down); the rise: 'grunt' at its start, 'push' (the
 *   hind legs, then the front) — at the timeline points tools/check_sync.cjs measured on the hero camel's joints.
 * P9: a pad's touchdown is the frame its height is back on the sand (padLand), predicted by running the solver's own steps ahead
 *   (animal.js G.p6.pads, a lazy chunk every story level loads: boot size); two touchdowns within 80 ms are one sound, decided on those
 *   heights (padSound): the second comes with `merged: true` (its print and dust, no sound). A decision too close to 80 ms to call ahead
 *   — or any, without the chunk — waits for the pad's last frame in the air / its touchdown frame.
 */
import * as THREE from 'three';
import { damp, dampAngle, clamp, clamp01, lerp, pointOf, yawOf, angleDelta, smoothstep } from '../core/math.js';

const SPEC = {
  camel: { rig: 'B', neck: [0.42, 1.5, 0.72, 0.85], saddle: [0, 2.13, -0.3], head: [0.08, 2.464, 1.214], tailZ: -0.99, blob: 1.0, lod: 16,
    // V02: a longer, higher-carried neck (head lifted 4.5°); P6: its 0.2 m stretch along the neck is baked into the mesh by
    // tools/blender/rig_camel.py (was neckExt [0, 0.82, 0.57, 0.2] here — the head mark above includes it)
    headRest: -0.08,
    // landmarks (body space, metres): girdle height front / hind, elbow-stifle, carpus-hock, fetlock; front/hind split (z); belly band
    girdle: [1.45, 1.60], elbow: 1.12, knee: 0.72, fetlock: 0.25, split: -0.15, band: [1.10, 1.42], tailCut: -1.0,
    roll: 1.1,                                     // the trunk rolls about this height (belly), not the ground
    gaits: {                                       // touchdown offsets [LF, RF, LH, RH] (phase of the stride)
      walk: { off: [0.15, 0.65, 0, 0.5] }, pace: { off: [0.04, 0.54, 0, 0.5] }, gallop: { off: [0.38, 0.48, 0, 0.10] } },
  },
  wolf: { belly: 0.43, hip: 0.56, knee: 0.22, legZ: [0.27, -0.37], tailZ: -0.47, neck: [0.24, 0.62, 0.3, 0.3], saddle: [0, 0.72, 0], head: [0, 0.8, 0.5],
    walk: 3, run: 8, A: [0.5, 0.85], flex: [0.7, 1.2], roll: 0.02, drop: 0.2, off: [[0, 0.5, 0.5, 0], [0, 0.12, 0.5, 0.62]], blob: 0.5, lod: 14 },
};
// gait tables (speed v in m/s): cadence f (strides/s), duty, pad lift [front, hind] (m), fetlock curl in swing [front, hind] (rad)
// (the game's camel walks at 2.4 m/s — fast for a camel walk — so the walk's duty is kept short to keep its sweep near ±0.5 m)
const WALK = { f: v => 0.55 + 0.28 * v, duty: v => clamp(0.68 - 0.088 * v, 0.45, 0.7), lift: [0.13, 0.10], curl: [-0.55, -0.4], td: 0.45 };
const PACE = { f: v => 1.35 + 0.085 * v, duty: v => clamp(0.62 - 0.042 * v, 0.30, 0.55), lift: [0.27, 0.2], curl: [-1.1, -0.75], td: 0.47 };
const GALLOP = { f: v => 1.6 + 0.05 * v, duty: v => clamp(0.40 - 0.014 * v, 0.2, 0.32), lift: [0.4, 0.34], curl: [-1.3, -0.9], td: 0.5 };
/** the sole joint (pad base) height and the pastern's largest tilt toward the girdle (fetlock dorsiflexion; the sole stays flat) */
const PADJ = 0.07, TILT = 0.6;
const GT = [WALK, PACE, GALLOP], GOFF = [SPEC.camel.gaits.walk.off, SPEC.camel.gaits.pace.off, SPEC.camel.gaits.gallop.off];
const W2P = 3.0, P2W = 2.7, P2G = 8.0, G2P = 7.5, IDLE_V = 0.15;
/** P7-TIMING: pad touchdowns are announced this far ahead (real s, + the frame); the kneel / rise contacts at these points of their
 *  (eased) timeline: the front carpi land as the front fold ends (0.375: kneelF reaches the knee pin's 0.8); the hind stifle and hock come to
 *  rest at 0.933 (the trunk settles after the hind fold); rising, the hocks lift at 0.028 and the front leaves its pin at 0.485 —
 *  measured by tools/check_sync.cjs on the hero camel's joints (they stop falling / start rising there), mount (1.1 s) and dismount (1.0 s) */
const LOOK_PAD = 0.025, PADF = ['LF', 'RF', 'LH', 'RH'];
/** a swinging pad's lift (padFoot) is back on the sand at this fraction of its swing (then it slides the last ≈ 5 cm): its touchdown sound
 *  is aimed here (fix stage: it was aimed at the stance's start, 28–50 ms after the pad visibly landed; P9: at the frame its height shows it) */
const LAND = 1 / 1.15;
/** P9: a touchdown = the frame a pad's height is back within PAD_ON of the sand after it rose above PAD_UP, timed between that frame and the
 *  one before (the heights tools/check_sync.cjs reads). Two touchdowns of one camel within PAD_CO are one sound (a couplet): decided ahead
 *  by animal.js (G.p6.pads: the solver's own steps run a few frames ahead) or, when that cannot call it, on the pad's touchdown frame
 *  (padLand); a sound's peak never comes within PAD_GAP of the last pad's */
const PAD_ON = 0.003, PAD_UP = 0.012, PAD_CO = 0.08, PAD_GAP = 0.082;
const KNEEL_MK = [[0, 'groan', null], [0.375, 'knee', 'F'], [0.933, 'hind', 'H']], RISE_MK = [[0, 'grunt', null], [0.028, 'push', 'H'], [0.485, 'push', 'F']];
/** the linear time of an easeInOut value (scope.tween's ease) */
const unEase = e => (e < 0.5 ? Math.sqrt(e / 2) : 1 - Math.sqrt((1 - e) * 2) / 2);
/** coupled flexion per unit of "flex" κ: [elbow|stifle, carpus|hock] — front: elbow forward, carpus folds the cannon back;
 *  hind: stifle swings the gaskin back, hock swings the cannon forward */
const COUPLE = [[0.45, -1], [-0.5, 1]];
// The downhill leg may need extra flexion while the uphill pad is still bearing weight.
const KMAX = 2.8, KN = 96;

const QUAD_PARS = /* glsl */`
uniform mat4 uQN, uQNI; uniform vec4 uQ, uQLeg, uQOff, uQGait, uQNeck; uniform vec2 uQHead; uniform float uQPhase, uQStretch, uQSquash, uQFront, uQTail;
`;
// legacy rig (the wolf): hip swing + one knee from the gait phase; p4_move: the hind knee folds the other way (hock forward)
const QUAD_VERT = /* glsl */`
{ vec3 q = (uQN * vec4(transformed, 1.0)).xyz;
  float legK = smoothstep(uQ.x + 0.12, uQ.x - 0.2, q.y) * step(uQ.z, q.z);
  if (legK > 0.0) {
    float front = step(uQLeg.z, q.z), left = step(0.0, q.x), sgn = front * 2.0 - 1.0;
    float ph = fract(uQPhase + mix(mix(uQOff.w, uQOff.z, left), mix(uQOff.y, uQOff.x, left), front));
    float flex = 0.0, ang;
    if (ph < uQGait.z) ang = mix(uQGait.x, -uQGait.x, ph / uQGait.z);
    else { float s = (ph - uQGait.z) / (1.0 - uQGait.z); flex = sin(3.14159 * s) * uQGait.y; ang = mix(-uQGait.x, uQGait.x, 0.5 - 0.5 * cos(3.14159 * s)); }
    ang = ang * uQGait.w + uQStretch * sgn; flex *= uQGait.w * mix(-(2.0 - uQFront), uQFront, front);
    float pz = mix(uQLeg.y, uQLeg.x, front);
    float fk = flex * smoothstep(uQ.w + 0.1, uQ.w - 0.12, q.y);
    vec2 d = vec2(q.y - uQ.w, q.z - pz); float c1 = cos(fk), s1 = sin(fk);
    d = vec2(d.x * c1 - d.y * s1, d.x * s1 + d.y * c1); q.y = uQ.w + d.x; q.z = pz + d.y;
    vec2 e = vec2(q.y - uQ.y, q.z - pz); float a = -ang * legK, c2 = cos(a), s2 = sin(a);
    e = vec2(e.x * c2 - e.y * s2, e.x * s2 + e.y * c2); q.y = uQ.y + e.x; q.z = pz + e.y;
    q.y = mix(q.y, uQ.x - (uQ.x - q.y) * 0.22, uQSquash * legK); q.z += uQSquash * legK * (front * 0.24 - 0.06);
  }
  NECK_TAIL
  transformed = (uQNI * vec4(q, 1.0)).xyz; }
`;
const NECK_TAIL = /* glsl */`
  float nk = smoothstep(uQNeck.y - 0.12, uQNeck.y + uQNeck.w, q.y) * step(uQNeck.x, q.z);
  if (nk > 0.0) {
    float a = uQHead.x * nk, c = cos(a), s = sin(a); vec2 d = vec2(q.y - uQNeck.y, q.z - uQNeck.z);
    d = vec2(d.x * c - d.y * s, d.x * s + d.y * c); q.y = uQNeck.y + d.x; q.z = uQNeck.z + d.y;
    float b = uQHead.y * nk, cb = cos(b), sb = sin(b); vec2 h = vec2(q.x, q.z - uQNeck.z);
    h = vec2(h.x * cb + h.y * sb, -h.x * sb + h.y * cb); q.x = h.x; q.z = uQNeck.z + h.y;
  }
  float tl = step(q.z, uQ.z) * (uQ.z - q.z);
  q.x += sin(uQTail + q.y * 5.0) * 0.25 * tl * (0.45 + 0.85 * uQGait.w);   // P6 phase 0: its own clock (it swishes while she stands)
`;
// rig B (the camel): per leg four rotations about rest pivots (fetlock → carpus/hock → elbow/stifle → girdle), then the sideways
// swing about the girdle. uLA[i] = (girdle, elbow, knee, fetlock) angles (+ = the part below swings forward) · uLB[i] = (sideways
// angle, girdle x, 0, 0) · uLP[2i] = (girdle y, z, elbow y, z) · uLP[2i+1] = (knee y, z, fetlock y, z)
const QUADB_PARS = /* glsl */`
attribute float aLeg; attribute float aLegW;
uniform vec4 uLA[4]; uniform vec4 uLB[4]; uniform vec4 uLP[8];
vec2 qRot(vec2 p, vec2 c, float a) { vec2 d = p - c; float co = cos(a), si = sin(a); return c + vec2(d.x * co - d.y * si, d.x * si + d.y * co); }
`;
const QUADB_VERT = /* glsl */`
{ vec3 q = (uQN * vec4(transformed, 1.0)).xyz;
  if (aLeg > -0.5) {
    int L = int(aLeg + 0.5); vec4 A = uLA[L], B = uLB[L], P0 = uLP[L * 2], P1 = uLP[L * 2 + 1];
    float y0 = q.y; vec2 zy = q.zy;                                         // (z, y): + angle carries the part below forward
    zy = qRot(zy, vec2(B.w, ${PADJ.toFixed(3)}), B.z * smoothstep(${(PADJ + 0.03).toFixed(3)}, ${(PADJ - 0.03).toFixed(3)}, y0));   // the sole
    zy = qRot(zy, P1.wz, A.w * smoothstep(P1.z + 0.06, P1.z - 0.06, y0));
    zy = qRot(zy, P1.yx, A.z * smoothstep(P1.x + 0.07, P1.x - 0.07, y0));
    zy = qRot(zy, P0.wz, A.y * smoothstep(P0.z + 0.06, P0.z - 0.08, y0));
    zy = qRot(zy, P0.yx, A.x * aLegW);
    q.zy = zy;
    vec2 xy = qRot(q.xy, vec2(B.y, P0.x), B.x * aLegW); q.xy = xy;
  }
  NECK_TAIL
  transformed = (uQNI * vec4(q, 1.0)).xyz; }
`;
const mTmp = new THREE.Matrix4();
const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _c = new THREE.Vector3(), _p = new THREE.Vector3();

// ------------------------------------------------------------------------------------------------ rig B landmarks (once per model)
const RIGS = new Map();
/** measure the legs of a static quadruped mesh (body space) and write aLeg / aLegW on its (shared) geometry */
function rigOf(G, modelId, mesh, toBody, S) {
  if (RIGS.has(modelId)) return RIGS.get(modelId);
  const geo = mesh.geometry, P = geo.attributes.position, n = P.count, v = new THREE.Vector3();
  const pts = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i).applyMatrix4(toBody); pts[i * 3] = v.x; pts[i * 3 + 1] = v.y; pts[i * 3 + 2] = v.z; }
  const legOf = (x, z) => (z > S.split ? 0 : 2) + (x > 0 ? 0 : 1);          // 0 LF · 1 RF · 2 LH · 3 RH (+x = the animal's left)
  // per leg: column centre (x, z) in height bands, from the separate leg pieces (below the elbow)
  const band = (L, lo, hi) => { let sx = 0, sz = 0, c = 0; for (let i = 0; i < n; i++) { const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2]; if (y < lo || y >= hi || z < S.tailCut || legOf(x, z) !== L) continue; sx += x; sz += z; c++; } return c ? [sx / c, sz / c] : [L % 2 ? -0.2 : 0.2, L < 2 ? 0.35 : -0.7]; };
  const legs = [0, 1, 2, 3].map(L => {
    const front = L < 2, gy = S.girdle[front ? 0 : 1];
    const pad = band(L, 0, 0.08), fet = band(L, S.fetlock - 0.06, S.fetlock + 0.06), kn = band(L, S.knee - 0.07, S.knee + 0.07), el = band(L, S.elbow - 0.12, S.elbow - 0.02);
    return { front, x: el[0], gy, gz: el[1] + (front ? 0.04 : -0.04), ey: S.elbow, ez: el[1], ky: S.knee, kz: kn[1], fy: S.fetlock, fz: fet[1], fx: fet[0], px: pad[0], pz: pad[1] };
  });
  // vertex attributes: which leg, and how much of the girdle swing (1 on the leg; through the belly band it fades with height and
  // with the distance from the leg's column, so the belly skin stretches between the legs instead of following one)
  const aLeg = new Float32Array(n), aLegW = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
    if (y >= S.band[1] || z < S.tailCut) { aLeg[i] = -1; aLegW[i] = 0; continue; }
    const L = legOf(x, z), lg = legs[L];
    if (y < S.band[0]) { aLeg[i] = L; aLegW[i] = 1; continue; }
    const dist = Math.hypot((x - lg.x) * 1.4, z - lg.ez), wy = 1 - smoothstep(S.band[0], S.band[1], y), wd = 1 - smoothstep(0.18, 0.42, dist);
    const w = wy * wd;
    aLeg[i] = w > 0.002 ? L : -1; aLegW[i] = w;
  }
  const A1 = new THREE.BufferAttribute(aLeg, 1), A2 = new THREE.BufferAttribute(aLegW, 1);
  geo.setAttribute('aLeg', A1); geo.setAttribute('aLegW', A2);
  const lod = G.assets.lodGeometry(modelId); if (lod && lod !== geo) { lod.setAttribute('aLeg', A1); lod.setAttribute('aLegW', A2); }
  // reach table per leg: flex κ → distance and angle (from straight down, + forward) of girdle → fetlock with the girdle at 0
  for (const lg of legs) {
    const [ce, ck] = COUPLE[lg.front ? 0 : 1];
    lg.D = new Float32Array(KN + 1); lg.Phi = new Float32Array(KN + 1);
    for (let k = 0; k <= KN; k++) {
      const kap = KMAX * k / KN, te = ce * kap, tk = ck * kap;
      // chain in (z, y) from the girdle: G → E (rest) → K (rotated te) → F (rotated te + tk)
      let z = lg.ez - lg.gz, y = lg.ey - lg.gy;
      const kz = lg.kz - lg.ez, ky = lg.ky - lg.ey, fz = lg.fz - lg.kz, fy = lg.fy - lg.ky;
      z += kz * Math.cos(te) - ky * Math.sin(te); y += kz * Math.sin(te) + ky * Math.cos(te);
      const t2 = te + tk; z += fz * Math.cos(t2) - fy * Math.sin(t2); y += fz * Math.sin(t2) + fy * Math.cos(t2);
      lg.D[k] = Math.hypot(z, y); lg.Phi[k] = Math.atan2(z, -y);
    }
    lg.Dmax = lg.D[0];
  }
  const R = { legs, Lfh: (legs[0].gz + legs[1].gz - legs[2].gz - legs[3].gz) / 2 };
  RIGS.set(modelId, R);
  return R;
}
/** rotate (z, y) about (cz, cy) by a (+ carries a point below the pivot forward) */
function rot(p, cz, cy, a) { const dz = p[0] - cz, dy = p[1] - cy, c = Math.cos(a), s = Math.sin(a); p[0] = cz + dz * c - dy * s; p[1] = cy + dz * s + dy * c; }
const _zy = [0, 0];
/** forward kinematics of one rest point (body space) through a leg's angles — mirrors QUADB_VERT (weight 1 below every joint) */
export function legFK(lg, A, ab, x, y, z, out, tp = 0) {
  _zy[0] = z; _zy[1] = y;
  if (y < PADJ) rot(_zy, lg.pz, PADJ, tp);
  if (y < lg.fy) rot(_zy, lg.fz, lg.fy, A[3]);
  if (y < lg.ky) rot(_zy, lg.kz, lg.ky, A[2]);
  if (y < lg.ey) rot(_zy, lg.ez, lg.ey, A[1]);
  rot(_zy, lg.gz, lg.gy, A[0]);
  const dx = x - lg.x, dy = _zy[1] - lg.gy, c = Math.cos(ab), s = Math.sin(ab);
  out.set(lg.x + dx * c - dy * s, lg.gy + dx * s + dy * c, _zy[0]);
  return out;
}

/** P6-ANIMALS: the hero body module (animal.js) is a lazy chunk with no static import (boot size): loadAnimal(G) → the module (cached;
 *  its extras for every body — the knee pin, the rider response — go on G.p6); animalModule() → it or null */
let animalMod = null;
export function loadAnimal(G) {
  const done = m => { if (G && !G.p6) G.p6 = m.hooks; return m; };
  if (animalMod) return Promise.resolve(done(animalMod));
  return import('./animal.js').then(m => { m.init([THREE.Quaternion, THREE.Vector3, THREE.Matrix4, THREE.Euler, THREE.Sphere, THREE.Group, THREE.AnimationMixer, THREE.LoopOnce, THREE.LoopRepeat], [createQuadruped, legFK, damp, dampAngle, clamp, clamp01, smoothstep, lerp, pointOf, yawOf, angleDelta], [GT, GOFF, LAND, LOOK_PAD, PAD_ON, PAD_CO, W2P, P2W, P2G, G2P]); animalMod = m; return done(m); });
}
export const animalModule = () => animalMod;

/** P6: where a skinned mesh's geometry sits at its bind pose — the pipeline's position quantisation lives in the inverse bind
 *  matrices (gltf-transform quantize), so a plain read of `position` is not metres: world = bone · boneInverse · bindMatrix · p
 *  (matrices of the current scene graph: update the root's matrixWorld first) → out */
export function skinBind(sk, out) {
  const s = sk.skeleton; return out.multiplyMatrices(s.bones[0].matrixWorld, s.boneInverses[0]).multiply(sk.bindMatrix);
}

export function createQuadruped(G, modelId, opts = {}) {
  const S = SPEC[modelId] || (/(wolf)/.test(modelId) ? SPEC.wolf : SPEC.camel);
  const B = S.rig === 'B';
  const root = new THREE.Group(); root.name = opts.name || modelId; root.rotation.order = 'YXZ';
  const rig = new THREE.Group(); root.add(rig);
  let scale = opts.scale || 1; root.scale.setScalar(scale);
  const U = {
    uQN: { value: new THREE.Matrix4() }, uQNI: { value: new THREE.Matrix4() },
    uQ: { value: new THREE.Vector4(S.belly || 1.06, S.hip || 1.3, S.tailZ, S.knee || 0.56) }, uQLeg: { value: new THREE.Vector4(S.legZ ? S.legZ[0] : 0, S.legZ ? S.legZ[1] : 0, S.legZ ? (S.legZ[0] + S.legZ[1]) / 2 : 0, 0) },
    uQOff: { value: new THREE.Vector4().fromArray(S.off ? S.off[0] : [0, 0, 0, 0]) }, uQGait: { value: new THREE.Vector4(S.A ? S.A[0] : 0, S.flex ? S.flex[0] : 0, 0.6, 0) },
    uQNeck: { value: new THREE.Vector4().fromArray(S.neck) }, uQHead: { value: new THREE.Vector2() }, uQPhase: { value: 0 }, uQStretch: { value: 0 }, uQSquash: { value: 0 },
    uQFront: { value: S.frontFlex || 1 }, uQTail: { value: 0 },
    uLA: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uLB: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uLP: { value: [0, 1, 2, 3, 4, 5, 6, 7].map(() => new THREE.Vector4()) },
  };
  const hero = opts.hero || null;
  let inst = hero ? hero.inst : G.assets.instance(modelId);
  if (inst && !hero) {                                  // a skinned source (kind "animal"): the crowd draws its geometry as a plain Mesh
    let sk = null; inst.traverse(o => { if (o.isSkinnedMesh && !sk) sk = o; });
    if (sk) { inst.updateMatrixWorld(true); const g = new THREE.Group(), pm = new THREE.Mesh(sk.geometry, sk.material); skinBind(sk, mTmp).decompose(pm.position, pm.quaternion, pm.scale); g.add(pm); inst = g; }
  }
  const meshes = []; let lodReg = null, blob = null, mat = null, R = null;
  if (inst) {
    rig.add(inst); root.updateMatrixWorld(true);
    const lodGeo = G.assets.lodGeometry(modelId);
    inst.traverse(o => {
      if (!o.isMesh) return;
      if (hero) {                                       // the skinned hero: measure the rig on its bind pose; animal.js owns the material
        if (!R && B) { mTmp.copy(root.matrixWorld).invert(); U.uQN.value.multiplyMatrices(mTmp, skinBind(o, _m)); R = rigOf(G, modelId, o, U.uQN.value, S); }
        meshes.push({ o, full: o.geometry, lod: lodGeo }); return;
      }
      if (!mat) {
        // mesh space → normalised body space (metres, feet on y = 0, facing +Z)
        mTmp.copy(root.matrixWorld).invert(); U.uQN.value.multiplyMatrices(mTmp, o.matrixWorld);
        U.uQNI.value.copy(U.uQN.value).invert();
        if (B) R = rigOf(G, modelId, o, U.uQN.value, S);
        mat = o.material.clone(); mat.userData.hsShade = false;
        const vert = (B ? QUADB_VERT : QUAD_VERT).replace('NECK_TAIL', NECK_TAIL);
        mat.onBeforeCompile = sh => { Object.assign(sh.uniforms, U); sh.vertexShader = QUAD_PARS + (B ? QUADB_PARS : '') + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vert); };
        mat.customProgramCacheKey = () => (B ? 'hs-quad-b' : 'hs-quad');
        G.shade.patch(mat);
        if (opts.tint) mat.color.set(opts.tint);
      }
      o.material = mat; o.frustumCulled = false;
      meshes.push({ o, full: o.geometry, lod: lodGeo });
    });
    if (meshes.length && meshes[0].lod && G.lod) lodReg = G.lod.add({ at: root, near: S.lod, set(level) { for (const m of meshes) m.o.geometry = level && m.lod ? m.lod : m.full; } });
  } else {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, S.hip || 1.3, 1.6), G.shade.patch(new THREE.MeshLambertMaterial({ color: opts.tint || 0xd8c8a0 })));
    b.position.y = S.hip || 1.3; rig.add(b);
  }
  const saddle = new THREE.Group(); saddle.position.fromArray(S.saddle); saddle.scale.setScalar(1 / scale); rig.add(saddle);
  const head = new THREE.Group(); head.position.fromArray(S.head); rig.add(head);
  G.scene.add(root);
  if (G.world.decals && G.world.decals.blob) blob = G.world.decals.blob(root, S.blob * scale);
  if (R) R.legs.forEach((lg, i) => { U.uLP.value[i * 2].set(lg.gy, lg.gz, lg.ey, lg.ez); U.uLP.value[i * 2 + 1].set(lg.ky, lg.kz, lg.fy, lg.fz); U.uLB.value[i].set(0, lg.x, 0, lg.pz); });

  let yaw = 0, yawTarget = null, yawRate = 6, speed = 0, speedCur = 0, phase = G.vrng.next(), frozen = false, visible = true;
  let squash = 0, headPitch = 0, headPitchT = 0, headYaw = 0, lookTarget = null, stretch = 0, hop = 0, shake = 0, tilt = 0, t = G.vrng.next() * 10;
  let rollDir = 0;
  let lastDrop = 0;                                    // wolf: the body height held through a flight phase (no pop)
  let tailT = G.vrng.next() * 6.28, trunkRoll = 0;                    // P6 phase 0: the tail's own clock (two swings a stride moving, a slow swish standing)
  const L = S.hip || 1.3;

  // ---- rig B state
  const gw = [1, 0, 0];                               // gait weights walk / pace / gallop
  let gait = 0, idle = true, vS = 0, vG = 0, wS = 0, px0 = 0, pz0 = 0, yaw0 = 0, fresh = true, trunkY = 0, pitchS = 0, kneelF = 0, kneelH = 0, kneelP = null;
  // (P9: h = the pad's height above the sand under it this frame, hp = last frame's; up = it rose > 12 mm since its last touchdown;
  //  dec = this swing's sound decided (1) / deferred to its last frame (2))
  const pads = R ? R.legs.map(() => ({ x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0, tx: 0, ty: 0, tz: 0, stance: true, step: -1, stepT: 0, stepD: 0.38, A: [0, 0, 0, 0], ab: 0, tp: 0, w: 1, s: -1, ann: false, h: 0, hp: 0, up: false, dec: 0, ok: false })) : null;
  const CT = { actor: null, kind: '', foot: null, clip: '', layer: 'base', in: 0, at: 0, x: 0, z: 0, model: modelId, merged: false };   // P7: one reused contact event
  const CX = { actor: null, clip: 'pad' };                            // P7: announced pads that will not land (she stopped / kneels)
  const padPrint = { foot: '', x: 0, z: 0, yaw: 0 };
  let landedPads = 0;
  // P9: the last pad touchdown that sounded — kT its time on the pad heights (predicted, exact once it has landed: kX), kA where its sound's
  // peak was aimed, kI its pad
  let kT = -9, kA = -9, kI = -1, kX = true, vLast = 0;
  function cancelPads() {
    let any = false;
    for (let i = 0; i < 4; i++) { const pd = pads[i]; if (pd.ann && pd.up) { any = true; pd.ann = false; } pd.dec = 0; }   // (still in the air: it will not land as announced)
    if (any) { CX.actor = body; G.events.emit('anim:cancel', CX); }
  }
  function contact(kind, foot, inS, merged = false) { CT.kind = kind; CT.foot = foot; CT.clip = kind; CT.in = inS; CT.at = G.time.now + inS; CT.x = root.position.x; CT.z = root.position.z; CT.merged = merged; G.events.emit('anim:contact', CT); }
  /** pad i's touchdown at tc (game s) → its contact: the second pad of a couplet (merged) only leaves its print and dust; a sounded one aims
   *  its peak at tc, never within PAD_GAP of the last one's (decided on its touchdown frame: its peak as soon as it can — motion.js) */
  function padEmit(i, tc, merged) {
    const now = G.time.now;
    if (merged) { contact('pad', PADF[i], tc - now, true); return; }
    const at = Math.max(tc, kA + PAD_GAP);
    kT = tc; kA = at; kI = i; kX = false; pads[i].ann = true;
    contact('pad', PADF[i], Math.max(1e-3, at - now));
  }
  const off = [0, 0, 0, 0], foldA = R ? R.legs.map(() => [0, 0, 0, 0]) : null;
  const bodyM = new THREE.Matrix4(), bodyMI = new THREE.Matrix4();
  // P6 phase 0 knee pin (critique M2): animal.js's G.p6.pin holds each front carpus on the sand through the kneel's hind stage and
  // the rise's (loaded with every story level; see loadAnimal)
  if (R) {
    // couched pose per leg (kneel end): front — knee on the sand ahead of the elbow, cannon folded back under the forearm; hind —
    // stifle on the sand, hock behind it, cannon folded forward. Solved once as angles about the rest pivots.
    R.legs.forEach((lg, i) => {
      if (lg.front) { const a = foldA[i]; a[0] = 0.35; a[1] = 1.25; a[2] = -2.75; a[3] = -0.9; }
      else { const a = foldA[i]; a[0] = 1.15; a[1] = -2.45; a[2] = 2.65; a[3] = -0.6; }
    });
  }

  function tweenTo(d, fn) { if (G.state.fastText || d <= 0) { fn(1); return Promise.resolve(); } return G.scope.tween(d, fn); }

  /** body matrix (world ← body space) for the current trunk pose → bodyM / bodyMI */
  function bodyMatrix() { root.updateMatrixWorld(true); rig.updateMatrix(); bodyM.multiplyMatrices(root.matrixWorld, rig.matrix); bodyMI.copy(bodyM).invert(); }
  /** world ← body for the root alone at a predicted position / yaw (used for swing targets and rest spots) */
  const restWorld = (lg, x, z, y2, out) => { const c = Math.cos(y2), s = Math.sin(y2), bx = lg.px * scale, bz = lg.pz * scale; out.x = x + bx * c + bz * s; out.z = z - bx * s + bz * c; out.y = G.world.terrain.heightAt(out.x, out.z); return out; };
  const _rw = { x: 0, y: 0, z: 0 };

  /** IK from the world-space pad target; the planted sole follows the longitudinal grade. */
  function solve(i, curl) {
    const lg = R.legs[i], pd = pads[i];
    // The target is the underside of the pad. Its joint lies one pad thickness along the ground normal.
    const soleAngle = pitchS + QB.slope, padOffset = PADJ * scale * QB.sinSlope;
    _v.set(pd.x - QB.sy * padOffset, pd.y + PADJ * scale * QB.cosSlope, pd.z - QB.cy * padOffset).applyMatrix4(bodyMI);
    // sideways swing about the girdle, solved on the sole joint (exact: everything below the girdle swings as one): the sagittal
    // joints keep it at x = px; the swing turns it about (x, gy) onto the target, keeping its distance → sagittal height Yp
    const u = _v.x - lg.x, w = _v.y - lg.gy, dxr = lg.px - lg.x, Yp = -Math.sqrt(Math.max(1e-6, u * u + w * w - dxr * dxr));
    const ab = Math.atan2(w, u) - Math.atan2(Yp, dxr);
    // Lean the pastern toward the girdle (≤ TILT), relative to the pad. Use the same angle here and in the forward pose.
    const pz = _v.z, py = lg.gy + Yp;
    const tau = clamp(0.8 * Math.atan2(lg.gz - pz, lg.gy - py), -TILT, TILT) * (curl ? 0.3 : 1);
    const rz = lg.pz - lg.fz, ry = PADJ - lg.fy, ca = Math.cos(soleAngle - tau), sa = Math.sin(soleAngle - tau);
    const tz = pz - (rz * ca - ry * sa), ty = py - (rz * sa + ry * ca);
    const dz = tz - lg.gz, dy = ty - lg.gy, D = Math.hypot(dz, dy);
    let kap = 0;
    if (D < lg.Dmax) { let k = 0; while (k < KN && lg.D[k + 1] > D) k++; const d0 = lg.D[k], d1 = lg.D[Math.min(KN, k + 1)]; kap = KMAX * (k + (d0 > d1 ? (d0 - D) / (d0 - d1) : 0)) / KN; }
    const kk = Math.min(KN, kap / KMAX * KN), k0 = Math.floor(kk), phi = lerp(lg.Phi[k0], lg.Phi[Math.min(KN, k0 + 1)], kk - k0);
    const cpl = COUPLE[lg.front ? 0 : 1], ce = cpl[0], ck = cpl[1], A = pd.A;   // p5_smooth S2: no array destructuring (an iterator per call)
    A[0] = Math.atan2(dz, -dy) - phi; A[1] = ce * kap; A[2] = ck * kap;
    A[3] = soleAngle - (A[0] + A[1] + A[2]) - tau + (curl || 0);
    pd.ab = ab; pd.tp = tau;
  }

  // p5_smooth S2: updateB's per-pad loops as small functions (inline, a big mid-tier function boxed their numbers every frame);
  // QB carries this tick's values (fields, written in place)
  const QB = { v: 0, duty: 0, f: 0, sweep: 0, td: 0, sw: 1, sy: 0, cy: 1, slope: 0, sinSlope: 0, cosSlope: 1, sinPitch: 0, cosPitch: 1, turnBank: 0, dt: 0, wasIdle: false, kneelK: 0, hmax: Infinity, hmin: -Infinity, vn: 0, dv: 0, ph: 0, gi: 0, vg: 0, sc: 1, tc: 0, tj: 0 };
  /** pad i: planted / swinging / stepping this tick */
  function padFoot(i) {
    const p = root.position, T = G.world.terrain, dt = QB.dt, kneelK = QB.kneelK, wasIdle = QB.wasIdle, duty = QB.duty, sweep = QB.sweep, f = QB.f;
    const sy = QB.sy, cy = QB.cy, td = QB.td, sw = QB.sw, v = QB.v;
    const lg = R.legs[i], pd = pads[i], fr = lg.front ? 0 : 1;
    if (kneelK > 0.02) { pd.stance = true; pd.step = -1; pd.s = -1; return; }
    if (idle) {
      if (!wasIdle && !pd.stance) { pd.step = 0; pd.stepT = 0; pd.stepD = 0.32; pd.sx = pd.x; pd.sy = pd.y; pd.sz = pd.z; }   // a swing in flight lands under her
      pd.stance = true;
      restWorld(lg, p.x, p.z, yaw + wS * 0.3, _rw);
      if (pd.step < 0) {
        const dev = Math.hypot(pd.x - _rw.x, pd.z - _rw.z); let busy = false;
        for (let j = 0; j < 4; j++) if (j !== i && pads[j].step >= 0 && R.legs[j].front === lg.front) busy = true;
        if (dev > 0.16 * scale && !busy) { pd.step = 0; pd.stepT = 0; pd.stepD = 0.38; pd.sx = pd.x; pd.sy = pd.y; pd.sz = pd.z; }
      }
      if (pd.step >= 0) {
        pd.stepT += dt; const s = clamp01(pd.stepT / pd.stepD), e = s * s * (3 - 2 * s);
        if (pd.step === 0 && pd.stepD - pd.stepT <= dt + LOOK_PAD && visible) { pd.step = 1; contact('pad', PADF[i], Math.max(0, pd.stepD - pd.stepT)); }   // P7
        pd.x = lerp(pd.sx, _rw.x, e); pd.z = lerp(pd.sz, _rw.z, e); pd.y = T.heightAt(pd.x, pd.z) + Math.sin(Math.PI * s) * 0.07 * scale;
        pd.tx = _rw.x; pd.tz = _rw.z; pd.ty = _rw.y;
        pd.s = s;
        if (s >= 1) { pd.step = -1; pd.y = T.heightAt(pd.x, pd.z); pd.s = -1; }
      } else pd.s = -1;
      return;
    }
    pd.step = -1;
    const lp = ((phase - off[i]) % 1 + 1) % 1, st = lp < duty;
    if (st && !pd.stance) { pd.y = T.heightAt(pd.x, pd.z); }                 // touchdown: plant where the swing put it
    if (!st && pd.stance) { pd.sx = pd.x; pd.sy = pd.y; pd.sz = pd.z; }   // lift-off
    pd.stance = st;
    if (st) {
      // a planted pad dragged out of reach (an owner's sudden turn of speed) slides back to the edge of its sweep
      const lim = sweep * 0.75 + 0.35;
      const offset = ((pd.x - p.x) * sy + (pd.z - p.z) * cy) / scale - lg.pz;
      if (Math.abs(offset) > lim) {
        const correction = (Math.sign(offset) * lim - offset) * scale;
        pd.x += sy * correction; pd.z += cy * correction; pd.y = T.heightAt(pd.x, pd.z);
      }
    } else {
      const s = (lp - duty) / (1 - duty), tau = (1 - s) * (1 - duty) / Math.max(0.2, f);
      // land at the spot the body will carry over by then: rest spot + half the sweep ahead, at the predicted place and heading
      // predicted place on the arc she is turning on (speed vS, yaw rate wS): forward v·sin(ωτ)/ω, toward the turn v·(1 − cos ωτ)/ω
      const yp = yaw + wS * tau, c2 = Math.cos(yp), s2 = Math.sin(yp), wt = wS * tau, vv = vS * scale;
      const fw = Math.abs(wS) > 1e-3 ? vv * Math.sin(wt) / wS : vv * tau, sd = Math.abs(wS) > 1e-3 ? vv * (1 - Math.cos(wt)) / wS : 0;
      const ox = p.x + sy * fw + cy * sd, oz = p.z + cy * fw - sy * sd;
      const bx = lg.px * scale, bz = (lg.pz + td * sweep) * scale, tx = ox + bx * c2 + bz * s2, tz = oz - bx * s2 + bz * c2;
      const e = s * s * (3 - 2 * s), lift = (WALK.lift[fr] * gw[0] + PACE.lift[fr] * gw[1] + GALLOP.lift[fr] * gw[2]) / sw * scale * clamp01(v / 1.2);
      pd.x = lerp(pd.sx, tx, e); pd.z = lerp(pd.sz, tz, e); pd.tx = tx; pd.tz = tz; pd.ty = T.heightAt(tx, tz);
      // (late in the swing the line from lift-off to the landing spot hands over to the sand under the pad: on a slope it lands at LAND too)
      const ln = lerp(pd.sy, pd.ty, e);
      pd.y = (s > 0.5 ? lerp(ln, T.heightAt(pd.x, pd.z), smoothstep(0.5, LAND, s)) : ln) + Math.pow(Math.sin(Math.PI * Math.min(1, s / LAND)), 0.8) * lift;
      pd.s = s;
    }
    if (pd.stance) pd.s = -1;
  }
  /** pad i: how high the trunk may sit for it to reach (lowers QB.hmax) */
  function padReach(i) {
    const p = root.position, cy = QB.cy, sy = QB.sy, td = QB.td, sweep = QB.sweep;
    const lg = R.legs[i], pd = pads[i], s = pd.s;
    // a swinging pad counts where it is while it lifts (first half) and where it will land (second half), joining the limit gradually
    // (zero slope at the stance ends: no single-tick change)
    // (the landing spot is taken where it will be under the body at touchdown: rest spot + td · sweep ahead)
    const land = s >= 0.5 && pd.step < 0;
    const extra = s < 0 ? 0 : land ? 0.25 * (1 - smoothstep(0.5, 1, s)) : 0.15 * smoothstep(0, 0.5, s);
    const lx = land ? lg.px * scale : (pd.x - p.x) * cy - (pd.z - p.z) * sy, lz = land ? (lg.pz + td * sweep) * scale : (pd.x - p.x) * sy + (pd.z - p.z) * cy;   // pad in the heading frame (lx = body +x)
    // The girdle follows the trunk around its belly pivot. Project it into the heading frame before
    // testing the leg's reach; on a crest, treating it as level can put the downhill pad inside the dune.
    // A banked turn also raises the outer girdle and lowers the inner one about the belly.
    // The turn bank is at most 6 degrees, so its first-order vertical offset is sufficient.
    const height = lg.gy - S.roll + lg.x * QB.turnBank;
    const girdleY = S.roll + height * QB.cosPitch - (lg.gz + 0.15) * QB.sinPitch;
    const girdleZ = -0.15 + height * QB.sinPitch + (lg.gz + 0.15) * QB.cosPitch;
    const hz0 = lz / scale - girdleZ, tl = Math.min(TILT, 0.8 * Math.abs(Math.atan2(hz0, lg.gy))), Lp = lg.fy - PADJ;
    const hz = Math.max(0, Math.abs(hz0) - Lp * Math.sin(tl)), hx = lx / scale - lg.px;
    // Reserve part of the pad length for the heel-to-toe roll on an incline.
    const reach = lg.Dmax * 0.995 - 0.12 * Math.abs(QB.sinPitch);
    const h2 = reach * reach - hz * hz - (2 * (lg.px - lg.x) * hx + hx * hx);
    const need = Math.sqrt(Math.max(0, h2)) + PADJ + Lp * Math.cos(tl) - girdleY;
    // For the landing prediction above, the offset is relative to the future trunk. Evaluate that
    // same offset on the present terrain so a far downhill touchdown cannot sink today's supporting leg.
    const qy = land ? G.world.terrain.heightAt(p.x + cy * lx + sy * lz, p.z - sy * lx + cy * lz) : pd.y;
    const gyW = (qy - p.y) / scale;                                       // the pad's ground relative to the root
    QB.hmax = Math.min(QB.hmax, gyW + need + extra);
    // A second support can be close to maximum flexion while a trailing leg is stretched out.
    // Bound trunk descent by its shortest girdle-to-fetlock distance, in the pad's current pose.
    if (s < 0 || land) {
      const pastern = QB.slope - pd.tp, cs = Math.cos(pastern), sn = Math.sin(pastern);
      const rz = lg.pz - lg.fz, ry = PADJ - lg.fy;
      const fetlockZ = lz / scale - PADJ * QB.sinSlope - rz * cs + ry * sn;
      const fetlockY = PADJ * QB.cosSlope - rz * sn - ry * cs;
      const dz = fetlockZ - girdleZ, shortest = lg.D[KN];
      const h2min = shortest * shortest - dz * dz - (2 * (lg.px - lg.x) * hx + hx * hx);
      const minHeight = Math.sqrt(Math.max(0, h2min)) + fetlockY - girdleY;
      QB.hmin = Math.max(QB.hmin, gyW + minHeight - extra);
    }
  }
  /** P9: pad i back on the sand this frame (≤ PAD_ON after > PAD_UP), timed between this frame and the last: the last sounded touchdown's
   *  time becomes exact; a deferred one that got here undecided is decided on it */
  function padLand(i) {
    const pd = pads[i], h = pd.h = pd.y - G.world.terrain.heightAt(pd.x, pd.z), dt = QB.dt;
    if (h > PAD_UP) pd.up = true;
    else if (pd.up && h <= PAD_ON) {
      pd.up = false;
      if (body.ridden && G.actors?.player?.mounted === body) landedPads |= 1 << i;
      const tl = G.time.now - dt + dt * (pd.hp > h ? clamp01((pd.hp - PAD_ON) / (pd.hp - h)) : 1);
      if (i === kI && !kX) { kT = tl; kX = true; }
      // (deferred, or — a prediction that never saw it coming — a gait swing landing unannounced: decided on its touchdown)
      if (pd.dec !== 1 && !idle) { pd.dec = 1; padEmit(i, tl, tl - kT < PAD_CO); kX = true; }
    }
    pd.hp = h;
  }
  /** P9: pad i's touchdown sound (moving gait), once per swing: ok = it may sound (swinging, risen, undecided) — animal.js (G.p6.pads,
   *  updateB) predicts every such pad and calls the couplets in touchdown order. Without the chunk (it failed to load): P7's linear guess
   *  at LAND of the swing */
  function padSound(i) {
    const pd = pads[i], lp = ((phase - off[i]) % 1 + 1) % 1, duty = QB.duty;
    pd.ok = false;
    if (lp < duty) { pd.ann = false; pd.dec = 0; return; }
    if (pd.dec === 1 || !pd.up) return;                                // (a pad that barely leaves the sand as she sets off: no step)
    pd.ok = true;
    if (G.p6) return;
    const inS = (duty + (1 - duty) * LAND - lp) / QB.f;
    if (inS <= QB.dt + LOOK_PAD) { const tc = G.time.now + Math.max(0, inS); pd.dec = 1; padEmit(i, tc, tc - kT < PAD_CO); }
  }
  /** leg i: IK to its pad, the swing curl, the fold while she kneels → shader uniforms */
  function legPose(i) {
    const duty = QB.duty, sw = QB.sw, v = QB.v;
    const lg = R.legs[i], pd = pads[i], fr = lg.front ? 0 : 1;
    let curl = 0;
    if (!idle && !pd.stance) { const lp = ((phase - off[i]) % 1 + 1) % 1, s = (lp - duty) / (1 - duty); curl = Math.sin(Math.PI * s) * (WALK.curl[fr] * gw[0] + PACE.curl[fr] * gw[1] + GALLOP.curl[fr] * gw[2]) / sw * clamp01(v / 1.5); }
    if (pd.step >= 0) curl = -0.35 * Math.sin(Math.PI * clamp01(pd.stepT / pd.stepD));
    solve(i, curl);
    const fk = lg.front ? kneelF : kneelH;
    if (fk > 0.001) { const A = pd.A, F = foldA[i], e = fk * fk * (3 - 2 * fk); for (let k = 0; k < 4; k++) A[k] = lerp(A[k], F[k], e); pd.ab = lerp(pd.ab, 0, e); }
    if (lg.front && G.p6) G.p6.pin(R, i, pd.A, foldA, kneelF, pitchS, rig.matrix, S.roll);
    U.uLA.value[i].set(pd.A[0], pd.A[1], pd.A[2], pd.A[3]); U.uLB.value[i].x = pd.ab; U.uLB.value[i].z = pd.tp;
  }

  function updateB(dt) {
    const p = root.position, T = G.world.terrain;
    bodyMatrix();
    // ---- motion of the root this tick (owners move it): speed, yaw rate; a jump (teleport / respawn) resets the feet
    const mvx = p.x - px0, mvz = p.z - pz0, jump = fresh || mvx * mvx + mvz * mvz > 9;
    const vNow = dt > 0 && !jump ? Math.hypot(mvx, mvz) / dt / scale : 0, wNow = dt > 0 && !jump ? angleDelta(yaw0, yaw) / dt : 0;
    vS = jump ? 0 : damp(vS, vNow, 10, dt); wS = damp(wS, wNow, 8, dt); vG = jump ? 0 : damp(vG, vNow, 3, dt);
    px0 = p.x; pz0 = p.z; yaw0 = yaw;
    const v = squash > 0.02 ? 0 : vS;
    // ---- gait with hysteresis, blended 0.5 s on one phase
    const vg = squash > 0.02 ? 0 : vG;                                     // (the gait follows a slower speed: one jerky step of an owner does not switch it)
    if (gait === 0 && vg > W2P) gait = 1; else if (gait === 1 && vg < P2W) gait = 0;
    if (gait === 1 && vg > P2G) gait = 2; else if (gait === 2 && vg < G2P) gait = 1;
    for (let k = 0; k < 3; k++) gw[k] = damp(gw[k], k === gait ? 1 : 0, 6, dt);
    const sw = gw[0] + gw[1] + gw[2];
    let f = 0, duty = 0, td = 0;
    for (let k = 0; k < 3; k++) { const g = GT[k], w = gw[k] / sw; f += g.f(v) * w; duty += g.duty(v) * w; td += g.td * w; }
    for (let i = 0; i < 4; i++) off[i] = (GOFF[0][i] * gw[0] + GOFF[1][i] * gw[1] + GOFF[2][i] * gw[2]) / sw;
    const wasIdle = idle; idle = v < IDLE_V;
    if ((idle && !wasIdle) || squash > 0.02) cancelPads();
    if (!idle) phase = (phase + f * dt) % 1;
    tailT += (idle ? 1.9 + 0.8 * Math.sin(t * 0.37) : 4 * Math.PI * f) * dt;   // two swings a stride; a lazy swish standing
    const sweep = (v / Math.max(0.2, f)) * duty / scale;                  // stance sweep of a pad under the body (body metres)
    // ---- trunk pose (gait part): bob, pitch, roll toward the swinging side, sway toward the stance side
    const amt = idle ? 0 : clamp01(v / 0.8), TAU = Math.PI * 2, ph = phase;
    const bob = amt * (-gw[0] / sw * 0.035 * (0.5 + 0.5 * Math.cos(2 * TAU * (ph - 0.06))) - gw[1] / sw * 0.06 * (0.5 + 0.5 * Math.cos(2 * TAU * (ph - duty * 0.5))) - gw[2] / sw * 0.10 * (0.5 + 0.5 * Math.cos(TAU * (ph - 0.45))));
    // run low: the trunk sinks by what the legs need at the ends of the sweep (the walk keeps part of it as a vault instead)
    const xr = Math.max(0, 0.55 * sweep - 0.1), cr = 1.2 - Math.sqrt(Math.max(0, 1.44 - xr * xr));
    // (turning, the outer legs sweep farther: a little lower still)
    const crouch = amt * cr * (0.5 * gw[0] + gw[1] + gw[2]) / sw + Math.min(0.035, 0.02 * Math.abs(wS) * v);
    let roll = amt * (-(gw[0] / sw) * 0.038 * Math.cos(TAU * (ph - 0.875)) - (gw[1] / sw) * 0.068 * Math.cos(TAU * (ph - 0.7)) - (gw[2] / sw) * 0.015 * Math.cos(TAU * ph));
    // (a small shift toward the stance side: most of the roll still shows at the saddle — the pace's side-to-side rocking)
    const sway = amt * ((gw[0] / sw) * -0.01 * Math.cos(TAU * (ph - 0.875)) + (gw[1] / sw) * -0.015 * Math.cos(TAU * (ph - 0.7)));
    let pitch = amt * ((gw[0] / sw) * 0.026 * Math.sin(2 * TAU * ph) + (gw[1] / sw) * 0.017 * Math.sin(2 * TAU * (ph - 0.1)) + (gw[2] / sw) * 0.087 * Math.cos(TAU * (ph - 0.5)));
    QB.turnBank = -clamp(0.035 * v * wS, -0.105, 0.105);
    roll += QB.turnBank + shake;                 // lean into the turn (≤ 6°)
    // One loaded side per stride. Ignore turning in place, teleports and the settling spring after a stop.
    const dir = !idle && !jump && vNow > 0.25 ? Math.sign(roll - trunkRoll) : 0;
    if (dir && rollDir === -dir) {
      if (dir < 0 && body.ridden) contact('saddleRoll', null, 0);
      if (dir > 0 && !hero && body.id === 'wadha') contact('bellSwing', null, 0);
    }
    rollDir = dir; trunkRoll = roll;
    // ---- slope: ground under the front and the hind legs
    const sy = Math.sin(yaw), cy = Math.cos(yaw), lf = R.Lfh * scale * 0.5;
    const hF = T.heightAt(p.x + sy * (lf + 0.3), p.z + cy * (lf + 0.3)), hH = T.heightAt(p.x - sy * (lf + 0.2), p.z - cy * (lf + 0.2));
    const slope = Math.atan2(hF - hH, R.Lfh * scale + 0.5);
    QB.slope = slope; QB.sinSlope = Math.sin(slope); QB.cosSlope = Math.cos(slope);
    // ---- kneel / rise: front and hind fold progress (0 standing … 1 couched) → drops and pitch
    const dF = kneelF * 0.93, dH = kneelH * 1.02;
    pitch += Math.atan2(dF - dH, R.Lfh) * 1.0;                            // nose down while only the front is down
    const baseY = (hF + hH) / 2 - p.y - (dF + dH) / 2 * scale;
    // ---- feet: planted / swinging / stepping; then the trunk height that every planted pad reaches
    if (jump) {
      for (let i = 0; i < 4; i++) { restWorld(R.legs[i], p.x, p.z, yaw, _rw); const pd = pads[i]; pd.x = _rw.x; pd.y = _rw.y; pd.z = _rw.z; pd.stance = true; pd.step = -1; pd.up = false; pd.dec = 0; }
      trunkY = baseY; fresh = false;
    }
    const kneelK = Math.max(kneelF, kneelH);
    QB.v = v; QB.duty = duty; QB.f = f; QB.sweep = sweep; QB.td = td; QB.sw = sw; QB.sy = sy; QB.cy = cy; QB.dt = dt; QB.wasIdle = wasIdle; QB.kneelK = kneelK;
    QB.vn = vNow; QB.dv = dt > 0 ? clamp((v - vLast) / dt, -20, 20) : 0; vLast = v;   // (P9: G.p6.pads — the root's speed and its trend,
    QB.ph = phase; QB.gi = gait; QB.vg = vG; QB.sc = scale;                          //  the phase, gait, gait speed and scale)
    for (let i = 0; i < 4; i++) padFoot(i);
    // P7-TIMING: each pad's touchdown sound, announced up to LOOK_PAD (+ the frame) ahead, once per swing. P9: the touchdown is the frame the
    // pad is seen back on the sand (its height, padLand), predicted on the solver's own equations (G.p6.pads), and the couplet merge is decided
    // here on those heights (padSound) — motion.js merged on announced times, which missed the pads' landing by −40…+10 ms in the gait blends,
    // so two pads 67–90 ms apart were merged / not merged against what the pads showed (check_sync A9)
    // (P9 verify: in touchdown order, not pad order — at 30 fps a pace's front pad and the hind that lands 25 ms before it were called on
    //  one frame, front first: the hind merged, the front sounded 25 ms late)
    for (let i = 0; i < 4; i++) padLand(i);
    if (!idle && kneelK <= 0.02 && f > 1e-3) { for (let i = 0; i < 4; i++) padSound(i); if (G.p6) G.p6.pads(QB, R.legs, pads, gw, kT, G.time.now, padEmit); }
    // trunk height: the gait's nominal height, lowered where a planted (or landing / lifting) pad would be out of reach
    pitchS = dampAngle(pitchS, -slope + pitch, 10, dt);
    QB.sinPitch = Math.sin(pitchS); QB.cosPitch = Math.cos(pitchS); QB.hmax = Infinity; QB.hmin = -Infinity;
    for (let i = 0; i < 4; i++) padReach(i);
    const restH = baseY / scale + bob - crouch;
    const want = kneelK > 0.02 ? restH : Math.max(QB.hmin, Math.min(restH, QB.hmax));
    trunkY = jump ? want : Math.min(damp(trunkY, want, 30, dt), want + 0.012);   // (never more than 1.2 cm above what the planted pads reach)
    if (kneelK <= 0.02) trunkY = Math.max(QB.hmin - 0.01, trunkY);
    // ---- trunk transform: pitch and roll about the belly, height, sway
    _e.set(pitchS, 0, roll, 'XZY'); rig.quaternion.setFromEuler(_e);
    _c.set(0, S.roll, -0.15); _p.copy(_c).applyQuaternion(rig.quaternion);
    rig.position.set(_c.x - _p.x + sway, _c.y - _p.y + trunkY + hop, _c.z - _p.z);
    // rider's seat: half the roll back, lean back against the kneel / rise pitch
    saddle.rotation.set(-(pitchS + slope) * 0.6 * kneelK, 0, -roll * 0.5);
    bodyMatrix();
    // ---- legs: IK for every pad, blended into the fold while she kneels
    for (let i = 0; i < 4; i++) legPose(i);
    // Sound is scheduled ahead. Leave each print when its pad actually lands, using this frame's solved pose.
    if (landedPads) {
      for (let i = 0; i < 4; i++) {
        if (!(landedPads & (1 << i))) continue;
        const lg = R.legs[i], pd = pads[i];
        legFK(lg, pd.A, pd.ab, lg.px, 0, lg.pz, _v, pd.tp).applyMatrix4(bodyM);
        padPrint.foot = PADF[i]; padPrint.x = _v.x; padPrint.z = _v.z; padPrint.yaw = yaw;
        G.events.emit('player:pad-down', padPrint);
      }
      landedPads = 0;
    }
    U.uQPhase.value = phase; U.uQGait.value.w = amt; U.uQTail.value = tailT;
    // neck: nod twice a stride at the walk, level at the pace, pumping at the gallop; head low in the first kneel stage
    headPitch = damp(headPitch, headPitchT + (kneelF > kneelH ? 0.5 * kneelF * (1 - kneelH) : 0), 4, dt);
    let hy = 0;
    if (lookTarget) { const q = pointOf(lookTarget); hy = clamp(angleDelta(yaw, yawOf(q.x - p.x, q.z - p.z)), -1.1, 1.1) * 0.85; }
    hy += clamp(wS * 0.5, -0.43, 0.43);                                     // the neck leads the turn
    headYaw = damp(headYaw, hy, 4, dt);
    const nod = amt * ((gw[0] / sw) * 0.06 * Math.cos(2 * TAU * (ph - 0.25)) + (gw[2] / sw) * 0.18 * Math.sin(TAU * (ph - 0.3)) - (gw[1] / sw) * 0.1);
    U.uQHead.value.set(headPitch + (S.headRest || 0) + nod + Math.sin(t * 0.9) * 0.015, headYaw);
  }

  const body = {
    root, saddle, head, spec: S, modelId,
    get pos() { return root.position; },
    get yaw() { return yaw; }, set yaw(v) { yaw = v; root.rotation.y = v; },
    get gait() { if (B) return idle ? 'idle' : ['walk', 'pace', 'gallop'][gait]; return speedCur < 0.25 ? 'idle' : speedCur > S.walk * 1.3 ? 'run' : 'walk'; },
    get kneeling() { return squash > 0.5; },
    get speed() { return speedCur; },
    /** animal.js (the skinned hero reads the solver) and tools/check_quad.cjs: the measured rig, leg angles per pad {A[4], ab, tp},
     *  the uniforms (uQHead pitch / yaw, uQTail, uQPhase, uQGait.w), kneel progress, trunk roll, the rig group */
    R, pads, padOff: off, rigU: U, rig, get kneelK() { return Math.max(kneelF, kneelH); }, get trunkRoll() { return trunkRoll; },
    place(x, z, y2) { root.position.set(x, G.world.terrain.heightAt(x, z), z); if (y2 !== undefined) { yaw = y2; root.rotation.y = y2; yawTarget = null; } },
    face(y2, rate = 6) { yawTarget = y2; yawRate = rate; },
    setSpeed(v) { speed = Math.max(0, v || 0); },
    setScale(s) { scale = s; root.scale.setScalar(s); saddle.scale.setScalar(1 / s); if (blob) blob.r = S.blob * s; },
    setTint(hex) { if (mat) mat.color.set(hex === null || hex === undefined ? 0xffffff : hex); },
    setVisible(b) { visible = !!b; root.visible = visible; if (visible) fresh = true; },
    freeze(b) { frozen = !!b; },
    lookAt(target) { lookTarget = target || null; },
    /** seconds per stride of the current gait (rig B) */
    stridePeriod() { if (!B) return 0.8; const v = Math.max(vS, 0.5); let f = 0, s = 0; for (let k = 0; k < 3; k++) { f += GT[k].f(v) * gw[k]; s += gw[k]; } return s / f; },
    /** world positions of the four pad soles (rig B; the shader's maths) → out[i] {x,y,z,stance}; legacy rig: null */
    feet(out) {
      if (!R) return null;
      bodyMatrix();
      for (let i = 0; i < 4; i++) {
        const lg = R.legs[i], pd = pads[i], o = out[i] || (out[i] = { x: 0, y: 0, z: 0, stance: false });
        legFK(lg, pd.A, pd.ab, lg.px, 0.0, lg.pz, _v, pd.tp).applyMatrix4(bodyM);
        o.x = _v.x; o.y = _v.y; o.z = _v.z; o.stance = pd.stance && pd.step < 0 && !idle;
      }
      return out;
    },
    pose(name, o = {}) {
      const d = o.duration;
      if (B && (name === 'kneel' || name === 'rise')) {
        // kneel ≈ 2.4 s: front folds first (onto the carpi, nose down), then the hind, then she settles; rise ≈ 2.0 s: rump first
        const f0 = kneelF, h0 = kneelH, tok = kneelP = {};
        const kn = name === 'kneel', dur = d === undefined ? (kn ? 2.4 : 2.0) : d, MKS = kn ? KNEEL_MK : RISE_MK;
        let mi = G.state.fastText || !visible ? MKS.length : 0;               // P7: its contacts, each announced up to 0.25 s ahead
        return tweenTo(dur, (k, kl = 1) => {
          if (kneelP !== tok) return;
          while (mi < MKS.length) { const tl = unEase(MKS[mi][0]); if ((tl - kl) * dur > 0.25) break; contact(MKS[mi][1], MKS[mi][2], Math.max(0, (tl - kl) * dur)); mi++; }
          if (kn) { kneelF = lerp(f0, 1, 0.8 * smoothstep(0, 0.375, k) + 0.2 * smoothstep(0.75, 1, k)); kneelH = lerp(h0, 1, smoothstep(0.375, 0.75, k)); }
          else { kneelH = lerp(h0, 0, smoothstep(0, 0.4, k)); kneelF = lerp(f0, 0, 0.2 * smoothstep(0, 0.4, k) + 0.8 * smoothstep(0.4, 0.8, k)); }
          squash = Math.max(kneelF, kneelH);
        });
      }
      switch (name) {
        case 'kneel': { const s0 = squash; return tweenTo(d === undefined ? 1.6 : d, k => { squash = lerp(s0, 1, k); tilt = Math.sin(Math.PI * k) * 0.16; }); }
        case 'rise': { const s0 = squash; return tweenTo(d === undefined ? 1.8 : d, k => { squash = lerp(s0, 0, k); tilt = -Math.sin(Math.PI * k) * 0.14; }); }
        case 'crouch': case 'cower': case 'hit': { const s0 = squash; headPitchT = 0.35; return tweenTo(d === undefined ? 0.5 : d, k => { squash = lerp(s0, name === 'crouch' ? 0.55 : 0.75, k); }); }
        case 'lunge': { const s0 = squash; headPitchT = -0.1; return tweenTo(d === undefined ? 0.55 : d, k => { squash = lerp(s0, 0, Math.min(1, k * 4)); stretch = Math.sin(Math.PI * k) * 0.85; hop = Math.sin(Math.PI * k) * 0.55; }); }
        case 'shake': return tweenTo(d === undefined ? 0.9 : d, k => { shake = Math.sin(k * 38) * (1 - k) * 0.07; });
        case 'snarl': case 'bite': headPitchT = 0.3; return tweenTo(d === undefined ? 0.4 : d, k => { shake = Math.sin(k * 50) * 0.02 * (1 - k); });
        case 'howl': headPitchT = -0.95; return tweenTo(d === undefined ? 1.2 : d, () => {});
        case 'raiseHead': headPitchT = -0.28; return tweenTo(d === undefined ? 0.7 : d, () => {});
        case 'lowerHead': headPitchT = 0.95; return tweenTo(d === undefined ? 1.0 : d, () => {});
        default: { const s0 = squash; headPitchT = 0; if (B) { kneelP = null; const f0 = kneelF, h0 = kneelH; return tweenTo(d === undefined ? 0.5 : d, k => { kneelF = lerp(f0, 0, k); kneelH = lerp(h0, 0, k); squash = Math.max(kneelF, kneelH); stretch = 0; hop = 0; }); } return tweenTo(d === undefined ? 0.5 : d, k => { squash = lerp(s0, 0, k); stretch = 0; hop = 0; }); }
      }
    },
    update(dt) {
      const p = root.position;
      p.y = G.world.terrain.heightAt(p.x, p.z);
      if (yawTarget !== null) { yaw = dampAngle(yaw, yawTarget, yawRate, dt); root.rotation.y = yaw; if (Math.abs(angleDelta(yaw, yawTarget)) < 0.002) yawTarget = null; }
      else yaw = root.rotation.y;
      if (frozen || !visible) return;
      t += dt;
      // P6 phase 0 (study §3.6 item 6): a crouched / cowering / circling wolf keeps stepping — only rig B's kneel stops the legs
      speedCur = damp(speedCur, B && squash > 0.3 ? 0 : speed, 5, dt);
      if (B) { if (R) updateB(dt); return; }                              // (no model: the box stand-in just slides)
      const amt = clamp01(speedCur / 0.5), runK = clamp01((speedCur - S.walk * 1.15) / (S.run - S.walk * 1.15));
      const A = lerp(S.A[0], S.A[1], runK), duty = lerp(0.6, 0.45, runK);
      // (crouched, the legs are shorter: shorter, quicker creeping steps)
      const Lc = L * (1 - 0.45 * clamp01(squash));
      const dph = dt * (speedCur / scale) * duty / (2 * Lc * Math.sin(A));
      phase = (phase + dph) % 1;
      tailT += amt < 0.05 ? (2.6 + Math.sin(t * 0.5)) * dt : 4 * Math.PI * dph;
      const g = U.uQGait.value; g.x = A; g.y = lerp(S.flex[0], S.flex[1], runK); g.z = duty; g.w = amt;
      const o = U.uQOff.value, o0 = S.off[0], o1 = S.off[1]; o.set(lerp(o0[0], o1[0], runK), lerp(o0[1], o1[1], runK), lerp(o0[2], o1[2], runK), lerp(o0[3], o1[3], runK));
      U.uQPhase.value = phase; U.uQSquash.value = squash; U.uQStretch.value = stretch; U.uQTail.value = tailT;
      // the supporting leg pair decides how far the body sinks; in a flight phase (no pair down) it holds its height (no pop)
      let drop = 1;
      for (let i = 0; i < 2; i++) { const ph = (phase + i * 0.5) % 1; if (ph < duty) { const a = lerp(A, -A, ph / duty); drop = Math.min(drop, 1 - Math.cos(a)); } }
      if (drop === 1) drop = lastDrop; lastDrop = drop;
      rig.position.y = -L * drop * amt - S.drop * squash + hop + Math.sin(t * 1.4) * 0.006;
      rig.position.x = S.sway ? Math.cos((phase - 0.3) * Math.PI * 2) * S.sway * amt * (1 - 0.5 * runK) : 0;
      rig.rotation.z = Math.sin(phase * Math.PI * 2) * (S.rollPace || S.roll) * amt + shake;
      rig.rotation.x = tilt + Math.sin(phase * Math.PI * 4) * 0.012 * amt;
      headPitch = damp(headPitch, headPitchT, 4, dt);
      let hy = 0;
      if (lookTarget) { const q = pointOf(lookTarget); hy = clamp(angleDelta(yaw, yawOf(q.x - p.x, q.z - p.z)), -1.1, 1.1) * 0.85; }
      headYaw = damp(headYaw, hy, 4, dt);
      U.uQHead.value.set(headPitch + (S.headRest || 0) + Math.sin(phase * Math.PI * 4 + 0.7) * 0.07 * amt + Math.sin(t * 0.9) * 0.015, headYaw);
    },
    dispose(keepMaterial = false) { if (lodReg) lodReg.remove(); if (blob) blob.remove(); G.scene.remove(root); if (mat && !keepMaterial) mat.dispose(); },   // keepMaterial: prewarm.js
  };
  CT.actor = body; CX.actor = body;
  body.place(0, 0, 0);
  return body;
}
