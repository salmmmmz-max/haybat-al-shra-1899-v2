#!/usr/bin/env node
/**
 * Asset pipeline — هيبة الصحراء ١٨٩٩
 *
 * Reads game/assets.sources.json, downloads the raw generated files (cached in game/.cache/raw),
 * optimizes them and writes the shippable files + manifest into app/public/assets/.
 *
 *   node tools/assets.mjs            # process everything that is missing or changed
 *   node tools/assets.mjs --force    # reprocess all
 *   node tools/assets.mjs dhari tent # only these ids
 *
 * The SAME script runs locally and in the remote Higgsfield sandbox, so the binary outputs never
 * have to be copied between machines: both sides rebuild them from the same sources.
 *
 * Models
 *   - "prop" / "quadruped": static meshes. Normalized so that the manifest carries the transform
 *     needed to put the model on the ground (y=0), centered, facing +Z, at its real-world size.
 *   - "humanoid": rigged GLB (+ extra single-clip GLBs merged in by node name). Never re-scaled:
 *     the manifest carries height + clip names.
 *   - "animal" (P6-ANIMALS): the camel / wolf rigged, skinned and keyed by our own Blender scripts (game/tools/blender/rig_*.py →
 *     the committed game/assets-src/animals/<id>_rigged.glb, already in body space: metres, on y = 0, centred, facing +Z). The same
 *     animated path as a humanoid (skinned clone with userData.animations); the texture is the raw source's (`src`), so the shipped
 *     look is unchanged; a channel that never leaves the rest pose is dropped (the clip then leaves that bone to the game's solver /
 *     look / spring chain, critique M7); every clip must start at t = 0 (Blender's export_anim_slide_to_zero, Nit 1).
 * Textures are resized + converted to WebP (EXT_texture_webp); geometry is meshopt-compressed.
 * A source entry's JSON is its stamp: `"pipe"` is a marker bumped when this script's processing of the entry changes, so a
 * plain run rebuilds exactly those files ("p1": retargeted / made clips, seam-clean prop LOD).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, resample, textureCompress, meshopt, getBounds, weld, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import { inspectGlb, pinProblems } from './glbcheck.mjs';
import { renderAir } from './air-foley.mjs';
import { shapeFootFoley } from './foot-foley.mjs';
import { renderRecording, finishRecording, recordingFingerprint } from './recorded-audio.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.resolve(__dirname, '..');
const OUT = path.resolve(GAME, '../app/public/assets');
const RAW = path.join(GAME, '.cache/raw');
const SRC = JSON.parse(fs.readFileSync(path.join(GAME, 'assets.sources.json'), 'utf8'));
const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const ONLY = args.filter(a => !a.startsWith('--'));

fs.mkdirSync(RAW, { recursive: true });
for (const d of ['models', 'tex', 'audio', 'img']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
/**
 * p4_base OSS-02 — pinned to what three r170 decodes: EXT_meshopt_compression (gltf-transform 4.x) with vertex codec v0. Every
 * glTF stream is encoded with version 0 explicitly (meshoptimizer ≥ 0.23 makes v1 the default elsewhere; r170 rejects a v1 vertex
 * stream), and every model is checked before it is written (tools/glbcheck.mjs; test: tests/unit/glb_meshopt.test.js, T50).
 */
const MeshoptEncoderV0 = Object.assign(Object.create(MeshoptEncoder), {
  encodeGltfBuffer: (source, count, size, mode) => MeshoptEncoder.encodeGltfBuffer(source, count, size, mode, 0),
});
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoderV0, 'meshopt.decoder': MeshoptDecoder });

function fetchRaw(name, src) {
  const url = /^https?:/.test(src) ? src : SRC.cdn + src;
  const file = path.join(RAW, name), side = file + '.src';
  // p6_motion: the cache is keyed by name — a name re-pointed to another file (a clip renamed / replaced) is fetched again; the
  // sidecar remembers the source (files cached before it existed are taken as matching and get one)
  const stale = fs.existsSync(side) && fs.readFileSync(side, 'utf8') !== src;
  if (stale || !fs.existsSync(file) || fs.statSync(file).size === 0) {
    process.stdout.write(`  ↓ ${name}\n`);
    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', file, url], { stdio: 'inherit' });
  }
  if (!fs.existsSync(side) || stale) fs.writeFileSync(side, src);
  return file;
}
const want = id => ONLY.length === 0 || ONLY.includes(id);
const r3 = v => Math.round(v * 1000) / 1000;

const manifestPath = path.join(OUT, 'manifest.json');
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
manifest.models ??= {}; manifest.textures ??= {}; manifest.audio ??= {}; manifest.images ??= {};

// quaternions [x, y, z, w]
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qconj = a => [-a[0], -a[1], -a[2], a[3]];
const qrot = (q, v) => qmul(qmul(q, [v[0], v[1], v[2], 0]), qconj(q)).slice(0, 3);
/** rest (bind) rotation of a node in scene space: the files keep their nodes in the bind pose (checked against the skins' inverse bind matrices) */
const restRot = n => { let q = [0, 0, 0, 1]; for (let p = n; p; p = p.getParentNode()) q = qmul(p.getRotation(), q); return q; };

/**
 * Copy every animation of `from` into `into`, matching channels to nodes by NAME — retargeted (أ١/أ٢).
 * Each clip came from its own auto-rigging run: same bone names, but different rest orientations (فهيد's Head ≈ 120° off
 * in idle/sit/wave, مانع's ≈ 50°), so a local rotation copied verbatim bends the base mesh. A track is re-expressed so
 * the bone keeps the SAME world rotation relative to its rest as on the source rig: with C = R_rest_src⁻¹ · R_rest_base
 * (rest rotations in scene space), q_base = C_parent⁻¹ · q_src · C (exact for LINEAR keys: a constant left/right product
 * commutes with slerp). The root translation keeps its motion relative to the rest, scaled by the ratio of hip heights.
 */
function mergeClip(into, from, clipName) {
  const nodesByName = new Map(into.getRoot().listNodes().map(n => [n.getName(), n]));
  const srcByName = new Map(from.getRoot().listNodes().map(n => [n.getName(), n]));
  const buffer = into.getRoot().listBuffers()[0];
  const joints = new Set(into.getRoot().listSkins().flatMap(sk => sk.listJoints()));
  const corr = name => {                          // C for a node name (identity when the source has no such node)
    const t = nodesByName.get(name), s = srcByName.get(name);
    return t && s ? qmul(qconj(restRot(s)), restRot(t)) : [0, 0, 0, 1];
  };
  for (const anim of from.getRoot().listAnimations()) {
    const out = into.createAnimation(clipName);
    for (const ch of anim.listChannels()) {
      const target = ch.getTargetNode(); const s = ch.getSampler();
      if (!target || !s) continue;
      const node = nodesByName.get(target.getName());
      if (!node) continue;
      const arr = s.getOutput().getArray().slice();
      const path = ch.getTargetPath(), parent = node.getParentNode();
      if (path === 'rotation') {
        const C = corr(node.getName()), Pi = qconj(parent ? corr(parent.getName()) : [0, 0, 0, 1]);
        for (let i = 0; i < arr.length; i += 4) {
          const q = qmul(qmul(Pi, [arr[i], arr[i + 1], arr[i + 2], arr[i + 3]]), C), l = Math.hypot(...q) || 1;
          for (let k = 0; k < 4; k++) arr[i + k] = q[k] / l;
        }
      } else if (path === 'translation' && parent && !joints.has(parent)) {   // the root bone (other bones' translations are dropped in sanitizeClips)
        const Ts = target.getTranslation(), Tt = node.getTranslation(), Pi = qconj(corr(parent.getName()));
        const ys = target.getWorldMatrix()[13], yt = node.getWorldMatrix()[13], k = ys > 1e-6 && yt > 1e-6 ? yt / ys : 1;
        for (let i = 0; i < arr.length; i += 3) {
          const d = qrot(Pi, [arr[i] - Ts[0], arr[i + 1] - Ts[1], arr[i + 2] - Ts[2]]);
          for (let j = 0; j < 3; j++) arr[i + j] = Tt[j] + k * d[j];
        }
      }
      const input = into.createAccessor().setType('SCALAR').setArray(s.getInput().getArray().slice()).setBuffer(buffer);
      const output = into.createAccessor().setType(s.getOutput().getType()).setArray(arr).setBuffer(buffer);
      const sampler = into.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(s.getInterpolation());
      out.addSampler(sampler);
      out.addChannel(into.createAnimationChannel().setTargetNode(node).setTargetPath(ch.getTargetPath()).setSampler(sampler));
    }
  }
}

// ---- skeleton helpers (rest = the nodes' own TRS; scene space in metres) ----------------------------------------------
function skelOf(doc) {
  const nodes = doc.getRoot().listNodes(), idx = new Map(nodes.map((n, i) => [n, i]));
  const S = nodes.map(n => ({ node: n, name: n.getName(), p: n.getParentNode() ? idx.get(n.getParentNode()) : -1,
    t: new THREE.Vector3().fromArray(n.getTranslation()), r: new THREE.Quaternion().fromArray(n.getRotation()), s: new THREE.Vector3().fromArray(n.getScale()) }));
  return { S, by: Object.fromEntries(S.map((s, i) => [s.name, i])) };
}
const restLocals = K => K.S.map(s => ({ t: s.t.clone(), r: s.r.clone(), s: s.s.clone() }));
function fkWorld(K, L) {
  const W = new Array(K.S.length);
  const get = i => { if (W[i]) return W[i]; const m = new THREE.Matrix4().compose(L[i].t, L[i].r, L[i].s), p = K.S[i].p; return (W[i] = p >= 0 ? get(p).clone().multiply(m) : m); };
  for (let i = 0; i < K.S.length; i++) get(i);
  return W;
}
const wpos = (W, i) => new THREE.Vector3().setFromMatrixPosition(W[i]);
const wrot = (W, i) => { const q = new THREE.Quaternion(); W[i].decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q; };
const frameQ = (u, n) => {               // rotation whose basis is [u, n ⟂ u, u × n]
  const a = u.clone().normalize(), b = n.clone().addScaledVector(a, -n.dot(a)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(a, b, a.clone().cross(b)));
};
/** world rotation that turns the rest frame (u0, n0) of a bone into (u1, n1), applied to its rest world rotation */
const aimQ = (rest, u0, n0, u1, n1) => frameQ(u1, n1).multiply(frameQ(u0, n0).invert()).multiply(rest);
/** set node i's local rotation so that its world rotation becomes q (parents' world matrices from the pose L) */
const setWorldRot = (K, L, i, q) => { const W = fkWorld(K, L), p = K.S[i].p; L[i].r.copy(p >= 0 ? wrot(W, p).invert().multiply(q) : q); };
const dirY = (x, z, y) => { const h = Math.sqrt(Math.max(0, 1 - y * y)), l = Math.hypot(x, z) || 1; return new THREE.Vector3(x / l * h, y, z / l * h); };
function sampleRot(ch, t, out) {
  const inp = ch.inp, o = ch.out, n = inp.length; let i = 0; while (i < n - 2 && inp[i + 1] <= t) i++;
  const j = Math.min(n - 1, i + 1), u = j === i ? 0 : Math.min(1, Math.max(0, (t - inp[i]) / (inp[j] - inp[i])));
  return out.set(o[i * 4], o[i * 4 + 1], o[i * 4 + 2], o[i * 4 + 3]).slerp(_sq.set(o[j * 4], o[j * 4 + 1], o[j * 4 + 2], o[j * 4 + 3]), u);
}
const _sq = new THREE.Quaternion();
const SIDES = [['Left', 1], ['Right', -1]];   // actor space: faces +Z, its left = +X

/**
 * أ٣/ج٤ · P1-10: seated clips synthesized for EVERY humanoid from its own skeleton (code, no generated asset):
 *   'sit'  — the Bedouin cross-legged sit (تربّع) on the ground: thighs out and forward, shins crossed in front (left in
 *            front, a little higher), feet tucked, hips ≈ 0.16 m above the sand, upright back, hands resting on the knees.
 *   'ride' — astride a saddle (the V01 leg directions, back 6° behind vertical), both hands on the saddle front.
 * Spine / neck / head breathe and look around with the character's own idle (keyed at its times; the arms are solved
 * per key so the hands stay put while the chest moves). They replace the generated Chair_Sit_Idle clip, whose chair legs
 * sank 23–55 cm into the sand, whose torso bowed ≈ 50° for 7 of its 10.7 s, and whose hands were up at the face on a
 * camel — and give مسفر and موضي (no sit clip at all: they stood 0.6 m deep in the sand / in the saddle) a real seat.
 */
const SEAT = {
  sit: { up: 0.095, lean: 0, legs: { Left: { out: 0.6, fwd: 0.82, knee: 0.14, back: 0.36, ankle: 0.1 }, Right: { out: 0.6, fwd: 0.66, knee: 0.12, back: 0.4, ankle: 0.07 } } },
  ride: { seat: 0.1, lean: 0.1, thigh: [0.78, -0.45, 0.43], shin: [0.28, -0.96, 0.02] },
};
function synthSeated(doc, idleName = 'idle') {
  const anims = doc.getRoot().listAnimations(), idle = anims.find(a => a.getName() === idleName) || anims[0];
  if (!idle) return false;
  const K = skelOf(doc), B = K.by, need = ['Hips', 'Spine02', 'neck', ...SIDES.flatMap(([s]) => [s + 'UpLeg', s + 'Leg', s + 'Foot', s + 'Arm', s + 'ForeArm', s + 'Hand'])];
  if (need.some(n => B[n] === undefined)) return false;
  const L0 = restLocals(K), W0 = fkWorld(K, L0), Z = new THREE.Vector3(0, 0, 1);
  const legLen = s => wpos(W0, B[s + 'Leg']).distanceTo(wpos(W0, B[s + 'UpLeg'])) + wpos(W0, B[s + 'Foot']).distanceTo(wpos(W0, B[s + 'Leg']));
  const sc = (legLen('Left') + legLen('Right')) / 2 / 0.86;            // 1 = adult legs (فهيد ≈ 0.7)
  // rest frames: leg bones (u along the bone, n = the front: kneecap / shin), arms (n = palm, found on the mesh)
  const restDir = (a, b) => wpos(W0, B[b]).sub(wpos(W0, B[a])).normalize();
  const palm = palmNormals(doc, K, W0);
  // idle tracks (rotation) of the upper body, keyed at the idle's own times
  const idleCh = new Map(); let times = null;
  for (const ch of idle.listChannels()) {
    if (ch.getTargetPath() !== 'rotation' || !ch.getTargetNode()) continue;
    const i = B[ch.getTargetNode().getName()]; if (i === undefined) continue;
    idleCh.set(i, { inp: ch.getSampler().getInput().getArray(), out: ch.getSampler().getOutput().getArray() });
    if (!times) times = ch.getSampler().getInput().getArray();
  }
  if (!times) return false;
  const UPPER =['Spine02', 'Spine01', 'Spine', 'neck', 'Head', 'LeftShoulder', 'RightShoulder'].map(n => B[n]).filter(i => i !== undefined);
  const ARMS = SIDES.flatMap(([s]) => [B[s + 'Arm'], B[s + 'ForeArm'], B[s + 'Hand']]);
  const buffer = doc.getRoot().listBuffers()[0];
  const acc = (arr, type) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);

  for (const a of anims) if (a.getName() === 'sit' || a.getName() === 'ride') { a.listChannels().forEach(c => c.dispose()); a.listSamplers().forEach(x => x.dispose()); a.dispose(); }   // samplers too, or prune() keeps their data
  for (const kind of ['sit', 'ride']) {
    const P = SEAT[kind], L = restLocals(K), hips = B.Hips;
    // hips: rest rotation (upright); 'sit' lowers the hip joints to P.up·sc above the sand; 'ride' puts the Hips joint
    // P.seat above the clip origin (= the saddle point), so mounting arcs carry the seat height with the clip blend
    // instead of a smoothed offset (humanoid.js only centres the hips on the saddle)
    const dy = kind === 'sit' ? P.up * sc - (wpos(W0, B.LeftUpLeg).y + wpos(W0, B.RightUpLeg).y) / 2 : P.seat - wpos(W0, hips).y;
    const Wp = K.S[hips].p >= 0 ? W0[K.S[hips].p] : new THREE.Matrix4();
    L[hips].t.copy(wpos(W0, hips).add(new THREE.Vector3(0, dy, 0)).applyMatrix4(Wp.clone().invert()));
    const W1 = fkWorld(K, L), knee = {}, hipJ = {};
    for (const [s, side] of SIDES) {
      const H = wpos(W1, B[s + 'UpLeg']), l1 = wpos(W0, B[s + 'Leg']).distanceTo(wpos(W0, B[s + 'UpLeg'])), l2 = wpos(W0, B[s + 'Foot']).distanceTo(wpos(W0, B[s + 'Leg']));
      let dT, dS;
      if (kind === 'sit') {
        const g = P.legs[s];
        dT = dirY(g.out * side, g.fwd, Math.max(-0.6, Math.min(0.6, (g.knee * sc - H.y) / l1)));
        const Kp = H.clone().addScaledVector(dT, l1);
        dS = dirY(-side, -g.back, Math.max(-0.6, Math.min(0.6, (g.ankle * sc - Kp.y) / l2)));
      } else { dT = new THREE.Vector3(P.thigh[0] * side, P.thigh[1], P.thigh[2]).normalize(); dS = new THREE.Vector3(P.shin[0] * side, P.shin[1], P.shin[2]).normalize(); }
      const h = dT.clone().cross(dS).normalize();
      setWorldRot(K, L, B[s + 'UpLeg'], aimQ(wrot(W0, B[s + 'UpLeg']), restDir(s + 'UpLeg', s + 'Leg'), Z, dT, dT.clone().cross(h)));
      setWorldRot(K, L, B[s + 'Leg'], aimQ(wrot(W0, B[s + 'Leg']), restDir(s + 'Leg', s + 'Foot'), Z, dS, dS.clone().cross(h)));
      hipJ[s] = H; knee[s] = H.clone().addScaledVector(dT, l1);
    }
    // per idle key: upper body from the idle, the back set upright (ride: reclined), hands placed by two-bone IK
    const keys = new Map([...UPPER, ...ARMS].map(i => [i, new Float32Array(times.length * 4)]));
    const q = new THREE.Quaternion(), hipsW = wpos(W1, hips);
    for (let k = 0; k < times.length; k++) {
      for (const i of UPPER) { const ch = idleCh.get(i); if (ch) sampleRot(ch, times[k], L[i].r); }
      let W = fkWorld(K, L);
      const back = wpos(W, B.neck).sub(wpos(W, hips)).normalize(), want = new THREE.Vector3(0, Math.cos(P.lean), -Math.sin(P.lean));
      setWorldRot(K, L, B.Spine02, q.setFromUnitVectors(back, want).multiply(wrot(W, B.Spine02)));
      W = fkWorld(K, L);
      for (const [s, side] of SIDES) {
        const T = kind === 'sit'
          ? knee[s].clone().lerp(hipJ[s], 0.22).add(new THREE.Vector3(-0.02 * side, 0.075 * sc, 0))          // on the thigh, just behind the knee
          : hipsW.clone().add(new THREE.Vector3(0.12 * side * sc, 0.1 * sc, 0.3 * sc));                    // saddle front, below the chest
        armIK(K, L, B, s, side, T, new THREE.Vector3(side, -0.3, -0.7), palm[s], W0, kind === 'sit' ? new THREE.Vector3(0.25 * side, -1, 0.1) : new THREE.Vector3(0.3 * side, -1, 0.2));
      }
      for (const [i, arr] of keys) L[i].r.toArray(arr, k * 4);
    }
    const anim = doc.createAnimation(kind), t2 = new Float32Array([0, times[times.length - 1]]);
    const add = (node, path, input, arr, type) => { const smp = doc.createAnimationSampler().setInput(input).setOutput(acc(arr, type)).setInterpolation('LINEAR'); anim.addSampler(smp); anim.addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(smp)); };
    const in2 = acc(t2, 'SCALAR'), inN = acc(new Float32Array(times), 'SCALAR');
    const two = v => { const a = new Float32Array(v.length * 2); a.set(v, 0); a.set(v, v.length); return a; };
    add(K.S[hips].node, 'translation', in2, two(L[hips].t.toArray()), 'VEC3');
    for (const n of ['Hips', ...SIDES.flatMap(([s]) => [s + 'UpLeg', s + 'Leg', s + 'Foot', s + 'ToeBase'])]) if (B[n] !== undefined) add(K.S[B[n]].node, 'rotation', in2, two(L[B[n]].r.toArray()), 'VEC4');
    for (const [i, arr] of keys) add(K.S[i].node, 'rotation', inN, arr, 'VEC4');
  }
  return true;
}
/** Fold the hem against the sand in the generated ground sit. Each helper follows its
 * parent exactly outside that clip, so a walking, lying or mounted robe keeps its weights. */
function fitSeatedHem(doc) {
  const K = skelOf(doc), pose = restLocals(K);
  const sit = doc.getRoot().listAnimations().find(a => a.getName() === 'sit');
  for (const ch of channelsOf(sit, K)) sampleInto(ch, 0, pose);
  const world = fkWorld(K, pose), skin = doc.getRoot().listSkins()[0];
  const inverse = skin.getInverseBindMatrices(), joints = skin.listJoints().slice();
  const transforms = joints.map((j, i) => world[K.by[j.getName()]].clone().multiply(new THREE.Matrix4().fromArray(inverse.getElement(i, []))));
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const pos = prim.getAttribute('POSITION'), weight = prim.getAttribute('WEIGHTS_0'), index = prim.getAttribute('JOINTS_0');
  const heights = [], weights = [], bones = [], v = new THREE.Vector3(), xyz = [];
  function heightAt(i) {
    pos.getElement(i, xyz); index.getElement(i, bones); weight.getElement(i, weights);
    let y = 0;
    for (let j = 0; j < 4; j++) y += v.fromArray(xyz).applyMatrix4(transforms[bones[j]]).y * weights[j];
    return y;
  }
  for (let i = 0; i < pos.getCount(); i++) heights.push(heightAt(i));
  const sorted = heights.slice().sort((a, b) => a - b);
  // The lowest folds meet the broad support area of the seated garment. The helper
  // travel is shared by vertex weight, so each fold moves only by its own deficit.
  const floor = sorted[Math.floor(sorted.length * 0.015)], stroke = 0.18;
  const helpers = new Map(), binds = Array.from(inverse.getArray());
  const time = sit.listSamplers()[0].getInput();
  for (let i = 0; i < heights.length; i++) {
    const lift = floor - heights[i];
    if (lift <= 0) continue;
    weight.getElement(i, weights); index.getElement(i, bones);
    const free = weights.indexOf(0);
    let parent = -1, bestError = lift;
    for (let slot = 0; slot < 4; slot++) {
      if (!weights[slot] || !/^(Left|Right)(UpLeg|Leg|Foot)$/.test(joints[bones[slot]].getName())) continue;
      if (free >= 0) {
        if (parent < 0 || weights[slot] > weights[parent]) parent = slot;
      } else {
        // Four influences are already used. Moving an entire existing influence to
        // its child keeps that vertex identical in all the other clips.
        const error = Math.abs(weights[slot] * stroke - lift);
        if (error < bestError) { bestError = error; parent = slot; }
      }
    }
    if (parent < 0) continue;
    const joint = bones[parent];
    if (!helpers.has(joint)) {
      const name = joints[joint].getName(), child = doc.createNode(name.replace(/Leg$/, '') + 'HemLeg');
      joints[joint].addChild(child); skin.addJoint(child); helpers.set(joint, skin.listJoints().length - 1);
      binds.push(...inverse.getElement(joint, []));
      const inv = world[K.by[name]].clone().invert();
      const step = new THREE.Vector3(0, stroke, 0).applyMatrix4(inv).sub(new THREE.Vector3().applyMatrix4(inv)).toArray();
      const values = new Float32Array(time.getCount() * 3);
      for (let k = 0; k < time.getCount(); k++) values.set(step, k * 3);
      const out = doc.createAccessor().setBuffer(inverse.getBuffer()).setType('VEC3').setArray(values);
      const sampler = doc.createAnimationSampler().setInput(time).setOutput(out);
      sit.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(child).setTargetPath('translation').setSampler(sampler));
    }
    if (free < 0) bones[parent] = helpers.get(joint);
    else {
      const transfer = Math.min(weights[parent], lift / stroke);
      weights[parent] -= transfer; weights[free] = transfer; bones[free] = helpers.get(joint);
    }
    weight.setElement(i, weights); index.setElement(i, bones);
  }
  inverse.setArray(new Float32Array(binds));
}
/** palm normal of each hand in the rest pose: the hand's vertices (skin weight > 0.5) are flattest across the palm; the
 *  sign is chosen to face down / toward the body (the A-pose palms face the thighs) */
function palmNormals(doc, K, W0) {
  const out = { Left: new THREE.Vector3(-1, -1, 0).normalize(), Right: new THREE.Vector3(1, -1, 0).normalize() };
  const prim = doc.getRoot().listMeshes()[0]?.listPrimitives()[0], skin = doc.getRoot().listSkins()[0];
  if (!prim || !skin) return out;
  const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), Wt = prim.getAttribute('WEIGHTS_0'); if (!P || !J || !Wt) return out;
  const joints = skin.listJoints().map(j => j.getName()), v = [0, 0, 0], jj = [0, 0, 0, 0], ww = [0, 0, 0, 0];
  for (const [s, side] of SIDES) {
    const ji = joints.indexOf(s + 'Hand'); if (ji < 0) continue;
    const pts = [];
    for (let i = 0; i < P.getCount(); i++) { J.getElement(i, jj); Wt.getElement(i, ww); const k = jj.indexOf(ji); if (k >= 0 && ww[k] > 0.5) { P.getElement(i, v); pts.push(new THREE.Vector3(...v)); } }
    if (pts.length < 20) continue;
    const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
    const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const p of pts) { const d = p.clone().sub(c), a = d.toArray(); for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) m[r * 3 + q] += a[r] * a[q]; }
    // smallest eigenvector by inverse power iteration on (M + εI)
    const M = new THREE.Matrix3().set(...m), e = (m[0] + m[4] + m[8]) * 1e-4; M.elements[0] += e; M.elements[4] += e; M.elements[8] += e; M.invert();
    let n = new THREE.Vector3(0.3, -0.8, 0.5); for (let it = 0; it < 60; it++) n.applyMatrix3(M).normalize();
    if (n.dot(new THREE.Vector3(-0.7 * side, -0.7, 0)) < 0) n.negate();
    out[s] = n;
  }
  return out;
}
/** two-bone IK (Arm → ForeArm → Hand) to the wrist target T, elbow toward `pole`; the forearm and hand turn the palm
 *  toward `palmTo` (no candy-wrapper twist between them); the upper arm's front follows the elbow hinge */
function armIK(K, L, B, s, side, T, pole, palm0, W0, palmTo) {
  const A = B[s + 'Arm'], F = B[s + 'ForeArm'], Hd = B[s + 'Hand'];
  let W = fkWorld(K, L);
  const S = wpos(W, A), a = wpos(W0, F).distanceTo(wpos(W0, A)), b = wpos(W0, Hd).distanceTo(wpos(W0, F));
  const d0 = T.clone().sub(S), d = Math.min(d0.length(), (a + b) * 0.995), dir = d0.normalize();
  const cosA = Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d))), perp = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const E = S.clone().addScaledVector(dir, a * cosA).addScaledVector(perp, a * Math.sqrt(1 - cosA * cosA)), Wr = S.clone().addScaledVector(dir, d);
  const uA = E.clone().sub(S).normalize(), uF = Wr.clone().sub(E).normalize(), h = uA.clone().cross(uF).normalize();
  const rA = wpos(W0, F).sub(wpos(W0, A)).normalize(), rF = wpos(W0, Hd).sub(wpos(W0, F)).normalize();
  setWorldRot(K, L, A, aimQ(wrot(W0, A), rA, new THREE.Vector3(0, 0, 1), uA, h.lengthSq() > 1e-6 ? h.clone().cross(uA) : new THREE.Vector3(0, 0, 1)));
  const pt = palmTo.clone().normalize();
  setWorldRot(K, L, F, aimQ(wrot(W0, F), rF, palm0, uF, pt));
  const uH = uF.clone().addScaledVector(pt, 0.35).normalize();          // the wrist bends the hand a little toward the palm side
  setWorldRot(K, L, Hd, aimQ(wrot(W0, Hd), rF, palm0, uH, pt));
}

/** sample a channel {i, path, inp, out} at time t into the pose L (LINEAR keys) */
function sampleInto(c, t, L) {
  if (c.path === 'rotation') return sampleRot(c, t, L[c.i].r);
  if (c.path !== 'translation') return;
  const inp = c.inp, o = c.out, n = inp.length; let i = 0; while (i < n - 2 && inp[i + 1] <= t) i++;
  const j = Math.min(n - 1, i + 1), u = j === i ? 0 : Math.min(1, Math.max(0, (t - inp[i]) / (inp[j] - inp[i])));
  L[c.i].t.set(o[i * 3] + (o[j * 3] - o[i * 3]) * u, o[i * 3 + 1] + (o[j * 3 + 1] - o[i * 3 + 1]) * u, o[i * 3 + 2] + (o[j * 3 + 2] - o[i * 3 + 2]) * u);
}
const channelsOf = (anim, K) => anim.listChannels().filter(c => c.getTargetNode() && K.by[c.getTargetNode().getName()] !== undefined)
  .map(c => ({ i: K.by[c.getTargetNode().getName()], path: c.getTargetPath(), smp: c.getSampler(), inp: c.getSampler().getInput().getArray(), out: c.getSampler().getOutput().getArray() }));
/** replace a channel's keys: times (seconds) and values (Float32Array, 4 or 3 per key) */
function setKeys(doc, c, times, vals) {
  c.smp.setInput(doc.createAccessor().setType('SCALAR').setArray(new Float32Array(times)).setBuffer(c.smp.getInput().getBuffer()));
  c.smp.setOutput(doc.createAccessor().setType(c.smp.getOutput().getType()).setArray(new Float32Array(vals)).setBuffer(c.smp.getOutput().getBuffer()));
}

/**
 * p6_motion: cut every clip of a single-clip file to [t0, t1] (exact boundary values sampled, times start at 0) — a long library
 * clip keeps only the part the game plays (Stand_Up1 lies 1.8 s before it moves: the get-up is its 1.8 → 6.1 s).
 */
function trimAnim(doc, [t0, t1]) {
  const K = skelOf(doc);
  for (const anim of doc.getRoot().listAnimations()) {
    for (const c of channelsOf(anim, K)) {
      const w = c.path === 'rotation' ? 4 : 3, L = restLocals(K), times = [], vals = [];
      const at = t => { sampleInto(c, t, L); const v = w === 4 ? L[c.i].r.toArray() : L[c.i].t.toArray(); times.push(t - t0); vals.push(...v); };
      at(t0);
      for (let k = 0; k < c.inp.length; k++) if (c.inp[k] > t0 + 1e-4 && c.inp[k] < t1 - 1e-4) at(c.inp[k]);
      at(Math.min(t1, c.inp[c.inp.length - 1]));
      setKeys(doc, c, times, vals);
    }
  }
}

/**
 * p6_motion: mirror every clip left ↔ right (the YZ plane of the rig, which faces +Z with its left on +X). Each bone takes the
 * world rotation-from-rest of its mirror bone (Left* ↔ Right*), reflected: D'(b) = M · D(mate b) · M with q → (x, −y, −z, w); the
 * local rotations are rebuilt top-down from those world rotations on the bone's OWN rest, so an auto-rig whose two sides have
 * slightly different bone rolls still mirrors exactly. The hips' travel from rest is reflected in x. Used where the library only
 * has the motion on the wrong side: Block8's recoil throws the left arm (the sword is in the right hand), Stand_Dodge leans
 * only to the right (the left dodge is its mirror).
 */
function mirrorAnim(doc) {
  const K = skelOf(doc), B = K.by, N = K.S.length, L0 = restLocals(K), W0 = fkWorld(K, L0);
  const restQ = K.S.map((s, i) => wrot(W0, i)), restQi = restQ.map(q => q.clone().invert());
  const mate = K.S.map(s => { const n = s.name, m = n.startsWith('Left') ? 'Right' + n.slice(4) : n.startsWith('Right') ? 'Left' + n.slice(5) : n; return B[m] ?? B[n]; });
  const hips = B.Hips, hp = K.S[hips].p, Pw = hp >= 0 ? W0[hp].clone().invert() : new THREE.Matrix4(), h0 = wpos(W0, hips);
  for (const anim of doc.getRoot().listAnimations()) {
    const chans = channelsOf(anim, K), set = new Set(chans.map(c => c.i));
    const times = [...new Set(chans.flatMap(c => Array.from(c.inp)))].sort((a, b) => a - b);
    const outR = new Map(chans.filter(c => c.path === 'rotation').map(c => [c.i, []])), outT = [];
    const D = new Array(N), Wq = new Array(N), q = new THREE.Quaternion();
    for (const t of times) {
      const L = restLocals(K); for (const c of chans) sampleInto(c, t, L);
      const W = fkWorld(K, L);
      for (let i = 0; i < N; i++) D[i] = wrot(W, i).multiply(restQi[i]);
      for (let i = 0; i < N; i++) Wq[i] = null;
      const worldOf = i => {                                          // mirrored world rotation of bone i (animated bones only)
        if (Wq[i]) return Wq[i];
        if (!set.has(i) || !outR.has(i)) { const p = K.S[i].p; return (Wq[i] = (p >= 0 ? worldOf(p).clone() : new THREE.Quaternion()).multiply(L0[i].r)); }
        const d = D[mate[i]]; q.set(d.x, -d.y, -d.z, d.w);
        return (Wq[i] = q.clone().multiply(restQ[i]));
      };
      for (const [i, arr] of outR) {
        const p = K.S[i].p, pw = p >= 0 ? worldOf(p) : new THREE.Quaternion();
        arr.push(...pw.clone().invert().multiply(worldOf(i)).normalize().toArray());
      }
      const hw = wpos(W, hips).sub(h0); hw.x = -hw.x;
      outT.push(...h0.clone().add(hw).applyMatrix4(Pw).toArray());
    }
    for (const c of chans) {
      if (c.path === 'rotation' && outR.has(c.i)) setKeys(doc, c, times, outR.get(c.i));
      else if (c.path === 'translation' && c.i === hips) setKeys(doc, c, times, outT);
    }
  }
}

/** p6_motion: turn the whole clip about the vertical by `deg` (+ = toward the rig's left): Side_Shot kneels and turns round to
 *  aim behind itself (its gun line at the hold points 157° to the right) — yawed, its hold aims along the actor's facing */
function rotateAnim(doc, deg) {
  const K = skelOf(doc), hips = K.by.Hips, p = K.S[hips].p, W0 = fkWorld(K, restLocals(K));
  const Pm = p >= 0 ? W0[p].clone() : new THREE.Matrix4(), Pmi = Pm.clone().invert(), Pq = p >= 0 ? wrot(W0, p) : new THREE.Quaternion();
  const Ry = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), deg * Math.PI / 180), C = Pq.clone().invert().multiply(Ry).multiply(Pq);
  const My = new THREE.Matrix4().makeRotationFromQuaternion(Ry), v = new THREE.Vector3(), q = new THREE.Quaternion();
  for (const anim of doc.getRoot().listAnimations()) for (const c of channelsOf(anim, K)) {
    if (c.i !== hips) continue;
    const o = c.out.slice();
    if (c.path === 'rotation') for (let k = 0; k < o.length; k += 4) { q.fromArray(o, k).premultiply(C).normalize().toArray(o, k); }
    else if (c.path === 'translation') for (let k = 0; k < o.length; k += 3) { v.fromArray(o, k).applyMatrix4(Pm).applyMatrix4(My).applyMatrix4(Pmi).toArray(o, k); }
    c.smp.getOutput().setArray(o);
  }
}

/** p6_motion: the hips' horizontal travel from the clip's first key, in metres of the rig's facing frame (+Z forward, +X its
 *  left), every 1/15 s: [[t, x, z], …] — the game replays it on the actor's root where the clip's own steps must not slide
 *  (the get-up's hips move ≈ 0.8 m toward the feet as he rises; the pipeline pins them in place) */
function rootCurve(doc) {
  const K = skelOf(doc), hips = K.by.Hips, anim = doc.getRoot().listAnimations()[0]; if (!anim) return [];
  const chans = channelsOf(anim, K), tr = chans.find(c => c.i === hips && c.path === 'translation'); if (!tr) return [];
  const T = tr.inp[tr.inp.length - 1], out = []; let x0 = 0, z0 = 0;
  for (let k = 0; k <= Math.ceil(T * 15); k++) {
    const t = Math.min(T, k / 15), L = restLocals(K); sampleInto(tr, t, L);
    const p = wpos(fkWorld(K, L), hips); if (k === 0) { x0 = p.x; z0 = p.z; }
    out.push([r3(t), r3(p.x - x0), r3(p.z - z0)]);
  }
  return out;
}

/**
 * ج٣: Dhari's kneel ('Kneel_on_One_Knee_and_Stand') starts kneeling (0–0.45 s), then stands up (to ≈ 1.35 s): a held kneel
 * ended standing while the game thought he knelt (track inspection, the wolf-bite knockdown). The clip is rebuilt as that
 * rise played backwards — a kneel-down, sped up 1.4× (≈ 0.65 s) — followed by the kneeling plateau; humanoid.js holds the
 * last frame until the game asks for another clip.
 */
function kneelDownAndHold(doc, name = 'kneel', speed = 1.4) {
  const anim = doc.getRoot().listAnimations().find(a => a.getName() === name); if (!anim) return false;
  const K = skelOf(doc), hips = K.by.Hips, chans = channelsOf(anim, K), tr = chans.find(c => c.i === hips && c.path === 'translation');
  if (!tr) return false;
  const L = restLocals(K), ys = [];
  for (let k = 0; k < tr.inp.length; k++) { sampleInto(tr, tr.inp[k], L); ys.push(wpos(fkWorld(K, L), hips).y); }
  const lo = Math.min(...ys), hi = Math.max(...ys);
  let b = ys.indexOf(lo); while (b < ys.length - 1 && ys[b + 1] <= lo + 0.02) b++;          // end of the kneeling plateau
  let u = b; while (u < ys.length - 1 && ys[u] < hi - 0.02) u++;                           // standing reached
  if (hi - lo < 0.15 || u <= b) return false;                                               // not a kneel-and-stand clip
  const tb = tr.inp[b], tu = tr.inp[u], map = t => (t >= tb ? (tu - t) / speed : (tu - tb) / speed + (tb - t));
  for (const c of chans) {
    const w = c.path === 'rotation' ? 4 : 3, ti = [], to = [];
    for (let k = c.inp.length - 1; k >= 0; k--) {
      if (c.inp[k] > tu + 1e-4) continue;
      ti.push(map(c.inp[k])); for (let j = 0; j < w; j++) to.push(c.out[k * w + j]);
    }
    if (ti[0] > 1e-4) { const tmp = restLocals(K); sampleInto(c, tu, tmp); ti.unshift(0); to.unshift(...(w === 4 ? tmp[c.i].r.toArray() : tmp[c.i].t.toArray())); }
    c.smp.setInput(doc.createAccessor().setType('SCALAR').setArray(new Float32Array(ti)).setBuffer(c.smp.getInput().getBuffer()));
    c.smp.setOutput(doc.createAccessor().setType(c.smp.getOutput().getType()).setArray(new Float32Array(to)).setBuffer(c.smp.getOutput().getBuffer()));
  }
  return true;
}

/**
 * أ١/أ٢ (neighbour): the generated 'talk' nods the head up to 49° from upright — on its own rig too — so every dialogue line
 * read as a bow. Per key, the part of the head's tilt (mesh up vs vertical) above `max` is taken back about the tilt's
 * horizontal axis, 40 % at the neck and 60 % at the head; keys within the limit are untouched.
 */
function limitHeadTilt(doc, name, max = 30) {
  const anim = doc.getRoot().listAnimations().find(a => a.getName() === name); if (!anim) return 0;
  const K = skelOf(doc), B = K.by; if (B.neck === undefined || B.Head === undefined) return 0;
  const chans = channelsOf(anim, K), cN = chans.find(c => c.i === B.neck && c.path === 'rotation'), cH = chans.find(c => c.i === B.Head && c.path === 'rotation');
  if (!cN || !cH || cN.inp.length !== cH.inp.length) return 0;
  const R0 = wrot(fkWorld(K, restLocals(K)), B.Head).invert(), Y = new THREE.Vector3(0, 1, 0), lim = max * Math.PI / 180;
  const outN = cN.out.slice(), outH = cH.out.slice(), q = new THREE.Quaternion(); let n = 0;
  for (let k = 0; k < cH.inp.length; k++) {
    const L = restLocals(K); for (const c of chans) sampleInto(c, cH.inp[k], L);
    let W = fkWorld(K, L); const up = Y.clone().applyQuaternion(wrot(W, B.Head).multiply(R0)), tilt = up.angleTo(Y);
    if (tilt <= lim) continue;
    const axis = up.clone().cross(Y).normalize(), ex = tilt - lim;
    setWorldRot(K, L, B.neck, q.setFromAxisAngle(axis, ex * 0.4).multiply(wrot(W, B.neck)));
    W = fkWorld(K, L);
    setWorldRot(K, L, B.Head, q.setFromAxisAngle(axis, ex * 0.6).multiply(wrot(W, B.Head)));
    L[B.neck].r.toArray(outN, k * 4); L[B.Head].r.toArray(outH, k * 4); n++;
  }
  cN.smp.getOutput().setArray(outN); cH.smp.getOutput().setArray(outH);
  return n;
}

/**
 * Phase 2 weapons (`align: 'tip-up'`): generated props arrive at the concept's angle (the matchlock lies diagonally in Y–Z,
 * the jambiya's curve spreads over Z). A rotation is baked into a new root node so the long principal axis of the vertices
 * is +Y with the THIN end up (blade tip / muzzle: the end whose outer 8 % of points sit closer to the axis; the hilt,
 * guard, pommel or stock is the thick end) and the second axis on +Z, signed so the tip end leans to +Z (blade curve,
 * barrel above the stock drop). After `fit` on y the grip end rests on y = 0, centred in X/Z — a held weapon only needs
 * its grip height (from the bottom) and a turn about Y. Returns the principal extents (metres before fit) for the log.
 */
function alignTipUp(doc) {
  const pts = [], el = [0, 0, 0];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const M = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'); if (!pos) continue;
      for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, el); pts.push(new THREE.Vector3(el[0], el[1], el[2]).applyMatrix4(M)); }
    }
  }
  const c = new THREE.Vector3(); for (const p of pts) c.add(p); c.divideScalar(pts.length);
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a * 3 + b] += d[a] * d[b]; }
  const mul = v => new THREE.Vector3(C[0] * v.x + C[1] * v.y + C[2] * v.z, C[3] * v.x + C[4] * v.y + C[5] * v.z, C[6] * v.x + C[7] * v.y + C[8] * v.z);
  const power = (v, ortho) => { for (let k = 0; k < 300; k++) { v = mul(v); if (ortho) v.addScaledVector(ortho, -v.dot(ortho)); v.normalize(); } return v; };
  let e1 = power(new THREE.Vector3(0.31, 0.83, 0.47).normalize());
  let e2 = power(new THREE.Vector3(0.83, -0.31, 0.12).normalize(), e1);
  const ends = sgn => {   // the outer 8 % of points at one end: their spread across the axis about their OWN centre (a curved
    // blade or a sling moves the global axis off the tip, so distance-to-axis picked the wrong end) + their centroid
    const t = pts.map(p => p.clone().sub(c).dot(e1)), sorted = t.slice().sort((a, b) => a - b), n = Math.max(8, Math.floor(pts.length * 0.08));
    const cut = sgn > 0 ? sorted[sorted.length - n] : sorted[n - 1], sel = pts.filter((p, i) => (sgn > 0 ? t[i] >= cut : t[i] <= cut));
    const g = new THREE.Vector3(); for (const p of sel) g.add(p); g.divideScalar(sel.length);
    let r = 0; for (const p of sel) { const d = p.clone().sub(g); r += d.addScaledVector(e1, -d.dot(e1)).length(); }
    return { r: r / sel.length, g: g.sub(c) };
  };
  if (ends(1).r > ends(-1).r) e1.negate();             // +e1 → the thin end
  if (ends(1).g.dot(e2) < 0) e2.negate();
  const e3 = new THREE.Vector3().crossVectors(e1, e2);
  const R = new THREE.Matrix4().set(e3.x, e3.y, e3.z, 0, e1.x, e1.y, e1.z, 0, e2.x, e2.y, e2.z, 0, 0, 0, 0, 1);   // e3→X, e1→Y, e2→Z
  const q = new THREE.Quaternion().setFromRotationMatrix(R);
  const scene = doc.getRoot().listScenes()[0], wrap = doc.createNode('align').setRotation([q.x, q.y, q.z, q.w]);
  for (const ch of scene.listChildren()) { scene.removeChild(ch); wrap.addChild(ch); }
  scene.addChild(wrap);
  const ext = v => { let lo = Infinity, hi = -Infinity; for (const p of pts) { const s = p.clone().sub(c).dot(v); lo = Math.min(lo, s); hi = Math.max(hi, s); } return r3(hi - lo); };
  return { axes: [ext(e1), ext(e2), ext(e3)], q: [q.x, q.y, q.z, q.w].map(r3) };
}

/** Resize the sword grip in the normalized prop frame. Keep the existing UVs, guard and blade. */
function fitSwordHilt(doc, entry, gripScale) {
  const p = new THREE.Vector3(), normal = new THREE.Vector3(), xyz = [];
  const base = new THREE.Matrix4().makeScale(entry.scale, entry.scale, entry.scale);
  base.setPosition(...entry.offset);
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const toProp = base.clone().multiply(new THREE.Matrix4().fromArray(node.getWorldMatrix()));
    const fromProp = toProp.clone().invert();
    const toNormal = new THREE.Matrix3().getNormalMatrix(toProp), fromNormal = toNormal.clone().invert();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), normals = prim.getAttribute('NORMAL');
      for (let i = 0; i < pos.getCount(); i++) {
        p.fromArray(pos.getElement(i, xyz)).applyMatrix4(toProp);
        // The handle flares into the existing guard between the two measured cross-sections.
        const t = THREE.MathUtils.clamp((p.y - 0.165) / 0.013, 0, 1);
        if (t === 1) continue;
        const scale = gripScale + (1 - gripScale) * t * t * (3 - 2 * t);
        if (normals) {
          normal.fromArray(normals.getElement(i, xyz)).applyMatrix3(toNormal).normalize();
          const slope = (1 - gripScale) * 6 * t * (1 - t) / 0.013;
          normal.y -= slope * (p.x * normal.x + p.z * normal.z) / scale;
          normal.x /= scale; normal.z /= scale;
          normals.setElement(i, normal.applyMatrix3(fromNormal).normalize().toArray(xyz));
        }
        p.x *= scale; p.z *= scale;
        pos.setElement(i, p.applyMatrix4(fromProp).toArray(xyz));
      }
    }
  }
}

/**
 * Remove scale tracks and horizontal root motion so every clip plays in place at the rig's own scale. Returns the horizontal
 * travel the generated clip had (first → last key, metres, actor space: +Z forward) for clips that moved ≥ 0.1 m — the game
 * can replay it on the actor's root (knock-back, lunge). `fall` (clip names): the generated Knock_Down launches the body 0.77 m
 * up and turns it flat while still high — pinned in place it floated, lying, a metre above the sand. For a fall the root may
 * not stand higher than a body pivoting on its feet allows: y ≤ 0.15 m + (rest − 0.15 m) · max(0, cos tilt), tilt = the
 * hips' up axis from vertical at that key (lying on the back the hip joints rest 0.15 m up, as the clip's own end pose).
 */
/** p6_motion: remove a channel AND its sampler (prune() keeps samplers: every removed scale / translation track used to ship its
 *  keys in the file — on dhari ≈ 2/3 of the samplers, ≈ 165 KB of the encoded GLB) */
function drop(anim, ch) {
  const s = ch.getSampler(); anim.removeChannel(ch); ch.dispose();
  if (s && !anim.listChannels().some(c => c.getSampler() === s)) { anim.removeSampler(s); s.dispose(); }
}
function sanitizeClips(doc, rootBone = 'Hips', fall = []) {
  const travel = {};
  for (const anim of doc.getRoot().listAnimations()) {
    for (const ch of anim.listChannels()) {
      const node = ch.getTargetNode(); if (!node) continue;
      const p = ch.getTargetPath();
      if (p === 'scale') { drop(anim, ch); continue; }
      if (p === 'translation') {
        if (node.getName() !== rootBone) { drop(anim, ch); continue; }
        // keep vertical bob, pin X/Z to the first key — or to the bone's rest when the clip STARTS displaced (phase 2: the
        // generated Knock_Down starts 1.6 m behind the rig origin, Combat_Stance 0.45 m, Thrust 0.35 m, Stand_Up 0.9 m, and
        // مسفر's old talk 0.61 m: pinned to its first key the body stood that far from the actor's root, off its shadow and
        // collider). In-place clips start within ≈ 0.1 m of the rest and keep their first key (approved poses unchanged).
        const acc = ch.getSampler().getOutput(); const arr = acc.getArray().slice(), T = node.getTranslation();
        const sc = node.getParentNode()?.getScale()[0] ?? 1, n = arr.length / 3;
        const off = Math.hypot(arr[0] - T[0], arr[2] - T[2]) * sc;
        const dx = (arr[(n - 1) * 3] - arr[0]) * sc, dz = (arr[(n - 1) * 3 + 2] - arr[2]) * sc;
        if (Math.hypot(dx, dz) >= 0.1) travel[anim.getName()] = [r3(dx), r3(dz)];
        const x0 = off > 0.15 ? T[0] : arr[0], z0 = off > 0.15 ? T[2] : arr[2];
        const rc = fall.includes(anim.getName()) ? anim.listChannels().find(c => c.getTargetNode() === node && c.getTargetPath() === 'rotation') : null;
        const tin = ch.getSampler().getInput().getArray(), rin = rc && rc.getSampler().getInput().getArray(), rout = rc && rc.getSampler().getOutput().getArray();
        for (let i = 0, k = 0; i < arr.length; i += 3, k++) {
          arr[i] = x0; arr[i + 2] = z0;
          if (rc) {                                        // nearest rotation key in time (both tracks are baked at 30 fps)
            let j = 0; while (j < rin.length - 1 && Math.abs(rin[j + 1] - tin[k]) <= Math.abs(rin[j] - tin[k])) j++;
            const qx = rout[j * 4], qz = rout[j * 4 + 2], cos = 1 - 2 * (qx * qx + qz * qz);
            const cap = (0.15 + (T[1] * sc - 0.15) * Math.max(0, cos)) / sc;
            if (arr[i + 1] > cap) arr[i + 1] = cap;
          }
        }
        acc.setArray(arr);
      }
    }
  }
  return travel;
}

/**
 * V03: pre-filter the base textures before the WebP pass — `texFilter: { median: 3, kernel: 'mitchell' }` in the source
 * entry. A small median at source resolution removes the generated speckle while keeping edges (eyes, brows, hems);
 * Mitchell then downsizes without the ringing/oversharpening of the default Lanczos3.
 */
async function filterTextures(doc, f, size) {
  for (const t of doc.getRoot().listTextures()) {
    const img = t.getImage(); if (!img) continue;
    let buf = Buffer.from(img);
    if (f.median) buf = await sharp(buf).median(f.median).png().toBuffer();
    const meta = await sharp(buf).metadata();
    const w = Math.min(size, meta.width), h = Math.min(size, meta.height);
    buf = await sharp(buf).resize(w, h, { kernel: f.kernel || 'mitchell', fit: 'fill' }).png().toBuffer();
    t.setImage(new Uint8Array(buf)).setMimeType('image/png');
  }
}

async function optimize(doc, { texSize = 1024, animated = false }) {
  await doc.transform(
    dedup(), prune(),
    ...(animated ? [resample({ tolerance: 0.001 })] : [weld()]),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texSize, texSize], quality: 82 }),
    ...(animated ? [quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 })] : []),
    meshopt({ encoder: MeshoptEncoderV0, level: 'medium' }),
  );
}

/**
 * LOD1 = a 20 % index buffer over the SAME vertices, computed from the file as written (final vertex order) and stored
 * as a sidecar models/<id>.lod1.bin. Only for single-primitive models above 3k triangles.
 * Humanoids (F04): generated characters have many UV islands; a position-only 'Permissive' collapse welds across
 * them and shreds the texture. They are simplified with normal + UV weights, open borders locked, no Permissive and
 * a small error bound (0.5 %): ≈ 60-70 % of the triangles — UV seams set the floor, which is the honest LOD.
 */
const HUMAN_LOD = { ratio: 0.2, error: 0.005, weights: [0.5, 0.5, 0.5, 1, 1], flags: ['LockBorder'] };
async function writeLod(id, glbFile, kind) {
  const d = await io.read(glbFile);
  const prims = d.getRoot().listMeshes().flatMap(m => m.listPrimitives());
  const lodFile = path.join(OUT, 'models', `${id}.lod1.bin`);
  if (fs.existsSync(lodFile)) fs.unlinkSync(lodFile);
  const lod2Old = path.join(OUT, 'models', `${id}.lod2.bin`); if (fs.existsSync(lod2Old)) fs.unlinkSync(lod2Old);
  if (prims.length !== 1 || !prims[0].getIndices()) return { tris: prims.reduce((n, p) => n + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0) | 0 };
  const prim = prims[0]; const pos = prim.getAttribute('POSITION'); const n = pos.getCount();
  const tris = prim.getIndices().getCount() / 3;
  if (tris <= 3000) return { tris };
  const positions = new Float32Array(n * 3); const el = [0, 0, 0];
  for (let i = 0; i < n; i++) { pos.getElement(i, el); positions[i * 3] = el[0]; positions[i * 3 + 1] = el[1]; positions[i * 3 + 2] = el[2]; }
  const indices = new Uint32Array(prim.getIndices().getArray());
  let lod;
  if (kind === 'humanoid') {
    const nor = prim.getAttribute('NORMAL'), uv = prim.getAttribute('TEXCOORD_0'), attrs = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) {
      if (nor) { nor.getElement(i, el); attrs[i * 5] = el[0]; attrs[i * 5 + 1] = el[1]; attrs[i * 5 + 2] = el[2]; }
      if (uv) { uv.getElement(i, el); attrs[i * 5 + 3] = el[0]; attrs[i * 5 + 4] = el[1]; }
    }
    const L = HUMAN_LOD, target = Math.floor(indices.length * L.ratio / 3) * 3;
    [lod] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, attrs, 5, L.weights, null, target, L.error, L.flags);
  } else {
    // props / animals (Tripo): few UV islands, so the seam-safe attribute-aware simplifier reaches ≈ 20-31 % without welding
    // across islands (camel 24 %, wolf 20 %, tent 30 %, campfire 29 %, camelsit 28 %, waterskins 31 %)
    const target = Math.floor(indices.length * 0.2 / 3) * 3;
    const nor = prim.getAttribute('NORMAL'), uv = prim.getAttribute('TEXCOORD_0');
    // a LOD is only worth it when it is cheap: try seam-safe (0.02, borders locked), then seam-safe 0.04; if neither reaches
    // ≤ 32 % of the triangles (well, acacia: dense UV islands) fall back to the position simplifier WITHOUT Permissive
    // (ب٢): it still only collapses along attribute seams, so no triangle joins two UV islands (Permissive welded ≈ 53 %
    // of the well's / acacia's LOD triangles across islands: a smeared texture from mid range) — well 32 %, acacia 27 %.
    const seamClean = () => MeshoptSimplifier.simplify(indices, positions, 3, target, 0.05, [])[0];
    if (nor && uv) {
      const attrs = new Float32Array(n * 5);
      for (let i = 0; i < n; i++) { nor.getElement(i, el); attrs[i * 5] = el[0]; attrs[i * 5 + 1] = el[1]; attrs[i * 5 + 2] = el[2]; uv.getElement(i, el); attrs[i * 5 + 3] = el[0]; attrs[i * 5 + 4] = el[1]; }
      for (const [err, flags] of [[0.02, ['LockBorder']], [0.04, []]]) {
        [lod] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, attrs, 5, [0.5, 0.5, 0.5, 1, 1], null, target, err, flags);
        if (lod.length <= indices.length * 0.32) break;
      }
      if (lod.length > indices.length * 0.32) lod = seamClean();
    } else lod = seamClean();
  }
  const u16 = n < 65536; const out = u16 ? new Uint16Array(lod) : new Uint32Array(lod);
  fs.writeFileSync(lodFile, Buffer.from(out.buffer, out.byteOffset, out.byteLength));
  const res = { tris, lod1: { url: `models/${id}.lod1.bin`, tris: lod.length / 3, u16, bytes: out.byteLength } };
  if (kind === 'humanoid') {
    // LOD2 (far): the seam-safe LOD1 cannot go below ≈ 55-70 % (UV islands lock it), so crowds seen from afar get a
    // position-only Permissive level (≈ 15 %). It welds across UV islands, which is invisible only when the figure is small:
    // consumers switch to it beyond ~40 m (npc crowds). Never used up close.
    const lod2File = path.join(OUT, 'models', `${id}.lod2.bin`);
    const t2 = Math.floor(indices.length * 0.15 / 3) * 3;
    const [l2] = MeshoptSimplifier.simplify(indices, positions, 3, t2, 0.03, ['Permissive']);
    const o2 = u16 ? new Uint16Array(l2) : new Uint32Array(l2);
    fs.writeFileSync(lod2File, Buffer.from(o2.buffer, o2.byteOffset, o2.byteLength));
    res.lod2 = { url: `models/${id}.lod2.bin`, tris: l2.length / 3, u16, bytes: o2.byteLength };
  }
  return res;
}

/** P6-ANIMALS: the raw source's base-colour texture onto the rigged model (Blender exports it without materials) — one material */
function animalTexture(rigged, raw) {
  const rawMat = raw.getRoot().listMaterials().find(mm => mm.getBaseColorTexture()) || raw.getRoot().listMaterials()[0];
  const img = rawMat && rawMat.getBaseColorTexture();
  const mat = rigged.createMaterial('animal').setBaseColorFactor(rawMat ? rawMat.getBaseColorFactor() : [1, 1, 1, 1]);
  if (img) mat.setBaseColorTexture(rigged.createTexture(img.getName() || 'base').setImage(img.getImage()).setMimeType(img.getMimeType()));
  for (const mesh of rigged.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) prim.setMaterial(mat);
}
/** P6-ANIMALS (critique M7): drop every animation channel whose keys never leave the node's rest value, and scale channels that stay 1 —
 *  three's mixer then leaves that bone alone (the runtime solver, look and spring chain write it). Returns the number dropped. */
function pruneRestChannels(doc) {
  let n = 0;
  for (const a of doc.getRoot().listAnimations()) {
    for (const ch of a.listChannels()) {
      const node = ch.getTargetNode(), pth = ch.getTargetPath(), out = ch.getSampler().getOutput().getArray();
      const rest = pth === 'rotation' ? node.getRotation() : pth === 'translation' ? node.getTranslation() : pth === 'scale' ? node.getScale() : null;
      if (!rest) continue;
      const k = rest.length; let same = true;
      for (let i = 0; i < out.length && same; i++) {
        const r = rest[i % k], v = out[i];
        if (pth === 'rotation') { const j = i - (i % 4), dot = out[j] * rest[0] + out[j + 1] * rest[1] + out[j + 2] * rest[2] + out[j + 3] * rest[3]; if (1 - Math.abs(dot) > 1e-7) same = false; i = j + 3; }
        else if (Math.abs(v - r) > 1e-5) same = false;
      }
      if (same) { const smp = ch.getSampler(); ch.dispose(); if (!smp.listParents().some(p => p.propertyType === 'AnimationChannel')) smp.dispose(); n++; }
    }
  }
  return n;
}

for (const [id, m] of Object.entries(SRC.models || {})) {
  if (!want(id)) continue;
  const outFile = path.join(OUT, 'models', `${id}.glb`);
  // (an animal's stamp also carries its committed rigged GLB's hash: a re-run Blender script rebuilds the shipped model)
  const stamp = JSON.stringify(m.kind === 'animal' ? { ...m, rigSha1: createHash('sha1').update(fs.readFileSync(path.resolve(GAME, m.rig))).digest('hex') } : m);
  if (!FORCE && fs.existsSync(outFile) && manifest.models[id]?.stamp === stamp) continue;
  console.log(`model ${id}`);
  const doc = await io.read(fetchRaw(`${id}.glb`, m.src));
  const entry = { url: `models/${id}.glb`, kind: m.kind, stamp };

  if (m.kind === 'humanoid') {
    // rename the base clip, merge extras
    const anims = doc.getRoot().listAnimations();
    if (anims[0]) anims[0].setName(m.baseClip || 'walk');
    for (const a of anims.slice(1)) a.dispose();
    const rootCurves = {};
    for (const [clip, spec] of Object.entries(m.clips || {})) {
      // p6_motion: a clip source is a file name / URL, or { src, trim: [t0, t1], mirror: true, rotate: deg, root: true } — the clip
      // cut to a time range, mirrored left ↔ right, turned about the vertical, and/or its hips' horizontal travel kept as a curve
      // for the game to replay on the root. A source may be another character's clip file: mergeClip retargets it by bone name
      const c = typeof spec === 'string' ? { src: spec } : spec;
      const extra = await io.read(fetchRaw(`${id}__${clip}.glb`, c.src));
      if (c.trim) trimAnim(extra, c.trim);
      if (c.mirror) mirrorAnim(extra);
      if (c.rotate) rotateAnim(extra, c.rotate);
      if (c.root) rootCurves[clip] = rootCurve(extra);
      mergeClip(doc, extra, clip);
    }
    if (Object.keys(rootCurves).length) entry.root = rootCurves;
    const travel = sanitizeClips(doc, 'Hips', m.fall || []);
    if (Object.keys(travel).length) entry.travel = travel;
    // clips made in code from each character's own skeleton (functions above): the cross-legged ground sit and the astride
    // ride for all six (أ٣/ج٤, P1-10), Dhari's kneel held kneeling (ج٣), the talk nod limited to 30° (أ١/أ٢)
    entry.synth = [];
    if (synthSeated(doc)) entry.synth.push('sit', 'ride');
    if (m.fitSeatedHem) fitSeatedHem(doc);
    if (kneelDownAndHold(doc)) entry.synth.push('kneel');
    if (limitHeadTilt(doc, 'talk')) entry.synth.push('talk');
    for (const mat of doc.getRoot().listMaterials()) mat.setAlphaMode('OPAQUE').setDoubleSided(true).setMetallicFactor(0).setRoughnessFactor(1);
    const { min, max } = getBounds(doc.getRoot().listScenes()[0]);
    entry.height = m.height || r3(max[1] - min[1]);
    entry.measured = [r3(max[0] - min[0]), r3(max[1] - min[1]), r3(max[2] - min[2])];
    entry.clips = doc.getRoot().listAnimations().map(a => a.getName());
    entry.bones = doc.getRoot().listSkins()[0]?.listJoints().map(j => j.getName()) || [];
    if (m.texFilter) await filterTextures(doc, m.texFilter, m.texSize || 1024);
    await optimize(doc, { texSize: m.texSize || 1024, animated: true });
  } else if (m.kind === 'animal') {
    const rigged = await io.read(path.resolve(GAME, m.rig));
    animalTexture(rigged, doc);
    const pruned = pruneRestChannels(rigged);
    const late = rigged.getRoot().listAnimations().filter(a => Math.min(...a.listChannels().map(c => c.getSampler().getInput().getArray()[0])) > 1e-6).map(a => a.getName());
    if (late.length) throw new Error(`${id}: clips not starting at t = 0 (${late.join(', ')}) — export with export_anim_slide_to_zero`);
    for (const mat of rigged.getRoot().listMaterials()) mat.setAlphaMode('OPAQUE').setDoubleSided(false).setMetallicFactor(0).setRoughnessFactor(1);
    const { min, max } = getBounds(rigged.getRoot().listScenes()[0]);
    entry.size = [r3(max[0] - min[0]), r3(max[1] - min[1]), r3(max[2] - min[2])];
    entry.spec = m.spec || id;
    entry.clips = rigged.getRoot().listAnimations().map(a => a.getName());
    entry.bones = rigged.getRoot().listSkins()[0]?.listJoints().map(j => j.getName()) || [];
    entry.pruned = pruned;
    await optimize(rigged, { texSize: m.texSize || 1024, animated: true });
    m.__out = rigged;
  } else {
    for (const mat of doc.getRoot().listMaterials()) mat.setAlphaMode('OPAQUE').setMetallicFactor(0).setRoughnessFactor(1);
    if (m.align === 'tip-up') entry.align = alignTipUp(doc);
    const { min, max } = getBounds(doc.getRoot().listScenes()[0]);
    const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    // real-world scale: `fit` = { axis: 'x'|'y'|'z'|'max', meters }
    const fit = m.fit || { axis: 'max', meters: 1 };
    const dim = fit.axis === 'max' ? Math.max(...size) : size['xyz'.indexOf(fit.axis)];
    const scale = fit.meters / dim;
    entry.scale = r3(scale);
    entry.yaw = m.yaw || 0;                       // radians to add so the model faces +Z
    entry.offset = [r3(-(min[0] + max[0]) / 2 * scale), r3(-min[1] * scale + (m.sink || 0)), r3(-(min[2] + max[2]) / 2 * scale)];
    entry.size = size.map(v => r3(v * scale));    // before yaw
    if (m.spec) entry.spec = m.spec;
    if (m.gripScale) fitSwordHilt(doc, entry, m.gripScale);
    await optimize(doc, { texSize: m.texSize || 1024, animated: false });
  }
  const glb = await io.writeBinary(m.__out || doc), pin = pinProblems(inspectGlb(glb)); delete m.__out;          // p4_base OSS-02: never write what r170 cannot decode
  if (pin.length) throw new Error(`${id}: mesh pipeline pin broken (three r170): ${pin.join('; ')}`);
  fs.writeFileSync(outFile, glb);
  entry.bytes = fs.statSync(outFile).size;
  Object.assign(entry, await writeLod(id, outFile, m.kind));
  const revision = createHash('sha256').update(glb);
  for (const side of [entry.lod1, entry.lod2]) if (side) revision.update(fs.readFileSync(path.join(OUT, side.url)));
  entry.rev = revision.digest('hex').slice(0, 12);
  manifest.models[id] = entry;
  console.log(`  → ${(entry.bytes / 1024).toFixed(0)} KB`, entry.clips ? `clips: ${entry.clips.join(', ')}` : `size ${entry.size.join('×')} m`);
}

for (const [id, t] of Object.entries(SRC.textures || {})) {
  if (!want(id)) continue;
  const ext = t.format || 'webp';
  const outFile = path.join(OUT, 'tex', `${id}.${ext}`);
  const stamp = JSON.stringify(t);
  if (!FORCE && fs.existsSync(outFile) && manifest.textures[id]?.stamp === stamp) continue;
  console.log(`texture ${id}`);
  const raw = t.local ? path.resolve(GAME, t.local) : fetchRaw(`${id}${path.extname(t.src) || '.png'}`, t.src);
  let img = sharp(raw);
  if (t.size) img = img.resize(t.size[0], t.size[1], { fit: 'fill' });
  if (ext === 'webp') img = img.webp({ quality: t.quality || 85, lossless: !!t.lossless });
  else if (ext === 'jpg') img = img.jpeg({ quality: t.quality || 85 });
  else img = img.png();
  await img.toFile(outFile);
  manifest.textures[id] = { url: `tex/${id}.${ext}`, stamp, bytes: fs.statSync(outFile).size, ...(t.meta || {}) };
}

/**
 * Audio pipeline. Current palette: licensed recordings, explicit crops/layers in `recording`.
 * Legacy generated-take support is retained for historical source snapshots only.
 *  - sfx (one-shot): mono, high-pass `hp`, the main event cut out (its attack within a few ms of the start, before a re-attack,
 *    at its natural −50 dB decay or `maxLen`), a too-loud tail shaped into an exponential decay to −55 dB under the peak, 2 ms
 *    fade-in, cubic fade-out (`fade` 10–60 ms) — audiolib.shapeOneShot. `trim: [s, e]` overrides the automatic cut.
 *  - loop (ambience): mono (`stereo` keeps two channels), optionally rebuilt longer from a short steady stretch (`shuffle`:
 *    audiolib.shuffleBed), a steady region (auto or `region`), its last `xfade` s crossfaded
 *    (equal power) into its head, written PERIODIC with margins: loopStart / loopEnd in the manifest (any window of the loop's
 *    length is seamless, so an mp3 decoder's priming offset cannot open a gap) — audiolib.makeLoop.
 *  - music: stereo; the loop region [a, b] = two matched musical points (onset flux and spectrum around both ends, before any
 *    fade-out: audiolib.findMusicLoop, or an explicit `region`), period exactly b − a (≥ 60 s), the head crossfaded with the
 *    `xfade` s after b (makeLoop `aligned`: the beat runs on across the loop point); 0.25 s / 1.0 s periodic margins (the
 *    streamed player's crossfade needs them).
 *  - sting: stereo one-shot music (leading silence cut, natural ring-out, fade).
 *  Loudness: measured (BS.1770), gain to the category target (one-shots by momentary max, loops and music by integrated),
 *  then a true-peak guard: sample peak limited to −1.5 dBFS before the mp3 encode and the decoded mp3 re-measured; the gain is
 *  corrected until the file sits within ±0.5 LU of its target with true peak ≤ −1 dBTP.
 */
const AL = (await import('./audiolib.cjs')).default;
const TARGET = { gun: -13, impact: -16, swing: -19, effort: -19, foot: -29, camel: -29, creature: -18, foley: -22, env: -21, body: -24, cue: -24, ui: -27, amb: -33, music: -26, sting: -23 };
const BYINT = { amb: 1, music: 1 };
const WORK = path.join(GAME, '.cache/p6work'); fs.mkdirSync(WORK, { recursive: true });
function trimStereo(ch, sr, fade = 0.06) {
  const m = AL.mono({ sr, ch: ch.length, data: ch }), e = AL.envelope({ sr, ch: 1, data: [m] }, 5, 1), mx = Math.max(...e);
  const s = Math.max(0, e.findIndex(v => v >= mx - 24) - 3), last = e.length - 1 - [...e].reverse().findIndex(v => v >= mx - 50);
  const a = Math.round(s * sr / 1000), b = Math.min(m.length, Math.round((last + 30) * sr / 1000)), F = Math.round(fade * sr);
  return ch.map(c => { const x = c.slice(a, b); for (let i = 0; i < F && i < x.length; i++) { const u = i / F; x[x.length - 1 - i] *= u * u * u; } for (let i = 0; i < 88 && i < x.length; i++) x[i] *= i / 88; return x; });
}
function autoRegion(ch, sr) {
  const m = AL.mono({ sr, ch: ch.length, data: ch }), e = AL.envelope({ sr, ch: 1, data: [m] }, 500, 50), med = [...e].sort((a, b) => a - b)[e.length >> 1];
  let a = Math.max(6, e.findIndex((v, i) => i >= 6 && v >= med - 2)), b = e.length - 1; while (b > a && e[b] < med - 3) b--;
  return [a * 0.05, Math.min(m.length / sr - 0.05, b * 0.05 + 0.25)];
}
const audioIds = new Set(Object.keys(SRC.audio || {}));
for (const [id, a] of Object.entries(SRC.audio || {})) {
  if (!want(id)) continue;
  const outFile = path.join(OUT, 'audio', `${id}.mp3`);
  const stamp = JSON.stringify(a.recording ? { ...a, sourceHashes: recordingFingerprint(a.recording) } : a);
  if (!FORCE && fs.existsSync(outFile) && manifest.audio[id]?.stamp === stamp) continue;
  console.log(`audio ${id}`);
  const raw = a.recording || a.air ? null : fetchRaw(`p6/${a.take}${path.extname(a.src.split('?')[0]) || '.mp3'}`, a.src);
  const kind = a.type, stereo = kind === 'music' || kind === 'sting' || a.stereo;
  const pcm = a.recording ? renderRecording(a.recording, stereo) : a.air ? renderAir(a.air) : AL.decode(raw, { ch: stereo ? 2 : 1, af: a.af }), sr = pcm.sr, entry = { url: `audio/${id}.mp3`, type: kind, cat: a.cat, loop: kind === 'loop' || kind === 'music', stamp };
  if (a.recording) entry.recordings = [...new Set(a.recording.layers.map(l => l.source))];
  let ch, info = {};
  if (kind === 'sfx') {
    const r = a.recording ? finishRecording(pcm.data[0], sr, a) : a.footFoley ? shapeFootFoley(pcm.data[0], sr, a.footFoley) : AL.shapeOneShot(pcm.data[0], sr, a);
    ch = [r.x]; info = r.info;
  }
  else if (kind === 'sting') ch = trimStereo(pcm.data.map(c => AL.hp4(c, sr, 30)), sr);
  else {
    let hp = (a.shuffle ? AL.shuffleBed(pcm.data, sr, a.shuffle) : pcm.data).map(c => AL.hp4(c, sr, a.hp ?? 25));   // `shuffle`: a longer bed from a short steady stretch
    if (kind === 'loop' && a.level !== false) hp = AL.levelBed(hp, sr);           // a steady bed (no silent stretches / bursts)
    const reg = kind === 'music' && !a.region ? AL.findMusicLoop({ sr, ch: hp.length, data: hp }) : null;
    const [r0, r1] = a.region || (reg ? [reg.a, reg.b] : autoRegion(hp, sr));
    const L = AL.makeLoop(hp, sr, { a: r0, b: r1, xfade: a.xfade ?? (kind === 'music' ? 0.6 : Math.min(1.5, (r1 - r0) / 4)), pre: kind === 'music' ? 0.25 : 0.05, post: kind === 'music' ? 1.0 : 0.05, aligned: kind === 'music' });
    ch = L.chans; Object.assign(entry, { loopStart: L.loopStart, loopEnd: L.loopEnd }); info = { region: [r0, r1], body: L.body, ...(reg ? { score: reg.score } : {}) };
  }
  if (id.startsWith('sfx_oud_pluck')) { const p = AL.pitch({ sr, ch: 1, data: ch }); entry.hz = p.hz; entry.clarity = p.clarity; }   // YIN f0 (note() pitches it exactly)
  // loudness: gain to the category target, sample-peak limit, encode, re-measure the decoded mp3, correct
  const tgt = a.lufs ?? TARGET[a.cat] ?? -20, byI = !!BYINT[a.cat], wav = path.join(WORK, `${id}.wav`);
  const meas = p => { const l = AL.loudness(kind === 'sfx' || kind === 'sting' ? p : { sr, ch: p.ch, data: p.data.map(c => c.subarray(Math.round(entry.loopStart * sr), Math.round(entry.loopEnd * sr))) }); return { lu: byI ? l.I : l.mmax, tp: l.tp }; };
  // loudness first; the limiter ceiling comes down while the encoded true peak is above −1 dBTP (a hit's transient is clamped,
  // its body keeps the category's loudness)
  let gain = tgt - meas({ sr, ch: ch.length, data: ch }).lu, lim = -1.5, res;
  for (let it = 0; it < 24; it++) {
    if (kind === 'sfx' && !a.recording) { const d = AL.deepenTail(ch[0], sr, a.fade || 0.06, -61 - gain); if (d) info.deepen = +((info.deepen || 0) + d).toFixed(1); }   // old generated takes only; recorded Foley retains its body's envelope
    const g = Math.pow(10, gain / 20); AL.writeWav(wav, ch.map(c => c.map(v => v * g)), sr);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-af', `alimiter=limit=${Math.pow(10, lim / 20).toFixed(4)}:attack=1:release=40:level=0:asc=1:latency=1${kind === 'sfx' ? ',highpass=f=20' : ''}`, '-ac', String(ch.length), '-ar', '44100', '-b:a', a.bitrate || (kind === 'music' ? '80k' : '96k'), outFile]);
    const dec = AL.decode(outFile, { ch: ch.length }); res = meas(dec);
    const dl = tgt - res.lu;
    if (Math.abs(dl) <= 0.25 && res.tp <= -1) break;
    if (res.tp > -1) lim -= res.tp + 1 + 0.15;
    gain += dl;
  }
  entry.limit = +lim.toFixed(2);
  entry.rev = createHash('sha256').update(fs.readFileSync(outFile)).digest('hex').slice(0, 12);
  Object.assign(entry, { lufs: +res.lu.toFixed(2), tp: +res.tp.toFixed(2), dur: +(ch[0].length / sr).toFixed(3), gain: +gain.toFixed(2), info, bytes: fs.statSync(outFile).size });
  manifest.audio[id] = entry;
  console.log(`  → ${a.cat} ${entry.lufs} LU (target ${tgt}) tp ${entry.tp} · ${entry.dur} s · ${(entry.bytes / 1024).toFixed(0)} KB`);
}
// files of sounds that left the list (the old synth-era set) are not shipped any more
for (const id of Object.keys(manifest.audio)) if (!audioIds.has(id)) { delete manifest.audio[id]; const f = path.join(OUT, 'audio', `${id}.mp3`); if (fs.existsSync(f)) fs.unlinkSync(f); }

manifest.groups = SRC.groups || manifest.groups || {};
manifest.generated = SRC.version || 1;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
const total = [...Object.values(manifest.models), ...Object.values(manifest.textures), ...Object.values(manifest.audio)].reduce((s, e) => s + (e.bytes || 0) + ((e.lod1 && e.lod1.bytes) || 0) + ((e.lod2 && e.lod2.bytes) || 0), 0);
console.log(`manifest: ${Object.keys(manifest.models).length} models, ${Object.keys(manifest.textures).length} textures, ${Object.keys(manifest.audio).length} audio — ${(total / 1048576).toFixed(2)} MB`);
// P7-TIMING: the sound markers (contact times of every sound-bearing clip, from the GLBs just built), each one-shot's decoded peak delay
// and the sound map (assets-src/sound-map.json) → manifest + assets/sound-markers.json — a clip change re-makes its markers; the build
// fails when a sound-bearing clip has no marker (tools/sound_markers.mjs)
try { execFileSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'sound_markers.mjs')], { stdio: 'inherit' }); }
catch { console.error('sound markers FAILED'); process.exit(1); }
