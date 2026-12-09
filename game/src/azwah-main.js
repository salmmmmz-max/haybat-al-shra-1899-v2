/** Third entry: survival.html. Uses the same engine with a separate Azwah save. */
import { createGame } from './core/game.js';
import { listenForAudioGesture } from './audio/audio.js';

const q = new URLSearchParams(location.search);
const TEST = __DEV__ && q.get('test') === '1';

function fatal(error) {
  const node = document.getElementById('hs-fatal');
  if (node) {
    node.replaceChildren();
    const text = document.createElement('p');
    text.textContent = 'تعذّر فتح رحلة البقاء والعزوة. جرّب إعادة التحميل.';
    const retry = document.createElement('button');
    retry.type = 'button'; retry.textContent = 'أعد المحاولة';
    retry.addEventListener('click', () => location.reload());
    node.append(text, retry); node.classList.remove('hidden');
  }
  console.error('[azwah]', error);
}

async function boot() {
  const canvas = document.getElementById('game');
  let G;
  try {
    // Core settings/checkpoints cannot reach the solo story's localStorage keys.
    G = createGame(canvas, { test: TEST, dev: TEST, sessionSave: 'azwah', seed: +(q.get('seed') || 1899) });
    G.setMode('loading');
    listenForAudioGesture(G.audio);
    G.events.on('fatal', event => fatal(event.error));
    window.addEventListener('error', event => G.events.emit('error', { message: String(event.message) }));
    if (q.get('perf') > 0) import('./dev/perfpanel.js').then(module => module.default(G));
    if (q.get('q')) G.quality.set(q.get('q'));

    // Loading starts immediately; the small mode chunk streams beside boot assets.
    const modeCode = import('./systems/azwah.js');
    // Attach a handler now so a failed lazy fetch cannot become an unhandled
    // rejection while the asset group is still loading. Await it below to retry.
    modeCode.catch(() => {});
    G.ui.loading.show(true); G.ui.loading.set(0.05);
    await G.assets.loadManifest();
    await G.assets.loadGroup('boot', progress => G.ui.loading.set(0.05 + progress * 0.25));
    G.events.on('assets:standins', () => G.ui.hud.toast(G.t('ui.loadStandIn'), 5, { sticky: true }));
    if (TEST) {
      G.quality.freeze(true);
      const { createTestApi } = await import('./dev/testapi.js');
      G.dev = { test: createTestApi(G) }; window.__G = G;
      G.loop.tick(1 / 60);
    } else G.loop.start();
    // installAzwah loads its own scene and waits for sim-time actor transitions.
    // The real loop is already running; deterministic tests drive __hs.step().
    const { installAzwah } = await modeCode;
    await installAzwah(G);
  } catch (error) {
    if (G) G.loop.stop();
    fatal(error);
  }
}

boot();
