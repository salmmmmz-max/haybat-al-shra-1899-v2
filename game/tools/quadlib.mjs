/**
 * P6-ANIMALS — node-only helpers for tools/check_quad.cjs (no browser): the BUILT animal models decoded into three r170 (meshopt
 * decoded by gltf-transform, textures dropped, then three's own GLTFLoader — the same skinned scene the game clones), a minimal G
 * for createQuadruped / createAnimal, and a tween runner on the test's own clock.
 *   await loadModel(id) → { scene, animations, meta }        makeG(models) → G (flat ground unless `heightAt` is given)
 *   G.step(dt)  advances the test clock and the running tweens (G.scope.tween / sleep / task)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PUB = path.resolve(GAME, '../app/public');
export const MAN = JSON.parse(fs.readFileSync(path.join(PUB, 'assets/manifest.json'), 'utf8'));

let io = null;
export async function loadModel(id) {
  const meta = MAN.models[id]; if (!meta) throw new Error('no model ' + id);
  if (!io) { await MeshoptDecoder.ready; io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }); }
  const doc = await io.read(path.join(PUB, 'assets', meta.url));
  for (const t of doc.getRoot().listTextures()) t.dispose();               // (no image decoding in node)
  for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression' || e.extensionName === 'EXT_texture_webp') e.dispose();
  const glb = await io.writeBinary(doc);
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '', res, rej));
  let mesh = null; gltf.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
  let lod1 = null;
  if (meta.lod1 && mesh) {
    const buf = fs.readFileSync(path.join(PUB, 'assets', meta.lod1.url));
    lod1 = new THREE.BufferGeometry(); for (const n in mesh.geometry.attributes) lod1.setAttribute(n, mesh.geometry.attributes[n]);
    lod1.setIndex(new THREE.BufferAttribute(meta.lod1.u16 ? new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2) : new Uint32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4), 1));
  }
  return { scene: gltf.scene, animations: gltf.animations || [], meta, mesh, lod1 };
}

/** the game's instance() for a model entry (core/assets.js): skinned kinds are SkeletonUtils clones, static ones wrapped */
function instanceOf(m) {
  const meta = m.meta;
  if (meta.kind === 'humanoid' || meta.kind === 'animal') { const c = SkeletonUtils.clone(m.scene); c.userData.animations = m.animations; c.userData.meta = meta; return c; }
  const inner = m.scene.clone(true); inner.scale.setScalar(meta.scale || 1);
  if (meta.offset) inner.position.set(meta.offset[0], meta.offset[1], meta.offset[2]);
  const pivot = new THREE.Group(); pivot.add(inner); pivot.rotation.y = meta.yaw || 0;
  const root = new THREE.Group(); root.add(pivot); root.userData.meta = meta; return root;
}

export function makeG(models, { heightAt = () => 0 } = {}) {
  const tweens = new Set();
  let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const G = {
    scene: new THREE.Scene(), time: { now: 0, dt: 1 / 60 }, state: { fastText: false },
    world: { terrain: { heightAt, softAt: () => 0 }, decals: null },
    vrng: { next: rnd }, rng: { next: rnd }, shade: { patch: m => m }, lod: null, quality: { tier: 'high', pick: (a, b, c) => c },
    events: { emit() {}, on() { return () => {}; } },                     // (P7: the solver announces its pads' contacts)
    camera: new THREE.PerspectiveCamera(55, 844 / 390, 0.1, 500),
    assets: {
      instance: id => (models[id] ? instanceOf(models[id]) : null),
      lodGeometry: id => (models[id] ? models[id].lod1 : null),
      meta: id => (models[id] ? models[id].meta : null),
      model: id => (models[id] ? { scene: models[id].scene, animations: models[id].animations, meta: models[id].meta } : null),
    },
    scope: {
      tween(d, fn) { return new Promise(res => { tweens.add({ t: 0, d: Math.max(1e-4, d), fn, res }); }); },
      sleep(s) { return G.scope.tween(s, () => {}); },
      task(fn) { return new Promise(res => { tweens.add({ task: fn, res }); }); },
      until(fn) { return G.scope.task(() => (fn() ? true : undefined)); },
    },
    step(dt) {
      G.time.now += dt; G.time.dt = dt;
      for (const w of [...tweens]) {
        if (w.task) { const r = w.task(dt); if (r !== undefined) { tweens.delete(w); w.res(r); } continue; }
        w.t += dt; const k = Math.min(1, w.t / w.d); w.fn(k, k); if (k >= 1) { tweens.delete(w); w.res(); }
      }
    },
    get tweens() { return tweens.size; },
  };
  return G;
}
