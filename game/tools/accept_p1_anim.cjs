#!/usr/bin/env node
/**
 * Acceptance run for group p1_anim (أ١ أ٢ أ٣ ج٤ ج٣ أ٥ ج١ ج٢ P1-10 ب٢). Needs a dev harness build:
 *   node tools/build.mjs --dev --harness && node tools/accept_p1_anim.cjs [--gallery <outdir>]
 * 1. GLBs (node, no browser): every merged clip vs the same clip on its own source rig (head direction ≤ 5°, hands /
 *    forearms / feet ≤ 6°) and standing clips' head tilt ≤ 35° (أ١/أ٢); 0 LOD triangles joining two UV islands for every
 *    prop / animal LOD and the humanoids' LOD1 (ب٢)
 * 2. the in-page checks of harness/accept_p1_anim.js (gallery metrics of every clip, slopes, kneel hold, torch, riding hands)
 * 3. every chapter's seats on scene `play` (both branches of ch2 / ch4 / ch5): every ground sitter's lowest leg joint
 *    ≥ −0.03 m above the sand under it and head tilt ≤ 30°; baked crowd sitters: the sand under their legs rises ≤ 0.04 m
 *    (their pose is the flat-sand one, legs ≥ 0.02 m)
 * --gallery <dir>: also runs .cache/playtest/gallery.cjs (screenshots + its metrics.json) into <dir> when that tool exists.
 * Prints ONE JSON line { items: {…} } and exits 0 only if every item passes.
 */
const path = require('path'); const fs = require('fs');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); }
const GAME = path.resolve(__dirname, '..'), MODELS = path.resolve(GAME, '../app/public/assets/models');
const r2 = v => Math.round(v * 100) / 100;

// ------------------------------------------------------------------------------------------------ 1. GLB checks
async function glbChecks(items) {
  const { NodeIO } = await import('@gltf-transform/core'); const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
  const { MeshoptDecoder } = await import('meshoptimizer'); const THREE = await import('three');
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const SRC = JSON.parse(fs.readFileSync(path.join(GAME, 'assets.sources.json'), 'utf8'));
  const MAN = JSON.parse(fs.readFileSync(path.join(MODELS, '../manifest.json'), 'utf8'));
  const rig = doc => {
    const nodes = doc.getRoot().listNodes(), idx = new Map(nodes.map((n, i) => [n, i]));
    const rest = nodes.map(n => ({ t: n.getTranslation(), r: n.getRotation(), s: n.getScale(), p: n.getParentNode() ? idx.get(n.getParentNode()) : -1, name: n.getName() }));
    const anims = {};
    for (const a of doc.getRoot().listAnimations()) { const ch = a.listChannels().map(c => ({ n: idx.get(c.getTargetNode()), path: c.getTargetPath(), inp: c.getSampler().getInput().getArray(), out: c.getSampler().getOutput().getArray() })); anims[a.getName()] = { ch, dur: Math.max(...ch.map(c => c.inp[c.inp.length - 1])) }; }
    return { rest, anims, by: new Map(rest.map((r, i) => [r.name, i])) };
  };
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  const pose = (R, anim, t) => {
    const L = R.rest.map(r => ({ t: [...r.t], r: [...r.r], s: [...r.s] }));
    if (anim) for (const c of anim.ch) {
      const inp = c.inp, n = inp.length, w = c.path === 'rotation' ? 4 : 3; let i = 0; while (i < n - 1 && inp[i + 1] < t) i++;
      const j = Math.min(n - 1, i + 1), u = j === i ? 0 : Math.min(1, Math.max(0, (t - inp[i]) / (inp[j] - inp[i])));
      const a = Array.from(c.out.slice(i * w, i * w + w)), b = Array.from(c.out.slice(j * w, j * w + w));
      if (c.path === 'rotation') { qa.fromArray(a); qb.fromArray(b); qa.slerp(qb, u); L[c.n].r = qa.toArray(); } else { const v = a.map((x, k) => x + (b[k] - x) * u); if (c.path === 'translation') L[c.n].t = v; else L[c.n].s = v; }
    }
    const W = []; const world = i => { if (W[i]) return W[i]; const r = R.rest[i]; const m = new THREE.Matrix4().compose(new THREE.Vector3(...L[i].t), new THREE.Quaternion(...L[i].r), new THREE.Vector3(...L[i].s)); W[i] = r.p >= 0 ? world(r.p).clone().multiply(m) : m; return W[i]; };
    R.rest.forEach((_, i) => world(i)); return W;
  };
  const pos = (W, R, n) => new THREE.Vector3().setFromMatrixPosition(W[R.by.get(n)]);
  const rot = (W, R, n) => { const q = new THREE.Quaternion(); W[R.by.get(n)].decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q; };
  const UP = new THREE.Vector3(0, 1, 0);
  const STANDING = ['idle', 'walk', 'run', 'talk', 'call', 'steady'];
  const out = [], fails = [];
  for (const [id, m] of Object.entries(SRC.models)) {
    if (m.kind !== 'humanoid') continue;
    const R = rig(await io.read(path.join(MODELS, id + '.glb'))), rest = pose(R, null, 0), R0 = rot(rest, R, 'Head').invert();
    const u = pos(rest, R, 'head_end').sub(pos(rest, R, 'neck')).normalize(), synth = (MAN.models[id] && MAN.models[id].synth) || [], row = [];
    for (const [clip, a] of Object.entries(R.anims)) {
      let tilt = 0; const N = Math.max(24, Math.ceil(a.dur * 10));
      for (let k = 0; k < N; k++) tilt = Math.max(tilt, UP.clone().applyQuaternion(rot(pose(R, a, a.dur * k / N), R, 'Head').multiply(R0)).angleTo(UP) * 57.3);
      let txt = `${clip} ${tilt.toFixed(0)}°`;
      if (STANDING.includes(clip) && tilt > 35) fails.push(`${id}/${clip} head ${tilt.toFixed(0)}°`);
      const srcFile = path.join(GAME, '.cache/raw', `${id}__${clip}.glb`);
      if (m.clips && m.clips[clip] && !synth.includes(clip) && fs.existsSync(srcFile)) {     // merged clips (not the ones made in code)
        const S = rig(await io.read(srcFile)), restS = pose(S, null, 0), sa = Object.values(S.anims)[0]; let dh = 0, dl = 0;
        // p6_motion fix stage: a clip spec { src, trim, mirror, rotate } (tools/assets.mjs) is applied to the SOURCE before comparing —
        // trim: the shipped clip's t = source t − t0 over [t0, t1]; mirror: each bone's world delta is its mate's, reflected (x, −y, −z, w);
        // rotate: every world delta yawed by deg. (Comparing shipped trimmed / mirrored / yawed clips against the raw take failed by design.)
        const spec = typeof m.clips[clip] === 'object' ? m.clips[clip] : {}, t0 = spec.trim ? spec.trim[0] : 0, t1 = Math.min(sa.dur, spec.trim ? spec.trim[1] : sa.dur);
        const mateOf = b => spec.mirror ? (b.startsWith('Left') ? 'Right' + b.slice(4) : b.startsWith('Right') ? 'Left' + b.slice(5) : b) : b;
        const Ry = new THREE.Quaternion().setFromAxisAngle(UP, (spec.rotate || 0) * Math.PI / 180);
        const srcDelta = (Ws, b) => { const q = rot(Ws, S, mateOf(b)).multiply(rot(restS, S, mateOf(b)).invert()); if (spec.mirror) q.set(q.x, -q.y, -q.z, q.w); return Ry.clone().multiply(q); };
        for (let k = 0; k < 16; k++) {
          const t = t0 + (t1 - t0) * (k + 0.5) / 16, Ws = pose(S, sa, t), Wo = pose(R, a, Math.min(t - t0, a.dur));
          const Ds = srcDelta(Ws, 'Head'), Do = rot(Wo, R, 'Head').multiply(rot(rest, R, 'Head').invert());
          dh = Math.max(dh, u.clone().applyQuaternion(Ds).angleTo(u.clone().applyQuaternion(Do)) * 57.3);
          for (const b of ['LeftHand', 'RightHand', 'LeftForeArm', 'RightForeArm', 'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase']) {
            const x = srcDelta(Ws, b), y = rot(Wo, R, b).multiply(rot(rest, R, b).invert());
            dl = Math.max(dl, 2 * Math.acos(Math.min(1, Math.abs(x.dot(y)))) * 57.3);
          }
        }
        txt += ` (vs source rig: head Δ${dh.toFixed(1)}°, limbs Δ${dl.toFixed(1)}°)`;
        if (dh > 5) fails.push(`${id}/${clip} head off its source by ${dh.toFixed(1)}°`);
        if (dl > 6) fails.push(`${id}/${clip} limbs off their source by ${dl.toFixed(1)}°`);
      }
      row.push(txt);
    }
    out.push(`${id}: ${row.join(', ')}`);
  }
  items['أ١/أ٢'] = { pass: fails.length === 0, detail: out.join(' | ') + (fails.length ? ' · FAIL: ' + fails.join(', ') : '') };

  // ب٢: LOD triangles whose corners lie on different UV islands (connected components of the full index buffer)
  const lodOut = [], lodFails = [];
  for (const [id, e] of Object.entries(MAN.models)) {
    if (!e.lod1) continue;
    const prim = (await io.read(path.join(MODELS, id + '.glb'))).getRoot().listMeshes()[0].listPrimitives()[0];
    const idx = prim.getIndices().getArray(), n = prim.getAttribute('POSITION').getCount(), par = new Int32Array(n).map((_, i) => i);
    const f = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (let t = 0; t < idx.length; t += 3) { const a = f(idx[t]); par[f(idx[t + 1])] = a; par[f(idx[t + 2])] = a; }
    const buf = fs.readFileSync(path.join(MODELS, path.basename(e.lod1.url))), lod = e.lod1.u16 ? new Uint16Array(buf.buffer, buf.byteOffset, buf.length / 2) : new Uint32Array(buf.buffer, buf.byteOffset, buf.length / 4);
    let bad = 0; for (let t = 0; t < lod.length; t += 3) { const a = f(lod[t]); if (f(lod[t + 1]) !== a || f(lod[t + 2]) !== a) bad++; }
    lodOut.push(`${id} ${lod.length / 3}/${idx.length / 3} (${Math.round(lod.length / idx.length * 100)}%) crossing ${bad}`);
    if (bad) lodFails.push(id);
  }
  items['ب٢'] = { pass: lodFails.length === 0, detail: 'LOD1 tris / full, triangles joining two UV islands: ' + lodOut.join(' · ') + (lodFails.length ? ' · FAIL: ' + lodFails.join(', ') : '') };
}

// ------------------------------------------------------------------------------------------------ 3. chapter seats (in page)
const SURVEY = `async (ch, choices) => {
  const G = __hs.G, T = () => G.world.terrain, THREE_M4 = G.camera.matrixWorld.constructor;
  const m4 = new THREE_M4(), m5 = new THREE_M4(), V = () => new (G.camera.position.constructor)(), Q = () => new (G.camera.quaternion.constructor)();
  const LEGJ = ['LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'];
  const info = new Map(), worst = {}, crowdW = {}; let samples = 0;
  const of = a => { let r = info.get(a); if (r) return r; const B = {}; let mesh = null; a.root.traverse(o => { if (o.isBone && !B[o.name]) B[o.name] = o; if (o.isSkinnedMesh && !mesh) mesh = o; }); r = { B, mesh }; info.set(a, r); return r; };
  // head tilt: the head's world rotation against its bind rotation as the mesh stands now (three.js 'attached' skinning:
  // bind world of a bone = mesh.matrixWorld · bindMatrix⁻¹ · boneInverse⁻¹)
  const tilt = a => { const { B, mesh } = of(a); if (!B.Head || !mesh) return 0; const sk = mesh.skeleton, i = sk.bones.indexOf(B.Head); if (i < 0) return 0;
    m4.copy(sk.boneInverses[i]).invert(); m5.copy(mesh.bindMatrix).invert(); m4.premultiply(m5).premultiply(mesh.matrixWorld);
    const qb = Q(), qh = Q(), p = V(), s = V(); m4.decompose(p, qb, s); B.Head.getWorldQuaternion(qh); const up = V().set(0, 1, 0).applyQuaternion(qh.multiply(qb.invert())); return Math.acos(Math.max(-1, Math.min(1, up.y))) * 57.3; };
  const sitters = () => { const L = []; const pl = G.actors.player.actor; if (pl) L.push(['dhari(player)', pl]); for (const n of G.actors.npcs.all) if (n.actor) L.push([n.actor.root.name || n.id, n.actor]); return L.filter(([, a]) => a.clip === 'sit' && !a.seated && a.root.parent === G.scene && a.root.visible); };
  const seen = new Map(); let samp = 0;
  const sample = () => {
    samp++;
    for (const [name, a] of sitters()) {
      const { B } = of(a); a.root.updateMatrixWorld(true); let lo = 9;
      for (const j of LEGJ) { if (!B[j]) continue; const p = B[j].getWorldPosition(V()); lo = Math.min(lo, p.y - T().heightAt(p.x, p.z)); }
      const prev = seen.get(a) === samp - 1; seen.set(a, samp); if (!prev) continue;     // the label switches before the pose updates: from the 2nd sample on
      const k = G.state.beat + ':' + name, w = worst[k] || (worst[k] = { lo: 9, tilt: 0, n: 0 }); w.lo = Math.min(w.lo, lo); w.tilt = Math.max(w.tilt, tilt(a)); w.n++; samples++;
    }
    for (const g of G.scene.children) {
      if (!g.name || !g.name.startsWith('crowd:') || !g.visible) continue;
      const meta = G.assets.meta(g.name.slice(6)) || { height: 1.75 };
      for (const m of g.children) {
        if (!m.isMesh || !m.geometry.boundingBox && (m.geometry.computeBoundingBox(), false)) continue;
        const bb = m.geometry.boundingBox; if (bb.max.y - bb.min.y > 0.75 * meta.height) continue;      // standing extra
        const P = m.geometry.attributes.position, g0 = T().heightAt(m.position.x, m.position.z); let rise = 0; m.updateMatrixWorld(true);
        for (let i = 0; i < P.count; i += 7) { const v = V().fromBufferAttribute(P, i); if (v.y > 0.35) continue; v.applyMatrix4(m.matrixWorld); rise = Math.max(rise, T().heightAt(v.x, v.z) - g0); }
        const k = G.state.beat + ':' + g.name, w = crowdW[k] || (crowdW[k] = { rise: 0, n: 0 }); w.rise = Math.max(w.rise, rise); w.n++;
      }
    }
  };
  G.state.fastText = true; G.state.autoChoice = choices || {};
  let ended = false; const off = G.events.on('chapter:end', () => { ended = true; });
  await __hs.chapter(ch); let steps = 0, waited = 0;
  while (steps < 40000) {
    if (ended || G.state.mode === 'end' || G.state.chapter !== ch) break;
    if (G.state.mode === 'loading' || G.state.mode === 'boot') { await new Promise(r => setTimeout(r, 25)); G.loop.render = false; G.loop.tick(1 / 60); if ((waited += 25) > 120000) break; continue; }
    __hs.bot.tick(1 / 60); G.loop.render = false; G.loop.tick(1 / 60); steps++;
    if (steps % 3 === 0) sample();                       // the state the tick drew (script continuations below run after it)
    for (let k = 0; k < 10; k++) await null;
    if (steps % 300 === 299) await new Promise(r => setTimeout(r, 0));
  }
  off(); G.loop.render = true;
  return { steps, samples, worst, crowd: crowdW, errors: __hs.errors.slice(-3), beat: G.state.beat };
}`;

(async () => {
  const items = {}; const errors = [];
  try { await glbChecks(items); } catch (e) { items.glb = { pass: false, detail: String(e && e.stack || e).slice(0, 400) }; }
  const { createServer } = await import(path.join(__dirname, 'serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ready = 'window.__harness && (window.__harness.ready || window.__harness.error)';
  try {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 } });
    // 2. in-page checks
    let page = await ctx.newPage(); page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
    await page.goto(base + '/harness/harness.html?m=accept_p1_anim&test=1');
    await page.waitForFunction(ready, null, { timeout: 120000 });
    const r = await page.evaluate('window.__harness.error ? { error: window.__harness.error } : window.__harness.api.run()');
    if (r.error) items.harness = { pass: false, detail: r.error.slice(0, 300) }; else Object.assign(items, r.items);
    await page.close();
    // 3. every chapter's seats
    const runs = [[1, {}], [2, { c2_ration: 'child' }], [2, { c2_ration: 'self' }], [3, {}], [4, { c4_stranger: true }], [4, { c4_stranger: false }],
      [5, { 'c5_words.r1': 'a', 'c5_words.r2': 'a' }], [5, { 'c5_words.r1': 'c', 'c5_words.r2': 'b' }]];
    const seat = [], seatFails = [], crowd = [];
    for (const [ch, choices] of runs) {
      page = await ctx.newPage(); page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
      await page.goto(base + '/harness/harness.html?m=play&test=1'); await page.waitForFunction(ready, null, { timeout: 120000 });
      const s = await page.evaluate(`(${SURVEY})(${ch}, ${JSON.stringify(choices)})`);
      const per = {}; for (const [k, w] of Object.entries(s.worst)) { const who = k.split(':').slice(1).join(':'); const p = per[who] || (per[who] = { lo: 9, tilt: 0, beats: new Set() }); p.lo = Math.min(p.lo, w.lo); p.tilt = Math.max(p.tilt, w.tilt); p.beats.add(k.split(':')[0]); if (w.lo < -0.03 || w.tilt > 30) seatFails.push(`ch${ch} ${k} legs ${r2(w.lo)} head ${w.tilt.toFixed(0)}°`); }
      seat.push(`ch${ch}${Object.keys(choices).length ? JSON.stringify(choices) : ''}: ` + (Object.entries(per).map(([who, p]) => `${who} legs≥${r2(p.lo)} head≤${p.tilt.toFixed(0)}° [${[...p.beats].join(',')}]`).join('; ') || 'no ground sitters'));
      for (const [k, w] of Object.entries(s.crowd)) { crowd.push(`ch${ch} ${k} sand rise under legs ≤ ${r2(w.rise)} m`); if (w.rise > 0.04) seatFails.push(`ch${ch} crowd ${k} rise ${r2(w.rise)}`); }
      if (s.errors.length) seatFails.push(`ch${ch} errors: ${s.errors.join(' | ')}`);
      await page.close();
    }
    items['أ٣/ج٤_chapters'] = { pass: seatFails.length === 0, detail: seat.join(' · ') + (crowd.length ? ' · crowds: ' + crowd.join('; ') : '') + (seatFails.length ? ' · FAIL: ' + seatFails.join(', ') : '') };
  } catch (e) { items.tool = { pass: false, detail: String(e && e.stack || e).slice(0, 300) }; }
  finally { await browser.close(); server.close(); }
  const gi = process.argv.indexOf('--gallery'), gtool = path.join(GAME, '.cache/playtest/gallery.cjs');
  if (gi > 0 && fs.existsSync(gtool)) {
    try { require('child_process').execFileSync('node', [gtool, process.env.GALLERY_TAG || 'p1anim', process.argv[gi + 1] || '.cache/playtest/gallery-after'], { cwd: GAME, stdio: 'ignore', timeout: 1800000 }); items.gallery_sheets = { pass: true, detail: 'screenshots + metrics.json in ' + (process.argv[gi + 1] || '.cache/playtest/gallery-after') }; }
    catch (e) { items.gallery_sheets = { pass: false, detail: String(e).slice(0, 200) }; }
  }
  if (errors.length) items.pageerrors = { pass: false, detail: errors.join(' | ') };
  const pass = Object.values(items).length > 0 && Object.values(items).every(i => i.pass);
  console.log(JSON.stringify({ items }));
  process.exit(pass ? 0 : 1);
})();
