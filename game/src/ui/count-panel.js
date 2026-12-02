import { setSharing, stopped } from '../systems/count-preference.js';

// The deployed preview is static. The approved AR/EN notice belongs to the future enabled release.
export function showCountPreference(G, body, button, h) {
  let store;
  try { store = window.localStorage; } catch { /* denied by browser */ }
  const gpc = navigator.globalPrivacyControl === true;
  const live = !!G.net.available;
  h('p', 'cf', body, live ? 'يمكنك إيقاف إرسال أعداد اللعب ومسح الأعداد المعلّقة من جهازك.'
    : 'القياس متوقف في هذه النسخة. تقدّمك وسطر المختبر محفوظان في جهازك.');
  if (live) {
    const details = h('a', 'credits', body, 'التفاصيل');
    details.href = '/privacy.html'; details.target = '_blank'; details.rel = 'noopener';
  }
  const status = h('p', 'cf', body);
  status.setAttribute('role', 'status');
  if (gpc) {
    status.textContent = 'متصفحك يطلب إيقاف المشاركة تلقائيًا (GPC).';
    return;
  }
  if (!store) {
    status.textContent = 'التخزين غير متاح لحفظ تفضيل المشاركة.';
    return;
  }
  const row = h('div', 'col', body);
  function refresh() {
    const off = stopped(store, false);
    status.textContent = live ? (off ? 'طلبت إيقاف المشاركة.' : 'تسمح إعداداتك بالمشاركة بعد إشعار الخصوصية.')
      : off ? 'تفضيل جهازك يمنع المشاركة عند تفعيل القياس.' : 'يمكنك منع المشاركة مسبقًا إذا فُعّل القياس لاحقًا.';
    action.textContent = off ? 'ألغِ منع المشاركة' : 'امنع المشاركة على هذا الجهاز';
    action.dataset.stopped = String(off);
  }
  const action = button(row, '', () => {
    const allow = action.dataset.stopped === 'true';
    const saved = setSharing(store, allow, navigator.globalPrivacyControl === true);
    G.events.emit('counts:enabled');
    refresh();
    if (!saved) status.textContent = allow ? 'تعذّر حفظ التفضيل. تحقّق من مساحة التخزين وحاول مرة ثانية.'
      : 'أُوقفت المشاركة في هذه الصفحة. تعذّر حفظ الخيار للزيارة التالية.';
  });
  refresh();
}
