/**
 * Chapter 4 helpers — small scene effects the world modules do not provide:
 *   circler()    vultures soaring in a circle over a spot (ONE InstancedMesh, level lifetime)
 *   ribbon()     the sandgrouse flight line الفراسة draws in the sky (one additive strip, alpha follows firasa.amount)
 *   supportRider()  film and pose the two mounted riders during the Sheikh's collapse
 *   hookLines()  run a callback when line N of a dialogue block is shown (staging inside a blocking talk)
 */
import * as THREE from 'three';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3();

/** vultures: `n` birds circling (x, z) at `h` metres above the ground; returns { update(dt), remove() } */
export function circler(G, { x, z, r = 14, h = 22, n = 5, speed = 5, scale = 2.4 }) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0.55, 0, 0, -0.45, -1.3, 0.22, -0.25, 0, 0, 0.55, 1.3, 0.22, -0.25, 0, 0, -0.45,
    0, 0, 0.55, 0.12, 0, 0.9, -0.12, 0, 0.9], 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);
  const mat = new THREE.MeshBasicMaterial({ color: 0x241c16, side: THREE.DoubleSide });
  G.shade.patch(mat);
  const mesh = new THREE.InstancedMesh(geo, mat, n); mesh.frustumCulled = false; mesh.renderOrder = 5;
  G.scene.add(mesh);
  const ph = [], rr = [], dir = [], hh = [];
  for (let i = 0; i < n; i++) { ph.push((i / n) * Math.PI * 2 + G.vrng.next()); rr.push(r * (0.7 + G.vrng.next() * 0.6)); dir.push(1); hh.push(h + (G.vrng.next() - 0.5) * 7); }
  let t = 0;
  const T = G.world.terrain;
  const api = {
    update(dt) {
      t += dt;
      for (let i = 0; i < n; i++) {
        const a = ph[i] + (speed / rr[i]) * t * dir[i];
        const px = x + Math.cos(a) * rr[i], pz = z + Math.sin(a) * rr[i];
        const vx = -Math.sin(a) * dir[i], vz = Math.cos(a) * dir[i];
        const py = T.heightAt(x, z) + hh[i] + Math.sin(t * 0.6 + ph[i]) * 1.2;
        _q.setFromEuler(_e.set(0, Math.atan2(vx, vz), -0.32 * dir[i]));
        _m.compose(_p.set(px, py, pz), _q, _s.set(scale, scale, scale));
        mesh.setMatrixAt(i, _m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    remove() { G.scene.remove(mesh); mesh.dispose(); geo.dispose(); mat.dispose(); },
  };
  api.update(0);
  return api;
}

/** the flight line of a sandgrouse flock: a flat additive strip along from → to at `height` m; set(a) 0..1 */
export function ribbon(G, from, to, height = 20, width = 3.2) {
  const T = G.world.terrain;
  const len = Math.hypot(to.x - from.x, to.z - from.z) || 1, segs = Math.max(2, Math.round(len / 14));
  const ux = (to.x - from.x) / len, uz = (to.z - from.z) / len, px = -uz * width * 0.5, pz = ux * width * 0.5;
  const pos = new Float32Array((segs + 1) * 2 * 3), idx = [];
  for (let i = 0; i <= segs; i++) {
    const x = from.x + (to.x - from.x) * (i / segs), z = from.z + (to.z - from.z) * (i / segs), y = T.heightAt(x, z) + height;
    pos.set([x + px, y, z + pz, x - px, y, z - pz], i * 6);
    if (i < segs) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3((from.x + to.x) / 2, height, (from.z + to.z) / 2), len);
  const mat = new THREE.MeshBasicMaterial({ color: 0xcfe4ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 60; mesh.visible = false;
  G.scene.add(mesh);
  return {
    set(a) { mat.opacity = a; mesh.visible = a > 0.01; },
    remove() { G.scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}

/** call table[`${blockId}:${lineIndex}`]() when that line of a d.talk block appears; removed with the beat */
export function hookLines(G, d, table) {
  let id = null, n = 0;
  const a = G.events.on('dialogue:open', e => { id = e && e.id; n = 0; });
  const b = G.events.on('dialogue:line', () => {
    const f = table[`${id}:${n++}`];
    if (f) { try { f(); } catch (err) { console.error('[ch4] line hook failed', err); } }
  });
  d.onEnd(() => { if (a) a(); if (b) b(); });
}

/** Misfer catches Mani from the adjacent saddle. Both seats keep their animation while the near hand finds the moving sleeve. */
export function supportRider(G, d, mani, misfer) {
  const rider = mani.actor.root, helper = misfer.actor.root, yaw = mani.riding.yaw;
  const shoulder = helper.getObjectByName('LeftArm'), elbow = helper.getObjectByName('LeftForeArm'), hand = helper.getObjectByName('LeftHand');
  const sleeve = rider.getObjectByName('RightArm'), sleeveEnd = rider.getObjectByName('RightForeArm');
  const shoulderPos = new THREE.Vector3(), elbowPos = new THREE.Vector3(), wristPos = new THREE.Vector3(), target = new THREE.Vector3();
  const axis = new THREE.Vector3(), bend = new THREE.Vector3(), elbowGoal = new THREE.Vector3();
  const from = new THREE.Vector3(), to = new THREE.Vector3(), rotation = new THREE.Quaternion(), parent = new THREE.Quaternion();
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const startPitch = rider.rotation.x, startRoll = rider.rotation.z, helperRoll = helper.rotation.z;
  misfer.actor.lookAt(mani.actor);
  const centre = rider.getWorldPosition(new THREE.Vector3()).lerp(helper.getWorldPosition(elbowPos), 0.5);
  centre.y += 0.47;
  const fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(37 / 2)) * Math.max(1, 1.25 / G.camera.aspect)));
  G.actors.cam.cut([centre.x + fx * 2.65 - fz * 0.48, centre.y + 0.63, centre.z + fz * 2.65 + fx * 0.48], centre.toArray(), fov);

  function aim(bone, start, end, goal) {
    from.subVectors(end, start).normalize(); to.subVectors(goal, start).normalize();
    bone.parent.getWorldQuaternion(parent);
    rotation.setFromUnitVectors(from, to).multiply(parent).premultiply(parent.invert());
    bone.quaternion.premultiply(rotation); bone.updateWorldMatrix(false, true);
  }

  let time = 0;
  const pose = G.loop.add({ lateUpdate(dt) {
    time += dt;
    const lean = THREE.MathUtils.smoothstep(time, 0.13, 0.95);
    rider.rotation.x = startPitch + 0.12 * lean;
    rider.rotation.z = startRoll + 0.48 * lean;
    const reach = THREE.MathUtils.smoothstep(time, 0.25, 0.81);
    helper.rotation.z = helperRoll - 0.20 * reach;
    if (!(shoulder && elbow && hand && sleeve && sleeveEnd)) return;   // stand-in meshes still show the two bodies bracing
    sleeve.getWorldPosition(target); sleeveEnd.getWorldPosition(elbowPos); target.lerp(elbowPos, 0.4);
    // His wrist stays in front of the outer sleeve so the fingers remain visible against the cloak.
    target.x += fx * 0.105 - fz * 0.11; target.z += fz * 0.105 + fx * 0.11;
    shoulder.getWorldPosition(shoulderPos); elbow.getWorldPosition(elbowPos); hand.getWorldPosition(wristPos);
    target.lerpVectors(wristPos, target, reach);
    // Solve the two arm segments in the vertical plane, keeping the elbow below the wrist.
    const upper = shoulderPos.distanceTo(elbowPos), lower = elbowPos.distanceTo(wristPos);
    axis.subVectors(target, shoulderPos); const distance = THREE.MathUtils.clamp(axis.length(), Math.abs(upper - lower) + 0.001, upper + lower - 0.001);
    axis.normalize(); bend.set(-fx * 0.22, -1, -fz * 0.22); bend.addScaledVector(axis, -bend.dot(axis)).normalize();
    const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
    elbowGoal.copy(shoulderPos).addScaledVector(axis, along).addScaledVector(bend, Math.sqrt(Math.max(0, upper * upper - along * along)));
    elbowGoal.lerpVectors(elbowPos, elbowGoal, reach);
    aim(shoulder, shoulderPos, elbowPos, elbowGoal);
    elbow.getWorldPosition(elbowPos); hand.getWorldPosition(wristPos); aim(elbow, elbowPos, wristPos, target);
  } }, 31);
  function release() {
    const index = G.loop.systems.findIndex(entry => entry.sys === pose);
    if (index < 0) return;
    G.loop.systems.splice(index, 1);
    rider.rotation.x = startPitch; rider.rotation.z = startRoll; helper.rotation.z = helperRoll;
    misfer.actor.lookAt(null);
  }
  d.onEnd(release);
  return release;
}
