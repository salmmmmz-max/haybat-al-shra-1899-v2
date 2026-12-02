import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * p4_stable PF-18: meshopt decoding in 2 workers (tools/esbuild-meshopt.mjs keeps their source intact through the bundler). GLBs
 * decode on the main thread until both workers answer a probe (either response counts; the probe input is deliberately malformed), so
 * a worker that never starts (CSP, no Worker, wasm refused) can never hang a load. `meshoptStats` = { workers, worker, main } jobs.
 */
function meshoptDecoder(meshoptStats) {
  const D = MeshoptDecoder;
  if (!D.supported) return D;
  try {
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
      D.useWorkers(2);
      // Two simultaneous jobs hit different workers in the decoder's least-pending queue.
      const probe = () => D.decodeGltfBufferAsync(1, 4, new Uint8Array(4), 'INDICES', 'NONE').catch(() => {});
      D.ready.then(() => Promise.all([probe(), probe()])).then(() => { meshoptStats.workers = true; });
    }
  } catch (e) { console.warn('[assets] meshopt workers off', e); }
  return {
    supported: true, ready: D.ready,
    decodeGltfBuffer: D.decodeGltfBuffer,
    decodeGltfBufferAsync(count, size, source, mode, filter) {
      if (meshoptStats.workers) { meshoptStats.worker++; return D.decodeGltfBufferAsync(count, size, source, mode, filter); }
      meshoptStats.main++;
      return D.ready.then(() => { const out = new Uint8Array(count * size); D.decodeGltfBuffer(out, count, size, source, mode, filter); return out; });
    },
  };
}

export function createModelLoader(stats) {
  return new GLTFLoader().setMeshoptDecoder(meshoptDecoder(stats));
}
