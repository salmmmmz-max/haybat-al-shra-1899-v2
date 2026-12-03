// Tailoring in the approved Jaber mesh's normalized bind coordinates (+Z forward).
// The same position drives both sides of a UV seam. Skin weights, joints, sockets,
// topology and all three LOD index buffers remain those of the original rig.
// Run node game/tools/guest-tailoring.mjs [--blend file.blend] [--output file.bin].
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { BufferAttribute, Matrix3, Vector3 } from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

function smooth(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function fit(x, y, z, out) {
  // Draw the existing fold diagonally over the left shoulder. Its root stays at
  // the temple; the broad, free end sweeps outward and rests on the chest.
  const tail = smooth(.072, .152, x) * smooth(.010, .113, z)
    * smooth(.23, .35, y) * smooth(.79, .61, y) * smooth(.286, .195, x);
  const turnover = smooth(.79, .94, y) * smooth(.985, .91, y);
  const crown = smooth(.86, .97, y);
  const side = smooth(-.1, .105, x);
  const jaw = smooth(.66, .709, y) * smooth(.786, .731, y);
  const face = smooth(.064, .113, z) * smooth(.091, .058, Math.abs(x));
  const chin = smooth(.665, .704, y) * smooth(.756, .711, y);
  const nose = smooth(.777, .808, y) * smooth(.864, .830, y) * smooth(.032, .008, Math.abs(x));
  const cheek = smooth(.744, .783, y) * smooth(.848, .799, y) * smooth(.012, .047, Math.abs(x));
  const brow = smooth(.834, .853, y) * smooth(.885, .862, y);
  // Cut the travelling thobe a little fuller at the calf, with the right
  // side gathered higher to clear the sandal. The ankle and foot are below
  // the hem. Taper the waist beneath the leather, then open the shoulders.
  const body = smooth(.48, .30, Math.abs(x));
  const skirt = smooth(-.75, -.705, y) * smooth(.08, -.60, y) * body;
  const waist = smooth(-.18, .14, y) * smooth(.46, .21, y) * body;
  const shoulders = smooth(.23, .53, y) * smooth(.70, .57, y)
    * smooth(.025, .17, Math.abs(x)) * body;
  const roll = smooth(-.045, -.13, z) * smooth(.49, .62, y) * smooth(.80, .70, y);
  // Two long folds in the rear end of the shemagh follow the skinning of
  // the upper back. Smooth the selvage to meet the nape and shoulder.
  const length = Math.max(0, Math.min(1, (.715 - y) / .411));
  const centre = .035 + .091 * length - .04 * Math.sin(Math.PI * length);
  const width = .106 * (1 - .22 * length) * (1 - smooth(.67, 1, length));
  const offset = x - centre;
  const folded = smooth(width + .008, width - .009, Math.abs(offset))
    * smooth(.302, .34, y) * smooth(.748, .699, y) * smooth(-.035, -.096, z);
  const depth = folded * (.012 + .006 * Math.cos(70 * offset - 1.6 * length));
  out.set(x * (1 + .14 * skirt - .09 * waist + .12 * shoulders) + .037 * tail - .018 * crown + x * (.33 * jaw + .10 * cheek) * face,
    y + .030 * skirt * (.2 + .8 * side) + .012 * shoulders - .020 * roll + .031 * tail + (.025 * side - .011) * turnover - .018 * crown
      + (.021 * chin + .005 * brow * smooth(.063, .015, Math.abs(x))) * face,
    z * (1 + .08 * skirt - .04 * waist) - .015 * roll - depth + .013 * tail + .010 * crown + (-.012 * chin + .015 * nose + .006 * cheek) * face);
  return out;
}

function fitSurface(src, normal) {
  const position = new BufferAttribute(new Int16Array(src.count * 3), 3, true);
  const facing = new BufferAttribute(new Int16Array(src.count * 3), 3, true);
  const p = new Vector3(), dx = new Vector3(), dy = new Vector3(), dz = new Vector3();
  const n = new Vector3(), matrix = new Matrix3(), step = .0001;
  for (let i = 0; i < src.count; i++) {
    p.fromBufferAttribute(src, i);
    n.fromBufferAttribute(normal, i);
    const { x, y, z } = p;
    if (y > -.75 && Math.abs(x) < .48) {
      fit(x, y, z, p);
      // Transport the artist's smooth normal through the local deformation,
      // including UV splits, rather than smoothing across hard garment edges.
      fit(x + step, y, z, dx).sub(p).divideScalar(step);
      fit(x, y + step, z, dy).sub(p).divideScalar(step);
      fit(x, y, z + step, dz).sub(p).divideScalar(step);
      matrix.set(dx.x, dy.x, dz.x, dx.y, dy.y, dz.y, dx.z, dy.z, dz.z).invert().transpose();
      n.applyMatrix3(matrix).normalize();
    }
    position.setXYZ(i, p.x, p.y, p.z);
    facing.setXYZ(i, n.x, n.y, n.z);
  }
  return { position, normal: facing };
}

const args = process.argv.slice(2);
let blend = null, output = new URL('../../app/public/assets/guest/fit.bin', import.meta.url);
for (let i = 0; i < args.length; i++) {
  const flag = args[i], value = args[++i];
  if (!value || !['--blend', '--output'].includes(flag)) throw new Error('Expected [--blend file.blend] [--output file.bin].');
  if (flag === '--blend') blend = value;
  else output = value;
}
const assets = new URL('../../app/public/assets/', import.meta.url);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(fileURLToPath(new URL('models/jaber.glb', assets)));
const primitive = doc.getRoot().listMeshes()[0].listPrimitives()[0];
function read(name) {
  const attr = primitive.getAttribute(name);
  if (!(attr.getArray() instanceof Int16Array) || !attr.getNormalized()) throw new Error('Unexpected Jaber ' + name + ' packing');
  return new BufferAttribute(attr.getArray(), 3, true);
}
const src = read('POSITION'), normal = read('NORMAL');
if (src.count > 65535) throw new Error('Guest mesh exceeds the 16-bit vertex index');
const fitted = fitSurface(src, normal);
const baselineNormals = blend ? fitted.normal.array.slice() : null;
if (blend) {
  const { applyBlenderSculpt } = await import('./guest-sculpt.mjs');
  await applyBlenderSculpt(blend, src, fitted, primitive.getIndices().getArray());
}
const rows = [];
for (let i = 0; i < src.count; i++) {
  const p = i * 3;
  // A sculpt can rotate adjacent surface normals even on a stationary vertex.
  // Otherwise leave stationary donor normals alone to avoid quantization noise.
  const from = src.array.subarray(p, p + 3), to = fitted.position.array.subarray(p, p + 3);
  const facing = fitted.normal.array.subarray(p, p + 3);
  const sculptNormal = baselineNormals && facing.some((v, j) => v !== baselineNormals[p + j]);
  if (from.some((v, j) => v !== to[j]) || sculptNormal) rows.push(i, ...to, ...facing);
}
const bytes = Buffer.alloc(4 + rows.length * 2);
bytes.writeUInt16LE(src.count, 0);
bytes.writeUInt16LE(rows.length / 7, 2);
for (let i = 0; i < rows.length; i++) bytes.writeUInt16LE(rows[i] & 0xffff, 4 + i * 2);
await fs.writeFile(output, bytes);
console.log('Guest fit:', rows.length / 7, 'vertices,', bytes.byteLength, 'bytes.');
