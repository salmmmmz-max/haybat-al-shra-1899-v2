import test from 'node:test';
import assert from 'node:assert/strict';
import { freshWorld, createWorldSave, normalize, seal, unseal, COPY_KEYS, WORLD_VERSION } from '../../src/systems/worldsave.js';
import { OPENING_STAGES, advanceOpening, startStray, finishStray } from '../../src/systems/world-progress.js';
import { campStatus, statusForActivity, startCampActivity, finishCampActivity, cloneProgress, requiredCheckpoints } from '../../src/systems/camp-progress.js';
import { exportProgress, readCode } from '../../src/systems/savecode.js';
import { encode, TYPES } from '../../src/systems/codec.js';

function world() {
  const w = freshWorld();
  for (const stage of OPENING_STAGES.slice(0, -1)) {
    const choice = stage === 'fire' ? { sip: 'half' } : stage === 'name' ? { name: 'راكان', preset: 0 } : undefined;
    assert.ok(advanceOpening(w, stage, choice));
  }
  return w;
}
function complete(p, id, options = {}) {
  const tier = options.tier || 1;
  const run = id === 'stray' ? startStray(p, options.seed ?? p.camp.nextAttempt, { tier }) :
    startCampActivity(p, id, options.seed ?? p.camp.nextAttempt, { tier });
  assert.ok(run);
  Object.assign(run, { checkpoint: requiredCheckpoints(id, tier), elapsed: 60, errors: 0, damage: 0, ...options });
  if (id === 'stray') { run.leg = 2; run.wrong = false; return finishStray(p).receipt; }
  return finishCampActivity(p, { ...run, completed: true });
}
function memory() {
  const map = new Map();
  return { map, getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
}

test('four permanent deeds per activity give five ranks, advanced access, and visible rewards without farming', () => {
  const w = world(), p = w.progress;
  assert.equal(startCampActivity(p, 'ride', 1, { tier: 2 }), null);
  const first = complete(p, 'ride', { errors: 1 });
  assert.equal(first.rank, 2); assert.equal(first.achievements, 1);
  assert.deepEqual(first.rewards, ['camel', 'sadu']);
  assert.equal(statusForActivity(p, 'ride').unlockedTier, 2);
  const better = complete(p, 'ride');
  assert.equal(better.rank, 3); assert.equal(better.achievements, 2);
  assert.deepEqual(better.rewards, []);
  const advanced = complete(p, 'ride', { tier: 2 });
  assert.equal(advanced.rank, 5); assert.equal(advanced.achievements, 12);
  const earned = p.camp.journal.length;
  for (let i = 0; i < 10; i++) {
    const replay = complete(p, 'ride', { tier: 2 });
    assert.equal(replay.awarded, false); assert.equal(replay.rank, 5); assert.deepEqual(replay.rewards, []);
  }
  assert.equal(p.skills.riding, 5); assert.equal(p.camp.journal.length, earned);
  assert.equal(p.camp.rewards.companion, false);
  assert.deepEqual(complete(p, 'guard').rewards, ['seat']);
  assert.deepEqual(complete(p, 'stray').rewards, ['companion']);
  assert.equal(p.standing, 2);
  assert.equal(campStatus(p).companionDone, 3);
  assert.deepEqual(campStatus(p).companionNeeded, []);
  assert.deepEqual(unseal(seal(w)).progress.camp.rewards, { camel: true, sadu: true, seat: true, companion: true });
});

test('finishing requires the actual attempt and full checkpoints; failures close the attempt without progress', () => {
  const p = world().progress;
  const run = startCampActivity(p, 'ride', 72);
  const result = { id: 'ride', attemptId: run.attemptId, completed: true, elapsed: 10, errors: 0, damage: 0 };
  assert.equal(finishCampActivity(p, result), null, 'the finish button cannot skip five flags');
  run.checkpoint = 4;
  assert.equal(finishCampActivity(p, result), null, 'one flag still missing');
  run.checkpoint = 5;
  assert.equal(finishCampActivity(p, { ...result, attemptId: run.attemptId + 1 }), null);
  assert.equal(finishCampActivity(p, { ...result, elapsed: NaN }), null);
  run.errors = 1;
  assert.equal(finishCampActivity(p, result), null, 'a result cannot erase recorded mistakes');
  const fail = finishCampActivity(p, { ...result, errors: 1, completed: false, reason: 'timeout' });
  assert.equal(fail.completed, false); assert.equal(fail.awarded, false); assert.deepEqual(fail.rewards, []);
  assert.equal(p.camp.active, null); assert.equal(p.camp.activities.ride.completed, 0);
  assert.equal(p.camp.activities.ride.best, null);
  assert.equal(finishCampActivity(p, { ...result, errors: 1 }), null, 'a closed attempt cannot award later');
  const guard = startCampActivity(p, 'guard', 99);
  assert.equal(startCampActivity(p, 'ride', 13), null, 'only one activity runs at once');
  const lost = finishCampActivity(p, { id: 'guard', attemptId: guard.attemptId, completed: false, reason: 'bites', damage: 5 });
  assert.equal(lost.reason, 'bites'); assert.equal(statusForActivity(p, 'guard').rank, 1);
});

test('help and mistakes allow completion but never mastery, and the best score survives a worse replay', () => {
  const p = world().progress;
  complete(p, 'guard', { assisted: true });
  assert.equal(statusForActivity(p, 'guard').rank, 2);
  complete(p, 'guard', { elapsed: 35 });
  const best = { ...p.camp.activities.guard.best };
  complete(p, 'guard', { elapsed: 25, errors: 1 });
  assert.deepEqual(p.camp.activities.guard.best, best, 'speed does not outrank a clean defense');
  assert.equal(p.camp.activities.guard.last.errors, 1);
  const slowRide = complete(p, 'ride', { clean: false });
  assert.equal(slowRide.clean, false); assert.equal(slowRide.rank, 2);
});

test('a cloned trail transaction retains its alias and does not mutate live data before saving', () => {
  const p = world().progress, run = startStray(p, 9);
  Object.assign(run, { leg: 2, errors: 1, elapsed: 51 });
  const before = JSON.stringify(p), next = cloneProgress(p);
  assert.notStrictEqual(next.stray.active, run);
  assert.strictEqual(next.stray.active, next.camp.active);
  const receipt = finishStray(next).receipt;
  assert.equal(receipt.awarded, true);
  assert.equal(JSON.stringify(p), before, 'the caller can discard a failed save safely');
  assert.strictEqual(p.stray.active, p.camp.active);
});

test('trail help survives deferral and reload, allowing completion but withholding mastery', () => {
  const w = world(), run = startStray(w.progress, 12);
  Object.assign(run, { assisted: true, deferred: true, leg: 1, checkpoint: 1, elapsed: 32 });
  const resumed = unseal(seal(w)).progress;
  assert.strictEqual(resumed.stray.active, resumed.camp.active);
  assert.equal(resumed.stray.active.assisted, true);
  assert.equal(resumed.stray.active.deferred, true);
  Object.assign(resumed.stray.active, { deferred: false, leg: 2, checkpoint: 2, elapsed: 70 });
  const receipt = finishStray(resumed).receipt;
  assert.equal(receipt.completed, true); assert.equal(receipt.clean, false);
  assert.equal(receipt.rank, 2); assert.equal(receipt.achievements, 1);
  assert.equal(resumed.camp.activities.stray.last.assisted, true);
});

test('v1 migration keeps the player, camel, pending decoy and old score; past scores do not grant rewards', () => {
  const legacy = { v: 1, seq: 12, character: { name: 'سند', preset: 2 },
    progress: { day: 3, phase: 'morning', stage: 'free', skills: { firasa: 1, combat: 1, riding: 1 }, standing: 1,
      stray: { active: { seed: 41, leg: 3, wrong: true, elapsed: 144, errors: 2 }, last: { seed: 2, errors: 0, elapsed: 50 } } },
    world: { player: { x: 40, z: 88, yaw: 0.4 }, camel: { x: -20, z: 12, yaw: 1 } },
    profile: { settings: { master: 0.4 } } };
  const w = normalize(legacy, { master: 1 });
  assert.equal(w.v, WORLD_VERSION); assert.equal(w.seq, 12); assert.equal(w.progress.day, 3);
  assert.deepEqual(w.character, legacy.character); assert.deepEqual(w.world.player, legacy.world.player);
  assert.deepEqual(w.world.camel, legacy.world.camel); assert.equal(w.profile.settings.master, 0.4);
  assert.equal(w.progress.stray.active.leg, 1); assert.equal(w.progress.stray.active.wrong, true);
  assert.equal(w.progress.stray.active.elapsed, 144); assert.equal(w.progress.stray.active.errors, 2);
  assert.strictEqual(w.progress.stray.active, w.progress.camp.active);
  assert.equal(w.progress.camp.activities.stray.completed, 0);
  assert.equal(Object.values(w.progress.camp.rewards).some(Boolean), false);
  assert.equal(finishStray(w.progress), null);
});

test('ride/guard checkpoints, explicit failure and rewards round-trip through portable saves', async () => {
  const G = { sys: { world: true } }, w = world();
  complete(w.progress, 'stray'); complete(w.progress, 'ride');
  const run = startCampActivity(w.progress, 'guard', 98);
  Object.assign(run, { elapsed: 23.5, damage: 1, errors: 2, deferred: true });
  const decoded = await readCode(G, await exportProgress(true, w));
  assert.deepEqual(decoded.data.progress.camp, w.progress.camp);
  assert.equal(decoded.data.progress.skills.riding, 3);
  for (const change of [
    active => { active.checkpoint = 99; },
    active => { active.elapsed = -1; },
    active => { active.attemptId = 0; },
    active => { active.id = 'unknown'; },
  ]) {
    const bad = structuredClone(w); change(bad.progress.camp.active);
    const response = await readCode(G, await encode(TYPES.world, bad));
    assert.equal(response.error, 'damaged');
  }
});

test('reward writes are reversible on storage failure, stale tabs cannot undo them, and future versions are untouched', () => {
  const st = memory(); st.map.set('hs1899.save.v1', 'story unchanged');
  const open = () => { const ws = createWorldSave({ store: () => st }); ws.load(); return ws; };
  const ws = open(); Object.assign(ws.data, world());
  assert.ok(ws.save('opening'));
  const stale = open(), run = startCampActivity(ws.data.progress, 'ride', 5);
  run.checkpoint = 5; run.elapsed = 70;
  assert.ok(ws.save('ride:checkpoint'));
  const before = ws.data.progress, snapshot = st.map.get(COPY_KEYS[0]);
  const next = cloneProgress(before);
  const receipt = finishCampActivity(next, { ...next.camp.active, completed: true });
  assert.deepEqual(receipt.rewards, ['camel', 'sadu']);
  const set = st.setItem; st.setItem = () => { throw new Error('quota'); };
  ws.data.progress = next;
  assert.equal(ws.save('ride:finish'), false);
  ws.data.progress = before;
  assert.equal(ws.data.progress.camp.rewards.camel, false); assert.equal(st.map.get(COPY_KEYS[0]), snapshot);
  st.setItem = set; ws.data.progress = next; assert.ok(ws.save('ride:finish'));
  assert.equal(stale.save('hidden'), false);
  const restored = open(); assert.equal(restored.data.progress.camp.rewards.camel, true);
  assert.equal(restored.data.progress.camp.active, null);
  const future = seal({ v: WORLD_VERSION + 1, seq: 100 }); st.map.set(COPY_KEYS[1], future);
  assert.equal(restored.save('menu'), false); assert.equal(st.map.get(COPY_KEYS[1]), future);
  assert.equal(st.map.get('hs1899.save.v1'), 'story unchanged');
});

test('shooting, racing and stars have independent deeds while shared skills never fall or farm', () => {
  const w = world(), p = w.progress;
  for (const id of ['shoot', 'race', 'stars']) {
    assert.equal(startCampActivity(p, id, 4, { tier: 2 }), null, 'advanced starts locked');
    assert.equal(complete(p, id).rank, 3);
    assert.equal(complete(p, id, { tier: 2 }).rank, 5);
    const count = p.camp.journal.length;
    assert.equal(complete(p, id, { tier: 2 }).awarded, false);
    assert.equal(p.camp.journal.length, count);
  }
  assert.deepEqual(p.skills, { firasa: 5, combat: 5, riding: 5 });
  assert.equal(p.camp.rewards.companion, false, 'new activities do not silently replace the original deeds');
  complete(p, 'ride', { errors: 1 }); complete(p, 'guard', { errors: 1 }); complete(p, 'stray', { errors: 1 });
  assert.deepEqual(p.skills, { firasa: 5, combat: 5, riding: 5 }, 'a lower result in the matching activity cannot lower a skill');
  assert.equal(p.camp.rewards.companion, true);
  const restored = unseal(seal(w));
  assert.deepEqual(restored.progress.skills, p.skills);
  assert.equal(restored.progress.camp.rewards.companion, true);
  assert.equal(campStatus(p).companionDone, 3);
});

test('new attempts retain failure reasons and exact pending checkpoints through portable saves', async () => {
  const w = world();
  for (const [id, tier, checkpoint] of [['shoot', 1, 2], ['stars', 1, 1]]) {
    const run = startCampActivity(w.progress, id, w.progress.camp.nextAttempt, { tier });
    Object.assign(run, { checkpoint, errors: 1, elapsed: 47.25, deferred: true });
    if (id === 'shoot') run.reloading = true;
    const restored = (await readCode({ sys: { world: true } }, await exportProgress(true, w))).data;
    assert.deepEqual(restored.progress.camp.active, run);
    if (id === 'shoot') {
      const old = structuredClone(w); delete old.progress.camp.active.reloading;
      assert.equal(unseal(seal(old)).progress.camp.active.reloading, false);
      old.progress.camp.active.reloading = 'yes'; assert.equal(unseal(seal(old)), null);
    }
    run.deferred = false;
    const failure = finishCampActivity(w.progress, { ...run, completed: false, reason: id === 'shoot' ? 'misses' : id === 'race' ? 'opponent' : 'timeout' });
    assert.equal(failure.awarded, false); assert.equal(failure.clean, false);
    assert.equal(w.progress.camp.activities[id].completed, 0);
    assert.equal(unseal(seal(w)).progress.camp.activities[id].last.reason, failure.reason);
  }
});

test('a running race resumes its opponent and rider momentum and rejects malformed motion', () => {
  const w = world(), run = startCampActivity(w.progress, 'race', 73);
  Object.assign(run, { checkpoint: 4, elapsed: 21.75, deferred: true,
    race: { v: 1, phase: 'running', countdown: 0, opponentDistance: 90.2, opponentCheckpoint: 3,
      opponentSpeed: 7.2, playerDistance: 98.4, lastX: 83, lastZ: 148,
      motion: { speed: 7.8, yaw: 1.2, yawRate: 0.6, rideTier: 3, gallopT: 1.1 } } });
  assert.deepEqual(unseal(seal(w)).progress.camp.active, run);
  for (const change of [
    r => { r.race.motion.speed = -1; }, r => { r.race.motion.rideTier = 4; },
    r => { r.race.motion = null; }, r => { r.race.opponentCheckpoint = 13; },
    r => { r.race.opponentDistance = Infinity; }, r => { r.race.lastX = 501; },
    r => { r.race.phase = 'done'; }, r => { delete r.race; },
  ]) {
    const bad = structuredClone(w); change(bad.progress.camp.active);
    assert.equal(unseal(seal(bad)), null);
  }
  const missing = structuredClone(w); delete missing.progress.camp.activities.stars;
  assert.equal(unseal(seal(missing)), null, 'a partial v2 activity table is damage, not an older migration');
  run.deferred = false;
  const failure = finishCampActivity(w.progress, { ...run, completed: false, reason: 'opponent' });
  assert.equal(failure.awarded, false); assert.equal(failure.reason, 'opponent');
  assert.equal(unseal(seal(w)).progress.camp.activities.race.last.reason, 'opponent');
});

test('a race reached through assistance is practice and cannot award, replace the best, or complete a task', () => {
  const w = world(), p = w.progress;
  p.tasks.push({ id: 'race', done: false });
  const practice = complete(p, 'race', { assisted: true });
  assert.equal(practice.completed, true); assert.equal(practice.awarded, false);
  assert.equal(practice.clean, false); assert.equal(practice.rank, 1);
  assert.equal(p.camp.activities.race.best, null); assert.equal(p.camp.journal.length, 0);
  assert.equal(p.tasks.find(t => t.id === 'race').done, false);
  assert.equal(p.skills.riding, 1);
  complete(p, 'race');
  const best = { ...p.camp.activities.race.best };
  const second = complete(p, 'race', { tier: 2, assisted: true, elapsed: 1 });
  assert.equal(second.awarded, false); assert.equal(statusForActivity(p, 'race').rank, 3);
  assert.deepEqual(p.camp.activities.race.best, best);
  assert.equal(unseal(seal(w)).progress.camp.activities.race.last.assisted, true);
  assert.deepEqual(unseal(seal(w)).progress.camp.activities.race.best, best);
});
