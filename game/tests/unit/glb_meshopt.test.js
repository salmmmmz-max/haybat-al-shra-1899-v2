// p4_base OSS-02 / T50: every GLB in the asset manifest loads with three r170's GLTFLoader + MeshoptDecoder and every compressed
// bufferView decodes; the pipeline stays on EXT_meshopt_compression with vertex codec v0 (0xa0). The broken case (a vertex stream
// re-labelled v1 = 0xa1, as a silent meshoptimizer upgrade would write it) must fail both the pin and r170's decoder.
// Textures are stripped from the JSON before parsing (node has no image decoder); geometry, skins and animations load as in the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REVISION } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { inspectGlb, pinProblems } from '../../tools/glbcheck.mjs';

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../app/public/assets');
const manifest = JSON.parse(fs.readFileSync(path.join(ASSETS, 'manifest.json'), 'utf8'));

/** the same GLB without images/textures/samplers (and without material texture references) */
function stripTextures(bytes) {
  const u8 = new Uint8Array(bytes), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const jlen = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + jlen)));
  delete json.images; delete json.textures; delete json.samplers;
  for (const m of json.materials || []) {
    for (const k of Object.keys(m)) if (/Texture$/.test(k)) delete m[k];
    if (m.pbrMetallicRoughness) for (const k of Object.keys(m.pbrMetallicRoughness)) if (/Texture$/.test(k)) delete m.pbrMetallicRoughness[k];
    if (m.extensions) delete m.extensions;
  }
  json.extensionsUsed = (json.extensionsUsed || []).filter(e => !/texture/i.test(e));
  json.extensionsRequired = (json.extensionsRequired || []).filter(e => !/texture/i.test(e));
  let js = new TextEncoder().encode(JSON.stringify(json)); const pad = (4 - (js.length % 4)) % 4;
  if (pad) { const p = new Uint8Array(js.length + pad).fill(0x20); p.set(js); js = p; }
  const rest = u8.subarray(20 + jlen), out = new Uint8Array(12 + 8 + js.length + rest.length), o = new DataView(out.buffer);
  out.set(u8.subarray(0, 12)); o.setUint32(8, out.length, true); o.setUint32(12, js.length, true); o.setUint32(16, 0x4e4f534a, true);
  out.set(js, 20); out.set(rest, 20 + js.length);
  return out.buffer;
}

async function decodeAll(bytes) {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(stripTextures(bytes), '');
  const views = await gltf.parser.getDependencies('bufferView');            // every bufferView, compressed ones through MeshoptDecoder
  return { gltf, views };
}

/** one model: pin problems + decode problems, every message prefixed with the model (review R9: a decoder error names its file) */
async function checkModel(id, bytes) {
  const out = { problems: [], streams: 0, decoded: 0, vtx: 0, idx: 0 };
  const info = inspectGlb(bytes);
  for (const p of pinProblems(info)) out.problems.push(`${id}: ${p}`);
  let gltf, views;
  try { ({ gltf, views } = await decodeAll(bytes)); } catch (e) { out.problems.push(`${id}: three r170 cannot load it: ${e && e.message || e}`); out.streams = info.streams.length; return out; }
  if (!gltf.scene) out.problems.push(`${id}: no scene`);
  for (const s of info.streams) {
    out.streams++; if (s.mode === 'ATTRIBUTES') out.vtx++; else out.idx++;
    const v = views[s.bufferView];
    if (v && v.byteLength === s.count * s.byteStride) out.decoded++; else out.problems.push(`${id}: bufferView ${s.bufferView} decoded to ${v && v.byteLength} B, expected ${s.count * s.byteStride}`);
  }
  return out;
}

test('T50: three r170 decodes every compressed bufferView of every manifest GLB; pipeline pinned to EXT + vertex v0', async () => {
  assert.equal(REVISION, '170');
  const ids = Object.keys(manifest.models); let streams = 0, decoded = 0, vtx = 0, idx = 0; const problems = [];
  for (const id of ids) {
    const r = await checkModel(`${id} (${manifest.models[id].url})`, fs.readFileSync(path.join(ASSETS, manifest.models[id].url)));
    problems.push(...r.problems); streams += r.streams; decoded += r.decoded; vtx += r.vtx; idx += r.idx;
  }
  console.log(`  T50: ${ids.length} GLBs, ${decoded}/${streams} compressed streams decoded by three r${REVISION} (${vtx} vertex v0, ${idx} index)`);
  assert.deepEqual(problems, []);
  assert.ok(streams > 0 && decoded === streams);
});

test('T50 broken case: a vertex stream in codec v1 (0xa1) fails the pin and r170 decoding; KHR naming fails the pin', async () => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(ASSETS, manifest.models.dhari.url)));
  const info = inspectGlb(bytes), s = info.streams.find(x => x.mode === 'ATTRIBUTES');
  assert.ok(s && s.header === 0xa0);
  // locate the stream's first byte in the BIN chunk and re-label it v1
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), jlen = dv.getUint32(12, true), binStart = 20 + jlen + 8;
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jlen))), ext = json.bufferViews[s.bufferView].extensions.EXT_meshopt_compression;
  const bad = bytes.slice(); bad[binStart + (ext.byteOffset || 0)] = 0xa1;
  assert.ok(pinProblems(inspectGlb(bad)).some(p => p.includes('0xa1')), 'pin flags 0xa1');
  await assert.rejects(decodeAll(bad), /Malformed|-1|decode/i, 'r170 MeshoptDecoder rejects a v1 vertex stream');
  assert.ok(pinProblems({ used: ['KHR_meshopt_compression'], required: [], streams: [] }).length === 1);
});

test('T50 broken case (review R9): an undecodable model is reported by name, with the decoder error, and the others still run', async () => {
  const bytes = new Uint8Array(fs.readFileSync(path.join(ASSETS, manifest.models.camel.url)));
  const s = inspectGlb(bytes).streams.find(x => x.mode === 'ATTRIBUTES');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), jlen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jlen))), ext = json.bufferViews[s.bufferView].extensions.EXT_meshopt_compression;
  const bad = bytes.slice(); bad[20 + jlen + 8 + (ext.byteOffset || 0)] = 0xa1;
  const r = await checkModel('camel (models/camel-v1-test.glb)', bad);
  assert.ok(r.problems.some(p => p.startsWith('camel (models/camel-v1-test.glb): ') && /Malformed buffer data/.test(p)), JSON.stringify(r.problems));
});
