/**
 * Motion contact sheet (p6_motion, dev only): one row of a character frozen at several clip times — the key frames of a clip in one
 * 844×390 shot, weapon in the hand as the game holds it.
 *   /harness/harness.html?m=motion&test=1&row=<who>:<clip>:<t>[:item][:yaw],...  &view=side|front|34|back &h=1.0 &gap=1.45 &d=<eye dist>
 *   e.g. row=dhari:parry:0.24:sword,dhari:parry:0.33:sword  (item: sword | rifle | jambiya | none; yaw in degrees, default 0 = facing +Z)
 * The rifle is laid from the right palm through the left hand (the game's fitRifle); `mirror` of nothing — clips are as built.
 */
export const assets = ['dhari', 'raider', 'leader', 'mani', 'fuhaid', 'moudi', 'sword', 'rifle', 'jambiya'];
export async function run(G, p) {
  const THREE = await import('three');
  const { createHumanoid } = await import('../src/actors/humanoid.js');
  const T = G.world.terrain;
  T.build({ seed: 5, duneAmp: 0, duneScale: 100, flats: [{ x: 0, z: 0, r: 300, fall: 10 }] });
  G.world.sky.setPreset(p.preset || 'morning', { duration: 0 });
  G.state.mode = 'play';
  G.actors.player.spawn(80, 80, 0);
  const specs = String(p.row || 'dhari:idle:0').split(','), gap = +(p.gap || 1.45), actors = [];
  const GRIP = { sword: 0.11, rifle: 0.40, jambiya: 0.05 };
  specs.forEach((s, i) => {
    const [who, clip, t, item = 'none', yaw = '0'] = s.split(':');
    const a = createHumanoid(G, who, { name: 'm' + i }); const x = (i - (specs.length - 1) / 2) * gap;
    a.place(x, 0, +yaw * Math.PI / 180); a.footIK = false;
    a.play(clip, { fade: 0, loop: false, from: +t }); a.retime(0);
    let obj = null;
    if (item !== 'none' && G.assets.instance(item)) { obj = G.assets.instance(item); a.socket('gripR').add(obj); obj.rotation.set(0, Math.PI, 0); obj.position.set(0, -GRIP[item], 0); }
    actors.push({ a, obj, item });
  });
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _z = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();
  function fitRifle(a, obj) {                       // as raiders.js / combat.js: barrel from the right palm through the left hand
    const grip = a.socket('gripR'), lh = a.socket('handL');
    grip.updateWorldMatrix(true, false); grip.getWorldPosition(_v); lh.getWorldPosition(_w);
    _w.sub(_v); if (_w.lengthSq() < 1e-6) return; _w.normalize();
    _z.set(0, 1, 0).addScaledVector(_w, -_w.y).normalize(); _x.crossVectors(_w, _z);
    _m.makeBasis(_x, _w, _z); _q.setFromRotationMatrix(_m); grip.getWorldQuaternion(_qi).invert(); _q.premultiply(_qi);
    obj.quaternion.copy(_q); _v.set(0, -GRIP.rifle, 0).applyQuaternion(_q); obj.position.copy(_v);
  }
  const h = +(p.h || 0.95), n = specs.length, d = +(p.d || Math.max(3.6, n * gap * 0.62 + 1.2));
  G.loop.add({ update(dt) {
    for (const { a, obj, item } of actors) { a.update(dt); if (obj && item === 'rifle') fitRifle(a, obj); }
    const v = p.view || 'front', g = T.heightAt(0, 0); let eye;
    if (v === '34') eye = [d * 0.35, 1.4, d * 0.94]; else if (v === 'back') eye = [0, 1.5, -d]; else if (v === 'high') eye = [d * 0.3, 2.6, d * 0.9]; else eye = [0, 1.25, d];
    G.actors.cam.cut([eye[0], eye[1] + g, eye[2]], [0, h + g, 0]);
  } }, 75);
  // the contact sheet shows the figures only: the dev overlay and the HUD buttons are hidden
  for (const e of document.querySelectorAll('pre, .tb')) e.style.display = 'none';
  return { actors };
}
