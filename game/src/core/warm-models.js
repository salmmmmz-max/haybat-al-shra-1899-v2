/** Staged geometry for the covered load pass. Loaded only when a level is played. */
export async function stageModels(G, groups, stale, keptQuad, modelTools) {
  const { createHumanoid, humanoidMeasure, createQuadruped, makeRng } = modelTools;
  const A = G.assets, man = A.manifest || {}, ids = new Set();
  const bad = new Set(A.failed.filter(f => f.kind === 'model').map(f => f.id));   // never ask for a failed model (it would count as a stand-in on screen)
  for (const g of groups) for (const id of ((man.groups || {})[g] || {}).models || []) if (!bad.has(id)) ids.add(id);
  const cam = G.camera, warm = [], vr = G.vrng;
  G.vrng = makeRng('prewarm');
  cam.updateMatrixWorld(true);
  const forward = cam.getWorldDirection(cam.position.clone());
  let k = 0;
  const put = obj => {                  // in front of the camera, 5–9 m, side by side
    obj.visible = false;                // only drawAll needs the throwaway, including during asynchronous staging
    const i = k++, d = 5 + (i % 3) * 2, s = ((i % 5) - 2) * 1.2;
    obj.position.set(cam.position.x + forward.x * d - forward.z * s, cam.position.y - 1.2, cam.position.z + forward.z * d + forward.x * s);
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
        } else if (meta.kind === 'quadruped' || meta.kind === 'animal') {
          // (P6-ANIMALS, critique M8: the skinned hero program needs no throwaway — the level's hero bodies are made before this, hidden
          // in the scene, so finish()'s draw-all links it; a model with no hero in the level never draws skinned)
          const b = createQuadruped(G, id, { name: 'warm:' + id }), keep = !keptQuad.has(id); keptQuad.add(id); put(b.root); warm.push(() => b.dispose(keep));
        } else {
          const o = A.instance(id); if (!o) continue;
          G.scene.add(o); put(o); warm.push(() => { if (o.parent) o.parent.remove(o); });
        }
      } catch (e) { console.warn('[prewarm]', id, e); }
    }
    const P = G.world.props;
    if (P && P.make) { const it = P.make('torch'); G.scene.add(it); put(it); warm.push(() => { if (it.parent) it.parent.remove(it); }); }   // hand items (torch, rifles): props' shared item material
  } finally { G.vrng = vr; }
  return warm;
}
