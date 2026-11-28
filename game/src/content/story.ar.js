/**
 * هيبة الصحراء — ١٨٩٩ · النصّ الكامل (السيناريو والحوار والنصوص)
 *
 * Screenplay data. Index of every id / key and the readable screenplay: docs/SCRIPT.md (generated from the same source).
 * p5_smooth S4: this file holds what boot needs (names, shared keys, the recap card); each chapter's
 * cards, talk and text are in content/story/<chapter>.ar.js (c0 = the cold open, c1…c5, raid), loaded with that chapter's chunk
 * (addStory below).
 * Speech = Najdi/Bedouin dialect. Cards, narrator lines, objectives, explicit hints (hint2), labels and prompts = simple فصحى.
 *
 * names  speakerId → display name ('' = narrator, no name plate)
 * cards  chapter title cards (c1…c5) + narration cards
 * talk   '<beatId>.<moment>' → [[speakerId, line], …]   ≤ 6 lines, each ≤ 110 characters (blocking dialogue)
 *        '<beatId>.bark.<n>'  → one in-play line ≤ 45 characters (non-blocking toast, d.bark)
 * text   '.obj' ≤ 42 · '.hint1' / '.hint2' ≤ 80 · '.label.*' ≤ 16 · '.prompt.*' ≤ 60 · '.choice.*' ≤ 38 · '.ask' ≤ 60
 *        '.toast.*' / '.circle' / '.lostN' ≤ 60 · '.fail.*' ≤ 80 · '<chapter>.bounds' ≤ 60 · 'c5_end.*' ≤ 60
 *        sub-steps of a beat: '<beatId>.<step>.obj' with '<beatId>.<step>.hint1|hint2' (objectives.set derives the hint keys)
 */
export const STORY = {
  names: { dhari: 'ضاري', mani: 'الشيخ مانع', misfer: 'مسفر', moudi: 'موضي', fuhaid: 'فهيد', jaber: 'جابر', thamer: 'الشيخ ثامر', rider: 'رجل من ربع ثامر', narrator: '',
    leader: 'عقيد الغزو', raider: 'رجل من الغزو' },   // p2_raid

  // p5_smooth S4: the cards (chapter titles, narration) load with the chapter that shows them (content/story/<chapter>.ar.js)
  cards: {
  },

  // p5_smooth S4 (boot size): the lines (talk) and the chapter text load with each chapter's chunk — content/story/<chapter>.ar.js,
  // merged here by addStory() when chapters/index.js loadChapter brings the chapter's code. Boot keeps the names, the cards, the shared
  // keys, the recap card «السالفة» and the grandfather's offer (the ending screen's summary lines c5_end.sum.* come with chapter 5,
  // the only way to that screen; menus.showEnding falls back to ui.recap.generic, never a raw key).
  talk: {},

  text: {
    // ════ مشترك — Shared keys — used by any chapter ════
    'label.talk': 'كلّمه',
    'label.inspect': 'افحص',
    'label.mount': 'اركب',
    'label.dismount': 'انزل',
    'label.steady': 'اثبُت',
    'label.drink': 'اشرب',
    'label.take': 'خذ',
    'label.sit': 'اجلس',
    'prompt.confirm': 'اضغط مطوّلًا على اختيارك لتثبيته',
    'prompt.drink': 'اضغط مطوّلًا على القربة لتشرب',
    'thirst.toast.40': 'جفّ ريقك… والماء أمانة.',
    'thirst.toast.30': 'اشتدّ العطش… وغامت الأرض في عينيك.',
    'thirst.toast.15': 'خارت قواك… لم يبقَ في رجليك ركض.',
    'thirst.toast.mirage': 'لمعة ماء تتراقص في الأفق…',                       // p2_pacing: the heat-haze mirage (survival.js, below 20)
    'thirst.toast.mirage.gone': 'سراب… والعطش يُري العين ما تشتهي.',
    'fail.thirst.giver': 'أظلمت الدنيا في عينيك… ثم برد الماء على شفتيك. سقاك أهلك ممّا بقي لهم.',
    'fail.thirst.self': 'غلبك العطش فسقطت… سقاك جدّك من نصيبه وقال: الركض يشرب الما يا وليدي.',
    'fail.thirst.alone': 'هويتَ عن ظهر الوضحا… فناخت تُظِلّك حتى أفقت عند آخر رجم.',

    // --- p4_combat ---
    // E4-06 «السالفة»: the card on every continue — two lines, Najdi: where you are · what is at stake (per chapter number;
    // a beat may override with 'recap.<beatId>.where|stake')
    'recap.6.where': 'فوق النفود، عند مخيّم ربع ثامر… والليل ساكن.',
    'recap.6.stake': 'ست بنادق تراقبك… وكل خطوة لها حساب.',
    'recap.1.where': 'المراح عند البير، والفجر توّه طالع.',
    'recap.1.stake': 'البير ينشف… والوضحا شاردة، ولازم ترجع.',
    'recap.2.where': 'على درب المسير، والقايلة حامية.',
    'recap.2.stake': 'الماي قليل والدرب طويل… والعجاج جاي.',
    'recap.3.where': 'ذرا الجال، والليل بلا قمر.',
    'recap.3.stake': 'الذيابة حول النار… ودرب بكرة تدلّه النجوم.',
    'recap.7.where': 'شعيب شرق الجال، مع أول الضو.',
    'recap.7.stake': 'الغزو خذوا الحلال… والفزعة ما تنتظر.',
    'recap.r_duel.where': 'وسط الشعيب، قدّام عقيد الغزو.',
    'recap.r_duel.stake': 'اقرأ سيفه قبل لا تضرب… والحلال وراه.',
    'recap.4.where': 'على درب أم الحيا، والشمس فوق الراس.',
    'recap.4.stake': 'العطش يشتد… والماي عند أم الحيا، ودونه بنادق.',
    'recap.5.where': 'عند بير أم الحيا، والليل ماشي للفجر.',
    'recap.5.stake': 'ما معك إلا هيبتك… وكلمتك قدّام الشيخ ثامر.',
    // E4-02: the grandfather offers «قصة» after the third defeat in one fight (shown with his name plate)
    'p4.offer.line': 'يا وليدي، السيف ما يعيبه الصبر… خفّفها على روحك، والهيبة ما تنقص.',
  },
};

/** merge a chapter's lines and text (content/story/<chapter>.ar.js) into STORY (G.story) — once, when the chapter's code loads */
export function addStory(part) { if (!part) return; Object.assign(STORY.talk, part.talk); Object.assign(STORY.text, part.text); if (part.cards) Object.assign(STORY.cards, part.cards); }
export default STORY
