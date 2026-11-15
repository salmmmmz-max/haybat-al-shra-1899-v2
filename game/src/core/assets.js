/**
 * Asset manager. Everything is optional at runtime: a missing/failed asset returns null and the caller falls back.
 *
 *   await assets.loadManifest()
 *   await assets.loadGroup('ch1', p => …)        // p: 0..1
 *   assets.model(id)     → { scene, animations, meta } | null     (template — do not add to the scene)
 *   assets.instance(id)  → Object3D | null   static models: wrapped so they sit on y=0, centred, facing +Z, real size
 *                                            humanoids: SkeletonUtils clone (own skeleton), `.animations` on userData
 *   assets.meta(id)      → manifest entry | null
 *   assets.texture(id)   → THREE.Texture | null
 *   assets.audioData(id) → ArrayBuffer | null  (encoded bytes; audio.js decodes after the AudioContext is unlocked)
 *   assets.image(id)     → url | null
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const BASE = 'assets/';

export function createAssets(G) {
  let manifest = { models: {}, textures: {}, audio: {}, images: {}, groups: {} };
  const models = new Map(), textures = new Map(), audio = new Map();
  const loadedGroups = new Set(), loadingGroups = new Map();
  const gltfLoader = new GLTFLoader(); gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();
  const v = () => (manifest.generated ? `?v=${manifest.generated}` : '');

  async function loadManifest() {
    try {
      const r = await fetch(`${BASE}manifest.json?t=${typeof __BUILD__ !== 'undefined' ? __BUILD__ : ''}`, { cache: 'no-cache' });
      if (r.ok) manifest = Object.assign(manifest, await r.json());
      else console.warn('[assets] manifest http', r.status);
    } catch (e) { console.warn('[assets] no manifest', e); }
    return manifest;
  }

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

  async function loadModel(id) {
    if (models.has(id)) return;
    models.set(id, null);                                   // reserve (concurrent callers do not double-load)
    const meta = manifest.models[id];
    if (!meta) return;
    try {
      const [gltf, lodBuf] = await Promise.all([
        gltfLoader.loadAsync(BASE + meta.url + v()),
        meta.lod1 ? fetch(BASE + meta.lod1.url + v()).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null) : null,
      ]);
      simplifyMaterials(gltf.scene);
      let mesh = null;
      gltf.scene.traverse(o => {
        if (o.isMesh && !mesh) mesh = o;
        if (o.isSkinnedMesh) { o.frustumCulled = false; }  // the actor wrapper assigns explicit bounds and re-enables culling
        if (o.isMesh && !o.isSkinnedMesh) { o.geometry.computeBoundingSphere(); }
      });
      const entry = { scene: gltf.scene, animations: gltf.animations || [], meta, mesh, lod1: null, lodIndex: null };
      if (lodBuf && mesh) {
        const idx = meta.lod1.u16 ? new Uint16Array(lodBuf) : new Uint32Array(lodBuf);
        entry.lodIndex = new THREE.BufferAttribute(idx, 1);
        const g = new THREE.BufferGeometry();
        for (const name in mesh.geometry.attributes) g.setAttribute(name, mesh.geometry.attributes[name]);
        g.setIndex(entry.lodIndex);
        g.boundingSphere = mesh.geometry.boundingSphere; g.boundingBox = mesh.geometry.boundingBox;
        entry.lod1 = g;
      }
      models.set(id, entry);
    } catch (e) { console.warn(`[assets] model "${id}" failed`, e); models.set(id, null); }
  }
  async function loadTexture(id) {
    if (textures.has(id)) return;
    const meta = manifest.textures[id];
    if (!meta) { textures.set(id, null); return; }
    try {
      const t = await texLoader.loadAsync(BASE + meta.url + v());
      t.colorSpace = meta.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      if (meta.repeat !== false) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
      t.anisotropy = Math.min(4, G.renderer.capabilities.getMaxAnisotropy());
      textures.set(id, t);
    } catch (e) { console.warn(`[assets] texture "${id}" failed`, e); textures.set(id, null); }
  }
  async function loadAudio(id) {
    if (audio.has(id)) return;
    const meta = manifest.audio[id];
    if (!meta) { audio.set(id, null); return; }
    try {
      const r = await fetch(BASE + meta.url + v());
      if (!r.ok) throw new Error('http ' + r.status);
      audio.set(id, await r.arrayBuffer());
    } catch (e) { console.warn(`[assets] audio "${id}" failed`, e); audio.set(id, null); }
  }

  /** Load a manifest group: { models:[ids], textures:[ids], audio:[ids] }. Unknown group → resolves immediately. */
  function loadGroup(name, onProgress) {
    if (loadedGroups.has(name)) { if (onProgress) onProgress(1); return Promise.resolve(); }
    if (loadingGroups.has(name)) return loadingGroups.get(name);
    const g = (manifest.groups && manifest.groups[name]) || {};
    const jobs = [];
    for (const id of g.models || []) jobs.push(() => loadModel(id));
    for (const id of g.textures || []) jobs.push(() => loadTexture(id));
    for (const id of g.audio || []) jobs.push(() => loadAudio(id));
    let done = 0; const total = jobs.length || 1;
    const run = async () => {
      let next = 0;
      const worker = async () => { while (next < jobs.length) { const j = jobs[next++]; await j(); done++; if (onProgress) onProgress(done / total); } };
      await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
      loadedGroups.add(name); loadingGroups.delete(name);
      if (onProgress) onProgress(1);
    };
    const p = run(); loadingGroups.set(name, p); return p;
  }

  function instance(id) {
    const m = models.get(id); if (!m) return null;
    const meta = m.meta;
    if (meta.kind === 'humanoid') {
      const c = SkeletonUtils.clone(m.scene);
      c.userData.animations = m.animations; c.userData.meta = meta;
      return c;
    }
    const inner = m.scene.clone(true);
    inner.scale.setScalar(meta.scale || 1);
    if (meta.offset) inner.position.set(meta.offset[0], meta.offset[1], meta.offset[2]);
    const pivot = new THREE.Group(); pivot.add(inner);
    pivot.rotation.y = meta.yaw || 0;
    const root = new THREE.Group(); root.add(pivot);
    root.userData.meta = meta; root.name = id;
    return root;
  }

  return {
    loadManifest, loadGroup,
    groupLoaded: name => loadedGroups.has(name),
    get manifest() { return manifest; },
    model: id => models.get(id) || null,
    instance,
    meta: id => manifest.models[id] || null,
    /** reduced-detail geometry sharing the template's vertex buffers (null when the model has no LOD) */
    lodGeometry: id => { const m = models.get(id); return (m && m.lod1) || null; },
    /** the reduced index buffer alone (for wrappers that build their own geometry in the same vertex order) */
    lodIndex: id => { const m = models.get(id); return (m && m.lodIndex) || null; },
    texture: id => textures.get(id) || null,
    audioData: id => audio.get(id) || null,
    audioMeta: id => manifest.audio[id] || null,
    image: id => (manifest.images && manifest.images[id] ? BASE + manifest.images[id].url + v() : null),
    /** load single items outside a group (dev/harness) */
    loadModel, loadTexture, loadAudio,
  };
}
