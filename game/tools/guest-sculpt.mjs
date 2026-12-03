// Transfer an edited Blender shape to the original indexed mobile mesh.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Quaternion, Vector3 } from 'three';

export async function applyBlenderSculpt(file, source, fitted, indices) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rakan-sculpt-'));
  let bytes;
  try {
    const dump = path.join(dir, 'surface.bin');
    const script = fileURLToPath(new URL('./blender/guest_sculpt.py', import.meta.url));
    execFileSync('blender', [
      '--background', '--disable-autoexec', file, '--python-exit-code', '1', '--python', script, '--', dump,
    ], { stdio: 'inherit' });
    bytes = await fs.readFile(dump);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }

  // The dump contains donor XYZ, sculpt XYZ and then the original triangle indices.
  const components = source.count * 3;
  if (bytes.length !== components * 4 + indices.length * 2)
    throw new Error('The Blender mesh must keep the original vertex and triangle counts.');
  const before = fitted.position.array;
  const after = before.slice();
  for (let i = 0; i < components; i++) {
    if (bytes.readInt16LE(i * 2) !== Math.max(-32767, source.array[i]))
      throw new Error('The donor shape or vertex order differs from Jaber at vertex ' + Math.floor(i / 3));
    after[i] = bytes.readInt16LE((components + i) * 2);
  }
  for (let i = 0; i < indices.length; i++) {
    if (bytes.readUInt16LE(components * 4 + i * 2) !== indices[i])
      throw new Error('Triangle order differs from the game mesh at index ' + i);
  }

  // Smooth UV seams share face-area weights. Hard edges, or positions separated
  // by the sculpt, still have distinct groups. The base normals are hand-authored.
  const groups = new Map();
  const byVertex = [];
  const baseNormal = fitted.normal.array;
  for (let i = 0; i < source.count; i++) {
    const k = i * 3;
    const key = [before.subarray(k, k + 3), after.subarray(k, k + 3), baseNormal.subarray(k, k + 3)].join('|');
    if (!groups.has(key)) groups.set(key, { original: new Vector3(), edited: new Vector3() });
    byVertex.push(groups.get(key));
  }

  const ab = new Vector3(), ac = new Vector3(), origin = new Vector3();
  function accumulate(surface, field, a, b, c) {
    origin.fromArray(surface, a * 3);
    ab.fromArray(surface, b * 3).sub(origin);
    ac.fromArray(surface, c * 3).sub(origin);
    ab.cross(ac);
    for (const i of [a, b, c]) byVertex[i][field].add(ab);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    accumulate(before, 'original', a, b, c);
    accumulate(after, 'edited', a, b, c);
  }

  const rotation = new Quaternion(), normal = new Vector3(), displacement = new Vector3();
  for (let i = 0; i < source.count; i++) {
    const k = i * 3;
    displacement.fromArray(after, k).sub(origin.fromArray(source.array, k)).divideScalar(32767);
    if (displacement.length() > .08)
      throw new Error('Fit exceeds the 0.08 margin used for animated bounds at vertex ' + i);
    const { original, edited } = byVertex[i];
    if (original.equals(edited) || !original.lengthSq() || !edited.lengthSq()) continue;
    rotation.setFromUnitVectors(ab.copy(original).normalize(), ac.copy(edited).normalize());
    if (rotation.w < 1 - 1e-12) {
      normal.fromBufferAttribute(fitted.normal, i).applyQuaternion(rotation).normalize();
      fitted.normal.setXYZ(i, normal.x, normal.y, normal.z);
    }
  }
  before.set(after);
}
