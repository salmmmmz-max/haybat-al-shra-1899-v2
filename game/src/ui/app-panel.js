// Loaded only when the player opens app help. No worker/cache or forced refresh during play.
import { onPress } from './dom.js';

const STABLE_URL = 'https://haybat-al-shra-1899-v2-play.vercel.app/';
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';

function validRelease(data) {
  const text = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max;
  return data && text(data.build, 100) && Array.isArray(data.releases) && data.releases.length > 0 && data.releases.length <= 60
    && data.releases.every(r => r && text(r.id, 100) && text(r.date, 100) && text(r.title, 200)
      && Array.isArray(r.changes) && r.changes.length > 0 && r.changes.length <= 20 && r.changes.every(s => text(s, 2000)));
}

export function openAppPanel(G, opener, { screens, layer, panel, backBtn, open, close, btn, h, cue, reloadGame }) {
  const nativeApp = window.Capacitor?.isNativePlatform?.() === true;
  const sheet = screens.app || layer('app', 'dim app-sheet');
  sheet.replaceChildren();
  const view = panel(sheet, 'اللعبة والتحديثات');
  let controller, closed = false;
  const back = () => {
    if (!sheet.classList.contains('on')) return false;
    closed = true; controller?.abort();
    close('app'); open('title', true); opener.focus({ preventScroll: true });
    return true;
  };
  backBtn(view.p, back).setAttribute('aria-label', 'القائمة الرئيسية');
  const tabs = h('div', 'seg app-tabs');
  tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'عن اللعبة');
  view.body.before(tabs);
  const ids = ['changes', 'install', 'save'];
  const sections = ids.map(id => {
    const section = h('section', 'app-section', view.body);
    section.id = 'app-section-' + id; section.setAttribute('role', 'tabpanel');
    section.setAttribute('aria-labelledby', 'app-tab-' + id);
    return section;
  });
  let selected = 0;
  const buttons = ['وش تغيّر؟', nativeApp ? 'عن التطبيق' : 'ثبت اللعبة', 'نقل الحفظ'].map((label, i) => {
    const button = h('button', '', tabs, label);
    button.id = 'app-tab-' + ids[i]; button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', sections[i].id);
    onPress(button, () => select(i));
    button.addEventListener('keydown', e => {
      const n = e.key === 'ArrowLeft' ? (i + 1) % 3 : e.key === 'ArrowRight' ? (i + 2) % 3 : e.key === 'Home' ? 0 : e.key === 'End' ? 2 : -1;
      if (n >= 0) { e.preventDefault(); e.stopPropagation(); select(n); buttons[n].focus(); }
    });
    return button;
  });
  function select(i) {
    selected = i;
    buttons.forEach((b, n) => { b.classList.toggle('on', i === n); b.setAttribute('aria-selected', String(i === n)); b.tabIndex = i === n ? 0 : -1; });
    sections.forEach((s, n) => s.classList.toggle('hidden', i !== n));
    view.body.scrollTop = 0; cue(view.body);
  }

  const changes = sections[0];
  const shortBuild = BUILD === 'dev' ? 'نسخة التطوير' : BUILD.split('-').pop().slice(0, 7);
  h('p', 'app-version', changes, (nativeApp ? 'النسخة المثبّتة: ' : 'النسخة المفتوحة: ') + shortBuild);
  const status = h('p', 'app-status', changes);
  status.id = 'app-update-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const actions = h('div', 'col pair app-actions', changes);
  const check = btn(actions, nativeApp ? 'أعد قراءة السجل' : 'افحص التحديث', checkRelease); check.id = 'app-check';
  const update = btn(actions, 'حمّل التحديث', () => reloadGame(error), 'primary hidden');
  update.id = 'app-update';
  const error = h('p', 'app-status hidden', changes); error.id = 'app-update-error'; error.setAttribute('role', 'alert');
  const list = h('div', 'app-releases', changes);
  async function checkRelease() {
    controller?.abort(); controller = new AbortController();
    const request = controller, timer = setTimeout(() => request.abort(), 8000);
    check.disabled = true; update.classList.add('hidden'); update.textContent = 'حمّل التحديث'; error.classList.add('hidden');
    status.textContent = nativeApp ? 'نقرأ سجل النسخة المثبّتة…' : 'نشيّك على آخر تحديث…';
    try {
      const response = await fetch('/app-release.json', { cache: 'no-store', credentials: 'same-origin', signal: request.signal });
      if (!response.ok) throw new Error('release unavailable');
      const data = await response.json();
      if (!validRelease(data)) throw new Error('invalid release');
      if (closed || controller !== request) return;
      const current = data.build === BUILD;
      status.textContent = nativeApp ? 'هذا سجل النسخة المثبّتة. تلقى تحديثات التطبيق في TestFlight.'
        : current ? 'عندك آخر نسخة.' : 'فيه تحديث جديد. حمّله من هنا بعد حفظ تقدّمك.';
      update.textContent = 'حمّل التحديث';
      update.classList.toggle('hidden', nativeApp || current);
      list.replaceChildren();
      for (const release of data.releases) {
        const article = h('article', 'app-release', list);
        h('h3', '', article, release.title);
        h('p', 'app-version', article, release.date);
        const items = h('ul', '', article);
        for (const change of release.changes) h('li', '', items, change);
      }
    } catch {
      if (closed || controller !== request) return;
      status.textContent = nativeApp ? 'ما قدرنا نقرأ سجل النسخة المثبّتة. جرّب «أعد قراءة السجل». تحديث التطبيق يكون من TestFlight.'
        : 'ما قدرنا نتأكد من آخر تحديث. شيّك على النت وجرّب مرة ثانية، أو أعد فتح اللعبة. قد يطلب منك تسجيل الدخول بعد إعادة الفتح.';
      if (!nativeApp) { update.textContent = 'أعد فتح اللعبة'; update.classList.remove('hidden'); }
    } finally {
      clearTimeout(timer);
      if (!closed && controller === request) { check.disabled = false; if (selected === 0) cue(view.body); }
    }
  }

  const install = sections[1];
  const standalone = navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
  h('p', 'app-status', install, nativeApp ? 'أنت داخل تطبيق هيبة الصحراء على الآيفون.'
    : standalone ? 'أنت فاتح اللعبة من أيقونتها.' : 'ثبّتها مرة من Safari. بعدها افتحها من أيقونتها، بدون شريط العنوان وأزرار المتصفح.');
  if (nativeApp) {
    h('p', '', install, 'اللعبة وأصولها موجودة داخل التطبيق. افتح TestFlight إذا تبي تشيّك على تحديث جديد.');
    h('p', '', install, 'إذا عندك تقدّم في Safari أو أيقونة الويب، افتح «نقل الحفظ» لنقله إلى التطبيق.');
  } else if (!standalone) {
    const steps = h('ol', '', install);
    for (const step of [
      'افتح مدخل اللعبة الثابت في Safari، وسجّل دخولك إذا طلب.',
      'اضغط «مشاركة»، ثم «إضافة إلى الشاشة الرئيسية».',
      'خلّ «فتح كتطبيق ويب» مفعّل إذا ظهر، ثم اضغط «إضافة».',
      'افتح «هيبة الصحراء» من الأيقونة الجديدة على شاشة الآيفون.',
    ]) h('li', '', steps, step);
    h('p', '', install, 'إذا عندك تقدّم بالرابط القديم أو في Safari، افتح «نقل الحفظ» قبل ما تكمل من الأيقونة. الحفظ ما ينتقل تلقائيًا.');
  }
  if (!nativeApp && location.origin !== new URL(STABLE_URL).origin) {
    const link = h('a', 'app-link', install, 'افتح مدخل اللعبة الثابت');
    link.href = STABLE_URL; link.target = '_blank'; link.rel = 'noopener';
  }
  if (!nativeApp) h('p', 'app-version', install, 'تحتاج نت لفتح اللعبة والتحديثات. علامة السحب والساعة من الآيفون قد تبقى.');

  const save = sections[2];
  h('p', '', save, nativeApp ? 'حفظ Safari وحفظ أيقونة الويب وحفظ التطبيق أماكن منفصلة. تنقل تقدّمك مرة وحدة برمز الحفظ.'
    : 'حفظ الرابط القديم وحفظ Safari وحفظ الأيقونة أماكن منفصلة. تنقل تقدّمك مرة وحدة برمز الحفظ.');
  const saveSteps = h('ol', '', save);
  for (const step of [
    'افتح الرحلة من مكان حفظها القديم: «رحلة ضاري» أو «العالم».',
    'من «الإعدادات» افتح «رمز الحفظ». إذا ظهرت تبويبات، تلقاه في «القصة والقتال».',
    'اضغط «انسخ رمز حفظي» واحتفظ بالرمز في ملاحظاتك.',
    'افتح نفس الرحلة من أيقونة اللعبة. من «رمز الحفظ» اختر «أدخل رمزًا»، والصق الرمز، ثم «راجع الرمز» و«استعد هذه الرحلة».',
  ]) h('li', '', saveSteps, step);
  h('p', '', save, 'كرّرها للقصة وللعالم إذا عندك تقدّم بالاثنين. بعدها تابع من الأيقونة نفسها. تجربة الأنشطة مستقلة وما لها رمز نقل.');
  close('title'); open('app'); select(0); checkRelease();
  return back;
}
