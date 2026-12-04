import { Quaternion, Vector3 } from 'three';

/** Small additive support-arm IK. Capture the authored pose after animation;
 * repeated fits restore it first, so a scene's final rifle aim can replace a fit. */
export function createRifleSupport(A, F, H) {
  const qa = A.quaternion.clone(), qf = F.quaternion.clone(), qh = H.quaternion.clone();
  const shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3();
  const direction = new Vector3(), pole = new Vector3(), oldDirection = new Vector3();
  const goalElbow = new Vector3(), goalWrist = new Vector3(), from = new Vector3(), to = new Vector3();
  const delta = new Quaternion(), parent = new Quaternion(), local = new Quaternion();
  A.getWorldPosition(shoulder); F.getWorldPosition(elbow); H.getWorldPosition(wrist);
  const a = shoulder.distanceTo(elbow), b = elbow.distanceTo(wrist);

  function turn(bone) {
    delta.setFromUnitVectors(from.normalize(), to.normalize());
    bone.parent.getWorldQuaternion(parent);
    local.copy(parent).invert().multiply(delta).multiply(parent);
    bone.quaternion.premultiply(local);
    bone.updateWorldMatrix(false, true);
  }

  return {
    capture() { qa.copy(A.quaternion); qf.copy(F.quaternion); qh.copy(H.quaternion); },
    fit(targetWristWorld, desiredHandWorldQuaternion, weight = 1) {
      A.quaternion.copy(qa); F.quaternion.copy(qf); H.quaternion.copy(qh);
      A.updateWorldMatrix(true, true);
      if (weight <= 0 || a < 1e-6 || b < 1e-6) return;
      weight = Math.min(1, weight);
      A.getWorldPosition(shoulder); F.getWorldPosition(elbow); H.getWorldPosition(wrist);
      oldDirection.subVectors(wrist, shoulder).normalize();
      if (oldDirection.lengthSq() < .5) oldDirection.subVectors(elbow, shoulder).normalize();
      direction.subVectors(targetWristWorld, shoulder);
      let d = direction.length();
      if (d > 1e-6) direction.multiplyScalar(1 / d); else direction.copy(oldDirection);
      // Carry the authored bend plane with the new shoulder-to-wrist direction.
      pole.subVectors(elbow, shoulder).addScaledVector(oldDirection, -pole.dot(oldDirection));
      delta.setFromUnitVectors(oldDirection, direction); pole.applyQuaternion(delta);
      if (pole.lengthSq() < 1e-10) {
        pole.set(0, -1, 0).addScaledVector(direction, direction.y);
        if (pole.lengthSq() < 1e-10) pole.set(1, 0, 0).addScaledVector(direction, -direction.x);
      }
      pole.normalize();
      d = Math.max(Math.abs(a - b) + 1e-5, Math.min((a + b) * .9999, d));
      const c = Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)));
      goalElbow.copy(shoulder).addScaledVector(direction, a * c).addScaledVector(pole, a * Math.sqrt(1 - c * c));
      goalWrist.copy(shoulder).addScaledVector(direction, d);
      from.subVectors(elbow, shoulder); to.subVectors(goalElbow, shoulder); turn(A);
      F.getWorldPosition(elbow); H.getWorldPosition(wrist);
      from.subVectors(wrist, elbow); to.subVectors(goalWrist, elbow); turn(F);
      H.parent.getWorldQuaternion(parent);
      H.quaternion.copy(parent.invert().multiply(desiredHandWorldQuaternion));
      if (weight < 1) {
        A.quaternion.slerp(qa, 1 - weight); F.quaternion.slerp(qf, 1 - weight); H.quaternion.slerp(qh, 1 - weight);
      }
      A.updateWorldMatrix(false, true);
    },
  };
}
