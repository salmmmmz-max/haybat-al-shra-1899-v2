import { NodeIO } from '/home/user/lw/study_perf/game/node_modules/@gltf-transform/core/dist/index.js';
import { ALL_EXTENSIONS } from '/home/user/lw/study_perf/game/node_modules/@gltf-transform/extensions/dist/index.js';
import { MeshoptDecoder } from '/home/user/lw/study_perf/game/node_modules/meshoptimizer/index.js';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const id of ['dhari', 'mani', 'raider', 'camel']) {
  const doc = await io.read(`/home/user/lw/study_perf/app/public/assets/models/${id}.glb`);
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const P = prim.getAttribute('POSITION').getArray(), N = prim.getAttribute('NORMAL').getArray(), U = prim.getAttribute('TEXCOORD_0').getArray();
  const n = P.length / 3, sp = new Set(), spu = new Set(), spun = new Set();
  for (let i = 0; i < n; i++) { const p = `${P[3*i]},${P[3*i+1]},${P[3*i+2]}`, u = `${U[2*i]},${U[2*i+1]}`, nn = `${N[3*i]},${N[3*i+1]},${N[3*i+2]}`; sp.add(p); spu.add(p + '|' + u); spun.add(p + '|' + u + '|' + nn); }
  console.log(id, 'verts', n, 'unique pos', sp.size, 'unique pos+uv', spu.size, 'unique pos+uv+normal', spun.size);
}
