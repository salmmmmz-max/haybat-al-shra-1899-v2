/** p4_stable PF-09a look check: ?m=zz_texcmp&model=camel|camelsit|tent|well&dist=6 — one model on flat sand at phone framing (the
 *  camel kneeling, as at a mount), for the 1024² → 512² texture comparison shots (.cache/shots/pf09a/). */
export const assets = ['camel', 'camelsit', 'tent', 'well', 'dhari'];
export async function run(G, p) {
  const { createQuadruped } = await import('../src/actors/quadruped.js');
  G.world.terrain.build({ seed: 5, duneAmp: 0, duneScale: 100, flats: [{ x: 0, z: 0, r: 300, fall: 10 }] });
  G.world.sky.setPreset(p.preset || 'morning'); G.actors.player.spawn(1.6, -1.2, 0.4);
  const model = p.model || 'camel', dist = +(p.dist || 6), h = +(p.h || 1.6);
  if (model === 'camel') { const b = createQuadruped(G, 'camel', { name: 'c' }); b.place(0, 0, 0.9); b.pose('kneel', { duration: 0 }); G.loop.add({ update(dt) { b.update(dt); } }, 30); }
  else G.world.props.spawn(model, { x: 0, z: 0, yaw: 0.9 });
  const g = G.world.terrain.heightAt(0, 0), ov = G.dev && G.dev.overlay && G.dev.overlay.el; if (ov) ov.style.display = 'none';
  G.loop.add({ lateUpdate() { G.camera.position.set(dist * 0.8, g + h, dist * 0.6); G.camera.lookAt(0, g + (model === 'tent' ? 1.4 : 0.9), 0); } }, 85);
  return {};
}
