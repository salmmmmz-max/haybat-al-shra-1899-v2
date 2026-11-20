// Phase 2 scaffold: chapter numbers stay fixed, story order is ORDER, stubs are skipped, saves migrate (v1 → v2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS, ORDER, PLAY, FIRST_CHAPTER, LAST_CHAPTER, nextChapter, storyPos, displayNum, isLive, isUnlocked, COLD_OPEN } from '../../src/chapters/index.js';
import { V1_UNLOCKED } from '../../src/core/save.js';

test('registry: numbers 1–5 keep their chapters, 6 = cold open, 7 = raid', () => {
  assert.deepEqual(CHAPTERS.map(c => c.id), ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch0', 'raid']);
  CHAPTERS.forEach((c, i) => assert.equal(c.index, i + 1, `${c.id}.index`));
  assert.deepEqual(ORDER, [6, 1, 2, 3, 7, 4, 5]);
  assert.deepEqual([...ORDER].sort(), [1, 2, 3, 4, 5, 6, 7]);
});

test('story order: live chapters in ORDER, stubs skipped by next/first/last/displayNum', () => {
  assert.deepEqual(PLAY, ORDER.filter(isLive));
  for (const n of [1, 2, 3, 4, 5]) assert.ok(isLive(n), `chapter ${n} is written`);
  const seq = []; for (let n = FIRST_CHAPTER; n; n = nextChapter(n)) seq.push(n);
  assert.deepEqual(seq, PLAY);
  assert.equal(LAST_CHAPTER, 5);
  const shown = PLAY.map(displayNum).filter(Boolean);
  assert.deepEqual(shown, shown.map((_, i) => i + 1), 'displayed numbers are 1..n without gaps');
  assert.equal(displayNum(COLD_OPEN), 0);
  for (const n of ORDER) if (!isLive(n)) assert.equal(displayNum(n), 0, `stub ${n} has no number`);
  // a stub started directly by number hands over to the next live chapter
  assert.equal(nextChapter(7), 4); assert.equal(nextChapter(6), 1);
  assert.equal(storyPos(7), 4);
});

test('the full order (no stubs): cold open → 1 → 2 → 3 → raid → 4 → 5, numbered 1..6', () => {
  const live = () => true, next = n => { const i = ORDER.indexOf(n); return i < ORDER.length - 1 ? ORDER[i + 1] : 0; };
  const seq = []; for (let n = ORDER.find(live); n; n = next(n)) seq.push(n);
  assert.deepEqual(seq, [6, 1, 2, 3, 7, 4, 5]);
});

test('shared levels stay shared in story order (no reload ch3 → raid, ch4 → ch5)', () => {
  const lvl = n => CHAPTERS[n - 1].level.id;
  assert.equal(lvl(3), lvl(7)); assert.equal(lvl(4), lvl(5)); assert.equal(lvl(6), lvl(4));
});

test('save v2: v1 unlocked counts map to the same open chapters', () => {
  for (let k = 1; k <= 5; k++) {
    const open = ORDER.slice(0, V1_UNLOCKED[k]);
    for (let c = 1; c <= k; c++) assert.ok(open.includes(c), `v1 unlocked ${k}: chapter ${c} still open`);
    assert.equal(ORDER[V1_UNLOCKED[k] - 1], k, `v1 unlocked ${k}: the last open position is chapter ${k}`);
  }
});

test('chapter select: a fresh save (unlocked 1) opens the first live chapter only; chapter ends open the next', () => {
  assert.ok(isUnlocked(FIRST_CHAPTER, 1), 'the first live chapter is open on a fresh save');
  for (const n of PLAY.slice(1)) assert.ok(!isUnlocked(n, 1), `chapter ${n} locked on a fresh save`);
  // what director.js writes at the end of each chapter: storyPos(next) + 1
  let unlocked = 1;
  for (let n = FIRST_CHAPTER; n; n = nextChapter(n)) {
    assert.ok(isUnlocked(n, unlocked), `chapter ${n} open when it is reached`);
    const nn = nextChapter(n); unlocked = Math.max(unlocked, storyPos(nn || n) + 1);
  }
  for (const n of PLAY) assert.ok(isUnlocked(n, unlocked), `chapter ${n} open after the story`);
  for (const n of ORDER) if (!isLive(n)) assert.ok(!isUnlocked(n, 7), `stub ${n} never listed as open`);
});
