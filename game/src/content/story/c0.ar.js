/**
 * هيبة الصحراء — ١٨٩٩ · Ch0 «الافتتاحية» (the cold open, chapter number 6): its lines (talk) and text, in the format of ../story.ar.js (see there).
 * p5_smooth S4: loaded with the chapter's own chunk (chapters/ch0.js imports it; chapters/index.js loadChapter merges it into STORY).
 */
export default {
  cards: {
    c0_title: { num: '', title: 'هيبة الصحراء', sub: '' },
    c0_before: { num: '', title: '', sub: 'قبل ثلاث ليالٍ…' },
    intro: { num: '', title: 'الربع الخالي', sub: 'صيف ١٨٩٩م — ١٣١٧هـ' },
  },
  talk: {
    // ════ Ch0 «الافتتاحية» (cold open) — L3 at night. ════
    // ── c0_walk
    'c0_walk.bark.stop': [['rider', 'وقّف!']],

  },
  text: {
    'recap.6.where': 'فوق النفود، عند مخيّم ربع ثامر… والليل ساكن.',
    'recap.6.stake': 'ست بنادق تراقبك… وكل خطوة لها حساب.',
    // ════ Ch0 «الافتتاحية» (cold open) — L3 at night. ════
    // ── c0_walk
    'c0_walk.obj': 'انزل إليهم',
    'c0_walk.prompt.walk': 'ادفع إبهامك الأيسر إلى الأمام… وانزل إليهم',
    'c0_walk.prompt.walk.kb': 'اضغط سهم الأمام… وانزل إليهم',
    'c0_walk.label.skip': 'تجاوز',

  },
};
