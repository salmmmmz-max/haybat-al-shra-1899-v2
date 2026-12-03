/** Check new trail instances against the four skinned soles on the chapter-one ride.
 * Build the target with --dev, then node tools/check_camel_prints.cjs [path/to/game] [--baseline]. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function sample(page, fast) {
  return page.evaluate(async fast => {
    const H = window.__hs, G = H.G;
    G.state.fastText = false;
    let ready = -1;
    for (let tries = 0; tries < 100 && ready < 0; tries++) {
      ready = await H.until(g => g.actors.player.mounted && g.actors.player.mode === 'mounted' &&
        g.sys.objectives.current?.key === 'c1_ride.obj' && g.state.mode === 'play' && !g.input.locked, 100);
      if (ready < 0) await new Promise(resolve => setTimeout(resolve, 10));
    }
    if (ready < 0) throw Error('Chapter-one ride did not reach mounted play');
    const camel = G.actors.player.mounted, feet = [], vertex = camel.pos.clone(), skin = camel.skin;
    const names = ['LF', 'RF', 'LH', 'RH'];
    camel.root.updateMatrixWorld(true);
    camel.feet(feet);
    const sole = feet.map(pad => {
      const near = [];
      for (let i = 0; i < skin.geometry.attributes.position.count; i++) {
        skin.localToWorld(skin.getVertexPosition(i, vertex));
        if (Math.hypot(vertex.x - pad.x, vertex.z - pad.z) < 0.1) near.push([vertex.y, i]);
      }
      near.sort((a, b) => a[0] - b[0]);
      if (near.length < 16) throw Error('Missing skinned sole vertices');
      return near.slice(0, 16).map(pair => pair[1]);
    });
    let prints;
    G.scene.traverse(mesh => { if (mesh.isInstancedMesh && mesh.geometry.hasAttribute('aS')) prints = mesh; });
    if (!prints) throw Error('No native footprint buffer');
    const writes = [], pending = [], samples = [];
    const setMatrixAt = prints.setMatrixAt;
    prints.setMatrixAt = function (i, matrix) {
      const m = matrix.elements, x = m[12], z = m[14], y = m[13];
      let lowest = Infinity;
      for (const [u, v] of [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.25]]) {
        const sand = G.world.terrain.heightAt(x + m[0] * u + m[8] * v, z + m[2] * u + m[10] * v);
        lowest = Math.min(lowest, y + m[1] * u + m[9] * v - sand);
      }
      writes.push({ x, z, height: y - G.world.terrain.heightAt(x, z), lowest });
      setMatrixAt.call(this, i, matrix);
    };
    function readPrint(e, t) {
      const point = writes.pop();
      if (point) pending.push({ ...point, foot: names.indexOf(e.foot), t });
    }
    G.events.on('player:step', e => { if (e.camel) readPrint(e, G.time.now + Math.max(0, e.in)); });
    G.events.on('player:pad-down', e => readPrint(e, G.time.now));
    G.loop.render = false;
    G.input.feed({ move: { x: 0, y: fast ? 1 : 0.6 }, hold: [] });
    for (let frame = 0; frame < 1900 && camel.pos.z > 82; frame++) {
      writes.length = 0;
      G.loop.tick(1 / 60);
      for (let i = 0; i < 4; i++) await Promise.resolve();
      camel.root.updateMatrixWorld(true);
      for (let i = pending.length - 1; i >= 0; i--) {
        const mark = pending[i];
        if (mark.t > G.time.now + 1e-6) continue;
        let x = 0, z = 0;
        for (const id of sole[mark.foot]) {
          skin.localToWorld(skin.getVertexPosition(id, vertex));
          x += vertex.x / 16; z += vertex.z / 16;
        }
        samples.push({ foot: names[mark.foot], cm: Math.hypot(x - mark.x, z - mark.z) * 100,
          height: mark.height, lowest: mark.lowest });
        pending.splice(i, 1);
      }
    }
    const ordered = samples.map(s => s.cm).sort((a, b) => a - b);
    if (ordered.length < 30) throw Error('Too few footprints: ' + ordered.length);
    const at = q => Number(ordered[Math.floor((ordered.length - 1) * q)].toFixed(2));
    return { gait: fast ? 'accelerating to gallop' : 'walk', prints: samples.length,
      feetSeen: [...new Set(samples.map(s => s.foot))].sort(), medianCm: at(0.5), p95Cm: at(0.95),
      maxCm: at(1), centreAboveSandCm: Number((samples[0].height * 100).toFixed(2)),
      lowestEdgeCm: Number((Math.min(...samples.map(s => s.lowest)) * 100).toFixed(2)), errors: H.errors };
  }, fast);
}

(async () => {
  const game = path.resolve(process.argv.slice(2).find(v => !v.startsWith('--')) || path.resolve(__dirname, '..'));
  const { createServer } = await import(pathToFileURL(path.join(game, 'tools/serve.mjs')));
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const results = [];
    for (const fast of [false, true]) {
      const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
      await page.goto('http://127.0.0.1:' + server.address().port + '/?test=1&seed=71&q=medium');
      await page.waitForFunction(() => window.__hs);
      await page.evaluate(() => __hs.chapter(1, 'c1_ride'));
      results.push(await sample(page, fast));
      await page.close();
    }
    console.log(JSON.stringify(results));
    for (const result of results) {
      assert.equal(result.feetSeen.length, 4);
      assert.equal(result.errors.length, 0);
      if (!process.argv.includes('--baseline')) {
        assert.ok(result.p95Cm < 10, 'Footprints missed the native soles');
        assert.ok(result.centreAboveSandCm < 1 && result.lowestEdgeCm > -0.5, 'Footprint left the sand surface');
      }
    }
  } finally { await browser?.close(); server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
