/** The shipped rigs have one right-hand bone. Curl the existing finger surfaces in its
 * grip socket, with a separate opposing thumb. The three rest poses have different
 * digit lengths, palm curvature, and thumb webs. All fit measurements are in cm. */
import { Matrix3, Matrix4, Vector3 } from 'three';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { fittedGeometryVariant } from './guest-tailoring.js';
import { SWORD_PALMS, SUPPORT_PALMS } from './sword.js';

const fits = {
  dhari: {
    midline: [.8011, -.2536, .0216, .0424, -.0399, .0386, .0046, .0011, .0013],
    thumbWeb: [3.35, 4.8], thumbBase: [1.2, 4.1, 3], thumbTip: [5, 6, 10.8], thumbGrip: [5.95, 3.9, 4.6],
  },
  jaber: {
    midline: [-1.6132, .1247, .1474, .0322, .0124, .0411, .0011, .0001, -.0027],
    thumbWeb: [2.2, 4.4], thumbBase: [-.5, 2.3, .7], thumbTip: [2, 6, 3.5], thumbGrip: [3.6, 2.3, 3.4],
  },
  leader: {
    midline: [1.6105, .2823, .0958, .0458, .0177, .0689, .0081, -.0028, .0041],
    thumbWeb: [6.8, 8.9], thumbBase: [3, 6.8, 1.4], thumbTip: [9.8, 9.9, 7.1], thumbGrip: [8.05, 6.6, 4.8],
  },
  raider: {
    midline: [-.3314, .1877, .1235, .0638, -.0371, .0997, .0107, -.0082, -.0027],
    thumbWeb: [3.7, 4.85], thumbBase: [1.8, 3.3, 1.1], thumbTip: [6.1, 5.3, 5.3], thumbGrip: [5.42, 3.1, 4.4],
  },
};
const supportFits = {
  jaber: {
    midline: [-2.3474, -.0405, .1632, .0492, .0175, .0376, -.0013, -.0011, -.0026],
    thumbWeb: [3.6, 5.3], thumbBase: [-1, 3, .5], thumbTip: [2, 8, 5.3], thumbGrip: [3.1, 2.3, 4.5],
  },
  dhari: {
    midline: [1.4847, -.2607, .2034, .0433, -.0287, .0496, .0041, -.0016, .0008],
    thumbWeb: [4.1, 5.7], thumbBase: [1.2, 4.1, 3], thumbTip: [7, 6.6, 9.5], thumbGrip: [6.6, 4.2, 5],
  },
};
const variants = new WeakMap();

function curl(fit, shaft, point, out, shaftRadius) {
  const { x, y, z } = point;
  out.copy(point);
  if (z < 1) return out;  // Cuff and heel of the hand.
  const [cx, cy, cz] = shaft, across = y - cy, distal = z - cz;
  const [a, b, c, d, e, f, g, h, i] = fit.midline;
  // Rest midline of this finger row, fitted to cross-sections of the neutral mesh.
  const palm = a + b * across + d * across * across;
  const linear = c + e * across + g * across * across;
  const quadratic = f + h * across;
  const mid = palm + distal * (linear + distal * (quadratic + distal * i));
  const slope = t => linear + t * (2 * quadratic + 3 * i * t);
  const grad = slope(distal), normalLength = Math.hypot(1, grad);
  const thickness = (x - mid) / normalLength;
  // Preserve the length and thickness of each digit as its centre wraps the hilt.
  const arc = distal * (Math.hypot(1, linear) + 4 * Math.hypot(1, slope(distal / 2)) + normalLength) / 6 + thickness * grad;
  const knuckleRadius = shaftRadius + .9;  // Handle radius plus finger-pad depth.
  const radius = lerp(cx - palm, knuckleRadius, smoothstep(0, 4.5, arc));
  let angle = arc / ((radius + knuckleRadius) / 2);
  if (angle > 3.3) angle = 3.3 + (angle - 3.3) / (1 + .4 * (angle - 3.3));
  const bend = smoothstep(-.25, 2.7, distal);
  out.x = lerp(x, cx - (radius - thickness) * Math.cos(angle), bend);
  out.z = lerp(z, cz + (radius - thickness) * Math.sin(angle), bend);

  const web = smoothstep(fit.thumbWeb[0], fit.thumbWeb[1], y);
  if (web) {
    const base = fit.thumbBase, tip = fit.thumbTip, grip = fit.thumbGrip;
    const dx = tip[0] - base[0], dy = tip[1] - base[1], dz = tip[2] - base[2];
    const along = ((x - base[0]) * dx + (y - base[1]) * dy + (z - base[2]) * dz) / (dx * dx + dy * dy + dz * dz);
    const oppose = smoothstep(0, .95, along) * smoothstep(1, 2, z);
    out.x = lerp(out.x, x + (grip[0] + shaftRadius - 1.65 - tip[0]) * oppose, web);
    out.y = lerp(y, y + (grip[1] - tip[1]) * oppose, web);
    out.z = lerp(out.z, z + (grip[2] - tip[2]) * oppose, web);
  }
  return out;
}

const quantize = value => Math.round(clamp(value, -1, 1) * 32767);

/** Build once per shared model. The same position/normal buffers serve every instance
 * and index-only LOD. Open hands keep the untouched donor, including the original UVs. */
export function closedSwordHand(modelId, geometry, mesh, socket, radius = .0165, left = false) {
  const fit = (left ? supportFits : fits)[modelId];
  if (!fit || !socket) return null;
  const { position, normal, skinIndex, skinWeight } = geometry.attributes;
  let sizes = variants.get(position);
  const key = left ? -radius : radius;
  if (sizes?.has(key)) return sizes.get(key);
  const shaft = (left ? SUPPORT_PALMS : SWORD_PALMS)[modelId].map(metres => metres * 100);
  const shaftRadius = radius * 100;
  if (left) shaft[1] *= -1;
  shaft[0] += shaftRadius - (left ? 2 : 1.65);
  const handIndex = mesh.skeleton.bones.findIndex(bone => bone.name === (left ? 'LeftHand' : 'RightHand'));
  if (handIndex < 0 || !position.normalized || !(position.array instanceof Int16Array)) return null;
  socket.updateWorldMatrix(true, false);
  const hand = mesh.skeleton.bones[handIndex];
  const toGrip = new Matrix4().makeScale(100, left ? -100 : 100, 100).multiply(socket.matrixWorld.clone().invert())
    .multiply(hand.matrixWorld).multiply(mesh.skeleton.boneInverses[handIndex]).multiply(mesh.bindMatrix);
  const toBind = toGrip.clone().invert();
  const toGripNormal = new Matrix3().getNormalMatrix(toGrip), toBindNormal = new Matrix3().getNormalMatrix(toBind);
  const point = new Vector3(), closed = new Vector3(), n = new Vector3(), probe = new Vector3();
  const u = new Vector3(), v = new Vector3(), du = new Vector3(), dv = new Vector3();
  const rows = [position.count, 0];
  for (let vertex = 0; vertex < position.count; vertex++) {
    let weight = 0;
    for (let joint = 0; joint < skinIndex.itemSize; joint++) {
      if (skinIndex.getComponent(vertex, joint) === handIndex) weight += skinWeight.getComponent(vertex, joint);
    }
    if (weight < .5) continue;
    point.fromBufferAttribute(position, vertex).applyMatrix4(toGrip);
    curl(fit, shaft, point, closed, shaftRadius);
    if (closed.distanceToSquared(point) < 1e-8) continue;

    // Deform two surface tangents so the authored shading follows every curled pad.
    n.fromBufferAttribute(normal, vertex).applyNormalMatrix(toGripNormal);
    if (Math.abs(n.y) < .9) u.set(0, 1, 0); else u.set(1, 0, 0);
    u.cross(n).normalize(); v.crossVectors(n, u);
    curl(fit, shaft, probe.copy(point).addScaledVector(u, .005), du, shaftRadius).sub(closed);
    curl(fit, shaft, probe.copy(point).addScaledVector(v, .005), dv, shaftRadius).sub(closed);
    n.crossVectors(du, dv).applyNormalMatrix(toBindNormal);
    closed.applyMatrix4(toBind);
    rows.push(vertex, quantize(closed.x), quantize(closed.y), quantize(closed.z), quantize(n.x), quantize(n.y), quantize(n.z));
  }
  rows[1] = (rows.length - 2) / 7;
  const apply = fittedGeometryVariant(Int16Array.from(rows).buffer, .18);
  if (!sizes) variants.set(position, sizes = new Map());
  sizes.set(key, apply);
  return apply;
}
