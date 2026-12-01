/**
 * World entry text (S1-WORLD) — merged into STORY by systems/world.js (addStory). Keys: w.* (world mode), w_free.* / w_sleep.* (the
 * region's beats; `<beat>.bounds` is the director's turn-back line at the circle's edge), w.tester.* (the tester panel).
 */
export default {
  text: {
    'w_free.bounds': 'ارجع للمضرب، ما ورا هذا إلا الخلا',
    'w.task.lookout.done': 'وصلت مرقب المضرب',
    'w.label.sleep': 'نم عند النار',
    'w.night.arrival': 'ليلة الوصول — المضرب نايم والنار باقية',
    'w.morning.1': 'صباح اليوم الأول', 'w.morning.2': 'صباح اليوم الثاني', 'w.morning.3': 'صباح اليوم الثالث',
    'w.morning.n': 'صباح اليوم {n}',
    'w.saveFailed': 'ما قدرنا نحفظ العالم على هالجهاز — بنحاول مرة ثانية',
    'w.version': 'العالم · نسخة {b}',
    'w.menu.title': 'العالم', 'w.menu.continue': 'أكمل العالم',
    'w.tester.title': 'سطر المختبر',
    'w.tester.explain': 'هذا السطر فيه أوقات المشاهد والتلميحات وخطوات المساعدة وسرعة الإطار ورقم النسخة بس، بلا اسم ولا رقم جهاز، وما يطلع من جهازك إلا إذا نسخته وأرسلته بنفسك.',
    'w.tester.copy': 'انسخ السطر', 'w.tester.copied': 'انتسخ ✓', 'w.tester.close': 'إغلاق', 'w.tester.building': 'لحظة…',
    'w.tester.manual': 'ما انسخ تلقائيًا: حدّد السطر وانسخه بيدك',
  },
};
