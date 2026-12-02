import * as THREE from 'three';

// Hilt midpoint in each model's gripR socket space, measured on its rendered right hand.
// The normalized prop's midpoint is at y = 0.11. Its transform stays constant through the clip.
export const SWORD_PALMS = {
  dhari: [0.041, 0, 0.045],
  leader: [0.059, 0.033, 0.046],
  raider: [0.033, -0.005, 0.043],
};

export function attachSword(actor, modelId, sword) {
  const hand = actor.socket('gripR');
  hand.add(sword);
  sword.rotation.set(0, Math.PI, 0);
  const palm = SWORD_PALMS[modelId];
  if (palm) sword.position.fromArray(palm);
  else sword.position.set(0, 0, 0);
  sword.position.y -= 0.11;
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
