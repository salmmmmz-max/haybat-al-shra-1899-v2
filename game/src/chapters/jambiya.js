/**
 * p2_pacing — the grandfather's jambiya at Dhari's belt (ch3 «ليلة سهيل»: «صرت رجّال… هذي لك»).
 *   wearJambiya(G, on)   puts the real model (G.assets 'jambiya'; a small stand-in while it is missing) in the hero's `hips` socket,
 *                        sheathed at the front of the belt, or takes it off. Idempotent; the held item (player.equip) is untouched.
 *                        p2_fix2 F3: when the model is not loaded (a resumed ch4/ch5: it is in the ch3 and combat groups only) the
 *                        wear loads it, and the stand-in gives way to it as soon as it is here (never kept for the session).
 *   installJambiya(G)    once at boot (the director): ONE 'beat:start' listener keeps the belt in step with G.state.flags.jambiya in
 *                        the chapters AFTER ch3 in story order (the raid, ch4, ch5 — a checkpoint reload, a cold start, a resumed
 *                        raid included); before it (the cold open, ch1, ch2 replayed from the chapter list with a save that has the
 *                        gift) he wears none. ch3 handles its own belt (the gift at c3_fire, its stage). (p2_fix2 F4)
 * The flag itself is the chapter's (d.flag('jambiya', true)); the wolf fight reads it (grapple 'jambiya').
 */
import * as THREE from 'three';
import { storyPos } from './index.js';

let obj = null, real = false, hooked = false, fetching = false;

function make(G) {
  const m = G.assets.instance('jambiya');
  real = !!m;
  if (m) return m;
  if (!fetching && G.assets.loadModel) {                // F3: fetch it; the stand-in is swapped for it on arrival (if still worn)
    fetching = true;
    G.assets.loadModel('jambiya').then(() => { fetching = false; if (obj && !real && obj.parent && G.assets.model('jambiya')) wearJambiya(G, true); }, () => { fetching = false; });
  }
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: 0xb9a27a }); if (G.shade && G.shade.patch) G.shade.patch(mat);
  const sheath = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.025), mat); sheath.position.y = 0.12; sheath.rotation.z = 0.35; g.add(sheath);
  return g;
}

export function wearJambiya(G, on) {
  const pl = G.actors.player, a = pl && pl.actor;
  if (!a || !a.socket) return null;
  if (!on) { if (obj && obj.parent) obj.parent.remove(obj); return null; }
  if (obj && !real && G.assets.model('jambiya')) { if (obj.parent) obj.parent.remove(obj); obj = null; }   // F3: the real one is here now
  if (!obj) obj = make(G);
  const sock = a.socket('hips');
  if (obj.parent !== sock) {
    sock.add(obj);
    obj.position.set(0.04, -0.03, 0.15);             // front of the belt, a little to his left
    obj.rotation.set(Math.PI, 0, 0.42);              // tip down, the curve forward (the model stands tip up, grip at y = 0)
  }
  return obj;
}

/** F4: the belt follows the flag in every chapter after ch3 in story order (installed once, at boot) */
export function installJambiya(G) {
  if (hooked) return; hooked = true;
  G.events.on('beat:start', () => {
    const n = G.state.chapter;
    if (n === 3) return;                                                     // ch3: its own (the gift, its stage)
    wearJambiya(G, !!(G.state.flags && G.state.flags.jambiya) && storyPos(n) > storyPos(3));
  });
}
/** the belt object while worn (tests) */
export const jambiyaWorn = () => (obj && obj.parent ? obj : null);
