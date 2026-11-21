// p2_pacing (boot size): the chapter registry carries static metadata only; each chapter's code is a lazy module. Every module must
// agree with its metadata (the director reads level / assets / survival / sky / lst before the code arrives), and loadChapter merges
// the module into the same registry object.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS, loadChapter } from '../../src/chapters/index.js';

const FILES = ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch0', 'raid'];

test('every chapter module agrees with the registry metadata', async () => {
  for (let i = 0; i < FILES.length; i++) {
    const mod = (await import(`../../src/chapters/${FILES[i]}.js`)).default, meta = CHAPTERS[i];
    for (const k of ['id', 'index', 'assets', 'sky', 'lst']) assert.equal(meta[k], mod[k], `${FILES[i]}.${k}`);
    assert.equal(meta.level, mod.level, `${FILES[i]}.level`);
    assert.deepEqual({ ...meta.survival }, { ...mod.survival }, `${FILES[i]}.survival`);
    assert.equal(!!meta.stub, !!mod.stub, `${FILES[i]}.stub`);
  }
});

test('loadChapter merges the module into the registry object (same identity, beats present)', async () => {
  const before = CHAPTERS[1], def = await loadChapter(2);
  assert.equal(def, before);
  assert.ok(Array.isArray(def.beats) && def.beats.length > 0);
  assert.equal(await loadChapter(99), null);
});
