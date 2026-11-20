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
import ch1 from './ch1.js';
import ch2 from './ch2.js';
import ch3 from './ch3.js';
import ch4 from './ch4.js';
import ch5 from './ch5.js';
import ch0 from './ch0.js';
import raid from './raid.js';

/** @type {any[]} */
export const CHAPTERS = [ch1, ch2, ch3, ch4, ch5, ch0, raid];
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
