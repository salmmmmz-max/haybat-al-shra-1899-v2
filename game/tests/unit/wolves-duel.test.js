import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createEvents } from '../../src/core/events.js';
import { createScope } from '../../src/core/scope.js';
import { createWolves } from '../../src/actors/wolves.js';

const noop = () => {};

// Keep the production duel, event bus and scope. Only rendering and player animation
// are replaced: these cases exercise termination and cancellation without a WebGL page.
function arena(hz = 60) {
  const dt = 1 / hz;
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
    pos: { x: 0, y: 0, z: 0 }, yaw: 0, mode: 'foot', actor: {}, lockSwing: noop,
    knockdown() { this.mode = 'down'; return Promise.resolve(); },
    rise() { this.mode = 'foot'; },
  };
  const events = createEvents(), log = [];
  for (const name of ['wolf:telegraph', 'wolf:lunge', 'wolf:bite', 'wolf:driven', 'wolf:release', 'wolf:repelled', 'wolf:evaded', 'wolf:grapple']) {
    events.on(name, data => log.push({ name, data, time: G.time.now }));
  }
  const G = {
    scene: new THREE.Scene(), assets: {}, shade: { patch: value => value },
    world: { terrain: { heightAt: () => 0 } }, actors: { player }, sys: {},
    state: { mode: 'play', fastText: false }, input: { locked: false },
    time: { now: 0 }, scope: createScope('duel-test'), events,
    rng: { next: () => 0.5 }, vrng: { next: () => 0.5 },
  };
  const wolves = createWolves(G);
  async function step(count = 1, consumeInput = null) {
    for (let i = 0; i < count; i++) {
      G.time.now += dt;
      G.scope.update(dt); wolves.update(dt);
      // Production order: scope tasks run first, then the wolf, then interact consumes this frame's sampled input.
      if (consumeInput) consumeInput();
      await Promise.resolve();
    }
  }
  async function settle(promise, maxSeconds = 90, consumeInput = null) {
    let settled = false, result, error;
    promise.then(value => { settled = true; result = value; }, e => { settled = true; error = e; });
    for (let i = 0; i < maxSeconds * hz && !settled; i++) await step(1, consumeInput);
    assert.equal(settled, true, 'duel must finish within its playable budget');
    if (error) throw error;
    return result;
  }
  return { G, body, player, wolves, log, step, settle, dt, hz };
}

function assertReleased(h) {
  assert.equal(h.wolves.fighting, false);
  assert.equal(h.wolves.threat, false);
  assert.equal(h.wolves.next, null);
  assert.equal(h.body.visible, false);
  assert.equal(h.body.target, null);
  assert.equal(h.G.scope.pending, 0);
  assert.equal(h.wolves.debug.crouching + h.wolves.debug.feinting + h.wolves.debug.lunging, 0);
  assert.deepEqual(h.wolves.duelState, { active: false, responsive: false, phase: 'ready', hits: 0, required: 0, recovery: 0 });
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

for (const hz of [20, 30, 60, 120]) {
  test(`responsive confirmation follows the staff contact and local reach at ${hz} Hz`, async () => {
    const h = arena(hz); h.body.hero = true;
    const publicState = h.wolves.duelState;
    let leap = null, pressedAt = null, contactDistance = null, phaseAtHit = null;
    h.G.events.on('wolf:lunge', e => { leap = { time: h.G.time.now, yaw: Math.atan2(e.x, e.z) }; });
    h.G.events.on('wolf:repelled', e => {
      contactDistance = Math.hypot(e.x - h.player.pos.x, e.z - h.player.pos.z);
      phaseAtHit = { ...h.wolves.duelState };
    });
    const pending = h.wolves.duel({ wolf: h.body, responsive: true, swings: 1, feints: 0 });
    const result = await h.settle(pending, 20, () => {
      if (!leap || pressedAt !== null || h.G.time.now < leap.time + 0.15 - 1e-8) return;
      pressedAt = h.G.time.now;
      h.G.events.emit('player:swing', { ...h.player.pos, yaw: leap.yaw });
      h.G.events.emit('anim:contact', { actor: h.player.actor, kind: 'swing', clip: 'torch', in: 0.195 });
    });
    const hits = h.log.filter(e => e.name === 'wolf:repelled');
    assert.equal(result.swings, 1); assert.equal(result.bites, 0); assert.equal(hits.length, 1);
    assert.ok(hits[0].time - pressedAt >= 0.195 - 1e-8, 'confirmation cannot outrun the arm');
    assert.ok(hits[0].time - pressedAt <= 0.195 + h.dt + 1e-8, 'no wait for the old full leap');
    assert.ok(contactDistance <= 2.6, `contact was local (${contactDistance})`);
    assert.equal(phaseAtHit.phase, 'recoil'); assert.equal(phaseAtHit.hits, 1);
    assert.equal(hits[0].data.final, true); assert.equal(hits[0].data.responsive, true);
    assert.equal(h.wolves.duelState, publicState, 'HUD state object stays stable through teardown');
    assertReleased(h);
  });

  test(`the sampled landing-tick strike counts, the next tick does not at ${hz} Hz`, async () => {
    for (const late of [false, true]) {
      const h = arena(hz); h.body.hero = true;
      let impact = null, yaw = 0, sent = false;
      h.G.events.on('wolf:lunge', e => { impact = h.wolves.clock + 0.6; yaw = Math.atan2(e.x, e.z); });
      const result = await h.settle(h.wolves.duel({ wolf: h.body, responsive: true, swings: 1, maxBites: 1, feints: 0 }), 20, () => {
        if (sent || impact === null || h.wolves.clock < impact + (late ? h.dt : 0) - 1e-8) return;
        sent = true; h.G.events.emit('player:swing', { ...h.player.pos, yaw });
      });
      assert.equal(sent, true);
      assert.equal(result.swings, late ? 0 : 1);
      assert.equal(result.bites, late ? 1 : 0);
      assertReleased(h);
    }
  });
}

test('a side-step clears a committed guard leap without teleporting or awarding a hit', async () => {
  const h = arena(); h.body.hero = true;
  let moving = false, vx = 0, vz = 0;
  h.G.events.on('wolf:lunge', e => {
    const yaw = Math.atan2(e.x, e.z);
    moving = true; vx = Math.cos(yaw) * 6; vz = -Math.sin(yaw) * 6;
  });
  h.G.events.on('wolf:evaded', () => { moving = false; });
  const result = await h.settle(h.wolves.duel({ wolf: h.body, responsive: true, maxSeconds: 3.9, feints: 0 }), 20, () => {
    if (moving) { h.player.pos.x += vx * h.dt; h.player.pos.z += vz * h.dt; }
  });
  assert.ok(Math.hypot(h.player.pos.x, h.player.pos.z) > 2.4);
  assert.equal(h.log.filter(e => e.name === 'wolf:evaded' && e.data.responsive).length, 1);
  assert.equal(h.log.filter(e => e.name === 'wolf:grapple').length, 0);
  assert.equal(result.swings, 0); assert.equal(result.bites, 0); assert.equal(result.result, 'retreated');
  assertReleased(h);
});

test('a well-timed press cannot repel the wolf after the player has left staff reach', async () => {
  const h = arena(); h.body.hero = true;
  h.G.events.on('wolf:lunge', e => {
    h.G.events.emit('player:swing', { ...h.player.pos, yaw: Math.atan2(e.x, e.z) });
    h.player.pos.x += 5;
  });
  const result = await h.settle(h.wolves.duel({ wolf: h.body, responsive: true, maxSeconds: 3.9, feints: 0 }), 20);
  assert.equal(result.swings, 0); assert.equal(result.bites, 0);
  assert.equal(h.log.filter(e => e.name === 'wolf:repelled').length, 0);
  assert.equal(h.log.filter(e => e.name === 'wolf:evaded').length, 1);
  assertReleased(h);
});

test('modal input locks freeze the actual responsive leap as well as its time budget', async () => {
  const h = arena();
  const pending = h.wolves.duel({ wolf: h.body, responsive: true, maxSeconds: 15, feints: 0 });
  const rejected = assert.rejects(pending, { name: 'BeatAbort' });
  for (let i = 0; i < 600 && h.wolves.duelState.phase !== 'lunge'; i++) await h.step();
  await h.step(6);
  const before = { x: h.body.pos.x, z: h.body.pos.z, clock: h.wolves.clock, phase: h.wolves.duelState.phase };
  h.G.input.locked = true; await h.step(120);
  assert.deepEqual({ x: h.body.pos.x, z: h.body.pos.z, clock: h.wolves.clock, phase: h.wolves.duelState.phase }, before);
  h.G.scope.abort(); await rejected;
  assertReleased(h);
});

test('cancelling a responsive pin releases its player controls immediately and once', async () => {
  const h = arena(); let released = 0;
  h.player.responsiveWolfDuel = () => ({ remove() { released++; h.player.mode = 'foot'; } });
  h.G.sys.combat = { qte: () => h.G.scope.task(() => undefined) };
  const pending = h.wolves.duel({ wolf: h.body, responsive: true, maxSeconds: 30, feints: 0 });
  const rejected = assert.rejects(pending, { name: 'BeatAbort' });
  for (let i = 0; i < 600 && h.player.mode !== 'down'; i++) await h.step();
  assert.equal(h.wolves.duelState.phase, 'grapple');
  h.G.scope.abort();
  assert.equal(released, 1); assert.equal(h.player.mode, 'foot'); assert.equal(h.wolves.duelState.active, false);
  await rejected; assert.equal(released, 1);
  assertReleased(h);
});
