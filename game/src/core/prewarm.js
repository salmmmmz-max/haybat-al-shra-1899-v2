/**
 * Prewarm (p4_stable PF-02) — nothing a beat shows may freeze the frame it first appears in (study §4.3 (8): synchronous spawns,
 * program links and texture uploads during play). While a chapter's loading cover is up (director.startChapter, after setup):
 *   stage(groups) puts throwaways in front of the camera: one actor per humanoid model of the groups (fills humanoid.js' per-model
 *   caches — measure, clip split, bounding sphere — and sends its vertex/skin buffers to the GPU), one body per quadruped model, one
 *   instance of every other model (rifle, sword, props: their materials get programs), a hand item (props.make: the torch / rifle
 *   material, first drawn when a beat equips it), and a keeper glow for the level (props.glow
 *   makes a ShaderMaterial per call: one kept alive keeps that program linked); frustum culling off.
 *   → the director runs compileAsync + its first tick (= ONE render of all of it, behind the cover) → finish():
 *   renderer.initTexture() for every texture a scene material uses (beats show parked or hidden things later), then the throwaways
 *   go (their materials are the G.assets templates' own: programs and uploads stay; a quadruped makes its own material per body, so
 *   the first throwaway of each quadruped model keeps its material undisposed — rig B's camel no longer shares the wolf's program).
 *   await prewarm.stage(groups, stale?) → { finish() } (one model per macrotask; stale() → stop early) · prewarm.textures() → textures
 *   initialised · prewarm.stats → last run {models, textures, ms}
 * Cosmetic randomness is kept: the throwaways draw from a forked G.vrng.
 */
import * as THREE from 'three';
import { createHumanoid, humanoidMeasure } from '../actors/humanoid.js';
import { createQuadruped } from '../actors/quadruped.js';
import { makeRng } from './rng.js';

const _f = new THREE.Vector3();

export function createPrewarm(G) {
  let keeper = null;                      // the level's glow (props.clear() removes it with the level)
  const keptQuad = new Set();             // quadruped models whose throwaway material is kept (its program stays linked)
  G.events.on('level:unload', () => { keeper = null; });
  const stats = { models: 0, textures: 0, ms: 0 };

  /** every texture of every material in the scene → GPU now */
  function textures() {
    const seen = new Set(), r = G.renderer;
    G.scene.traverse(o => {
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : null;
      if (!mats) return;
      for (const m of mats) {
        for (const k in m) { const t = m[k]; if (t && t.isTexture && !t.isRenderTargetTexture && !seen.has(t)) { seen.add(t); if (t.image || t.source && t.source.data) r.initTexture(t); } }
        const u = m.uniforms; if (u) for (const k in u) { const t = u[k] && u[k].value; if (t && t.isTexture && !seen.has(t)) { seen.add(t); if (t.image || t.source && t.source.data) r.initTexture(t); } }
      }
    });
    return seen.size;
  }

  /** async: one model per macrotask, so a loading screen never freezes for the whole set (the hand-over cost 112 ms in one task) */
  async function stage(groups, stale = () => false) {
    const t0 = performance.now(), A = G.assets, man = A.manifest || {}, ids = new Set();
    const bad = new Set(A.failed.filter(f => f.kind === 'model').map(f => f.id));   // never ask for a failed model (it would count as a stand-in on screen)
    for (const g of groups) for (const id of ((man.groups || {})[g] || {}).models || []) if (!bad.has(id)) ids.add(id);
    const cam = G.camera, warm = [], vr = G.vrng;
    G.vrng = makeRng('prewarm');
    cam.updateMatrixWorld(true); cam.getWorldDirection(_f);
    let k = 0;
    const put = obj => {                  // in front of the camera, 5–9 m, side by side
      const i = k++, d = 5 + (i % 3) * 2, s = ((i % 5) - 2) * 1.2;
      obj.position.set(cam.position.x + _f.x * d - _f.z * s, cam.position.y - 1.2, cam.position.z + _f.z * d + _f.x * s);
      obj.traverse(o => { if (o.isMesh || o.isPoints || o.isSprite) o.frustumCulled = false; });
    };
    try {
      for (const id of ids) {
        const meta = A.meta(id); if (!meta) continue;
        if (k && !G.opts.test) { G.vrng = vr; await new Promise(r => setTimeout(r, 0)); G.vrng = makeRng('prewarm:' + k); }   // (tests: in one go, as before)
        if (stale()) break;
        try {
          if (meta.kind === 'humanoid') {
            humanoidMeasure(G, id);
            const a = createHumanoid(G, id, { name: 'warm:' + id }); a.update(1 / 60); put(a.root); warm.push(() => a.dispose());
          } else if (meta.kind === 'quadruped') {
            const b = createQuadruped(G, id, { name: 'warm:' + id }), keep = !keptQuad.has(id); keptQuad.add(id); put(b.root); warm.push(() => b.dispose(keep));
          } else {
            const o = A.instance(id); if (!o) continue;
            G.scene.add(o); put(o); warm.push(() => { if (o.parent) o.parent.remove(o); });
          }
        } catch (e) { console.warn('[prewarm]', id, e); }
      }
      const P = G.world.props;
      if (!keeper && P && P.glow) { keeper = P.glow({ x: 0, y: -500, z: 0 }, { size: 0.1 }); keeper.set(0); }
      if (P && P.make) { const it = P.make('torch'); G.scene.add(it); put(it); warm.push(() => { if (it.parent) it.parent.remove(it); }); }   // hand items (torch, rifles): props' shared item material
    } finally { G.vrng = vr; }
    stats.models = warm.length;
    return {
      finish() {
        stats.textures = textures();
        for (const f of warm) { try { f(); } catch (e) { console.warn('[prewarm] dispose', e); } }
        warm.length = 0;
        stats.ms = Math.round(performance.now() - t0);
      },
    };
  }

  return { stage, textures, get stats() { return stats; } };
}
