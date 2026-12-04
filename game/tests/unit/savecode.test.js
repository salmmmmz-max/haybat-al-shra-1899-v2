import test from 'node:test';
import assert from 'node:assert/strict';
import { createSave, readStory, STORY_KEY, STORY_BACKUP } from '../../src/core/save.js';
import { freshWorld, WORLD_KEY } from '../../src/systems/worldsave.js';
import { decode, encode, TYPES, PREFIX } from '../../src/systems/codec.js';
import { exportProgress, readCode, replaceProgress, previousProgress } from '../../src/systems/savecode.js';

function storage() {
  const map = new Map();
  return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
}
const storyGame = { sys: {}, save: { readStory } }, worldGame = { sys: { world: true } };
const mid = { v: 2, chapter: 3, beat: 'c3_fire', unlocked: 4, flags: { ration: 'elder' },
  help: { ridgeWolf: 2 }, cp: { beat: 'c3_fire', thirst: 44.7, sips: 1, flags: { ration: 'elder' } } };

test('Wadi wave checkpoints survive export, including the route taken past the pair', async () => {
  for (const step of [undefined, 'pair', 'three', 'rescued']) {
    const journey = { ...mid, chapter: 7, beat: 'r_wadi', cp: { ...mid.cp, beat: 'r_wadi', step } };
    const decoded = await readCode(storyGame, await exportProgress(false, journey));
    assert.equal(decoded.data.cp.step, step);
  }
  for (const [beat, step] of [['c3_fire', 'pair'], ['r_wadi', 'unearned']]) {
    const journey = { ...mid, beat, cp: { ...mid.cp, beat, step } };
    assert.equal((await readCode(storyGame, await encode(TYPES.story, journey))).error, 'damaged');
  }
});

test('story export includes progress alone: new, checkpoint, finished, and v1 migration', async () => {
  for (const fields of [{ chapter: 0 }, mid, { chapter: 5, done: true, unlocked: 7 }]) {
    const data = readStory({ v: 2, ...fields });
    const code = await exportProgress(false, data);
    const raw = (await decode(code)).value;
    assert.equal('id' in raw || 'settings' in raw || 'started' in raw.stats, false);
    const imported = (await readCode(storyGame, code)).data;
    for (const key of Object.keys(fields)) assert.deepEqual(imported[key], fields[key]);
    assert.ok(code.length < 1500, String(code.length));
  }
  const legacy = await encode(TYPES.story, { v: 1, chapter: 3, beat: 'c3_fire', unlocked: 4 });
  const { data } = await readCode(storyGame, legacy);
  assert.equal(data.v, 2); assert.equal(data.unlocked, 6); assert.equal(data.chapter, 3);
});

test('portable story checkpoints retain confirmed answers for this beat, including both council rounds', async () => {
  const scenarios = [
    [2, 'c2_ration', { 'c2_ration.ask': 'c2_ration.choice.child' }],
    [7, 'r_duel', { 'r_duel.ask': 'r_duel.choice.ransom' }],
    [4, 'c4_stranger', { 'c4_stranger.ask': 'c4_stranger.choice.give' }],
    [5, 'c5_words', { 'c5_words.r1.ask': 'c5_words.r1.choice.c', 'c5_words.r2.ask': 'c5_words.r2.choice.b' }],
  ];
  for (const [chapter, beat, choices] of scenarios) {
    const d = readStory({ ...mid, chapter, beat, cp: { ...mid.cp, beat, choices } });
    const restored = (await readCode(storyGame, await exportProgress(false, d))).data;
    assert.deepEqual(restored.cp.choices, choices);
  }
  for (const choices of [
    { 'c5_words.r1.ask': 'c5_words.r2.choice.b' },
    { 'r_duel.ask': 'r_duel.choice.spare' },
    { 'c5_words.r2.ask': 'c5_words.r2.choice.d' },
  ]) {
    const d = { ...mid, chapter: 5, beat: 'c5_words', cp: { ...mid.cp, beat: 'c5_words', choices } };
    assert.equal((await readCode(storyGame, await encode(TYPES.story, d))).error, 'damaged');
  }
});

test('both flag maps enforce story meanings and accept unset legacy choices', async () => {
  const bad = [
    { gaveWater: 'false' }, { leftRifle: 0 }, { sawWolfPrint: 1 }, { jambiya: 'yes' },
    { raid: 'paid' }, { ration: true }, { haybah: 5 }, { haybah: 1.5 },
  ];
  for (const flags of bad) for (const entry of [{ flags }, { cp: { ...mid.cp, flags } }]) {
    assert.equal((await readCode(storyGame, await encode(TYPES.story, { ...mid, ...entry }))).error, 'damaged');
  }
  const flags = { gaveWater: null, leftRifle: false, ration: null, raid: null, haybah: 0 };
  const read = await readCode(storyGame, await encode(TYPES.story, { ...mid, flags, cp: { ...mid.cp, flags } }));
  assert.deepEqual(read.data.flags, { leftRifle: false, raid: null, haybah: 0 });
  assert.deepEqual(read.data.cp.flags, read.data.flags);
});

test('a world code preserves an old tracking checkpoint and excludes profile and counters', async () => {
  const local = freshWorld();
  Object.assign(local.progress, { day: 2, phase: 'morning', stage: 'free' });
  local.progress.stray.active = { seed: 349, leg: 3, wrong: true, elapsed: 33, errors: 2 };
  local.world.player = { x: 9, z: 8, yaw: 0.7 };
  const code = await exportProgress(true, local);
  const raw = (await decode(code)).value;
  assert.equal('seq' in raw || 'profile' in raw, false);
  const { data } = await readCode(worldGame, code);
  assert.equal(data.progress.day, 2);
  const run = data.progress.stray.active;
  assert.deepEqual({ seed:run.seed, leg:run.leg, wrong:run.wrong, elapsed:run.elapsed, errors:run.errors, routeVersion:run.routeVersion },
    { seed: 349, leg: 1, wrong: true, elapsed: 33, errors: 2, routeVersion: 2 });
  assert.strictEqual(data.progress.camp.active, run);
  assert.equal(run.tier, 1);
  assert.deepEqual(data.world.player, local.world.player);
  const early = await encode(TYPES.world, { v: 1, progress: { phase: 'morning', day: 2 }, world: {} });
  const legacy = (await readCode(worldGame, early)).data;
  assert.equal(legacy.progress.stage, 'legacy'); assert.equal(legacy.progress.day, 2);
  assert.equal((await readCode(storyGame, code)).error, 'unsupported');
  assert.equal((await readCode(worldGame, await encode(TYPES.world, { v: freshWorld().v + 1 }))).error, 'newer');
  assert.equal((await readCode(worldGame, await encode(TYPES.world, { v: 1 }))).error, 'damaged');
  assert.equal((await readCode(storyGame, await encode(TYPES.story, { ...mid, chapter: 99 }))).error, 'damaged');
});

test('500 single-character mutations of a story code are refused, including noncanonical base64 tail bits', async () => {
  const code = await exportProgress(false, readStory(mid));
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  for (let i = 0; i < 500; i++) {
    const pos = PREFIX.length + (i * 113) % (code.length - PREFIX.length);
    const replacement = alphabet[(alphabet.indexOf(code[pos]) + 1 + Math.floor(i / (code.length - PREFIX.length))) % 64];
    const changed = code.slice(0, pos) + replacement + code.slice(pos + 1);
    assert.equal((await decode(changed)).ok, false);
  }
});

test('import keeps local identity/preferences and unlocks, previous journey recovers after a damaged primary', () => {
  const st = storage(), G = { events: { emit() {} }, sys: {} };
  globalThis.window = { localStorage: st };
  st.setItem(WORLD_KEY, 'world untouched');
  G.save = createSave(G); G.save.load();
  Object.assign(G.save.data, { chapter: 5, finished: true, unlocked: 7 }); G.save.data.settings.master = .4;
  G.save.commit(); const id = G.save.data.id;
  assert.equal(replaceProgress(G, readStory(mid), st), true);
  assert.equal(G.save.data.id, id); assert.equal(G.save.data.settings.master, .4);
  assert.equal(G.save.data.finished, true); assert.equal(G.save.data.unlocked, 7);
  assert.equal(previousProgress(G, st).chapter, 5);
  const reboot = createSave(G); reboot.load(); assert.equal(reboot.data.beat, 'c3_fire');
  for (const broken of ['{bad', JSON.stringify({ v: 2, chapter: -1 })]) {
    st.setItem(STORY_KEY, broken);
    const recovered = createSave(G); recovered.load(); assert.equal(recovered.data.chapter, 5);
  }
  assert.equal(st.getItem(WORLD_KEY), 'world untouched');
});

test('storage failure, future saves and a newer journey in another tab preserve the player and backup', () => {
  const st = storage(), G = { events: { emit() {} }, sys: {} };
  globalThis.window = { localStorage: st };
  const original = JSON.stringify(readStory(mid)), backup = 'prior-backup';
  st.setItem(STORY_KEY, original); st.setItem(STORY_BACKUP, backup);
  G.save = createSave(G); G.save.load();
  const set = st.setItem;
  st.setItem = (key, value) => { if (key === STORY_KEY) throw new Error('quota'); set(key, value); };
  assert.equal(replaceProgress(G, readStory({ v: 2, chapter: 1 }), st), false);
  assert.equal(st.getItem(STORY_BACKUP), backup); assert.equal(st.getItem(STORY_KEY), original);
  assert.equal(G.save.data.beat, 'c3_fire'); st.setItem = set;
  st.setItem(STORY_KEY, JSON.stringify({ v: 3, future: true }));
  assert.equal(replaceProgress(G, readStory(mid), st), false);
  assert.equal(st.getItem(STORY_BACKUP), backup); assert.equal(JSON.parse(st.getItem(STORY_KEY)).v, 3);
  G.save = createSave(G); G.save.load(); assert.equal(G.save.commit(), false);
});
