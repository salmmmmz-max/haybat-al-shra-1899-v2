/**
 * Chapter registry. CHAPTERS[n - 1] is chapter NUMBER n — the number the save (`save.data.chapter`), the director
 * (`startChapter(n)`), the tests (`bot.run(n, …)`) and the URL (`?ch=n`) use. Numbers never change once given:
 *   1 «الوضحا/الأثر» · 2 «المسير» · 3 «ليلة سهيل» · 4 «حقّ الملح» · 5 «الهيبة» · 6 the cold open «الافتتاحية» · 7 «الفزعة».
 * Story order is ORDER (phase 2: the cold open first, the raid between ch3 and ch4), not the array order:
 *   nextChapter(n) → the number played after n (0 after the last) · storyPos(n) → 0-based position in ORDER ·
 *   displayNum(n) → the chapter's number as the player sees it (the cold open has none: 0).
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
export const ORDER = [6, 1, 2, 3, 7, 4, 5];
export const COLD_OPEN = 6;
export const FIRST_CHAPTER = ORDER[0];
export const LAST_CHAPTER = ORDER[ORDER.length - 1];
export const storyPos = n => ORDER.indexOf(n);
export const nextChapter = n => { const i = ORDER.indexOf(n); return i >= 0 && i < ORDER.length - 1 ? ORDER[i + 1] : 0; };
export const displayNum = n => (n === COLD_OPEN ? 0 : ORDER.slice(0, Math.max(0, ORDER.indexOf(n)) + 1).filter(x => x !== COLD_OPEN).length);
