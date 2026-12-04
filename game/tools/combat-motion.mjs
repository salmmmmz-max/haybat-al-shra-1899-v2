/** Add Dhari's palm push from the project's existing leader take, without downloading
 * assets or rewriting the compressed mesh/texture streams. Run from any directory:
 *   node game/tools/combat-motion.mjs
 * Provenance: docs/assets-p6-motion-jobs.json, action 220 Shield_Push_Left,
 * hf_20261128_152446_efde90c0-fe74-44cd-ac17-2e63fdd464f3.glb, trim .4–2.4 s.
 * Rest-pose correction matches assets.mjs/mergeClip. The original timeline stays
 * intact so the measured left-palm contact remains .729 s. This is a palm push,
 * not a paired takedown or a newly motion-captured animation.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Matrix4, Object3D, Quaternion, Vector3 } from 'three';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.resolve(GAME, '../app/public/assets');
const sourceFile = path.join(ASSETS, 'models/leader.glb');
const targetFile = path.join(ASSETS, 'models/dhari.glb');
const manifestFile = path.join(ASSETS, 'manifest.json');
const sourceBytes = fs.readFileSync(sourceFile), original = fs.readFileSync(targetFile);
const sourceHash = createHash('sha256').update(sourceBytes).digest('hex');
const sources = JSON.parse(fs.readFileSync(path.join(GAME, 'assets.sources.json'), 'utf8'));
const sourceSpec = sources.models.leader.clips.shove;
if (JSON.stringify(sources.models.dhari.clips.shove) !== JSON.stringify(sourceSpec))
  throw new Error('Dhari shove source must match the existing leader take and trim.');

const jsonLength = original.readUInt32LE(12), binHeader = 20 + jsonLength;
if (original.readUInt32LE(0) !== 0x46546c67 || original.readUInt32LE(16) !== 0x4e4f534a || original.readUInt32LE(binHeader + 4) !== 0x004e4942)
  throw new Error('Expected a GLB with JSON and BIN chunks.');
const json = JSON.parse(original.subarray(20, binHeader).toString('utf8'));
let bin = original.subarray(binHeader + 8, binHeader + 8 + original.readUInt32LE(binHeader));
const MOTION_REVISION = 4;
const existing = json.animations.find(a => a.name === 'shove');
if (existing) {
  if (existing.extras?.sourceSha256 !== sourceHash) throw new Error('Existing shove has a different source; refusing to overwrite it.');
  if (existing.extras.motionRevision === MOTION_REVISION) {
    console.log(JSON.stringify({ reused: true, bytes: original.length, sourceSha256: sourceHash }));
    process.exit(0);
  }
  // Replace only this tool's appended take. All pre-existing mesh, texture and
  // animation streams keep their original indices and bytes.
  const firstAccessor = Math.min(...existing.samplers.flatMap(s => [s.input, s.output]));
  const firstView = Math.min(...json.accessors.slice(firstAccessor).map(a => a.bufferView));
  bin = bin.subarray(0, json.bufferViews[firstView].byteOffset);
  json.accessors.length = firstAccessor; json.bufferViews.length = firstView;
  json.animations.splice(json.animations.indexOf(existing), 1);
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [src, dst] = await Promise.all([io.readBinary(sourceBytes), io.readBinary(original)]);
const srcNodes = new Map(src.getRoot().listNodes().map(n => [n.getName(), n]));
const dstNodes = new Map(dst.getRoot().listNodes().map(n => [n.getName(), n]));
const indices = new Map(json.nodes.map((n, i) => [n.name, i]));
const clip = src.getRoot().listAnimations().find(a => a.getName() === 'shove');
if (!clip) throw new Error('Existing leader shove is missing.');
const worldRotation = node => {
  const q = new Quaternion();
  new Matrix4().fromArray(node.getWorldMatrix()).decompose(new Vector3(), q, new Vector3());
  return q;
};
const correction = name => srcNodes.has(name) && dstNodes.has(name)
  ? worldRotation(srcNodes.get(name)).invert().multiply(worldRotation(dstNodes.get(name))) : new Quaternion();
const chunks = [bin], inputs = new Map();
let offset = bin.length;
function accessor(array, type, time = false) {
  const values = Float32Array.from(array);
  if (![...values].every(Number.isFinite)) throw new Error('Non-finite retargeted animation value.');
  const bytes = Buffer.from(values.buffer);
  const bufferView = json.bufferViews.length;
  json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length });
  chunks.push(bytes); offset += bytes.length;
  const count = values.length / (type === 'VEC4' ? 4 : type === 'VEC3' ? 3 : 1);
  const result = { bufferView, componentType: 5126, count, type };
  if (time) { result.min = [values[0]]; result.max = [values[values.length - 1]]; }
  json.accessors.push(result);
  return json.accessors.length - 1;
}
const animation = { name: 'shove', samplers: [], channels: [], extras: {
  sourceModel: 'leader', sourceClip: 'shove', sourceAsset: sourceSpec.src,
  sourceTrim: sourceSpec.trim, sourceSha256: sourceHash, retarget: 'world-rest-pose correction; geometry unchanged',
  motionRevision: MOTION_REVISION, authoredStep: 'left ankle arc, rear support, preserved sole orientation; .48-.729 s',
  authoredContact: 'left palm lowered 7 cm, centered 5.5 cm, advanced 7 cm around contact; orientation and limb reach preserved',
} };
const tracks = [];
for (const channel of clip.listChannels()) {
  const from = channel.getTargetNode(), to = dstNodes.get(from?.getName()), sampler = channel.getSampler();
  if (!from || !to || !sampler || sampler.getInterpolation() !== 'LINEAR') throw new Error('Unsupported source channel.');
  const trackPath = channel.getTargetPath(), values = Float32Array.from(sampler.getOutput().getArray());
  const parentInverse = correction(to.getParentNode()?.getName()).invert();
  if (trackPath === 'rotation') {
    const bind = correction(to.getName()), q = new Quaternion();
    for (let i = 0; i < values.length; i += 4)
      q.fromArray(values, i).premultiply(parentInverse).multiply(bind).normalize().toArray(values, i);
  } else if (trackPath === 'translation' && from.getName() === 'Hips') {
    const sourceRest = new Vector3().fromArray(from.getTranslation()), targetRest = new Vector3().fromArray(to.getTranslation());
    const ratio = to.getWorldMatrix()[13] / from.getWorldMatrix()[13], v = new Vector3();
    for (let i = 0; i < values.length; i += 3)
      v.fromArray(values, i).sub(sourceRest).applyQuaternion(parentInverse).multiplyScalar(ratio).add(targetRest).toArray(values, i);
  } else throw new Error('Unexpected source path: ' + trackPath);
  tracks.push({ name: to.getName(), path: trackPath, times: sampler.getInput().getArray(), values });
}

// The donor pushes in place. Give its advancing feet an actual stepping arc
// rather than letting the gameplay's 0.9 m approach drag planted soles. This is
// authored into the take; no per-frame IK or additional runtime layer is shipped.
const rig = new Map();
for (const [name, node] of dstNodes) {
  const o = new Object3D(); o.position.fromArray(node.getTranslation());
  o.quaternion.fromArray(node.getRotation()); o.scale.fromArray(node.getScale()); rig.set(name, o);
}
for (const [name, node] of dstNodes) {
  const parent = rig.get(node.getParentNode()?.getName()); if (parent) parent.add(rig.get(name));
}
const roots = [...rig.values()].filter(o => !o.parent);
function pose(t) {
  for (const track of tracks) {
    const { times, values, name } = track; let i = 0;
    while (i < times.length - 2 && times[i + 1] < t) i++;
    const u = Math.max(0, Math.min(1, (t - times[i]) / (times[i + 1] - times[i])));
    const o = rig.get(name);
    if (track.path === 'rotation') o.quaternion.fromArray(values, i * 4).slerp(new Quaternion().fromArray(values, (i + 1) * 4), u);
    else o.position.fromArray(values, i * 3).lerp(new Vector3().fromArray(values, (i + 1) * 3), u);
  }
  roots.forEach(o => o.updateMatrixWorld(true));
}
const smooth = (a, b, t) => { const x = Math.max(0, Math.min(1, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const at = name => rig.get(name).getWorldPosition(new Vector3());
const rotateWorld = (o, q) => { const p = o.parent.getWorldQuaternion(new Quaternion()); o.quaternion.premultiply(p.clone().invert().multiply(q).multiply(p)); o.updateMatrixWorld(true); };
function chainTarget(names, target) {
  const [upperName, lowerName, endName] = names;
  const up = rig.get(upperName), knee = rig.get(lowerName), foot = rig.get(endName);
  const h = at(upperName), k = at(lowerName), f = at(endName);
  const sole = foot.getWorldQuaternion(new Quaternion()), a = h.distanceTo(k), b = k.distanceTo(f);
  const direction = target.clone().sub(h).normalize(), d = Math.max(Math.abs(a - b) + .001, Math.min(a + b - .001, target.distanceTo(h)));
  const pole = k.clone().sub(h).addScaledVector(direction, -k.clone().sub(h).dot(direction)).normalize();
  const x = (a * a - b * b + d * d) / (2 * d), y = Math.sqrt(Math.max(0, a * a - x * x));
  const kn = h.clone().addScaledVector(direction, x).addScaledVector(pole, y);
  rotateWorld(up, new Quaternion().setFromUnitVectors(k.clone().sub(h).normalize(), kn.clone().sub(h).normalize()));
  const nk = at(lowerName), nf = at(endName), end = h.clone().addScaledVector(direction, d);
  rotateWorld(knee, new Quaternion().setFromUnitVectors(nf.sub(nk).normalize(), end.sub(nk).normalize()));
  foot.quaternion.copy(knee.getWorldQuaternion(new Quaternion()).invert().multiply(sole)); foot.updateMatrixWorld(true);
}
pose(.48); const firstLeft = at('LeftFoot');
pose(.729); const lastLeft = at('LeftFoot');
const correctedTracks = tracks.filter(t => /^(Left|Right)(UpLeg|Leg|Foot)$/.test(t.name) || /^Left(Arm|ForeArm|Hand)$/.test(t.name));
// Optimized donor tracks have different key counts. Resample the linked
// leg and arm joints on one union timeline so their parent-child transforms stay coherent.
const keyTimes = Float32Array.from([...new Set([.48, .64, .729, .90, ...correctedTracks.flatMap(t => Array.from(t.times))])].sort((a, b) => a - b));
const authored = new Map(correctedTracks.map(t => [t.name, new Float32Array(keyTimes.length * 4)]));
for (let frame = 0; frame < keyTimes.length; frame++) {
  const t = keyTimes[frame]; pose(t);
  if (t > .48 && t < .729) {
    const u = (t - .48) / (.729 - .48), travel = .9 * u;
    const left = at('LeftFoot'), right = at('RightFoot');
    left.z = firstLeft.z + (lastLeft.z + .9 - firstLeft.z) * smooth(0, .78, u) - travel;
    left.y += .16 * Math.sin(Math.PI * Math.min(1, u / .78));
    right.z -= travel * (1 - smooth(.25, .86, u));
    right.y += .075 * Math.sin(Math.PI * smooth(.3, 1, u));
    chainTarget(['LeftUpLeg', 'LeftLeg', 'LeftFoot'], left);
    chainTarget(['RightUpLeg', 'RightLeg', 'RightFoot'], right);
  }
  const contact = smooth(.64, .72, t) * (1 - smooth(.80, .90, t));
  if (contact > 0) {
    const hand = at('LeftHand').addScaledVector(new Vector3(.055, -.07, .07), contact);
    chainTarget(['LeftArm', 'LeftForeArm', 'LeftHand'], hand);
  }
  for (const track of correctedTracks) rig.get(track.name).quaternion.toArray(authored.get(track.name), frame * 4);
}
for (const track of correctedTracks) { track.values = authored.get(track.name); track.times = keyTimes; }

for (const { name, path: trackPath, times, values } of tracks) {
  const key = Array.from(times).join(',');
  if (!inputs.has(key)) inputs.set(key, accessor(times, 'SCALAR', true));
  const output = accessor(values, trackPath === 'rotation' ? 'VEC4' : 'VEC3');
  animation.channels.push({ sampler: animation.samplers.length, target: { node: indices.get(name), path: trackPath } });
  animation.samplers.push({ input: inputs.get(key), output, interpolation: 'LINEAR' });
}
json.animations.push(animation);
json.buffers[0].byteLength = offset;
const jsonBytes = Buffer.from(JSON.stringify(json)), paddedJson = Buffer.alloc(Math.ceil(jsonBytes.length / 4) * 4, 0x20);
jsonBytes.copy(paddedJson);
const binary = Buffer.concat(chunks), header = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + paddedJson.length + binary.length, 8);
jh.writeUInt32LE(paddedJson.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
bh.writeUInt32LE(binary.length, 0); bh.writeUInt32LE(0x004e4942, 4);
const result = Buffer.concat([header, jh, paddedJson, bh, binary]);
if (!binary.subarray(0, bin.length).equals(bin)) throw new Error('Original mesh/texture bytes changed.');
const check = await io.readBinary(result);
if (check.getRoot().listAnimations().filter(a => a.getName() === 'shove').length !== 1) throw new Error('Retarget validation failed.');
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')), model = manifest.models.dhari;
if (!model.clips.includes('shove')) model.clips.push('shove');
model.bytes = result.length; model.stamp = JSON.stringify(sources.models.dhari);
manifest.markers.dhari.shove = structuredClone(manifest.markers.leader.shove);
const revision = createHash('sha256').update(result);
for (const side of [model.lod1, model.lod2]) if (side) revision.update(fs.readFileSync(path.join(ASSETS, side.url)));
model.rev = revision.digest('hex').slice(0, 12);
fs.writeFileSync(targetFile, result);
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1) + '\n');
console.log(JSON.stringify({ bytes: result.length, addedBytes: result.length - original.length,
  originalBinaryPreserved: true, channels: animation.channels.length, revision: model.rev, sourceSha256: sourceHash }));
