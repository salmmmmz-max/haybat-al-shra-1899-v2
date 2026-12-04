/** World-only creator and activity board. The solo story never imports this view. */
import './world-panels.css';
import { enablePanelScroll } from './dom.js';
import { GUEST_NAMES } from '../systems/world-progress.js';
import { CAMP_IDS, campStatus } from '../systems/camp-progress.js';
import { guestStatus } from '../systems/guest-nights.js';
import { applyGuestLook, guestArtUrl } from '../actors/guest-look.js';
export { applyGuestLook, prepareGuest } from '../actors/guest-look.js';

const LOOKS = ['رمل', 'صخر', 'سمر'];
const SKILLS = [
  ['firasa', 'الفراسة', 'stray'],
  ['combat', 'القتال', 'guard'],
  ['riding', 'الفروسية', 'ride'],
];
const TASKS = {
  lookout: ['زيارة مرقب المضرب', 'الرجم فوق الطعس جنوب غربي المضرب. تتمّ الزيارة إذا وصلته.'],
  sleep: ['المبيت عند النار', 'بالنوم يبدأ يوم جديد وتتجدد أعمال المضرب.'],
};
const ACTIVITIES = {
  stray: { name: 'الشارد', host: 'فهيد', detail: 'اقرأ الجرّة، ميّز الأثر الصحيح، وردّ الشارد للمراح.', reward: 'ترتفع فراستك وينفتح لك أثر أصعب.' },
  ride: { name: 'درب الراحلة', host: 'مسفر', detail: 'اركب ومرّ بالمعالم بالترتيب. اضبط سرعتك قبل المنعطف.', reward: 'تصير الراحلة لك، وعلى رحلها علامة سدو تميّزها.' },
  guard: { name: 'حراسة المراح', host: 'فهيد', detail: 'راقب الذيب واحمِ المراح. انتبه لهجمته وردّها في وقتها.', reward: 'تكسب ثقة أهل المضرب، ومكانًا لك في مجلس مانع.' },
  shoot: { name: 'رمية مسفر', host: 'مسفر', detail: 'ثبّت البندق، صِب الأهداف، ولقّم بين الرميات. الطلقة الفايتة محسوبة.', reward: 'تختبر رميتك، وينفتح لك تحدّي أدق إذا أنجزت الأساسي.' },
  race: { name: 'سباق ضاري', host: 'ضاري', detail: 'سابق ضاري على الناقة بين الأعلام. مرّ بها بالترتيب واسبقه للنهاية.', reward: 'الفوز يُسجّل لك إنجازًا ويفتح السباق الأصعب.' },
  stars: { name: 'نجم الدليل', host: 'مانع', detail: 'اعرف النجم، ثم اهتدِ به للرجم. اتجاهك من السما، بلا سهم يوصّلك.', reward: 'نشاط اختياري يختبر فراستك ويزيد خبرتك بالدروب.' },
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
  b.addEventListener('click', e => { e.stopPropagation(); if (!b.disabled) action(); });
  // The game's keyboard binding suppresses native Space/Enter activation on window.
  b.addEventListener('keydown', e => {
    if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') {
      e.stopPropagation(); e.preventDefault(); if (!e.repeat && !b.disabled) action();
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
  return 'الوقت ' + time + ' · الأخطاء ' + arabicNumber(last.errors || 0) + (last.id === 'guard' ? ' · الإصابات ' + arabicNumber(last.damage || 0) : '');
}

function nextActivity(status) {
  const rows = status.activities;
  if (status.active) return { row: rows.find(a => a.id === status.active.id), tier: status.active.tier, resume: true };
  let row = rows.find(a => !a.achievements.basic);
  if (row) return { row, tier: 1 };
  row = rows.find(a => !a.achievements.advanced);
  if (row) return { row, tier: 2 };
  row = rows.find(a => !a.achievements.cleanBasic);
  if (row) return { row, tier: 1, clean: true };
  row = rows.find(a => !a.achievements.cleanAdvanced);
  return row ? { row, tier: 2, clean: true } : null;
}

function rankMarks(parent, rank, label) {
  const marks = element('span', 'w-rank-marks', parent);
  marks.setAttribute('role', 'progressbar'); marks.setAttribute('aria-label', label);
  marks.setAttribute('aria-valuemin', '0'); marks.setAttribute('aria-valuemax', '5'); marks.setAttribute('aria-valuenow', String(rank));
  for (let n = 1; n <= 5; n++) element('i', n <= rank ? 'earned' : '', marks).setAttribute('aria-hidden', 'true');
}

function masteryRule(id, tier) {
  if (id === 'ride') return 'خلال ' + arabicNumber(tier === 2 ? 110 : 120) + ' ثانية، بلا خروج عن الدرب';
  if (id === 'guard') return 'بلا سقوط أو عضّة أو ضربة مبكرة';
  if (id === 'shoot') return 'بلا طلقة فايتة أو مساعدة، وقبل انتهاء وقت الإتقان';
  if (id === 'race') return 'تسبق ضاري بلا خروج عن الدرب أو مساعدة';
  if (id === 'stars') return 'بلا ضياع عن الدرب أو مساعدة، وقبل انتهاء وقت الإتقان';
  return 'بلا غلطة في الأثر أو سهم مساعدة';
}

function showLastResult(parent, status, receipt) {
  const last = receipt || status.activities.map(a => a.last).filter(Boolean).sort((a, b) => b.attemptId - a.attemptId)[0];
  if (!last || !ACTIVITIES[last.id]) return;
  const rank = status.activities.find(a => a.id === last.id).rank;
  const journal = status.journal.find(row => row.attemptId === last.attemptId);
  const rewards = last.rewards || journal?.rewards || [];
  const practice = last.id === 'race' && last.completed && last.assisted;
  const box = element('section', 'w-result' + (last.completed ? ' completed' : ''), parent);
  box.setAttribute('role', 'status'); box.dataset.attempt = String(last.attemptId);
  element('strong', '', box, ACTIVITIES[last.id].name + ' · ' + (practice ? 'جولة ممارسة' : last.completed ? last.clean ? 'إنجاز متقن' : 'اكتملت المحاولة' : 'ما اكتملت المحاولة'));
  if (practice) element('span', '', box, 'النتيجة لا تمنح إنجازًا؛ الجولة استخدمت مساعدة. إنجازاتك السابقة باقية.');
  else if (last.completed) {
    const earned = rewards.includes('companion') ? 'صرت خويًّا من ربع مانع.' : rewards.includes('camel') ? 'الراحلة وعلامة السدو صارت لك.' : rewards.includes('seat') ? 'صار لك مكان في مجلس مانع.' : '';
    element('span', '', box, earned || (last.awarded ? 'وصلت للرتبة ' + arabicNumber(rank) + ' من ٥ في هالنشاط.' : 'نتيجتك محفوظة، وإنجازاتك السابقة باقية.'));
    if (!last.clean) element('span', '', box, 'للإتقان: أكملها ' + masteryRule(last.id, last.tier) + '.');
  } else element('span', '', box, last.reason === 'opponent' ? 'سبقك ضاري هالمرة. خفّف قبل اللفة وعدّل خطك، وجرّب تتقدّم عليه.'
    : last.reason === 'misses' ? 'كثرت الرميات الفايتة. اهدأ وثبّت البندق قبل الطلقة.'
    : last.reason === 'bites' ? 'انتبه لتوقيت الهجمة في المحاولة الجاية. إنجازاتك السابقة باقية.' : 'راجع توقيتك وجرّب مرة ثانية. إنجازاتك السابقة باقية.');
}

function showGuestStory(G, W, view, close, pending) {
  const guest = guestStatus(W.progress);
  const box = element('section', 'w-guest-story', view.body);
  element('span', 'w-eyebrow', box, 'ليالي الضيافة · ' + arabicNumber(guest.nights) + ' من ٣');
  element('strong', 'w-goal-title', box, guest.ended ? 'خبر الرحيل وصل' : guest.nights === 3 ? 'رجع الرائدان' : 'الليلة ' + arabicNumber(guest.night) + ' عند نار مانع');
  element('span', '', box, guest.ended
    ? 'تقدر تعيد أيام الضيافة. اسمك وراحلتك ومجلسك وكل إنجازاتك تبقى لك.'
    : guest.nights === 3 ? 'البير تغيّرت، ومانع ينتظرك بالمجلس. اسمع الخبر واختم لياليك.'
      : 'اقضِ يومك في المضرب، ثم ارجع للنار. نصيب الما لك، ولك الخيار تشربه أو تعطيه لفهيد أو للحوار.');
  if (pending) {
    element('small', '', box, 'كمّل محاولتك المحفوظة قبل المبيت أو مجلس الرحيل.');
    return;
  }
  const error = element('span', 'w-error', box); error.hidden = true; error.setAttribute('role', 'alert');
  const action = (label, task) => button(box, label, () => {
    if (task()) close();
    else { error.hidden = false; error.textContent = G.t('w.saveFailed'); }
  }, 'opt');
  if (guest.ended) {
    action('أعد أيام الضيافة', () => W.replayGuestDays());
    action('ارجع لخيارات الرحيل', () => W.requestGuestEnding());
  } else if (guest.endingReady) action('اجلس في مجلس الرحيل', () => W.requestGuestEnding());
  else if (W.progress.tasks.some(t => t.id === 'sleep' && !t.done)) {
    action(W.progress.guide === 'sleep' ? 'أوقف الدلالة للنار' : 'دلّني على نار مانع', () => W.guideTask('sleep'));
  }
}

function boardPages(view, initial = 'activities') {
  const tabs = element('div', 'w-board-tabs', view.body);
  tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'يومي في المضرب');
  const pages = {}, buttons = {};
  const select = id => {
    for (const key of Object.keys(pages)) {
      pages[key].hidden = key !== id;
      buttons[key].setAttribute('aria-selected', String(key === id));
      buttons[key].tabIndex = key === id ? 0 : -1;
    }
    view.body.scrollTop = 0;
  };
  for (const [id, label] of [['activities', 'الأنشطة'], ['story', 'ليالي الضيافة'], ['progress', 'إنجازاتي']]) {
    const b = button(tabs, label, () => select(id), 'w-board-tab');
    b.id = 'w-tab-' + id; b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'w-page-' + id);
    const page = element('section', 'w-board-page', view.body);
    page.id = 'w-page-' + id; page.setAttribute('role', 'tabpanel'); page.setAttribute('aria-labelledby', b.id);
    pages[id] = page; buttons[id] = b;
  }
  const ids = Object.keys(pages);
  tabs.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const current = ids.findIndex(id => buttons[id] === document.activeElement);
    if (current < 0) return;
    e.preventDefault(); e.stopPropagation();
    const at = e.key === 'Home' ? 0 : e.key === 'End' ? ids.length - 1 : (current + (e.key === 'ArrowLeft' ? 1 : -1) + ids.length) % ids.length;
    select(ids[at]); buttons[ids[at]].focus();
  });
  select(initial);
  return pages;
}

export function openProgress(G, W, focusActivity = false) {
  const p = W.progress;
  if (active.has(G) || !['free', 'legacy'].includes(p.stage) || G.time.scale === 0 || G.state.mode === 'title') return;
  if (focusActivity === true) focusActivity = 'stray';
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
    const status = campStatus(p), byId = Object.fromEntries(status.activities.map(a => [a.id, a]));
    const activeId = status.active?.id || (p.stray.active ? 'stray' : null);
    const start = (id, tier, error) => {
      const ok = id === 'stray' ? W.startStray({ tier }) : W.startCampActivity(id, { tier });
      if (ok) close();
      else { error.hidden = false; error.textContent = G.t('w.saveFailed'); }
    };
    const activityButton = (parent, id, tier, label, primary = false) => {
      const error = element('span', 'w-error', parent); error.hidden = true; error.setAttribute('role', 'alert');
      const b = button(parent, label, () => start(id, tier, error), 'opt' + (primary ? ' primary' : ''));
      b.dataset.activity = id; b.dataset.tier = String(tier);
      if (activeId && activeId !== id) { b.disabled = true; b.title = 'كمّل محاولتك المعلّقة أول'; }
      return b;
    };
    const standing = element('div', 'w-standing', view.body);
    element('strong', '', standing, status.rewards.companion ? 'خويّ من ربع مانع' : 'ربع مانع: ضيف');
    element('span', '', standing, status.rewards.companion
      ? 'لك اسم ومكان في المضرب. قدّامك التحديات المتقدمة.'
      : 'للخُوّة: الشارد، الركوب، الحراسة · ' + arabicNumber(status.companionDone) + ' من ٣');

    const pages = boardPages(view, focusActivity === 'story' ? 'story' : 'activities');
    showLastResult(pages.activities, status, W.lastReceipt);
    showGuestStory(G, W, { ...view, body: pages.story }, close, activeId);

    let next = nextActivity(status);
    if (!next && activeId) next = { row: byId[activeId], tier: 1, resume: true };
    if (next?.row) {
      const info = ACTIVITIES[next.row.id], box = element('section', 'w-next-goal', pages.activities);
      element('span', 'w-eyebrow', box, next.resume ? 'محاولتك محفوظة' : 'خطوتك الجاية');
      element('strong', 'w-goal-title', box, info.name + (next.resume ? ' · كمّل من مكانك' : next.clean ? ' · أتقن الدرب' : next.tier === 2 ? ' · التحدّي المتقدم' : ' · أول إنجاز'));
      element('span', '', box, next.resume ? 'وقتك وتقدّمك باقين. ارجع وكمل المحاولة.' : !next.row.achievements.basic
        ? info.reward : next.clean ? 'أكملها ' + masteryRule(next.row.id, next.tier) + ' عشان ترتفع مهارتك.' : 'درب أصعب يختبر مهارتك، وإنجازه يرفع رتبتك.');
      activityButton(box, next.row.id, next.tier, next.resume ? 'كمّل ' + info.name : 'ابدأ ' + info.name, true);
    } else {
      const box = element('section', 'w-next-goal', pages.activities);
      element('strong', 'w-goal-title', box, 'أتقنت دروب المضرب');
      element('span', '', box, 'كل إنجازاتك باقية. تقدر تعيد أي نشاط وتحسّن أفضل نتيجة لك.');
    }

    listHeading(pages.activities, 'وش ودّك تسوي؟');
    const choices = element('div', 'w-activities', pages.activities);
    const friendly = element('div', 'w-activity', choices);
    element('strong', '', friendly, 'خط الرمل');
    element('span', '', friendly, G.t('w.sandLine.about'));
    const error = element('span', 'w-error', friendly); error.hidden = true; error.setAttribute('role', 'alert');
    const play = button(friendly, G.t('w.sandLine.play'), () => {
      if (W.startSandLine()) close();
      else { error.textContent = G.t('w.saveFailed'); error.hidden = false; }
    });
    if (activeId) { play.disabled = true; play.title = 'كمّل محاولتك المعلّقة أول'; }
    for (const id of CAMP_IDS) {
      const row = byId[id], info = ACTIVITIES[id], a = row.achievements;
      const card = element('section', 'w-activity', choices); card.dataset.activity = id;
      const heading = element('div', 'w-activity-heading', card);
      element('strong', '', heading, info.name);
      element('span', 'w-host', heading, 'عند ' + info.host);
      element('span', '', card, info.detail);
      element('span', 'w-activity-earned', card, a.advanced ? 'أنجزت الأساسي والمتقدم' : a.basic ? 'أنجزت الأساسي · المتقدم متاح' : info.reward);
      const last = row.last || (id === 'stray' ? p.stray.last : null);
      if (last) element('span', 'w-record', card, 'آخر محاولة · ' + (last.completed === false ? 'ما اكتملت · ' : '') + performanceText(last));
      if (row.best && last && row.best.attemptId !== last.attemptId) element('span', 'w-record', card, 'أفضل نتيجة · ' + performanceText(row.best));
      const actions = element('div', 'w-activity-actions', card);
      let first;
      if (activeId === id) first = activityButton(actions, id, status.active?.tier || 1, 'إكمال ' + info.name, true);
      else {
        const useAdvanced = a.basic && !a.advanced;
        first = activityButton(actions, id, useAdvanced ? 2 : 1, useAdvanced ? 'جرّب المتقدم' : a.basic ? 'أعد الأساسي' : id === 'stray' ? 'تتبّع الشارد' : 'ابدأ الأساسي', !activeId);
        if (a.basic) activityButton(actions, id, useAdvanced ? 1 : 2, useAdvanced ? 'أعد الأساسي' : 'أعد المتقدم');
      }
      if (id === focusActivity) { nearbyAction = first; card.dataset.focus = 'true'; }
      element('span', 'w-mastery', card, 'إتقان الأساسي: ' + (a.cleanBasic ? 'تمّ' : masteryRule(id, 1)) + ' · المتقدم: ' + (a.cleanAdvanced ? 'تمّ' : masteryRule(id, 2)));
    }
    if (activeId) element('p', 'w-record', pages.activities, 'كمّل محاولتك المعلّقة قبل بداية نشاط ثاني.');

    listHeading(pages.progress, 'المهارات');
    const skills = element('ul', 'w-skills', pages.progress);
    for (const [id, label, activityId] of SKILLS) {
      const li = element('li', '', skills);
      const rank = Math.max(byId[activityId].rank, p.skills[id] || 1);
      element('strong', '', li, label);
      rankMarks(li, rank, label);
      element('small', '', li, 'الرتبة ' + arabicNumber(rank) + ' من ٥');
    }

    listHeading(pages.progress, 'وش صار لك في المضرب؟');
    const possessions = element('ul', 'w-rewards', pages.progress);
    for (const [key, label, earn] of [
      ['camel', 'راحلتك وعلامة السدو', 'تنجز درب الراحلة'],
      ['seat', 'مكانك في مجلس مانع', 'تحمي المراح'],
      ['companion', 'خويّ من ربع مانع', 'تنجز الشارد والركوب والحراسة'],
    ]) {
      const earned = !!status.rewards[key], li = element('li', earned ? 'earned' : '', possessions);
      element('strong', '', li, label + (earned ? ' · لك' : ''));
      element('span', '', li, earned ? key === 'camel' ? 'شوف علامة السدو على رحلك.' : key === 'seat' ? 'لك مكان عند نار مانع.' : 'أهل المضرب يعرفون اسمك.' : 'تكسبها يوم ' + earn + '.');
    }
    if (status.journal.length) {
      listHeading(pages.progress, 'من رحلتك');
      const journal = element('ol', 'w-journal', pages.progress);
      for (const row of status.journal.slice(-3).reverse()) {
        const info = ACTIVITIES[row.id]; if (!info) continue;
        element('li', '', journal, 'اليوم ' + arabicNumber(row.day) + ' · ' + info.name + ' · الرتبة ' + arabicNumber(row.rank));
      }
    }
    if (p.guest?.history.length) {
      listHeading(pages.story, 'عند نار مانع');
      const history = element('ol', 'w-journal', pages.story);
      const choices = { drink: 'أخذت نصيبك من الما', fuhaid: 'أعطيت نصيبك لفهيد', calf: 'سقيت حوار الوضحا من نصيبك' };
      for (const entry of p.guest.history) element('li', '', history, 'الليلة ' + arabicNumber(entry.night) + ' · ' + choices[entry.choice]);
      if (p.guest.ended) element('li', '', history, 'سمعت خبر الرحيل في مجلس مانع.');
    }

    listHeading(pages.story, 'حول المضرب · اليوم ' + arabicNumber(p.day));
    const tasks = element('ul', 'w-tasks', pages.story);
    for (const task of p.tasks) {
      if (!TASKS[task.id]) continue;
      if (task.id === 'sleep' && !guestStatus(p).canSleep) continue;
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
  }
  const back = button(view.footer, 'رجوع للمضرب', close);
  if (nearbyAction) {
    const card = nearbyAction.closest('.w-activity');
    view.body.scrollTop = Math.max(0, card.offsetTop - view.body.offsetTop);
  }
  if (G.input.device === 'keyboard') (nearbyAction || back).focus({ preventScroll: true });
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
  installActivityStatus(G, W);
}

/** Reuse the board's quiet corner while the board itself is closed. UI text updates
 * four times a second; the activity owns its clock and the saved attempt. */
function installActivityStatus(G, W) {
  const status = element('div', 'w-activity-status hidden', G.ui.root);
  status.dir = 'rtl'; status.setAttribute('role', 'group'); status.setAttribute('aria-label', 'تقدّم التحدّي');
  const label = element('strong', '', status), detail = element('span', '', status);
  let elapsed = 0, previous = '';
  const hide = () => { status.classList.add('hidden'); previous = ''; };
  G.events.on('beat:end', hide); G.events.on('pause', e => { if (e.paused) hide(); });
  G.loop.add({ update(dt) {
    elapsed += dt;
    if (elapsed < 0.25) return;
    elapsed = 0;
    const v = W.campView, run = W.progress.camp.active;
    if (!v || !run || v.id !== run.id || G.state.mode !== 'play' || G.input.locked || G.time.scale === 0 || G.ui.menus.open) { hide(); return; }
    const seconds = Math.floor(v.elapsed ?? run.elapsed), time = arabicNumber(Math.floor(seconds / 60)) + ':' + arabicNumber(String(seconds % 60).padStart(2, '0'));
    const next = Math.min((v.done ?? run.checkpoint) + 1, v.total || 1);
    const lead = v.id === 'race' ? (v.position === 1 ? 'متقدّم على ضاري' : 'ضاري قدّامك')
      : v.id === 'shoot' ? 'الأخطاء ' + arabicNumber(v.errors ?? run.errors) : v.phase === 'find' ? 'اقرأ السما' : 'اتبع اتجاه النجم';
    const heading = ACTIVITIES[v.id].name;
    const text = v.phase === 'ready' ? 'خذ راحتك، العداد يبدأ مع التحدّي' : lead + ' · ' + arabicNumber(next) + '/' + arabicNumber(v.total || 1) + ' · ' + time;
    if (text !== previous) { label.textContent = heading; detail.textContent = text; previous = text; }
    status.classList.remove('hidden');
  } }, 92);
}
