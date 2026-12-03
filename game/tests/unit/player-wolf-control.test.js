import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPlayer } from '../../src/actors/player.js';
import { createInput } from '../../src/core/input.js';
import { createEvents } from '../../src/core/events.js';
import { createScope } from '../../src/core/scope.js';
import { createInteract } from '../../src/systems/interact.js';

function arena(hz = 60) {
  const G = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    assets: { instance: () => null, model: () => null, meta: () => null },
    shade: { patch: value => value }, vrng: { next: () => 0.5 },
    world: { terrain: { heightAt: () => 0, softAt: () => 0, surfaceAt: () => 'sand' },
      props: { colliders: [], make: () => new THREE.Group() } },
    actors: { cam: { yaw: 0, moveYaw: 0 }, wolves: { threat: true, next: { pos: { x: 0, y: 0, z: 5 } } } },
    time: { now: 0 }, state: { mode: 'play', fastText: false }, sys: {},
    scope: createScope('player-guard-test'), events: createEvents(),
  };
  G.input = createInput(G);
  const player = G.actors.player = createPlayer(G);
  player.spawn(0, 0, 0); player.equip('staff');
  const interact = G.sys.interact = createInteract(G);
  const swings = []; G.events.on('player:swing', e => swings.push({ ...e }));
  const dt = 1 / hz;
  function step(input = {}) {
    G.input.feed(input); G.input.sample(dt); G.time.now += dt;
    G.scope.update(dt); player.update(dt); interact.update(dt);
  }
  function advance(seconds, input = {}) { for (let i = 0; i < Math.round(seconds * hz); i++) step(input); }
  return { G, player, interact, swings, step, advance, dt };
}

for (const hz of [20, 30, 60, 120]) {
  test(`striking preserves a lateral or backward stick displacement at ${hz} Hz`, () => {
    for (const move of [{ x: 0.6, y: 0 }, { x: 0, y: -0.6 }]) {
      const walk = arena(hz), strike = arena(hz);
      for (const h of [walk, strike]) { h.player.responsiveWolfDuel(); h.advance(0.3, { move }); }
      strike.step({ press: ['interact'], move }); walk.step({ move });
      strike.advance(0.25, { move }); walk.advance(0.25, { move });
      assert.ok(Math.abs(strike.player.pos.x - walk.player.pos.x) < 1e-8);
      assert.ok(Math.abs(strike.player.pos.z - walk.player.pos.z) < 1e-8, 'aim cannot pull the side-step/retreat toward the wolf');
      assert.equal(strike.swings.length, 1);
      walk.G.scope.abort(); strike.G.scope.abort();
    }
  });
}

test('both wolf strike inputs use the staff verb and produce one swing', () => {
  for (const input of [['interact'], ['strike'], ['interact', 'strike']]) {
    const h = arena(); h.step({ press: input });
    assert.equal(h.interact.verb.labelKey, 'verb.staffStrike');
    assert.equal(h.swings.length, 1);
    h.G.scope.abort();
  }
  const h = arena(); h.G.sys.combat = { ownsButton: true };
  h.step({ press: ['strike', 'interact'] });
  assert.equal(h.swings.length, 0, 'the QTE keeps exclusive ownership');
  h.G.scope.abort();
});

test('pin cancellation discards queued swings, restores the animation clock and leaves the player standing', () => {
  const h = arena(), priorClock = seconds => seconds;
  h.player.actor.realFor = priorClock;
  const control = h.player.responsiveWolfDuel();
  h.step({ press: ['strike'] }); h.step({ press: ['strike'] });
  h.player.knockdown(3.2, { slide: 0 });
  assert.equal(h.player.mode, 'down'); assert.equal(h.player.swinging, false); assert.equal(h.player.swingRecovery, 0);
  h.G.scope.abort();
  assert.equal(h.player.mode, 'foot'); assert.equal(h.player.actor.realFor, priorClock);
  control.remove();
  h.G.scope = createScope('after-guard'); h.advance(1);
  assert.equal(h.swings.length, 1, 'the buffered second tap cannot leak into the camp');
  assert.equal(h.player.swinging, false);
  h.G.scope.abort();
});

test('a stale release cannot remove the next guard controls', () => {
  const h = arena(), priorClock = seconds => seconds;
  h.player.actor.realFor = priorClock;
  const old = h.player.responsiveWolfDuel(), current = h.player.responsiveWolfDuel();
  const activeClock = h.player.actor.realFor;
  old.remove(); assert.equal(h.player.actor.realFor, activeClock);
  current.remove(); assert.equal(h.player.actor.realFor, priorClock);
  h.G.scope.abort();
});

test('guard movement and recovery share a hit-stop without consuming the queued action', () => {
  const h = arena(); let scale = 1;
  h.G.sys.juice = { dt: dt => dt * scale, realFor: seconds => scale ? seconds / scale : seconds };
  h.player.responsiveWolfDuel(); h.step({ move: { x: 0.6, y: 0 }, press: ['strike'] });
  h.advance(0.1, { move: { x: 0.6, y: 0 } });
  const x = h.player.pos.x, recovery = h.player.swingRecovery;
  scale = 0; h.advance(0.2, { move: { x: 0.6, y: 0 } });
  assert.equal(h.player.pos.x, x); assert.equal(h.player.swingRecovery, recovery);
  scale = 1; h.advance(0.5, { move: { x: 0, y: 0 } });
  assert.equal(h.player.swingRecovery, 0);
  h.G.scope.abort();
});
