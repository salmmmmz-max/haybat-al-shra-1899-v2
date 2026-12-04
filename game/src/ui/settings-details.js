// The settings subpanels share the existing layer, back gesture, focus and input controls.
import { onPress } from './dom.js';
import { showSaveCode } from './save-code-panel.js';
import { showCountPreference } from './count-panel.js';

export function openDetail(G, id, from, opener, { screens, layer, panel, backBtn, open, close, btn, chLabel, loadChapter, h, cue }) {
  const sheet = screens[id] || layer(id, 'dim');
  sheet.replaceChildren();
  const view = panel(sheet, opener.textContent);
  const back = () => {
    if (!sheet.classList.contains('on')) return false;
    close(id);
    open(from, true);
    opener.focus({ preventScroll: true });
    return true;
  };
  backBtn(view.p, back).setAttribute('aria-label', G.t(from === 'settings' ? 'ui.settings' : 'ui.paused'));
  if (id === 'code') showSaveCode(G, view.body, btn, chLabel, loadChapter, h);
  else if (id === 'counts') showCountPreference(G, view.body, btn, h);
  else showControls(G, view.body, h, cue);
  close(from); open(id);
  return back;
}

function showControls(G, body, h, cue) {
  const rows = [
    ['المشي والركض', 'اسحب في يسار الشاشة للمشي. أبعد إبهامك عن مركز العصا للركض.', 'تحرّك بالأسهم أو WASD واضغط Shift للركض.', 'تحرّك بالعصا اليسرى وأمسك RB أو R1 للركض.'],
    ['النظر', 'اسحب في يمين الشاشة لتلتفت.', 'اسحب بالزر الأيسر للفأرة لتلتفت.', 'حرّك العصا اليمنى لتلتفت.'],
    ['التفاعل', 'اضغط زر الفعل حين يظهر قرب ما تودّ فحصه أو استخدامه.', 'اضغط E حين يظهر اسم الفعل.', 'اضغط A أو × حين يظهر اسم الفعل.'],
  ];
  if (!G.sys.world || G.sys.combat?.active?.id === 'sand-line') rows.push(
    ['القتال', 'اضغط «اضرب» للهجوم، وأمسك «صدّ» للحراسة. اضغط «تنحَّ» أو اسحب سريعًا على اليمين للتفادي.', 'اضغط J للهجوم، وأمسك K للحراسة، واضغط مفتاح المسافة للتفادي.', 'اضغط X أو □ للهجوم، وأمسك B أو ○ للحراسة. اضغط A أو × للتفادي.'],
    ['ردّ مع خطوة', 'بعد صدّ أو تنحٍّ محكم، حرّك العصا يمين أو يسار واضغط «رُدّ». للردّ من مكانك اترك العصا.', 'بعد دفاع محكم، أمسك A أو D واضغط J للردّ مع خطوة.', 'بعد دفاع محكم، مِل بالعصا اليسرى جانبًا واضغط X أو □ للردّ مع خطوة.'],
    ['تقنيات السيف', 'اضغط «اكسر» لكسر حراسة الخصم القريب. بعد صدّ أو تنحٍّ محكم، اختر «رُدّ» للضرب بالسيف أو «ادفع» لفتح مسافة.', 'اضغط L لكسر الحراسة. بعد صدّ أو تنحٍّ محكم، اضغط J للردّ بالسيف أو L للدفع.', 'اضغط LT أو L2 لكسر الحراسة. بعد صدّ أو تنحٍّ محكم، اضغط X أو □ للردّ بالسيف، أو الزناد الأيسر للدفع.'],
  );
  const chooser = h('div', 'seg guide-device', body);
  chooser.setAttribute('role', 'group'); chooser.setAttribute('aria-label', 'وسيلة التحكم');
  const list = h('dl', 'guide-list', body);
  const buttons = ['باللمس', 'بلوحة المفاتيح', 'بيد التحكم'].map((label, i) => {
    const button = h('button', '', chooser, label);
    onPress(button, () => select(i));
    return button;
  });
  function select(i) {
    buttons.forEach((b, n) => { b.classList.toggle('on', i === n); b.setAttribute('aria-pressed', String(i === n)); });
    list.replaceChildren();
    for (const row of rows) { h('dt', '', list, row[0]); h('dd', '', list, row[i + 1]); }
    cue(body);
  }
  select(G.input.device === 'touch' ? 0 : G.input.device === 'gamepad' ? 2 : 1);
}
