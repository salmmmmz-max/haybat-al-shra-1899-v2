/**
 * World entry text (S1-WORLD) — merged into STORY by systems/world.js (addStory). Keys: w.* (world mode), w_free.* / w_sleep.* (the
 * region's beats; `<beat>.bounds` is the director's turn-back line at the circle's edge), w.tester.* (the tester panel).
 */
export default {
  text: {
    'w_free.bounds': 'ارجع للمضرب، ما ورا هذا إلا الخلا',
    'w.guide.lookout': 'اقصد الرجم فوق مرقب المضرب',
    'w.guide.sleep': 'ارجع لنار المضرب للمبيت',
    'w.lookout.retry': 'ما انحفظت الزيارة. ابتعد عن الرجم وارجع له.',
    'w.sleep.retry': 'ما انحفظ المبيت. تقدر تعيد المحاولة عند النار.',
    'w.task.lookout.done': 'وصلت مرقب المضرب',
    'w.label.sleep': 'نم عند النار',
    'w.night.arrival': 'ليلة الوصول — المضرب نايم والنار باقية',
    'w.morning.1': 'صباح اليوم الأول', 'w.morning.2': 'صباح اليوم الثاني', 'w.morning.3': 'صباح اليوم الثالث',
    'w.morning.n': 'صباح اليوم {n}',
    'w.saveFailed': 'ما قدرنا نحفظ العالم على هالجهاز — بنحاول مرة ثانية',
    'w.version': 'العالم · نسخة {b}',
    'w.menu.title': 'العالم', 'w.menu.continue': 'أكمل العالم',
    'w.resume.night': 'اتجه لنار مانع.',
    'w.resume.fire': 'مانع قدّم لك الما. خذ شربتك.',
    'w.resume.name': 'اختر اسمك وشكلك عند النار.',
    'w.resume.pen': 'رح للمراح وشف قيد الوضحا.',
    'w.resume.legacy': 'تقدر تبدأ «ضيف الليل» من لوحة «يومي في المضرب».',
    'w.resume.lookout': 'زر المرقب عند الرجم جنوب غربي المضرب.',
    'w.resume.stray': 'ابدأ «الشارد» من لوحة «يومي في المضرب».',
    'w.resume.first': 'الشارد · خذ جرّته من المراح للمفترق الأول.',
    'w.resume.fork': 'الشارد · ردّ لعلامة المفترق وشف الطبعتين.',
    'w.resume.second': 'الشارد · كمّل على الجرّة للمفترق الثاني.',
    'w.resume.free': 'خلصت أعمال اليوم. تقدر تسرح حول المضرب.',
    'w.tester.title': 'سطر المختبر',
    'w.tester.partial': 'العينة {n} من ١٠٢٤ إطار لعب. كمّل اللعب وافتح السطر مرة ثانية.',
    'w.tester.full': 'من آخر ١٠٢٤ إطار لعب، ٩٥٪ أخذت {ms} ملّي ثانية أو أقل.',
    'w.tester.battery': 'وضع التوفير شغّال (٣٠ إطار/ث).',
    'w.tester.explain': 'هذا السطر فيه أوقات المشاهد والتلميحات وخطوات المساعدة وسرعة الإطار ورقم النسخة بس، بلا اسم ولا رقم جهاز، وما يطلع من جهازك إلا إذا نسخته وأرسلته بنفسك.',
    'w.tester.copy': 'انسخ السطر', 'w.tester.copied': 'انتسخ ✓', 'w.tester.close': 'إغلاق', 'w.tester.building': 'لحظة…',
    'w.tester.manual': 'ما انسخ تلقائيًا: حدّد السطر وانسخه بيدك',
  },
};
