import test from 'node:test';
import assert from 'node:assert/strict';
import { makeShootingRange, makeStarRoute, rangeOutcome, starResume } from '../../src/systems/camp-range-rules.js';

test('shooting targets resume deterministically and advanced increases range and count', () => {
  for (const seed of [0, 1, 1899, 0xffffffff]) for (const tier of [1, 2]) {
    const r = makeShootingRange(tier, seed);
    assert.deepEqual(r, makeShootingRange(tier, seed));
    assert.equal(r.targets.length, tier === 1 ? 3 : 5);
    assert.equal(new Set(r.targets.map(p => p.x + ':' + p.z)).size, r.targets.length);
    for (const p of r.targets) {
      assert.ok(p.x > r.start.x + 20);
      assert.ok(Math.hypot(p.x - 45, p.z - 95) < 320);
    }
  }
  assert.notDeepEqual(makeShootingRange(1, 1).targets, makeShootingRange(1, 2).targets);
  assert.ok(makeShootingRange(2).start.x < makeShootingRange(1).start.x);
  assert.ok(makeShootingRange(2).radius < makeShootingRange(1).radius);
});

test('star routes follow visible catalogue stars and stay within the region', () => {
  for (const seed of [0, 1, 19, 1899, 0xffffffff]) for (const tier of [1, 2]) {
    const route = makeStarRoute(tier, seed);
    assert.deepEqual(route, makeStarRoute(tier, seed));
    assert.equal(route.legs.length, tier === 1 ? 1 : 2);
    for (const leg of route.legs) {
      assert.ok(leg.direction.y > .2, 'star is safely above the horizon');
      const dx = leg.to.x - leg.from.x, dz = leg.to.z - leg.from.z;
      assert.ok(Math.abs(dx * leg.direction.z - dz * leg.direction.x) < 1e-8);
      assert.ok(Math.abs(Math.hypot(dx, dz) - leg.length) < 1e-8);
      for (const p of [leg.from, leg.to]) assert.ok(Math.hypot(p.x - 45, p.z - 95) + route.corridor < 320);
    }
    assert.ok(route.legs[0].to.z < route.start.z);
    if (tier === 2) assert.ok(route.legs[1].to.z > route.legs[1].from.z);
  }
});

test('star checkpoints distinguish finding a star from walking to its cairn', () => {
  const r = makeStarRoute(2, 1899);
  assert.deepEqual(starResume(r, 0), { leg: 0, found: false, at: r.start });
  assert.deepEqual(starResume(r, 1), { leg: 0, found: true, at: r.start });
  assert.deepEqual(starResume(r, 2), { leg: 1, found: false, at: r.legs[0].to });
  assert.deepEqual(starResume(r, 3), { leg: 1, found: true, at: r.legs[0].to });
  assert.equal(starResume(r, 4).at, r.legs[1].to);
});

test('clean results require the full course, no errors or assistance and the time threshold', () => {
  for (const id of ['shoot', 'stars']) for (const tier of [1, 2]) {
    const rules = id === 'shoot' ? makeShootingRange(tier) : makeStarRoute(tier);
    const total = id === 'shoot' ? rules.targets.length : rules.legs.length * 2;
    const run = { checkpoint: total, errors: 0, damage: 0, elapsed: rules.cleanTime, assisted: false };
    assert.deepEqual(rangeOutcome(id, run, rules), { completed: true, clean: true, reason: undefined });
    for (const change of [{ errors: 1 }, { damage: 1 }, { assisted: true }, { elapsed: rules.cleanTime + .01 }]) {
      const outcome = rangeOutcome(id, { ...run, ...change }, rules);
      assert.equal(outcome.completed, true); assert.equal(outcome.clean, false);
    }
    assert.equal(rangeOutcome(id, { ...run, checkpoint: total - 1 }, rules).completed, false);
    if (id === 'shoot') assert.equal(rangeOutcome(id, { ...run, checkpoint: 0, errors: rules.maxErrors }, rules).reason, 'misses');
  }
});
