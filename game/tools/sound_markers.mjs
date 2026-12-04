#!/usr/bin/env node
/**
 * P7-TIMING: sound markers + sound map — the build step that ties every sound to the frame of its own motion.
 *   node tools/sound_markers.mjs            (also run at the end of tools/assets.mjs: a clip change re-makes its markers)
 * Reads the BUILT models (app/public/assets/models/*.glb, meshopt-decoded; forward kinematics of the decoded tracks at 240 Hz, the
 * tools/check_anim.cjs way) and the built one-shot files, and writes
 *   app/public/assets/sound-markers.json   per model and clip, the contact times (clip seconds) and, per one-shot file, its peak delay
 *   manifest.json  .markers (the same contact table, read by the game at boot) · audio[id].pk (ms: the loudest 10 ms frame of the
 *                  decoded file, its centre — ffmpeg's decode, which tools/check_sync.cjs compares with Chrome's decodeAudioData)
 *                  · audio[id].tr (ms: its transients, ≤ 6) · .sounds (game/assets-src/sound-map.json: event → layers, each layer's
 *                  peak delay inside its play window resolved here, so the game only adds; gk = the gain a window lost against its
 *                  whole file's momentary loudness — steps / pads ≤ +6 dB, impacts / guns never above the file's own sample peak — so the P6 mix holds)
 * Contact kinds: step (foot plant = ground contact: after its swing, the heel (ankle) or the toe back within 1.5 cm of its own stance
 *   height — L / R; fix stage: "the foot furthest along its swing" was reached in mid-air in the run, 50–65 ms early) · swing (hand-speed
 *   peak of a blow) · catch (the parry's blade catch) · fall (hips impact: the largest deceleration after the fastest fall) · kick (the
 *   kicking foot's speed peak AS PLAYED: the kick blends in from the lying fall over player.js KICK.fade, so its visible peak is that of the
 *   blended pose, root turn included — 40–45 ms after the clip's own) · plant (a get-up / sit-up / dodge foot placed: the end of a foot
 *   movement, low; h = [ankle, toe] heights there, which humanoid.js checks a blended-in plant against) · handle (the matchlock settles at the shoulder)
 *   · reload (the right hand's lowest points) · shove (left-hand peak) · pad (a wolf paw's touchdown: the paw furthest forward, LF RF LH RH)
 *   · bark (the lunge's jaw opening) · bite (the bite's jaw closing). The camel's pads, kneel and rise come from the runtime solver.
 * Exit 1 when a sound-bearing clip (REQUIRED below) has no marker, or a referenced audio id is missing.
 */
import { createRequire } from 'module';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PUB = path.resolve(GAME, '../app/public');
const req = createRequire(path.join(GAME, 'package.json'));
const MANP = path.join(PUB, 'assets/manifest.json'), MAN = JSON.parse(fs.readFileSync(MANP, 'utf8'));
const HZ = 240;
const r3 = x => Math.round(x * 1000) / 1000;
const errors = [];

// ------------------------------------------------------------------------------------------------ the models (forward kinematics)
const core = await import(req.resolve('@gltf-transform/core')), ext = await import(req.resolve('@gltf-transform/extensions'));
const mo = await import(req.resolve('meshoptimizer')), THREE = await import(req.resolve('three'));
await mo.MeshoptDecoder.ready;
const io = new core.NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': mo.MeshoptDecoder });
async function model(id) {
  const doc = await io.read(path.join(PUB, 'assets', MAN.models[id].url));
  const nodes = doc.getRoot().listNodes(), idx = new Map(nodes.map((n, i) => [n, i]));
  const S = nodes.map(n => ({ name: n.getName(), p: n.getParentNode() ? idx.get(n.getParentNode()) : -1, t: n.getTranslation(), r: n.getRotation(), s: n.getScale() }));
  const by = Object.fromEntries(S.map((s, i) => [s.name, i])), clips = {};
  for (const a of doc.getRoot().listAnimations()) clips[a.getName()] = a.listChannels().filter(c => c.getTargetNode()).map(c => ({ i: idx.get(c.getTargetNode()), path: c.getTargetPath(), inp: c.getSampler().getInput().getArray(), out: c.getSampler().getOutput().getArray() }));
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  function local(clip, t, i) {                         // a node's local TRS at clip time t
    const l = { t: new THREE.Vector3(...S[i].t), r: new THREE.Quaternion(...S[i].r), s: new THREE.Vector3(...S[i].s) };
    for (const c of clips[clip]) {
      if (c.i !== i) continue;
      const inp = c.inp, o = c.out, n = inp.length; let k = 0; while (k < n - 2 && inp[k + 1] <= t) k++;
      const j = Math.min(n - 1, k + 1), u = j === k ? 0 : Math.min(1, Math.max(0, (t - inp[k]) / (inp[j] - inp[k])));
      if (c.path === 'rotation') l.r.copy(qa.set(o[k * 4], o[k * 4 + 1], o[k * 4 + 2], o[k * 4 + 3]).slerp(qb.set(o[j * 4], o[j * 4 + 1], o[j * 4 + 2], o[j * 4 + 3]), u));
      else if (c.path === 'translation') l.t.set(o[k * 3] + (o[j * 3] - o[k * 3]) * u, o[k * 3 + 1] + (o[j * 3 + 1] - o[k * 3 + 1]) * u, o[k * 3 + 2] + (o[j * 3 + 2] - o[k * 3 + 2]) * u);
    }
    return l;
  }
  function world(clip, t, bone) {
    const chain = []; for (let i = by[bone]; i >= 0; i = S[i].p) chain.unshift(i);
    const M = new THREE.Matrix4(); for (const i of chain) { const l = local(clip, t, i); M.multiply(new THREE.Matrix4().compose(l.t, l.r, l.s)); }
    return new THREE.Vector3().setFromMatrixPosition(M);
  }
  /** the angle (rad) of a bone's local rotation away from its rest rotation */
  function angle(clip, t, bone) { const i = by[bone], l = local(clip, t, i), rest = new THREE.Quaternion(...S[i].r); return 2 * Math.acos(Math.min(1, Math.abs(rest.invert().multiply(l.r).w))); }
  /** a bone's position in the pose blended from clip a at ta (1 − w) to clip b at tb (w) — the mixer's per-node blend */
  function worldBlend(a, ta, b, tb, w, bone) {
    const chain = []; for (let i = by[bone]; i >= 0; i = S[i].p) chain.unshift(i);
    const M = new THREE.Matrix4();
    for (const i of chain) { const A = local(a, ta, i), B = local(b, tb, i); M.multiply(new THREE.Matrix4().compose(A.t.lerp(B.t, w), A.r.slerp(B.r, w), A.s.lerp(B.s, w))); }
    return new THREE.Vector3().setFromMatrixPosition(M);
  }
  const dur = name => Math.max(...clips[name].map(c => c.inp[c.inp.length - 1]));
  return { id, clips, world, worldBlend, angle, dur, has: n => !!clips[n], bones: new Set(S.map(s => s.name)) };
}

// ------------------------------------------------------------------------------------------------ detectors
function series(m, clip, bone, a = 0, b = null) { const end = b === null ? m.dur(clip) : Math.min(b, m.dur(clip)); const ts = [], ps = []; for (let t = a; t <= end + 1e-9; t += 1 / HZ) { ts.push(t); ps.push(m.world(clip, t, bone)); } return { ts, ps }; }
function speedOf(s) { return s.ps.map((p, i) => { const i0 = Math.max(0, i - 1), i1 = Math.min(s.ps.length - 1, i + 1); return s.ps[i1].distanceTo(s.ps[i0]) / ((s.ts[i1] - s.ts[i0]) || 1); }); }
function peakOf(v, ts, a = -Infinity, b = Infinity) { let bi = -1, bv = -Infinity; for (let i = 0; i < v.length; i++) if (ts[i] >= a && ts[i] <= b && v[i] > bv) { bv = v[i]; bi = i; } return bi < 0 ? null : ts[bi]; }
/**
 * a wolf paw's touchdowns in a looping gait clip: the paw is furthest along its swing (the most forward point), then (touch 'low') the first
 * sample within 15 % of its lowest point. One per gait cycle; the loop is circular. (The humans' steps: groundPlants.)
 */
function strikes(m, clip, foot, cycles, touch = 'reach') {
  const s = series(m, clip, foot, 0, m.dur(clip) - 1 / HZ), n = s.ts.length, z = s.ps.map(p => p.z), y = s.ps.map(p => p.y);
  const ymin = Math.min(...y), yr = Math.max(...y) - ymin;
  // planted = the lowest 25 % of the foot's lift: its average z speed says which way the body travels (−: forward clip)
  let vs = 0, nv = 0; for (let i = 0; i < n; i++) if (y[i] < ymin + 0.25 * yr) { vs += z[(i + 1) % n] - z[i]; nv++; }
  const fwd = vs <= 0, w = Math.max(4, Math.round(n / cycles * 0.3)), out = [];
  for (let i = 0; i < n; i++) {
    let ext = true; for (let k = -w; k <= w && ext; k++) { if (!k) continue; const j = (i + k + n) % n; if (fwd ? z[j] > z[i] : z[j] < z[i]) ext = false; }
    if (!ext || y[i] >= ymin + 0.6 * yr || out.some(t => Math.abs(t - s.ts[i]) < 0.05)) continue;
    // touch = 'low': a paw lands after its furthest reach — the first sample within 15 % of the lowest point (inside half a cycle)
    let t = s.ts[i];
    if (touch === 'low') for (let k = 0; k < n / cycles / 2; k++) { const j = (i + k) % n; if (y[j] <= ymin + 0.15 * yr) { t = s.ts[j]; break; } }
    out.push(t);
  }
  return out;
}
/** P7 fix: a foot's ground contacts in a looping gait clip — after a swing (the ankle lifted above a third of its lift range), the first
 *  sample where the heel (ankle) or the toe (the heel then within 6 cm) is back within TOUCH of its own stance height (its lowest in the
 *  loop); the loop is circular. TOUCH 1.6 cm: at 1.5 the run's left plant, which arrives at the clip's held loop seam, fell 1 frame past it */
const TOUCH = 0.016;
function groundPlants(m, clip, foot, toe) {
  const end = m.dur(clip) - 1 / HZ, A = series(m, clip, foot, 0, end), B = series(m, clip, toe, 0, end), n = A.ts.length;
  const ya = A.ps.map(p => p.y), yt = B.ps.map(p => p.y), amin = Math.min(...ya), tmin = Math.min(...yt), ar = Math.max(...ya) - amin;
  let i0 = 0; for (let i = 1; i < n; i++) if (ya[i] > ya[i0]) i0 = i;          // from the top of a swing
  const out = []; let armed = true;
  for (let k = 1; k <= n; k++) {
    const i = (i0 + k) % n;
    if (ya[i] > amin + ar / 3) armed = true;
    else if (armed && (ya[i] <= amin + TOUCH || (yt[i] <= tmin + TOUCH && ya[i] <= amin + 0.06))) { armed = false; out.push(A.ts[i]); }   // (a toe that grazes the sand mid-swing, the heel still high, is no plant)
  }
  return out.sort((a, b) => a - b);
}
/** P7 fix: the kick as played — player.js blends 'kick' (from KICK.from at KICK.speed) in over the held fall with weight 1 − e^(−3t/fade) and
 *  turns the root KICK.turn rad on the same curve: the kicking foot's speed peak of that blended pose, as kick clip time */
function kickAsPlayed(m, K) {
  const fallT = m.dur('fall'), k = 3 / K.fade, pts = [], ts = [];
  for (let t = 0; t <= 0.45; t += 1 / HZ) {
    const w = 1 - Math.exp(-k * t), p = m.worldBlend('fall', fallT, 'kick', K.from + K.speed * t, w, 'RightFoot'), yaw = K.turn * w;
    pts.push(new THREE.Vector3(p.x * Math.cos(yaw) + p.z * Math.sin(yaw), p.y, -p.x * Math.sin(yaw) + p.z * Math.cos(yaw))); ts.push(t);
  }
  const v = speedOf({ ts, ps: pts }), t = peakOf(v, ts, 0.02, 0.45);
  return K.from + K.speed * t;
}
/** hips impact after `from`: the largest upward change of vertical speed in the 0.5 s after the fastest fall */
function hipsImpact(m, clip, from = 0) {
  const s = series(m, clip, 'Hips', from), y = s.ps.map(p => p.y), vy = y.map((v, i) => (i ? (v - y[i - 1]) * HZ : 0));
  let iv = 0; for (let i = 0; i < vy.length; i++) if (vy[i] < vy[iv]) iv = i;
  let ia = iv, best = -Infinity; for (let i = iv + 1; i < Math.min(vy.length, iv + HZ * 0.5); i++) { const acc = (vy[i] - vy[i - 1]) * HZ; if (acc > best) { best = acc; ia = i; } }
  return s.ts[ia];
}
/** foot placements after `from`: each movement of a foot (speed peak > minV) ends where its speed falls under 25 % of that peak; kept
 *  when the foot is then low (within `low` m of its lowest point in the window) */
function placements(m, clip, foot, from = 0, to = null, minV = 0.6, low = 0.12) {
  const s = series(m, clip, foot, from, to), v = speedOf(s), y = s.ps.map(p => p.y), ymin = Math.min(...y), out = [];
  let i = 1;
  while (i < v.length - 1) {
    if (v[i] > minV && v[i] >= v[i - 1] && v[i] >= v[i + 1]) {
      const pk = v[i]; let j = i; while (j < v.length - 1 && v[j] > 0.25 * pk) j++;
      if (j < v.length - 1 && y[j] < ymin + low) out.push(s.ts[j]);
      i = j + 1;
    } else i++;
  }
  return out;
}
/** the matchlock comes to the shoulder: after its speed peak the right hand falls under 15 % of it */
function settle(m, clip, from, to) {
  const s = series(m, clip, 'RightHand', from, to), v = speedOf(s), pk = peakOf(v, s.ts, from, from + 0.6); let st = null;
  for (let i = s.ts.findIndex(t => t >= pk); i < v.length; i++) if (v[i] < 0.15 * v[s.ts.indexOf(pk)]) { st = s.ts[i]; break; }
  return st;
}
/** the right hand's lowest points (reload strokes: candidates, two ticks apart at least) */
function lows(m, clip) {
  const s = series(m, clip, 'RightHand'), y = s.ps.map(p => p.y), out = [];
  for (let i = 6; i < y.length - 6; i++) { let lo = true; for (let k = -6; k <= 6 && lo; k++) if (k && y[i + k] < y[i]) lo = false; if (lo && !out.some(t => s.ts[i] - t < 0.06)) out.push(s.ts[i]); }
  return out;
}
/** jaw: its angle from rest over the clip → the opening (first time over half the maximum) and the closing (back under 15 % after the max) */
function jaw(m, clip) {
  const T = m.dur(clip), ts = [], a = []; for (let t = 0; t <= T + 1e-9; t += 1 / HZ) { ts.push(t); a.push(m.angle(clip, t, 'jaw')); }
  const mx = Math.max(...a), im = a.indexOf(mx); let open = null, close = null;
  for (let i = 0; i <= im; i++) if (a[i] >= 0.5 * mx) { open = ts[i]; break; }
  for (let i = im; i < a.length; i++) if (a[i] <= 0.15 * mx) { close = ts[i]; break; }
  return { open, close, maxDeg: mx * 180 / Math.PI };
}

// ------------------------------------------------------------------------------------------------ the table
const combat = await import(path.join(GAME, 'src/systems/combat.js')), raiders = await import(path.join(GAME, 'src/actors/raiders.js')), player = await import(path.join(GAME, 'src/actors/player.js'));
const T = combat.TIMING, CL = raiders.CLIP, ST = T.strike;
const HUMANS = Object.entries(MAN.models).filter(([, v]) => v.kind === 'humanoid').map(([k]) => k);
/** sound-bearing clips per model (the build fails when one of them has no marker) */
const REQUIRED = {
  dhari: ['walk', 'run', 'backstep', 'slash', 'slash2', 'thrust', 'counter', 'shove', 'parry', 'dodge', 'dodgeL', 'dodgeB', 'down', 'fall', 'getup', 'kick', 'aim'],
  raider: ['walk', 'run', 'backstep', 'slash', 'slash2', 'down', 'situp'],
  leader: ['walk', 'run', 'backstep', 'slash', 'slash2', 'thrust', 'shove', 'down', 'situp'],
  wolf: ['walk', 'trot', 'run', 'stalk', 'lunge', 'bite'],
};
for (const h of HUMANS) if (!REQUIRED[h]) REQUIRED[h] = ['walk'];

const out = { note: 'P7-TIMING contact markers (clip seconds) from the built GLBs — tools/sound_markers.mjs. t = clip time, k = kind, f = foot.', models: {}, info: {} };
/** a clip's markers, sorted; two of one kind closer than 80 ms are ONE contact (both feet placed together: one sound) */
const add = (id, clip, list) => {
  if (!list.length) return;
  const L = ((out.models[id] ||= {})[clip] ||= []); L.push(...list); L.sort((a, b) => a.t - b.t);
  for (let i = L.length - 1; i > 0; i--) if (L[i].k === L[i - 1].k && L[i].k !== 'pad' && L[i].k !== 'step' && L[i].t - L[i - 1].t < 0.08) L.splice(i, 1);
};
const mk = (t, k, f) => (f ? { t: r3(t), k, f } : { t: r3(t), k });
/** a foot placement with its ankle / toe heights there (humanoid.js confirms a plant that lands while its clip still blends in by them) */
const mkp = (m, clip, t, f) => { const s = f === 'L' ? 'Left' : 'Right'; return { ...mk(t, 'plant', f), h: [r3(m.world(clip, t, s + 'Foot').y), r3(m.world(clip, t, s + 'ToeBase').y)] }; };

for (const id of [...HUMANS, 'wolf']) {
  if (!MAN.models[id]) continue;
  const m = await model(id);
  if (id === 'wolf') {
    const P = [['l_front_foot_end', 'LF'], ['r_front_foot_end', 'RF'], ['l_hind_foot_end', 'LH'], ['r_hind_foot_end', 'RH']];
    for (const clip of ['walk', 'trot', 'run', 'stalk']) if (m.has(clip)) for (const [b, f] of P) add(id, clip, strikes(m, clip, b, 1, 'low').map(t => mk(t, 'pad', f)));
    if (m.has('lunge') && m.bones.has('jaw')) { const j = jaw(m, 'lunge'); if (j.open !== null) add(id, 'lunge', [mk(j.open, 'bark')]); out.info['wolf.lunge.jaw'] = j; }
    if (m.has('bite') && m.bones.has('jaw')) { const j = jaw(m, 'bite'); if (j.close !== null) add(id, 'bite', [mk(j.close, 'bite')]); out.info['wolf.bite.jaw'] = j; }
    if (m.has('snarl') && m.bones.has('jaw')) out.info['wolf.snarl.jaw'] = jaw(m, 'snarl');
    continue;
  }
  // locomotion: each foot's ground contacts
  for (const clip of ['walk', 'run', 'backstep']) {
    if (!m.has(clip)) continue;
    add(id, clip, [...groundPlants(m, clip, 'LeftFoot', 'LeftToeBase').map(t => mk(t, 'step', 'L')), ...groundPlants(m, clip, 'RightFoot', 'RightToeBase').map(t => mk(t, 'step', 'R'))]);
  }
  const hand = (clip, from, bone = 'RightHand', win = 0.7) => { if (!m.has(clip)) return null; const s = series(m, clip, bone, from, from + win); return peakOf(speedOf(s), s.ts, from, from + win); };
  if (id === 'dhari') {
    for (const S of [...ST.steps, ST.counter]) { const t = hand(S.clip, S.from); if (t !== null) add(id, S.clip, [mk(t, 'swing')]); }
    { const t = hand('parry', T.anim.parry.from > 0.3 ? 0.24 : T.anim.parry.from, 'RightHand', 0.76); if (t !== null) add(id, 'parry', [mk(t, 'catch')]); }
    for (const clip of ['down', 'fall']) if (m.has(clip)) add(id, clip, [mk(hipsImpact(m, clip, clip === 'fall' ? 0.45 : 0), 'fall')]);
    if (m.has('kick')) { const s = series(m, 'kick', 'RightFoot', 0.35), own = peakOf(speedOf(s), s.ts, 0.35), t = m.has('fall') ? kickAsPlayed(m, player.KICK) : own; add(id, 'kick', [mk(t, 'kick')]); out.info['dhari.kick'] = { clipPeak: r3(own), asPlayed: r3(t) }; }
    for (const [clip, from] of [['dodge', T.anim.dodge.from], ['dodgeL', T.anim.dodge.from], ['dodgeB', T.anim.dodgeB.from]]) {
      if (!m.has(clip)) continue;
      const c = []; for (const [b, f] of [['LeftFoot', 'L'], ['RightFoot', 'R']]) for (const t of placements(m, clip, b, from, from + 0.6, 0.8, 0.12)) c.push(mkp(m, clip, t, f));
      c.sort((a, b) => a.t - b.t); if (c.length) add(id, clip, [c[0]]);
    }
    if (m.has('getup')) { const c = []; for (const [b, f] of [['LeftFoot', 'L'], ['RightFoot', 'R']]) for (const t of placements(m, 'getup', b, 0, null, 0.35, 0.12)) c.push(mkp(m, 'getup', t, f)); add(id, 'getup', c); }
    if (m.has('aim')) { const t = settle(m, 'aim', T.anim.aim.from, T.anim.aim.from + 1.4); if (t !== null) add(id, 'aim', [mk(t, 'handle')]); }
    if (m.has('reload')) add(id, 'reload', lows(m, 'reload').map(t => mk(t, 'reload')));
  }
  if (id === 'raider' || id === 'leader') {
    for (const [clip, c] of [['slash', CL.slash], ['slash2', CL.slash2], ['thrust', CL.thrust]]) { const t = hand(clip, c.from); if (t !== null) add(id, clip, [mk(t, 'swing')]); }
    { const t = hand('shove', CL.shove.from, 'LeftHand', 0.4); if (t !== null) add(id, 'shove', [mk(t, 'shove')]); }
    if (m.has('down')) add(id, 'down', [mk(hipsImpact(m, 'down', 0), 'fall')]);
    if (m.has('situp')) { const c = []; for (const [b, f] of [['LeftFoot', 'L'], ['RightFoot', 'R']]) for (const t of placements(m, 'situp', b, 0, null, 0.35, 0.12)) c.push(mkp(m, 'situp', t, f)); add(id, 'situp', c); }
  }
}
// combat-motion.mjs retargets the leader's shove without changing clip time.
if (MAN.models.dhari?.clips?.includes('shove') && out.models.leader?.shove)
  add('dhari', 'shove', out.models.leader.shove.map(mark => ({ ...mark })));
for (const [id, clips] of Object.entries(REQUIRED)) for (const c of clips) {
  const has = MAN.models[id] && (MAN.models[id].clips || []).includes(c);
  if (has && !(out.models[id] && out.models[id][c] && out.models[id][c].length)) errors.push(`${id}.${c}: a sound-bearing clip with no marker`);
}

// ------------------------------------------------------------------------------------------------ the one-shot files: peak delay, transients
const AL = req('./tools/audiolib.cjs');
const sound = {};
for (const [id, a] of Object.entries(MAN.audio)) {
  if (a.type === 'loop' || a.type === 'music') continue;
  const p = AL.decode(path.join(PUB, 'assets', a.url), { ch: 1 }), d = p.data[0], sr = p.sr, hop = Math.round(sr / 1000), win10 = Math.round(sr / 100), win5 = Math.round(sr / 200);
  const env = (W) => { const e = []; for (let i = 0; i + W <= d.length; i += hop) { let s = 0; for (let k = 0; k < W; k++) s += d[i + k] * d[i + k]; e.push(Math.sqrt(s / W)); } return e; };
  const e10 = env(win10), e5 = env(win5);
  let jm = 0; for (let j = 1; j < e10.length; j++) if (e10[j] > e10[jm]) jm = j;
  const pk = jm + 5;                                                       // ms: the loudest 10 ms frame's centre
  // transients: 5 ms envelope peaks ≥ 6 dB over the lowest point in the 40 ms before them, ≥ −20 dB under the file's maximum
  const mx5 = Math.max(...e5), tr = [];
  for (let j = 1; j < e5.length - 1; j++) {
    if (!(e5[j] >= e5[j - 1] && e5[j] > e5[j + 1]) || e5[j] < mx5 * 0.1) continue;
    let lo = e5[j]; for (let k = Math.max(0, j - 40); k < j; k++) lo = Math.min(lo, e5[k]);
    if (e5[j] >= lo * 2 || j < 3) { const t = j + 2.5; if (!tr.length || t - tr[tr.length - 1] > 25) tr.push(t); }
  }
  a.pk = pk; a.tr = tr.slice(0, 6).map(t => Math.round(t));
  sound[id] = { pk, tr: a.tr, dur: +(d.length / sr).toFixed(3), _e10: e10 };
}

// ------------------------------------------------------------------------------------------------ the sound map (event → layers)
const MAPP = path.join(GAME, 'assets-src/sound-map.json');
let sounds = null;
if (fs.existsSync(MAPP)) {
  const SM = JSON.parse(fs.readFileSync(MAPP, 'utf8'));
  sounds = {};
  const pool = base => Object.keys(MAN.audio).filter(k => k === base || (k.startsWith(base + '_') && /^\d+$/.test(k.slice(base.length + 1))));
  for (const [ev, def] of Object.entries(SM.events || {})) {
    const L = [];
    for (const l of def.layers || []) {
      // variants: a pool (sfx_foo_1..n) | one id | vars [{id, seg?}] (a play window per file)
      const vars = l.vars ? l.vars.map(v => ({ id: v.id, seg: v.seg || l.seg || null })) : (l.id ? [l.id] : pool(l.pool)).map(id => ({ id, seg: l.seg || null }));
      if (!vars.length || vars.some(v => !MAN.audio[v.id])) { errors.push(`sound-map ${ev}: no audio for ${l.id || l.pool || JSON.stringify(l.vars)}`); continue; }
      // the peak delay of each file inside its play window [seg0, seg1] (ms after the window start)
      const pks = vars.map(({ id, seg }) => { const S = sound[id]; if (!S) return 0; const a0 = seg ? Math.round(seg[0] * 1000) : 0, a1 = seg ? Math.round(seg[1] * 1000) : S._e10.length; let jm = a0; for (let j = a0; j < Math.min(a1, S._e10.length); j++) if (S._e10[j] > S._e10[jm]) jm = j; return jm + 5 - a0; });
      // a window keeps its file's loudness (the P6 per-category targets: momentary max): the gain it lost by the cut, ≤ +9 dB
      const gks = vars.map(({ id, seg }) => {
        if (!seg) return 1;
        const p = AL.decode(path.join(PUB, 'assets', MAN.audio[id].url), { ch: 1 }), a0 = Math.round(seg[0] * p.sr), a1 = Math.min(p.data[0].length, Math.round(seg[1] * p.sr));
        const w = p.data[0].subarray(a0, a1), full = AL.loudness(p).mmax, win = AL.loudness({ sr: p.sr, ch: 1, data: [w] }).mmax;
        let pf = 0, pw = 0; for (let i = 0; i < p.data[0].length; i++) pf = Math.max(pf, Math.abs(p.data[0][i])); for (let i = 0; i < w.length; i++) pw = Math.max(pw, Math.abs(w[i]));
        // …but a loud category (impact, gun) never above the whole file's own sample peak (a short window raised to its file's loudness
        // drove the limiter in the dense fight); the quiet ones (steps, pads) up to +6 dB
        const loud = MAN.audio[id].cat === 'impact' || MAN.audio[id].cat === 'gun', comp = Math.pow(10, Math.min(loud ? 9 : 6, Math.max(0, full - win)) / 20);
        return +Math.min(comp, loud ? (pw > 0 ? Math.max(1, pf / pw) : 1) : comp).toFixed(3);
      });
      const o = { p: l.id || l.pool || 'vars', ids: vars.map(v => v.id), pk: pks };
      if (gks.some(g => g !== 1)) o.gk = gks;
      if (l.vars && vars.some(v => v.seg)) o.segs = vars.map(v => v.seg); else if (l.seg) o.seg = l.seg;
      for (const k of ['gain', 'off', 'rate', 'j', 'g']) if (l[k] !== undefined) o[k] = l[k];
      L.push(o);
    }
    sounds[ev] = def.todo ? { L, todo: def.todo } : { L };
  }
}

// ------------------------------------------------------------------------------------------------ write
if (sounds) MAN.sounds = sounds;
MAN.markers = out.models;
fs.writeFileSync(MANP, JSON.stringify(MAN, null, 1));
for (const k in sound) delete sound[k]._e10;
fs.writeFileSync(path.join(PUB, 'assets/sound-markers.json'), JSON.stringify({ ...out, audio: sound }, null, 1));
const n = Object.values(out.models).reduce((a, c) => a + Object.values(c).reduce((b, l) => b + l.length, 0), 0);
console.log(`sound markers: ${n} contacts in ${Object.values(out.models).reduce((a, c) => a + Object.keys(c).length, 0)} clips · ${Object.keys(sound).length} one-shot peak delays${sounds ? ` · ${Object.keys(sounds).length} sound-map events` : ''}`);
if (errors.length) { for (const e of errors) console.error('FAIL', e); process.exitCode = 1; }
