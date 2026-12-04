/** Menus: title, chapter select, settings, pause, ending. Every screen is one `.menu` layer; panels share the Sadu frame. */
import { arDigits } from '../core/strings.js';
import { h, icon, onPress, enablePanelScroll } from './dom.js';
import { ICONS } from './art.js';
import { createMenuFocus } from './menu-focus.js';
import { PLAY, isUnlocked, displayNum, loadChapter } from '../chapters/index.js';

const _sp = { x: 0, y: 0 };

export function createMenus(G, root, ctx) {
  const { t } = ctx;
  const screens = {};
  let pauseOpen = false, settingsFrom = 'title', resumeFocus;
  const focus = createMenuFocus(root, () => menus.back());

  function layer(id, cls) {
    const m = h('div', 'menu hidden ' + (cls || ''), root);
    m.dataset.id = id;
    m.addEventListener('pointerdown', e => e.stopPropagation());
    // Safari leaves focus on the former action after tapping a button. Preserve the actual opener.
    m.addEventListener('click', e => e.target.closest('button')?.focus({ preventScroll: true }), true);
    screens[id] = m;
    return m;
  }
  function open(id, restore = false) {
    const m = screens[id];
    m.classList.remove('hidden'); void m.offsetWidth; m.classList.add('on');
    const body = m.querySelector('.body');
    if (body) cue(body);
    focus.enter(m, restore);
    // Only panel bodies scroll. Older browsers without overflow:clip can otherwise
    // retain a focus-induced RTL scroll offset on the HUD and move the whole menu.
    root.scrollLeft = root.scrollTop = 0;
  }
  /** p1_ui UX-03: a panel body that still has content below its fold says so (a fade at its bottom edge) */
  function cue(body) { body.classList.toggle('more', body.scrollHeight - body.clientHeight - body.scrollTop > 2); }
  function close(id) { const m = screens[id]; focus.leave(m); m.classList.remove('on'); m.classList.add('hidden'); }
  const btn = (parent, label, fn, cls) => {
    const b = h('button', 'opt ' + (cls || ''), parent, label);
    onPress(b, () => { if (G.audio && G.audio.unlock) { G.audio.unlock(); G.audio.ui('tap'); } ctx.vib(8); fn(); });
    return b;
  };
  function panel(m, title, wide) {
    const p = h('div', 'panel' + (wide ? ' wide' : ''), m); h('div', 'sadu t', p);
    if (title) h('h2', '', p, title);
    const body = h('div', 'body', p); h('div', 'sadu b', p); enablePanelScroll(G.stage, body); body.addEventListener('scroll', () => cue(body)); return { p, body };
  }
  function backBtn(p, fn) { const b = h('button', 'hdr-back', p); b.setAttribute('aria-label', t('ui.back')); icon(ICONS.back, '', b); onPress(b, () => { ctx.vib(8); fn(); }); return b; }

  // ---------------------------------------------------------------- title
  const title = layer('title', 'title');
  const tt = h('div', 'tt', title), titleHead = h('h1', '', tt, t('ui.title')); h('div', 'sadu', tt);
  const titleSub = h('p', '', tt, t('ui.subtitle'));
  const titleError = h('p', 'entry-error hidden', tt);
  titleError.setAttribute('role', 'alert');
  // App help is a small, lazy panel; the journey choices and gameplay stay uncluttered.
  let backFromApp;
  const appEntry = btn(title, 'وش تغيّر؟', async () => {
    appEntry.disabled = true;
    try {
      const { openAppPanel } = await import('./app-panel.js');
      if (title.classList.contains('on')) backFromApp = openAppPanel(G, appEntry, { screens, layer, panel, backBtn, open, close, btn, h, cue, reloadGame });
    } catch {
      // An open tab can outlive a deployment: its old lazy chunk may no longer exist.
      // Keep the way to safely reload in the entry bundle, independent of that chunk.
      if (!title.classList.contains('on')) return;
      const sheet = screens.app || layer('app', 'dim app-sheet'); sheet.replaceChildren();
      const view = panel(sheet, 'إعادة فتح اللعبة'); view.body.id = 'app-reload-fallback';
      h('p', 'entry-copy', view.body, window.Capacitor?.isNativePlatform?.() === true
        ? 'ما قدرنا نفتح تفاصيل النسخة. تقدر ترجع للعبة أو تعيد فتحها. تلقى تحديثات التطبيق في TestFlight.'
        : 'ما قدرنا نفتح التحديثات. جرّب إعادة تحميل اللعبة؛ قد يطلب منك تسجيل الدخول.');
      backFromApp = () => {
        if (!sheet.classList.contains('on')) return false;
        close('app'); open('title', true); appEntry.focus({ preventScroll: true }); return true;
      };
      backBtn(view.p, backFromApp);
      const row = h('div', 'col', view.body), error = h('p', 'entry-error hidden', view.body);
      error.id = 'app-reload-error'; error.setAttribute('role', 'alert');
      btn(row, 'أعد تحميل اللعبة', () => reloadGame(error), 'primary').id = 'app-reload';
      close('title'); open('app');
    }
    finally { appEntry.disabled = false; }
  }, 'app-entry');
  appEntry.id = 'app-entry';
  appEntry.setAttribute('aria-label', window.Capacitor?.isNativePlatform?.() === true ? 'وش تغيّر؟ وعن التطبيق' : 'وش تغيّر؟ وتثبيت اللعبة');
  const tBtns = h('div', 'btns', title);
  // The world keeps its own journey. A short activity visit has a separate, clearly named save.
  const activities = layer('activities', 'dim'); const aP = panel(activities, 'أنشطة المضرب');
  backBtn(aP.p, () => { close('activities'); open('title', true); });
  h('p', 'entry-copy', aP.body, 'جرّب الشارد، درب الراحلة، حراسة المراح، رمية مسفر، سباق ضاري ونجم الدليل. هذي تجربة مستقلة، ما تغيّر تقدّمك في العالم.');
  const activityError = h('p', 'entry-error hidden', aP.body);
  activityError.setAttribute('role', 'alert');
  const aCol = h('div', 'col pair', aP.body);
  btn(aCol, 'جرّب الأنشطة', () => leaveEntry('world.html?try=camp'), 'primary');
  btn(aCol, 'ادخل العالم', () => leaveEntry('world.html'));
  function openActivities() { activityError.classList.add('hidden'); close('title'); open('activities'); }
  function leaveEntry(path) {
    const world = G.sys.world;
    const saved = world ? world.save('leave') : !G.save.failing || G.save.commit();
    if (!saved) {
      const error = activities.classList.contains('on') ? activityError : titleError;
      error.textContent = 'ما قدرنا نحفظ تقدّمك. جرّب مرة ثانية قبل المغادرة.';
      error.classList.remove('hidden');
      return;
    }
    location.assign(path);
  }
  function reloadGame(error) {
    let saved = false;
    try { saved = G.sys.world ? G.sys.world.save('leave') : G.save.commit(); } catch { /* leave the current game open */ }
    if (!saved) {
      error.textContent = 'ما قدرنا نحفظ تقدّمك. اللعبة باقية مفتوحة؛ حاول مرة ثانية.';
      error.classList.remove('hidden'); cue(error.closest('.body')); return;
    }
    location.reload();
  }
  // ---------------------------------------------------------------- new journey (confirm before replacing progress)
  const conf = layer('confirm', 'dim'); const cfP = panel(conf, t('ui.newJourney.title'));
  const cfRep = h('p', 'cf', cfP.body), cfKeep = h('p', 'cf', cfP.body, t('ui.newJourney.unlocked')); const cfCol = h('div', 'col pair', cfP.body);
  cfRep.style.cssText = cfKeep.style.cssText = 'margin:0;text-align:center;line-height:1.7';
  btn(cfCol, t('ui.newJourney.keep'), () => { close('confirm'); open('title', true); }, 'primary');   // the safe choice is the obvious one
  btn(cfCol, t('ui.newJourney.go'), () => { menus.hideAll(); G.events.emit('ui:start', { continue: false }); });
  // ---------------------------------------------------------------- replay a chapter (confirm before it replaces the checkpoint)
  const confC = layer('confirmCh', 'dim'); const ccP = panel(confC, t('ui.replay.title'));
  const ccRep = h('p', 'cf', ccP.body), ccKeep = h('p', 'cf', ccP.body, t('ui.newJourney.unlocked')); const ccCol = h('div', 'col pair', ccP.body);
  ccRep.style.cssText = ccKeep.style.cssText = 'margin:0;text-align:center;line-height:1.7';
  let ccPending = 0;
  btn(ccCol, t('ui.newJourney.keep'), () => { close('confirmCh'); open('chapters', true); }, 'primary');
  const ccGo = btn(ccCol, t('ui.replay.go'), () => { const n = ccPending; ccPending = 0; menus.hideAll(); if (n) G.events.emit('ui:start', { chapter: n }); });
  /** «الفصل ٤: «الفزعة»» — or just «الافتتاحية» for the cold open, which has no number */
  const chLabel = n => (displayNum(n) ? t('ui.chNum') + ' ' + arDigits(displayNum(n)) + ': ' : '') + '«' + t('ui.ch.' + n) + '»';
  function startChapterPicked(i) {
    const sd = G.save.data;
    if (!G.save.hasProgress) { menus.hideAll(); G.events.emit('ui:start', { chapter: i }); return; }
    ccPending = i;
    ccRep.textContent = t('ui.replay.replace', { where: chLabel(sd.chapter), target: chLabel(i) });
    close('chapters'); open('confirmCh');
  }
  // ---------------------------------------------------------------- chapters
  const chap = layer('chapters', 'dim'); const chP = panel(chap, t('ui.chapters'), true);
  backBtn(chP.p, () => { close('chapters'); open(chapFrom, true); });
  const chGrid = h('div', 'chs', chP.body); let chapFrom = 'title';
  btn(chP.body, t('ui.duelPractice'), () => location.assign('?try=practice'));
  // ---------------------------------------------------------------- settings
  // p1_ui UX-04: every option fits without scrolling on a landscape phone — two columns (the quality row spans both)
  const set = layer('settings', 'dim'); const sP = panel(set, t('ui.settings'), true); const grid = h('div', 'setgrid', sP.body);
  backBtn(sP.p, () => { close('settings'); open(settingsFrom, true); });
  const refreshers = [];
  const S = () => G.save.settings;
  function apply(k, v, commit = true) {
    S()[k] = v;
    if (k === 'quality') G.quality.set(v);
    if (k === 'textScale') ctx.applyScale();
    if (commit) G.save.commit();
    G.events.emit('settings:changed', S());
  }
  function seg(label, key, choices, full, into) {
    const row = into || h('div', 'row' + (full ? ' full' : ''), grid), lab = h('span', 'rlb', row, label); const sg = h('div', 'seg', row), bs = [];
    lab.id = 'set-' + key + '-l'; sg.setAttribute('role', 'group'); sg.setAttribute('aria-labelledby', lab.id);
    for (const [v, text] of choices) { const b = h('button', '', sg, text); onPress(b, () => { apply(key, v); ctx.vib(8); refresh(); }); bs.push([v, b]); }
    const refresh = () => { for (const [v, b] of bs) { b.classList.toggle('on', v === S()[key]); b.setAttribute('aria-pressed', String(v === S()[key])); } }; refreshers.push(refresh);
    return row;
  }
  /** element rect in stage px (the rotated stage is drawn turned 90°) */
  function rectS(el) { const q = el.getBoundingClientRect(); if (!G.stage.rotated) return { l: q.left, r: q.right }; return { l: q.top, r: q.bottom }; }
  /** p1_ui UX-04: the native range stays the control for keys and screen readers, but touch never reaches it (it seeks on touch-down and
   *  kept the jumped value): its wrapper turns a sideways drag or a tap into a value; a swipe that starts on it but goes up or down scrolls
   *  the list and leaves the value alone. RTL: the low end is on the right. */
  function range(label, key, min, max, step, fmt) {
    const row = h('div', 'row sld', grid), lab = h('label', 'rlb', row, label); const w = h('div', 'rng', row), val = h('b', '', w);
    const sl = h('div', 'sl', w), inp = h('input', '', sl); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step;
    inp.id = 'set-' + key; lab.htmlFor = inp.id; val.setAttribute('aria-hidden', 'true');   // name = the visible label; spoken value = aria-valuetext
    const show = v => { val.textContent = fmt(v); inp.setAttribute('aria-valuetext', val.textContent); };
    inp.addEventListener('input', () => { apply(key, +inp.value, false); show(+inp.value); });
    inp.addEventListener('change', () => G.save.commit());
    let pid = null, sx = 0, sy = 0, mode = 0, t0 = 0;                    // mode 0 undecided · 1 dragging · −1 the list scrolls
    const setV = v => {
      v = +(Math.round((Math.min(max, Math.max(min, v)) - min) / step) * step + min).toFixed(3);
      if (+inp.value !== v) { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); }
    };
    const at = (cx, cy) => { const r = rectS(inp), l = r.l + 10, rr = r.r - 10; G.stage.toLocal(cx, cy, _sp); return min + (max - min) * (rr - _sp.x) / Math.max(1, rr - l); };
    sl.addEventListener('pointerdown', e => {
      e.stopPropagation(); if (pid !== null) return;
      pid = e.pointerId; t0 = e.timeStamp; G.stage.toLocal(e.clientX, e.clientY, _sp); sx = _sp.x; sy = _sp.y; mode = e.pointerType === 'mouse' ? 1 : 0;
      if (mode === 1) { try { sl.setPointerCapture(pid); } catch { /* */ } inp.focus({ preventScroll: true }); setV(at(e.clientX, e.clientY)); }
    });
    sl.addEventListener('pointermove', e => {
      if (e.pointerId !== pid || mode < 0) return;
      if (mode === 0) {
        G.stage.toLocal(e.clientX, e.clientY, _sp); const ax = Math.abs(_sp.x - sx), ay = Math.abs(_sp.y - sy);
        if (ax > 6 && ax > ay) { mode = 1; try { sl.setPointerCapture(pid); } catch { /* */ } } else { if (ay > 8) mode = -1; return; }
      }
      e.preventDefault(); e.stopPropagation(); setV(at(e.clientX, e.clientY));
    });
    const end = e => {
      if (e.pointerId !== pid) return;
      // a tap is short AND still: on the rotated stage the list's drag-scroll claims vertical moves before the slider sees them,
      // so a quick swipe that started on the track ended here with mode 0 and set the value (release review)
      if (mode === 0 && e.type === 'pointerup') { G.stage.toLocal(e.clientX, e.clientY, _sp); if (Math.abs(_sp.x - sx) > 6 || Math.abs(_sp.y - sy) > 8) mode = -1; }
      if (mode === 0 && e.type === 'pointerup' && e.timeStamp - t0 < 450) setV(at(e.clientX, e.clientY));   // a tap
      if (mode >= 0 && e.type === 'pointerup') inp.dispatchEvent(new Event('change', { bubbles: true }));
      pid = null; mode = 0;
    };
    sl.addEventListener('pointerup', end); sl.addEventListener('pointercancel', end);
    refreshers.push(() => { inp.value = S()[key]; show(S()[key]); });
  }
  const pct = v => arDigits(Math.round(v * 100)) + '٪', mult = v => '×' + arDigits(v.toFixed(1)).replace('.', '٫');
  const qRow = seg(t('ui.set.quality'), 'quality', [['auto', t('ui.set.auto')], ['low', t('ui.set.low')], ['medium', t('ui.set.medium')], ['high', t('ui.set.high')]], true);
  range(t('ui.set.master'), 'master', 0, 1, 0.05, pct); range(t('ui.set.music'), 'music', 0, 1, 0.05, pct); range(t('ui.set.sfx'), 'sfx', 0, 1, 0.05, pct);
  range(t('ui.set.sens'), 'sens', 0.5, 2, 0.1, mult);
  seg(t('ui.set.invert'), 'invertY', [[false, t('ui.off')], [true, t('ui.on')]]);
  seg(t('ui.set.eye'), 'firasaToggle', [[false, t('ui.set.eyeHold')], [true, t('ui.set.eyeToggle')]]);
  seg(t('ui.set.text'), 'textScale', [[1, t('ui.set.textS')], [1.15, t('ui.set.textM')], [1.3, t('ui.set.textL')]]);
  seg(t('ui.set.haptics'), 'haptics', [[true, t('ui.on')], [false, t('ui.off')]]);
  // p4_stable PF-03: the 30 fps «battery» mode (off = 60, capped on 120/144 Hz) — one «٣٠» toggle at the end of the quality row, no label
  // of its own (aria-label/title), so the row stays one line on a 568×320 phone at the large text size (UX-04: everything fits unscrolled)
  if (S().fps !== 30) S().fps = 60;
  const fpsB = h('button', '', h('div', 'seg', qRow), t('ui.set.fps30')); fpsB.setAttribute('aria-label', t('ui.set.fps')); fpsB.title = t('ui.set.fps'); fpsB.style.whiteSpace = 'nowrap';
  const fpsRf = () => { fpsB.classList.toggle('on', S().fps === 30); fpsB.setAttribute('aria-pressed', String(S().fps === 30)); };
  onPress(fpsB, () => { apply('fps', S().fps === 30 ? 60 : 30); ctx.vib(8); fpsRf(); }); refreshers.push(fpsRf);
  seg(t('ui.set.camFollow'), 'camFollow', [[true, t('ui.on')], [false, t('ui.off')]]);        // p4_move M1-09
  seg(t('ui.set.reduceMotion'), 'reduceMotion', [[false, t('ui.off')], [true, t('ui.on')]]);  // p4_move M1-07
  // p4_combat: the story & fight rows — difficulty (E4-02 + C2-14), «تقليل الاهتزاز» (C2-12), the dialogue (E4-06)
  seg(t('ui.set.difficulty'), 'difficulty', [['story', t('ui.set.diffStory')], ['balanced', t('ui.set.diffBalanced')], ['challenge', t('ui.set.diffChallenge')]]);
  seg(t('ui.set.reduceShake'), 'reduceShake', [[false, t('ui.off')], [true, t('ui.on')]]);
  seg(t('ui.set.autoAdvance'), 'autoAdvance', [[false, t('ui.off')], [true, t('ui.on')]]);
  seg(t('ui.set.textSpeed'), 'textSpeed', [[0.7, t('ui.set.slow')], [1, t('ui.set.normal')], [1.6, t('ui.set.fast')]]);
  let backFromDetail, settingsDetailScreen;
  function detailButton(parent, from, id, title) {
    const button = btn(parent, title, async () => {
      try {
        const { openDetail } = await import('./settings-details.js');
        if (screens[from].classList.contains('on')) {
          settingsDetailScreen = from === 'settings' ? id : null;
          backFromDetail = openDetail(G, id, from, button, { screens, layer, panel, backBtn, open, close, btn, chLabel, loadChapter, h, cue });
        }
      } catch { G.ui.hud.toast(t('ui.loadFail'), 4); }
    });
    return button;
  }
  function settingsDetail(id, title) {
    const row = h('div', 'row', grid);
    detailButton(row, 'settings', id, title).id = 'set-' + id;
    return row;
  }
  const codeRow = settingsDetail('code', 'رمز الحفظ');
  const guide = detailButton(sP.p, 'settings', 'controls', t('ui.controlsGuide'));
  guide.classList.add('guide-link');
  settingsDetail('counts', 'مشاركة أرقام اللعب');
  // p4_move + p4_combat: the new rows make the list longer than the smallest phones hold at the large text (UX-04, 568×320 @1.3).
  // Only where it does not fit, the list splits into tabs — picture & sound · controls · story & fight; where it fits there are no
  // tabs and every row shows
  const TABS = [null, ['set-sens', 'set-invertY-l', 'set-firasaToggle-l', 'set-haptics-l', 'set-camFollow-l', 'set-reduceMotion-l'],
    ['set-code', 'set-counts', 'set-difficulty-l', 'set-reduceShake-l', 'set-autoAdvance-l', 'set-textSpeed-l']];
  const tabOf = row => { for (let g = 1; g < TABS.length; g++) if (TABS[g].some(id => row.querySelector('#' + id))) return g; return 0; };
  const setTabs = h('div', 'seg tabs'); setTabs.setAttribute('role', 'tablist'); setTabs.style.cssText = 'display:none;justify-content:center;margin:0 auto 6px;width:max-content';
  sP.body.before(setTabs);
  let setTab = 0;
  const tabBtns = [t('ui.set.tabAV'), t('ui.set.tabCtl'), t('ui.set.tabStory')].map((txt, i) => {
    const b = h('button', '', setTabs, txt); b.setAttribute('role', 'tab');
    onPress(b, () => { setTab = i; ctx.vib(8); showTab(); }); return b;
  });
  setTabs.addEventListener('keydown', e => {
    const i = tabBtns.indexOf(e.target), n = tabBtns.length;
    if (i < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    setTab = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + (e.key === 'ArrowLeft' ? 1 : n - 1)) % n;
    showTab(); tabBtns[setTab].focus();
  });
  function showTab() {
    const on = setTabs.style.display !== 'none';
    for (const row of grid.children) row.style.display = row.hidden || (on && tabOf(row) !== setTab) ? 'none' : '';
    tabBtns.forEach((b, i) => { b.classList.toggle('on', i === setTab); b.setAttribute('aria-selected', String(i === setTab)); b.tabIndex = i === setTab ? 0 : -1; });
  }
  function fitTabs() {
    if (!screens.settings.classList.contains('on')) return;
    setTabs.style.display = 'none'; showTab();
    const b = sP.body, over = b.scrollHeight - b.clientHeight > 2;
    setTabs.style.display = over ? 'flex' : 'none'; showTab();
  }
  // ---------------------------------------------------------------- pause
  const pause = layer('pause', 'dim'); const pP = panel(pause, t('ui.paused')); const pCol = h('div', 'col grid2', pP.body);   // 2×2 on short screens
  btn(pCol, t('ui.resume'), () => menus.showPause(false), 'primary');
  const practice = G.opts.sessionSave === 'practice';
  const restartB = btn(pCol, t(practice ? 'ui.changeDrill' : 'ui.restartBeat'), () => {
    if (practice) G.state.practiceDrill = null;
    menus.showPause(false);
    G.sys.director.restartBeat();
  });
  const deferB = btn(pCol, '', () => {
    const world = G.sys.world;
    const ok = G.state.beat === 'w_stray' ? world.deferStray() : world.deferCampActivity();
    if (!ok) { deferError.textContent = t('w.saveFailed'); deferError.classList.remove('hidden'); }
  });
  const deferError = h('p', 'hidden', pP.body);
  deferError.setAttribute('role', 'status');
  detailButton(pCol, 'pause', 'controls', t('ui.controlsGuide'));
  btn(pCol, t('ui.settings'), () => openSettings('pause'));
  function returnToTitle() {
    if (G.sys.world) return G.sys.world.openMenu();
    menus.hideAll(); G.setPaused(false); G.sys.director.stop(); G.setMode('title'); menus.showTitle();
  }
  btn(pCol, t('ui.mainMenu'), returnToTitle);
  // ---------------------------------------------------------------- ending
  const end = layer('ending', 'ending'); const eP = panel(end, t('ui.theEnd'), false);
  // p1_ui UX-03: the two buttons are a footer outside the scrolling recap — always whole on screen
  const recap = h('ul', 'recap', eP.body); h('div', 'credits', eP.body, t('ui.credits'));
  const lic = h('a', 'credits', eP.body, t('ui.lic')); lic.href = 'THIRD_PARTY_NOTICES.txt'; lic.target = '_blank';   // p4_base OSS-01: licence notices (a flex item of .body: block, tappable)
  const eCol = h('div', 'col foot'); eP.p.insertBefore(eCol, eP.p.lastChild);
  const endBack = backBtn(eP.p, returnToTitle);
  endBack.setAttribute('aria-label', t('ui.mainMenu'));
  endBack.title = t('ui.mainMenu');
  btn(eCol, t('ui.playAgain'), () => { menus.hideAll(); G.save.reset(); G.events.emit('ui:start', { continue: false }); }, 'primary');
  btn(eCol, t('ui.chapters'), () => openChapters('ending'));

  function openSettings(from) { codeRow.hidden = !!(G.opts.sessionSave || G.sys.world?.trial); settingsFrom = from; for (const r of refreshers) r(); close(from); open('settings'); setTab = 0; fitTabs(); }
  function openChapters(from) {
    chapFrom = from; chGrid.textContent = ''; const unlocked = (G.save.data && G.save.data.unlocked) || 1;
    chGrid.style.setProperty('--n', PLAY.length); chGrid.style.setProperty('--nn', Math.ceil(PLAY.length / 2));
    PLAY.forEach(i => {                             // live chapters in story order; `unlocked` counts story positions (save v2)
      const lock = !isUnlocked(i, unlocked), num = displayNum(i), b = h('button', 'ch' + (lock ? ' lock' : '') + (num ? '' : ' prologue'), chGrid); h('div', 'sadu', b);
      h('div', 'n', b, num ? arDigits(num) : '✦'); h('div', 't', b, t('ui.ch.' + i));
      b.disabled = lock;
      if (lock) icon(ICONS.lock, 'lk', b); else h('div', 's', b, num ? t('ui.chNum') + ' ' + arDigits(num) : t('ui.chPrologue'));
      if (!lock) onPress(b, () => { if (G.audio && G.audio.unlock) { G.audio.unlock(); G.audio.ui('confirm'); } ctx.vib(8); startChapterPicked(i); });
    });
    close(from === 'ending' ? 'ending' : from); open('chapters');
  }

  if (typeof __COUNTS__ !== 'undefined' && __COUNTS__) {
    G.events.on('counts:notice', decide => {
      if (!screens.title.classList.contains('on')) return;
      const sheet = screens.privacyNotice || layer('privacyNotice', 'dim');
      sheet.replaceChildren();
      const { body } = panel(sheet, 'مشاركة أرقام اللعب');
      h('p', 'cf', body, 'نرسل أرقامًا عامة عن اللعب لنحسّن اللعبة: بلا اسم، وبلا رقم يميّز جهازك، وبلا كوكيز. يمكنك الإيقاف من الإعدادات.');
      const details = h('a', 'credits', body, 'التفاصيل'); details.href = '/privacy.html'; details.target = '_blank'; details.rel = 'noopener';
      const row = h('div', 'col pair', body);
      const choose = allowed => { decide(allowed); close('privacyNotice'); open('title'); };
      const ok = btn(row, 'حسنًا', () => choose(true), 'primary');
      btn(row, 'أوقف القياس', () => choose(false));
      close('title'); open('privacyNotice'); ok.focus();
    });
    const privacy = h('a', 'credits', eP.body, 'الخصوصية');
    privacy.href = '/privacy.html'; privacy.target = '_blank'; privacy.rel = 'noopener';
  }
  const menus = {
    get open() { return !!root.querySelector('.menu.on'); },
    get pauseOpen() { return pauseOpen; },
    get settingsOpen() { return set.classList.contains('on') || !!screens[settingsDetailScreen]?.classList.contains('on'); },
    showTitle() {
      menus.hideAll(); tBtns.textContent = ''; titleError.classList.add('hidden');
      const world = G.sys.world;
      tBtns.classList.toggle('world-options', !!world);
      titleHead.textContent = world?.trial ? 'أنشطة المضرب' : world ? G.t('w.menu.title') : t('ui.title');
      titleSub.textContent = world?.trial ? 'تجربة مستقلة عن رحلتك في العالم' : world?.resumeLine() || t('ui.subtitle');
      if (world) {
        btn(tBtns, world.trial ? 'أكمل التجربة' : G.t('w.menu.continue'), () => { menus.hideAll(); world.start(); }, 'primary');
        if (world.trial) btn(tBtns, 'ادخل العالم', () => leaveEntry('world.html'));
        else btn(tBtns, 'أنشطة المضرب', openActivities);
        btn(tBtns, 'رحلة ضاري', () => leaveEntry('./'));
        btn(tBtns, t('ui.settings'), () => openSettings('title'));
        open('title'); return;
      }
      const cont = G.save.hasProgress;      // a resumable journey (finishing the story once does not hide it after a chapter is re-entered)
      if (cont) btn(tBtns, t('ui.continue'), () => { menus.hideAll(); G.events.emit('ui:start', { continue: true }); }, 'primary');
      btn(tBtns, t('ui.start'), () => {
        if (G.save.hasProgress) {           // never replace a journey with one accidental tap: say what is replaced, then ask
          cfRep.textContent = t('ui.newJourney.replace', { where: chLabel(G.save.data.chapter) });
          close('title'); open('confirm'); return;
        }
        menus.hideAll(); G.events.emit('ui:start', { continue: false });
      }, cont ? '' : 'primary');
      btn(tBtns, 'العالم', () => leaveEntry('world.html'));
      btn(tBtns, 'أنشطة المضرب', openActivities);
      btn(tBtns, t('ui.chapters'), () => openChapters('title'));
      btn(tBtns, t('ui.settings'), () => openSettings('title'));
      open('title');
    },
    showPause(on, opener = document.activeElement) {
      if (!on) {
        menus.hideAll();
        if (G.time.scale === 0) G.setPaused(false);
        (resumeFocus?.getClientRects().length ? resumeFocus : G.canvas)?.focus({ preventScroll: true });
        return;
      }
      if (!pauseOpen) resumeFocus = opener === document.body ? G.canvas : opener;
      restartB.style.display = G.sys.world ? 'none' : '';
      const onTrail = G.state.beat === 'w_stray' && !!G.sys.world?.progress.stray.active;
      const onCampActivity = G.state.beat?.startsWith('w_camp_') && !!G.sys.world?.progress.camp.active;
      deferB.style.display = onTrail || onCampActivity ? '' : 'none';
      if (onTrail || onCampActivity) deferB.textContent = t(onTrail ? 'w.stray.defer' : 'w.camp.defer');
      deferError.classList.add('hidden');
      pauseOpen = true; for (const k in screens) if (k !== 'pause') close(k); open('pause');
    },
    showEnding(summary) {
      const flags = (summary && summary.flags) || {}, stats = (summary && summary.stats) || {};
      recap.textContent = '';
      const T = k => (G.story && G.story.text && G.story.text[k]) || null;   // the screenplay's own summary lines
      const lines = [T('c5_end.sum.ration.' + (flags.ration || 'self')), T('c5_end.sum.water.' + (flags.gaveWater ? 'gave' : 'refused')),
        T('c5_end.sum.wolf.' + (flags.sawWolfPrint ? 'named' : 'unnamed')), flags.raid ? T('c5_end.sum.raid.' + flags.raid) : null,
        T('c5_end.sum.rifle.' + (flags.leftRifle ? 'left' : 'kept')),
        T('c5_end.sum.haybah.' + Math.max(0, Math.min(4, flags.haybah | 0)))].filter(Boolean);
      if (!lines.length) lines.push(t('ui.recap.generic'));
      void stats;
      for (const l of lines) h('li', '', recap, l);
      menus.hideAll(); open('ending');
    },
    hideAll() { pauseOpen = false; for (const k in screens) close(k); },
    /** one step back (the system back gesture, p1_ui UX-13): settings / chapters / a confirm → the screen it came from, pause →
     *  resume. @returns {boolean} false when no sub-screen is open (title, ending, play) */
    back() {
      if (G.sys.world?.closeTester?.()) return true;
      const on = id => screens[id].classList.contains('on');
      if (backFromApp?.()) return true;
      if (backFromDetail?.()) return true;
      if (on('settings')) { close('settings'); open(settingsFrom, true); return true; }
      if (on('activities')) { close('activities'); open('title', true); return true; }
      if (on('chapters')) { close('chapters'); open(chapFrom, true); return true; }
      if (on('confirm')) { close('confirm'); open('title', true); return true; }
      if (on('confirmCh')) { close('confirmCh'); open('chapters', true); return true; }
      if (pauseOpen) { menus.showPause(false); return true; }
      return false;
    },
  };
  G.events.on('game:end', e => menus.showEnding(e));
  G.events.on('resize', () => fitTabs());   // p4_move
  G.events.on('resize', () => { for (const k in screens) if (screens[k].classList.contains('on')) { const b = screens[k].querySelector('.body'); if (b) cue(b); } });
  G.events.on('settings:changed', () => { if (screens.settings.classList.contains('on')) { fitTabs(); cue(sP.body); } });   // p4_move: the text size changes the fit
  return menus;
}
