/** Settings → رمز الحفظ. All views operate on this entry only. */
import { exportProgress, previousProgress, readCode, replaceProgress } from '../systems/savecode.js';

const ERRORS = {
  notCode: 'ما لقينا رمز حفظ. الصق الرمز كاملًا.',
  damaged: 'الرمز تالف. انسخه كاملًا وحاول مرة ثانية.',
  newer: 'هذا الحفظ من نسخة أحدث من اللعبة.',
  unsupported: 'هذا الرمز ما يخص هذا المسار أو يحتاج متصفحًا أحدث.',
  tooBig: 'الرمز أطول من الحد المسموح.',
};

export function showSaveCode(G, body, button, chapterLabel, loadChapter, h) {
  const world = G.sys.world;
  let store;
  try { store = window.localStorage; } catch { /* the player can still export */ }
  const current = () => world ? world.data : G.save.data;
  const message = (s = '') => {
    const p = h('p', 'cf', body, s);
    p.style.cssText = 'margin:0;text-align:center';
    p.setAttribute('role', 'status');
    return p;
  };
  const actions = () => h('div', 'col pair', body);
  const box = label => {
    const field = h('textarea', '', body);
    field.rows = 2; field.dir = 'ltr'; field.spellcheck = false;
    field.setAttribute('aria-label', label);
    field.style.cssText = 'font:16px/1.4 monospace;padding:6px;user-select:text;-webkit-user-select:text;-webkit-touch-callout:default;touch-action:auto;resize:vertical;min-height:3em';
    // Let the native editor handle spaces, selection, paste, and long presses.
    for (const name of ['keydown', 'keyup', 'pointerdown', 'contextmenu']) field.addEventListener(name, e => e.stopPropagation());
    return field;
  };
  function summary(data) {
    if (world) return 'يوم ' + data.progress.day.toLocaleString('ar-EG') + ' · ' + world.goal(data.progress);
    return data.done ? 'انتهت رحلة ضاري' : data.chapter ? chapterLabel(data.chapter) : 'بداية رحلة ضاري';
  }
  function confirm(data) {
    body.replaceChildren();
    message('تحلّ هذه الرحلة محل تقدّمك الحالي. تقدر ترجع للحفظ السابق.');
    message(summary(data));
    const row = actions();
    button(row, 'احتفظ بحفظي', home, 'primary').focus();
    const go = button(row, 'استعد هذه الرحلة', () => {
      if (!replaceProgress(G, data, store)) { status.textContent = 'تعذّرت الاستعادة. تحقّق من مساحة التخزين وأعد فتح اللعبة إذا تغيّر الحفظ.'; return; }
      G.sys.director.stop();
      G.setPaused(!!world);
      G.setMode('title');
      G.ui.menus.showTitle();
    });
    const status = message();
    go.dataset.action = 'restore';
  }
  function paste() {
    body.replaceChildren();
    message('الصق رمز رحلة ' + (world ? 'العالم' : 'ضاري') + ' لمراجعتها.');
    const field = box('أدخل رمزًا');
    const row = actions(), status = message();
    button(row, 'راجع الرمز', async () => {
      const source = field.value;
      status.textContent = 'جارٍ قراءة الرمز…';
      let result;
      try {
        result = await readCode(G, source);
        const data = result.data;
        if (!world && data?.beat) {
          const chapter = await loadChapter(data.chapter);
          if (!chapter?.beats.some(b => b.id === data.beat)) result = { error: 'damaged' };
        }
      } catch { result = { error: 'damaged' }; }
      if (!field.isConnected || source !== field.value) return;
      if (result.error) { status.textContent = ERRORS[result.error]; return; }
      confirm(result.data);
    }, 'primary');
    button(row, 'رجوع', home);
    field.focus();
  }
  function home() {
    body.replaceChildren();
    if (world) world.capture();
    message((world ? 'حفظ العالم' : 'حفظ القصة') + ' · ' + summary(current()));
    const field = box('رمز حفظي');
    field.readOnly = true;
    const row = actions(), status = message('جارٍ تجهيز الرمز…');
    const copy = button(row, 'انسخ رمز حفظي', () => {
      const manual = () => { field.focus(); field.select(); field.setSelectionRange(0, field.value.length); status.textContent = 'الرمز محدد. اضغط مطوّلًا واختر نسخ.'; };
      try {
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(field.value).then(() => { status.textContent = 'نُسخ رمز حفظك.'; }, manual);
        else manual();
      } catch { manual(); }
    }, 'primary');
    copy.disabled = true;
    button(row, 'أدخل رمزًا', paste);
    const extra = actions();
    let share;
    if (navigator.share) {
      share = button(extra, 'شارك رمز الحفظ', () => {
        if (field.value) navigator.share({ text: field.value }).catch(() => {});
      });
      share.disabled = true;
    }
    const previous = previousProgress(G, store);
    if (previous) button(extra, 'استرجع الحفظ السابق', () => confirm(previous));
    exportProgress(!!world, current()).then(code => {
      if (!field.isConnected) return;
      field.value = code; copy.disabled = false;
      if (share) share.disabled = false;
      status.textContent = '';
    }).catch(() => { status.textContent = 'تعذّر تجهيز الرمز.'; });
  }
  home();
}
