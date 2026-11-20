// Phase 2 scaffold: chapter numbers stay fixed, story order is ORDER, saves migrate (v1 → v2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS, ORDER, FIRST_CHAPTER, LAST_CHAPTER, nextChapter, storyPos, displayNum, COLD_OPEN } from '../../src/chapters/index.js';
import { FIRST_CHAPTER as SAVE_FIRST, V1_UNLOCKED } from '../../src/core/save.js';

test('registry: numbers 1–5 keep their chapters, 6 = cold open, 7 = raid', () => {
  assert.deepEqual(CHAPTERS.map(c => c.id), ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch0', 'raid']);
  CHAPTERS.forEach((c, i) => assert.equal(c.index, i + 1, `${c.id}.index`));
  assert.equal(ORDER.length, CHAPTERS.length);
  assert.deepEqual([...ORDER].sort(), [1, 2, 3, 4, 5, 6, 7]);
});

test('story order: cold open → ch1 → ch2 → ch3 → raid → ch4 → ch5', () => {
  assert.equal(FIRST_CHAPTER, COLD_OPEN);
  const seq = []; for (let n = FIRST_CHAPTER; n; n = nextChapter(n)) seq.push(n);
  assert.deepEqual(seq, [6, 1, 2, 3, 7, 4, 5]);
  assert.equal(LAST_CHAPTER, 5);
  assert.deepEqual(ORDER.map(displayNum), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(storyPos(7), 4);
});

test('shared levels stay shared in story order (no reload ch3 → raid, ch4 → ch5)', () => {
  const lvl = n => CHAPTERS[n - 1].level.id;
  assert.equal(lvl(3), lvl(7)); assert.equal(lvl(4), lvl(5)); assert.equal(lvl(6), lvl(4));
});

test('save v2: constants match the registry; v1 unlocked counts map to the same open chapters', () => {
  assert.equal(SAVE_FIRST, FIRST_CHAPTER);
  for (let k = 1; k <= 5; k++) {
    const open = ORDER.slice(0, V1_UNLOCKED[k]);
    for (let c = 1; c <= k; c++) assert.ok(open.includes(c), `v1 unlocked ${k}: chapter ${c} still open`);
    assert.equal(ORDER[V1_UNLOCKED[k] - 1], k, `v1 unlocked ${k}: the last open position is chapter ${k}`);
  }
});
