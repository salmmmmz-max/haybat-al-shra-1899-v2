/**
 * Camera shake (p4_combat C2-12) — the trauma model (Eiserloh GDC 2016; Bevy's 2d_screen_shake example, MIT/Apache-2.0):
 *   shaker.add(t)            trauma += t (0..1, clamped); shake = trauma², trauma falls DECAY per second (linear: exact at any dt)
 *   shaker.impulse(a, s)     the old cam.shake(amplitude m, seconds) call mapped onto trauma (chapters keep calling cam.shake)
 *   shaker.apply(cam, dt)    ONE line in camera.js (applyShake) calls this after the camera has posed itself: mostly rotational
 *                            (yaw / pitch ≤ 0.6°, roll ≤ 0.4°) + ≤ 2 cm, from smooth noise ≈ 18 Hz sampled at the elapsed TIME —
 *                            the same offsets at 20 / 30 / 60 / 120 Hz (sample(t) is pure). Nothing at all with «تقليل الاهتزاز».
 *   shaker.trauma · shaker.sample(trauma, t, out) (pure, checks) · shaker.reset()
 * A camera that did not re-pose itself this frame (a held shot) gets the last offset taken back first, so offsets never pile up.
 * Instanced by juice.js (G.sys.juice.shaker): game.js is not touched. Disabled with juice (tests) — the camera never moves then.
 */
import * as THREE from 'three';

export const SHAKE = { decay: 1.6, yaw: 0.6, pitch: 0.6, roll: 0.4, move: 0.02, hz: 18 };
const DEG = Math.PI / 180;
// three incommensurate partials around 18 Hz per axis (sum of sines = smooth, band-limited, no per-frame white noise)
const F = [1, 0.618, 1.33], W = [0.55, 0.3, 0.15];
const PH = [[0.3, 2.1, 4.4], [1.7, 5.2, 0.9], [3.9, 0.4, 2.6], [5.5, 3.3, 1.2], [2.4, 4.8, 6.0]];
function noise(axis, t) { let s = 0; for (let i = 0; i < 3; i++) s += W[i] * Math.sin(2 * Math.PI * SHAKE.hz * F[i] * t + PH[axis][i]); return s; }

const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

export function createShake(G, isEnabled = () => true) {
  let trauma = 0, t = 0, applied = false;
  const off = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0 };
  const baseP = new THREE.Vector3(), baseQ = new THREE.Quaternion(), lastP = new THREE.Vector3(), lastQ = new THREE.Quaternion();
  const reduced = () => !!(G.save && G.save.settings && G.save.settings.reduceShake);
  const S = {
    get trauma() { return trauma; },
    add(v) { if (!isEnabled() || !(v > 0)) return; trauma = Math.min(1, trauma + v); },
    impulse(a, s) { if (a > 0) S.add(Math.min(1, a * 2.2) * Math.min(1, 0.5 + s)); },
    /** pure: the offsets for a trauma at time t (radians / metres) */
    sample(tr, time, out) {
      const k = tr * tr;
      out.yaw = SHAKE.yaw * DEG * k * noise(0, time); out.pitch = SHAKE.pitch * DEG * k * noise(1, time); out.roll = SHAKE.roll * DEG * k * noise(2, time);
      out.x = SHAKE.move * k * noise(3, time); out.y = SHAKE.move * k * noise(4, time);
      return out;
    },
    apply(cam, dt) {
      if (applied && cam.quaternion.equals(lastQ) && cam.position.equals(lastP)) { cam.quaternion.copy(baseQ); cam.position.copy(baseP); }   // not re-posed: undo
      applied = false;
      if (trauma <= 0) return;
      t += dt; trauma = Math.max(0, trauma - SHAKE.decay * dt);
      if (reduced() || !isEnabled()) return;
      baseQ.copy(cam.quaternion); baseP.copy(cam.position);
      S.sample(trauma, t, off);
      _q.setFromEuler(_e.set(off.pitch, off.yaw, off.roll)); cam.quaternion.multiply(_q);
      cam.translateX(off.x); cam.translateY(off.y);
      lastQ.copy(cam.quaternion); lastP.copy(cam.position); applied = true;
    },
    reset() { trauma = 0; },
  };
  return S;
}
