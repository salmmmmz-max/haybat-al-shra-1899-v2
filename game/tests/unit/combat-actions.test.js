import test from 'node:test';
import assert from 'node:assert/strict';
import { createInput } from '../../src/core/input.js';
import { createCombat, TIMING } from '../../src/systems/combat.js';

const noop = () => {};
const rates = [20, 30, 60, 120];

// A stationary sparring partner. Drive the production input sampler, player combat hook,
// damage resolution and HUD together, with no renderer or AI scheduling.
function spar(hz) {
  const dt = 1 / hz, events = [], damage = [];
  const actor = {
    clip: 'stance', overlay: noop, update: noop, retime: noop, flinch: noop,
    play(clip) { this.clip = clip; },
  };
  const player = {
    actor, item: 'sword', pos: { x: 0, y: 0, z: 0 }, yaw: 0, setScripted: noop, push: noop,
    drive(vx, vz, yaw, elapsed) {
      this.pos.x += vx * elapsed; this.pos.z += vz * elapsed; this.yaw = yaw;
    },
  };
  const foe = {
    id: 'opponent', style: 'basic', state: 'idle', pos: { x: 0, y: 0, z: 1.25 }, yaw: Math.PI, visible: true,
    actor: { socket: () => ({ getWorldPosition: point => point.set(foe.pos.x, 1, foe.pos.z) }) },
    engage() { this.engaged = true; }, disengage: noop, tip: noop,
    hurt(n) { damage.push(n); }, stagger() { this.state = 'stagger'; },
  };
  const juice = {
    dt: seconds => seconds, realFor: seconds => seconds, slowmo: noop, hitStop: noop, reset: noop,
    shake: noop, haptic: noop, sparks: noop, dust: noop, scuff: noop, bladeContact: noop, clothImpact: noop,
  };
  const G = {
    time: { now: 0 }, actors: { player, cam: { yaw: 0 } }, state: { mode: 'play' },
    sys: { juice, firasa: { setAllowed: noop }, interact: { suspend: noop, resume: noop } },
    rng: { next: () => 0.99 }, events: { on: noop, emit: (name, data) => events.push({ name, data }) },
    scope: { task: noop, onEnd: noop },
  };
  G.input = createInput(G);
  const C = createCombat(G), fight = C.start({ foes: [foe] });
  fight.nextAttack = Infinity;
  function step(input = {}, elapsed = dt) {
    G.input.feed(input); G.input.sample(elapsed); G.time.now += elapsed;
    player.combat.update(elapsed); C.update(elapsed);
  }
  function advance(seconds) {
    for (let i = 0, n = Math.round(seconds * hz); i < n; i++) step();
  }
  function incoming() {
    foe.state = 'strike'; foe.struck = 1; foe.impactAt = C.clock;
    fight.ctx.onActive(foe, 'slash'); C.update(0);
  }
  return { G, C, dt, foe, player, actor, step, advance, incoming, events, damage, juice };
}

test('the same sampled guard edge cannot renew the parry on later slices of a long frame', () => {
  const h = spar(60);
  h.step({ hold: ['guard'] });
  for (let i = 0; i < 2; i++) {
    h.G.time.now += h.dt;
    h.player.combat.update(h.dt, false);
    h.C.update(h.dt);
  }
  while (h.C.clock < TIMING.parry + 2 * h.dt) h.step({ hold: ['guard'] });
  h.incoming();
  assert.equal(h.C.active.stats.parries, 0);
  assert.equal(h.C.active.stats.blocks, 1);
});

test('ending an encounter while a counter is offered clears its action and meter', () => {
  const h = spar(60);
  h.step({ hold: ['guard'] }); h.incoming();
  assert.equal(h.C.ui.counter, true);
  h.C.active.endT = h.G.time.now; h.C.active.endResult = 'won';
  h.C.update(0);
  assert.equal(h.C.active, null);
  assert.equal(h.C.ui.counter, false);
  assert.equal(h.C.ui.counterFraction, 0);
});

test('dialogue freezes the held stance and ignores fight inputs until play resumes', () => {
  const h = spar(60);
  h.step({ hold: ['guard'] });
  const heldAt = h.C.clock;
  h.G.state.mode = 'dialogue';
  h.step({ hold: [], press: ['strike'] }); h.advance(0.5);
  assert.equal(h.C.clock, heldAt);
  assert.equal(h.C.player.state, 'guard');
  h.G.state.mode = 'play';
  h.step();
  assert.equal(h.C.player.state, 'ready');
  assert.equal(h.events.filter(e => e.name === 'combat:swing').length, 0);
});

for (const hz of rates) {
  test(`the final part of either counter opening rewards the press once at ${hz} Hz`, () => {
    for (const parry of [true, false]) {
      const h = spar(hz);
      h.step(parry ? { hold: ['guard'] } : { dodge: { x: 0, y: -1 } });
      h.incoming();
      // Let the back-step finish before resetting the target comfortably inside blade reach.
      const duration = parry ? TIMING.counter : TIMING.perfect.counter;
      h.advance(duration - 0.1);
      h.foe.pos.z = h.player.pos.z + 1.25;
      const remaining = h.C.ui.counterFraction;
      assert.ok(h.C.ui.counter, 'the prompt offers a counter');
      h.step({ press: ['strike'], hold: [] });
      assert.equal(h.actor.clip, 'counter', 'an offered counter starts the rising cut');
      assert.ok(remaining > 0 && remaining <= 0.22);
      assert.equal(h.C.ui.counter, false, 'commit spends the opening');
      h.advance(0.3);
      assert.deepEqual(h.damage, [parry ? TIMING.foe.counter : TIMING.perfect.dmg]);
      h.foe.state = 'idle';
      h.advance(0.5); h.step({ press: ['strike'] }); h.advance(0.25);
      assert.deepEqual(h.damage, [parry ? TIMING.foe.counter : TIMING.perfect.dmg, TIMING.foe.strike]);
    }
  });

  test(`guard and strike can replace an earlier follow-up at ${hz} Hz`, () => {
    const h = spar(hz);
    h.step({ press: ['strike'] }); h.advance(0.10);
    h.step({ press: ['strike'] }); h.step({ hold: ['guard'] }); h.advance(0.8);
    assert.deepEqual(h.events.filter(e => e.name === 'combat:swing').map(e => e.data.combo), [1]);
    assert.equal(h.C.player.state, 'guard');

    const duel = spar(hz);
    duel.step({ press: ['strike'] }); duel.advance(0.05);
    duel.step({ dodge: { x: -1, y: 0 } }); duel.step({ press: ['strike'] }); duel.advance(0.7);
    assert.deepEqual(duel.events.filter(e => e.name === 'combat:swing').map(e => e.data.combo), [1, 2]);
    assert.equal(duel.events.filter(e => e.name === 'combat:dodge').length, 0);
  });

  test(`a deliberate chain can be played while the guard button stays held at ${hz} Hz`, () => {
    const h = spar(hz);
    h.step({ hold: ['guard'] }); h.step({ press: ['strike'] }); h.advance(0.15);
    h.step({ press: ['strike'] }); h.advance(0.9);
    assert.deepEqual(h.events.filter(e => e.name === 'combat:swing').map(e => e.data.combo), [1, 2]);
    assert.equal(h.C.player.state, 'guard');
    assert.equal(h.C.player.combo, 0);
  });

  test(`a strike in the last displayed counter frame counts, the next frame does not at ${hz} Hz`, () => {
    for (const late of [false, true]) {
      const h = spar(hz);
      h.step({ hold: ['guard'] }); h.incoming();
      const end = h.C.clock + TIMING.counter;
      while (h.C.clock + h.dt < end - 1e-8) h.step();
      if (late) {
        while (h.C.ui.counter) h.step();
      } else {
        assert.ok(h.C.ui.counter);
      }
      h.step({ press: ['strike'], hold: [] }); h.advance(0.3);
      assert.deepEqual(h.damage, [late ? TIMING.foe.strike : TIMING.foe.counter]);
    }
  });

  test(`a buffered evade keeps its camera direction and its authored distance at ${hz} Hz`, () => {
    const h = spar(hz);
    h.step({ press: ['strike'] }); h.advance(0.10);
    h.step({ dodge: { x: 1, y: 0 } });
    h.G.actors.cam.yaw = Math.PI / 2;
    h.advance(0.8);
    const evades = h.events.filter(e => e.name === 'combat:dodge');
    assert.equal(evades.length, 1);
    assert.ok(Math.abs(evades[0].data.x + 1) < 1e-8 && Math.abs(evades[0].data.z) < 1e-8, 'direction is captured at the flick');
    assert.ok(Math.abs(h.player.pos.x + TIMING.dodge.dist) < 1e-8, `travelled ${-h.player.pos.x} m`);
  });

  test(`dodge distance includes partial ticks and a mid-step freeze at ${hz} Hz`, () => {
    const h = spar(hz);
    h.step({ dodge: { x: 1, y: 0 } });
    h.juice.dt = () => 0; const frozen = h.player.pos.x; h.advance(0.15);
    assert.equal(h.player.pos.x, frozen);
    h.juice.dt = seconds => seconds * 0.73;
    h.advance(0.8);
    assert.ok(Math.abs(h.player.pos.x + TIMING.dodge.dist) < 1e-8, `travelled ${-h.player.pos.x} m`);
  });
}

function respond(hz, move, setup) {
  const h = spar(hz);
  if (setup) setup(h);
  h.step({ hold: ['guard'] }); h.incoming();
  h.step({ press: ['strike'], move });
  // Change direction while the parry animation still holds. Only the cue-time intent counts.
  h.step({ move: { x: 0, y: 0 } });
  while (!h.events.some(e => e.name === 'combat:swing')) h.step();
  const start = h.C.clock, side = h.C.player.stepSide;
  let hitAt;
  while (h.C.player.state !== 'guard' && h.C.clock - start < 1) {
    h.step({ hold: ['guard'] });
    if (hitAt === undefined && h.damage.length) hitAt = h.C.clock;
  }
  return { h, side, hit: hitAt - start, guard: h.C.clock - start };
}

for (const hz of rates) {
  test(`the earned side counter captures direction, costs guard time, and stays in reach at ${hz} Hz`, () => {
    const fast = respond(hz, { x: 0, y: 0 });
    assert.equal(fast.side, 0); assert.equal(fast.h.player.pos.x, 0);
    for (const sign of [-1, 1]) {
      const side = respond(hz, { x: 0.6 * sign, y: 0 }); // walking A/D magnitude
      assert.equal(side.side, sign);
      assert.ok(Math.abs(side.h.player.pos.x + 0.46 * sign) < 1e-7);
      assert.equal(side.h.player.pos.z, 0);
      assert.deepEqual(side.h.damage, [TIMING.foe.counter]);
      assert.equal(side.hit, fast.hit);
      assert.ok(side.guard - fast.guard >= 0.19 - 1 / hz);
      assert.equal(side.h.C.player.stepSide, 0);
    }
    for (const move of [{ x: 0.4, y: 0 }, { x: 0.7, y: 0.7 }, { x: 0.1, y: 0.95 }]) {
      const result = respond(hz, move);
      assert.equal(result.side, 0); assert.equal(result.guard, fast.guard);
    }
  });
}

test('side counter is swept against another active body, props, the arena and level edge', () => {
  const obstacle = h => { h.G.world = { props: { colliders: [{ x: -0.65, z: 0, r: 0.1 }] } }; };
  const bystander = h => { h.C.active.add({ ...h.foe, id: 'screen', pos: { x: -0.9, z: 0 }, hurt() { assert.fail('counter went to the bystander'); } }); };
  const arenaEdge = h => { h.C.active.arena = { cx: 0.8, cz: 0, r: 1 }; };
  const levelEdge = h => { h.G.world = { level: { current: { bounds: { x: 0.8, z: 0, r: 1 } } } }; };
  for (const setup of [obstacle, bystander, arenaEdge, levelEdge]) {
    const result = respond(60, { x: 1, y: 0 }, setup);
    assert.ok(Math.abs(result.h.player.pos.x + 0.2) < 1e-7, `${setup.name}: ${result.h.player.pos.x}`);
    assert.deepEqual(result.h.damage, [TIMING.foe.counter]);
  }
});

test('a control handoff between display frames preserves the side held at strike-down', () => {
  const h = spar(20);
  h.step({ hold: ['guard'] }); h.incoming();
  h.G.input.setMove(-0.8, 0); h.G.input.setHeld('strike', true);
  h.G.input.setMove(0.8, 0); h.G.input.setHeld('strike', false);
  h.step(); h.G.input.setMove(0, 0); h.advance(0.5);
  assert.equal(h.events.find(e => e.name === 'combat:swing').data.stepSide, -1);
  assert.deepEqual(h.damage, [TIMING.foe.counter]);
});

test('a side counter holds through hit-stop and stops at a prop entering its route after takeoff', () => {
  const h = spar(60);
  h.G.world = { props: { colliders: [] } };
  h.step({ hold: ['guard'] }); h.incoming();
  h.step({ press: ['strike'], move: { x: 1, y: 0 } }); h.step({ move: { x: 0, y: 0 } });
  for (let i = 0; i < 60 && h.player.pos.x > -0.05; i++) h.step();
  const x = h.player.pos.x;
  assert.ok(x < -0.05, 'the step has begun');
  h.juice.dt = () => 0; h.advance(0.15);
  assert.equal(h.player.pos.x, x);
  h.G.world.props.colliders.push({ x: x - 0.52, z: 0, r: 0.1 });
  h.juice.dt = dt => dt; h.advance(0.75);
  assert.ok(Math.abs(h.player.pos.x - (x - 0.07)) < 1e-7);
  assert.deepEqual(h.damage, [TIMING.foe.counter]);
});
