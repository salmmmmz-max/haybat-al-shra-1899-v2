/** The survival entry's compact supplies HUD and camp board. The story never imports it. */
import './azwah-panel.css';
import { h, icon, onPress, enablePanelScroll, texter } from './dom.js';
import { ICONS } from './art.js';
import { AZWAH_UPGRADES, AZWAH_CONTRACTS, getAzwahGoal } from '../systems/azwah-state.js';

const LOCK = 'azwah-panel';
const NUMBER = n => String(Math.round(Number(n) || 0)).replace(/[0-9]/g, c => '٠١٢٣٤٥٦٧٨٩'[c]);
const RESOURCES = [ ['water', 'الماء'], ['supplies', 'المؤن'], ['cloth', 'النسيج'], ['leather', 'الجلد'] ];
const ERRORS = {
  'water-needed': 'عبّ قِربتك من البير قبل الطلعة.', 'resources-needed': 'مؤنك ما تكفي هالتطوير للحين.',
  'already-built': 'هالتطوير مبني عندك.', 'all-complete': 'وصلت القوافل الثلاث؛ تقدر تكمّل تجهيز المضرب.',
  'away-from-camp': 'ارجع للمضرب عشان تجهّز وتبني.', 'journey-active': 'كمّل عقدك الحالي أول.',
  'save-failed': 'تعذّر حفظ التقدّم. حاول مرة ثانية.', 'phase': 'كمّل هدفك الحالي أول.',
};
const SVG = body => `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const MARKS = {
  water: SVG('<path d="M12 3C10 7 5 11 5 15a7 7 0 0 0 14 0c0-4-5-8-7-12Z"/><path d="M8 15a4 4 0 0 0 4 4"/>'),
  supplies: SVG('<path d="m8 3 4 1 4-1-1 5c3 3 5 6 5 9 0 4-16 4-16 0 0-3 2-6 5-9L8 3Z"/><path d="M8 8h8M9 15h6"/>'),
  cloth: SVG('<path d="M6 4h13v15H6a3 3 0 0 1 0-6h13M6 4a3 3 0 0 0 0 6h10M6 4v9M9 7h7M10 16h6"/>'),
  leather: SVG('<path d="m8 3 4 2 4-2 4 4-3 4 3 6-4 4-4-2-4 2-4-4 3-6-3-4 4-4Z"/><path d="M12 8v8"/>'),
};

function button(parent, label, action, cls = 'azwah-button') {
  const node = h('button', cls, parent, label);
  node.type = 'button';
  onPress(node, () => { if (!node.disabled) action(); });
  return node;
}

function visible(el, on) { el.hidden = !on; }
function resourceRow(parent, cls) {
  const row = h('div', cls, parent), cells = [];
  for (const [id, label] of RESOURCES) {
    const cell = h('span', 'azwah-resource azwah-resource-' + id, row);
    icon(MARKS[id], '', cell);
    const value = h('b', '', cell, '٠');
    h('span', 'azwah-resource-name', cell, label);
    cells.push({ id, label, cell, set: texter(value), value: NaN });
  }
  return { row, cells };
}

/**
 * getState returns the reducer state (immutable after each action).
 * onAction(type, payload) owns validation and persistence; no UI action grants resources.
 * 'begin'/'start'/'route'/'retry-save' close before dispatch; 'upgrade' keeps the board open.
 * open('result', receipt) optionally shows a delivery receipt above the camp board.
 * open('save-error') holds the earned fight result until the explicit retry succeeds.
 */
export function createAzwahPanel(G, { getState, onAction }) {
  const root = G.ui.root;
  root.classList.add('azwah-on');
  let opened = false, disposed = false, mode = 'camp', previousScale = 1, restoreFocus = null;
  let lastState = null, receipt = null, lastHudVisible = null, lastChipVisible = null;
  let externalPause = false, changingPause = false;
  const removers = [];

  const chip = button(root, '', () => api.open('camp'), 'azwah-open');
  icon(ICONS.camp, '', chip); h('span', '', chip, 'المضرب');
  chip.setAttribute('aria-label', 'افتح لوحة المضرب والمؤن');
  const hud = resourceRow(root, 'azwah-supplies');

  const layer = h('div', 'azwah-layer', root);
  layer.hidden = true; layer.dir = 'rtl';
  layer.setAttribute('role', 'dialog'); layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-labelledby', 'azwah-heading');
  const sheet = h('section', 'azwah-sheet', layer);
  h('div', 'sadu thin', sheet);
  const header = h('header', 'azwah-header', sheet);
  const headingCopy = h('div', 'azwah-header-copy', header);
  const eyebrow = h('span', 'azwah-eyebrow', headingCopy, 'هيبة الصحراء');
  const heading = h('h2', '', headingCopy, 'مضربك وعزوتك'); heading.id = 'azwah-heading';
  const closeButton = button(header, 'إغلاق', () => leave(), 'azwah-close');
  closeButton.setAttribute('aria-label', 'إغلاق لوحة المضرب والعودة للعب');

  const body = h('div', 'azwah-body', sheet);
  enablePanelScroll(G.stage, body);
  const intro = h('section', 'azwah-intro', body);
  h('p', 'azwah-lead', intro, 'قربة تعبيها، وقافلة توصلها، ومضرب يكبر برجعتك.');
  const steps = h('div', 'azwah-intro-steps', intro);
  for (const [mark, title, text] of [
    ['water', 'تجهّز', 'امشِ للبير وعبّ قِربتك.'],
    ['supplies', 'اختر دربك', 'رافق القافلة؛ الدرب القصير فيه مواجهة، والطويل يستهلك ماء أكثر.'],
    ['cloth', 'ابنِ عزوتك', 'ارجع بالحمولة واصرف أجرتك على تطوير تشوفه في المضرب.'],
  ]) {
    const step = h('div', 'azwah-intro-step', steps);
    icon(MARKS[mark], '', step);
    const copy = h('div', '', step); h('strong', '', copy, title); h('p', '', copy, text);
  }
  h('p', 'azwah-help', intro, 'حرّك العصا للمشي، واسحب يمين الشاشة للنظر. زر التفاعل يتغيّر حسب اللي قدّامك.');

  const saveError = h('section', 'azwah-save-error', body);
  h('p', 'azwah-lead', saveError, 'نتيجة المناوشة باقية في هالمشهد، لكن ما انحفظت للحين.');
  h('p', 'azwah-help', saveError, 'اضغط «حاول الحفظ» عشان تثبّت النتيجة وتكمّل رحلتك.');

  const camp = h('section', 'azwah-camp', body);
  const recap = h('div', 'azwah-receipt', camp);
  const recapTitle = h('strong', '', recap), recapText = h('p', '', recap);
  recap.setAttribute('role', 'status');
  const progression = h('div', 'azwah-progression', camp);
  const rank = h('strong', '', progression), standing = h('span', '', progression);
  const stores = resourceRow(camp, 'azwah-inventory');
  const task = h('div', 'azwah-task', camp);
  const taskCopy = h('div', 'azwah-task-copy', task);
  const taskTitle = h('strong', '', taskCopy), taskText = h('p', '', taskCopy);
  const taskReward = h('span', 'azwah-task-reward', taskCopy);
  const depart = button(task, 'جهّز القافلة', () => dispatch('start', { id: nextContract()?.id }), 'azwah-button azwah-primary');
  const taskHint = h('p', 'azwah-help', camp);
  h('h3', 'azwah-section-title', camp, 'وش تبي تطوّر؟');
  const upgradeGrid = h('div', 'azwah-upgrades', camp), upgrades = [];
  for (const definition of AZWAH_UPGRADES) {
    const card = h('article', 'azwah-upgrade', upgradeGrid);
    const top = h('div', 'azwah-upgrade-heading', card);
    icon(definition.id === 'shelter' ? ICONS.camp : MARKS[definition.id === 'stores' ? 'supplies' : 'leather'], '', top);
    h('h4', '', top, definition.title);
    const badge = h('span', 'azwah-upgrade-badge', top);
    h('p', '', card, definition.description);
    h('p', 'azwah-upgrade-benefit', card, definition.benefit);
    const cost = h('p', 'azwah-cost', card);
    const buy = button(card, 'ابنِ', () => dispatch('upgrade', { id: definition.id }, false));
    buy.dataset.upgrade = definition.id;
    upgrades.push({ definition, card, badge, cost, buy });
  }
  const finished = h('p', 'azwah-finished', camp);

  const routes = h('section', 'azwah-routes', body);
  h('p', 'azwah-lead', routes, 'الأثر داخل الوادي حديث. تختصر الطريق وتواجه، أو تلفّ مع الحيد وتحفظ الحمولة؟');
  const routeGrid = h('div', 'azwah-route-grid', routes);
  const routeCards = [];
  for (const [id, title, detail, cost] of [
    ['wadi', 'درب الوادي', 'أقصر، لكن قطّاع الدرب ينتظرون القافلة. جهّز سيفك.', 'يستهلك ١٠ من الماء'],
    ['ridge', 'درب الحيد', 'أطول وأهدأ. تمشي حول الكمين وتحافظ على الحمولة.', 'يستهلك ٢٥ من الماء'],
  ]) {
    const card = h('article', 'azwah-route', routeGrid);
    h('h3', '', card, title); h('p', '', card, detail);
    const costLine = h('strong', 'azwah-route-cost', card, cost);
    const choose = button(card, id === 'wadi' ? 'أدخل الوادي' : 'آخذ الحيد', () => dispatch('route', { id }), 'azwah-button azwah-primary');
    choose.dataset.route = id;
    routeCards.push({ id, costLine, choose });
  }
  const error = h('p', 'azwah-error', body); error.setAttribute('role', 'alert'); error.hidden = true;

  const footer = h('footer', 'azwah-footer', sheet);
  const footerNote = h('span', '', footer, 'تقدّمك ينحفظ على هذا المتصفح.');
  const footerAction = button(footer, 'رجوع للعب', () => mode === 'intro' ? dispatch('begin') : mode === 'save-error' ? dispatch('retry-save') : leave(), 'azwah-button');
  h('div', 'sadu thin', sheet);

  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) layer.addEventListener(type, e => e.stopPropagation());
  const onKey = e => {
    if (!opened) return;
    if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); e.stopPropagation(); leave(); return; }
    if (e.key !== 'Tab') return;
    // Modal focus stays inside it; hidden modes and disabled choices are skipped.
    const buttons = Array.from(sheet.querySelectorAll('button')).filter(b => !b.disabled && b.getClientRects().length);
    if (!buttons.length) return;
    const at = buttons.indexOf(document.activeElement);
    if ((e.shiftKey && at <= 0) || (!e.shiftKey && (at < 0 || at === buttons.length - 1))) {
      e.preventDefault(); buttons[e.shiftKey ? buttons.length - 1 : 0].focus({ preventScroll: true });
    }
  };
  layer.addEventListener('keydown', onKey);
  removers.push(G.events.on('pause', ({ paused }) => { if (opened && !changingPause) externalPause = !!paused; }));
  removers.push(G.events.on('state:mode', ({ mode: next }) => { if (next === 'title' || next === 'loading' || next === 'end') api.close(); }));

  function nextContract(state = getState()) { return AZWAH_CONTRACTS.find(c => !state.completed.includes(c.id)); }
  function leave() {
    if (mode === 'save-error') return;
    if (mode === 'intro') dispatch('begin'); else { api.close(); onAction?.('close'); }
  }
  function dispatch(type, payload, close = true) {
    const previousMode = mode;
    if (close) api.close();
    const response = onAction?.(type, payload);
    if (response === false || response?.ok === false) {
      if (close) api.open(previousMode);
      error.textContent = ERRORS[response?.reason] || 'ما تمّ الطلب. راجع المؤن ومكانك وحاول مرة ثانية.';
      error.hidden = false;
    } else {
      error.hidden = true;
      if (type === 'upgrade' && response?.receipt) receipt = response.receipt;
    }
    refresh(getState());
  }
  function updateResources(rows, state) {
    for (const row of rows) if (row.value !== state[row.id]) {
      row.value = state[row.id];
      const number = NUMBER(row.value);
      row.set(number + (row.id === 'water' ? '٪' : ''));
      row.cell.setAttribute('aria-label', row.label + ': ' + number + (row.id === 'water' ? ' بالمئة' : ''));
      row.cell.title = row.label;
      if (row.id === 'water') row.cell.classList.toggle('low', row.value < 30);
    }
  }
  function refresh(state) {
    if (!state) return;
    lastState = state;
    updateResources(hud.cells, state); updateResources(stores.cells, state);
    if (!opened) return;
    const isIntro = mode === 'intro', isRoute = mode === 'route', isSaveError = mode === 'save-error';
    visible(intro, isIntro); visible(routes, isRoute); visible(saveError, isSaveError); visible(camp, !isIntro && !isRoute && !isSaveError);
    heading.textContent = isSaveError ? 'تعذّر حفظ نتيجة المناوشة' : isIntro ? 'من قربة إلى عزوة' : isRoute ? 'أي درب تختار؟' : 'مضربك وعزوتك';
    eyebrow.textContent = isRoute ? 'قرار القافلة' : 'هيبة الصحراء';
    footerAction.textContent = isSaveError ? 'حاول الحفظ' : isIntro ? 'ابدأ الرحلة' : isRoute ? 'أرجع أشوف الدرب' : 'رجوع للعب';
    footerAction.classList.toggle('azwah-primary', isIntro || isSaveError);
    visible(closeButton, !isSaveError);
    closeButton.textContent = isIntro ? 'ابدأ' : 'إغلاق';
    closeButton.setAttribute('aria-label', isIntro ? 'ابدأ الرحلة' : 'إغلاق لوحة المضرب والعودة للعب');
    footerNote.textContent = isSaveError ? 'الرحلة متوقفة لين ينحفظ حقّك.' : isIntro ? 'بقاء · قافلة · بناء' : isRoute ? 'قرارك يغيّر الماء والمواجهة.' : 'تقدّمك ينحفظ على هذا المتصفح.';
    layer.dataset.mode = mode;
    if (isSaveError) return;
    if (isRoute) {
      for (const card of routeCards) {
        const cost = card.id === 'ridge' ? (state.upgrades.saddlebags ? 15 : 25) : (state.upgrades.saddlebags ? 5 : 10);
        card.costLine.textContent = 'يستهلك ' + NUMBER(cost) + ' من الماء' + (state.upgrades.saddlebags ? ' · خرجك خفّف الصرف' : '');
        card.choose.disabled = state.phase !== 'route' || state.water < cost;
      }
      return;
    }
    if (isIntro) return;
    const count = state.completed.length, upgradeCount = state.upgrades.stores + state.upgrades.saddlebags + state.upgrades.shelter;
    rank.textContent = count >= 3 ? 'الهيبة' : count >= 1 ? 'العزوة' : 'البقاء';
    standing.textContent = 'الثقة ' + NUMBER(state.trust) + ' · القوة ' + NUMBER(state.strength) + ' · قوافل وصلت ' + NUMBER(count) + ' من ٣';
    visible(recap, !!receipt);
    if (receipt) { recapTitle.textContent = receipt.title || 'رجعت بخير'; recapText.textContent = receipt.text || ''; }
    const next = nextContract(state), active = state.active && AZWAH_CONTRACTS.find(c => c.id === state.active.id);
    taskTitle.textContent = active ? active.title : next ? next.title : 'وفّيت بعهودك';
    const goal = getAzwahGoal(state);
    taskText.textContent = active ? (typeof goal === 'string' ? goal : goal?.text || '') : next ? next.description : 'وصلت القوافل الثلاث. المؤن اللي جبتها تكمّل بها بناء مضربك.';
    taskReward.textContent = next && !active ? 'الأجرة: ' + NUMBER(next.reward.supplies) + ' مؤن · ' + NUMBER(next.reward.cloth) + ' نسيج · ' + NUMBER(next.reward.leather) + ' جلد' : active ? 'الحمولة: ' + NUMBER(state.active.cargo) + '٪' : '';
    depart.hidden = !next || !!active;
    depart.disabled = !['prepare', 'camp'].includes(state.phase) || state.water < 70;
    depart.textContent = state.water < 70 ? 'عبّ القربة أول' : 'جهّز القافلة';
    taskHint.textContent = active ? 'كمّل طلعتك وارجع للمضرب بالأجرة.' : next ? (state.water < 70 ? 'اقترب من البير واضغط «عبّ القربة»؛ تحتاج ٧٠٪ ماء للطلعة.' : 'انطلق من المضرب؛ رفاقك والقافلة يلحقونك.') : 'تقدر تتجوّل وتشوف التغييرات اللي بنيتها.';
    for (const { definition: def, card, badge, cost, buy } of upgrades) {
      const owned = state.upgrades[def.id] > 0;
      const affordable = Object.entries(def.cost).every(([key, value]) => state[key] >= value);
      const inCamp = ['prepare', 'camp'].includes(state.phase) && !state.active;
      card.classList.toggle('owned', owned); badge.textContent = owned ? 'مبني' : '';
      cost.textContent = owned ? 'صار من مضربك' : Object.entries(def.cost).filter(([, value]) => value > 0).map(([key, value]) => NUMBER(value) + ' ' + (RESOURCES.find(r => r[0] === key)?.[1] || key)).join(' · ');
      buy.disabled = owned || !affordable || !inCamp;
      buy.textContent = owned ? 'تمّ البناء' : !inCamp ? 'عند رجعتك' : !affordable ? 'تحتاج مؤن' : 'ابنِ';
    }
    finished.textContent = count >= 3 && upgradeCount >= 3 ? 'من بيت شعر صغير إلى مضرب له زاد وعزوة. اكتملت رحلتك الأولى.' : 'كل تطوير يظهر قدّامك في المضرب ويخدم الطلعة الجاية.';
  }

  const api = {
    runWhenPaused: true,
    get isOpen() { return opened; },
    open(nextMode = 'camp', nextReceipt = null) {
      if (disposed) return false;
      if (opened && mode === 'save-error' && nextMode !== 'save-error' && nextMode !== 'result') return false;
      if (!opened && (G.ui.menus.open || G.state.mode === 'loading')) return false;
      if (!opened) {
        previousScale = G.time.scale; externalPause = previousScale === 0;
        restoreFocus = document.activeElement;
        G.input.lock(LOCK); G.input.setMove(0, 0);
        changingPause = true; G.setPaused(true); changingPause = false;
        opened = true;
      }
      mode = ['intro', 'route', 'result', 'save-error'].includes(nextMode) ? nextMode : 'camp';
      receipt = nextReceipt || (mode === 'result' ? receipt : null);
      visible(layer, true); error.hidden = true; body.scrollTop = 0;
      refresh(getState()); api.update();
      (mode === 'intro' || mode === 'save-error' ? footerAction : closeButton).focus({ preventScroll: true });
      return true;
    },
    close() {
      if (!opened) return false;
      opened = false; visible(layer, false); G.input.unlock(LOCK);
      // Never undo a pause owned by the game menu, tab visibility, or another system.
      if (previousScale > 0 && !externalPause && !G.ui.menus.open && !document.hidden && G.time.scale === 0) {
        changingPause = true; G.setPaused(false); G.time.scale = previousScale; changingPause = false;
      }
      if (restoreFocus?.isConnected && G.time.scale > 0) restoreFocus.focus?.({ preventScroll: true });
      api.update();
      return true;
    },
    update() {
      if (disposed) return;
      const showHud = !opened && G.state.mode === 'play' && !G.ui.menus.open;
      const showChip = showHud && !G.sys.combat?.active;
      if (showHud !== lastHudVisible) { visible(hud.row, showHud); lastHudVisible = showHud; }
      if (showChip !== lastChipVisible) { visible(chip, showChip); lastChipVisible = showChip; }
      chip.disabled = G.time.scale === 0 || !!G.sys.combat?.active;
      const state = getState(); if (state !== lastState) refresh(state);
    },
    dispose() {
      if (disposed) return;
      api.close(); disposed = true;
      for (const remove of removers) remove();
      root.classList.remove('azwah-on'); chip.remove(); hud.row.remove(); layer.remove();
    },
  };
  api.update();
  return api;
}
