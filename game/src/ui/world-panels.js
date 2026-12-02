/** World-only creator and activity board. The solo story never imports this view. */
import './world-panels.css';
import { enablePanelScroll } from './dom.js';
import { GUEST_NAMES } from '../systems/world-progress.js';
import { applyGuestLook, guestArtUrl } from '../actors/guest-look.js';
export { applyGuestLook, prepareGuest } from '../actors/guest-look.js';

const LOOKS = ['رمل', 'صخر', 'سمر'];
const SKILLS = [
  ['firasa', 'الفراسة', 'قراءة جرّة الوضحا'],
  ['combat', 'القتال', 'طرد الذيب عن الوضحا'],
  ['riding', 'الفروسية', 'تهدئة الوضحا وركوبها'],
];
const TASKS = {
  lookout: ['زيارة مرقب المضرب', 'الرجم فوق الطعس جنوب غربي المضرب. تتمّ الزيارة إذا وصلته.'],
  stray: ['الشارد', 'تتبّع الجرّة وهدّئ الشارد. ينحفظ وقتك وعدد أخطائك.'],
  sleep: ['المبيت عند النار', 'بالنوم يبدأ يوم جديد وتتجدد أعمال المضرب.'],
};
const arabicNumber = n => String(n).replace(/[0-9]/g, ch => '٠١٢٣٤٥٦٧٨٩'[ch]);
const active = new WeakMap();

function element(tag, cls, parent, label) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (label != null) node.textContent = label;
  parent.appendChild(node);
  return node;
}

function button(parent, label, action, cls = 'opt') {
  const b = element('button', cls, parent, label);
  b.type = 'button';
  b.addEventListener('click', e => { e.stopPropagation(); action(); });
  // The game's keyboard binding suppresses native Space/Enter activation on window.
  b.addEventListener('keydown', e => {
    if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') {
      e.stopPropagation(); e.preventDefault(); if (!e.repeat) action();
    }
  });
  return b;
}

function panel(G, id, title) {
  const restore = document.activeElement;
  const layer = element('div', 'menu on dim w-sheet', G.ui.root);
  layer.dataset.id = id;
  layer.setAttribute('role', 'dialog'); layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-label', title); layer.dir = 'rtl';
  for (const type of ['pointerdown','pointerup','pointercancel','click']) {
    layer.addEventListener(type, e => e.stopPropagation());
  }
  const card = element('div', 'panel', layer);
  element('div', 'sadu t', card);
  element('h2', '', card, title);
  const body = element('div', 'body', card);
  enablePanelScroll(G.stage, body);
  const footer = element('div', 'w-actions', card);
  element('div', 'sadu b', card);
  G.input.lock(id);
  const view = { layer, body, footer, close() {
    if (!layer.isConnected) return;
    G.input.unlock(id); layer.remove();
    if (active.get(G) === view) active.delete(G);
    if (restore?.isConnected && G.time.scale !== 0 && !G.ui.menus.open) restore.focus?.({ preventScroll: true });
  } };
  active.set(G, view);
  return view;
}

function optionGroup(view, label, values, selected, select, portraits = false) {
  const box = element('fieldset', 'w-options' + (portraits ? ' w-looks' : ''), view.body);
  element('legend', '', box, label);
  const row = element('div', 'w-picker', box);
  const buttons = values.map((value, i) => {
    const b = button(row, '', () => {
      select(i);
      buttons.forEach((other, n) => other.setAttribute('aria-pressed', String(n === i)));
    }, 'w-option');
    b.dataset.value = String(i); b.setAttribute('aria-pressed', String(i === selected));
    if (portraits) {
      const picture = element('span', 'w-portrait', b);
      picture.setAttribute('aria-hidden', 'true'); picture.style.backgroundPositionX = [100,50,0][i] + '%';
      picture.style.backgroundImage = 'url("' + guestArtUrl('looks') + '")';
    }
    element('span', '', b, value);
    return b;
  });
}

export function chooseGuest(G, d) {
  if (active.has(G)) return Promise.resolve(null);
  const saved = G.sys.world.data.character;
  let name = GUEST_NAMES.includes(saved.name) ? saved.name : GUEST_NAMES[0];
  let preset = LOOKS[saved.preset] ? saved.preset : 0;
  const view = panel(G, 'w-creator', 'وش نسمّيك؟');
  optionGroup(view, 'الاسم', GUEST_NAMES, GUEST_NAMES.indexOf(name), index => { name = GUEST_NAMES[index]; });
  optionGroup(view, 'المظهر', LOOKS, preset, index => { preset = index; applyGuestLook(G, { preset }); }, true);
  return new Promise(resolve => {
    let open = true;
    const onPause = G.events.on('pause', ({paused}) => view.layer.classList.toggle('hidden', paused));
    const finish = value => {
      if (!open) return;
      open = false; onPause(); view.close();
      if (!value) applyGuestLook(G, saved);
      resolve(value);
    };
    const go = button(view.footer, 'تم', () => finish({ name, preset }), 'opt primary');
    if (G.input.device === 'keyboard') go.focus({ preventScroll: true });
    d.onEnd(() => finish(null));
  });
}

function listHeading(parent, label) { element('h3', 'w-heading', parent, label); }
function performanceText(last) {
  const t = Math.floor(last.elapsed);
  const time = arabicNumber(Math.floor(t / 60)) + ' د و' + arabicNumber(t % 60) + ' ث';
  return 'الوقت ' + time + ' · الأخطاء ' + arabicNumber(last.errors);
}

export function openProgress(G, W, atFuhaid = false) {
  const p = W.progress;
  if (active.has(G) || !['free', 'legacy'].includes(p.stage) || G.time.scale === 0 || G.state.mode === 'title') return;
  const title = W.data.character.name ? W.data.character.name + ' · يومي في المضرب' : 'يومي في المضرب';
  const view = panel(G, 'w-progress', title);
  const removers = [];
  const close = () => { for (const off of removers) off(); view.close(); };
  removers.push(G.events.on('pause', ({paused}) => { if (paused) close(); }));
  removers.push(G.events.on('state:mode', ({mode}) => { if (mode === 'title' || mode === 'loading') close(); }));
  removers.push(G.events.on('beat:end', close));
  let nearbyAction;
  if (p.stage === 'legacy') {
    element('p', '', view.body, 'يومك ومكانك محفوظين. تقدر ترجع لليلة وصولك عند نار مانع.');
    button(view.body, 'بدء «ضيف الليل»', () => { close(); W.beginGuestOpening(); }, 'opt primary');
  } else {
    const standing = element('div', 'w-standing', view.body);
    if (p.standing >= 1) element('strong', '', standing, 'ربع مانع: ضيف');
    element('span', '', standing, 'الهدف البعيد · خويّ من ربع مانع');
    listHeading(view.body, 'المهارات');
    const skills = element('ul', 'w-skills', view.body);
    for (const [id, label, from] of SKILLS) {
      const li = element('li', '', skills);
      element('strong', '', li, label + (p.skills[id] === 1 ? ' ↑' : ''));
      if (p.skills[id] === 1) element('small', '', li, from);
    }
    listHeading(view.body, 'مهام اليوم ' + arabicNumber(p.day));
    const tasks = element('ul', 'w-tasks', view.body);
    for (const task of p.tasks) {
      if (!TASKS[task.id]) continue;
      const li = element('li', '', tasks);
      const [label, detail] = TASKS[task.id];
      element('strong', '', li, label + (task.done ? ' · تمّت' : ''));
      element('span', '', li, detail);
      if (!task.done && (task.id === 'lookout' || task.id === 'sleep')) {
        const label = p.guide === task.id ? 'أوقف الدلالة' : task.id === 'lookout' ? 'دلّني على المرقب' : 'دلّني على نار المضرب';
        const error = element('span', '', li); error.hidden = true;
        button(li, label, () => {
          if (W.guideTask(task.id)) close();
          else { error.hidden = false; error.textContent = G.t('w.saveFailed'); }
        });
      }
    }
    const stray = element('div', 'w-activity', view.body);
    if (p.stray.active?.deferred) {
      element('strong', '', stray, 'محاولتك المؤجّلة');
      element('span', '', stray, performanceText(p.stray.active));
    } else if (p.stray.last) {
      element('strong', '', stray, 'آخر محاولة للشارد');
      element('span', '', stray, G.t('w.stray.record'));
      element('span', '', stray, performanceText(p.stray.last));
    } else element('span', '', stray, G.t('w.stray.request'));
    const label = p.stray.active ? 'إكمال الشارد' : p.stray.last ? 'أثر جديد للشارد' : 'تتبّع الشارد';
    const error = element('span', '', stray); error.hidden = true;
    nearbyAction = button(stray, label, () => {
      if (W.startStray()) close();
      else { error.hidden = false; error.textContent = G.t('w.saveFailed'); }
    }, 'opt primary');
  }
  const back = button(view.footer, 'رجوع للمضرب', close);
  if (atFuhaid) view.body.scrollTop = view.body.scrollHeight;
  if (G.input.device === 'keyboard') (atFuhaid && nearbyAction || back).focus({ preventScroll: true });
}

export function installProgressButton(G, W) {
  const chip = button(G.ui.root, 'يومي في المضرب', () => openProgress(G, W), 'w-board-open hidden');
  chip.addEventListener('pointerdown', e => e.stopPropagation());
  chip.dataset.id = 'w-board-open';
  const refresh = () => {
    const inCamp = G.state.beat === 'w_free' && G.state.mode === 'play' && G.time.scale !== 0;
    chip.classList.toggle('hidden', !inCamp || !['legacy','free'].includes(W.progress.stage));
  };
  G.events.on('state:mode', refresh); G.events.on('beat:start', refresh); G.events.on('pause', refresh);
  G.events.on('beat:end', () => chip.classList.add('hidden'));
  refresh();
}
