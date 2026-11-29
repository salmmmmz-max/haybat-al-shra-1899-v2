/**
 * P6-ANIMALS contact sheets (dev only; the m=motion precedent): hero animal bodies (animal.js) frozen at the key frames of their motion,
 * rows stacked in one 844×390 shot, side view.
 *   /harness/harness.html?m=animals&test=1&sheet=camelgait|camelkneel|wolfgait|wolfduel[&rider=1][&view=side|34]
 *   camelgait   walk · pace · gallop, six phases of one stride each (the solver's legs on the skinned body; rider=1 seats Dhari on the pace row)
 *   camelkneel  kneel · rise in six stages (1.2 s timeline) · the clips: idle (look), head_down end, head_up end, kneel_idle
 *   wolfgait    walk · trot · run · stalk, six phases each (clips on the shared phase, stride-matched)
 *   wolfduel    crouch (snarl) · lunge 0.15 / 0.3 / 0.45 s · bite 0.15 s · hit 0.15 s · cower end · stalk while cowering
 * Each body is stepped on its own treadmill to its frame in run() (1/60 s ticks), then left frozen (nothing updates it again).
 */
export const assets = ['camel', 'wolf', 'dhari'];
export async function run(G, p) {
  const { createAnimal } = await (await import('../src/actors/quadruped.js')).loadAnimal(G);
  const { createHumanoid } = await import('../src/actors/humanoid.js');
  G.world.terrain.build({ seed: 5, duneAmp: 0, duneScale: 100, flats: [{ x: 0, z: 0, r: 300, fall: 10 }] });
  G.world.sky.setPreset(p.preset || 'morning', { duration: 0 });
  G.state.mode = 'play'; G.state.fastText = false;                // (the pose timelines run their real length here)
  G.actors.player.spawn(80, 80, 0);
  if (p.bench) {                                                       // per-frame CPU of a hero body in the browser (update + skeleton)
    const { createQuadruped } = await import('../src/actors/quadruped.js'), out = {};
    const run1 = (make, n, sp, frames = 900) => {
      const L = []; for (let i = 0; i < n; i++) { const b = make(i); b.place(i * 5, 0, 0); L.push({ b, z: 0 }); }
      const step = () => { for (const it of L) { it.z += sp / 60; it.b.place(it.b.pos.x, it.z); it.b.setSpeed(sp); it.b.update(1 / 60); } G.scene.updateMatrixWorld(); for (const it of L) if (it.b.skin) it.b.skin.skeleton.update(); };
      for (let i = 0; i < 240; i++) step();
      const t0 = performance.now(); for (let i = 0; i < frames; i++) step(); const ms = (performance.now() - t0) / frames;
      for (const it of L) it.b.dispose();
      return +(ms / n).toFixed(4);
    };
    for (const n of [1, 4]) {
      out['heroCamel7_' + n] = run1(i => createAnimal(G, 'camel', { name: 'bh' + i }), n, 7);
      out['heroCamelIdle_' + n] = run1(i => createAnimal(G, 'camel', { name: 'bi' + i }), n, 0);
      out['crowdCamel7_' + n] = run1(i => createQuadruped(G, 'camel', { name: 'bc' + i }), n, 7);
      out['heroWolf3_' + n] = run1(i => createAnimal(G, 'wolf', { name: 'bw' + i }), n, 3);
    }
    return out;
  }
  const sheet = p.sheet || 'camelgait', camel = sheet.startsWith('camel'), dt = 1 / 60;
  const gap = camel ? 3.1 : 1.35, rowH = camel ? 3.0 : 1.15;
  const rows = [];
  const tick = (b, n, v = 0, x0 = 0) => { let x = x0; for (let i = 0; i < n; i++) { x += v * dt; b.place(x, b.pos.z); b.setSpeed(v); G.scope.update(dt); b.update(dt); } return x; };
  /** one body at row r, column c (x along the row = the walking direction: facing +X) */
  const mk = (id, r, c, ncol) => { const b = createAnimal(G, id, { name: `s${r}_${c}`, tint: id === 'camel' && camel ? 0xf4ecdc : undefined }); b.place(0, 0, Math.PI / 2); b.__r = r; b.__c = c; b.__n = ncol; rows.push(b); return b; };
  const strideFrames = b => Math.max(6, Math.round(b.stridePeriod() * 60));
  if (sheet === 'camelgait' || sheet === 'wolfgait') {
    const sp = camel ? [2.4, 7.0, 10.0] : [1.3, 3.2, 8.0, 0.7];
    sp.forEach((v, r) => {
      for (let c = 0; c < 6; c++) {
        const b = mk(camel ? 'camel' : 'wolf', r, c, 6);
        if (!camel && r === 3) b.pose('crouch', { duration: 0 });
        const x = tick(b, 150, v);                                       // into the gait (blends settled)
        const n = strideFrames(b); tick(b, Math.round(n * c / 6), v, x);
        b.freeze(true);
      }
    });
  } else if (sheet === 'camelkneel') {
    for (let c = 0; c < 6; c++) { const b = mk('camel', 0, c, 6); tick(b, 30); b.pose('kneel', { duration: 1.2 }); tickTween(b, Math.round(72 * (c + 0.5) / 6)); b.freeze(true); }
    for (let c = 0; c < 6; c++) { const b = mk('camel', 1, c, 6); tick(b, 30); b.pose('kneel', { duration: 0.01 }); tickTween(b, 30); b.pose('rise', { duration: 1.2 }); tickTween(b, Math.round(72 * (c + 0.5) / 6)); b.freeze(true); }
    const c0 = mk('camel', 2, 0, 4); tickTween(c0, 60 * 2.9); c0.freeze(true);                                 // idle: the slow look
    const c1 = mk('camel', 2, 1, 4); tick(c1, 30); c1.pose('lowerHead', { duration: 1.0 }); tickTween(c1, 70); c1.freeze(true);
    const c2 = mk('camel', 2, 2, 4); tick(c2, 30); c2.pose('raiseHead', { duration: 0.7 }); tickTween(c2, 50); c2.freeze(true);
    const c3 = mk('camel', 2, 3, 4); c3.pose('kneel', { duration: 0.01 }); tickTween(c3, 60 * 2.5); c3.freeze(true);
  } else if (sheet === 'wolfduel') {
    const sh = [['crouch', 'snarl', 20], ['lunge', null, 9], ['lunge', null, 18], ['lunge', null, 27], ['bite', null, 9], ['hit', null, 9], ['cower', null, 40], ['cower', 'walk', 60]];
    sh.forEach(([a, b2, n], i) => {
      const b = mk('wolf', i < 4 ? 0 : 1, i % 4, 4);
      tick(b, 20); b.pose(a, { duration: a === 'lunge' ? 0.6 : a === 'cower' ? 0.4 : 0.45 });
      if (b2 === 'snarl') b.pose('snarl', { duration: 0.6 });
      if (b2 === 'walk') { tickTween(b, 30); tick(b, n, 1.6); } else tickTween(b, n);
      b.freeze(true);
    });
  }
  function tickTween(b, n) { for (let i = 0; i < n; i++) { G.scope.update(dt); b.update(dt); } }   // (the pose tweens are sim-time scope tasks)
  // lay the rows out (frozen: position only — the poses stay)
  for (const b of rows) {
    const x = (b.__c - (b.__n - 1) / 2) * gap, y = (rows.reduce((m, q) => Math.max(m, q.__r), 0) - b.__r) * rowH;
    b.root.position.set(x, G.world.terrain.heightAt(x, 0) + y, 0);
  }
  if (p.rider === '1' && camel) {
    const host = rows.find(b => b.__r === 1 && b.__c === 2);
    if (host) { const d = createHumanoid(G, 'dhari', { name: 'rider' }); d.sitOn(host.saddle); for (let i = 0; i < 30; i++) d.update(dt); }
  }
  const nr = rows.reduce((m, q) => Math.max(m, q.__r), 0) + 1, c = G.camera;
  const cy = G.world.terrain.heightAt(0, 0) + (nr - 1) * rowH / 2 + (camel ? 1.3 : 0.45), d = camel ? 9 + nr * 2.6 : 3.2 + nr * 1.0;
  void c;
  G.loop.add({ update() { if (p.view === '34') G.actors.cam.cut([d * 0.55, cy + d * 0.25, d * 0.8], [0, cy, 0]); else G.actors.cam.cut([0, cy, d], [0, cy, 0]); } }, 75);
  for (const e of document.querySelectorAll('pre, .tb')) e.style.display = 'none';
  return { bodies: rows.length };
}
