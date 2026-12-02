/** Capture the same stationary third-person camera in three authored story scenes.
 * Run tools/build.mjs --dev in the target checkout. Then, from game/:
 * node tools/capture_weather_review.cjs /path/to/target/game /tmp/weather-review
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const scenes = [
  ['day', 2, 'c2_ration'],
  ['night', 3, 'c3_fire'],
  ['storm', 2, 'c2_storm'],
];

async function capture(page, chapter, beat, destination) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(() => window.__hs?.ready);
  await page.evaluate(([n, id]) => window.__hs.chapter(n, id), [chapter, beat]);
  await page.waitForFunction(id => window.__hs.G.state.beat === id, beat, { timeout: 120000 });
  const sample = await page.evaluate(async () => {
    const { G, step } = window.__hs;
    G.quality.freeze(true);
    await step(390);
    const renderer = G.renderer, actor = G.actors.player.actor.root;
    const frame = () => { renderer.render(G.scene, G.camera); return G.canvas.toDataURL('image/png').split(',')[1]; };
    const full = frame(), stats = renderer.info.render;
    const info = {
      beat: G.state.beat, pose: G.actors.player.actor.clip, quality: G.quality.tier,
      position: actor.position.toArray(), camera: G.camera.matrixWorld.toArray(), fov: G.camera.fov,
      visibilityMetres: Number.isFinite(G.world.weather.visibility) ? G.world.weather.visibility : null,
      calls: stats.calls, triangles: stats.triangles, lines: stats.lines, programs: renderer.info.programs.length,
      textures: renderer.info.memory.textures,
    };
    // The second pass supplies a matched background for measuring silhouette contrast.
    const wasVisible = actor.visible;
    actor.visible = false;
    const background = frame();
    actor.visible = wasVisible;
    renderer.render(G.scene, G.camera);
    return { full, background, info };
  });
  if (errors.length || sample.info.beat !== beat) throw Error(beat + ': ' + JSON.stringify(errors));
  await page.addStyleTag({ content: 'body > pre{display:none!important}' });
  await page.screenshot({ path: destination + '-game.png' });
  for (const [name, data] of [['normal', sample.full], ['empty', sample.background]])
    fs.writeFileSync(destination + '-' + name + '.png', Buffer.from(data, 'base64'));
  fs.writeFileSync(destination + '.json', JSON.stringify(sample.info, null, 2));
}

async function main(game, output) {
  if (!game || !output) throw Error('Usage: capture_weather_review.cjs GAME OUTPUT');
  fs.mkdirSync(output, { recursive: true });
  const { createServer } = await import(path.join(path.resolve(game), 'tools/serve.mjs'));
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    for (const [scene, chapter, beat] of scenes) {
      const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'ar-SA' });
      await page.goto('http://127.0.0.1:' + server.address().port + '/?dev=1&test=1&seed=71&q=medium');
      await capture(page, chapter, beat, path.join(output, scene));
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
}
main(...process.argv.slice(2)).catch(e => { console.error(e); process.exitCode = 1; });
