#!/usr/bin/env node
/** Capture a real landscape phone frame and a short sequence of fixed-region details.
 * Build each checkout with node tools/build.mjs --dev, then run this script with GAME OUT.
 * For the ridge sequence, use capture_wolf_ridge.cjs --ws ROOT --out OUT --motion
 * --phase 0.06029834132641554 (the initial phase recorded from the normal story title).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const views = {
  // The right hind foot crosses the steep sand lip on Wadha's actual return trail.
  camel: { first: 1690, last: 1722, stride: 4, still: 1714, crop: [399, 290, 74, 59] },
  // This native shot includes the wolf's reversal and rear feet during the ridge opening.
  wolf: { first: 126, last: 162, stride: 4, still: 146, crop: [280, 207, 151, 77] },
};

async function frames(page, out, species) {
  const view = views[species];
  const result = [];
  fs.mkdirSync(out, { recursive: true });
  let last = -1;
  for (let tick = view.first; tick <= view.last; tick += view.stride) {
    const measurement = await page.evaluate(async ({ tick, last, species }) => {
      const G = species === 'wolf' ? window.__G : window.__hs.G;
      for (let i = last + 1; i <= tick; i++) {
        G.loop.render = false;
        G.loop.tick(1 / 60);
        if (species === 'wolf') window.__hsTick();
        for (let k = 0; k < 6; k++) await null;
      }
      const actor = species === 'wolf' ? window.ridgeReview.root : G.actors.player.mounted.root;
      G.renderer.render(G.scene, G.camera);
      let phase, stance = null, rightHind = null;
      if (species === 'wolf') {
        const ridge = window.ridgeReview;
        const walk = ridge.mixer._actions.find(action => action.getClip().name === 'walk');
        phase = walk.time / walk.getClip().duration;
        const toe = ridge.toes[3].getWorldPosition(ridge.point).project(G.camera);
        rightHind = [(toe.x + 1) * 844 / 2, (1 - toe.y) * 390 / 2];
      } else {
        const camel = G.actors.player.mounted, feet = [];
        camel.feet(feet);
        phase = camel.rigU.uQPhase.value;
        stance = feet.map(foot => foot.stance);
      }
      return { tick, phase, stance, rightHind, beat: G.state.beat, position: actor.position.toArray(),
        yaw: actor.rotation.y, camera: G.camera.position.toArray(), orientation: G.camera.quaternion.toArray(), fov: G.camera.fov };
    }, { tick, last, species });
    if (tick === view.still) await page.screenshot({ path: path.join(out, 'game.png') });
    const png = await page.evaluate(({ crop, species }) => {
      const G = species === 'wolf' ? window.__G : window.__hs.G;
      const renderer = G.renderer;
      const savedRatio = renderer.getPixelRatio();
      const [x, y, w, h] = crop, scale = 3;
      try {
        renderer.setPixelRatio(scale);
        renderer.render(G.scene, G.camera);
        if (G.canvas.width !== 844 * scale || G.canvas.height !== 390 * scale) throw Error('Unexpected framebuffer');
        const copy = document.createElement('canvas');
        copy.width = w * scale; copy.height = h * scale;
        copy.getContext('2d').drawImage(G.canvas, x * scale, y * scale, copy.width, copy.height, 0, 0, copy.width, copy.height);
        return copy.toDataURL('image/png').split(',')[1];
      } finally { renderer.setPixelRatio(savedRatio); }
    }, { crop: view.crop, species });
    fs.writeFileSync(path.join(out, String(tick) + '.png'), Buffer.from(png, 'base64'));
    result.push(measurement); last = tick;
  }
  fs.writeFileSync(path.join(out, 'motion.json'), JSON.stringify({ species, seed: 71, viewport: [844, 390], hz: 60, detailScale: 3, ...view, frames: result }, null, 2));
}

async function camel(game, out) {
  const { createServer } = await import(path.resolve(game, 'tools/serve.mjs'));
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:' + server.address().port + '/?test=1&seed=71&q=medium');
    await page.waitForFunction(() => window.__hs?.ready);
    await page.addStyleTag({ content: 'body > pre { display:none!important }' });
    await page.evaluate(() => __hs.chapter(1, 'c1_ride'));
    await page.evaluate(async () => {
      const H = window.__hs, G = H.G;
      G.state.fastText = false;
      const ready = () => G.actors.player.mode === 'mounted' && G.actors.player.mounted?.id === 'wadha'
        && G.sys.objectives.current?.key === 'c1_ride.obj' && G.state.mode === 'play' && !G.input.locked;
      let found = -1;
      for (let n = 0; found < 0 && n < 100; n++) {
        found = await H.until(ready, 100);
        if (found < 0) await new Promise(resolve => setTimeout(resolve, 8));
      }
      if (found < 0) throw Error('The mounted checkpoint did not become playable');
      G.input.feed({ move: { x: 0, y: 0.6 }, hold: [] });
    });
    await frames(page, out, 'camel');
    errors.push(...await page.evaluate(() => __hs.errors));
    if (errors.length) throw Error(errors.join('\n'));
  } finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }
}

module.exports = { frames };
if (require.main === module) {
  const [game, out] = process.argv.slice(2);
  if (!game || !out) { console.error('Usage: capture_animal_motion.cjs GAME OUT'); process.exit(1); }
  camel(game, out).catch(error => { console.error(error); process.exitCode = 1; });
}
