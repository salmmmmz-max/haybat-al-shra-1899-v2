import test from 'node:test';
import assert from 'node:assert/strict';
import { freshGuestNights, readGuestNights, guestStatus, chooseBucket, advanceGuestNight,
  finishGuestEnding, replayGuestDays } from '../../src/systems/guest-nights.js';
import { freshWorld, normalize, seal, unseal, createWorldSave, COPY_KEYS, WORLD_VERSION } from '../../src/systems/worldsave.js';
import { cloneProgress, startCampActivity, finishCampActivity } from '../../src/systems/camp-progress.js';
import { refreshTasks, resumeGoal } from '../../src/systems/world-progress.js';
import { exportProgress, readCode } from '../../src/systems/savecode.js';
import { decode, TYPES } from '../../src/systems/codec.js';

function world(day = 1) {
  const w = freshWorld();
  w.character = { name: 'سند', preset: 2 };
  Object.assign(w.progress, { stage: 'free', day, phase: 'morning', standing: 1 });
  refreshTasks(w.progress);
  return w;
}
function nights(p) {
  for (const choice of ['drink', 'fuhaid', 'calf']) {
    assert.ok(chooseBucket(p, choice)); assert.ok(advanceGuestNight(p)); p.day++;
  }
}

test('each of three actual nights consumes one saved water choice, and the council remains deliberate', () => {
  const p = world().progress;
  assert.equal(advanceGuestNight(p), false, 'sleep cannot count before the daily decision');
  assert.equal(finishGuestEnding(p), false);
  assert.equal(chooseBucket(p, 'unknown'), false);
  assert.ok(chooseBucket(p, 'drink'));
  assert.equal(chooseBucket(p, 'calf'), false, 'a repeated choice cannot replace the saved decision');
  let restored = unseal(seal({ ...world(), progress: p })).progress;
  assert.equal(restored.guest.bucket, 'drink'); assert.equal(restored.guest.nights, 0);
  assert.ok(advanceGuestNight(restored));
  assert.equal(advanceGuestNight(restored), false, 'a duplicated sleep event has no fresh choice');
  for (const choice of ['fuhaid', 'calf']) {
    assert.ok(chooseBucket(restored, choice)); assert.ok(advanceGuestNight(restored));
  }
  assert.deepEqual(restored.guest.history, [
    { night: 1, choice: 'drink' }, { night: 2, choice: 'fuhaid' }, { night: 3, choice: 'calf' },
  ]);
  assert.equal(restored.guest.bucket, null);
  assert.equal(guestStatus(restored).shared, 2);
  assert.equal(guestStatus(restored).canSleep, false);
  assert.equal(guestStatus(restored).endingReady, true);
  assert.equal(restored.guest.ended, false, 'the third morning is not an unseen ending');
  assert.equal(resumeGoal(restored), 'w.guest.endingGoal');
  assert.ok(finishGuestEnding(restored));
  assert.equal(finishGuestEnding(restored), false);
  assert.equal(resumeGoal(restored), 'w.guest.finishedGoal');
  assert.equal(chooseBucket(restored, 'drink'), false);
});

test('old days never invent played nights; v1 and v2 saves migrate without changing the character or day', () => {
  for (const version of [1, 2]) {
    const old = world(37); old.v = version;
    delete old.progress.guest;
    old.progress.camp.v = 1;
    for (const id of ['shoot', 'race', 'stars']) delete old.progress.camp.activities[id];
    old.progress.camp.activities.ride.completed = 15;
    old.progress.camp.activities.guard.completed = old.progress.camp.activities.stray.completed = 1;
    old.world.player = { x: 7, z: 18, yaw: 1.4 };
    const migrated = normalize(old);
    assert.equal(migrated.v, 3); assert.equal(migrated.progress.camp.v, 2);
    assert.deepEqual(migrated.character, old.character);
    assert.deepEqual(migrated.world.player, old.world.player);
    assert.equal(migrated.progress.day, 37);
    assert.deepEqual(migrated.progress.guest, freshGuestNights());
    assert.equal(guestStatus(migrated.progress).endingReady, false);
    assert.equal(migrated.progress.skills.riding, 5);
    assert.equal(migrated.progress.camp.rewards.companion, true);
    for (const id of ['shoot', 'race', 'stars']) assert.equal(migrated.progress.camp.activities[id].completed, 0);
  }
});

test('water, nights, ending and replay round-trip through the unchanged portable world type', async () => {
  const w = world();
  nights(w.progress); assert.ok(finishGuestEnding(w.progress));
  const code = await exportProgress(true, w), raw = await decode(code);
  assert.equal(raw.type, TYPES.world); assert.equal(raw.value.v, WORLD_VERSION);
  const restored = (await readCode({ sys: { world: true } }, code)).data;
  assert.deepEqual(restored.progress.guest, w.progress.guest);
  assert.equal(restored.progress.day, 4);
  assert.equal(restored.progress.camp.rewards.companion, false, 'ending does not require optional activities or award an unearned rank');
  const retained = JSON.stringify({ camp: restored.progress.camp, skills: restored.progress.skills, character: restored.character });
  assert.ok(replayGuestDays(restored.progress)); refreshTasks(restored.progress);
  assert.equal(restored.progress.day, 1); assert.equal(restored.progress.phase, 'morning');
  assert.equal(restored.progress.guest.replay, true); assert.equal(restored.progress.guest.nights, 0);
  assert.equal(JSON.stringify({ camp: restored.progress.camp, skills: restored.progress.skills, character: restored.character }), retained);
  assert.equal(replayGuestDays(restored.progress), false, 'double activation cannot reset the new cycle');
  assert.deepEqual(unseal(seal(restored)).progress.guest, restored.progress.guest);
});

test('active and deferred activities prevent night, council and replay transitions', () => {
  const p = world().progress, run = startCampActivity(p, 'shoot', 12);
  run.deferred = true;
  assert.equal(chooseBucket(p, 'drink'), false); assert.equal(advanceGuestNight(p), false);
  run.deferred = false;
  assert.ok(finishCampActivity(p, { id: 'shoot', attemptId: run.attemptId, completed: false, reason: 'misses' }));
  nights(p);
  const guard = startCampActivity(p, 'guard', 13);
  assert.equal(finishGuestEnding(p), false);
  assert.ok(finishCampActivity(p, { id: 'guard', attemptId: guard.attemptId, completed: false }));
  assert.ok(finishGuestEnding(p)); startCampActivity(p, 'ride', 14);
  assert.equal(replayGuestDays(p), false);
});

test('malformed night receipts are rejected instead of granting unseen nights or losing decisions', () => {
  const good = world(); nights(good.progress);
  for (const change of [
    g => { g.v = 2; }, g => { g.nights = 4; }, g => { g.nights = 2; },
    g => { g.bucket = 'calf'; }, g => { g.history[1].night = 1; }, g => { g.history[0].choice = 'skip'; },
    g => { g.history = null; }, g => { g.ended = 'yes'; },
  ]) {
    const bad = structuredClone(good); change(bad.progress.guest);
    assert.equal(readGuestNights(bad.progress.guest), null);
    assert.equal(unseal(seal(bad)), null);
  }
  const early = freshGuestNights(); early.ended = true;
  assert.equal(readGuestNights(early), null);
});

test('a failed night write rolls back, a sealed second copy recovers it, and stale tabs cannot remove it', () => {
  const map = new Map([['hs1899.save.v1', 'story stays']]);
  const store = { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
  const ws = createWorldSave({ store: () => store }); ws.load(); Object.assign(ws.data, world());
  assert.ok(chooseBucket(ws.data.progress, 'calf')); assert.ok(ws.save('guest:water'));
  const stale = createWorldSave({ store: () => store }); stale.load();
  const previous = ws.data.progress, next = cloneProgress(previous);
  assert.ok(advanceGuestNight(next)); next.day++;
  const set = store.setItem; store.setItem = () => { throw new Error('quota'); };
  ws.data.progress = next;
  assert.equal(ws.save('sleep'), false); ws.data.progress = previous;
  assert.equal(ws.data.progress.guest.nights, 0); assert.equal(ws.data.progress.guest.bucket, 'calf');
  store.setItem = set; ws.data.progress = next; assert.ok(ws.save('sleep'));
  assert.equal(stale.save('hidden'), false);
  map.set(COPY_KEYS[0], 'damaged');
  const reopened = createWorldSave({ store: () => store });
  assert.equal(reopened.load().from, 'b');
  assert.equal(reopened.data.progress.guest.nights, 1); assert.equal(reopened.data.progress.day, 2);
  assert.deepEqual(reopened.data.progress.guest.history, [{ night: 1, choice: 'calf' }]);
  assert.equal(map.get('hs1899.save.v1'), 'story stays');
});
