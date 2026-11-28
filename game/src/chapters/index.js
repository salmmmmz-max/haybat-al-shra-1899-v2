/**
 * Chapter registry. CHAPTERS[n - 1] is chapter NUMBER n — the number the save (`save.data.chapter`), the director
 * (`startChapter(n)`), the tests (`bot.run(n, …)`) and the URL (`?ch=n`) use. Numbers never change once given:
 *   1 «الوضحا/الأثر» · 2 «المسير» · 3 «ليلة سهيل» · 4 «حقّ الملح» · 5 «الهيبة» · 6 the cold open «الافتتاحية» · 7 «الفزعة».
 * Story order is ORDER (phase 2: the cold open first, the raid between ch3 and ch4), not the array order:
 *   nextChapter(n) → the number played after n (0 after the last) · storyPos(n) → 0-based position in ORDER ·
 *   displayNum(n) → the chapter's number as the player sees it (the cold open has none: 0). Chapters marked `stub: true`
 *   (placeholders) are skipped by all of these, so a build with stubs plays and numbers exactly the written chapters.
 * `save.data.unlocked` counts story POSITIONS (save v2): unlocked = 3 → ORDER[0..2] are open.
 */
import { LEVELS } from './levels.js';
import { addStory } from '../content/story.ar.js';

/**
 * p2_pacing (boot size): the chapter CODE is loaded on demand — `loadChapter(n)` (an ESM dynamic import per chapter module: a lazy
 * chunk in the production build, esbuild `splitting`; inlined in the harness / unit tests). The registry keeps only the static
 * metadata the director, chapter select and the tests need before a chapter's code is here: id, index, level, assets, sky, lst,
 * survival, stub. `loadChapter` merges the module's definition INTO the same object, so after it resolves `CHAPTERS[n - 1]` is the
 * full chapter (setup, beats). The director loads it while the level loads; the next chapter's code is fetched with its assets.
 * p5_smooth S4: each chapter module carries its own lines and text (`strings`, content/story/<chapter>.ar.js) — merged into STORY here,
 * so the PF-01 prefetch (main.js loadChapter) and every retry fetch them with the code; boot keeps only the shared story keys.
 * tests/unit/chapters.test.js checks that every module agrees with its metadata.
 */
const S0 = { thirst: 100, sips: 0, drain: false };
/** @type {any[]} */
export const CHAPTERS = [
  { id: 'ch1', index: 1, assets: 'ch1', level: LEVELS.camp, sky: 'dawn', lst: undefined, survival: S0 },
  { id: 'ch2', index: 2, assets: 'ch2', level: LEVELS.jal, sky: 'noon', lst: undefined, survival: { thirst: 55, sips: 1, drain: true } },
  { id: 'ch3', index: 3, assets: 'ch3', level: LEVELS.jal, sky: 'night', lst: 18.0, survival: S0 },
  { id: 'ch4', index: 4, assets: 'ch4', level: LEVELS.haya, sky: 'morning', lst: undefined, survival: { thirst: 36, sips: 1, drain: true } },
  { id: 'ch5', index: 5, assets: 'ch5', level: LEVELS.haya, sky: 'night', lst: undefined, survival: S0 },
  { id: 'ch0', index: 6, assets: 'coldopen', level: LEVELS.haya, sky: 'night', lst: undefined, survival: S0 },
  { id: 'raid', index: 7, assets: 'combat', level: LEVELS.jal, sky: 'dawn', lst: undefined, survival: S0 },
];
const IMPORT = [() => import('./ch1.js'), () => import('./ch2.js'), () => import('./ch3.js'), () => import('./ch4.js'), () => import('./ch5.js'),
  () => import('./ch0.js'), () => import('./raid.js')];
const loading = new Map();
/** the full chapter definition of number n (loads its code once; a failed fetch is retried on the next call) */
export function loadChapter(n) {
  const meta = CHAPTERS[n - 1];
  if (!meta) return Promise.resolve(null);
  if (meta.beats) return Promise.resolve(meta);
  if (!loading.has(n)) {
    // p5_smooth S4: the chapter's lines and text come in the same chunk (its `strings`): merged into STORY before anything can use them
    loading.set(n, IMPORT[n - 1]().then(m => { addStory(m.default.strings); Object.assign(meta, m.default); return meta; }, e => { loading.delete(n); throw e; }));
  }
  return loading.get(n);
}
/** every chapter's code (dev tools, tests) */
export const loadAllChapters = () => Promise.all(CHAPTERS.map((c, i) => loadChapter(i + 1)));
// unsplit bundles (the harness, node tests) have every chapter in the bundle: make them complete at once, as before the split
if (typeof __SPLIT__ === 'undefined' || !__SPLIT__) loadAllChapters().catch(e => console.error('[chapters] load failed', e));
export const ORDER = [6, 1, 2, 3, 7, 4, 5];              // the full story order; save positions (`unlocked`) count in it
export const COLD_OPEN = 6;
/** a chapter def with `stub: true` (a scaffold placeholder not written yet) is skipped everywhere: never played, never listed */
export const isLive = n => !!CHAPTERS[n - 1] && !CHAPTERS[n - 1].stub;
export const PLAY = ORDER.filter(isLive);                // what is played and listed, in story order
export const FIRST_CHAPTER = PLAY[0];
export const LAST_CHAPTER = PLAY[PLAY.length - 1];
export const storyPos = n => ORDER.indexOf(n);
/** the next live chapter after n in story order (also from a stub started directly by number), 0 after the last */
export const nextChapter = n => { for (let i = ORDER.indexOf(n) + 1; i > 0 && i < ORDER.length; i++) if (isLive(ORDER[i])) return ORDER[i]; return 0; };
/** chapter select: n is open when its story position is within `unlocked` (save v2 counts positions) — the first LIVE chapter is
 *  always open, wherever it sits in ORDER (a fresh save has unlocked = 1 = position 0, which is a stub while the cold open is unwritten) */
export const isUnlocked = (n, unlocked) => isLive(n) && storyPos(n) + 1 <= Math.max(unlocked || 1, storyPos(FIRST_CHAPTER) + 1);
/** the chapter number the player sees (counts live chapters only; the cold open has none: 0) */
export const displayNum = n => (n === COLD_OPEN || !isLive(n) ? 0 : PLAY.slice(0, PLAY.indexOf(n) + 1).filter(x => x !== COLD_OPEN).length);
