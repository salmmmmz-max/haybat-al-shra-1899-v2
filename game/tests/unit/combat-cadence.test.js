import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoop } from '../../src/core/loop.js';

function scene() {
  const events = [], slices = [], time = { now: 0, dt: 0, frame: 0, scale: 1 };
  const rootScope = { update: () => events.push('scope') };
  const loop = createLoop({ time, rootScope, scope: rootScope, input: { sample: () => events.push('input') },
    renderer: { render: () => events.push('draw') } });
  const fight = { active: false };
  loop.add({ update() { events.push('chapter'); fight.active = true; } }, 10);
  const hero = loop.add({ update(dt, edges = true) { events.push('hero'); slices.push({ dt, edges, now: time.now }); } }, 20);
  loop.add({ update(dt) { events.push('npc'); assert.equal(dt, time.dt); } }, 30);
  const foe = loop.add({ update: () => events.push('foe') }, 31);
  loop.add({ lateUpdate: () => events.push('camera') }, 80);
  loop.coupleUpdates([foe, hero], () => fight.active);
  return { loop, fight, time, events, slices, foe };
}

test('a slow fight samples input, runs the chapter, updates bystanders and draws once', () => {
  const s = scene();
  s.loop.tick(1 / 20);
  assert.deepEqual(s.events, ['input', 'scope', 'chapter', 'hero', 'foe', 'hero', 'foe', 'hero', 'npc', 'foe', 'camera', 'draw']);
  assert.deepEqual(s.slices.map(x => x.edges), [true, false, false]);
  for (const [i, x] of s.slices.entries()) {
    assert.equal(x.dt, 1 / 60);
    assert.ok(Math.abs(x.now - (i + 1) / 60) < 1e-12);
  }
  assert.equal(s.time.now, 1 / 20);
  assert.equal(s.time.dt, 1 / 20);
  assert.equal(s.time.frame, 1);
});

test('the last slice receives remaining time when a fight ends, and pause stops all combat', () => {
  const s = scene();
  s.foe.update = () => { s.fight.active = false; };
  s.loop.tick(1 / 20);
  assert.deepEqual(s.slices.map(x => x.edges), [true, false]);
  assert.ok(Math.abs(s.slices[1].dt - 2 / 60) < 1e-12);
  s.events.length = 0;
  s.time.scale = 0; s.loop.tick(1 / 20);
  assert.deepEqual(s.events, ['input', 'draw']);
  assert.equal(s.time.now, 1 / 20);
});

test('a regular frame preserves normal ordering and a failing callback restores host time', () => {
  const s = scene();
  s.loop.tick(1 / 60);
  assert.deepEqual(s.events, ['input', 'scope', 'chapter', 'hero', 'npc', 'foe', 'camera', 'draw']);
  s.foe.update = () => { throw new Error('callback'); };
  assert.throws(() => s.loop.tick(1 / 20), /callback/);
  assert.equal(s.time.now, 1 / 60 + 1 / 20);
  assert.equal(s.time.dt, 1 / 20);
});

test('quantized display intervals preserve the ordinary 60 Hz path and all elapsed time', () => {
  for (const [dt, count] of [[1 / 59.94, 1], [0.016, 1], [0.0167, 1], [0.017, 1], [0.02, 2], [0.0334, 2], [0.05, 3], [0.1, 3]]) {
    const s = scene();
    s.loop.tick(dt);
    assert.equal(s.slices.length, count);
    assert.ok(Math.abs(s.slices.reduce((sum, slice) => sum + slice.dt, 0) - dt) < 1e-12);
    assert.equal(s.time.now, dt);
  }
});
