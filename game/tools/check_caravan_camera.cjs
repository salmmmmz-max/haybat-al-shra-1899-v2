#!/usr/bin/env node
/** Measure how much of Dhari and Wadha the first follower covers in the chapter-2 march.
 * Build the comparison checkout with node tools/build.mjs --dev, then run
 * node tools/check_caravan_camera.cjs GAME OUTPUT_DIR. Each still uses the native phone camera.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

async function main() {
  const [game, output] = process.argv.slice(2);
  if (!game || !output) throw Error('Expected GAME and OUTPUT_DIR');
  const { createServer } = await import(path.resolve(game, 'tools/serve.mjs'));
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, locale: 'ar-SA' });
    await page.goto('http://127.0.0.1:' + server.address().port + '/?test=1&q=medium&seed=71');
    await page.waitForFunction(() => window.__hs?.ready);
    await page.addStyleTag({ content: 'body > pre { display:none !important }' });
    await page.evaluate(() => __hs.chapter(2, 'c2_march'));
    await page.waitForFunction(() => __hs.G.state.beat === 'c2_march');
    fs.mkdirSync(output, { recursive: true });
    const samples = [];
    let previous = 0;
    for (const tick of [120, 360, 600, 840]) {
      const sample = await page.evaluate(async ({ previous, tick }) => {
        const H = window.__hs, G = H.G, player = G.actors.player;
        for (let i = previous; i < tick; i++) {
          G.input.feed({ move: { x: 0, y: i < 120 ? 0 : 1 }, hold: [] });
          G.loop.render = false;
          G.loop.tick(1 / 60);
          for (let j = 0; j < 5; j++) await null;
        }
        const rider = [player.actor.root, player.mounted.root];
        const follower = [G.actors.caravan.members[0].root, G.actors.npcs.get('mani').actor.root];
        const canvas = document.createElement('canvas');
        canvas.width = G.canvas.width;
        canvas.height = G.canvas.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        function draw(hidden) {
          const visible = hidden.map(root => root.visible);
          try {
            hidden.forEach(root => { root.visible = false; });
            G.renderer.render(G.scene, G.camera);
            context.drawImage(G.canvas, 0, 0);
            return context.getImageData(0, 0, canvas.width, canvas.height).data;
          } finally {
            hidden.forEach((root, i) => { root.visible = visible[i]; });
          }
        }
        function changedPixels(a, b) {
          let count = 0;
          for (let i = 0; i < a.length; i += 4)
            if (Math.abs(a[i] - b[i]) > 5 || Math.abs(a[i+1] - b[i+1]) > 5 || Math.abs(a[i+2] - b[i+2]) > 5) count++;
          return count;
        }
        const visible = changedPixels(draw([]), draw(rider));
        const exposed = changedPixels(draw(follower), draw(rider.concat(follower)));
        G.renderer.render(G.scene, G.camera);
        return {
          tick, beat: G.state.beat, mount: player.mounted.id,
          position: [player.pos.x, player.pos.z], visiblePixels: visible, unobstructedPixels: exposed,
          obscuredFraction: 1 - visible / exposed,
        };
      }, { previous, tick });
      samples.push(sample);
      await page.screenshot({ path: path.join(output, 'march-' + tick + '.png') });
      previous = tick;
    }
    const controls = await page.evaluate(async () => {
      const H = window.__hs, G = H.G;
      const originalYaw = G.actors.cam.yaw;
      G.input.feed({ move: { x: 0, y: 0 }, look: { x: 0.55, y: 0 }, hold: [] });
      await H.step(1);
      const orbitRadians = Math.abs(G.actors.cam.yaw - originalYaw);
      // Follow the remaining road through the game's own bot, including authored events,
      // until its normal transition starts the next chapter-2 beat and scripted dismount.
      let ticks = 0;
      for (; ticks < 16000 && G.state.beat === 'c2_march'; ticks++) {
        H.bot.tick(1 / 60);
        G.loop.render = false;
        G.loop.tick(1 / 60);
        for (let j = 0; j < 8; j++) await null;
        if (ticks % 160 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      }
      return { orbitRadians, nextBeat: G.state.beat, errors: H.errors.slice() };
    });
    const pass = controls.orbitRadians > 0.1 && controls.nextBeat === 'c2_ration' && !controls.errors.length &&
      samples.every(s => s.beat === 'c2_march' && s.mount === 'wadha' && s.unobstructedPixels > 0 && s.obscuredFraction <= 0.05);
    const report = { pass, viewport: [844, 390], seed: 71, samples, controls };
    fs.writeFileSync(path.join(output, 'camera.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    if (!pass) process.exitCode = 1;
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
