/** Built on the first visit to settings. The title and combat entries need only the menu shell. */
import { arDigits } from '../core/strings.js';
import { h, onPress } from './dom.js';
import { UI_STRINGS } from './strings.ui.ar.js';

Object.assign(UI_STRINGS, {
  'ui.set.quality': 'جودة الرسوم', 'ui.set.auto': 'تلقائي', 'ui.set.low': 'منخفضة', 'ui.set.medium': 'متوسطة', 'ui.set.high': 'عالية',
  'ui.set.master': 'الصوت العام', 'ui.set.music': 'الموسيقى', 'ui.set.sfx': 'المؤثرات',
  'ui.set.sens': 'حساسية النظر', 'ui.set.invert': 'عكس المحور العمودي', 'ui.set.eye': 'زر الفراسة',
  'ui.set.eyeHold': 'ضغط مستمر', 'ui.set.eyeToggle': 'نقرة تبديل',
  'ui.set.text': 'حجم الخط', 'ui.set.textS': 'عادي', 'ui.set.textM': 'كبير', 'ui.set.textL': 'أكبر',
  'ui.set.haptics': 'الاهتزاز', 'ui.on': 'يعمل', 'ui.off': 'متوقف',
  'ui.set.fps': 'وضع التوفير: ٣٠ إطارًا في الثانية', 'ui.set.fps30': '٣٠',   // PF-03: the «battery» 30 fps toggle (fps = its aria-label / title)
  'ui.set.camFollow': 'الكاميرا تتبع الحركة',   // M1-09: the automatic follow behind the hero / the camel
  'ui.set.reduceMotion': 'تقليل الحركة',         // M1-07: the FOV stays still at speed
  'ui.set.tabAV': 'الصورة والصوت',               // the two settings tabs, only where the list does not fit (smallest phones, big text)
  'ui.set.tabCtl': 'التحكم والكاميرا',
  'ui.set.difficulty': 'القتال', 'ui.set.diffStory': 'قصة', 'ui.set.diffBalanced': 'متوازن', 'ui.set.diffChallenge': 'تحدٍّ',   // E4-02 + C2-14
  'ui.set.reduceShake': 'تقليل الاهتزاز',                       // C2-12: no camera shake
  'ui.set.autoAdvance': 'تقدّم الحوار تلقائيًا', 'ui.set.textSpeed': 'سرعة النص',   // E4-06
  'ui.set.slow': 'بطيء', 'ui.set.normal': 'عادي', 'ui.set.fast': 'سريع',
  'ui.set.tabStory': 'القصة والقتال',                           // the third settings tab, only where the list does not fit
});

const _sp = { x: 0, y: 0 };

export function createSettingsControls(G, ctx, sP, detailButton) {
  const { t } = ctx;
  const grid = h('div', 'setgrid', sP.body);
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
  const setTabs = h('div', 'seg tabs'); setTabs.setAttribute('role', 'tablist'); setTabs.style.display = 'none';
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
    if (!sP.p.closest('.menu').classList.contains('on')) return;
    setTabs.style.display = 'none'; showTab();
    const b = sP.body, over = b.scrollHeight - b.clientHeight > 2;
    setTabs.style.display = over ? 'flex' : 'none'; showTab();
  }
  return {
    refresh() {
      codeRow.hidden = !!(G.opts.sessionSave || G.sys.world?.trial);
      for (const refresh of refreshers) refresh();
      setTab = 0;
    },
    fitTabs,
  };
}
