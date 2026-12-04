/**
 * Boot. URL flags: ?dev=1 (overlay) · ?test=1 (no RAF, window.__hs test API) · ?q=low|medium|high · ?ch=N&beat=id (jump)
 *   ?perf=1 (p4_base OSS-03: on-device frame-time panel, a lazy chunk — production too; nothing of it is in the boot bundle)
 */
import { createGame } from './core/game.js';
import { listenForAudioGesture } from './audio/audio.js';
import { LEVELS } from './chapters/levels.js';
import { FIRST_CHAPTER, CHAPTERS, nextChapter, loadChapter } from './chapters/index.js';

const q = new URLSearchParams(location.search);
const trial = [
  { name: 'duel', chapter: 7, beat: 'r_duel', sessionSave: true },
  { name: 'wolf', chapter: 1, beat: 'c1_ridge', sessionSave: 'wolf', startLabel: 'ui.wolfTrial' },
  { name: 'ride', chapter: 1, beat: 'c1_ride', sessionSave: 'ride', startLabel: 'ui.rideTrial' },
  { name: 'practice', chapter: 7, beat: 'r_duel', sessionSave: 'practice' },
  { name: 'combat', chapter: 7, beat: 'r_duel', sessionSave: 'combat', startLabel: 'ui.combatTrialStart' },
].find(scene => scene.name === q.get('try'));
// dev tools exist only in development builds (the production bundle contains no test API)
const TEST = __DEV__ && q.get('test') === '1', DEV = __DEV__ && (q.get('dev') === '1' || TEST);

function fatal(msg) {
  const el = document.getElementById('hs-fatal');
  if (el) { el.textContent = 'تعذّر تشغيل اللعبة على هذا المتصفح. حدّث الصفحة أو جرّب متصفحًا آخر.'; el.classList.remove('hidden'); }
  console.error('[fatal]', msg);
}

async function boot() {
  const canvas = document.getElementById('game');
  let G;
  try { G = createGame(canvas, { test: TEST, dev: DEV, sessionSave: trial?.sessionSave, seed: +(q.get('seed') || 1899) }); }
  catch (e) { fatal(e); return; }
  const drill = q.get('drill');
  if (trial?.name === 'combat' && ['sand', 'step', 'wadi'].includes(drill)) G.state.practiceDrill = drill;
  listenForAudioGesture(G.audio);

  window.addEventListener('error', e => G.events.emit('error', { message: String(e.message) }));
  G.events.on('fatal', e => fatal(e.error));
  if (q.get('perf') > 0) import('./dev/perfpanel.js').then(m => m.default(G));   // p4_base OSS-03 (?perf=1; kept to ≈ 45 B of the boot)
  if (q.get('q')) G.quality.set(q.get('q'));
  if (__DEV__ && DEV) { const { createOverlay } = await import('./dev/overlay.js'); G.dev = { overlay: createOverlay(G) }; G.loop.add(G.dev.overlay, 99); window.__G = G; }

  G.ui.loading.show(true); G.ui.loading.set(0.05);
  await G.assets.loadManifest();
  await G.assets.loadGroup('boot', p => G.ui.loading.set(0.05 + p * 0.25));

  // a write that did not reach the store: say so once per failure streak (non-blocking); the next checkpoint tries again
  G.events.on('save:failed', e => { if (e && e.first && G.ui && G.ui.hud) G.ui.hud.toast(G.t('ui.saveFailed'), 5, { sticky: true }); });
  // the player went on with stand-in characters: remind once the story is on screen
  G.events.on('assets:standins', () => { if (G.ui && G.ui.hud) G.ui.hud.toast(G.t('ui.loadStandIn'), 5, { sticky: true }); });

  G.events.on('ui:start', e => {
    const sd = G.save.data;
    if (e.chapter) G.sys.director.startChapter(e.chapter, e.beat || null);
    else if (e.continue && G.save.hasProgress) G.sys.director.resumeChapter();
    else { if (G.save.hasProgress || sd.done) G.save.reset(); G.state.flags = G.save.data.flags; G.sys.director.startChapter(FIRST_CHAPTER); }   // the cold open
  });

  if (TEST) {
    G.quality.freeze(true);
    if (__DEV__) { const { createTestApi } = await import('./dev/testapi.js'); G.dev.test = createTestApi(G); }
    G.ui.loading.show(false);
    G.loop.tick(1 / 60);
    return;
  }
  G.ui.loading.set(1);
  // Unlock sound with the tap that begins these scenes.
  if (trial?.startLabel) await G.ui.loading.waitForStart(G.t(trial.startLabel));
  G.loop.start();
  const ch = +(q.get('ch') || 0);
  if (trial) {
    const backToStory = () => location.replace(location.pathname);
    G.events.on('state:mode', ({ mode }) => { if (mode === 'title') backToStory(); });
    do {
      const beat = trial.name === 'combat' && G.state.practiceDrill === 'wadi' ? 'r_wadi' : trial.beat;
      const result = await G.sys.director.runBeat(beat, { chapter: trial.chapter });
      if (result === 'error') { fatal(trial.name + ' trial'); return; }
      if (result !== 'done') return;
    } while ((trial.name === 'practice' || trial.name === 'combat') && G.state.practiceDrill !== 'exit');
    backToStory();
  } else if (ch) { G.ui.loading.show(false); G.sys.director.startChapter(ch, q.get('beat')); }
  else { titleScene(G); G.ui.loading.show(false); G.setMode('title'); G.ui.menus.showTitle(); }
}

/** Title backdrop: the dune sea at dawn with a slow gliding camera; the files of the chapter that will be played stream in meanwhile. */
function titleScene(G) {
  const L = LEVELS.camp, T = G.world.terrain;
  const stage = () => { T.build({ seed: L.seed, ...L.terrain }); G.world.sky.setPreset('dawn'); G.world.weather.setWind(250, 0.3); G.world.weather.setDust(0.35, { duration: 0 }); };
  stage();
  G.events.on('state:mode', e => { if (e.mode === 'title') { G.world.level.unload(); stage(); t = 0; } });
  let t = 0;
  G.loop.add({ runWhenPaused: true, update(dt) {
    if (G.state.mode !== 'title') return;
    t += dt;
    const x = -150 + ((t * 1.4) % 300), z = 150 + 26 * Math.sin(t * 0.045), c = G.camera;
    const h = Math.max(T.heightAt(x, z), T.heightAt(x + 14, z - 3)) + 11;
    c.position.set(x, h, z); c.lookAt(x + 70, h - 7 + 1.5 * Math.sin(t * 0.07), z - 18);
  } }, 82);
  // p4_stable PF-01: prefetch what will actually be played — the saved chapter on «أكمل الرحلة», else the cold open (a new game) —
  // then the chapter after it; the director's own loader (director.js chapterFiles) fetches the start-critical files first, music last
  const sd = G.save.data, first = G.save.hasProgress && CHAPTERS[sd.chapter - 1] ? sd.chapter : FIRST_CHAPTER, second = nextChapter(first);
  const group = n => (CHAPTERS[n - 1] && (CHAPTERS[n - 1].assets || CHAPTERS[n - 1].id)) || null;
  G.sys.director.prefetch(['common', group(first), second ? group(second) : null]).catch(() => {});
  loadChapter(first).catch(() => {});
}

boot();
