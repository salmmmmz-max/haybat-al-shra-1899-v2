import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPlayer, GALLOP_HOLD } from '../../src/actors/player.js';
import { createInput } from '../../src/core/input.js';
import { createEvents } from '../../src/core/events.js';
import { createScope } from '../../src/core/scope.js';
import { makeRaceCourse, racePoint, raceCrossing, raceProjection, advanceRaceOpponent, raceWinner } from '../../src/systems/camp-race-rules.js';

test('saved race seeds reproduce closed courses with 12/24 ordered checkpoints inside the region', () => {
  for (const tier of [1, 2]) for (const seed of [0, 1, 19, 4294967295]) {
    const c = makeRaceCourse(tier, seed);
    assert.deepEqual(c, makeRaceCourse(tier, seed));
    assert.equal(c.checkpoints, tier === 1 ? 12 : 24);
    assert.equal(c.gates.length * c.laps, c.checkpoints);
    const a = racePoint(c, 0, {}), b = racePoint(c, c.length, {});
    assert.deepEqual(a, b);
    for (const p of c.points) assert.ok(Math.hypot(p.x - 45, p.z - 95) + c.radius < 328);
    assert.ok(c.total / c.speed > 140 && c.total / c.speed < 300);
  }
  assert.notDeepEqual(makeRaceCourse(1, 0).gates, makeRaceCourse(1, 1).gates);
});

test('only a forward crossing through the active flag opening counts', () => {
  const gate = { x: 0, z: 10, nx: 0, nz: 1 };
  assert.equal(raceCrossing(0, 8, 0, 12, gate, 4), .5);
  assert.equal(raceCrossing(4, 8, 4, 12, gate, 4), .5);
  assert.equal(raceCrossing(4.01, 8, 4.01, 12, gate, 4), -1);
  assert.equal(raceCrossing(0, 12, 0, 8, gate, 4), -1);
  assert.equal(raceCrossing(0, 10, 0, 10, gate, 4), -1);
  assert.equal(raceCrossing(0, 18, 0, 22, gate, 4), -1);
  // A full physical lap counts every gate once, in either seeded direction.
  for (const seed of [0, 1]) {
    const c = makeRaceCourse(1, seed), a = {}, b = {}; let cp = 0;
    racePoint(c, 0, a);
    for (let d = .4; d <= c.total + .4; d += .4) {
      racePoint(c, d, b);
      if (cp < c.checkpoints && raceCrossing(a.x, a.z, b.x, b.z, c.gates[cp % c.gates.length], c.radius) >= 0) cp++;
      Object.assign(a, b);
    }
    assert.equal(cp, c.checkpoints);
  }
});

test('every seed variant clears the opening ledge and acacia across the full race width', () => {
  // Conservative envelopes around the real W1 collider groups, measured during
  // rendered acceptance after a rider hit the ledge at (-12.7, 162).
  const obstacles = [{ x: -19, z: 141, r: 1 }, { x: -10.5, z: 157.5, r: 6 }, { x: 1.5, z: 162.5, r: 5 }];
  for (const tier of [1, 2]) for (let seed = 0; seed < 14; seed++) {
    const c = makeRaceCourse(tier, seed);
    for (const p of c.points) for (const o of obstacles) {
      assert.ok(Math.hypot(p.x - o.x, p.z - o.z) > o.r + c.radius + .9 + 1,
        `tier ${tier}, seed ${seed}: the flag opening plus camel body must clear authored props`);
    }
  }
});

test('standing is ordered leg progress, with no distance awarded for jumping ahead or skipping a lap', () => {
  const c = makeRaceCourse(1, 3), p = racePoint(c, c.length * .1, {}), out = {};
  assert.equal(raceProjection(c, 0, p.x, p.z, out), out);
  assert.ok(Math.abs(out.distance - c.length * .1) < .01);
  assert.ok(out.error < .01);
  const later = racePoint(c, c.length * .6, {});
  raceProjection(c, 0, later.x, later.z, out);
  assert.ok(out.distance <= c.length / c.gates.length);
  raceProjection(c, c.gates.length, p.x, p.z, out);
  assert.ok(Math.abs(out.distance - c.length * 1.1) < .01);
});

test('opponent acceleration and saved momentum are independent of tick rate and split sessions', () => {
  const results = [];
  for (const hz of [30, 60, 120]) {
    let r = { opponentDistance: 0, opponentSpeed: 0 };
    for (let i = 0; i < hz * 145; i++) {
      if (i === hz * 37) r = JSON.parse(JSON.stringify(r)); // reload: the clock does not advance while absent
      advanceRaceOpponent(r, 8.1, 1 / hz);
    }
    results.push(r);
  }
  for (const r of results) {
    assert.ok(Math.abs(r.opponentDistance - (8.1 * 145 - 8.1 / 1.4)) < 1e-8);
    assert.ok(Math.abs(r.opponentSpeed - 8.1) < 1e-10);
  }
});

test('finish order uses within-tick crossing times, and timeout cannot override an earned finish', () => {
  assert.equal(raceWinner(-1, -1), null);
  assert.equal(raceWinner(-1, -1, true), 'timeout');
  assert.equal(raceWinner(.4, .7), 'player');
  assert.equal(raceWinner(.7, .4), 'opponent');
  assert.equal(raceWinner(-1, .9), 'opponent');
  assert.equal(raceWinner(.5, .5), 'player');
  assert.equal(raceWinner(.4, -1, true), 'player');
});

test('ride snapshots restore momentum only on a mounted controller and reject invalid data atomically', async () => {
  const G = { scene: new THREE.Scene(), assets: { model: () => null, instance: () => null, meta: () => null },
    shade: { patch: x => x }, vrng: { next: () => .5 },
    world: { terrain: { heightAt: () => 0, softAt: () => 0, surfaceAt: () => 'sand' }, props: { colliders: [] } },
    actors: { cam: { yaw: 0, moveYaw: 0 } }, time: { now: 0 }, state: { mode: 'play', fastText: true }, sys: {},
    scope: createScope('race-resume'), events: createEvents() };
  G.input = createInput(G);
  const p = G.actors.player = createPlayer(G); p.spawn(0, 0, 0);
  const snapshot = { speed: 8.5, yaw: 1.25, yawRate: -.18, rideTier: 3, gallopT: 8 }, out = {};
  assert.equal(p.captureRide(out), false); assert.equal(p.restoreRide(snapshot), false);
  const root = new THREE.Group(), saddle = new THREE.Group(); root.add(saddle); saddle.position.y = 1.8; G.scene.add(root);
  const camel = { root, saddle, pos: root.position, yaw: 0, kneeling: false, speed: 0,
    place(x, z, y = this.yaw) { this.pos.set(x, 0, z); this.yaw = y; root.rotation.y = y; },
    setSpeed(n) { this.speed = n; }, pose(name) { this.kneeling = name === 'kneel'; return Promise.resolve(); } };
  let mounted = false; const promise = p.mount(camel).then(() => { mounted = true; });
  for (let i = 0; i < 120 && !mounted; i++) {
    G.input.sample(1 / 60); G.time.now += 1 / 60; G.scope.update(1 / 60); p.update(1 / 60);
    for (let k = 0; k < 10; k++) await null;
  }
  assert.equal(mounted, true); await promise;
  assert.equal(p.restoreRide(snapshot), true); assert.equal(p.captureRide(out), true);
  assert.deepEqual(out, { ...snapshot, gallopT: GALLOP_HOLD });
  const prior = { ...out };
  for (const bad of [{ speed: NaN }, { yaw: Infinity }, { yawRate: 5 }, { rideTier: 1.5 }, { gallopT: -1 }]) {
    assert.equal(p.restoreRide({ ...snapshot, ...bad }), false); p.captureRide(out); assert.deepEqual(out, prior);
  }
  p.setScripted(true); assert.equal(p.restoreRide(snapshot), false); p.setScripted(false);
  assert.equal(p.restoreRide(prior), true); assert.equal(p.speed, prior.speed);
  camel.kneeling = true; assert.equal(p.restoreRide(snapshot), false);
  G.scope.abort();
});
