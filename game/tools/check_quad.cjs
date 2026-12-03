#!/usr/bin/env node
/**
 * P6-ANIMALS checks (node + three r170, no browser). Exit 0 = pass. One JSON line { gate: 'quad', pass, items } on stdout (verify_checks
 * style), details on stderr. Reads the BUILT models (app/public/assets/models/camel.glb, wolf.glb; meshopt decoded) and runs the game's
 * own bodies (src/actors/quadruped.js, animal.js) on a flat test ground with a stub G (tools/quadlib.mjs).
 *
 *   node tools/check_quad.cjs            all checks          node tools/check_quad.cjs --print   + the curves / numbers
 *
 *   rig       per animal: bones ≤ 60, ≤ 4 weights per vertex, no vertex weighted to two legs, a *_foot_end per foot, every bone named;
 *             camel: a `saddle` bone, the saddle region weighted to the trunk only, no clip keys a trunk bone (rigid saddle, M5)
 *   clips     every requested clip exists, starts at t = 0; loops are seamless (first key = last key per channel)
 *   feet      the hero camel at walk 2.4 / pace 7 / gallop 10 m/s: a planted pad (body.feet(), the solver) drifts ≤ 10 mm inside its
 *             stance, and the skinned foot (the foot_end bone's sole) is where feet() says (≤ 2 mm) — the skeleton follows the solver
 *   camelridge on chapter one’s ride home and its reverse, a planted 16-vertex pad surface must meet the sand within 3 cm
 *   pace      footfall order at the pace: same-side touchdowns within 0.07 of a stride, left and right half a stride apart (± 0.05)
 *   kneel     front carpi down before the hind stifles leave (kneel) / hind up before the front lifts (rise), on the hero body, at the
 *             durations the game passes (0.6 / 1.0 / 1.1 / 1.2 / 2.4 s); knee pin: from front-knees-down until the hind is folded the carpus
 *             stays within 3 cm of the sand height it touched down at — on the crowd body AND on the hero's carpus bone
 *   wolfgait  the hero wolf at 1.3 / 3.2 / 8 m/s and crouched at 0.7: planted paws slip ≤ 10 % of the ground speed (stride matched)
 *   phase0    the crowd wolf crouched / cowering at 1.5 m/s keeps stepping (the old :511 freeze glided), the tail clock runs standing
 */
'use strict';
const path = require('path');
const GAME = path.resolve(__dirname, '..');
const PRINT = process.argv.includes('--print');
const log = (...a) => console.error(...a);

(async () => {
  const { pathToFileURL } = require('url');
  const imp = f => import(pathToFileURL(path.join(GAME, f)).href);
  const THREE = await import(require('module').createRequire(path.join(GAME, 'package.json')).resolve('three'));
  const Q = await imp('tools/quadlib.mjs');
  const QD = await imp('src/actors/quadruped.js'), { createQuadruped, legFK } = QD;
  // world position of leg i's joint k (0 girdle · 1 elbow / stifle · 2 carpus / hock · 3 fetlock) of a rig B body (crowd or hero): the
  // solver's own forward kinematics on its leg angles (body.R, body.pads) through the trunk (body.rig) and the root
  const _bm = new THREE.Matrix4();
  const joint = (b, i, k, out) => { const lg = b.R.legs[i], pd = b.pads[i]; b.root.updateMatrixWorld(true); b.rig.updateMatrix(); _bm.multiplyMatrices(b.root.matrixWorld, b.rig.matrix);
    return legFK(lg, pd.A, pd.ab, lg.x, [lg.gy, lg.ey, lg.ky, lg.fy][k], [lg.gz, lg.ez, lg.kz, lg.fz][k], out, pd.tp).applyMatrix4(_bm); };
  const items = {};
  const fail = (k, msg) => { (items[k] = items[k] || { pass: true, notes: [] }).pass = false; items[k].notes.push(msg); log('FAIL', k, msg); };
  const ok = (k, msg) => { (items[k] = items[k] || { pass: true, notes: [] }); if (msg) items[k].notes.push(msg); };
  const models = { camel: await Q.loadModel('camel'), wolf: await Q.loadModel('wolf') };
  const LEGS = ['l_front', 'r_front', 'l_hind', 'r_hind'];
  const WANT = { camel: ['idle', 'kneel_idle', 'head_down', 'head_up'], wolf: ['walk', 'trot', 'run', 'stalk', 'snarl', 'coil', 'lunge', 'bite', 'hit', 'hit_r', 'hit_heavy', 'hit_heavy_r', 'cower'] };   // (P8: coil, the hit's side and heavy variants)
  const LOOPS = { camel: ['idle', 'kneel_idle'], wolf: ['walk', 'trot', 'run', 'stalk', 'snarl'] };
  const TRUNK = ['root', 'hips', 'spine_01', 'spine_02', 'spine_03', 'saddle'];

  // ---- rig + clips
  for (const id of ['camel', 'wolf']) {
    const m = models[id]; let sk = null; m.scene.traverse(o => { if (o.isSkinnedMesh) sk = o; });
    if (!sk) { fail('rig', `${id}: no skinned mesh (kind ${m.meta.kind})`); continue; }
    const bones = sk.skeleton.bones, names = bones.map(b => b.name), g = sk.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    if (bones.length > 60) fail('rig', `${id}: ${bones.length} bones > 60`);
    if (names.some(n => !n)) fail('rig', `${id}: an unnamed bone`);
    for (const l of LEGS) if (!names.includes(l + '_foot_end')) fail('rig', `${id}: no ${l}_foot_end`);
    const legOf = j => { const n = names[j] || ''; const k = LEGS.findIndex(l => n.startsWith(l + '_')); return k; };
    let maxInf = 0, cross = 0;
    for (let i = 0; i < si.count; i++) {
      let n = 0; const seen = new Set();
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > 1e-3) { n++; const L = legOf(si.getComponent(i, k)); if (L >= 0) seen.add(L); } }
      maxInf = Math.max(maxInf, n); if (seen.size > 1) cross++;
    }
    if (maxInf > 4) fail('rig', `${id}: ${maxInf} weights on a vertex`);
    if (cross) fail('rig', `${id}: ${cross} vertices weighted to two legs`);
    if (id === 'camel') {
      if (!names.includes('saddle')) fail('rig', 'camel: no saddle bone');
      // the saddle frame region (around the saddle bone's rest point): trunk bones only
      const sb = bones[names.indexOf('saddle')]; m.scene.updateMatrixWorld(true);
      const M = new THREE.Matrix4().multiplyMatrices(bones[0].matrixWorld, sk.skeleton.boneInverses[0]).multiply(sk.bindMatrix);
      const sp = new THREE.Vector3().setFromMatrixPosition(sb.matrixWorld), v = new THREE.Vector3(); let bad = 0, near = 0;
      for (let i = 0; i < g.attributes.position.count; i++) {
        v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(M);
        if (Math.abs(v.x - sp.x) > 0.3 || Math.abs(v.z - sp.z) > 0.45 || v.y < sp.y - 0.25) continue;
        near++; for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > 1e-3 && !TRUNK.includes(names[si.getComponent(i, k)])) { bad++; break; }
      }
      if (!near) fail('rig', 'camel: no vertex found at the saddle'); else if (bad) fail('rig', `camel: ${bad} of ${near} saddle-region vertices weighted off the trunk`);
      for (const c of m.animations) for (const t of c.tracks) if (TRUNK.includes(t.name.split('.')[0])) fail('rig', `camel: clip ${c.name} keys the trunk bone ${t.name}`);
    }
    ok('rig', `${id}: ${bones.length} bones, ≤ ${maxInf} weights, 0 cross-leg vertices of ${si.count}`);
    const have = Object.fromEntries(m.animations.map(c => [c.name, c]));
    for (const n of WANT[id]) if (!have[n]) fail('clips', `${id}: no clip ${n}`);
    for (const c of m.animations) {
      const t0 = Math.min(...c.tracks.map(t => t.times[0]));
      if (t0 > 1e-6) fail('clips', `${id} ${c.name}: first key at ${t0.toFixed(4)} s`);
      if (LOOPS[id].includes(c.name)) {
        let seam = 0; for (const t of c.tracks) { const vs = t.values, k = t.getValueSize(), a = 0, b = vs.length - k; let d = 0; if (k === 4) { let dot = 0; for (let j = 0; j < 4; j++) dot += vs[a + j] * vs[b + j]; d = 1 - Math.abs(dot); } else for (let j = 0; j < k; j++) d = Math.max(d, Math.abs(vs[a + j] - vs[b + j])); seam = Math.max(seam, d); }
        if (seam > 1e-4) fail('clips', `${id} ${c.name}: loop seam ${seam.toExponential(2)}`);
      }
    }
    ok('clips', `${id}: ${m.animations.map(c => `${c.name} ${c.duration.toFixed(2)}s/${c.tracks.length}`).join(' · ')}`);
  }

  // ---- the hero camel on the solver: planted pads, the skeleton's feet, the pace footfalls
  const G = Q.makeG(models), dt = 1 / 60, v3 = new THREE.Vector3(), w3 = new THREE.Vector3();
  const { createAnimal } = await QD.loadAnimal(G);                 // (also puts the knee pin / rider hooks on G.p6, as a level load does)
  const hero = createAnimal(G, 'camel', { name: 'hero' });
  if (!hero.hero) fail('feet', 'createAnimal(camel) did not make a hero body');
  const feB = LEGS.map(l => hero.skin.skeleton.getBoneByName(l + '_foot_end'));
  hero.root.updateMatrixWorld(true);
  // the sole point of each foot in its bone's frame (bind): feet() is the sole (px, 0, pz)
  const soleLocal = feB.map((b, k) => { const P = hero.pads[k]; void P; const inv = b.matrixWorld.clone().invert(); const f = []; hero.feet(f); return new THREE.Vector3(f[k].x, f[k].y, f[k].z).applyMatrix4(inv); });
  for (const [gait, sp] of [['walk', 2.4], ['pace', 7], ['gallop', 10]]) {
    let x = 0; const feet = [];
    for (let i = 0; i < 300; i++) { x += sp * dt; hero.place(0, x); hero.setSpeed(sp); G.step(dt); hero.update(dt); }
    const runs = [[], [], [], []], cur = [null, null, null, null], td = [[], [], [], []]; let skErr = 0, t = 0;
    const was = [true, true, true, true];
    for (let i = 0; i < 360; i++) {
      x += sp * dt; hero.place(0, x); hero.setSpeed(sp); G.step(dt); hero.update(dt); t += dt;
      hero.root.updateMatrixWorld(true); hero.feet(feet);
      for (let k = 0; k < 4; k++) {
        const f = feet[k];
        w3.copy(soleLocal[k]).applyMatrix4(feB[k].matrixWorld); skErr = Math.max(skErr, w3.distanceTo(v3.set(f.x, f.y, f.z)));
        if (f.stance) { if (!cur[k]) { cur[k] = { x: f.x, z: f.z, d: 0, n: 0 }; runs[k].push(cur[k]); } else { cur[k].n++; cur[k].d = Math.max(cur[k].d, Math.hypot(f.x - cur[k].x, f.z - cur[k].z)); } }
        else cur[k] = null;
        if (f.stance && !was[k]) td[k].push(t);
        was[k] = f.stance;
      }
    }
    let drift = 0; for (const r of runs) for (const s of r) if (s.n > 1) drift = Math.max(drift, s.d);
    const line = `${gait} ${sp} m/s (hero gait ${hero.gait}): planted-pad drift ${(drift * 1000).toFixed(1)} mm, skinned sole vs feet() ${(skErr * 1000).toFixed(2)} mm`;
    if (drift > 0.010) fail('feet', line); else if (skErr > 0.002) fail('feet', line); else ok('feet', line);
    if (gait === 'pace') {
      const per = hero.stridePeriod(), ph = k => td[k].slice(-3).map(tt => (tt / per) % 1);
      const lag = (a, b) => { const A = ph(a), B = ph(b); if (!A.length || !B.length) return NaN; let d = ((B[B.length - 1] - A[A.length - 1]) % 1 + 1.5) % 1 - 0.5; return d; };
      const sameL = Math.abs(lag(2, 0)), sameR = Math.abs(lag(3, 1)), lr = Math.abs(lag(2, 3));
      const pl = `pace touchdowns: same side LH→LF ${sameL.toFixed(3)}, RH→RF ${sameR.toFixed(3)} of a stride; left ↔ right ${lr.toFixed(3)}`;
      if (!(sameL <= 0.07 && sameR <= 0.07 && Math.abs(lr - 0.5) <= 0.05)) fail('pace', pl); else ok('pace', pl);
    }
  }

  // ---- kneel / rise order and the knee pin (hero body: its carpus bone; crowd body: the solver's carpus)
  const crowd = createQuadruped(G, 'camel', { name: 'crowd' });
  const cannon = ['l_front_cannon', 'r_front_cannon'].map(n => hero.skin.skeleton.getBoneByName(n));
  for (const dur of [0.6, 1.0, 1.1, 1.2, 2.4]) {
    for (const b of [hero, crowd]) { b.place(0, 0, 0); b.setSpeed(0); b.pose('neutral', { duration: 0 }); for (let i = 0; i < 40; i++) { G.step(dt); b.update(dt); } }
    const rows = [];
    hero.pose('kneel', { duration: dur }); crowd.pose('kneel', { duration: dur });
    for (let i = 0; i < Math.ceil(dur * 60) + 30; i++) {
      G.step(dt); hero.update(dt); crowd.update(dt); hero.root.updateMatrixWorld(true);
      let kb = 9; for (const c of cannon) { v3.setFromMatrixPosition(c.matrixWorld); kb = Math.min(kb, v3.y); }
      rows.push({ f: Math.min(joint(crowd, 0, 2, v3).y, joint(crowd, 1, 2, v3).y), h: Math.min(joint(crowd, 2, 1, v3).y, joint(crowd, 3, 1, v3).y), kb, hh: Math.min(joint(hero, 2, 1, v3).y, joint(hero, 3, 1, v3).y) });
    }
    const fin = rows[rows.length - 1], iF = rows.findIndex(r => r.f < fin.f + 0.01), iH = rows.findIndex(r => r.h < fin.h + 0.05), iHs = rows.findIndex(r => r.h < rows[0].h - 0.05);
    const seg = rows.slice(iF, iH + 1), lo = Math.min(...seg.map(r => r.f)), hi = Math.max(...seg.map(r => r.f)), loB = Math.min(...seg.map(r => r.kb)), hiB = Math.max(...seg.map(r => r.kb));
    const line = `kneel ${dur}s: front down ${(iF * dt).toFixed(2)} s, hind leaves standing ${(iHs * dt).toFixed(2)} s, hind folded ${(iH * dt).toFixed(2)} s; carpus in the hind stage ${lo.toFixed(3)}–${hi.toFixed(3)} m (crowd), bone ${loB.toFixed(3)}–${hiB.toFixed(3)} m (hero)`;
    if (PRINT && dur === 2.4) log(rows.filter((r, i) => i % 6 === 0).map((r, i) => `  t ${(i * 6 * dt).toFixed(2)} carpus ${r.f.toFixed(3)} bone ${r.kb.toFixed(3)} stifle ${r.h.toFixed(3)}`).join('\n'));
    if (!(iF >= 0 && iH >= 0 && iF < iH)) fail('kneel', line + ' — order');
    if (hi - lo > 0.03 || hiB - loB > 0.03) fail('kneel', line + ' — knee pin > 3 cm'); else ok('kneel', line);
    // rise: hind first
    const rr = []; hero.pose('rise', { duration: dur }); crowd.pose('rise', { duration: dur });
    for (let i = 0; i < Math.ceil(dur * 60) + 30; i++) { G.step(dt); hero.update(dt); crowd.update(dt); rr.push({ f: Math.min(joint(hero, 0, 2, v3).y, joint(hero, 1, 2, v3).y), h: Math.min(joint(hero, 2, 1, v3).y, joint(hero, 3, 1, v3).y), cf: Math.min(joint(crowd, 0, 2, v3).y, joint(crowd, 1, 2, v3).y) }); }
    const iHu = rr.findIndex(r => r.h > rr[0].h + 0.05), iFu = rr.findIndex(r => r.f > rr[0].f + 0.05), pre = rr.slice(0, Math.max(1, iFu));
    const rl = `rise ${dur}s: hind up ${(iHu * dt).toFixed(2)} s, front up ${(iFu * dt).toFixed(2)} s; carpus before the front lifts ${Math.min(...pre.map(r => r.cf)).toFixed(3)}–${Math.max(...pre.map(r => r.cf)).toFixed(3)} m`;
    if (!(iHu >= 0 && iFu >= 0 && iHu < iFu)) fail('kneel', rl + ' — order'); else ok('kneel', rl);
  }

  // On the real camp terrain, check that a stance patch of 16 skinned vertices still reaches the dune.
  const { camelRidgeContext, measureCamelRoute } = await imp('tools/camel_ridge_contact.mjs');
  const ride = await camelRidgeContext(models.camel);
  for (const speed of [2.4, 7, 10]) for (const route of ['home', 'back']) {
    const r = measureCamelRoute(ride, route, speed);
    const note = `${route} ${speed} m/s, ${r.samples} planted samples: whole pad under by ≤ ${r.wholePadBuriedCm} cm, clear by ≤ ${r.wholePadClearCm} cm`;
    if (Math.max(r.wholePadBuriedCm, r.wholePadClearCm) > 3) fail('camelridge', note); else ok('camelridge', note);
  }

  // ---- the hero wolf: stride-matched gaits (planted paws do not skate)
  const wolf = createAnimal(G, 'wolf', { name: 'wolf' });
  const wfe = LEGS.map(l => wolf.skin.skeleton.getBoneByName(l + '_foot_end'));
  for (const [label, sp, crouch] of [['walk', 1.3, false], ['trot', 3.2, false], ['run', 8.0, false], ['stalk', 0.7, true], ['walk 2.0', 2.0, false], ['trot 4.5', 4.5, false]]) {
    wolf.pose(crouch ? 'crouch' : 'neutral', { duration: 0 });
    let x = 0; for (let i = 0; i < 200; i++) { x += sp * dt; wolf.place(0, x, 0); wolf.setSpeed(sp); G.step(dt); wolf.update(dt); }
    const prev = wfe.map(() => new THREE.Vector3()); let slip = 0, sz = 0, n = 0, first = true;
    for (let i = 0; i < 240; i++) {
      x += sp * dt; wolf.place(0, x, 0); wolf.setSpeed(sp); G.step(dt); wolf.update(dt); wolf.root.updateMatrixWorld(true);
      for (let k = 0; k < 4; k++) {
        v3.setFromMatrixPosition(wfe[k].matrixWorld);
        if (!first && v3.y < 0.0195 && prev[k].y < 0.0195) { slip += Math.hypot(v3.x - prev[k].x, v3.z - prev[k].z) / dt; sz += (v3.z - prev[k].z) / dt; n++; }   // (the pad joint sits at 0.018 m planted, lifted it is higher; travel is +z)
        prev[k].copy(v3);
      }
      first = false;
    }
    // stride matched: the planted paws' mean ground speed along the travel (stride × cadence − ground speed) within ± 10 % of the speed;
    // the mean |slip| (interpolation between 30 fps keys, blends) is reported beside it
    const r = n ? sz / n / sp : 1, ra = n ? slip / n / sp : 1, wl = `wolf ${label} ${sp} m/s: stride vs ground speed ${(r * 100).toFixed(1)} % (mean |slip| ${(ra * 100).toFixed(1)} %, ${n} samples)`;
    if (Math.abs(r) > 0.10) fail('wolfgait', wl); else ok('wolfgait', wl);
  }

  // On a planar dune the four resting pads should stay at their flat-ground height after the
  // wolf turns uphill, downhill or across it. Sampling the visible skeleton catches a level rig.
  const gradient = Math.tan(Math.PI / 9);
  const slopeG = Q.makeG(models, { heightAt: (x, z) => gradient * z });
  slopeG.world.terrain.normalAt = (_x, _z, out) => out.set(0, 1, -gradient).normalize();
  const slopeWolf = createAnimal(slopeG, 'wolf', { name: 'slopeWolf' });
  const slopePads = LEGS.map(l => slopeWolf.skin.skeleton.getBoneByName(l + '_foot_end'));
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    slopeWolf.place(2, 3, yaw);
    for (let i = 0; i < 120; i++) { slopeG.step(dt); slopeWolf.update(dt); }
    const heights = slopePads.map(pad => {
      pad.getWorldPosition(v3);
      return v3.y - slopeG.world.terrain.heightAt(v3.x, v3.z);
    });
    const note = 'wolf on 20 degree slope, yaw ' + yaw.toFixed(2) + ': ' + heights.map(h => h.toFixed(3)).join(', ') + ' m';
    if (heights.some(h => h < -0.01 || h > 0.05)) fail('wolfslope', note);
    else ok('wolfslope', note);
  }
  slopeWolf.dispose();

  // ---- phase 0 on the crowd bodies: a crouched / cowering wolf steps; the tail clock runs standing
  for (const [pose, sp] of [['crouch', 1.5], ['cower', 1.5]]) {
    const w = createQuadruped(G, 'wolf', { name: 'p0' }); w.pose(pose, { duration: 0 }); let z = 0;
    for (let i = 0; i < 60; i++) { z += sp * dt; w.place(0, z); w.setSpeed(sp); G.step(dt); w.update(dt); }
    let adv = 0, ph = w.rigU.uQPhase.value; for (let i = 0; i < 60; i++) { z += sp * dt; w.place(0, z); w.setSpeed(sp); G.step(dt); w.update(dt); adv += ((w.rigU.uQPhase.value - ph) % 1 + 1) % 1; ph = w.rigU.uQPhase.value; }
    const l = `crowd wolf ${pose} at ${sp} m/s: gait ${w.gait}, ${adv.toFixed(2)} strides / s (was 0: glided)`;
    if (adv < 0.3 || w.gait === 'idle') fail('phase0', l); else ok('phase0', l);
    w.dispose();
  }
  { const c = createQuadruped(G, 'camel', { name: 'tail' }); c.place(0, 0, 0); for (let i = 0; i < 30; i++) { G.step(dt); c.update(dt); } const a = c.rigU.uQTail.value; for (let i = 0; i < 120; i++) { G.step(dt); c.update(dt); }
    const d = c.rigU.uQTail.value - a, l = `crowd camel standing: tail clock ${(d / 2).toFixed(2)} rad/s (was frozen)`; if (d < 1) fail('phase0', l); else ok('phase0', l); c.dispose(); }

  const pass = Object.values(items).every(i => i.pass);
  for (const [k, v] of Object.entries(items)) log(`${v.pass ? 'PASS' : 'FAIL'} ${k}\n  ${v.notes.join('\n  ')}`);
  console.log(JSON.stringify({ gate: 'quad', pass, items: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.pass])) }));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error(e); console.log(JSON.stringify({ gate: 'quad', pass: false, error: String(e) })); process.exit(1); });
