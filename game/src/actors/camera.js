/**
 * Third-person camera rig (`G.actors.cam`): orbit follow with a terrain/prop-aware spring arm, soft lock over the shoulder,
 * sky mode + magnet, frame(), cinematic shots, shake, FOV control — and the dialogue camera (P1-01).
 * `cam.yaw` is the heading the camera LOOKS along (movement is camera-relative). pitch > 0 = camera above looking down.
 * Contract: ARCHITECTURE §5 camera.js, SPEC people/camera.js.
 *
 * Dialogue camera: while a d.talk block is open (dialogue:open/line/close), each line whose speaker stands in the scene is filmed
 * with an over-the-shoulder / two-shot / single that shows the speaker's face. Shots come from a small solver (candidates around
 * the pair, each tested against terrain, props, tree canopies, people and camels); a speaker who talks again keeps the shot, the
 * narrator keeps the current shot, Dhari's lines get the reverse over his listener's shoulder. Any authored cinematic (cine/cut),
 * sky mode or soft lock owns the camera instead. Closing the dialogue blends back to the follow rig at its old heading.
 * Extras for chapters: faceShot(actor, o) (a clear close shot of a face), pullShot(at, o) (the hero working at a prop, side on).
 */
import * as THREE from 'three';
import { clamp, damp, dampAngle, DEG, lerp, pointOf, easeInOut, angleDelta, turnToward, yawOf, smoothstep } from '../core/math.js';
import { ab } from './ab.js';
import { SPEEDS } from './player.js';

const _t = new THREE.Vector3(), _p = new THREE.Vector3(), _l = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const _e = new THREE.Vector3(), _f = new THREE.Vector3(), _pp = new THREE.Vector3(), _c = new THREE.Vector3(), _k = new THREE.Vector3();
const _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);
const NONE = [];
/** p5_smooth S2: the spring arm's inputs / outputs between lateUpdate and its loops (fields only: written in place every frame) */
const AR = { want: 0, dx: 0, dy: 0, dz: 0, rx: 0, rz: 0, sh: 0, allowed: 0, swing: false };
const TOUT = new Float64Array(1);   // p5_smooth S2: segBox's exit t (a typed slot: a module `let` double was a new heap number per write)
/**
 * Segment P(t) = (fx,fy,fz) + (vx,vy,vz)·t, t ∈ [0,tmax], against a prop's oriented box (props.camBlockers entry) grown by m.
 * Returns the entry t (0 when the start is already inside) or -1 when it misses; the exit t is left in TOUT[0].
 */
function segBox(b, m, fx, fy, fz, vx, vy, vz, tmax) {
  const dx = fx - b.x, dz = fz - b.z;
  const ou = dx * b.c - dz * b.s, ov = dx * b.s + dz * b.c, du = vx * b.c - vz * b.s, dv = vx * b.s + vz * b.c;
  let t0 = 0, t1 = tmax;
  for (let k = 0; k < 3; k++) {
    const o = k === 0 ? ou : k === 1 ? fy : ov, d = k === 0 ? du : k === 1 ? vy : dv;
    const lo = k === 0 ? -b.hx - m : k === 1 ? b.y0 - m : -b.hz - m, hi = k === 0 ? b.hx + m : k === 1 ? b.y1 + m : b.hz + m;
    if (d > -1e-9 && d < 1e-9) { if (o < lo || o > hi) return -1; continue; }
    let ta = (lo - o) / d, tb = (hi - o) / d; if (ta > tb) { const q = ta; ta = tb; tb = q; }
    if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
    if (t0 > t1) return -1;
  }
  TOUT[0] = t1; return t0;
}

function vecOf(v, out) {
  if (typeof v === 'function') v = v();
  if (!v) return out.set(0, 0, 0);
  if (v.isObject3D) return v.getWorldPosition(out);
  if (v.root && v.root.isObject3D) return v.root.getWorldPosition(out);
  if (Array.isArray(v)) return out.set(v[0], v[1], v[2]);
  return out.set(v.x || 0, v.y || 0, v.z || 0);
}

/** squared distance between segments p1→q1 and p2→q2 (closest points) */
function segSeg2(ax, ay, az, bx, by, bz, cx, cy, cz, ex, ey, ez) {
  const d1x = bx - ax, d1y = by - ay, d1z = bz - az, d2x = ex - cx, d2y = ey - cy, d2z = ez - cz, rx = ax - cx, ry = ay - cy, rz = az - cz;
  const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx + d2y * ry + d2z * rz;
  let s, t;
  if (a < 1e-9 && e < 1e-9) { s = 0; t = 0; }
  else if (a < 1e-9) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e < 1e-9) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
      s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const qx = rx + d1x * s - d2x * t, qy = ry + d1y * s - d2y * t, qz = rz + d1z * s - d2z * t;
  return qx * qx + qy * qy + qz * qz;
}

/** world position of a humanoid's head bone (its 'head' socket), or 90 % of its height for stand-ins */
function headPos(actor, out) {
  const s = actor && actor.socket ? actor.socket('head') : null;
  if (s && s.parent && s.parent.isBone) return s.getWorldPosition(out);
  actor.root.getWorldPosition(out); out.y += (actor.height || 1.75) * 0.9; return out;
}
/** horizontal facing of a humanoid's head (the head socket's +Z follows the head), else its body yaw */
function faceDir(actor, out) {
  const s = actor && actor.socket ? actor.socket('head') : null;
  if (s && s.parent && s.parent.isBone) { s.getWorldDirection(out); out.y = 0; const l = Math.hypot(out.x, out.z); if (l > 0.3) return out.multiplyScalar(1 / l); }
  const y = actor.yaw !== undefined ? actor.yaw : actor.root.rotation.y; return out.set(Math.sin(y), 0, Math.cos(y));
}
const shown = o => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };

// dialogue lines that carry the story: a closer, slower framing (block id : line index; the text lives in story.ar.js)
const CLOSE = new Set(['c1_mud.eyes:2', 'c2_wall.fuhaid:4', 'c2_storm.found:0', 'c2_dusk.back:0', 'c2_dusk.sip:0',
  'c2_ration.self:2', 'c2_ration.child:3', 'c2_ration.elder:4', 'c3_alpha.win:4']);
const HEAD_M = 0.23;                       // chin → crown, the size the shot solver frames
const ORBITS = [0, 0.26, 0.44, 0.62, 0.8];  // soft-lock orbits tried around the hero (rad, each side)
const EYE = 0.07;                          // eyes above the head bone

export function createCam(G) {
  const cam = G.camera;
  let target = null, mode = 'follow', yaw = 0, pitch = 12 * DEG, dist = 4.2, distOverride = null, arm = 4.2, idle = 0, sky = false;
  let shakeAmp = 0, shakeT = 0, shakeDur = 0;
  let fovBase = 55, fovTarget = null, fovRate = 4, fovCur = 55;
  // soft lock / frame / magnet / cine hold / release blend
  let lock = null, lockK = 0, shoulder = 0.6, nudgeY = 0, nudgeP = 0, lockOrb = 0, lockOrbT = 0, lockChk = 0;
  let fr = null, mDir = null, mCone = 0;
  let hold = null, skipAll = false, bDur = 0, bT = 0, cineGen = 0, swingK = 0;
  const focus = new THREE.Vector3(), bP = new THREE.Vector3(), bQ = new THREE.Quaternion();
  // p4_move M1-01: the movement basis (cam.moveYaw) — `yaw` minus the automatic turns made while the stick stays held; manual look
  // goes into it at once. Off (= yaw) on the camel, in a soft lock (combat, الثبات), frame(), sky mode, cinematics and dialogue.
  let basis = 0, latched = false, calm = 0, heroYaw0 = 0, ptx = 0, ptz = 0, ptOk = false;
  const sets = () => (G.save && G.save.settings) || {};
  if (G.save && G.save.settings && G.save.settings.camFollow === undefined) G.save.settings.camFollow = true;   // «الكاميرا تتبع الحركة»
  const unlatch = () => { basis = yaw; latched = false; };
  // p4_move M1-07 speed camera: riding arm 7.5 m at the walk → ≈ 5.0 m at the pace → ≈ 5.5 m / FOV 60° at the gallop; on foot the
  // arm stays and the FOV opens 55 → 59° above 3.5 m/s (in 0.5 s, out 0.8 s); the focus lags at λ 9 while the hero speeds up (else
  // 18). «تقليل الحركة» (settings.reduceMotion) keeps the FOV still. A/B ?ab=speedcam:off = the fixed camera of phase 0.
  // Chapter overrides (setDistance / setFov), soft lock, sky and the dialogue camera still win.
  let spArm = 7.5, spFov = 55, spV0 = 0;
  if (G.save && G.save.settings && G.save.settings.reduceMotion === undefined) G.save.settings.reduceMotion = false;
  function speedCam(pl0, mounted, dt) {
    const on = ab('speedcam', G) === 'on';
    let armT = 7.5, fovT = 55;
    if (on && mounted) {
      const v = pl0.speed, W = SPEEDS.CAMEL_WALK, Pc = SPEEDS.CAMEL_PACE, Gc = SPEEDS.CAMEL_GALLOP;
      armT = v <= W ? 7.5 : v <= Pc ? lerp(7.5, 5.0, (v - W) / (Pc - W)) : lerp(5.0, 5.5, clamp((v - Pc) / (Gc - Pc), 0, 1));
      fovT = 55 + 5 * clamp((v - Pc) / (Gc - Pc), 0, 1);
    } else if (on) fovT = 55 + 4 * smoothstep(3.5, 5.5, pl0.groundSpeed || 0);
    if (sets().reduceMotion) fovT = 55;
    spArm = damp(spArm, armT, 1.6, dt);
    spFov = damp(spFov, fovT, fovT > spFov ? 2 : 1.25, dt);
    const v = pl0.speed, acc = on && v > spV0 + 1.2 * dt; spV0 = v;    // speeding up faster than 1.2 m/s²
    return acc ? 9 : 18;                                                    // focus approach (1/s)
  }
  /** M1-09: turn `cur` toward `to` at min(cap, k·err) — exact over dt (the exponential part decays as e^(−k·dt)) */
  function follow(cur, to, cap, k, dt) {
    const err = angleDelta(cur, to), e = Math.abs(err), knee = cap / k; let ne;
    if (e > knee) { ne = e - cap * dt; if (ne < knee) ne = knee * Math.exp(-k * (dt - (e - knee) / cap)); } else ne = e * Math.exp(-k * dt);
    return to - Math.sign(err) * ne;
  }
  /** T10: focus that follows a target moving from p0 to p1 this step, λ — the exact solution for a constant-velocity target (lag v/λ at any rate) */
  function track(f0, p0, p1, lambda, dt) {
    if (dt <= 0) return f0;
    const a = Math.exp(-lambda * dt), d = p1 - p0;
    if (Math.abs(d) > 4) return p1 + (f0 - p1) * a;                  // a teleport: plain approach
    const v = d / dt; return p1 - v / lambda + (f0 - p0 + v / lambda) * a;
  }

  const setFovNow = f => { cam.fov = fovCur = f; cam.updateProjectionMatrix(); };
  G.events.on('resize', e => { fovBase = e.portrait ? 72 : 55; if (!fovTarget && mode !== 'cine') setFovNow(fovBase); });
  const T = () => G.world.terrain;

  // ------------------------------------------------------------------------------------------ occlusion (shots, lock)
  /** capsules of the people and camels in the scene (rebuilt per solve / check; pooled) */
  const caps = []; let capN = 0;
  function cap(ax, ay, az, bx, by, bz, r, owner) {
    const c = caps[capN] || (caps[capN] = { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, r: 0, owner: null });
    c.ax = ax; c.ay = ay; c.az = az; c.bx = bx; c.by = by; c.bz = bz; c.r = r; c.owner = owner; capN++;
  }
  function capHuman(a, r = 0.2) { if (!a || !a.root || !shown(a.root)) return; headPos(a, _k); a.root.getWorldPosition(_c); cap(_c.x, _c.y + 0.25, _c.z, _k.x, _k.y + 0.12, _k.z, r, a); }
  function gatherCaps(fight) {
    capN = 0;
    const pl = G.actors.player, people = G.actors.npcs && G.actors.npcs.all ? G.actors.npcs.all : NONE, human = capHuman;
    if (pl && pl.actor) human(pl.actor);
    for (let i = 0; i < people.length; i++) human(people[i].actor);
    // Only the melee orbit uses raiders. Its smoothed LOCK follows fight.focus;
    // that subject must not obstruct its own sight line.
    const raiders = fight ? G.actors.raiders.all : NONE;
    for (let i = 0; i < raiders.length; i++) {
      const foe = raiders[i]; if (!foe.out && foe !== fight.focus) human(foe.actor, 0.35);
    }
    const camels = G.actors.camels && G.actors.camels.all ? G.actors.camels.all : NONE;
    for (let i = 0; i < camels.length; i++) {
      const c = camels[i]; if (!c.root || !shown(c.root)) continue;
      const s = c.root.scale.x || 1, y = c.yaw !== undefined ? c.yaw : c.root.rotation.y, fx = Math.sin(y), fz = Math.cos(y);
      if (c.saddle) c.saddle.getWorldPosition(_c); else { c.root.getWorldPosition(_c); _c.y += 2.1 * s; }
      const by = _c.y - 0.55 * s, px = c.pos.x, pz = c.pos.z;
      cap(px - fx * 0.9 * s, by, pz - fz * 0.9 * s, px + fx * 0.55 * s, by, pz + fz * 0.55 * s, 0.55 * s, c);
      if (c.head) {
        // p4_move M1-04: rig B's neck rises almost straight from the chest to the poll, the head reaches forward from there (held
        // high, couched too: ≈ 1.6 m, a standing speaker's head height) — one straight chest→head capsule missed the upper neck
        // (P1-01 c1_mud.green: hit 0.46 m behind the head point at its height); two segments, chest → poll → head
        c.head.getWorldPosition(_k);
        const qx = _k.x - fx * 0.46 * s, qz = _k.z - fz * 0.46 * s;
        cap(px + fx * 0.6 * s, by + 0.15 * s, pz + fz * 0.6 * s, qx, _k.y, qz, 0.22 * s, c);
        cap(qx, _k.y, qz, _k.x, _k.y, _k.z, 0.2 * s, c);
      }
    }
  }
  /**
   * How badly the straight line a → b is blocked: 0 clear · 1 only a tree canopy (it fades) · 9 terrain, a prop, a person or a camel.
   * `ign1`/`ign2` = owners to skip (the subject itself). Uses the capsules from the last gatherCaps().
   */
  function lineCost(ax, ay, az, bx, by, bz, ign1, ign2) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz); if (L < 0.05) return 0;
    const Tr = T(), n = Math.ceil(L / 0.45);
    for (let i = 1; i < n; i++) { const t = i / n; if (ay + dy * t < Tr.heightAt(ax + dx * t, az + dz * t) - 0.03) return 9; }
    const tail = 1 - 0.12 / L; let soft = 0;
    const BLK = G.world.props.camBlockers || NONE;
    for (let i = 0; i < BLK.length; i++) {
      const b = BLK[i], t = segBox(b, 0.02, ax, ay, az, dx, dy, dz, 1);
      if (t >= 0 && t < tail) { if (b.soft) soft = 1; else return 9; }
    }
    const cols = G.world.props.colliders || NONE;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i]; if (c.nc) continue;
      // vertical cylinder up to 2.6 m over its ground: closest approach in plan, height there
      const ex = c.x - ax, ez = c.z - az, hl = dx * dx + dz * dz; if (hl < 1e-6) continue;
      const u = clamp((ex * dx + ez * dz) / hl, 0, 1); if (u > tail) continue;
      const qx = ax + dx * u - c.x, qz = az + dz * u - c.z;
      if (qx * qx + qz * qz < c.r * c.r) {
        const hy = ay + dy * u - Tr.heightAt(c.x, c.z), H = colH(c);
        if (hy < H) return 9;
        if (H < 1 && hy < 1.5) soft = 1;                     // through a campfire's flames: allowed, but dear (a clear angle wins)
      }
    }
    for (let i = 0; i < capN; i++) {
      const c = caps[i]; if (c.owner === ign1 || c.owner === ign2) continue;
      if (segSeg2(ax, ay, az, ax + dx * tail, ay + dy * tail, az + dz * tail, c.ax, c.ay, c.az, c.bx, c.by, c.bz) < c.r * c.r) return 9;
    }
    return soft;
  }
  /** how high a collider blocks a sight line: a campfire is a low ring of stones (its flames do not hide a face), the rest stand tall */
  function colH(c) {
    const F = G.world.props.fires || NONE;
    for (let i = 0; i < F.length; i++) { const p = F[i].position; if (p && Math.abs(p.x - c.x) < 0.3 && Math.abs(p.z - c.z) < 0.3) return 0.5; }
    return 2.6;
  }
  /** a lens position that is inside nothing solid (prop boxes, canopies, colliders, people, camels) */
  function lensFree(x, y, z) {
    if (y < T().heightAt(x, z) + 0.35) return false;
    const BLK = G.world.props.camBlockers || NONE;
    for (let i = 0; i < BLK.length; i++) if (!BLK[i].soft && segBox(BLK[i], 0.3, x, y, z, 0, 0, 0, 0) >= 0) return false;   // (inside a canopy: it fades)
    const cols = G.world.props.colliders || NONE;
    for (let i = 0; i < cols.length; i++) { const c = cols[i], ex = x - c.x, ez = z - c.z, r = c.r + 0.3; if (ex * ex + ez * ez < r * r && y < T().heightAt(c.x, c.z) + 2.8) return false; }
    for (let i = 0; i < capN; i++) { const c = caps[i], r = c.r + 0.25; if (segSeg2(x, y, z, x, y, z, c.ax, c.ay, c.az, c.bx, c.by, c.bz) < r * r) return false; }
    return true;
  }

  /** can the lens move straight from a to b — nothing solid on the way and no one's head brushed (capsules from the last gather) */
  function glideClear(ax, ay, az, bx, by, bz) {
    if (Math.hypot(bx - ax, by - ay, bz - az) < 0.3) return true;
    if (lineCost(ax, ay, az, bx, by, bz, null, null) >= 9) return false;
    for (let i = 0; i < capN; i++) { const c = caps[i]; if (segSeg2(ax, ay, az, bx, by, bz, c.ax, c.ay, c.az, c.bx, c.by, c.bz) < 0.64) return false; }
    return true;
  }

  // ------------------------------------------------------------------------------------------ shot solver
  // a shot = a parametric placement relative to the subject (and its partner) that is re-evaluated every frame (moving people)
  const tryShot = { kind: '', sgn: 1, b: 0, s: 0, h: 0, R: 0, ang: 0, px: 0, nx: 0, ny: 0.32, subj: null, partner: null, fx: undefined, fz: undefined };
  const pose = { x: 0, y: 0, z: 0, yaw: 0, pit: 0, fov: 55, ok: false, dist: 0 };
  const A = () => (cam.aspect > 0 ? cam.aspect : 844 / 390);
  /** evaluate shot `s` now → `out` pose (position, look yaw / pitch-up, fov). false when the geometry is degenerate */
  function shotPose(s, out) {
    headPos(s.subj, _e); _e.y += EYE; faceDir(s.subj, _f);
    let cx, cy, cz;
    if (s.partner) { headPos(s.partner, _pp); _pp.y += EYE; }
    if (s.kind === 'ots' || s.kind === 'two' || s.kind === 'high') {
      if (!s.partner) return (out.ok = false);
      let bx = _pp.x - _e.x, bz = _pp.z - _e.z; const l = Math.hypot(bx, bz);
      if (l < 0.05) { bx = -_f.x; bz = -_f.z; } else { bx /= l; bz /= l; }
      const sx = -bz * s.sgn, sz = bx * s.sgn;          // side of the line (sgn = which side)
      if (s.kind === 'ots') { cx = _pp.x + bx * s.b + sx * s.s; cy = _pp.y + s.h; cz = _pp.z + bz * s.b + sz * s.s; }
      else if (s.kind === 'two') { const D = Math.max(2.2, (l * 0.5 + 0.7) / Math.tan(Math.min(80, 46 * A()) * DEG * 0.5)); cx = (_e.x + _pp.x) / 2 + sx * D + bx * s.b; cy = (_e.y + _pp.y) / 2 + s.h; cz = (_e.z + _pp.z) / 2 + sz * D + bz * s.b; }
      else { cx = _pp.x + bx * 3.2 + sx * 1.6; cy = Math.max(_pp.y, _e.y) + 2.4; cz = _pp.z + bz * 3.2 + sz * 1.6; }
    } else {                                              // single: in front of the subject's face (as it was when the shot was chosen), turned by ang
      const ffx = s.fx !== undefined ? s.fx : _f.x, ffz = s.fz !== undefined ? s.fz : _f.z;
      const ca = Math.cos(s.ang), sa = Math.sin(s.ang), dx = ffx * ca + ffz * sa, dz = -ffx * sa + ffz * ca;
      cx = _e.x + dx * s.R; cy = _e.y + s.h; cz = _e.z + dz * s.R;
    }
    const g = T().heightAt(cx, cz) + 0.45; if (cy < g) cy = g;
    out.x = cx; out.y = cy; out.z = cz;
    const dx = _e.x - cx, dy = _e.y - cy, dz = _e.z - cz, hd = Math.hypot(dx, dz); out.dist = Math.hypot(hd, dy);
    if (out.dist < 0.6) return (out.ok = false);
    // the lens frames the face at s.px (≥) on a 390 px tall screen: the fov narrows for far faces
    const lo = clamp(31 - out.dist, 12, 22);              // far faces get a longer lens (22° to 9 m, 12° from 19 m)
    const fov = clamp(2 * Math.atan(HEAD_M * 195 / (s.px * out.dist)) / DEG, lo, 55) * (fovBase / 55);
    const tv = Math.tan(fov * DEG / 2), th = tv * A();
    let nx = s.nx;
    if (s.kind === 'two') {                               // centre the pair
      const yawE = Math.atan2(dx, dz), yawP = Math.atan2(_pp.x - cx, _pp.z - cz), half = angleDelta(yawE, yawP) / 2;
      out.yaw = yawE + half; out.pit = Math.atan2((_e.y + _pp.y) / 2 - cy, hd) - Math.atan(s.ny * tv); out.fov = fov;
      if (Math.abs(Math.tan(half)) > th * 0.82) return (out.ok = false);
      return (out.ok = true);
    }
    if (s.kind === 'ots' && s.partner) {                  // the speaker on the far side of the frame from the partner's shoulder
      const crs = dx * (_pp.z - cz) - dz * (_pp.x - cx);
      nx = crs > 0 ? -Math.abs(s.nx) : Math.abs(s.nx);
    }
    out.yaw = Math.atan2(dx, dz) + Math.atan(nx * th);
    out.pit = Math.atan2(dy, hd) - Math.atan(s.ny * tv);
    out.fov = fov;
    return (out.ok = true);
  }
  const CANDS = [];
  for (const sgn of [1, -1]) {
    CANDS.push({ kind: 'ots', sgn, b: 1.5, s: 0.72, h: 0.14, nx: 0.22, w: 0 }, { kind: 'ots', sgn, b: 2.1, s: 1.0, h: 0.3, nx: 0.24, w: 0.1 },
      { kind: 'ots', sgn, b: 1.1, s: 0.62, h: 0.08, nx: 0.2, w: 0.15 }, { kind: 'two', sgn, b: -0.3, h: 0.15, w: 0.35 });
  }
  for (const ang of [0.35, -0.35, 0.8, -0.8, 0]) for (const R of [2.3, 3.2]) CANDS.push({ kind: 'single', sgn: ang >= 0 ? 1 : -1, ang, R, h: 0.06, nx: 0, w: 0.55 + Math.abs(ang) * 0.2 });
  CANDS.push({ kind: 'high', sgn: 1, w: 2.2 }, { kind: 'high', sgn: -1, w: 2.2 });
  /**
   * Best shot of `subj`'s face (partner = the listener, or null). o: { px, close, side, near: {x,y,z} (continuity) }.
   * Returns a fresh shot object (or null when nothing is clear).
   */
  function solve(subj, partner, o = {}) {
    gatherCaps();
    const px = o.px || 30;
    let best = null, bestCost = 1e9;
    headPos(subj, _e); const ex = _e.x, ey = _e.y + EYE, ez = _e.z; faceDir(subj, _f); const fx = _f.x, fz = _f.z;
    let d = 0; if (partner) { headPos(partner, _pp); d = Math.hypot(_pp.x - ex, _pp.z - ez); }
    for (let i = 0; i < CANDS.length; i++) {
      const c = CANDS[i];
      if (c.kind !== 'single' && !partner) continue;
      if (c.kind === 'two' && d > 5.5) continue;
      Object.assign(tryShot, c); tryShot.subj = subj; tryShot.partner = partner; tryShot.px = o.close ? px * 1.35 : px; tryShot.ny = o.close ? 0.28 : 0.32;
      tryShot.fx = fx; tryShot.fz = fz;                      // a single keeps this facing: he may turn his head, the lens does not orbit him
      if (o.close && c.kind === 'ots') { tryShot.b = c.b * 0.75; tryShot.s = c.s * 0.85; }
      if (o.close && c.kind === 'single') tryShot.R = c.R * 0.72;
      if (!shotPose(tryShot, pose)) continue;
      if (!lensFree(pose.x, pose.y, pose.z)) continue;
      // the subject's face must be clear (canopy: allowed but dear); the partner may not stand in front of the face
      const v = lineCost(pose.x, pose.y, pose.z, ex, ey, ez, subj, null); if (v >= 9) continue;
      let cost = c.w + v * 2.5;
      // facing: a face, not the back of a head
      const tx = pose.x - ex, tz = pose.z - ez, tl = Math.hypot(tx, tz) || 1, fa = Math.acos(clamp((fx * tx + fz * tz) / tl, -1, 1)) / DEG;
      cost += (fa / 75) * (fa / 75); if (fa > 112) cost += 5;
      if (c.kind === 'ots' && d > 9) cost += 0.6;            // far pairs: a telephoto over the shoulder still works, a single is as good
      if (o.side && c.kind !== 'single' && c.sgn !== o.side) cost += 0.7;   // keep the side of the line
      if (o.near) cost += 0.05 * Math.hypot(pose.x - o.near.x, pose.y - o.near.y, pose.z - o.near.z);
      const headPx = HEAD_M / pose.dist * 195 / Math.tan(pose.fov * DEG / 2) * (55 / fovBase);
      const small = tryShot.px * 0.8 - headPx; if (small > 0) cost += small / (o.close ? 3 : 8);   // emotional lines: rather a closer lens
      if (cost < bestCost) { bestCost = cost; best = Object.assign({}, tryShot); }
    }
    return best;
  }

  // ------------------------------------------------------------------------------------------ dialogue camera
  const talk = { open: false, id: null, pending: false, want: null, shot: null, active: false, saveYaw: 0, savePitch: 0, chk: 0, bad: 0,
    lastNpc: null, side: 0, close: false, push: 0, cur: { x: 0, y: 0, z: 0, yaw: 0, pit: 0, fov: 55 }, snapNext: false, at: { x: 0, z: 0 }, line: { who: null, i: 0 }, retry: 0 };
  const nearP = new THREE.Vector3();
  const want = { subj: null, partner: null };
  const pl = () => G.actors.player;
  function npcActor(id) {
    const n = G.actors.npcs && G.actors.npcs.get ? G.actors.npcs.get(id) : null;
    if (!n || !n.actor || !n.actor.root || !shown(n.actor.root)) return null;
    const p = pl().pos, q = cam.position; n.actor.root.getWorldPosition(_c);   // (a rider's own pos is not kept up to date: where his body is)
    if (Math.hypot(_c.x - p.x, _c.z - p.z) > 40 && Math.hypot(_c.x - q.x, _c.z - q.z) > 30) return null;   // off-scene: far from Dhari and the lens
    return n.actor;
  }
  /** a scene without Dhari (he is far away): the speaker's partner is the other speaker of the block nearest in the lines, if close */
  const playerSpeaker = () => pl().speaker || 'dhari';
  function otherNear(who, i, a) {
    const lines = G.story && G.story.talk && G.story.talk[talk.id]; if (!lines) return null;
    a.root.getWorldPosition(_k);
    for (let k = 1; k < lines.length; k++) for (let j = 0; j < 2; j++) {
      const li = lines[j ? i + k : i - k]; if (!li) continue;
      const w = li[0]; if (w === who || w === playerSpeaker() || w === 'narrator') continue;
      const o = npcActor(w); if (!o) continue;
      o.root.getWorldPosition(_c); if (Math.hypot(_c.x - _k.x, _c.z - _k.z) < 8) return o;
    }
    return null;
  }
  /** who to film for a line: { subj, partner } or null (= keep the current shot) */
  function resolve(e) {
    const who = e.who, hero = pl().actor, heroOn = hero && hero.root && shown(hero.root);
    if (!who || who === 'narrator') return null;
    if (who === playerSpeaker()) {
      if (!heroOn) return null;
      let lis = talk.lastNpc && npcActor(talk.lastNpc);
      if (!lis) {                                            // the next speaker of the block is who he talks to
        const lines = G.story && G.story.talk && G.story.talk[talk.id];
        if (lines) for (let i = (e.i || 0) + 1; i < lines.length && !lis; i++) { const w = lines[i][0]; if (w !== playerSpeaker() && w !== 'narrator') lis = npcActor(w); }
      }
      if (!lis) return null;
      headPos(lis, _k); headPos(hero, _c); if (Math.hypot(_k.x - _c.x, _k.z - _c.z) > 6) return null;
      want.subj = hero; want.partner = lis; return want;
    }
    const a = npcActor(who); if (!a) return null;
    talk.lastNpc = who;
    let partner = null;
    if (heroOn) { a.root.getWorldPosition(_k); hero.root.getWorldPosition(_c); if (Math.hypot(_k.x - _c.x, _k.z - _c.z) <= 40) partner = hero; }
    if (!partner) partner = otherNear(who, e.i || 0, a);
    want.subj = a; want.partner = partner; return want;
  }
  let lineN = 0;
  G.events.on('dialogue:open', e => {
    talk.open = true; talk.id = e && e.id; talk.shot = null; talk.active = false; talk.lastNpc = null; talk.side = 0; talk.pending = false; lineN = 0;
    talk.saveYaw = yaw; talk.savePitch = pitch; fr = null;
    talk.snapNext = bDur > 0;                                // still blending out of a cinematic: the first shot is a cut, not a glide
  });
  G.events.on('dialogue:line', e => {
    if (!talk.open) return;
    const i = e && typeof e.i === 'number' ? e.i : lineN; lineN = i + 1;
    talk.close = CLOSE.has(`${talk.id}:${i}`); talk.push = 0;
    talk.line.who = e && e.who; talk.line.i = i;            // resolved when the shot starts (a line hook may change the scene first)
    talk.pending = true;
  });
  G.events.on('dialogue:close', () => endTalk());
  function endTalk() {
    if (!talk.open) return;
    talk.open = false; talk.pending = false; talk.want = null;
    if (talk.active && mode === 'follow') {
      bP.copy(cam.position); bQ.copy(cam.quaternion); bT = 0; bDur = G.state.fastText ? 0.05 : 1.0;
      yaw = talk.saveYaw; pitch = talk.savePitch; idle = 0;
      const tp = target && (target.pos || target.position);
      if (tp) {
        focus.set(tp.x, tp.y + (pl().mounted ? 2.6 : 1.45), tp.z);
        // the follow lens it returns to (about): a blend through a prop or past a head is a cut instead
        const cp = Math.cos(pitch), a = Math.min(arm, 4.5); gatherCaps();
        if (!glideClear(cam.position.x, cam.position.y, cam.position.z, focus.x - Math.sin(yaw) * cp * a, focus.y + Math.sin(pitch) * a, focus.z - Math.cos(yaw) * cp * a)) bDur = 0;
      }
      fovCur = cam.fov; fovRate = 3;
    }
    talk.active = false; talk.shot = null;
  }
  /** a new line arrived (or the camera was handed back mid-dialogue): pick / keep the shot */
  function startShot() {
    const w = talk.want;
    if (!w) { talk.snapNext = false; return; }               // narrator / off-scene voice: keep what is on screen
    const same = talk.shot && talk.shot.subj === w.subj && talk.shot.partner === w.partner;
    if (same && !talk.close) return;                         // the same speaker again: no new shot
    const near = talk.active ? talk.cur : nearP.set(cam.position.x, cam.position.y, cam.position.z);
    let far = false; if (w.partner) { headPos(w.subj, _e); headPos(w.partner, _pp); far = Math.hypot(_pp.x - _e.x, _pp.z - _e.z) > 9; }
    const s = solve(w.subj, w.partner, { px: far ? 20 : 30, close: talk.close, side: talk.side, near });
    if (!s) return;
    shotPose(s, pose); if (!pose.ok) return;
    // continuity: a far jump or a big turn is a cut; small changes glide
    cam.getWorldDirection(_d);
    const jump = Math.hypot(pose.x - near.x, pose.y - near.y, pose.z - near.z), turn = Math.abs(angleDelta(talk.active ? talk.cur.yaw : Math.atan2(_d.x, _d.z), pose.yaw));
    // a glide that would pass through a prop (the well) or past someone's head is a cut too
    const cut = talk.snapNext || (talk.active && !same && (jump > 4.5 || turn > 75 * DEG)) || !glideClear(near.x, near.y, near.z, pose.x, pose.y, pose.z);
    if (!talk.active || cut) {
      const c = talk.cur;
      if (cut) { c.x = pose.x; c.y = pose.y; c.z = pose.z; c.yaw = pose.yaw; c.pit = pose.pit; c.fov = pose.fov; bDur = 0; }
      else { cam.getWorldDirection(_d); c.x = cam.position.x; c.y = cam.position.y; c.z = cam.position.z; c.yaw = Math.atan2(_d.x, _d.z); c.pit = Math.asin(clamp(_d.y, -1, 1)); c.fov = cam.fov; }
    }
    talk.snapNext = false;
    if (s.kind !== 'single' && w.subj !== pl().actor) talk.side = s.sgn;
    else if (s.kind !== 'single') talk.side = -s.sgn;          // the reverse keeps the same side of the line
    talk.shot = s; talk.active = true; talk.chk = 0.4; talk.bad = 0;
    talk.at.x = _e.x; talk.at.z = _e.z;
  }
  /** solve again for the pair of shot `s` (it got blocked, moved away or degenerate); keeps `s` when nothing better is clear */
  function reshoot(s) { const keep = talk.want; talk.want = { subj: s.subj, partner: s.partner }; talk.shot = null; startShot(); talk.want = keep; if (!talk.shot) talk.shot = s; }
  /** per frame while a talk shot is live: follow the moving pair, glide, re-solve when the face gets blocked */
  function updateTalk(dt) {
    const s = talk.shot;
    if (!shotPose(s, pose)) {                                 // degenerate now (the subject walked into the lens, the pair drifted apart):
      talk.chk -= dt;                                         // hold the frame and try a new shot a few times a second
      if (talk.chk <= 0) { talk.chk = 0.3; reshoot(s); }
      applyCur(); return true;
    }
    talk.chk -= dt;
    if (talk.chk <= 0) {
      talk.chk = 0.4; gatherCaps();
      const c = talk.cur, blocked = lineCost(c.x, c.y, c.z, _e.x, _e.y, _e.z, s.subj, null) >= 9;
      const moved = Math.hypot(_e.x - talk.at.x, _e.z - talk.at.z) > 2.5, inside = !lensFree(c.x, c.y, c.z);
      talk.bad = blocked ? talk.bad + 1 : 0;
      if (inside || talk.bad >= 2 || moved) { reshoot(s); return true; }   // (a lens inside a prop or a person: at once)
    }
    const c = talk.cur, k = talk.close ? 2.2 : 3.4;           // emotional lines glide slower
    if (talk.close) { talk.push = Math.min(1, talk.push + dt / 5); pose.fov *= 1 - 0.12 * easeInOut(talk.push); }
    c.x = damp(c.x, pose.x, k, dt); c.y = damp(c.y, pose.y, k, dt); c.z = damp(c.z, pose.z, k, dt);
    c.yaw = dampAngle(c.yaw, pose.yaw, k + 0.6, dt); c.pit = damp(c.pit, pose.pit, k + 0.6, dt); c.fov = damp(c.fov, pose.fov, k, dt);
    applyCur();
    return true;
  }
  /** put the lens at the dialogue camera's current pose */
  function applyCur() {
    const c = talk.cur, cp = Math.cos(c.pit);
    cam.position.set(c.x, c.y, c.z);
    _t.set(c.x + Math.sin(c.yaw) * cp * 10, c.y + Math.sin(c.pit) * 10, c.z + Math.cos(c.yaw) * cp * 10);
    cam.lookAt(_t);
    if (Math.abs(cam.fov - c.fov) > 0.01) { cam.fov = fovCur = c.fov; cam.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------------------------------------ follow helpers
  /** pitch (rad) the follow camera needs so the string of camels / riders behind the hero stays under the line to his saddle */
  let sfBx = 0, sfBz = 0, sfTgt = 0, sfA = 0, sfNeed = -1;
  function sfTest(x, y, z) {                                 // one obstacle point (no closure per frame)
    const ex = x - focus.x, ez = z - focus.z, u = ex * sfBx + ez * sfBz, lat = Math.abs(ex * sfBz - ez * sfBx);
    if (u < 0.8 || u > sfA + 0.6 || lat > 1.3) return;
    const Ht = y - focus.y + 0.12;
    for (let p = Math.max(pitch, 2 * DEG); p <= 34 * DEG; p += DEG) {
      if (-sfTgt + (sfA * Math.sin(p) + sfTgt) * u / (sfA * Math.cos(p)) >= Ht) { if (p > sfNeed) sfNeed = p; return; }
    }
    sfNeed = 34 * DEG;
  }
  function stringFloor(tp, mounted) {
    const camels = G.actors.camels && G.actors.camels.all ? G.actors.camels.all : NONE, people = G.actors.npcs && G.actors.npcs.all ? G.actors.npcs.all : NONE;
    const mine = pl().mounted || null, test = sfTest;
    sfBx = -Math.sin(yaw); sfBz = -Math.cos(yaw); sfTgt = mounted ? 0.8 : 0.5; sfA = Math.max(1.5, arm); sfNeed = -1;
    for (let i = 0; i < camels.length; i++) {
      const c = camels[i]; if (c === mine || !c.root || !shown(c.root)) continue;
      const dx = c.pos.x - tp.x, dz = c.pos.z - tp.z; if (dx * dx + dz * dz > 144) continue;
      if (c.saddle) { c.saddle.getWorldPosition(_c); test(_c.x, _c.y + 0.25, _c.z); }
      if (c.head) { c.head.getWorldPosition(_c); test(_c.x, _c.y + 0.2, _c.z); }   // the raised head: the part of a camel nearest the rider ahead
    }
    for (let i = 0; mounted && i < people.length; i++) {      // riders / walkers of the string (on foot, a person behind him is no wall)
      const a = people[i].actor; if (!a || !a.root || !shown(a.root)) continue;
      const q = people[i].pos, dx = q.x - tp.x, dz = q.z - tp.z; if (dx * dx + dz * dz > 144) continue;
      headPos(a, _c); test(_c.x, _c.y + 0.2, _c.z);
    }
    return sfNeed;
  }
  /** the large prop the hero is using right now (the well being pulled): never faded, the view swings off it */
  function useBox() {
    const v = G.sys && G.sys.interact && G.sys.interact.verb; if (!v || !v.kind || !v.at) return null;
    const BLK = G.world.props.camBlockers || NONE;
    for (let i = 0; i < BLK.length; i++) { const b = BLK[i]; if (!b.soft && segBox(b, 1.0, v.at.x, (b.y0 + b.y1) / 2, v.at.z, 0, 0, 0, 0) >= 0) return b; }
    return null;
  }
  /** soft lock: the orbit (rad, around the hero) that keeps the target clear of his head / body */
  function pickOrbit(tp0, lp, A0, wClose) {
    const combat = G.sys.combat, fight = G.state.mode === 'play' && combat?.ui.mode === 'melee' ? combat.active : null, foe = fight?.focus;
    gatherCaps(fight);
    if (foe) { headPos(foe.actor, _e); foe.tip(_f); }
    const hero = pl().actor, sgnNow = lockOrbT >= 0 ? 1 : -1, minO = 0.42 * wClose;
    let best = lockOrbT, bestC = 1e9;
    for (let i = 0; i < ORBITS.length; i++) for (let j = 0; j < 2; j++) {
      const sg = j ? -sgnNow : sgnNow, o = ORBITS[i] * sg; if (Math.abs(o) < minO - 1e-3) continue;
      const cy = yaw + o, cp = Math.cos(pitch);
      const x = focus.x - Math.sin(cy) * cp * A0, y = focus.y + Math.sin(pitch) * A0, z = focus.z - Math.cos(cy) * cp * A0;
      if (!lensFree(x, y, z)) continue;
      let c = Math.abs(o) + (sg !== sgnNow ? 0.15 : 0);
      if (lineCost(x, y, z, lp.x, lp.y, lp.z, null, null) >= 9 || (foe
        ? lineCost(x, y, z, _e.x, _e.y, _e.z, null, null) >= 9 || lineCost(x, y, z, _f.x, _f.y, _f.z, null, null) >= 9
        : lineCost(x, y, z, lp.x, lp.y - 0.5, lp.z, null, null) >= 9)) c += 5;
      // the hero's head and neck must stand clear of the target on screen (an angular gap, not only a ray that grazes his ghutra)
      const bx = lp.x - x, by = lp.y - y, bz = lp.z - z, lb = Math.hypot(bx, by, bz);
      for (let k = 0; k < 2; k++) {
        headPos(hero, _c); _c.y += k ? -0.4 : 0.08;
        const ax = _c.x - x, ay = _c.y - y, az = _c.z - z, la = Math.hypot(ax, ay, az), gap = Math.acos(clamp((ax * bx + ay * by + az * bz) / (la * lb), -1, 1));
        const need = Math.atan(0.24 / la) + Math.atan(0.3 / lb) + 3 * DEG;
        if (gap < need) { c += 3 + (need - gap) * 10; break; }
      }
      if (c < bestC) { bestC = c; best = o; }
    }
    void tp0;
    return best;
  }

  // ------------------------------------------------------------------------------------------ p5_smooth S2: the follow rig's loops
  // (were inline in lateUpdate: a function too big to leave the mid tier, whose temporaries were heap numbers every frame)
  /** spring arm, ground and colliders: AR.allowed = the arm length before the first sample under the dunes / inside a collider */
  function armTerrain(Tr, cols) {
    const A = AR, want = A.want, fx = focus.x, fy = focus.y, fz = focus.z;
    let allowed = want;
    for (let i = 1; i <= 8; i++) {
      const t = want * i / 8, k = i / 8, px = fx + A.dx * t + A.rx * A.sh * k, pz = fz + A.dz * t + A.rz * A.sh * k, py = fy + A.dy * t;
      const g = Tr.heightAt(px, pz) + 0.6; let bad = py < g;
      if (!bad && py < g + 3) for (let j = 0; j < cols.length; j++) { const c = cols[j]; if (c.nc) continue; const ex = px - c.x, ez = pz - c.z, r = c.r + 0.35; if (ex * ex + ez * ez < r * r) { bad = true; break; } }
      if (bad) { allowed = Math.max(0.9, want * (i - 1) / 8); break; }
    }
    A.allowed = allowed;
  }
  /** spring arm, large props (oriented boxes): the arm stops 0.45 m before the cloth (AR.allowed), AR.swing = the used prop is in the way */
  function armProps(BLK, ub) {
    const A = AR, want = A.want, sx0 = focus.x + A.rx * A.sh, sz0 = focus.z + A.rz * A.sh, fy = focus.y;
    for (let i = 0; i < BLK.length; i++) {
      const b = BLK[i]; if (b.soft) continue;
      if ((sx0 - b.x) * (sx0 - b.x) + (sz0 - b.z) * (sz0 - b.z) > (want + b.hx + b.hz + 1) * (want + b.hx + b.hz + 1)) continue;
      let lim = segBox(b, 0.45, sx0, fy, sz0, A.dx, A.dy, A.dz, want);
      if (lim < 0) continue;
      if (lim === 0) {                                     // he stands within 0.45 m of the cloth: only the box itself counts
        lim = segBox(b, 0.05, sx0, fy, sz0, A.dx, A.dy, A.dz, want);
        if (lim === 0 && TOUT[0] < 0.3) lim = -1;           // P1-17: right at its edge with the arm pointing away from it — clear
        lim = lim < 0 ? want : lim - 0.1;
      }
      if (b === ub && lim < want * 0.75) A.swing = true;   // the prop he is using: the view swings off it instead of collapsing into it
      lim = Math.max(0.9, lim); if (lim < A.allowed) A.allowed = lim;
    }
  }
  /** fade the boxes between the lens (_p) and the hero (never the used prop, nothing in sky mode) */
  function fadeBlockers(BLK, ub) {
    const px = _p.x, py = _p.y, pz = _p.z, fx = focus.x, fy = focus.y, fz = focus.z;
    for (let i = 0; i < BLK.length; i++) {
      const b = BLK[i]; b.want = 0; if (sky || b === ub) continue;
      // only boxes near the sight line lens → hero (P1-11: with the 7.5 m riding arm a canopy between them can be 11 m from the lens)
      const lx = fx - px, lz = fz - pz, u = clamp(((b.x - px) * lx + (b.z - pz) * lz) / (lx * lx + lz * lz || 1), 0, 1);
      const qx = px + lx * u - b.x, qz = pz + lz * u - b.z;
      if (qx * qx + qz * qz > (b.hx + b.hz + 1) * (b.hx + b.hz + 1)) continue;
      if (segBox(b, 0.45, px, py, pz, 0, 0, 0, 0) >= 0) { b.want = 1; continue; }             // the lens itself is inside / right at the cloth
      for (let k = 0; k < 2; k++) {                                                            // head and chest of the hero behind the cloth
        const ty = fy - k * 0.6;
        const t = segBox(b, 0.05, px, py, pz, fx - px, ty - py, fz - pz, 1);
        if (t >= 0 && t < 0.92) { b.want = 1; break; }                                        // (a box he only stands against is not between)
      }
    }
  }

  // ------------------------------------------------------------------------------------------ public API
  const C = {
    get yaw() { return yaw; }, set yaw(v) { yaw = v; basis = v; },
    /** p4_move M1-07: true while the speed camera runs (A/B speedcam on) — a chapter's own speed shot can stand down */
    get speedCam() { return ab('speedcam', G) === 'on'; },
    /** p4_move: the speed camera's current riding arm / FOV (tests) */
    get speedArm() { return spArm; }, get speedFov() { return spFov; },
    /** p4_move M1-01: the heading the on-foot stick is read against (see `basis`) */
    get moveYaw() { return basis; },
    get pitch() { return pitch; }, set pitch(v) { pitch = v; },
    get mode() { return mode; },
    get locked() { return !!lock; },
    /** true while the dialogue camera films the current line */
    get talking() { return talk.active; },
    /** true while the sky camera is on (star search / payoff) */
    get sky() { return sky; },
    // a new follow target while a blend-out runs (a dialogue just closed) ends the blend at once: its glide was checked against the
    // old rig and would now pass through the hero's head (the matchlock's aim right after «r_rifle.look») — a cut instead
    follow(t = G.actors.player) { if (t !== target) bDur = 0; target = t; mode = 'follow'; },
    setDistance(d) { distOverride = d === null || d === undefined ? null : d; },
    setFov(deg, s = 0.5) { fovTarget = deg || null; fovRate = 4 / Math.max(0.05, s); },
    forward(out) { return cam.getWorldDirection(out); },
    shake(amplitude = 0.15, duration = 0.4) { if (amplitude * duration >= shakeAmp * shakeT) { shakeAmp = amplitude; shakeDur = duration; shakeT = duration; } },
    /** angle (rad) between the view direction and a world point / a direction fn returning a unit Vector3 */
    aimError(t) {
      cam.getWorldDirection(_d);
      if (typeof t === 'function') { const v = t(); if (v && v.isVector3 && Math.abs(v.lengthSq() - 1) < 0.01) return _d.angleTo(v); }
      const p = pointOf(t); _l.set(p.x - cam.position.x, p.y - cam.position.y, p.z - cam.position.z).normalize();
      return _d.angleTo(_l);
    },
    skyMode(on) { sky = !!on; if (on) { lock = null; fr = null; } },
    /** pull the view toward dirFn() (unit Vector3) inside a cone (degrees); null / 0 removes it */
    magnet(dirFn, coneDeg = 12) { mDir = dirFn || null; mCone = (coneDeg || 0) * DEG; },
    /** aim at a target in 0.4 s, ±20° nudge, over the right shoulder; null releases. Close targets: the view orbits off his head (C5-04) */
    softLock(t, o = {}) { lock = t || null; shoulder = o.shoulder === undefined ? 0.6 : o.shoulder; nudgeY = nudgeP = 0; fr = null; lockChk = 0; if (t) sky = false; else { lockOrbT = 0; } },
    /** ease the view onto a target without taking control (any look input cancels) */
    frame(t, { duration = 1.2 } = {}) {
      if (mode !== 'follow' || !target) return Promise.resolve();
      const raw = typeof t === 'function' ? t() : t, p = pointOf(raw), pl0 = target.pos || target.position;
      const d = G.state.fastText ? 0.05 : duration;
      const ty = yawOf(p.x - pl0.x, p.z - pl0.z), h = Math.hypot(p.x - pl0.x, p.z - pl0.z);
      // a point of interest {x,z} has no height: aim at the ground there (+1 m), never at world y = 0 (V05: 36° down at the camp well, 10° up at the last one)
      const noY = raw && !raw.isObject3D && !Array.isArray(raw) && typeof raw.y !== 'number';
      const py = noY ? G.world.terrain.heightAt(p.x, p.z) + 1.0 : p.y;
      // such a POI frames within the normal follow band (a fire down a slope must not tip the view to 30°)
      const tp = clamp(Math.atan2(focus.y - py, Math.max(2, h * 0.4 + 3)) + 0.12, noY ? 4 * DEG : -10 * DEG, noY ? 15 * DEG : 40 * DEG);
      fr = { y0: yaw, dy: angleDelta(yaw, ty), p0: pitch, dp: tp - pitch, t: 0, d };
      return G.scope.sleep(d);
    },
    cut(pos, look, fov) { cineGen++; mode = 'cine'; hold = { pos, look }; talk.active = false; talk.shot = null; vecOf(pos, cam.position); cam.lookAt(vecOf(look, _l)); if (fov) setFovNow(fov); },
    /** return to the follow rig, blending from the held shot (mid-dialogue: to the speaker's shot) */
    release({ duration = 1.0 } = {}) {
      if (mode !== 'cine') return;
      cineGen++;
      bP.copy(cam.position); bQ.copy(cam.quaternion); bT = 0; bDur = G.state.fastText ? 0.05 : duration; hold = null;
      mode = 'follow'; C.snap(); fovTarget = null; fovRate = 3;
      if (talk.open) { talk.pending = true; talk.shot = null; talk.active = false; talk.snapNext = true; }
    },
    /**
     * Shots: [{ pos, look, dur, ease?, fov?, cut?, skippable? }] — pos/look: [x,y,z] | Vector3 | Object3D | fn (moving subjects).
     * Each shot moves from the previous shot's end (or the current camera) unless `cut`. Holds the last shot until release().
     * A tap that advances a dialogue line never skips a shot (C3-07); a newer cine / cut / release ends this one.
     */
    async cine(shots) {
      const my = ++cineGen;
      mode = 'cine'; skipAll = false; hold = null; lock = null; fr = null; bDur = 0; talk.active = false; talk.shot = null;
      const fromP = new THREE.Vector3().copy(cam.position), fromL = new THREE.Vector3();
      cam.getWorldDirection(fromL).multiplyScalar(10).add(cam.position);
      for (const s of shots) {
        if (my !== cineGen) return;
        const ease = s.ease || easeInOut, fov0 = cam.fov, fov1 = s.fov || cam.fov;
        if (s.cut) { vecOf(s.pos, fromP); vecOf(s.look, fromL); }
        let t = 0; const dur = G.state.fastText ? Math.min(0.05, s.dur) : (skipAll ? 0.05 : s.dur);
        await G.scope.task(dt => {
          if (my !== cineGen) return true;
          t += dt; const k = ease(clamp(dur <= 0 ? 1 : t / dur, 0, 1));
          vecOf(s.pos, _p); vecOf(s.look, _l);
          cam.position.lerpVectors(fromP, _p, s.cut ? 1 : k);
          _t.lerpVectors(fromL, _l, s.cut ? 1 : k); cam.lookAt(_t);
          if (fov1 !== fov0) { cam.fov = fovCur = lerp(fov0, fov1, k); cam.updateProjectionMatrix(); }
          if (t >= dur) return true;
          if (t > 0.4 && s.skippable !== false && G.state.mode !== 'dialogue' && G.input.pressed('skip')) { skipAll = true; return true; }
          return undefined;
        });
        vecOf(s.pos, fromP); vecOf(s.look, fromL);
      }
      const last = shots[shots.length - 1];
      if (last && mode === 'cine' && my === cineGen) hold = { pos: last.pos, look: last.look };
    },
    /**
     * A clear close shot of `actor`'s face (C2-02, C4-04): { pos:[x,y,z], look:[x,y,z], fov }. The lens sits along the head bone's own
     * facing (so a seated, bowed or lying head is filmed from the front), tested against people / camels / props / terrain.
     * o: { px (head size on a 390 px screen, default 34), nx, ny (where the eyes sit, NDC; default centre, 0.25 up) }. null if nothing is clear.
     */
    faceShot(actor, o = {}) {
      if (!actor || !actor.root) return null;
      gatherCaps();
      const sk = actor.socket ? actor.socket('head') : null, Tr = T();
      headPos(actor, _e); _e.y += EYE;
      if (sk && sk.parent && sk.parent.isBone) sk.getWorldDirection(_f); else faceDir(actor, _f);
      let hl = Math.hypot(_f.x, _f.z), hx, hz;
      if (hl > 0.2) { hx = _f.x / hl; hz = _f.z / hl; } else { faceDir(actor, _k); const y = actor.yaw !== undefined ? actor.yaw : actor.root.rotation.y; hx = Math.sin(y); hz = Math.cos(y); hl = 0.2; }
      const el0 = Math.atan2(_f.y, hl);
      let best = null, bc = 1e9;
      for (const R of [1.9, 2.5, 3.2]) for (const yo of [0, 0.4, -0.4, 0.8, -0.8]) for (const po of [0.12, 0.35, -0.04]) {
        const c0 = Math.cos(yo), s0 = Math.sin(yo), dx = hx * c0 + hz * s0, dz = -hx * s0 + hz * c0;
        const el = clamp(el0 + po, -0.3, 1.2), X = _e.x + dx * Math.cos(el) * R, Z = _e.z + dz * Math.cos(el) * R;
        let Y = _e.y + Math.sin(el) * R; const g = Tr.heightAt(X, Z) + 0.45; if (Y < g) Y = g;
        if (!lensFree(X, Y, Z)) continue;
        const v = lineCost(X, Y, Z, _e.x, _e.y, _e.z, actor, null); if (v >= 9) continue;
        const c = v * 2 + Math.abs(yo) * 0.8 + Math.abs(po - 0.12) * 0.7 + Math.abs(R - 2.5) * 0.3;
        if (c < bc) { bc = c; if (!best) best = [0, 0, 0]; best[0] = X; best[1] = Y; best[2] = Z; }
      }
      if (!best) return null;
      const dx = _e.x - best[0], dy = _e.y - best[1], dz = _e.z - best[2], hd = Math.hypot(dx, dz), dd = Math.hypot(hd, dy);
      const fov = clamp(2 * Math.atan(HEAD_M * 195 / ((o.px || 34) * dd)) / DEG, 28, 55) * (fovBase / 55);
      const tv = Math.tan(fov * DEG / 2), yw = Math.atan2(dx, dz) + Math.atan((o.nx || 0) * tv * A()), pt = Math.atan2(dy, hd) - Math.atan((o.ny === undefined ? 0.25 : o.ny) * tv), cp = Math.cos(pt);
      return { pos: best, look: [best[0] + Math.sin(yw) * cp * 6, best[1] + Math.sin(pt) * 6, best[2] + Math.cos(yw) * cp * 6], fov };
    },
    /**
     * The hero working at a prop (the well pull, P1-17 / و٤): a side-on shot with his hands, the rope and the mouth in frame, the lens
     * outside the prop. Returns cine shots [cut, slow drift of `dur` s].
     */
    pullShot(at, { dur = 1.8, mouth = 1.0 } = {}) {
      const hero = pl(), a = hero.actor, H = hero.pos, P = pointOf(at), Tr = T();
      gatherCaps();
      let ax = P.x - H.x, az = P.z - H.z; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
      const nxv = -az, nzv = ax, g = Tr.heightAt(H.x, H.z);
      const hands = [H.x + ax * 0.4, g + 1.0, H.z + az * 0.4], mo = [P.x - ax * 0.35, Tr.heightAt(P.x, P.z) + mouth, P.z - az * 0.35];
      const look = [lerp(hands[0], mo[0], 0.4), lerp(hands[1], mo[1], 0.4) + 0.05, lerp(hands[2], mo[2], 0.4)];
      let best = null, bc = 1e9;
      for (const sg of [1, -1]) for (const along of [-0.6, 0.1, -1.3]) for (const side of [2.4, 3.1]) {
        const x = H.x + ax * along + nxv * side * sg, z = H.z + az * along + nzv * side * sg, y = Math.max(g, Tr.heightAt(x, z)) + 1.55;
        if (!lensFree(x, y, z)) continue;
        let c = Math.abs(along + 0.6) * 0.4 + (side - 2.4) * 0.5;
        if (lineCost(x, y, z, hands[0], hands[1], hands[2], a, null) >= 9) c += 6;
        if (lineCost(x, y, z, mo[0], mo[1], mo[2], null, null) >= 9) c += 4;
        if (c < bc) { bc = c; best = [x, y, z]; }
      }
      if (!best) best = [H.x - ax * 3 + nxv * 1.2, g + 2.2, H.z - az * 3 + nzv * 1.2];
      const near = [lerp(best[0], look[0], 0.12), lerp(best[1], look[1], 0.12), lerp(best[2], look[2], 0.12)];
      return [{ pos: best, look, dur: 0.02, cut: true }, { pos: near, look, dur, skippable: false }];
    },
    lateUpdate(dt) {
      const BLK = G.world.props.camBlockers || NONE;
      if (mode === 'cine') {
        unlatch(); ptOk = false;
        for (let i = 0; i < BLK.length; i++) BLK[i].want = 0;
        if (hold) { vecOf(hold.pos, _p); vecOf(hold.look, _l); cam.position.copy(_p); cam.lookAt(_l); }
        applyShake(dt); return;
      }
      if (!target) { unlatch(); for (let i = 0; i < BLK.length; i++) BLK[i].want = 0; applyShake(dt); return; }
      const pl0 = G.actors.player, mounted = !!pl0.mounted;
      const lk = G.input.look, sens = sky ? 0.6 : 1, Tr = G.world.terrain;
      const looked = lk.x !== 0 || lk.y !== 0;
      if (looked) { idle = 0; if (fr) fr = null; } else idle += dt;

      // ---- the dialogue camera owns the frame while it films a line (no sky, no soft lock)
      if (talk.open && !lock && !sky) {
        if (talk.pending) {
          talk.pending = false;
          const w = resolve(talk.line); talk.want = w ? { subj: w.subj, partner: w.partner } : null;
          startShot(); talk.retry = 0.4;
        } else if (talk.want && !talk.active && (talk.retry -= dt) <= 0) { talk.retry = 0.4; startShot(); }   // nothing was clear yet: people move
        if (talk.active && talk.shot && updateTalk(dt)) {
          headPos(talk.shot.subj, _k); _k.y += EYE;
          const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
          for (let i = 0; i < BLK.length; i++) { const b = BLK[i]; b.want = b.soft && segBox(b, 0.05, cx, cy, cz, _k.x - cx, _k.y - cy, _k.z - cz, 1) >= 0 ? 1 : 0; }   // a canopy over the face fades
          const tp = target.pos || target.position;
          focus.set(tp.x, tp.y + (mounted ? 2.6 : 1.45), tp.z); ptOk = false; unlatch();
          blendTail(dt); applyShake(dt); return;
        }
      }

      if (lock) {
        // aim at the target (0.4 s), keep a ±20° / ±10° nudge from the thumb
        const tp0 = target.pos || target.position, lp = pointOf(lock);
        nudgeY = clamp(nudgeY - lk.x * 0.6, -20 * DEG, 20 * DEG); nudgeP = clamp(nudgeP + lk.y * 0.6, -10 * DEG, 10 * DEG);
        if (!looked) { nudgeY = damp(nudgeY, 0, 0.5, dt); nudgeP = damp(nudgeP, 0, 0.5, dt); }
        const ty = yawOf(lp.x - tp0.x, lp.z - tp0.z) + nudgeY;
        yaw = dampAngle(yaw, ty, 9, dt);
        pitch = damp(pitch, clamp(Math.atan2(focus.y - lp.y, Math.max(3, Math.hypot(lp.x - tp0.x, lp.z - tp0.z) + 3)) + 0.1 - nudgeP, -10 * DEG, 40 * DEG), 6, dt);
        // C5-04 / P1-16: a close target (≤ 9 m) must never sit behind his head: orbit off the axis until both read
        const dT = Math.hypot(lp.x - tp0.x, lp.z - tp0.z), wClose = smoothstep(9, 2.5, dT);
        lockChk -= dt; if (lockChk <= 0) { lockChk = 0.3; lockOrbT = pickOrbit(tp0, lp, 3.0, wClose); }
      } else {
        yaw -= lk.x * sens; basis -= lk.x * sens;
        pitch = clamp(pitch - lk.y * sens, sky ? -85 * DEG : -15 * DEG, sky ? 10 * DEG : 65 * DEG);
        if (fr) {
          fr.t += dt; const k = easeInOut(clamp(fr.t / fr.d, 0, 1));
          yaw = fr.y0 + fr.dy * k; pitch = fr.p0 + fr.dp * k; if (fr.t >= fr.d) fr = null;
        } else if (!sky && sets().camFollow !== false) {
          // M1-09 follow policy. Riding: back behind her 1 s after the last look — moving, standing or turning in place — at
          // min(90°/s, 4·err), 120°/s at the gallop. On foot: only while the stick is held roughly forward (|x| < 0.3, y > 0; M1-01),
          // the hero moving, 1.5 s after the last look and 0.2 s after a big change of direction: min(45°/s, 1.2·err)
          if (mounted) { if (idle > 1.0) yaw = follow(yaw, pl0.yaw, (90 + 30 * smoothstep(7, 10, pl0.speed)) * DEG, 4, dt); }
          else {
            const mv = G.input.move;
            if (idle > 1.5 && pl0.speed > 0.5 && calm <= 0 && Math.abs(mv.x) < 0.3 && mv.y > 0) yaw = follow(yaw, pl0.yaw, 45 * DEG, 1.2, dt);
          }
        }
        if (sky && mDir) {                                      // magnet: gentle pull toward the star inside the cone
          const d = mDir();
          if (d && d.isVector3) {
            const ty = Math.atan2(d.x, d.z), te = Math.asin(clamp(d.y, -1, 1));
            cam.getWorldDirection(_d); const err = _d.angleTo(d);
            if (err < mCone) {
              const k = 1 - Math.exp(-2.6 * (1 - err / mCone) * dt);
              yaw += angleDelta(yaw, ty) * k; pitch += (-te - pitch) * k;
            }
          }
        }
      }
      // M1-09: 0.2 s of calm after a big change of the hero's direction (he turns faster than 200°/s)
      if (!mounted) { calm = dt > 0 && Math.abs(angleDelta(heroYaw0, pl0.yaw)) / dt > 200 * DEG ? 0.2 : calm - dt; }
      heroYaw0 = pl0.yaw;
      // M1-01: latch the basis while the stick is held on foot (the manual look already went into it above)
      const held = !mounted && !lock && !fr && !sky && G.state.mode === 'play' && G.input.moveMag > 0.08;
      if (!held || !latched) basis = yaw;
      latched = held;
      lockK = damp(lockK, lock ? 1 : 0, 6, dt);
      lockOrb = dampAngle(lockOrb, lock ? lockOrbT : 0, G.state.mode === 'play' && G.sys.combat?.ui.mode === 'melee' ? 4 : 6, dt);   // a melee side change clears the cue without a sharp turn
      const lam = speedCam(pl0, mounted, dt);
      const want = sky ? 1.6 : lerp(distOverride !== null ? distOverride : (mounted ? spArm : dist), 3.0, lockK);
      const tp = target.pos || target.position, h = mounted ? 2.6 : 1.45;
      if (!ptOk) { ptx = tp.x; ptz = tp.z; ptOk = true; }
      focus.set(track(focus.x, ptx, tp.x, lam, dt), damp(focus.y, tp.y + h, 10, dt), track(focus.z, ptz, tp.z, lam, dt));
      ptx = tp.x; ptz = tp.z;
      // C2-01 / C4-05: a camel or rider between the lens and the hero (the string he leads) — look down over it (also while frame()
      // eases the view: a framed point of interest no longer drops the lens behind the Sheikh's camel)
      if (!sky && !lock) { const fl = stringFloor(tp, mounted); if (fl > pitch + 0.003) pitch = fr ? fl : damp(pitch, fl, 3.2, dt); }
      const ub = sky ? null : useBox();
      const oy = yaw + lockOrb;                                 // the lens orbits; `yaw` (the movement basis) does not
      const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(oy), cy = Math.cos(oy);
      const sh = shoulder * lockK * (1 - 0.6 * Math.min(1, Math.abs(lockOrb) / 0.5));
      let swing = false;
      if (sky) {
        _p.set(focus.x - sy * want, focus.y + 0.25, focus.z - cy * want);
        const g = Tr.heightAt(_p.x, _p.z) + 0.6; if (_p.y < g) _p.y = g;
        arm = want;
      } else {
        // spring arm: shorten at the first sample under the dunes / inside a prop, grow back slowly (p5_smooth S2: the two loops are
        // small functions reading one scratch object — armTerrain / armProps — so the engine optimises them early and keeps their numbers unboxed)
        const dx = -sy * cp, dy = sp, dz = -cy * cp, rx = -cy, rz = sy;
        AR.want = want; AR.dx = dx; AR.dy = dy; AR.dz = dz; AR.rx = rx; AR.rz = rz; AR.sh = sh; AR.swing = false;
        armTerrain(Tr, G.world.props.colliders);
        armProps(BLK, ub);
        const allowed = AR.allowed; swing = AR.swing;
        arm = allowed < arm ? damp(arm, allowed, 16, dt) : damp(arm, allowed, swingK > 0.05 ? 7 : 2.5, dt);
        if (arm > want) arm = want;
        _p.set(focus.x + dx * arm + rx * sh, focus.y + dy * arm, focus.z + dz * arm + rz * sh);
        const g = Tr.heightAt(_p.x, _p.z) + 0.6; if (_p.y < g) _p.y = g;
      }
      // P1-17 / و٤: swing the heading round to the open side of the used prop (behind the hero, looking at it)
      swingK = damp(swingK, swing ? 1 : 0, 6, dt);
      if (ub && !lock && (swing || swingK > 0.05)) yaw = dampAngle(yaw, yawOf(ub.x - tp.x, ub.z - tp.z), 7 * Math.max(swingK, swing ? 0.6 : 0), dt);
      cam.position.copy(_p);
      fadeBlockers(BLK, ub);
      if (sky) _t.set(_p.x + Math.sin(yaw) * Math.cos(-pitch), _p.y + Math.sin(-pitch), _p.z + Math.cos(yaw) * Math.cos(-pitch));
      else if (lockK > 0.01) {
        const syy = Math.sin(yaw), cyy = Math.cos(yaw);
        _t.set(focus.x + (-cyy) * sh + syy * cp * 8 * lockK, focus.y - sp * 8 * lockK, focus.z + syy * sh + cyy * cp * 8 * lockK); _t.lerpVectors(focus, _t, lockK);
        if (lock && Math.abs(lockOrb) > 0.01) {                 // orbiting: look between the two (the target stays near the centre)
          const lp = pointOf(lock), k = Math.min(1, Math.abs(lockOrb) / 0.4) * lockK;
          _l.set(lerp(focus.x, lp.x, 0.62), lerp(focus.y - 0.1, lp.y, 0.62), lerp(focus.z, lp.z, 0.62)); _t.lerp(_l, k);
        }
      }
      else _t.copy(focus);
      cam.lookAt(_t);
      blendTail(dt);
      const ft = fovTarget || fovBase * spFov / 55;
      if (Math.abs(fovCur - ft) > 0.01) { fovCur = damp(fovCur, ft, fovRate, dt); if (Math.abs(fovCur - ft) < 0.02) fovCur = ft; cam.fov = fovCur; cam.updateProjectionMatrix(); }
      applyShake(dt);
    },
    snap() {
      const tp = target && (target.pos || target.position);
      if (tp) {
        const mounted = !!G.actors.player.mounted;
        focus.set(tp.x, tp.y + (mounted ? 2.6 : 1.45), tp.z); yaw = G.actors.player.yaw; pitch = 12 * DEG; idle = 0; fr = null;
        ptx = tp.x; ptz = tp.z; ptOk = true; unlatch();
        arm = distOverride !== null ? distOverride : mounted ? spArm : dist;
        if (talk.open) { talk.saveYaw = yaw; talk.savePitch = pitch; }
      }
    },
  };
  /** blend out of a cinematic shot / out of the dialogue camera */
  function blendTail(dt) {
    if (bDur <= 0) return;
    bT += dt; const k = easeInOut(clamp(bT / bDur, 0, 1));
    _q.copy(cam.quaternion); cam.position.lerpVectors(bP, cam.position, k); cam.quaternion.copy(bQ).slerp(_q, k);
    if (bT >= bDur) bDur = 0;
  }
  function applyShake(dt) {
    if (G.sys.juice && G.sys.juice.shaker) { if (shakeT > 0) G.sys.juice.shaker.impulse(shakeAmp, shakeT); shakeT = 0; shakeAmp = 0; G.sys.juice.shaker.apply(cam, dt); }   // p4_combat C2-12: every shake → systems/shake.js (trauma²)
    if (shakeT <= 0) return;
    shakeT -= dt; const a = shakeAmp * Math.max(0, shakeT / shakeDur);
    cam.position.x += (G.vrng.next() - 0.5) * a; cam.position.y += (G.vrng.next() - 0.5) * a; cam.position.z += (G.vrng.next() - 0.5) * a;
    if (shakeT <= 0) shakeAmp = 0;
  }
  const resetTalk = () => { talk.open = false; talk.active = false; talk.shot = null; talk.pending = false; talk.want = null; };
  G.events.on('level:loaded', () => { target = target || G.actors.player; resetTalk(); C.snap(); });
  G.events.on('beat:start', e => { if (e.resumed) { cineGen++; mode = 'follow'; sky = false; lock = null; hold = null; resetTalk(); C.snap(); } });
  target = null;
  C.follow(G.actors.player);
  void _m; void _up;
  return C;
}
