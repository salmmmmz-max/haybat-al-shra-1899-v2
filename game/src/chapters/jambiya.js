/**
 * p2_pacing — the grandfather's jambiya at Dhari's belt (ch3 «ليلة سهيل»: «صرت رجّال… هذي لك»).
 *   wearJambiya(G, on)   puts the real model (G.assets 'jambiya'; a small stand-in when it is missing) in the hero's `hips` socket,
 *                        sheathed at the front of the belt, or takes it off. Idempotent; the held item (player.equip) is untouched.
 *   The first call installs ONE 'beat:start' listener that keeps the belt in step with G.state.flags.jambiya in every chapter
 *   (a checkpoint reload, a cold start, the next chapters, a new journey from the title).
 * The flag itself is the chapter's (d.flag('jambiya', true)); the wolf fight reads it (grapple 'jambiya').
 */
import * as THREE from 'three';

let obj = null, hooked = false;

function make(G) {
  const real = G.assets.instance('jambiya');
  if (real) return real;
  const g = new THREE.Group();
  const m = new THREE.MeshLambertMaterial({ color: 0xb9a27a }); if (G.shade && G.shade.patch) G.shade.patch(m);
  const sheath = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.025), m); sheath.position.y = 0.12; sheath.rotation.z = 0.35; g.add(sheath);
  return g;
}

export function wearJambiya(G, on) {
  if (!hooked) { hooked = true; G.events.on('beat:start', () => wearJambiya(G, !!(G.state.flags && G.state.flags.jambiya))); }
  const pl = G.actors.player, a = pl && pl.actor;
  if (!a || !a.socket) return null;
  if (!on) { if (obj && obj.parent) obj.parent.remove(obj); return null; }
  if (!obj) obj = make(G);
  const sock = a.socket('hips');
  if (obj.parent !== sock) {
    sock.add(obj);
    obj.position.set(0.04, -0.03, 0.15);             // front of the belt, a little to his left
    obj.rotation.set(Math.PI, 0, 0.42);              // tip down, the curve forward (the model stands tip up, grip at y = 0)
  }
  return obj;
}
/** the belt object while worn (tests) */
export const jambiyaWorn = () => (obj && obj.parent ? obj : null);
