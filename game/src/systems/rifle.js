/**
 * The matchlock (p2_combat; p6_motion: moved out of combat.js — only the raid fires it, so its code rides in the raid's chunk instead of
 * the boot: the chapter imports this file and calls G.sys.combat.installRifle(createRifle) before its first shot). Contract unchanged:
 * G.sys.combat.rifle({ target, tolerance = 4°, steady = 1.2 }) → Promise<'hit'|'miss'> (see combat.js header). p6_motion: he drops to
 * one knee and brings the gun to bear (104 Side_Shot, yawed 157° in the pipeline so its hold aims ahead), holds it alive, the shot
 * kicks through his body (humanoid.recoil — the clip has none), then the standing reload.
 */
import * as THREE from 'three';
import { handPalm, RIFLE_PALM } from '../actors/sword.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = { x: 0, y: 0, z: 0 };

/** env: { ui, RS: { state, readyT } (shared with combat.js), juice(), assistOf(), swallow(p), pl(), ev(name, payload), TIMING, M (math
 *  helpers) } — combat.js hands over its table and helpers: importing either from here would make esbuild move them into a chunk of
 *  their own that the boot then loads as a separate (worse-compressed) file */
export function createRifle(G, { ui, RS, juice, assistOf, swallow, pl, ev, TIMING, M }) {
  const { yawOf, right, dampAngle, DEG, pointOf } = M;
  const rifleHook = {
    update(dt) {
      const R = RS.state, Pl = pl(), a = Pl.actor; if (!R) return false;
      const cam = G.actors.cam;
      R.t += dt;
      // sway while not steady (decays with the الثبات ring)
      const st = G.sys.steady, prog = st && st.activeRequest ? st.progress : (R.steady ? 1 : 0);
      if (!R.fired && cam) { const amp = 0.0045 * (1 - prog); cam.yaw += Math.sin(R.t * 1.9) * amp * dt * 8; cam.pitch += Math.sin(R.t * 2.7 + 1) * amp * dt * 5; }
      Pl.drive(0, 0, R.fired ? Pl.yaw : dampAngle(Pl.yaw, cam ? cam.yaw : Pl.yaw, 10, dt), dt);
      atShoulder(Pl, cam);
      a.update(dt);
      kick(a, dt);
      fitRifle(Pl);
      return true;
    },
  };
  /** p6_motion: the shot's kick through his body, additive after the mixer (the library's rifle clips carry none): chest and head
   *  tipped back about his left axis, a(t) = x·e^(1−x), x = 14 t — peak at 0.07 s, settled by ≈ 0.4 s. (fix: the three bones are found
   *  once per actor and the quaternions are scratch — it walked the actor tree three times and cloned three quaternions every frame) */
  const KQ = new THREE.Quaternion(), KP = new THREE.Quaternion(), KR = new THREE.Quaternion(), KA = new THREE.Vector3(), KB = { Spine01: 0.07, Spine02: 0.05, Head: 0.05 };
  const KBones = [], KAng = []; let kOwner = null;
  function kick(a, dt) {
    const R = RS.state; if (!R || !(R.rcT < 0.45)) return;
    if (kOwner !== a) {                                                  // once per actor (parent before child: the traverse order)
      kOwner = a; KBones.length = KAng.length = 0;
      a.root.traverse(o => { if (o.isBone && o.parent && KB[o.name] !== undefined) { KBones.push(o); KAng.push(KB[o.name]); } });
    }
    R.rcT += dt; const x = 14 * R.rcT, k = x * Math.exp(1 - x);
    a.root.getWorldQuaternion(KQ); KA.set(1, 0, 0).applyQuaternion(KQ);
    for (let i = 0; i < KBones.length; i++) {
      const b = KBones[i];
      b.parent.getWorldQuaternion(KP); KQ.setFromAxisAngle(KA, -KAng[i] * k);   // (getWorldQuaternion refreshes the parent chain itself)
      KR.copy(KP).invert().multiply(KQ).multiply(KP); b.quaternion.premultiply(KR);
    }
  }
  function fitRifle(Pl) {
    const obj = Pl.itemObject, a = Pl.actor;
    if (!obj || Pl.item !== 'rifle' || !RS.state || RS.state.lowered) { a.supportRifle(null); return; }
    const grip = a.socket('gripR'), lh = a.socket('handL');
    grip.updateWorldMatrix(true, false); grip.localToWorld(handPalm(Pl.modelId, _v, RIFLE_PALM.radius)); lh.getWorldPosition(_w);
    _w.sub(_v); if (_w.lengthSq() < 1e-6) return; _w.normalize();
    const up = _f; up.x = -_w.x * _w.y; up.y = 1 - _w.y * _w.y; up.z = -_w.z * _w.y; const ul = Math.hypot(up.x, up.y, up.z) || 1;
    RZ.set(up.x / ul, up.y / ul, up.z / ul); RX.crossVectors(_w, RZ);
    RM.makeBasis(RX, _w, RZ); RQ.setFromRotationMatrix(RM);
    grip.getWorldQuaternion(RQI).invert(); RQ.premultiply(RQI);
    if (RS.state.kick > 0) { RS.state.kick = Math.max(0, RS.state.kick - G.time.dt * 6); RQK.setFromAxisAngle(RXA, -0.35 * RS.state.kick); RQ.multiply(RQK); }
    const real = !!obj.userData.meta;
    obj.quaternion.copy(RQ); _v.set(0, -0.40 * obj.scale.y, real ? -RIFLE_PALM.depth * obj.scale.z : 0).applyQuaternion(RQ); obj.position.copy(_v).add(handPalm(Pl.modelId, _w, RIFLE_PALM.radius));
    a.supportRifle(obj, .72, Math.min(1, RS.state.t / .35), real ? RIFLE_PALM.support : 0);
  }
  const RZ = new THREE.Vector3(), RX = new THREE.Vector3(), RM = new THREE.Matrix4(), RQ = new THREE.Quaternion(), RQI = new THREE.Quaternion(), RQK = new THREE.Quaternion(), RXA = new THREE.Vector3(1, 0, 0);
  // over his right shoulder: the follow camera centres its target, so while aiming it follows a point TIMING.rifle.shoulder m to his
  // right — the reticle (the screen centre) sits beside his head and the target is seen, never hidden behind him
  const SHOULDER = { pos: new THREE.Vector3() }, _sr = { x: 0, y: 0, z: 0 };
  function atShoulder(Pl, cam) { right(cam ? cam.yaw : Pl.yaw, _sr); const k = TIMING.rifle.shoulder; SHOULDER.pos.set(Pl.pos.x + _sr.x * k, Pl.pos.y, Pl.pos.z + _sr.z * k); }
  return async function rifle({ target, tolerance = 4, steady = 1.2 } = {}, sc = G.scope) {
    const Pl = pl(), cam = G.actors.cam;
    await sc.until(() => !RS.state && G.time.now >= RS.readyT);        // the reload: no second shot before 6 s
    const tol = (tolerance > 1.6 ? tolerance * DEG : tolerance) * assistOf().rifleTol;   // C2-14: «قصة» widens the aim
    const prevItem = Pl.item;
    const R = RS.state = { t: 0, fired: false, steady: false, kick: 0, lowered: false, target, rcT: 9 };
    Pl.equip('rifle', { hand: true }); Pl.setScripted(false);
    Pl.combat = rifleHook;
    // p6_motion: he drops to one knee and brings the gun to bear (Side_Shot, yawed so its hold aims ahead), then holds it alive: the
    // clip's own aimed stretch plays back and forth slowly (not a frozen frame)
    { const Am = TIMING.anim.aim; Pl.actor.overlay(null); Pl.actor.play('aim', { fade: 0.3, loop: false, from: Am.from }); Pl.actor.holdBetween(Am.hold[0], Am.hold[1], Am.rate); }
    ui.mode = 'rifle'; ui.hold = 'combat.rifle.steady';
    const layer = G.assets.manifest.sounds?.['match.hiss']?.L[0];
    const wick = layer && G.audio.loop(layer.ids[0], { volume: layer.gain, fade: 0.14 });
    const offPause = G.events.on('pause', e => wick?.setVolume(e.paused ? 0 : layer.gain, 0.02));
    const cool = () => { offPause(); wick?.stop(0.025); };
    const restore = () => {
      cool();
      if (RS.state === R) RS.state = null;
      if (Pl.combat === rifleHook) Pl.combat = null;
      if (cam) { if (cam.setFov) cam.setFov(null, 0.5); if (cam.setDistance) cam.setDistance(null); if (cam.follow) cam.follow(); }
      if (ui.mode === 'rifle') { ui.mode = null; ui.hold = null; }
    };
    sc.onEnd(restore);
    try {
      // ease the view NEAR the target (TIMING.rifle.offset° to one side): the last degrees are the player's aim
      if (cam) {
        if (cam.setFov) cam.setFov(TIMING.rifle.fov, 0.5); if (cam.setDistance) cam.setDistance(2.3);
        if (cam.follow) { atShoulder(Pl, cam); cam.follow(SHOULDER); }
        const tp = pointOf(target), px = tp.x, py = tp.y, pz = tp.z, dx = px - Pl.pos.x, dz = pz - Pl.pos.z, side = G.rng.next() < 0.5 ? -1 : 1;
        const off = TIMING.rifle.offset * DEG * side, yy = yawOf(dx, dz) + off, dist = Math.hypot(dx, dz);
        if (cam.frame) swallow(cam.frame({ x: Pl.pos.x + Math.sin(yy) * dist, y: py, z: Pl.pos.z + Math.cos(yy) * dist }, { duration: 0.6 }));
      }
      ev('rifle:aim', { target });
      const ok = await G.sys.steady.hold({ target: null, seconds: steady, labelKey: 'combat.rifle.steady' });
      if (!ok) return 'miss';
      R.steady = true; ui.hold = 'combat.rifle.fire';
      await sc.until(() => !G.sys.interact.held || G.state.fastText);
      // fire
      const err = cam ? cam.aimError(target) : 0, hit = err <= tol;
      cool();
      R.fired = true; R.kick = 1; R.rcT = 0;                               // p6_motion: the kick goes through his body (Side_Shot has none)
      const obj = Pl.itemObject; if (obj) { obj.updateWorldMatrix(true, false); _v.set(0, 1.5, 0).applyMatrix4(obj.matrixWorld); juice().flash(_v); juice().smoke(_v); }
      juice().shake(0.7); juice().haptic(50);
      // where the ball strikes: the target (hit) or the sand along the line of sight
      let ix, iz;
      if (hit) { const tp = pointOf(target); ix = tp.x; iz = tp.z; juice().dust({ x: ix, y: tp.y, z: iz }, 0.9); _w.set(tp.x, tp.y, tp.z); juice().sparks(_w, null, 8); }
      else { G.camera.getWorldDirection(_w); const T = G.world.terrain; let s = 4; for (; s < 160; s += 2) { const x = G.camera.position.x + _w.x * s, y = G.camera.position.y + _w.y * s, z = G.camera.position.z + _w.z * s; if (y < T.heightAt(x, z)) break; } ix = G.camera.position.x + _w.x * s; iz = G.camera.position.z + _w.z * s; juice().dust({ x: ix, z: iz }, 0.8); }
      RS.readyT = G.time.now + TIMING.rifle.reload;
      ev('rifle:fire', { hit, x: ix, z: iz, err: +(err / DEG).toFixed(2) });
      ui.hold = null;
      // the reload: lower the gun, ramrod (the clip), then back to what he held
      await (G.state.fastText ? sc.sleep(0.05) : sc.sleep(0.45));
      R.lowered = true;
      Pl.actor.play('reload', { fade: TIMING.anim.reload.fade, loop: false });   // (a longer fade: he rises from the kneel into it)
      ev('rifle:reload', {});
      swallow((async () => {
        try { await sc.sleep(G.state.fastText ? 0.05 : 3.2); }
        finally { if (RS.state === R) { restore(); Pl.actor.play('idle', { fade: 0.5 }); Pl.equip(prevItem === 'rifle' ? 'rifle' : prevItem); } }
      })());
      if (cam) { if (cam.setFov) cam.setFov(null, 0.6); if (cam.setDistance) cam.setDistance(null); if (cam.follow) cam.follow(); }
      ui.mode = null;
      return hit ? 'hit' : 'miss';
    } finally {
      if (!R.fired) restore();
    }
  };
}
