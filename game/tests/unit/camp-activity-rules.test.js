import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRideCourse, segmentDistance, guardRules } from '../../src/systems/camp-activity-rules.js';

test('saved ride seeds restore exact gates, with five basic and seven advanced gates', () => {
  for (const tier of [1, 2]) for (const seed of [0, 1, 19, 4294967295]) {
    const a = makeRideCourse(tier, seed), b = makeRideCourse(tier, seed);
    assert.deepEqual(a, b);
    assert.equal(a.gates.length, tier === 2 ? 7 : 5);
    assert.deepEqual(a.gates.at(-1), a.start);
    for (const p of a.gates) assert.ok(Math.hypot(p.x - 45, p.z - 95) + a.radius < 328);
  }
  assert.notDeepEqual(makeRideCourse(1, 0).gates, makeRideCourse(1, 1).gates);
});

test('off-course judgement uses the active segment, not the infinite line', () => {
  const a = { x: 0, z: 0 }, b = { x: 10, z: 0 };
  assert.equal(segmentDistance({ x: 5, z: 6 }, a, b), 6);
  assert.equal(segmentDistance({ x: 14, z: 3 }, a, b), 5);
  assert.equal(segmentDistance({ x: 3, z: 4 }, a, a), 5);
});

test('advanced guard adds a second live encounter and stricter attack reading', () => {
  const basic = guardRules(1), advanced = guardRules(2);
  assert.equal(basic.rounds, 1); assert.equal(advanced.rounds, 2);
  assert.ok(advanced.swings > basic.swings);
  assert.ok(advanced.feints > basic.feints);
  assert.ok(advanced.tele < basic.tele);
  assert.ok(Number.isFinite(basic.maxBites) && Number.isFinite(advanced.maxSeconds));
});
