import * as THREE from 'three';
import { clamp, pushContactFraction, smoothstep } from '../core/math.js';

// One short side step. The normal rising cut still supplies its upper body, weapon and hit timing.
export const COUNTER_STEP = { distance: 0.46, time: 0.35, guardAfterHit: 0.28 };

// Heel, outer edge and toe samples from the shipped Dhari shoes. The far mesh shares their vertex buffer.
const SOLE = [[26561, 26564, 25638, 29997, 25636], [1835, 2612, 2659, 2617, 2510, 2624, 2623, 2621, 2619]];

function insideFraction(x, z, dx, dz, cx, cz, r) {
  const ax = x - cx, az = z - cz;
  const r2 = Math.max(r * r, ax * ax + az * az); // A player already outside can still step inward.
  if ((ax + dx) ** 2 + (az + dz) ** 2 <= r2) return 1;
  const a = dx * dx + dz * dz, b = ax * dx + az * dz;
  return a ? clamp((-b + Math.sqrt(Math.max(0, b * b + a * (r2 - ax * ax - az * az)))) / a, 0, 1) : 1;
}

function permitted(G, fight, p, dx, dz) {
  let f = 1;
  for (const foe of fight.foes) if (foe.visible && !foe.out) f = Math.min(f, pushContactFraction(p.x, p.z, dx, dz, foe.pos.x, foe.pos.z, 0.7));
  const props = G.world?.props?.colliders;
  if (props) for (const c of props) f = Math.min(f, pushContactFraction(p.x, p.z, dx, dz, c.x, c.z, c.r + 0.35));
  const a = fight.arena, b = G.world?.level?.current?.bounds;
  if (a) f = Math.min(f, insideFraction(p.x, p.z, dx, dz, a.cx, a.cz, a.r));
  if (b) f = Math.min(f, insideFraction(p.x, p.z, dx, dz, b.x, b.z, b.r));
  return f;
}

export function createCounterStep(G) {
  const feet = [new THREE.Vector3(), new THREE.Vector3()], probe = new THREE.Vector3(), landing = new THREE.Vector3();
  const soles = [new THREE.Quaternion(), new THREE.Quaternion()], spineWorld = new THREE.Quaternion(), frame = new THREE.Quaternion();
  const pose = [], hipPosition = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let hips, spine, blend = 1, releasing = false;
  let actor, skin, leadFoot, side = 0, issued = false, lifted = false, stopped = false, originX, originZ, dx, dz, progress, phase;
  let ground;
  function soleClearance(i) {
    let low = Infinity;
    for (const id of SOLE[i]) {
      skin.localToWorld(skin.getVertexPosition(id, probe));
      const h = probe.y - ground.heightAt(probe.x, probe.z);
      if (h < low) { low = h; landing.copy(probe); }
    }
    return low;
  }
  // On the planted half of the move, hold the supporting ankle at its start position in the world.
  // The leading foot lands first. The trailing foot then closes under the hips before guard returns.
  function footTarget(i, target, rotation) {
    const lead = i === leadFoot;
    const u = lead ? smoothstep(0, 0.54, phase) : smoothstep(0.43, 1, phase);
    // Recover one foot at a time as the guard stance takes over, with a small lift while that foot moves.
    const home = releasing ? (lead ? smoothstep(0.42, 1, 1 - blend) : smoothstep(0, 0.56, 1 - blend)) : 0;
    const hold = 1 - home;
    rotation.slerp(soles[i], hold);
    const f = feet[i], x = f.x + dx * u, z = f.z + dz * u;
    target.x += (x - target.x) * hold; target.z += (z - target.z) * hold;
    const lift = 0.09 * Math.sin(Math.PI * u);
    target.y += (ground.heightAt(x, z) + f.y + lift - target.y) * hold + 0.055 * Math.sin(Math.PI * home);
  }
  function preparePose() {
    // Keep the blade's authored upper-body rotation while the legs support this particular step.
    spine.getWorldQuaternion(spineWorld);
    // On a left step the sword starts outside the opponent. Turn the trunk through the cut while both hands stay on their rig.
    if (leadFoot === 0) {
      const turn = smoothstep(0, 0.45, phase) * (1 - smoothstep(0.83, 1.16, phase));
      spineWorld.premultiply(frame.setFromAxisAngle(up, -0.36 * turn * blend));
    }
    for (const joint of pose) joint.bone.quaternion.slerp(joint.rotation, blend);
    hips.position.lerp(hipPosition, blend);
    hips.getWorldPosition(probe); probe.y -= 0.12 * Math.sin(Math.PI * Math.min(1, phase)) * blend;
    hips.parent.worldToLocal(probe); hips.position.copy(probe);
    spine.parent.getWorldQuaternion(frame); spine.quaternion.copy(frame.invert().multiply(spineWorld));
    hips.updateMatrixWorld(true);
  }
  function clear() {
    if (actor) { actor.stepFootTarget = null; actor.stepPose = null; }
    actor = skin = null; pose.length = 0; side = 0; releasing = false;
  }
  return {
    get side() { return side; },
    begin(s, rightX, rightZ, foe, fight) {
      const pl = G.actors.player, p = pl.pos;
      clear(); actor = pl.actor; side = s; leadFoot = s < 0 ? 0 : 1; blend = 1; issued = lifted = stopped = false; phase = progress = 0; originX = p.x; originZ = p.z;
      const fx = foe.pos.x - p.x, fz = foe.pos.z - p.z, distance = Math.hypot(fx, fz);
      const close = Math.min(s < 0 ? 0.61 : 0.53, Math.max(0, distance - 1.45) * 1.8) / (distance || 1);
      dx = s * rightX * COUNTER_STEP.distance + fx * close; dz = s * rightZ * COUNTER_STEP.distance + fz * close;
      const fraction = permitted(G, fight, p, dx, dz); dx *= fraction; dz *= fraction;
      ground = G.world?.terrain;
      if (!actor.root || !ground || Math.hypot(dx, dz) < 0.08) return;
      const l = actor.root.getObjectByName('LeftFoot'), r = actor.root.getObjectByName('RightFoot');
      hips = actor.root.getObjectByName('Hips'); spine = actor.root.getObjectByName('Spine');
      if (!l || !r || !hips || !spine) return;
      hips.traverse(bone => {
        if (bone === hips || /^(Left|Right)(UpLeg|Leg|Foot|ToeBase)$/.test(bone.name)) pose.push({ bone, rotation: bone.quaternion.clone() });
      });
      hipPosition.copy(hips.position); l.getWorldQuaternion(soles[0]); r.getWorldQuaternion(soles[1]);
      l.getWorldPosition(feet[0]); r.getWorldPosition(feet[1]);
      actor.root.traverseVisible(o => { if (o.isSkinnedMesh && o.geometry.attributes.position.count === 32366) skin = o; });
      for (let i = 0; i < feet.length; i++) {
        const f = feet[i];
        f.y = clamp(f.y - ground.heightAt(f.x, f.z) - (skin ? soleClearance(i) : 0), 0.04, 0.22);
      }
      actor.stepFootTarget = footTarget; actor.stepPose = preparePose;
    },
    advance(fight, time, dt, velocity) {
      phase = time / COUNTER_STEP.time;
      const next = smoothstep(0, 0.77, phase), part = next - progress; progress = next;
      if (!dt || part <= 0 || stopped) return;
      const p = G.actors.player.pos, f = permitted(G, fight, p, dx * part, dz * part);
      velocity.x = dx * part * f / dt; velocity.z = dz * part * f / dt;
      // A body that enters this route can shorten it even after Dhari commits.
      if (f < 1) { dx = p.x - originX + velocity.x * dt; dz = p.z - originZ + velocity.z * dt; stopped = true; }
    },
    afterPose() {
      if (!skin || issued) return;
      const clearance = soleClearance(leadFoot);
      if (clearance > 0.035) lifted = true;
      if (lifted && phase >= 0.45 && clearance <= 0.011) {
        issued = true;
        G.events.emit('combat:stepPlant', { actor, foot: leadFoot ? 'right' : 'left', x: landing.x, y: landing.y - clearance, z: landing.z });
      }
    },
    release(dt, settle) {
      side = 0; issued = true;
      if (!actor || !settle) { clear(); return; }
      releasing = true; blend = Math.max(0, blend - dt / 0.36);
      if (!blend) clear();
    },
    get releasing() { return releasing; },
    clear,
  };
}
