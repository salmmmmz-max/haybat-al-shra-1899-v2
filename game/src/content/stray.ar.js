/** World-only text for the seeded stray. Result is a local performance, not a grant. */
const request = 'شردت لي ناقة. آخر ما شفت جرّتها عند باب المراح.';
export default {
  talk: {
    'w.stray.missing': [['fuhaid', request]],
    'w.stray.returned': [['fuhaid', 'بيّض الله وجهك، هذي هي.']],
  },
  text: {
    'w_stray.bounds': 'الأثر داخل ديار المضرب.',
    'w.stray.follow': 'اتبع الجرّة من المراح. {eye} عشان تبيّن الطبعات.',
    'w.stray.holdEye': 'علّق على زر العين',
    'w.stray.tapEye': 'انقر زر العين مرّة',
    'w.stray.defer': 'أجّل الشارد وارجع للمضرب',
    'w.stray.deferred': 'محاولتك محفوظة. تقدر تكمّل الشارد من «يومي في المضرب».',
    'w.stray.next': 'كمّل على جرّة الشارد',
    'w.stray.askFuhaid': 'اسأل فهيد عن الشارد',
    'w.stray.request': 'فهيد يقول «' + request + '»',
    'w.stray.record': 'هدّيت الشارد. تقدر تطلب من فهيد أثر جديد.',
    'w.stray.read': 'افتح العين ونزّل نظرك للطبعتين. {clue}',
    'w.stray.wolfClue': 'للذيب أربع أصابع. دوّر الخفّ المشقوق.',
    'w.stray.oldClue': 'اتبع الطبعة اللي حدّها بيّن. القديمة طمسها السافي.',
    'w.stray.badWolf': 'هذي أربع أصابع ذيب. ردّ للمفترق وشف شقّ الخفّ.',
    'w.stray.badOld': 'أثر قديم، طمسه السافي. ردّ للطبعة الطريّة.',
    'w.stray.recover': 'ردّ للعلامة وافتح العين تلقى الجرّة.',
    'w.stray.findFork': 'ردّ للعلامة عند المفترق وشف الطبعتين.',
    'w.stray.back': 'الرجوع لآخر مفترق',
    'w.stray.sheltered': 'هذا خفّها… الجرّة مكملة من هنا.',
    'w.stray.final': 'اتبع آخر الجرّة لين تلقى الشارد',
    'w.stray.catch': 'تهدئة الشارد',
    'w.stray.saveGoal': 'هدأ الشارد. أعد حفظ النتيجة عنده.',
    'w.stray.retrySave': 'احفظ النتيجة',
    'w.stray.result': 'ردّيت الشارد لفهيد · الوقت {time} · الأخطاء {errors}',
  },
};
