/**
 * Acceptance checks + contact sheets for group p1_anim (أ١ أ٢ أ٣ ج٤ ج٣ أ٥ ج١ ج٢ P1-10 — characters' bodies and animation).
 *   checks: ?m=accept_p1_anim&test=1 → await window.__harness.api.run() → { items: { gallery, 'أ٣_slope', 'ج٣', 'أ٥', 'P1-10' } }
 *   sheets: &show=sit (&who=…&view=front|side|34) · slope (&who, &deg=20) · ride (&who, &walk=1) · torch (&t=-1 hold | swing time s)
 *           · kneel (&t=s)
 * (tools/accept_p1_anim.cjs adds the GLB checks — retarget vs the source rigs, LOD seams — and every chapter's seats.)
 * Head tilt = the head mesh's up vector (its bind orientation turned by the pose) against the vertical; the gallery's
 * neck→head_end angle over-reads rigs whose bind head bone leans (مانع: 18°).
 */
import * as THREE from 'three';
import { createHumanoid } from '../src/actors/humanoid.js';

export const assets = ['dhari', 'mani', 'misfer', 'moudi', 'fuhaid', 'jaber', 'camel'];
const WHO = ['dhari', 'mani', 'misfer', 'moudi', 'fuhaid', 'jaber'];
const STANDING = ['idle', 'walk', 'run', 'talk', 'call', 'steady'];        // clips the game plays on a standing body
const LEGJ = ['LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'];
const flat = G => G.world.terrain.build({ seed: 5, duneAmp: 0, duneScale: 100, flats: [{ x: 0, z: 0, r: 300, fall: 10 }] });
// east-west ridge through z = 0: the north flank rises toward +z (slope 0 → ≈ 33° near z = −7)
const ridge = (G, h = 6.5) => G.world.terrain.build({ seed: 5, duneAmp: 0, duneScale: 100, ridges: [{ x1: -60, z1: 0, x2: 60, z2: 0, h, w: 15 }] });
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const r2 = v => Math.round(v * 100) / 100;

/** bone map + bind head rotation (relative to the root) of a freshly created actor */
function probe(a) {
  const B = {}; a.root.traverse(o => { if (o.isBone && !B[o.name]) B[o.name] = o; });
  a.root.updateMatrixWorld(true);
  const bindHead = B.Head ? B.Head.getWorldQuaternion(new THREE.Quaternion()).premultiply(a.root.getWorldQuaternion(new THREE.Quaternion()).invert()) : null;
  const P = n => B[n].getWorldPosition(new THREE.Vector3());
  return {
    B, P,
    tilt() { a.root.updateMatrixWorld(true); B.Head.getWorldQuaternion(_q); _q2.copy(a.root.getWorldQuaternion(_q2)).multiply(bindHead).invert(); return _v.copy(UP).applyQuaternion(_q.multiply(_q2)).angleTo(UP) * 57.3; },
    lowLeg(T) { let lo = 9, n = ''; for (const j of LEGJ) { const p = P(j), d = p.y - T.heightAt(p.x, p.z); if (d < lo) { lo = d; n = j; } } return { lo, n }; },
    above(T, name) { const p = P(name); return p.y - T.heightAt(p.x, p.z); },
  };
}
const skinned = a => { let m = null; a.root.traverse(o => { if (o.isSkinnedMesh && !m) m = o; }); return m; };

// A hip bone sits inside the body, at a different height in each tailored robe.
// Count the full posed surface independently of the runtime's sparse support sample.
function seatContact(a, T) {
  const mesh = skinned(a), count = mesh.geometry.attributes.position.count;
  a.root.updateMatrixWorld(true);
  let near = 0, buried = 0;
  for (let i = 0; i < count; i++) {
    mesh.getVertexPosition(i, _v).applyMatrix4(mesh.matrixWorld);
    const gap = _v.y - T.heightAt(_v.x, _v.z);
    if (Math.abs(gap) <= 0.03) near++;
    if (gap < -0.03) buried++;
  }
  return { pass: near >= count * 0.001 && buried <= count * 0.01, near, buried, count };
}

function shiftedSeatControl(a, T) {
  const y = a.root.position.y;
  try {
    a.root.position.y = y + 0.1;
    const lifted = seatContact(a, T);
    a.root.position.y = y - 0.1;
    const sunk = seatContact(a, T);
    return !lifted.pass && lifted.near === 0 && !sunk.pass && sunk.buried > sunk.count * 0.01;
  } finally {
    a.root.position.y = y;
    a.root.updateMatrixWorld(true);
  }
}

export async function run(G, p) {
  G.world.sky.setPreset(p.preset || 'morning');
  G.state.mode = 'play';
  const actors = [], quads = [];
  const step = n => { for (let i = 0; i < n; i++) { for (const a of actors) a.update(1 / 60); for (const q of quads) q.update(1 / 60); } };
  let camFn = null;
  G.loop.add({ update(dt) { for (const a of actors) a.update(dt); for (const q of quads) q.update(dt); } }, 75);
  G.loop.add({ lateUpdate() { if (camFn) camFn(); } }, 200);
  const look = (eye, at, h = G.world.terrain.heightAt(at[0], at[2])) => { G.camera.position.set(eye[0], eye[1] + h, eye[2]); G.camera.lookAt(at[0], at[1] + h, at[2]); };
  const who = p.who || 'dhari';

  // ---------------------------------------------------------------------------------------------------- sheets
  if (p.show === 'sit') {
    flat(G); G.actors.player.spawn(60, 60, 0);
    const list = p.who ? [who] : WHO;
    list.forEach((id, i) => { const a = createHumanoid(G, id, { name: id }); a.place((i - (list.length - 1) / 2) * 1.3, 0, 0); a.play('sit', { fade: 0 }); actors.push(a); });
    const v = p.view || '34', d = list.length > 1 ? 5.2 : 2.1, y = list.length > 1 ? 1.4 : 0.9;
    camFn = () => look(v === 'side' ? [d, y, 0.2] : v === 'front' ? [0, y, d] : [d * 0.62, y, d * 0.78], [0, 0.45, 0]);
    return {};
  }
  if (p.show === 'slope') {
    ridge(G, 8.5); G.actors.player.spawn(60, 60, 0);
    const T = G.world.terrain, want = (+p.deg || 20) / 57.3; let z = -1, best = 9;
    for (let s = -0.5; s > -11; s -= 0.05) { const n = { x: 0, y: 1, z: 0 }; T.normalAt(0, s, n); const e = Math.abs(Math.acos(n.y) - want); if (e < best) { best = e; z = s; } }
    [0, Math.PI / 2, Math.PI, -Math.PI / 2].forEach((yaw, i) => { const a = createHumanoid(G, who, { name: 's' + i }); a.place((i - 1.5) * 1.5, z, yaw); a.play('sit', { fade: 0 }); actors.push(a); });
    camFn = () => look([0.6, 1.3, z - 5.5], [0, 0.35, z]);
    return {};
  }
  if (p.show === 'ride') {
    flat(G); G.actors.player.spawn(60, 60, 0);
    const c = G.actors.camels.spawn('p1ride', { x: 0, z: 0 }); c.place(0, 0, 0); c.ridden = true; quads.push(c);
    const a = createHumanoid(G, who, { name: 'rider' }); a.sitOn(c.saddle); actors.push(a);
    let z = 0; const sp = p.walk ? 2.4 : 0; c.update = (u => dt => { z += sp * dt; c.place(0, z, 0); c.setSpeed(sp); u(dt); })(c.update);
    camFn = () => look(p.view === 'front' ? [0.6, 2.4, z + 4.2] : [3.6, 2.3, z + 0.9], [0, 1.85, z]);
    return {};
  }
  if (p.show === 'torch') {
    flat(G);
    const pl = G.actors.player; pl.spawn(0, 0, 0); pl.equip('torch', { lit: true });
    G.actors.wolves.next = { pos: { x: 2.5, z: 5 } }; G.actors.cam.yaw = Math.atan2(2.5, 5);
    const t = p.t === undefined ? -1 : +p.t; G.state.fastText = false;          // real pacing (tests cap one-shots at 0.08 s)
    const pre = 60; for (let i = 0; i < pre; i++) { G.loop.render = false; G.loop.tick(1 / 60); }
    if (t >= 0) { pl.swing(); for (let i = 0; i < Math.round(t * 60); i++) G.loop.tick(1 / 60); }
    G.loop.render = true;
    const q = pl.pos, side = p.view === 'side';
    camFn = () => look(side ? [q.x + 2.6, q.y + 1.5, q.z + 0.6] : [q.x - 1.2, q.y + 1.6, q.z + 2.6], [q.x, q.y + 1.2, q.z + 0.3], 0);
    return {};
  }
  if (p.show === 'kneel') {
    flat(G); G.actors.player.spawn(60, 60, 0);
    const a = createHumanoid(G, 'dhari', { name: 'kneel' }); a.place(0, 0, 0); actors.push(a);
    a.play('kneel', { fade: 0.2 }); step(Math.round((+p.t || 3) * 60));
    camFn = () => look([1.8, 1.2, 1.8], [0, 0.6, 0]);
    return {};
  }

  // ---------------------------------------------------------------------------------------------------- checks
  const items = {};
  const tryItem = async (k, fn) => { try { items[k] = await fn(); } catch (e) { items[k] = { pass: false, detail: 'threw: ' + String(e && e.stack || e).slice(0, 300) }; } };
  return {
    run: async () => {
      await tryItem('gallery', () => checkGallery(G, actors, step));
      await tryItem('أ٣_slope', () => checkSlope(G, actors, step));
      await tryItem('ج٣', () => checkKneel(G, actors, step));
      await tryItem('أ٥', () => checkTorch(G));
      await tryItem('P1-10', () => checkRide(G, actors, quads, step));
      return { items };
    },
  };
}

/** every humanoid × every clip × 3 times on flat sand: head tilt (standing clips ≤ 35°, sit ≤ 30°), sit legs above the sand */
async function checkGallery(G, actors, step) {
  flat(G); G.actors.player.spawn(60, 60, 0);
  const T = G.world.terrain, out = [], fails = [];
  for (const id of WHO) {
    const a = createHumanoid(G, id, { name: 'g' + id }); a.place(0, 0, 0); actors.push(a); const P = probe(a);
    const row = [];
    for (const clip of (G.assets.meta(id).clips || [])) {
      if (clip === 'ride') continue;                                    // astride only on a saddle (P1-10)
      a.play('idle', { fade: 0 }); step(20); a.play(clip, { fade: 0 }); let tmax = 0, low = 9, hips = 0;
      for (const n of [24, 54, 78]) {
        step(n); tmax = Math.max(tmax, P.tilt()); low = Math.min(low, P.lowLeg(T).lo); hips = P.above(T, 'Hips');
        if (clip === 'sit') {
          const contact = seatContact(a, T);
          if (!contact.pass) fails.push(`${id}/sit surface ${contact.near} near, ${contact.buried} buried of ${contact.count}`);
        }
      }
      row.push(`${clip} ${tmax.toFixed(0)}°${clip === 'sit' ? ` legs≥${r2(low)} hips ${r2(hips)}` : ''}`);
      if (clip === 'sit') {
        const rejectsShift = shiftedSeatControl(a, T);
        row.push(`±10 cm seat control ${rejectsShift ? 'passed' : 'failed'}`);
        if (!rejectsShift) fails.push(id + ' failed ±10 cm seat control');
      }
      if (STANDING.includes(clip) && tmax > 35) fails.push(`${id}/${clip} head ${tmax.toFixed(0)}°`);
      if (clip === 'sit' && (tmax > 30 || low < -0.03 || hips < 0.1)) fails.push(`${id}/sit head ${tmax.toFixed(0)}° legs ${r2(low)} hips ${r2(hips)}`);
    }
    out.push(`${id}: ${row.join(', ')}`);
    a.dispose(); actors.splice(actors.indexOf(a), 1);
  }
  return { pass: fails.length === 0, detail: out.join(' | ') + (fails.length ? ' · FAIL: ' + fails.join(', ') : '') };
}

/** أ٣: sitters on 0 / ≈12° / ≈24° sand, four headings: leg joints clear, head ≤ 30°, rendered surface meets sand. */
async function checkSlope(G, actors, step) {
  ridge(G, 8.5); G.actors.player.spawn(60, 60, 0);
  const T = G.world.terrain, out = [], fails = [], n = { x: 0, y: 1, z: 0 };
  const zAt = deg => { let z = -0.5, best = 9; for (let s = -0.5; s > -11; s -= 0.05) { T.normalAt(0, s, n); const e = Math.abs(Math.acos(n.y) * 57.3 - deg); if (e < best) { best = e; z = s; } } return z; };
  for (const id of WHO) {
    const worst = { lo: 9, tilt: 0, hipHi: 0, hipLo: 9, near: 1, buried: 0 };
    for (const deg of [0, 12, 24]) {
      const z = deg ? zAt(deg) : 30;                                   // z = 30: flat sand south of the ridge
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const a = createHumanoid(G, id, { name: 'sl' }); a.place(0, z, yaw); a.play('sit', { fade: 0 }); actors.push(a); const P = probe(a);
        step(50);
        for (let k = 0; k < 3; k++) {
          step(40); const l = P.lowLeg(T).lo, h = P.above(T, 'Hips');
          worst.lo = Math.min(worst.lo, l); worst.tilt = Math.max(worst.tilt, P.tilt());
          worst.hipHi = Math.max(worst.hipHi, h); worst.hipLo = Math.min(worst.hipLo, h);
          const contact = seatContact(a, T);
          worst.near = Math.min(worst.near, contact.near / contact.count);
          worst.buried = Math.max(worst.buried, contact.buried / contact.count);
          if (!contact.pass) fails.push(`${id} slope ${deg}° yaw ${Math.round(yaw * 57.3)}° sample ${k + 1}: ${contact.near} near, ${contact.buried} buried of ${contact.count}`);
        }
        a.dispose(); actors.splice(actors.indexOf(a), 1);
      }
    }
    out.push(`${id}: legs≥${r2(worst.lo)} head≤${worst.tilt.toFixed(0)}° hips ${r2(worst.hipLo)}..${r2(worst.hipHi)}, surface ≥${r2(worst.near * 100)}% near / ≤${r2(worst.buried * 100)}% buried`);
    if (worst.lo < -0.03) fails.push(id + ' legs in the sand');
    if (worst.tilt > 30) fails.push(id + ' head');
  }
  return { pass: fails.length === 0, detail: out.join(' · ') + (fails.length ? ' · FAIL: ' + fails.join(', ') : '') };
}

/** ج٣: Dhari kneels (kneel-down ≤ 1.2 s) and STAYS kneeling (hips low) for a 6 s hold — also when play('kneel') is called
 *  every frame (the knockdown) — and stands only when asked */
async function checkKneel(G, actors, step) {
  flat(G); G.actors.player.spawn(60, 60, 0);
  const T = G.world.terrain, a = createHumanoid(G, 'dhari', { name: 'kn' }); a.place(0, 0, 0); actors.push(a); const P = probe(a);
  step(30); const stand = P.above(T, 'Hips');
  a.play('kneel', { fade: 0.2 }); let down = -1;
  for (let i = 0; i < 90; i++) { step(1); if (down < 0 && P.above(T, 'Hips') < stand - 0.3) down = (i + 1) / 60; }
  let hi = 0; for (let i = 0; i < 360; i++) { step(1); hi = Math.max(hi, P.above(T, 'Hips')); }
  a.play('idle', { fade: 0.25 }); step(60); const up = P.above(T, 'Hips');
  // knockdown pattern: play('kneel') re-issued every frame for 3 s
  let hi2 = 0; for (let i = 0; i < 180; i++) { a.play('kneel', { fade: 0.1 }); step(1); if (i >= 60) hi2 = Math.max(hi2, P.above(T, 'Hips')); }
  a.dispose(); actors.splice(actors.indexOf(a), 1);
  // release review: the REAL knockdown path (player.knockdown → player.update's 'down' branch), measured in Dhari's own frame
  // (the root tilts back 77°): the body must kneel from 0.25 s to the end of the 2 s knockdown — it used to restart the made kneel
  // every tick at its standing frame (a stiff plank tipped back)
  const tick = n => { for (let i = 0; i < n; i++) { G.loop.render = false; G.loop.tick(1 / 60); } G.loop.render = true; };   // the whole loop (player.update)
  const pl = G.actors.player, fast = G.state.fastText; G.state.fastText = false; pl.spawn(30, 30, 0); tick(30);
  const pa = pl.actor, proot = pa.root, phips = proot.getObjectByName('Hips'), pv = new THREE.Vector3();
  const ploc = () => { proot.updateMatrixWorld(true); phips.getWorldPosition(pv); proot.worldToLocal(pv); return pv.y; };
  const pStand = ploc(); pl.knockdown(2, { slide: 0 }); let kHi = 0;
  for (let i = 0; i < 108; i++) { tick(1); if (i >= 15) kHi = Math.max(kHi, ploc()); }   // 0.25 … 1.8 s
  tick(60); G.state.fastText = fast;
  const pass = down > 0 && down <= 1.2 && hi < stand - 0.25 && hi2 < stand - 0.25 && up > stand - 0.06 && kHi < pStand - 0.3;
  return { pass, detail: `hips standing ${r2(stand)} m; kneel reached after ${r2(down)} s; held 6 s: hips ≤ ${r2(hi)} m; re-issued every frame 3 s: ≤ ${r2(hi2)} m; after play('idle'): ${r2(up)} m; player.knockdown 0.25–1.8 s: hips ≤ ${r2(kHi)} m in his own frame (standing ${r2(pStand)})` };
}

/** أ٥/ج١/ج٢: the player holds the torch (standing and walking) and swings at a wolf: left hand near the body (≤ 0.35 m from
 *  the hips), torch tip never inside the torso / head and ≥ 0.35 m from the face while held, swing apex (most extended tip,
 *  within 0.45 s) within 30° of the wolf, readable: the apex comes by 0.45 s */
async function checkTorch(G) {
  flat(G); const fast = G.state.fastText; G.state.fastText = false;   // real pacing (tests cap one-shots at 0.08 s)
  const pl = G.actors.player; pl.spawn(0, 0, 0); pl.equip('torch', { lit: true });
  const a = pl.actor, P = probe(a), grip = a.socket('gripR'), tip = new THREE.Vector3(), chest = new THREE.Vector3();
  const tipAt = () => grip.localToWorld(tip.set(0, 0.6, 0));
  const segDist = (pt, s0, s1) => { const d = _v2.subVectors(s1, s0), t = Math.max(0, Math.min(1, _v.subVectors(pt, s0).dot(d) / d.lengthSq())); return pt.distanceTo(_v.copy(s0).addScaledVector(d, t)); };
  const sample = (acc) => {
    a.root.updateMatrixWorld(true); tipAt();
    const hips = P.P('Hips'), neck = P.P('neck'), head = P.P('Head'), lh = P.P('LeftHand');
    acc.lh = Math.max(acc.lh, lh.distanceTo(hips));
    acc.torso = Math.min(acc.torso, segDist(tip, hips, neck));          // capsule axis distance (radius ≈ 0.17 m)
    acc.face = Math.min(acc.face, tip.distanceTo(head));
    return acc;
  };
  const tick = n => { for (let i = 0; i < n; i++) { G.loop.render = false; G.loop.tick(1 / 60); } G.loop.render = true; };
  tick(60);
  const hold = { lh: 0, torso: 9, face: 9 }; for (let i = 0; i < 60; i++) { tick(1); sample(hold); }
  // walking with the torch (the stick held forward)
  const walk = { lh: 0, torso: 9, face: 9 }; G.input.feed({ move: { x: 0, y: 0.6 }, hold: [] });
  for (let i = 0; i < 90; i++) { tick(1); if (i > 30) sample(walk); }
  G.input.feed({ move: { x: 0, y: 0 }, hold: [] }); tick(60);
  // swing at a wolf 50° to the right of where Dhari faces (inside the ±60° auto-aim cone of the camera)
  const res = [];
  for (const off of [-0.87, 0.6]) {
    const yaw0 = pl.yaw, wy = yaw0 + off, wolf = { pos: { x: pl.pos.x + Math.sin(wy) * 5, z: pl.pos.z + Math.cos(wy) * 5 } };
    G.actors.wolves.next = wolf; G.actors.cam.yaw = wy;
    const sw = { lh: 0, torso: 9, face: 9 }; let apex = { ext: 0, t: 0, ang: 0 };
    let swung = 0; const off1 = G.events.on('player:swing', () => swung++);
    pl.swing();
    for (let i = 1; i <= 60; i++) {
      tick(1); sample(sw);
      if (i <= 27) {                                                    // ≤ 0.45 s: the most extended tip = the apex
        chest.copy(P.P('Spine01')); const dx = tip.x - chest.x, dz = tip.z - chest.z, ext = Math.hypot(dx, dz);
        if (ext > apex.ext) { const wa = Math.atan2(wolf.pos.x - chest.x, wolf.pos.z - chest.z), ta = Math.atan2(dx, dz); apex = { ext, t: i / 60, ang: Math.abs(Math.atan2(Math.sin(ta - wa), Math.cos(ta - wa))) * 57.3 }; }
      }
    }
    off1(); tick(60);
    res.push({ off: Math.round(off * 57.3), swung, ...apex, ...sw });
  }
  G.actors.wolves.next = null; G.state.fastText = fast; pl.equip(null);
  // the left arm swings with the walk (base clip) — a looser bound there; standing hold and swings ≤ 0.35 m
  const lhMax = Math.max(hold.lh, ...res.map(r => r.lh)), torsoMin = Math.min(hold.torso, walk.torso, ...res.map(r => r.torso));
  const pass = lhMax <= 0.35 && walk.lh <= 0.42 && torsoMin > 0.17 && hold.face >= 0.35 && walk.face >= 0.35 && res.every(r => r.swung === 1 && r.ang <= 30 && r.t <= 0.45 && r.ext > 0.6);
  return { pass, detail: `hold: left hand–hips ≤ ${r2(hold.lh)} m, tip–torso axis ≥ ${r2(hold.torso)} m, tip–head ≥ ${r2(hold.face)} m · walking (left arm swings): ${r2(walk.lh)} / ${r2(walk.torso)} / ${r2(walk.face)} m · ` +
    res.map(r => `swing at a wolf ${r.off}° off: apex ${r2(r.ext)} m out at ${r2(r.t)} s, ${r.ang.toFixed(0)}° from the wolf, left hand ≤ ${r2(r.lh)} m, tip–torso ≥ ${r2(r.torso)} m`).join(' · ') };
}

/** P1-10: every humanoid astride a camel (standing, walking): both hands below the chin and in front of the hips */
async function checkRide(G, actors, quads, step) {
  flat(G); G.actors.player.spawn(60, 60, 0);
  const out = [], fails = [];
  const c = G.actors.camels.spawn('p1ride', { x: 0, z: 0 }); c.place(0, 0, 0); c.ridden = true;
  for (const id of WHO) {
    const a = createHumanoid(G, id, { name: 'r' + id }); a.sitOn(c.saddle); actors.push(a); const P = probe(a);
    const rig = c.saddle.parent, L = n => rig.worldToLocal(P.P(n));
    let z = 0, chin = 9, fwd = 9, clip = '';
    for (const sp of [0, 2.4]) for (let i = 0; i < 120; i++) {
      z += sp / 60; c.place(0, z, 0); c.setSpeed(sp); c.update(1 / 60); step(1);
      if (i < 50 || i % 5) continue;
      c.root.updateMatrixWorld(true);
      const head = L('Head'), hips = L('Hips');
      for (const h of ['LeftHand', 'RightHand']) { const q = L(h); chin = Math.min(chin, head.y - 0.06 * a.height / 1.75 - q.y); fwd = Math.min(fwd, q.z - hips.z); }
      clip = a.clip + '/' + (a.seated ? 'seated' : '-');
    }
    out.push(`${id}: hands ≥ ${r2(chin)} m below the chin, ≥ ${r2(fwd)} m in front of the hips (${clip})`);
    if (chin < 0.1) fails.push(id + ' hands at the face');
    if (fwd < 0.05) fails.push(id + ' hands not in front');
    a.dispose(); actors.splice(actors.indexOf(a), 1);
  }
  G.actors.camels.remove('p1ride');
  return { pass: fails.length === 0, detail: out.join(' · ') + (fails.length ? ' · FAIL: ' + fails.join(', ') : '') };
}
