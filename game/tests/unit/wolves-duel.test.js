import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createEvents } from '../../src/core/events.js';
import { createScope } from '../../src/core/scope.js';
import { createWolves } from '../../src/actors/wolves.js';

const noop = () => {};

// Keep the production duel, event bus and scope. Only rendering and player animation
// are replaced: these cases exercise termination and cancellation without a WebGL page.
function arena() {
  const root = new THREE.Group();
  const body = {
    root, pos: root.position, yaw: Math.PI, visible: false, target: null,
    place(x, z, yaw) { this.pos.set(x, 0, z); this.yaw = yaw; },
    setVisible(value) { this.visible = value; },
    lookAt(value) { this.target = value; },
    setSpeed: noop, update: noop, pose: () => Promise.resolve(),
  };
  body.place(0, 5, Math.PI);
  const player = {
    pos: { x: 0, y: 0, z: 0 }, yaw: 0, mode: 'foot', lockSwing: noop,
    knockdown() { this.mode = 'down'; return Promise.resolve(); },
    rise() { this.mode = 'foot'; },
  };
  const events = createEvents(), log = [];
  for (const name of ['wolf:telegraph', 'wolf:lunge', 'wolf:bite', 'wolf:driven', 'wolf:release']) {
    events.on(name, data => log.push({ name, data }));
  }
  const G = {
    scene: new THREE.Scene(), assets: {}, shade: { patch: value => value },
    world: { terrain: { heightAt: () => 0 } }, actors: { player }, sys: {},
    state: { mode: 'play', fastText: false }, input: { locked: false },
    time: { now: 0 }, scope: createScope('duel-test'), events,
    rng: { next: () => 0.5 }, vrng: { next: () => 0.5 },
  };
  const wolves = createWolves(G);
  async function step(count = 1) {
    for (let i = 0; i < count; i++) {
      G.time.now += 1 / 60;
      G.scope.update(1 / 60); wolves.update(1 / 60);
      await Promise.resolve();
    }
  }
  async function settle(promise, maxSeconds = 90) {
    let settled = false, result, error;
    promise.then(value => { settled = true; result = value; }, e => { settled = true; error = e; });
    for (let i = 0; i < maxSeconds * 60 && !settled; i++) await step();
    assert.equal(settled, true, 'duel must finish within its playable budget');
    if (error) throw error;
    return result;
  }
  return { G, body, player, wolves, log, step, settle };
}

function assertReleased(h) {
  assert.equal(h.wolves.fighting, false);
  assert.equal(h.wolves.threat, false);
  assert.equal(h.wolves.next, null);
  assert.equal(h.body.visible, false);
  assert.equal(h.body.target, null);
  assert.equal(h.G.scope.pending, 0);
  assert.equal(h.wolves.debug.crouching + h.wolves.debug.feinting + h.wolves.debug.lunging, 0);
}

test('the defence bite limit returns failure once and releases the live threat', async () => {
  const h = arena();
  const result = await h.settle(h.wolves.duel({ wolf: h.body, maxBites: 2, feints: 0 }));
  assert.equal(result.result, 'retreated');
  assert.equal(result.bites, 2);
  assert.equal(result.driven, 0);
  assert.equal(h.log.filter(e => e.name === 'wolf:bite').length, 2);
  assert.equal(h.log.filter(e => e.name === 'wolf:driven').length, 0);
  assertReleased(h);
});

test('a finite defence clock excludes modal locks and dialogue time', async () => {
  const h = arena();
  h.G.input.locked = true;
  const pending = h.wolves.duel({ wolf: h.body, maxSeconds: 0.5, feints: 0 });
  let done = false; pending.then(() => { done = true; });
  await h.step(180);
  assert.equal(done, false, 'three locked seconds do not spend the half-second budget');
  h.G.input.locked = false; h.G.state.mode = 'dialogue';
  await h.step(180);
  assert.equal(done, false, 'dialogue also leaves the play budget intact');
  h.G.state.mode = 'play';
  const result = await h.settle(pending, 15);
  assert.equal(result.result, 'retreated');
  assert.equal(result.driven, 0);
  assertReleased(h);
});

test('story defaults keep offering a duel after repeated misses until two swings land', async () => {
  const h = arena();
  let bites = 0;
  h.G.events.on('wolf:bite', () => { bites++; });
  h.G.events.on('wolf:lunge', e => {
    if (bites < 5) return;
    h.G.events.emit('player:swing', { x: 0, z: 0, yaw: Math.atan2(e.x, e.z) });
  });
  const result = await h.settle(h.wolves.duel({ wolf: h.body, feints: 0 }));
  assert.equal(result.result, 'driven');
  assert.equal(result.bites, 5, 'the new camp limit is not imposed on story fights');
  assert.equal(result.swings, 2);
  assert.equal(h.log.filter(e => e.name === 'wolf:driven').length, 1);
  assertReleased(h);
});

test('leaving during a lunge cancels the finite clock and clears its combat window', async () => {
  const h = arena();
  const pending = h.wolves.duel({ wolf: h.body, maxSeconds: 30, maxBites: 4, feints: 0 });
  const rejected = assert.rejects(pending, { name: 'BeatAbort' });
  for (let i = 0; i < 600 && h.wolves.debug.lunging === 0; i++) await h.step();
  assert.equal(h.wolves.debug.lunging, 1, 'the cancellation happens during the live leap');
  h.G.scope.abort();
  await rejected;
  assert.equal(h.log.filter(e => e.name === 'wolf:driven').length, 0);
  assertReleased(h);
});
