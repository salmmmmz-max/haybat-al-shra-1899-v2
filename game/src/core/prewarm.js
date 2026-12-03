/**
 * Prewarm (p4_stable PF-02) — nothing a beat shows may freeze the frame it first appears in (study §4.3 (8): synchronous spawns,
 * program links and texture uploads during play). While a chapter's loading cover is up (director.startChapter, after setup):
 *   stage(groups) puts throwaways in front of the camera: one actor per humanoid model of the groups (fills humanoid.js' per-model
 *   caches — measure, clip split, bounding sphere — and sends its vertex/skin buffers to the GPU), one body per quadruped model, one
 *   instance of every other model (rifle, sword, props: their materials get programs), a hand item (props.make: the torch / rifle
 *   material, first drawn when a beat equips it), and a keeper glow for the level (props.glow
 *   makes a ShaderMaterial per call: one kept alive keeps that program linked); frustum culling off.
 *   → the director runs compileAsync + its first tick with the throwaways hidden → finish():
 *   renderer.initTexture() for every texture a scene material uses (beats show parked or hidden things later), then the throwaways
 *   go (their materials are the G.assets templates' own: programs and uploads stay; a quadruped makes its own material per body, so
 *   the first throwaway of each quadruped model keeps its material undisposed — rig B's camel no longer shares the wolf's program).
 *   await prewarm.stage(groups, stale?) → { finish() } (one model per macrotask; stale() → stop early) · prewarm.textures() → textures
 *   initialised · prewarm.stats → last run {models, textures, ms, hidden} + dms (all drawAll ms so far)
 * p5_smooth S6: finish() binds the scene once with everything shown — hidden objects (unlit fires and beacons, staged
 *   props, cinematic pieces) and objects outside the view, frustum culling off, lights never touched — so their geometry is
 *   uploaded and their program's first use (three's uniform / attribute queries, which wait for the link) happens behind the cover,
 *   then calls getUniforms() on every program (a program compiled for a material that is never drawn here). The first tick of a
 *   cold-started beat (raid wave 3: 9.4 ms) no longer pays for them. It leaves renderer.info reset (the next reader — the ?perf=1
 *   panel — sees the game's own render, not this everything-drawn one) and adds its ms to stats.dms (the director calls it outside
 *   the loop's measured tick: the panel adds it to that frame's work, so a long frame it causes is filed as ours).
 * Cosmetic randomness is kept: the throwaways draw from a forked G.vrng.
 */
import { createHumanoid, humanoidMeasure } from '../actors/humanoid.js';
import { createQuadruped } from '../actors/quadruped.js';
import { makeRng } from './rng.js';

// These actor factories already ship in both entries. Keep their bundle shared.
const modelTools = { createHumanoid, humanoidMeasure, createQuadruped, makeRng };

export function createPrewarm(G) {
  let keeper = null;                      // the level's glow (props.clear() removes it with the level)
  const keptQuad = new Set();             // quadruped models whose throwaway material is kept (its program stays linked)
  G.events.on('level:unload', () => { keeper = null; });
  const stats = { models: 0, textures: 0, ms: 0, hidden: 0, dms: 0 };

  /** S6: one render of the whole scene — hidden subtrees without a light shown, frustum culling off — then every program's first use */
  function drawAll() {
    const t0 = performance.now(), shown = [], uncull = [], ranges = new Map(), r = G.renderer;
    try {
      G.scene.traverse(o => {
        if (!o.visible && !o.isLight) { let light = false; o.traverse(c => { if (c.isLight) light = true; }); if (!light) { o.visible = true; shown.push(o); } }
        if (o.frustumCulled && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) { o.frustumCulled = false; uncull.push(o); }
        // One triangle uploads the full buffers and binds the program. Keep every group of multi-material meshes.
        const g = o.geometry;
        if (o.isMesh && !g.groups.length && g.drawRange.count > 3) {
          ranges.set(g, g.drawRange.count);
          g.drawRange.count = 3;
        }
      });
      r.render(G.scene, G.camera);
    }
    catch (e) { console.warn('[prewarm] draw', e); }
    finally {
      for (const [g, count] of ranges) g.drawRange.count = count;
      for (const o of shown) o.visible = false;
      for (const o of uncull) o.frustumCulled = true;
    }
    const progs = r.info.programs || [];
    for (let i = 0; i < progs.length; i++) { try { progs[i].getUniforms(); progs[i].getAttributes(); } catch (e) { /* a failed program: three reports it */ } }
    r.info.reset(); stats.dms += performance.now() - t0;
    return shown.length;
  }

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
    const t0 = performance.now();
    let warm = [];
    try {
      const { stageModels } = await import('./warm-models.js');
      if (!stale()) warm = await stageModels(G, groups, stale, keptQuad, modelTools);
    } catch (e) { console.warn('[prewarm] staging unavailable', e); }
    const P = G.world.props;
    if (!stale() && !keeper && P?.glow) {
      keeper = P.glow({ x: 0, y: -500, z: 0 }, { size: 0.1 });
      keeper.set(0);
    }
    stats.models = warm.length;
    return {
      finish() {
        if (!stale()) {
          stats.hidden = drawAll();
          stats.textures = textures();
        }
        for (const f of warm) { try { f(); } catch (e) { console.warn('[prewarm] dispose', e); } }
        warm.length = 0;
        stats.ms = Math.round(performance.now() - t0);
      },
    };
  }

  return { stage, textures, drawAll, get stats() { return stats; } };
}
