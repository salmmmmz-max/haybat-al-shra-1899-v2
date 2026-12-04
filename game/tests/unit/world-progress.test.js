import test from 'node:test';
import assert from 'node:assert/strict';
import { freshWorld, createWorldSave, seal, unseal, COPY_KEYS } from '../../src/systems/worldsave.js';
import {
  OPENING_STAGES, GUEST_NAMES, nextOpening, advanceOpening, beginLegacyOpening,
  refreshTasks, completeTask, startStray, finishStray, resumeGoal,
} from '../../src/systems/world-progress.js';

const guest = { name: 'راكان', preset: 0 };
function choice(stage) {
  if (stage === 'fire') return { sip: 'half' };
  if (stage === 'name') return guest;
}
function openedWorld() {
  const data = freshWorld();
  for (const stage of OPENING_STAGES.slice(0, -1)) assert.equal(advanceOpening(data, stage, choice(stage)), true);
  return data;
}
function device() {
  const bytes = new Map([['hs1899.save.v1', 'opaque story bytes']]);
  const store = { getItem: key => bytes.get(key) ?? null, setItem: (key, value) => bytes.set(key, value) };
  const open = () => { const ws = createWorldSave({ store: () => store }); ws.load(); return ws; };
  return { bytes, open };
}

test('opening: every completed checkpoint survives reload, stale/replayed events grant nothing', () => {
  const { bytes, open } = device();
  let ws = open();
  const expected = {};
  for (const stage of OPENING_STAGES.slice(0, -1)) {
    const before = structuredClone(ws.data);
    const next = nextOpening(ws.data, stage, choice(stage));
    assert.deepEqual(ws.data, before, 'the pure transition left its input untouched');
    assert.equal(advanceOpening(ws.data, stage, choice(stage)), true);
    assert.deepEqual(ws.data, next);
    if (stage === 'trail') expected.firasa = 1;
    if (stage === 'ridge') expected.combat = 1;
    if (stage === 'calm') expected.riding = 1;
    assert.deepEqual(ws.data.progress.skills, expected);
    assert.equal(advanceOpening(ws.data, stage, choice(stage)), false);
    assert.ok(ws.save(stage));
    bytes.set(COPY_KEYS[0], 'bad checksum');
    ws = open();
    assert.deepEqual(ws.data.progress, next.progress);
    assert.equal(advanceOpening(ws.data, stage, choice(stage)), false);
  }
  assert.deepEqual(ws.data.character, guest);
  assert.equal(ws.data.progress.day, 1);
  assert.equal(ws.data.progress.standing, 1);
  assert.deepEqual(ws.data.progress.tasks.map(t => t.id), ['lookout','sleep']);
  assert.deepEqual(ws.data.progress.skills, { firasa: 1, combat: 1, riding: 1 });
  assert.equal(bytes.get('hs1899.save.v1'), 'opaque story bytes');
});

test('opening: no skips, both bowl decisions persist before the name, only the four names and three looks commit', () => {
  for (const sip of ['drink','half']) {
    const data = freshWorld();
    assert.equal(advanceOpening(data, 'ridge'), false);
    assert.ok(advanceOpening(data, 'night'));
    assert.equal(advanceOpening(data, 'fire', { sip:'bogus' }), false);
    assert.ok(advanceOpening(data, 'fire', { sip }));
    const loaded = unseal(seal(data));
    assert.equal(loaded.progress.stage, 'name');
    assert.equal(loaded.progress.sip, sip);
    assert.equal(advanceOpening(loaded, 'fire', { sip:'half' }), false);
    assert.equal(advanceOpening(loaded, 'name', { name: 'free text', preset: 0 }), false);
    assert.equal(advanceOpening(loaded, 'name', { ...guest, preset: 3 }), false);
    for (const name of GUEST_NAMES) for (const preset of [0,1,2]) {
      const changed = nextOpening(loaded, 'name', { name, preset });
      assert.deepEqual(unseal(seal(changed)).character, { name, preset });
    }
  }
});

test('S1 positions, day and character survive voluntary entry to opening; Wadha does not overwrite the guest camel', () => {
  const old = { v:1, seq:9, progress:{ day:3, phase:'morning', skills:{}, standing:0, tasks:[] },
    world:{ player:{x:7,z:4,yaw:0.5}, camel:{x:13,z:-5,yaw:1} }, character:{name:'ضيف',preset:0} };
  const data = unseal(seal(old));
  assert.equal(data.progress.stage, 'legacy');
  assert.equal(data.progress.day, 3);
  assert.deepEqual(data.world, { ...old.world, wadha:null });
  assert.ok(beginLegacyOpening(data));
  assert.equal(beginLegacyOpening(data), false);
  for (const stage of ['night','fire','name']) assert.ok(advanceOpening(data, stage, choice(stage)));
  assert.equal(data.progress.day, 3);
  data.world.wadha = {x:67,z:24,yaw:2};
  const restored = unseal(seal(data));
  assert.deepEqual(restored.world.wadha, data.world.wadha);
  assert.deepEqual(restored.world.camel, old.world.camel);
  assert.deepEqual(restored.world.player, old.world.player);
});

test('the homeward crest survives a ride reload and is retired when Wadha reaches camp', () => {
  const data = freshWorld();
  for (const stage of OPENING_STAGES.slice(0, OPENING_STAGES.indexOf('ride'))) {
    assert.ok(advanceOpening(data, stage, choice(stage)));
  }
  data.progress.rideCrest = true;
  const cold = unseal(seal(data));
  assert.equal(cold.progress.rideCrest, true);
  assert.equal(resumeGoal(cold.progress), 'c1_calm.mount.obj');
  assert.ok(advanceOpening(cold, 'ride'));
  assert.equal(unseal(seal(cold)).progress.rideCrest, false);
});

test('board follows in-game day, displays actual rows, and preserves checked tasks on the same day', () => {
  const data = openedWorld(), p = data.progress;
  assert.equal(completeTask(p, 'stray'), false);
  assert.ok(completeTask(p, 'lookout'));
  assert.equal(completeTask(p, 'lookout'), false);
  assert.equal(refreshTasks(p), false);
  assert.deepEqual(unseal(seal(data)).progress.tasks, p.tasks);
  p.day++;
  assert.ok(refreshTasks(p));
  assert.deepEqual(p.tasks, [{ id:'stray', done:false }, { id:'sleep', done:false }]);
  assert.equal(completeTask(p, 'lookout'), false);
  p.day++;
  assert.ok(refreshTasks(p));
  assert.equal(p.tasks.length, 3);
  assert.ok(p.tasks.every(row => !row.done));
});

test('resume follows the saved checkpoint, active fork and unfinished work without altering the save', () => {
  const data = freshWorld();
  const at = () => {
    const restored = unseal(seal(data)), saved = seal(restored);
    const key = resumeGoal(restored.progress);
    assert.equal(seal(restored), saved);
    return key;
  };
  for (const stage of OPENING_STAGES.slice(0, -1)) {
    assert.ok(at(), 'no resume goal at ' + stage);
    advanceOpening(data, stage, choice(stage));
  }
  const p = data.progress;
  assert.equal(at(), 'w.resume.lookout');
  completeTask(p, 'lookout');
  assert.equal(at(), 'w.label.sleep');
  p.day++; refreshTasks(p);
  assert.equal(at(), 'w.resume.stray');
  const run = startStray(p, 17);
  assert.equal(at(), 'w.resume.first');
  Object.assign(run, { leg: 1, wrong: true });
  assert.equal(at(), 'w.resume.fork');
  run.wrong = false;
  assert.equal(at(), 'w.resume.second');
  run.leg++;
  assert.equal(at(), 'w.stray.final');
  finishStray(p);
  assert.equal(at(), 'w.label.sleep');
  completeTask(p, 'sleep');
  assert.equal(at(), 'w.resume.free');
  assert.equal(resumeGoal(unseal(seal({ v: 1, progress: { day: 2 } })).progress), 'w.resume.legacy');
});

test('a deferred trail survives save and reload without completing the activity', () => {
  const data = openedWorld();
  const run = startStray(data.progress, 17);
  Object.assign(run, { leg: 2, errors: 1, elapsed: 53.25, deferred: true });
  const progress = unseal(seal(data)).progress;
  assert.deepEqual(progress.stray.active, run);
  assert.equal(resumeGoal(progress), 'w.stray.deferred');
  assert.equal(finishStray(progress), null);
  assert.equal(progress.stray.last, null);
  delete progress.stray.active.deferred;
  assert.equal(resumeGoal(progress), 'w.stray.final');
  const { receipt, ...score } = finishStray(progress);
  assert.deepEqual(score, { seed: 17, errors: 1, elapsed: 53.25 });
  assert.equal(receipt.rank, 2);
});

test('stray: pending decoy and timing resume, duplicate completion/reload do not grant, new attempt records another score', () => {
  const data = openedWorld(); data.progress.day++; refreshTasks(data.progress);
  const originalSkills = { ...data.progress.skills };
  assert.equal(startStray(freshWorld().progress, 123), null);
  assert.equal(startStray(data.progress, -1), null);
  const first = startStray(data.progress, 0);
  assert.strictEqual(startStray(data.progress, 17), first);
  Object.assign(first, { leg:1, errors:1, elapsed:94.25, wrong:true });
  assert.equal(finishStray(data.progress), null);
  const resumed = unseal(seal(data)).progress;
  assert.deepEqual(resumed.stray.active, first);
  Object.assign(resumed.stray.active, { leg:2, elapsed:201.75, wrong:false });
  const ready = unseal(seal({ ...data, progress:resumed })).progress;
  const { receipt: firstReceipt, ...firstScore } = finishStray(ready);
  assert.deepEqual(firstScore, { seed:0, errors:1, elapsed:201.75 });
  assert.equal(firstReceipt.awarded, true);
  assert.deepEqual(ready.tasks[0], { id:'stray', done:true });
  const finished = unseal(seal({ ...data, progress:ready })).progress;
  assert.equal(finishStray(finished), null);
  assert.equal(startStray(finished, 0), null);
  Object.assign(startStray(finished, 45), { leg:2, errors:2, elapsed:214.5 });
  const { receipt: replayReceipt, ...replayScore } = finishStray(finished);
  assert.deepEqual(replayScore, { seed:45, errors:2, elapsed:214.5 });
  assert.equal(replayReceipt.awarded, false);
  assert.deepEqual(finished.skills, { ...originalSkills, firasa: 2 });
  assert.equal(finished.standing, 1);
});

test('stray: an unpaired catch cannot change a checkpoint or award a deed', () => {
  const basic = { seed: 1899, leg: 2, wrong: false, errors: 0, elapsed: 60 };
  for (const [trail, pending] of [
    [basic, null],
    [basic, { id: 'stray' }],
    [{ ...basic, attemptId: 7 }, { id: 'guard', attemptId: 7 }],
    [{ ...basic, attemptId: 7 }, { id: 'stray', attemptId: 8 }],
  ]) {
    const p = openedWorld().progress;
    p.stray.active = { ...trail };
    p.camp.active = pending;
    const before = structuredClone(p);
    assert.equal(finishStray(p), null);
    assert.deepEqual(p, before);
  }
});

test('slice normalizer discards out-of-range fields and unknown task/skill grants', () => {
  const data = openedWorld(), p = data.progress;
  p.hints = 3; p.skills.trade = 100;
  p.tasks = [{ id:'stray', done:true }, { id:'lookout', done:'true' }, { id:'unknown', done:true }];
  p.stray.active = { seed:1, elapsed:12, errors:0, leg:5, wrong:false };
  p.stray.last = { seed:-1, elapsed:12, errors:0 };
  const clean = unseal(seal(data)).progress;
  assert.deepEqual(clean.stray, { active:null,last:null });
  assert.equal(clean.hints, 3);
  assert.equal(clean.skills.trade, undefined);
  assert.deepEqual(clean.tasks, [{id:'lookout',done:false},{id:'sleep',done:false}]);
});

test('a stale menu/hide capture cannot overwrite a completed checkpoint or a future-version copy', () => {
  const { bytes, open } = device();
  const play = open(), stale = open();
  assert.ok(advanceOpening(play.data, 'night'));
  assert.ok(play.save('arrival'));
  assert.equal(stale.save('hidden'), false);
  assert.equal(open().data.progress.stage, 'fire');
  const later = seal({v:3, seq:15});
  bytes.set(COPY_KEYS[1], later);
  assert.equal(play.save('menu'), false);
  assert.equal(bytes.get(COPY_KEYS[1]), later);
});

test('a four-fork checkpoint keeps its pending wrong turn and score on the shorter route', () => {
  const data = openedWorld();
  data.progress.stray.active = {seed:42,leg:3,wrong:true,elapsed:144,errors:2};
  const active = unseal(seal(data)).progress.stray.active;
  assert.deepEqual({ seed:active.seed, leg:active.leg, wrong:active.wrong, elapsed:active.elapsed,
    errors:active.errors, routeVersion:active.routeVersion }, {seed:42,leg:1,wrong:true,elapsed:144,errors:2,routeVersion:2});
  assert.equal(active.id, 'stray'); assert.equal(active.tier, 1);
});

test('camp guidance follows an unfinished task of this day across reloads and yields to an active stray', () => {
  const data = openedWorld(), p = data.progress;
  p.guide = 'sleep';
  assert.equal(unseal(seal(data)).progress.guide, 'sleep');
  const run = startStray(p, 71);
  assert.equal(resumeGoal(p), 'w.resume.first');
  run.deferred = true;
  assert.equal(resumeGoal(p), 'w.label.sleep');
  assert.ok(completeTask(p, 'sleep'));
  assert.equal(p.guide, undefined);
  p.guide = 'sleep'; // stale target from a completed task
  assert.equal(unseal(seal(data)).progress.guide, undefined);
  p.guide = 'lookout';
  p.day++;
  assert.equal(unseal(seal(data)).progress.guide, undefined);
  refreshTasks(p);
  assert.equal(p.guide, undefined);
});
