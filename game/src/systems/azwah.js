/** A bounded survival journey using the existing world, controls, animals and combat. */
import { AZWAH_LEVEL, AZWAH_ASSETS, POIS, createAzwahRegion } from '../chapters/azwah-region.js';
import { AZWAH_CONTRACTS, reduceAzwah, getAzwahGoal } from './azwah-state.js';
import { createAzwahSave } from './azwah-save.js';
import { createAzwahPanel } from '../ui/azwah-panel.js';

const TEXT = {
  'az.well': 'عبّ القربة', 'az.camp': 'جهّز المضرب', 'az.claim': 'سلّم الزاد',
  'az.fork': 'اقرأ أثر الطريق', 'az.ridge': 'اعبر الحيد', 'az.wadi': 'تقدّم بحذر',
  'az.deliver': 'استلم حمولة الزاد', 'az.mount': 'اركب الناقة', 'az.dismount': 'انزل عن الناقة',
  'az.wait': 'خل القافلة تلحقك؛ الحمولة لازم توصل معك.',
  'az.track': 'أثر خيل يقطع الوادي. الحيد أطول، لكنه يجنّبك الكمين.',
  'az.control': 'تحرّك بالعصا، واسحب يمين الشاشة للنظر. زر اليد يتغيّر حسب اللي قدامك.',
  'az.control.kb': 'WASD للحركة · اسحب للنظر · E للتفاعل · Shift للركض',
  'az.fight': 'دافع عن القافلة. صدّ ثم ردّ؛ وزر «اكسر» يفتح الحراسة.',
  'az.fight.kb': 'J ضربة · K صدّ · Space تنحّ · L كسر الحراسة',
  'az.saved': 'حُفظ تقدّمك.', 'az.failed': 'تعذّر حفظ التقدّم. المحاولة محفوظة في المشهد؛ حاول مرة ثانية.',
  'az.retry': 'ارجع للبئر وجهّز الماء؛ تقدر تعيد العهد نفسه.',
  'az.load': 'نجهّز المضرب والقافلة…',
};
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const caught = p => { if (p?.catch) p.catch(e => { if (e?.name !== 'BeatAbort') console.warn('[azwah]', e); }); };
const journey = state => !!state.active;

export async function installAzwah(G) {
  Object.assign(G.story.text, TEXT);
  G.state.chapter = 1;
  G.state.beat = 'azwah';
  G.ui.root.classList.add('azwah-on');
  const save = createAzwahSave({ events: G.events });
  const loaded = save.load();
  let state = loaded.state, panel, region, camel, fight = null;
  let busy = false, appliedPhase = '', autosave = 0, noteTime = -10, mountedLabel = false;
  let pendingResult = null;
  const P = G.actors.player, C = G.actors.camels, N = G.actors.npcs, caravan = G.actors.caravan;
  const companions = [];
  if (loaded.settings) Object.assign(G.save.settings, loaded.settings);
  G.ui.root.style.setProperty('--ts', G.save.settings.textScale || 1);
  G.ui.root.classList.toggle('ts-l', G.save.settings.textScale >= 1.25);
  G.quality.set(G.save.settings.quality);
  G.events.emit('settings:changed', G.save.settings);
  if (save.blocked) throw new Error('الحفظ يحتاج استعادة: توجد نسخة أحدث أو بيانات غير صالحة. بياناتك الأصلية محفوظة.');

  const models = [...new Set([...AZWAH_ASSETS, 'dhari', 'camel', 'misfer', 'mani', 'raider', 'sword'])];
  let fetched = 0;
  // Keep the existing decoder's bounded work queue and the existing audio recordings.
  let cursor = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (cursor < models.length) {
      await G.assets.loadModel(models[cursor++]);
      G.ui.loading.set(0.15 + (++fetched / models.length) * 0.65);
    }
  }));
  const failed = models.filter(id => !G.assets.model(id));
  if (failed.length) throw new Error('تعذّر تحميل بعض المجسمات: ' + failed.join(', '));
  await G.assets.loadGroup('common');
  const L = await G.world.level.load(AZWAH_LEVEL);
  G.scope = G.levelScope;
  region = createAzwahRegion(G, L);
  await C.heroes(['azwah-camel', 'caravan0']);
  camel = C.spawn('azwah-camel', { ...POIS.camel, yaw: 0, tint: 0xf3e4c7 });
  region.bindCamel(camel);
  region.applyCamp(state.upgrades);
  companions.push(N.spawn('azwah-misfer', 'misfer', { ...POIS.companion1, yaw: 0 }));
  companions.push(N.spawn('azwah-mani', 'mani', { ...POIS.companion2, yaw: 0 }));
  P.equip(null);
  G.sys.survival.set({ thirst: 100, sips: 0, drain: false });
  G.sys.survival.lockDrink(true);
  G.sys.firasa.setAllowed(false);
  G.ui.hud.show({ eye: false, water: false, strip: true });

  function worldSnapshot() {
    const copy = a => ({ x: +a.pos.x.toFixed(3), z: +a.pos.z.toFixed(3), yaw: +a.yaw.toFixed(4) });
    return { player: copy(P), camel: copy(camel), mounted: P.mode === 'mounted' };
  }
  // Menus, settings and lifecycle saves must never replace a mounted checkpoint
  // with the temporary on-foot pose halfway through a mount or other animation.
  function persist() { return !busy && save.save(state, worldSnapshot(), G.save.settings); }
  function notify(text, seconds = 4) { G.ui.hud.toast(text, seconds); }
  function fail(reason, text) { if (text) notify(text); return { ok: false, reason }; }
  function transact(action, world = worldSnapshot()) {
    const result = reduceAzwah(state, action);
    if (!result.ok) return result;
    // Explicit gameplay transactions (e.g. filling water) own their busy period
    // and may commit its completed result; background saves go through persist.
    if (!save.save(result.state, world, G.save.settings)) return fail('save-failed', G.t('az.failed'));
    state = result.state;
    region.applyCamp(state.upgrades);
    G.events.emit('azwah:changed', { phase: state.phase, action: action.type });
    refresh();
    return result;
  }
  const inCamp = () => distance(P.pos, POIS.camp) < 23;
  const together = point => !caravan.members.length || caravan.members.every(c => distance(c.pos, point) < 19);
  function needCaravan(point) {
    if (together(point)) return true;
    if (G.time.now - noteTime > 3) { noteTime = G.time.now; notify(G.t('az.wait')); }
    return false;
  }
  function assemble() {
    caravan.form({ lead: P, camels: 1, walkers: companions });
    caravan.follow(true);
  }
  function settleCamp() {
    caravan.halt(); caravan.clear();
    companions.forEach((n, i) => {
      const at = i ? POIS.companion2 : POIS.companion1;
      caught(n.goTo(at.x, at.z, { speed: 3, stop: 0.5 }));
    });
  }
  function goalPoint() {
    switch (state.phase) {
      case 'prepare': return state.water < 70 ? POIS.well : POIS.home;
      case 'outbound': case 'route': return POIS.fork;
      case 'escort': return state.active?.route === 'ridge' ? POIS.ridge : POIS.wadi;
      case 'ambush': return POIS.ambush;
      case 'delivery': return POIS.delivery;
      case 'return': return POIS.home;
      default: return state.water < 70 && state.completed.length < 3 ? POIS.well : POIS.home;
    }
  }
  function refresh() {
    G.story.text['az.goal'] = getAzwahGoal(state);
    G.sys.objectives.set('az.goal', { at: goalPoint(), mark: state.phase === 'ambush' ? 'never' : 'always', hints: [] });
    G.ui.root.dataset.azwahPhase = state.phase;
    G.ui.root.dataset.azwahCompleted = String(state.completed.length);
    if (state.phase !== appliedPhase) {
      appliedPhase = state.phase;
      if (state.phase !== 'ambush') caught(G.actors.cam.frame(goalPoint(), { duration: 0.7 }));
    }
    panel?.update();
  }

  async function beginFight() {
    if (busy || fight || state.phase !== 'ambush') return;
    const attemptId = state.active.attemptId;
    busy = true; caravan.halt();
    companions.forEach(n => n.stop());
    if (P.mode === 'mounted') await P.dismount();
    if (state.active?.attemptId !== attemptId) { busy = false; return; }
    P.equip('sword');
    const at = POIS.ambush, number = AZWAH_CONTRACTS.find(c => c.id === state.active.id).foes;
    // Walk clear of the duel and the west outcrop; leave a distant camp mount alone.
    if (distance(camel.pos, at) < 18) caught(camel.goTo(at.x - 9, at.z - 8, { speed: 2.8, stop: 0.8 }));
    G.actors.raiders.clear();
    const foes = [];
    for (let i = 0; i < number; i++) {
      const x = at.x + (i ? 2.4 : -1.4), z = at.z + 3.5;
      foes.push(G.actors.raiders.spawn('azwah-foe-' + i, {
        model: 'raider', weapon: 'sword', style: i ? 'feinter' : 'basic', poise: i ? 100 : 85,
        x, z, yaw: heading({ x, z }, P.pos),
      }));
    }
    fight = G.sys.combat.start({ id: 'azwah-contract-' + state.active.id, foes,
      weapon: 'sword', arena: { cx: at.x, cz: at.z, r: 14 }, tutorial: state.completed.length === 0, maxAttackers: 1 });
    G.ui.hud.prompt(G.input.device === 'touch' ? 'az.fight' : 'az.fight.kb');
    busy = false;
    const current = fight;
    const result = await current.done;
    if (fight !== current || state.active?.attemptId !== attemptId) return;
    fight = null;
    pendingResult = { type: result.result === 'won' ? 'WIN_FIGHT' : 'LOSE_FIGHT', attemptId };
    finishBattle();
  }
  function finishBattle() {
    if (!pendingResult) return { ok: true };
    const won = pendingResult.type === 'WIN_FIGHT';
    // Returning from defeat is one durable checkpoint, including the safe pose.
    const homeWorld = {
      player: { ...POIS.home, yaw: heading(POIS.home, POIS.well) },
      camel: { ...POIS.camel, yaw: 0 }, mounted: false,
    };
    const result = transact(pendingResult, won ? undefined : homeWorld);
    if (!result.ok) { panel.open('save-error'); return result; }
    pendingResult = null;
    G.ui.hud.prompt(null);
    P.equip(null);
    G.actors.raiders.clear();
    G.actors.cam.softLock(null);
    if (won) {
      panel.close();
      caravan.follow(true);
      notify('سلمت القافلة. كمّل للمورد وخذ زاد المضرب.');
    } else {
      P.spawn(POIS.home.x, POIS.home.z, heading(POIS.home, POIS.well));
      camel.stop();
      camel.place(POIS.camel.x, POIS.camel.z, 0);
      settleCamp(); G.actors.cam.snap();
      panel.open('result', result.receipt);
    }
    return result;
  }

  function act(type, data = {}) {
    if (type === 'close') return { ok: true };
    if (type === 'retry-save') return finishBattle();
    if (type === 'begin') { refresh(); G.ui.hud.prompt(G.input.device === 'touch' ? 'az.control' : 'az.control.kb'); return { ok: true }; }
    if (busy || fight) return fail('phase');
    if (type === 'start' || type === 'upgrade') {
      if (!inCamp()) return fail('away-from-camp', 'ارجع للمضرب عشان تجهّز وتبني.');
      const result = transact({ type: type === 'start' ? 'START_CONTRACT' : 'UPGRADE', id: data.id });
      if (result.ok && type === 'start') { assemble(); G.ui.hud.prompt(null); notify('ربعك والحمولة معك. اركب الناقة وقدّهم للمفترق.'); }
      if (result.ok && type === 'upgrade') notify(result.receipt.title + ' — ' + result.receipt.text, 5);
      return result;
    }
    if (type === 'route') {
      if (distance(P.pos, POIS.fork) > 10) return fail('phase');
      const result = transact({ type: 'CHOOSE_ROUTE', route: data.id });
      if (result.ok) { caravan.follow(true); notify(result.receipt.text, 4); }
      return result;
    }
    return fail('phase');
  }
  panel = createAzwahPanel(G, { getState: () => state, onAction: act });
  G.loop.add(panel, 97);
  const interact = G.sys.interact;
  async function fillWater() {
    if (busy || !inCamp() || P.mode !== 'foot' || !['prepare', 'camp'].includes(state.phase)) return;
    busy = true; P.setScripted(true);
    let result;
    try {
      P.actor.faceTo(POIS.well.x, POIS.well.z, 8);
      P.pose('kneel');
      await G.scope.sleep(0.5);
      G.audio.sfx('sfx_water_pour', { at: P.pos, volume: 0.7 });
      await G.scope.sleep(0.7);
      result = transact({ type: 'FILL_WATER' });
    } finally { P.pose(null); P.setScripted(false); busy = false; }
    if (result?.ok) {
      notify('القربة مليانة. افتح المضرب وجهّز القافلة.');
      G.ui.hud.prompt(null); panel.open('camp');
    }
  }
  const well = interact.add({ id: 'az-well', at: POIS.well, radius: 4.5, hold: 1.1, label: 'az.well', onUse() {
    caught(fillWater());
  } });
  const camp = interact.add({ id: 'az-camp', at: POIS.home, radius: 7, mountedOk: true, label: 'az.camp', onUse() {
    if (state.phase === 'return') {
      if (!needCaravan(POIS.home)) return;
      const result = transact({ type: 'CLAIM_DELIVERY', attemptId: state.active.attemptId });
      if (result.ok) { settleCamp(); panel.open('result', result.receipt); }
    } else panel.open('camp');
  } });
  const fork = interact.add({ id: 'az-fork', at: POIS.fork, radius: 6.5, hold: 0.7, mountedOk: true, label: 'az.fork', onUse() {
    if (state.phase === 'outbound') {
      if (!needCaravan(POIS.fork)) return;
      if (!transact({ type: 'REACH_FORK' }).ok) return;
    }
    if (state.phase === 'route') { caravan.halt(); notify(G.t('az.track')); panel.open('route'); }
  } });
  const route = interact.add({ id: 'az-path', at: () => state.active?.route === 'ridge' ? POIS.ridge : POIS.wadi,
    radius: 7, mountedOk: true, label: 'az.ridge', onUse() {
      if (state.phase !== 'escort' || !needCaravan(goalPoint())) return;
      const result = transact({ type: 'REACH_AMBUSH' });
      if (!result.ok) return;
      if (state.phase === 'ambush') caught(beginFight());
      else { notify('عرفت الدرب وجنّبت القافلة الكمين. المورد قدامك.'); caravan.follow(true); }
    } });
  const delivery = interact.add({ id: 'az-delivery', at: POIS.delivery, radius: 7, mountedOk: true, hold: 0.6, label: 'az.deliver', onUse() {
    if (state.phase !== 'delivery' || !needCaravan(POIS.delivery)) return;
    if (transact({ type: 'REACH_DELIVERY' }).ok) notify('استلمت الزاد. ارجع به للمضرب عشان تقدر تبني.');
  } });
  const mount = interact.add({ id: 'az-camel', at: () => camel.pos, radius: 3, mountedOk: true, label: 'az.mount', onUse() {
    if (busy || fight) return;
    busy = true;
    const operation = P.mode === 'mounted' ? P.dismount() : P.mount(camel);
    operation.then(() => { busy = false; persist(); }, error => { busy = false; console.warn('[azwah] mount', error); });
  } });

  const safelyPlaced = p => p && Number.isFinite(p.x) && Number.isFinite(p.z)
    && distance(p, AZWAH_LEVEL.bounds) < AZWAH_LEVEL.bounds.r - 3;
  if (journey(state)) {
    // Resume at the last landmark reached WITH the cargo. Rebuilding the caravan
    // beside an arbitrary saved player position would let a reload skip escorting it.
    const checkpoint = state.phase === 'outbound' ? POIS.home
      : ['route', 'escort'].includes(state.phase) ? POIS.fork
      : state.phase === 'return' ? POIS.delivery
      : state.phase === 'ambush' || state.active.route === 'wadi' ? POIS.ambush : POIS.ridge;
    const at = { x: checkpoint.x, z: checkpoint.z - (state.phase === 'ambush' ? 5 : 0) };
    const yaw = heading(at, goalPoint());
    P.teleport(at.x, at.z, yaw);
    camel.place(at.x + 4, at.z, yaw);
    companions.forEach((n, i) => n.place(at.x + (i ? 3 : -3), at.z - 5, yaw));
  } else {
    if (safelyPlaced(loaded.world?.camel)) camel.place(loaded.world.camel.x, loaded.world.camel.z, loaded.world.camel.yaw);
    if (safelyPlaced(loaded.world?.player)) P.teleport(loaded.world.player.x, loaded.world.player.z, loaded.world.player.yaw);
  }
  G.actors.cam.yaw = P.yaw;
  G.actors.cam.snap();
  const restoreMounted = loaded.world?.mounted && state.phase !== 'ambush' && safelyPlaced(loaded.world.camel);
  if (restoreMounted) busy = true;
  // Publish the playable scene before any sim-time await. If the tab is hidden
  // now, core opens Pause; its Resume button must not be behind the loading cover.
  G.ui.loading.set(1); G.ui.loading.show(false);
  refresh();
  function finishRestore() {
    if (journey(state)) assemble();
    busy = false;
    if (loaded.status === 'fresh') panel.open('intro');
    else if (state.phase === 'route') { caravan.halt(); panel.open('route'); }
    else if (state.phase === 'ambush') caught(beginFight());
    else notify(journey(state) ? 'رجعت عند آخر معلم وصلت له مع القافلة.' : 'رجعت عند آخر خطوة محفوظة.');
  }

  const diagnostics = document.createElement('output');
  diagnostics.id = 'azwah-status'; diagnostics.hidden = true;
  G.ui.root.appendChild(diagnostics);
  const api = {
    get state() { return state; }, get region() { return region; }, get panel() { return panel; }, get fight() { return fight; },
    save: persist,
    update(dt) {
      if (G.state.mode !== 'play' || G.time.scale === 0) return;
      const campOn = ['prepare', 'camp', 'return'].includes(state.phase);
      const forkOn = state.phase === 'outbound' || state.phase === 'route';
      const routeOn = state.phase === 'escort', deliveryOn = state.phase === 'delivery';
      // Only a usable mounted interaction takes precedence over dismounting.
      // The well requires feet on the ground, so it must never hide «انزل».
      const mountedAction = campOn && distance(P.pos, POIS.home) < 8.1
        || forkOn && distance(P.pos, POIS.fork) < 7.6
        || routeOn && distance(P.pos, goalPoint()) < 8.1
        || deliveryOn && distance(P.pos, POIS.delivery) < 8.1;
      well.setEnabled(['prepare', 'camp'].includes(state.phase) && state.water < 100 && P.mode !== 'mounted');
      camp.setEnabled(campOn);
      camp.setLabel(state.phase === 'return' ? 'az.claim' : 'az.camp');
      fork.setEnabled(forkOn);
      route.setEnabled(routeOn);
      route.setLabel(state.active?.route === 'ridge' ? 'az.ridge' : 'az.wadi');
      delivery.setEnabled(deliveryOn);
      mount.setEnabled(!busy && !fight && !pendingResult && !(P.mode === 'mounted' && mountedAction));
      const mounted = P.mode === 'mounted';
      if (mounted !== mountedLabel) { mountedLabel = mounted; mount.setLabel(mounted ? 'az.dismount' : 'az.mount'); }
      if (pendingResult && G.input.pressed('interact')) finishBattle();
      if (G.time.now > 12 && !fight) G.ui.hud.prompt(null);
      autosave += dt;
      if (autosave >= 8 && !busy && !panel.isOpen) { autosave = 0; persist(); }
      if ((G.time.frame & 15) === 0) {
        diagnostics.textContent = JSON.stringify({ phase: state.phase, completed: state.completed, upgrades: state.upgrades,
          player: { x: +P.pos.x.toFixed(1), z: +P.pos.z.toFixed(1), yaw: +P.yaw.toFixed(2), mode: P.mode },
          frame: G.time.frame, time: +G.time.now.toFixed(2), dt: +dt.toFixed(3), cameraYaw: +G.actors.cam.yaw.toFixed(2),
          workMs: +G.loop.workMs.toFixed(2), move: { x: G.input.move.x, y: G.input.move.y },
          caravan: caravan.members.map(c => ({ x: +c.pos.x.toFixed(1), z: +c.pos.z.toFixed(1) })),
          interaction: interact.current?.id || null, calls: G.renderer.info.render.calls,
          triangles: G.renderer.info.render.triangles, saveFailed: save.failing, fight: fight?.state || null });
      }
    },
  };
  G.sys.azwah = api;
  G.loop.add(api, 12);
  const priorCommit = G.save.commit;
  G.save.commit = () => persist();
  G.events.on('settings:changed', () => { if (region) persist(); });
  G.events.on('state:mode', ({ mode }) => { if (mode === 'title' && persist()) location.href = './'; });
  window.addEventListener('pagehide', () => { if (!busy) persist(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !busy) persist(); });
  G.levelScope.onEnd(() => { panel.dispose(); region.dispose(); G.save.commit = priorCommit; });
  G.setMode('play');
  if (restoreMounted) {
    const restoreScope = G.levelScope;
    // Preserve the normal walk/kneel/climb/rise, without making boot depend on
    // rAF cadence. Route panels wait until she has risen, so they cannot pause it.
    caught(P.mount(camel).then(() => {
      if (restoreScope.closed) return;
      finishRestore();
      persist();
    }, error => {
      busy = false;
      if (restoreScope.closed || error?.name === 'BeatAbort') return;
      finishRestore();
      throw error;
    }));
  } else finishRestore();
  if (loaded.status === 'recovered') notify('استعدنا تقدّمك من نسخة الحفظ الاحتياطية.');
  return api;
}
