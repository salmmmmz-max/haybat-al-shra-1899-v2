/**
 * World entry boot (S1-WORLD item 1; study §5.5 item 2) — a second entry in the same repo: app/public/world.html → world.js, the same
 * engine (core/game.js) with its own boot closure. The story entry (main.js, index.html) is not touched by it and does not link to it.
 * World mode itself (systems/world.js: the region, the day clock, the world save, the tester line) is a lazy chunk fetched while the
 * boot files load, as a chapter's code is. The story save `hs1899.save.v1` is read by the engine at start-up and never written here.
 * URL flags: ?test=1 (dev builds: no RAF, window.__hs) · ?q=low|medium|high · ?perf=1 (frame panel) · ?tester=1 (the tester line's
 *   label stays on screen: a tap opens its panel)
 */
import { createGame } from './core/game.js';
import { FLAG_DEFAULTS } from './systems/director.js';
import { LEVELS } from './chapters/levels.js';

const q = new URLSearchParams(location.search);
const TEST = __DEV__ && q.get('test') === '1';

function fatal(msg) {
  const el = document.getElementById('hs-fatal');
  if (el) { el.textContent = 'تعذّر تشغيل اللعبة على هذا المتصفح. حدّث الصفحة أو جرّب متصفحًا آخر.'; el.classList.remove('hidden'); }
  console.error('[fatal]', msg);
}

async function boot() {
  const canvas = document.getElementById('game');
  let G;
  try { G = createGame(canvas, { test: TEST, dev: TEST, seed: +(q.get('seed') || 1899) }); }
  catch (e) { fatal(e); return; }
  G.save.commit = () => true; G.save.reset = () => {};      // until world mode puts its own save in: nothing reaches the story key
  const worldCode = import('./systems/world.js');            // lazy: arrives while the manifest and the boot files load
  window.addEventListener('error', e => G.events.emit('error', { message: String(e.message) }));
  G.events.on('fatal', e => fatal(e.error));
  if (q.get('perf') > 0) import('./dev/perfpanel.js').then(m => m.default(G));
  if (q.get('q')) G.quality.set(q.get('q'));

  G.ui.loading.show(true); G.ui.loading.set(0.05);
  await G.assets.loadManifest();
  await G.assets.loadGroup('boot', p => G.ui.loading.set(0.05 + p * 0.25));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { G.audio.suspend(); if (G.state.mode === 'play' && G.time.scale !== 0) { G.setPaused(true); G.ui.menus.showPause(true); } }
    else if (!G.glLost) G.audio.resume();
  });
  const unlock = () => { G.audio.unlock(); window.removeEventListener('pointerdown', unlock, true); window.removeEventListener('keydown', unlock, true); };
  window.addEventListener('pointerdown', unlock, true); window.addEventListener('keydown', unlock, true);
  G.events.on('assets:standins', () => { if (G.ui && G.ui.hud) G.ui.hud.toast(G.t('ui.loadStandIn'), 5, { sticky: true }); });

  let W;
  try { W = (await worldCode).installWorld(G, { tester: q.get('tester') === '1', flags: FLAG_DEFAULTS, levels: LEVELS }); }
  catch (e) { console.warn('[world] code failed', e); G.ui.loading.problem(G.t('ui.loadFail'), { retry: G.t('ui.loadRetry') }, () => location.reload()); return; }
  if (q.get('q')) G.quality.set(q.get('q'));                // (again: world mode applied this entry's saved quality)
  if (TEST) {
    G.quality.freeze(true);
    if (__DEV__) { const { createTestApi } = await import('./dev/testapi.js'); G.dev = { test: createTestApi(G) }; }
    G.loop.tick(1 / 60);
  } else G.loop.start();
  W.start();
}

boot();
