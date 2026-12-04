import * as THREE from 'three';

// Hilt midpoint in each model's gripR socket space, measured on its rendered right hand.
// The normalized prop's midpoint is at y = 0.11. Its transform stays constant through the clip.
export const SWORD_PALMS = {
  dhari: [0.041, 0, 0.045],
  jaber: [0.015, -0.01, 0.034],
  leader: [0.059, 0.033, 0.046],
  raider: [0.033, -0.005, 0.043],
};
// Left-hand support grip, measured independently (the donor hands are not mirrored copies).
export const SUPPORT_PALMS = { jaber: [.01, .015, .045], dhari: [.045, 0, .05] };
// Real rifle cross-sections: its stock lies above the prop origin; the hanging sling does not.
export const RIFLE_PALM = { radius: .028, depth: .10, support: .087 };

export function attachSword(actor, modelId, sword) {
  attachHandItem(actor, modelId, sword, .11);
}

/** Match the prop's handle to the same palm surface used by its closed fingers. */
export function handPalm(modelId, out, radius = .0165) {
  const palm = SWORD_PALMS[modelId];
  if (palm) out.fromArray(palm); else out.set(0, 0, 0);
  if (palm) out.x += radius - .0165;
  return out;
}

export function attachHandItem(actor, modelId, sword, grip = 0, radius = .0165, turn = Math.PI, depth = 0) {
  const hand = actor.socket('gripR');
  hand.add(sword);
  sword.rotation.set(0, turn, 0);
  handPalm(modelId, sword.position, radius).y -= grip * sword.scale.y;
  if (depth) sword.position.add(shaft.set(0, 0, -depth * sword.scale.z).applyQuaternion(sword.quaternion));
  actor.setHandGrip(radius);
}

const palm = new THREE.Vector3(), shaft = new THREE.Vector3(), top = new THREE.Vector3(), side = new THREE.Vector3();
const frame = new THREE.Matrix4(), rotation = new THREE.Quaternion(), parent = new THREE.Quaternion(), carry = new THREE.Quaternion(0, 1, 0, 0);
/** Aim a held shaft without moving its handle out of the palm. Scratch objects are shared. */
export function pointHandItem(actor, modelId, item, target, grip = 0, radius = .02, weight = 1) {
  const socket = actor.socket('gripR');
  socket.updateWorldMatrix(true, false);
  socket.localToWorld(handPalm(modelId, palm, radius));
  shaft.subVectors(target, palm);
  if (shaft.lengthSq() < 1e-8) return;
  shaft.normalize(); top.set(0, 1, 0).addScaledVector(shaft, -shaft.y).normalize();
  if (top.lengthSq() < .5) top.set(0, 0, 1);
  side.crossVectors(shaft, top); frame.makeBasis(side, shaft, top);
  rotation.setFromRotationMatrix(frame); socket.getWorldQuaternion(parent).invert(); rotation.premultiply(parent);
  if (weight < 1) rotation.slerp(carry, 1 - weight);
  item.quaternion.copy(rotation);
  item.position.set(0, -grip * item.scale.y, 0).applyQuaternion(rotation).add(handPalm(modelId, palm, radius));
}

const standIns = new WeakMap();

/** The missing-model prop has the same attachment and a distinct handle, in a single draw. */
export function makeStandInSword(G) {
  if (!standIns.has(G)) {
    const leather = 0x563a2b, iron = 0x62625d, steel = 0xb4b8b6;
    // Each ring is [height, width radius, depth radius, colour] in prop space.
    const rings = [
      [0, 0, 0, iron], [0.018, 0.024, 0.024, iron], [0.052, 0.018, 0.018, iron],
      [0.065, 0.0165, 0.0165, leather], [0.17, 0.0165, 0.0165, leather],
      [0.18, 0.018, 0.079, iron], [0.20, 0.016, 0.079, iron],
      [0.211, 0.006, 0.026, steel], [0.81, 0.004, 0.021, steel], [0.95, 0, 0, steel],
    ];
    const positions = [], colors = [], indices = [], sides = 8;
    for (const [y, rx, rz, tint] of rings) {
      const color = new THREE.Color(tint);
      for (let i = 0; i < sides; i++) {
        const angle = i * Math.PI * 2 / sides;
        positions.push(rx * Math.cos(angle), y, rz * Math.sin(angle));
        colors.push(color.r, color.g, color.b);
      }
    }
    for (let row = 0; row + 1 < rings.length; row++) {
      for (let i = 0; i < sides; i++) {
        const a = row * sides + i, b = row * sides + (i + 1) % sides;
        indices.push(a, a + sides, b, b, a + sides, b + sides);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, G.shade.patch(new THREE.MeshLambertMaterial({ vertexColors: true })));
    mesh.name = 'standIn:sword';
    standIns.set(G, mesh);
  }
  return standIns.get(G).clone();
}
