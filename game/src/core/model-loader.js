import * as THREE from 'three';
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

export function createModelLoader(G, stats) {
  const loader = new GLTFLoader().setMeshoptDecoder(meshoptDecoder(stats));
  /** GLB materials → cheap matte Lambert sharing the base-colour map (painterly look, mobile friendly). */
  function simplifyMaterials(root) {
    const cache = new Map();
    root.traverse(o => {
      if (!o.isMesh) return;
      const src = o.material;
      let m = cache.get(src);
      if (!m) {
        m = new THREE.MeshLambertMaterial({ map: src.map || null, color: src.color ? src.color.clone() : 0xffffff, side: src.side });
        if (m.map) { m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = Math.min(4, G.renderer.capabilities.getMaxAnisotropy()); }
        m.name = src.name; G.shade.patch(m); cache.set(src, m);
        if (src.dispose) src.dispose();
      }
      o.material = m;
      o.castShadow = false; o.receiveShadow = false;
    });
  }

  return async function loadEntry(url, meta, lod, lod2) {
    const [gltf, lodBuf, lod2Buf] = await Promise.all([loader.loadAsync(url), lod, lod2]);
    simplifyMaterials(gltf.scene);
    let mesh = null;
    gltf.scene.traverse(o => {
      if (o.isMesh && !mesh) mesh = o;
      if (o.isSkinnedMesh) { o.frustumCulled = false; }  // the actor wrapper assigns explicit bounds and re-enables culling
      if (o.isMesh && !o.isSkinnedMesh) { o.geometry.computeBoundingSphere(); }
    });
    const entry = { scene: gltf.scene, animations: gltf.animations || [], meta, mesh, lod1: null, lodIndex: null, lod2: null, lod2Index: null };
    // reduced index buffers over the template's own vertex buffers (LOD2 = far crowds only, see tools/assets.mjs)
    const share = (buf, l) => {
      const index = new THREE.BufferAttribute(l.u16 ? new Uint16Array(buf) : new Uint32Array(buf), 1);
      const g = new THREE.BufferGeometry();
      for (const name in mesh.geometry.attributes) g.setAttribute(name, mesh.geometry.attributes[name]);
      g.setIndex(index); g.boundingSphere = mesh.geometry.boundingSphere; g.boundingBox = mesh.geometry.boundingBox;
      return [g, index];
    };
    if (lodBuf && mesh) [entry.lod1, entry.lodIndex] = share(lodBuf, meta.lod1);
    if (lod2Buf && mesh) [entry.lod2, entry.lod2Index] = share(lod2Buf, meta.lod2);
    return entry;
  };
}
