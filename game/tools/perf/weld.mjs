// Vertex weld analysis of humanoid GLBs (unique positions / pos+uv / pos+uv+normal). Workspace = this file's location or --ws <root>.
//   node tools/perf/weld.mjs [--ws <root>] [ids…]
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const A = process.argv.slice(2), wi = A.indexOf('--ws');
const WS = path.resolve(wi >= 0 ? A[wi + 1] : process.env.HS_WS || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..'));
const NM = path.join(WS, 'game/node_modules'), imp = p => import(pathToFileURL(path.join(NM, p)).href);
const { NodeIO } = await imp('@gltf-transform/core/dist/index.js');
const { ALL_EXTENSIONS } = await imp('@gltf-transform/extensions/dist/index.js');
const { MeshoptDecoder } = await imp('meshoptimizer/index.js');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const ids = A.filter((a, i) => !a.startsWith('--') && (i === 0 || A[i - 1] !== '--ws'));
for (const id of ids.length ? ids : ['dhari', 'mani', 'raider', 'camel']) {
  const doc = await io.read(path.join(WS, `app/public/assets/models/${id}.glb`));
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const P = prim.getAttribute('POSITION').getArray(), N = prim.getAttribute('NORMAL').getArray(), U = prim.getAttribute('TEXCOORD_0').getArray();
  const n = P.length / 3, sp = new Set(), spu = new Set(), spun = new Set();
  for (let i = 0; i < n; i++) { const p = `${P[3*i]},${P[3*i+1]},${P[3*i+2]}`, u = `${U[2*i]},${U[2*i+1]}`, nn = `${N[3*i]},${N[3*i+1]},${N[3*i+2]}`; sp.add(p); spu.add(p + '|' + u); spun.add(p + '|' + u + '|' + nn); }
  console.log(id, 'verts', n, 'unique pos', sp.size, 'unique pos+uv', spu.size, 'unique pos+uv+normal', spun.size);
}
