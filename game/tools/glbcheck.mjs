/**
 * OSS-02 (p4_base): the mesh pipeline is pinned to what three r170's GLTFLoader + MeshoptDecoder read:
 *   - extension EXT_meshopt_compression only (r170 has no KHR_meshopt_compression plugin),
 *   - vertex streams (mode ATTRIBUTES) in codec v0: first byte 0xa0 (r170's decoder rejects v1 = 0xa1: "Malformed buffer data: -1"),
 *   - index streams (TRIANGLES / INDICES) in codec v0 or v1: 0xe0 / 0xe1 (both decoded by r170).
 * inspectGlb(bytes) reads a GLB's JSON + BIN chunks without decoding; pinProblems(info) lists every breach.
 * Used by tools/assets.mjs (refuses to write a breaching file) and tests/unit/glb_meshopt.test.js (T50).
 */
export const VERTEX_OK = [0xa0];
export const INDEX_OK = [0xe0, 0xe1];

/** @param {Uint8Array|Buffer} bytes a .glb file */
export function inspectGlb(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  let off = 12, json = null, bin = null;
  while (off + 8 <= u8.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), body = u8.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942) bin = body;
    off += 8 + len;
  }
  if (!json) throw new Error('GLB without a JSON chunk');
  const used = json.extensionsUsed || [], required = json.extensionsRequired || [];
  const streams = [];
  (json.bufferViews || []).forEach((bv, i) => {
    const ext = bv.extensions && (bv.extensions.EXT_meshopt_compression || bv.extensions.KHR_meshopt_compression);
    if (!ext) return;
    const kind = bv.extensions.EXT_meshopt_compression ? 'EXT' : 'KHR';
    const buf = json.buffers && json.buffers[ext.buffer];
    const header = (ext.buffer === 0 && buf && buf.uri === undefined && bin) ? bin[ext.byteOffset || 0] : null;
    streams.push({ bufferView: i, kind, mode: ext.mode, filter: ext.filter || 'NONE', count: ext.count, byteStride: ext.byteStride, header });
  });
  return { used, required, streams };
}

export function pinProblems(info) {
  const out = [];
  if (info.used.includes('KHR_meshopt_compression') || info.required.includes('KHR_meshopt_compression')) out.push('uses KHR_meshopt_compression (three r170 reads EXT_meshopt_compression only)');
  for (const s of info.streams) {
    if (s.kind !== 'EXT') out.push(`bufferView ${s.bufferView}: ${s.kind}_meshopt_compression`);
    if (s.header === null) { out.push(`bufferView ${s.bufferView}: compressed data not in the embedded BIN chunk`); continue; }
    const ok = s.mode === 'ATTRIBUTES' ? VERTEX_OK : INDEX_OK;
    if (!ok.includes(s.header)) out.push(`bufferView ${s.bufferView}: ${s.mode} codec header 0x${s.header.toString(16)} (allowed: ${ok.map(h => '0x' + h.toString(16)).join(', ')})`);
  }
  return out;
}
