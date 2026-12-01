/** World S2, owner-approved night/fire/well lines. Stage and actor IDs live only in the world entry. */
const guestOpeningStrings = {
  names: { guest: 'الضيف' },
  cards: {
    w_guest_place: { num: '', title: 'الربع الخالي — صيف ١٨٩٩م', sub: '' },
    w_guest_dawn: { num: '', title: 'الفجر', sub: '' },
  },
  text: {
    'w_night.obj': 'نار مانع',
    'w_fire.choice.drink': 'أشرب لين أرتوي',
    'w_fire.choice.half': 'أردّ نص الطاسة',
    'w_name.introduce': 'سمّني {name}.',
    'w_well.obj': 'الوضحا عند بير مانع',
  },
  talk: {
    'w_night.bark.guard': [['misfer', 'وقّف! من الرجّال؟']],
    'w_night.bark.guest': [['guest', 'عابر سبيل. شفت ناركم وقلت آخذ لي شربة.']],
    'w_night.bark.mani': [['mani', 'يا مسفر، وسّع له. حيّ الله من جانا.']],
    'w_fire.offer': [['mani', 'سمّ. الما عندك، والتمر قرّبه منك.']],
    'w_name.drink': [['guest', 'الله يسقيك يا طويل العمر.']],
    'w_name.half': [['guest', 'كفاني. خلّ الباقي للي يجي عقب.']],
    'w_name.ask': [['mani', 'حيّاك. وش نسمّيك؟']],
    'w_name.watch': [['dhari', 'حلالنا قريب. إن سمعت له حسّ، نبّهني.']],
    'w_well.bucket': [
      ['misfer', 'هذا اللي عطتنا البير من الصبح.'],
      ['mani', 'بها نَفَس… ولو إنّ ماها كدر.'],
    ],
    'w_well.green': [
      ['mani', 'ريحة عشب أخضر. وين لقيتها؟'],
      ['guest', 'جنوب، ورا الحزم. تحت الصخر خضار توّه طالع.'],
    ],
    'w_well.scouts': [
      ['mani', 'يا مسفر، خلّ اثنين يردّون لنا خبر الجنوب.'],
      ['misfer', 'أبشر. يروحون مع برد الصبح.'],
    ],
    'w_well.hospitality': [['mani', 'ضيفنا له ثلاث ليالٍ… ونقعد لين يرجع الرواد.']],
  },
};
export default guestOpeningStrings;
