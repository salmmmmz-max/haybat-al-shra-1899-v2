/**
 * World mode (S1-WORLD; study §5.5 (أ)) — the second way to play, beside the director: a region to roam freely, a day clock, the
 * world save, the tester line. The region's beats (chapters/region1.js) run one at a time through director.runBeat (§5.5 (ب)) and
 * hand control back here; the story chain is never involved. LEAN (docs/LEAN.md, glue): world mode is one of the modules that may
 * call G.ui.* — the notices, the version label, the tester panel, the guest creator and the progress board.
 *   installWorld(G, { tester }) → G.sys.world = api        (once; the world entry's lazy chunk — world-main.js)
 *   api.start()            resume the saved opening, activity, or free roam; api.openMenu() saves and opens this world's title menu
 *   api.progress · api.data (the world save's data) · api.region · api.want (sleep, activity or opening requested during free play)
 *   api.advanceDay()       the night passes: day + 1, the morning; the guest wakes at the fire; autosave 'sleep'
 *   api.activityDone(id)   S3 hook: an activity ended → autosave 'activity:<id>'
 *   api.capture()          the guest's and the camel's places into the save data · api.save(reason) · api.inCircle(x, z)
 *   api.notice             { key, vars } shown by the next free-play beat (the day line)
 * The world entry never writes the story save (`hs1899.save.v1`): G.save is replaced by a story-shaped save that lives in memory and
 * whose commit() keeps only this entry's settings, in the world save. Autosave: on sleep, after an activity (hook), when the page is
 * hidden, and before leaving for the world's title menu. No wall clock anywhere: the clock is in days and moves only with sleep.
 * The world entry lazy-loads this module. The story entry and both boot sizes are checked independently.
 */
import { makeRegion, CENTRE, RADIUS, CAMEL } from '../chapters/region1.js';
import { createWorldSave, MAX_DAY } from './worldsave.js';
import { createTesterLog } from './tester.js';
import { advanceOpening, beginLegacyOpening, cloneProgress, completeTask, finishStray, refreshTasks, resumeGoal, startStray } from './world-progress.js';
import { CAMP_IDS, startCampActivity, finishCampActivity } from './camp-progress.js';
import { guestStatus, chooseBucket, advanceGuestNight, finishGuestEnding, replayGuestDays } from './guest-nights.js';
import { chooseStraySeed } from './stray-trail.js';
import { prepareGuest, applyGuestLook, chooseGuest, openProgress, installProgressButton } from '../ui/world-panels.js';

const stageBeat = stage => stage === 'legacy' || stage === 'free' ? 'w_free' : 'w_' + stage;
const position = a => ({ x: r2(a.pos.x), z: r2(a.pos.z), yaw: r2(a.yaw) });
const beside = a => ({ x: r2(a.pos.x + Math.cos(a.yaw) * 1.45), z: r2(a.pos.z - Math.sin(a.yaw) * 1.45), yaw: r2(a.yaw) });

const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : '';
const ORDER_WORLD = 11;                                  // right after the director (10)
const r2 = v => Math.round(v * 100) / 100;

/** the story-shaped save the engine reads (settings, flags, help…): in memory; commit() stores only the settings, in the world save */
function settingsSave(G, ws) {
  const own = ws.data.profile.settings;
  const data = { v: 2, chapter: 0, beat: null, flags: {}, cp: null, stats: { playSeconds: 0, retries: 0 }, done: false, finished: false,
    unlocked: 1, help: {}, storyOffered: false, settings: { ...G.save.settings, ...(own || {}) } };   // (the story's settings are read once)
  return {
    load: () => data, reset() {},
    commit() {                                         // (the director commits at every beat start: written only when a setting changed)
      if (!ws.failing && JSON.stringify(data.settings) === JSON.stringify(ws.data.profile.settings)) return true;
      ws.data.profile.settings = { ...data.settings };
      return ws.save('settings');
    },
    get data() { return data; }, get settings() { return data.settings; },
    get hasProgress() { return false; }, get finished() { return false; }, get failing() { return ws.failing; },
  };
}

/** @param {{ tester?: boolean, flags: object, levels: object }} opts  flags = director FLAG_DEFAULTS · levels = chapters/levels.js LEVELS */
export function installWorld(G, { tester = false, flags, levels }) {
  if (G.sys.world) return G.sys.world;
  const REGION = makeRegion(levels.camp);
  for (const section of ['text', 'talk', 'cards', 'names']) Object.assign(G.story[section], REGION.strings[section]);
  G.actors.player.speaker = 'guest';
  const requestedTrial = new URLSearchParams(location.search).get('try');
  const trial = requestedTrial === 'camp' || requestedTrial === 'stray' ? requestedTrial : null;
  const ws = createWorldSave({ events: G.events, defaults: G.save.settings,
    copyKeys: trial ? [`hs1899.trial.${trial}`, `hs1899.trial.${trial}.b`] : undefined });

  const loaded = ws.load();
  if (trial && loaded.from === 'fresh' && !loaded.newer) {
    const { character, progress } = ws.data;
    character.name = 'راكان';
    progress.stage = 'free'; progress.day = 1; progress.phase = 'morning';
    refreshTasks(progress);
    if (trial === 'stray') startStray(progress, (G.rng.next() * 4294967296) >>> 0);
    else { progress.standing = 1; progress.skills = { firasa: 1, combat: 1, riding: 1 }; }
    ws.save('trial:start');
  }
  G.save = settingsSave(G, ws);
  G.state.flags = { ...flags };                         // the story's flags stay with the story
  { const s = G.save.settings, root = G.ui && G.ui.root;    // this entry's settings over the story's
    G.quality.set(s.quality); if (G.loop.refreshPolicy) G.loop.refreshPolicy();
    if (root) { const ts = s.textScale || 1; root.style.setProperty('--ts', String(ts)); root.classList.toggle('ts-l', ts >= 1.25); }
    G.events.emit('settings:changed', s); }
  const log = createTesterLog(G);
  let running = 0, prepared = null, showBoard = trial === 'camp';
  let remindOnArrival = trial !== 'stray' && loaded.from !== 'fresh';

  const api = {
    region: REGION, centre: CENTRE, radius: RADIUS, loaded, trial,
    restore(data) {
      const previous = { ...ws.data };
      Object.assign(ws.data, data, { profile: previous.profile });
      if (!ws.save('import')) { Object.assign(ws.data, previous); return false; }
      api.stop();
      prepared = null;
      showBoard = false;
      remindOnArrival = true;
      api.want = api.notice = null;
      api.lastReceipt = null;
      G.story.names.guest = ws.data.character.name || REGION.strings.names.guest;
      return true;
    },
    get data() { return ws.data; },
    get progress() { return ws.data.progress; },
    goal(progress) { return G.t(resumeGoal(progress)); },
    resumeLine() {
      const p = ws.data.progress;
      if (trial === 'stray' && !p.stray.active?.deferred) return '';
      const goal = api.goal(p);
      return p.standing >= 1 ? G.t('w_ride.reward') + ' · ' + goal : goal;
    },
    want: null, notice: null, lastReceipt: null,
    chooseGuest(d) { return chooseGuest(G, d); },
    openProgress(atFuhaid = false) { return openProgress(G, api, atFuhaid); },
    guestStatus() { return guestStatus(api.progress); },
    chooseBucket(choice) {
      const previous = api.progress, next = cloneProgress(previous);
      if (!chooseBucket(next, choice)) return false;
      ws.data.progress = next;
      if (api.save('guest:water')) return true;
      ws.data.progress = previous;
      return false;
    },
    requestGuestEnding() {
      const status = guestStatus(api.progress);
      if (G.state.beat !== 'w_free' || api.want || api.progress.camp.active ||
          (!status.endingReady && !status.ended)) return false;
      if (!api.save('guest:council')) return false;
      api.want = 'ending';
      return true;
    },
    startSandLine() {
      const p = api.progress;
      if (G.state.beat !== 'w_free' || G.state.mode !== 'play' || G.time.scale === 0 || p.stage !== 'free' ||
          api.want || p.camp.active || p.stray.active) return false;
      // Resuming the world during a friendly bout returns to this place. Its score belongs to the bout.
      if (!api.save('camp:sand-line')) return false;
      api.want = 'sand-line';
      return true;
    },
    finishGuestEnding() {
      const previous = api.progress, next = cloneProgress(previous);
      if (!finishGuestEnding(next)) return false;
      ws.data.progress = next;
      if (api.save('guest:ending')) return true;
      ws.data.progress = previous;
      return false;
    },
    replayGuestDays() {
      const previous = api.progress, next = cloneProgress(previous);
      if (previous.camp.active || !replayGuestDays(next)) return false;
      ws.data.progress = next;
      refreshTasks(next);
      if (!api.save('guest:replay')) { ws.data.progress = previous; return false; }
      api.lastReceipt = null;
      showBoard = true;
      api.want = 'replay';
      return true;
    },
    enteredFree() {
      if (showBoard) { showBoard = false; api.openProgress(); }
    },
    beginGuestOpening() {
      if (G.state.beat !== 'w_free' || !beginLegacyOpening(ws.data)) return false;
      api.capture(); ws.save('guest:begin'); api.want = 'opening'; return true;
    },
    finishStage(stage, options) {
      if (!advanceOpening(ws.data, stage, options)) return false;
      if (stage === 'name') {
        G.story.names.guest = ws.data.character.name;
        applyGuestLook(G, ws.data.character);
      }
      if (stage === 'calm') {
        const wadha = G.actors.camels.get('wadha');
        if (wadha) { ws.data.world.wadha = position(wadha); ws.data.world.player = beside(wadha); }
      }
      if (stage === 'well') {
        const pl = G.actors.player;
        if (pl) ws.data.world.player = position(pl);
        showBoard = true;
      }
      api.lastStageSaved = ws.save('guest:' + stage);
      return true;
    },
    guideTask(id) {
      const p = api.progress, previous = p.guide;
      if (G.state.beat !== 'w_free' || api.want || (id !== 'lookout' && id !== 'sleep') ||
          !p.tasks.some(task => task.id === id && !task.done)) return false;
      if (previous === id) delete p.guide;
      else p.guide = id;
      if (api.save('task:guide')) return true;
      if (previous) p.guide = previous;
      else delete p.guide;
      return false;
    },
    visitLookout() {
      const p = api.progress, row = p.tasks.find(task => task.id === 'lookout'), previous = p.guide;
      if (!completeTask(p, 'lookout')) return;
      if (!api.save('task:lookout')) {
        row.done = false;
        if (previous) p.guide = previous;
        G.ui.hud.toast(G.t('w.lookout.retry'), 5, { sticky: true });
        return;
      }
      G.ui.hud.toast(G.t('w.task.lookout.done'), 3);
    },
    startStray(option = {}) {
      const previous = api.progress, progress = cloneProgress(previous);
      if (G.state.beat !== 'w_free' || progress.stage !== 'free' || api.want) return false;
      if (progress.camp.active && progress.camp.active.id !== 'stray') return false;
      const pending = progress.stray.active;
      if (pending) pending.deferred = false;
      else {
        const seed = chooseStraySeed(progress.stray.last?.seed, (G.rng.next() * 4294967296) >>> 0);
        if (!startStray(progress, seed, option)) return false;
      }
      ws.data.progress = progress;
      if (!api.save('stray:start')) {
        ws.data.progress = previous;
        return false;
      }
      api.lastReceipt = null;
      api.want = 'stray'; return true;
    },
    finishStray() {
      const previous = api.progress;
      const next = cloneProgress(previous);
      const result = finishStray(next);
      if (!result) return null;
      // The search can be requested from the daily board anywhere. Save the handover
      // beside Fuhaid together with the score, even if the page closes during the return.
      const world = ws.data.world, departure = world.player;
      const host = G.actors.npcs.get('fuhaid').pos;
      // Look across the pen so the guest's silhouette leaves Fuhaid in view.
      world.player = { x: r2(host.x + 1.5), z: r2(host.z + 1.5), yaw: -Math.PI / 2 };
      ws.data.progress = next;
      if (ws.save('activity:stray')) {
        api.lastReceipt = result.receipt;
        showBoard = true;
        return result;
      }
      ws.data.progress = previous; world.player = departure;
      return null;
    },
    startCampActivity(id, option = {}) {
      const previous = api.progress;
      if (G.state.beat !== 'w_free' || previous.stage !== 'free' || api.want || id === 'stray' || !CAMP_IDS.includes(id)) return false;
      const next = cloneProgress(previous);
      const run = startCampActivity(next, id, (G.rng.next() * 4294967296) >>> 0, option);
      if (!run) return false;
      run.deferred = false;
      ws.data.progress = next;
      if (!api.save('camp:start:' + id)) { ws.data.progress = previous; return false; }
      api.lastReceipt = null;
      api.want = 'camp';
      return true;
    },
    finishCampActivity(result) {
      const previous = api.progress, next = cloneProgress(previous);
      const receipt = finishCampActivity(next, result);
      if (!receipt) return null;
      const previousWorld = ws.data.world;
      const riding = result.id === 'ride' || result.id === 'race';
      const host = riding ? REGION.level.pois.camelSpot : result.id === 'shoot' ? G.actors.npcs.get('misfer').pos : G.actors.npcs.get('fuhaid').pos;
      const camel = G.actors.camels.get(CAMEL);
      ws.data.progress = next;
      ws.data.world = { ...previousWorld,
        player: { x: host.x + 2.3, z: host.z + 1.3, yaw: -Math.PI / 2 },
        camel: riding && camel ? position(camel) : previousWorld.camel };
      if (!ws.save('activity:' + result.id)) {
        ws.data.progress = previous; ws.data.world = previousWorld;
        return null;
      }
      api.lastReceipt = receipt;
      api.notice = { key: receipt.id === 'race' && receipt.completed && receipt.assisted ? 'w.camp.practiceFinished'
        : receipt.completed ? 'w.camp.finished' : 'w.camp.retry', vars: { rank: receipt.rank } };
      showBoard = true;
      return receipt;
    },
    deferCampActivity() {
      if (api.progress.camp.active?.id === 'stray') return api.deferStray();
      const run = api.progress.camp.active;
      if (!run || run.deferred || !G.state.beat.startsWith('w_camp_') || !G.ui.menus.pauseOpen) return false;
      const previous = api.progress, previousWorld = ws.data.world;
      const next = cloneProgress(previous);
      next.camp.active.deferred = true;
      const { arrive, fire } = REGION.level.pois;
      ws.data.progress = next;
      ws.data.world = { ...previousWorld, player: { x: arrive.x, z: arrive.z, yaw: Math.atan2(fire.x - arrive.x, fire.z - arrive.z) } };
      if (!ws.save('camp:defer')) { ws.data.progress = previous; ws.data.world = previousWorld; return false; }
      api.notice = { key: 'w.camp.deferred' };
      G.ui.menus.hideAll();
      api.start();
      return true;
    },
    deferStray() {
      const run = api.progress.stray.active;
      if (!run || run.deferred || G.state.beat !== 'w_stray' || !G.ui.menus.pauseOpen) return false;
      const world = ws.data.world, previous = world.player;
      const { arrive, fire } = REGION.level.pois;
      world.player = { x: arrive.x, z: arrive.z, yaw: Math.atan2(fire.x - arrive.x, fire.z - arrive.z) };
      run.deferred = true;
      if (!ws.save('stray:defer')) {
        delete run.deferred; world.player = previous;
        return false;
      }
      api.notice = { key: 'w.stray.deferred' };
      G.ui.menus.hideAll();
      api.start();
      return true;
    },
    inCircle(x, z) { return Math.hypot(x - CENTRE.x, z - CENTRE.z) <= RADIUS - 2; },
    capture() {
      const pl = G.actors.player, c = G.actors.camels && G.actors.camels.get(CAMEL), w = ws.data.world;
      if (!G.world.level.current || !pl || G.state.chapter !== REGION.index || G.state.mode === 'title') return;   // keep the capture made before leaving the region
      // Only free travel moves the guest's camel. An unfinished opening reconstructs its own cast at its checkpoint.
      if (G.state.beat === 'w_ride') {
        const wadha = G.actors.camels.get('wadha');
        if (wadha) {
          w.wadha = position(wadha);
          w.player = pl.mounted ? beside(wadha) : position(pl);
        }
        return;
      }
      if (G.state.beat !== 'w_free' && G.state.beat !== 'w_sleep') return;
      if (c) w.camel = position(c);
      w.player = pl.mounted && c ? beside(c) : position(pl);
    },
    save(reason = 'manual') { api.capture(); return ws.save(reason); },
    advanceDay() {
      api.capture();                                   // the camel is saved where she was left (else she wakes at her last saved place)
      const previous = ws.data.progress, player = ws.data.world.player;
      const p = cloneProgress(previous);
      if (p.stage === 'free' && !advanceGuestNight(p)) return false;
      completeTask(p, 'sleep');
      p.day = Math.min(MAX_DAY, previous.day + 1); p.phase = 'morning';
      if (p.stage === 'free' && p.day !== previous.day) refreshTasks(p);
      const { fire, sleep } = REGION.level.pois;
      ws.data.progress = p;
      ws.data.world.player = { x: sleep.x, z: sleep.z, yaw: r2(Math.atan2(fire.x - sleep.x, fire.z - sleep.z)) };
      if (!ws.save('sleep')) {
        ws.data.progress = previous; ws.data.world.player = player;
        api.notice = { key: 'w.sleep.retry' };
        return false;
      }
      api.notice = guestStatus(p).endingReady ? { key: 'w.guest.councilReady' }
        : p.day <= 3 ? { key: 'w.morning.' + p.day } : { key: 'w.morning.n', vars: { n: p.day } };
      return true;
    },
    activityDone(id) { return api.save('activity:' + id); },
    start() {
      G.setPaused(false);
      const my = ++running;
      const nextStage = () => {
        const campRun = api.progress.camp.active;
        if (campRun && campRun.id !== 'stray' && !campRun.deferred) return 'w_camp_' + campRun.id;
        const run = api.progress.stray.active;
        return run && !run.deferred ? 'w_stray' : stageBeat(api.progress.stage);
      };
      (async () => {
        prepared ||= prepareGuest(G, ws.data.character);
        await prepared;
        if (my !== running) return;
        let next = nextStage(), errors = 0;
        while (my === running) {
          const r = await G.sys.director.runBeat(next, { chapter: REGION });
          if (my !== running || r === 'aborted') return;
          if (r === 'error') {
            if (++errors > 1) throw new Error('World scene failed: ' + next);
            continue;
          }
          errors = 0;
          next = next === 'w_free' && api.want === 'sleep' ? 'w_sleep'
            : next === 'w_free' && api.want === 'sand-line' ? 'w_sand_line'
            : next === 'w_free' && api.want === 'ending' ? 'w_guest_ending' : nextStage();
        }
      })().catch(e => {
        if (my !== running) return;
        prepared = null;
        console.error('[world]', e);
        G.ui.loading.problem(G.t('ui.loadFail'), { retry: G.t('ui.loadRetry') }, () => api.start());
      });
    },
    stop() { running++; },
    openMenu() {
      api.save('menu');                         // capture before the director releases mounts and the active beat
      api.stop(); G.sys.director.stop();
      G.setPaused(true); G.setMode('title');
      G.ui.menus.showTitle();
    },
    /** the tester line's object (built when its panel opens) */
    testerLine() { return log.line({ entry: 'world', build: BUILD, day: ws.data.progress.day }); },
    openTester() { return import('../ui/tester-panel.js').then(m => m.openTester(G, api)).catch(e => console.warn('[world] tester panel', e)); },
    runWhenPaused: false,
    update(dt) { log.update(dt); },
  };
  G.sys.world = api;
  if (ws.data.character.name) G.story.names.guest = ws.data.character.name;
  G.events.on('beat:start', () => {
    applyGuestLook(G, ws.data.character);
    if (remindOnArrival) {
      remindOnArrival = false;
      // The stray already explains the specific wrong print and the way back on arrival.
      if (api.progress.stray.active?.deferred || !api.progress.stray.active?.wrong) G.ui.hud.toast(api.resumeLine(), 5, { sticky: true });
    }
  });
  installProgressButton(G, api);
  G.loop.add(api, ORDER_WORLD);

  // autosave when the page is hidden (the phone locks, the tab changes)
  document.addEventListener('visibilitychange', () => { log.interrupt(); if (document.hidden) api.save('hidden'); });
  // A GPU reset can discard the page before visibilitychange. Keep the last playable position.
  G.events.on('gl:lost', () => {
    log.interrupt();
    if (G.state.mode === 'play') api.save('context-lost');
  });
  G.events.on('world:saveFailed', e => { if (e && e.first && G.ui && G.ui.hud) G.ui.hud.toast(G.t('w.saveFailed'), 5, { sticky: true }); });
  versionLabel(G, api, tester);
  return api;
}

/** the version label (top left, under the pause button — clear of the stick's half of the screen): it lives on the pause screen
 *  (shown only while that screen is the open one — never over the settings or another menu) — and with ?tester=1 it also stays on
 *  screen in play, under every menu, where a tap opens the tester panel; a long press (≥ 0.6 s) opens it either way. The build stamp
 *  is isolated left-to-right inside the Arabic label (else the RTL line reads it backwards). UI timing from the pointer events' own
 *  time stamps (no timers). */
function versionLabel(G, api, always) {
  const root = G.ui && G.ui.root; if (!root) return;
  const pause = root.querySelector('.menu[data-id="pause"]');
  const el = document.createElement('div');
  el.className = 'w-ver'; el.dir = 'rtl'; el.setAttribute('role', 'button');
  const [pre, post = ''] = G.t('w.version').split('{b}'), b = document.createElement('bdi');
  const stamp = BUILD || 'dev';
  b.dir = 'ltr'; b.textContent = stamp.replace(/-([a-f0-9]{10})[a-f0-9]{30}$/, '-$1');
  el.title = stamp; el.setAttribute('aria-label', pre + stamp + post);
  el.append(pre, b, post);
  el.style.cssText = 'position:absolute;left:calc(var(--sa-l) + 18px);top:calc(var(--sa-t) + 68px);z-index:79;padding:7px 12px;border-radius:14px;' +
    'background:#1c120bb8;color:#f3e6cc;font:500 12px/1.2 Tajawal,sans-serif;opacity:.85;pointer-events:auto;user-select:none;-webkit-user-select:none;' +
    '-webkit-touch-callout:none;touch-action:none';
  // paused → on the pause screen (it shows and hides with it); in play → on the root under the menus (z 79 < .menu 80), ?tester=1 only
  const host = paused => { const at = paused && pause ? pause : root; if (el.parentNode !== at) at.appendChild(el); el.style.display = paused || always ? 'block' : 'none'; };
  host(false);
  let down = -1;
  el.addEventListener('pointerdown', e => { e.stopPropagation(); down = e.timeStamp; });
  el.addEventListener('pointerup', e => { e.stopPropagation(); if (down >= 0 && (always || e.timeStamp - down >= 600)) api.openTester(); down = -1; });
  el.addEventListener('pointercancel', () => { down = -1; });
  el.addEventListener('contextmenu', e => e.preventDefault());
  G.events.on('pause', e => host(!!(e && e.paused)));
}
