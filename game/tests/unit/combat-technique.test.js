import test from 'node:test';
import assert from 'node:assert/strict';
import { createInput } from '../../src/core/input.js';
import { createCombat, TIMING } from '../../src/systems/combat.js';
import { pushContactFraction, slideAroundProps } from '../../src/actors/raiders.js';

const noop = () => {};
function encounter(hz = 60, distance = 1.9, weapon = 'sword') {
  const dt = 1 / hz, events = [], damage = [], pushes = [];
  const actor = { clip: 'stance', overlay: noop, update: noop, retime: noop, flinch: noop, play(clip) { this.clip = clip; } };
  const player = {
    actor, item: weapon, pos: { x: 0, y: 0, z: 0 }, yaw: 0, setScripted: noop, push: noop,
    drive(vx, vz, yaw, elapsed) { this.pos.x += vx * elapsed; this.pos.z += vz * elapsed; this.yaw = yaw; },
  };
  const foe = {
    id: 'partner', style: 'leader', state: 'idle', pos: { x: 0, y: 0, z: distance }, yaw: Math.PI, visible: true,
    actor: { socket: () => ({ getWorldPosition: out => out.set(foe.pos.x, 1, foe.pos.z) }) },
    t: 0, poise: 1000, maxPoise: 1000, engage(ctx) { this.engaged = ctx; }, disengage: noop, tip: noop, deflect: noop,
    hurt(n) {
      damage.push(n); this.poise -= n;
      if (['guard', 'windup', 'strike', 'chain'].includes(this.state)) return 'armor';
      if (this.state !== 'stagger') this.stagger(0.35);
      return 'flinch';
    },
    stagger(seconds, speed = 0.9) { this.state = 'stagger'; this.t = 0; this.staggerT = seconds; this.staggerStep = speed; },
    shove(x, z, distance) { pushes.push({ x, z, distance }); this.stagger(TIMING.technique.shove.opening, 0); },
  };
  const juice = {
    dt: x => x, realFor: x => x, slowmo: noop, hitStop: noop, reset: noop, shake: noop,
    haptic: noop, sparks: noop, dust: noop, scuff: noop, bladeContact: noop, clothImpact: noop,
  };
  const G = {
    time: { now: 0 }, actors: { player, cam: { yaw: 0 } }, state: { mode: 'play' },
    sys: { juice, firasa: { setAllowed: noop }, interact: { suspend: noop, resume: noop } },
    rng: { next: () => 0.99 }, events: { on: noop, emit: (name, data) => events.push({ name, data }) },
    scope: { task: noop, onEnd: noop },
  };
  G.input = createInput(G);
  const C = createCombat(G), fight = C.start({ foes: [foe], weapon });
  fight.nextAttack = Infinity;
  function step(input = {}) {
    G.input.feed(input); G.input.sample(dt); G.time.now += dt;
    player.combat.update(dt);
    // Model only the existing parry recoil so shove tests use its real 1.9 m engagement distance.
    if (foe.state === 'stagger') {
      const s = Math.max(0, Math.min(foe.t + juice.dt(dt), 0.25) - Math.min(foe.t, 0.25));
      foe.pos.z += s * foe.staggerStep; foe.t += juice.dt(dt);
      if (foe.t >= foe.staggerT) foe.state = 'idle';
    } else foe.t += juice.dt(dt);
    C.update(dt);
  }
  function advance(seconds, input = {}) { for (let i = 0; i < Math.ceil(seconds * hz); i++) step(input); }
  function incoming(attacker = foe) {
    attacker.state = 'strike'; attacker.struck = (attacker.struck || 0) + 1; attacker.impactAt = C.clock;
    fight.ctx.onActive(attacker, 'slash'); C.update(0);
  }
  const techniqueEvents = phase => events.filter(e => e.name === 'combat:technique' && e.data.phase === phase);
  return { G, C, fight, foe, player, actor, juice, dt, step, advance, incoming, events, damage, pushes, techniqueEvents };
}

test('sword technique is absent from staff encounters and clears when the fight ends', () => {
  const staff = encounter(60, 1.9, 'staff');
  assert.equal(staff.C.technique, null);
  staff.step({ press: ['technique'] }); staff.advance(1);
  assert.equal(staff.techniqueEvents('start').length, 0);
  const h = encounter(); const view = h.C.technique;
  assert.equal(h.C.technique, view, 'the HUD reads one stable object');
  h.fight.end(); assert.equal(h.C.technique, null);
});

test('a deliberate cut opens a visible guard after preparation and does not chain while held', () => {
  const h = encounter(); h.foe.state = 'guard'; h.foe.t = 0.3;
  h.step({ hold: ['technique'] }); h.advance(0.3);
  assert.equal(h.damage.length, 0, 'no instant guard damage on the press');
  h.advance(0.25);
  assert.equal(h.foe.state, 'stagger');
  assert.equal(h.techniqueEvents('hit')[0].data.guarded, true);
  assert.equal(h.damage[0], TIMING.technique.break.damage);
  h.advance(1.5);
  assert.equal(h.techniqueEvents('start').length, 1, 'holding the new button does not auto-repeat');
});

test('an incoming blow punishes the heavy windup and cancels its pending hit', () => {
  const h = encounter();
  h.step({ press: ['technique'] }); h.advance(0.18); h.incoming(); h.advance(0.8);
  assert.equal(h.C.player.poise, 100 - TIMING.poise.hit);
  assert.equal(h.damage.length, 0);
  assert.equal(h.techniqueEvents('hit').length, 0);
});

test('the heavy cut does not interrupt a committed enemy strike as if it were a guarded blade', () => {
  const h = encounter(); h.foe.state = 'windup';
  h.step({ press: ['technique'] }); h.advance(0.6);
  assert.equal(h.foe.state, 'windup');
  assert.equal(h.damage[0], Math.round(TIMING.technique.break.damage * TIMING.foe.armor));
  assert.equal(h.techniqueEvents('hit')[0].data.guarded, false);
});

test('a far earned shove whiffs instead of producing a remote body impact', () => {
  const h = encounter(); h.step({ hold: ['guard'] }); h.incoming();
  h.foe.pos.z = 3.1;
  h.step({ press: ['technique'], hold: [] }); h.advance(0.5);
  assert.equal(h.pushes.length, 0);
  assert.equal(h.damage.length, 0);
  assert.equal(h.techniqueEvents('whiff').length, 1);
  assert.ok(h.player.pos.z <= TIMING.technique.shove.lunge + 1e-8);
});

for (const hz of [20, 30, 60, 120]) {
  test(`a standard-distance parry offers one directional shove at ${hz} Hz`, () => {
    const h = encounter(hz);
    h.step({ hold: ['guard'] }); h.incoming();
    assert.equal(h.C.technique.kind, 'shove');
    h.step({ press: ['technique'], hold: [], move: { x: 1, y: 0 } });
    h.G.actors.cam.yaw = Math.PI; h.advance(0.5, { move: { x: 0, y: 0 } });
    assert.equal(h.pushes.length, 1, 'the normal parry distance closes to actual body contact');
    assert.ok(h.pushes[0].x < -0.5 && h.pushes[0].z > 0.7, 'the chosen side is captured at the press');
    assert.equal(h.C.ui.counter, false, 'the same opening cannot also buy a strong strike');
    assert.deepEqual(h.damage, [TIMING.technique.shove.damage]);
    assert.ok(h.foe.pos.z - h.player.pos.z <= TIMING.technique.shove.reach + 1e-8);
  });

  test(`technique input survives a hit-stop but a newer evade replaces it at ${hz} Hz`, () => {
    const h = encounter(hz); h.step({ hold: ['guard'] }); h.incoming();
    h.juice.dt = () => 0;
    h.step({ press: ['technique'], hold: [] }); h.advance(0.2);
    assert.equal(h.techniqueEvents('start').length, 0);
    h.juice.dt = x => x; h.advance(0.6);
    assert.equal(h.pushes.length, 1);

    const replaced = encounter(hz); replaced.step({ hold: ['guard'] }); replaced.incoming();
    replaced.juice.dt = () => 0;
    replaced.step({ press: ['technique'], hold: [] }); replaced.step({ dodge: { x: 1, y: 0 } });
    replaced.juice.dt = x => x; replaced.advance(0.8);
    assert.equal(replaced.techniqueEvents('start').length, 0);
    assert.equal(replaced.events.filter(e => e.name === 'combat:dodge').length, 1);
  });

  test(`the last displayed counter slice accepts shove, the following slice becomes heavy at ${hz} Hz`, () => {
    for (const late of [false, true]) {
      const h = encounter(hz); h.step({ hold: ['guard'] }); h.incoming();
      const end = h.C.clock + TIMING.counter;
      while (h.C.clock + h.dt < end - 1e-8) h.step();
      if (late) while (h.C.ui.counter) h.step();
      h.step({ press: ['technique'], hold: [] }); h.advance(0.6);
      assert.equal(h.techniqueEvents('start')[0].data.kind, late ? 'break' : 'shove');
    }
  });
}

for (const hz of [20, 30, 60, 120]) {
  test(`both offensive choices survive an early perfect dodge at ${hz} Hz`, () => {
    for (const action of ['technique', 'strike']) {
      const h = encounter(hz);
      h.step({ dodge: { x: 1, y: 0 } }); h.incoming();
      assert.equal(h.C.technique.kind, 'shove');
      h.step({ press: [action] });
      assert.equal(h.C.player.state, 'dodge', 'the response waits for the footwork to finish');
      h.advance(TIMING.dodge.time);
      assert.equal(h.actor.clip, action === 'technique' ? 'shove' : 'counter');
      assert.equal(h.C.ui.counter, false, 'starting the choice spends this opening');
    }
  });
}

test('a buffered shove spends the opening it answered when a second fighter is parried', () => {
  const h = encounter();
  const other = { ...h.foe, id: 'other', pos: { x: 0.3, y: 0, z: 1.8 } };
  h.fight.add(other);
  h.step({ hold: ['guard'] }); h.incoming();
  h.step({ press: ['technique'] });
  h.incoming(other);
  h.advance(0.1);
  const start = h.techniqueEvents('start');
  assert.equal(start.length, 1);
  assert.equal(start[0].data.foe, h.foe, 'the buffered shove keeps the first opponent');
  assert.equal(h.fight.counterFoe, other);
  assert.equal(h.C.ui.counter, true, 'a separate parry still offers the second fighter');
});

test('the last displayed shove still pushes away from the parried opponent when the lock passes to a neighbor', () => {
  const h = encounter(60);
  h.step({ hold: ['guard'] }); h.incoming();
  h.fight.add({ ...h.foe, id: 'neighbor', pos: { x: 0.8, y: 0, z: 0 }, state: 'circle' });
  const end = h.C.clock + TIMING.counter;
  while (h.C.clock + h.dt < end - 1e-8) h.step();
  assert.equal(h.C.technique.kind, 'shove');
  h.step({ press: ['technique'], hold: [] }); h.advance(0.5);
  assert.equal(h.techniqueEvents('hit')[0].data.foe, h.foe);
  assert.ok(h.pushes[0].z > 0.99, 'the palm pushes away from Dhari along the actual contact');
});

test('swept shove collision stops at the nearest body even when the entire obstacle is crossed in one tick', () => {
  assert.ok(Math.abs(pushContactFraction(0, 0, 0, 4, 0, 2, 0.4) - 0.4) < 1e-10);
  assert.equal(pushContactFraction(0, 0, 0, 4, 2, 2, 0.4), 1, 'a clear sideways miss stays clear');
  assert.equal(pushContactFraction(0, 0, 0, -1, 0, 0.2, 0.4), 1, 'an overlapping body can move away');
  assert.equal(pushContactFraction(0, 0, 0, 1, 0, 0.2, 0.4), 0, 'it cannot move further into an overlap');
});

test('after a shove, ordinary movement slides around the same rock and can move away freely', () => {
  const rock = { x: 0, z: 0, r: 0.65 }, out = { x: 0, z: 0 };
  slideAroundProps(-2, 0.5, 2, 0, [rock], out);
  assert.ok(Math.hypot(out.x, out.z) >= 1, 'the body stays outside the combined rock and body radius');
  assert.ok(out.x > -0.75 && out.z > 0.7, 'the unblocked tangent advances instead of sticking to the rock');
  const start = { ...out };
  slideAroundProps(start.x, start.z, -0.5, 0.5, [rock], out);
  assert.ok(Math.abs(out.x - start.x + 0.5) < 1e-8 && Math.abs(out.z - start.z - 0.5) < 1e-8, 'an escaping move keeps its full distance');
});

function beginTechnique(h, kind, keepGuard = false) {
  if (kind === 'shove') { h.step({ hold: ['guard'] }); h.incoming(); }
  else if (keepGuard) h.step({ hold: ['guard'] });
  h.step({ press: ['technique'], hold: keepGuard ? ['guard'] : [] });
  for (let n = 0; n < 30 && h.C.player.state !== 'technique'; n++) h.step();
  assert.equal(h.C.player.state, 'technique');
  assert.equal(h.techniqueEvents('start').at(-1).data.kind, kind);
  return h.C.clock;
}

for (const hz of [20, 30, 60, 120]) {
  test(`one accepted follow-up survives the whole heavy cut and runs once at ${hz} Hz`, () => {
    for (const action of ['strike', 'technique']) {
      const h = encounter(hz), view = h.C.actionState(action);
      assert.equal(view.state, 'ready');
      assert.equal(view.recovery, 1);
      beginTechnique(h, 'break');
      assert.equal(h.C.actionState(action), view, 'the UI view is reused');
      assert.equal(view.state, 'recovering');
      assert.equal(view.ready, false);
      assert.equal(view.acceptsInput, true);
      h.step({ press: [action] });
      assert.equal(h.C.actionState(action).state, 'queued');
      assert.equal(h.C.technique.queuedAction, action);
      h.advance(0.4);
      assert.equal(h.C.actionState(action).state, 'queued', 'the accepted press outlives the old 300 ms timeout');
      assert.ok(view.recovery > 0 && view.recovery < 1);
      h.advance(2);
      assert.equal(h.techniqueEvents('start').length, action === 'technique' ? 2 : 1);
      assert.equal(h.events.filter(e => e.name === 'combat:swing').length, action === 'strike' ? 1 : 0);
      assert.equal(h.C.actionState(action).state, 'ready');
      assert.equal(view.queuedAction, null);
      assert.equal(view.recovery, 1);
    }
  });

  test(`a new early defence can cancel either technique without refunding the shove at ${hz} Hz`, () => {
    for (const kind of ['break', 'shove']) for (const defend of ['guard', 'dodge']) {
      const h = encounter(hz); beginTechnique(h, kind);
      h.advance(0.05);
      h.step(defend === 'guard' ? { hold: ['guard'] } : { dodge: { x: 1, y: 0 } });
      assert.equal(h.C.player.state, defend);
      assert.equal(h.techniqueEvents('cancel').length, 1);
      h.advance(1);
      assert.equal(h.techniqueEvents('hit').length, 0);
      assert.equal(h.damage.length, 0);
      assert.equal(h.C.ui.counter, false, 'cancelling the earned shove does not restore its spent opening');
      assert.equal(h.C.technique.queuedAction, null);
    }
  });

  test(`the last displayed preparation slice can cancel but committed defence waits at ${hz} Hz`, () => {
    for (const kind of ['break', 'shove']) {
      const h = encounter(hz), start = beginTechnique(h, kind), S = TIMING.technique[kind];
      while (h.C.clock - start + h.dt < S.cancel - 1e-8) h.step();
      h.step({ hold: ['guard'] });
      assert.equal(h.C.player.state, 'guard', 'a displayed cancellable pose accepts a fresh defence');
      assert.equal(h.techniqueEvents('cancel').length, 1);

      const late = encounter(hz), lateStart = beginTechnique(late, kind);
      while (late.C.clock - lateStart < S.cancel + 1e-8) late.step();
      late.step({ dodge: { x: 1, y: 0 } });
      assert.equal(late.C.player.state, 'technique');
      assert.equal(late.C.technique.queuedAction, 'dodge');
      assert.equal(late.techniqueEvents('cancel').length, 0);
      const full = (S.hit - S.from) / S.speed + S.settle;
      while (late.C.clock - lateStart + late.dt < full - 1e-8) {
        late.step();
        assert.equal(late.events.filter(e => e.name === 'combat:dodge').length, 0, 'no defensive cancel during contact or recovery');
      }
      late.advance(0.6);
      assert.equal(late.techniqueEvents('hit').length, 1);
      assert.equal(late.events.filter(e => e.name === 'combat:dodge').length, 1);
      assert.equal(late.C.technique.queuedAction, null);

      const danger = encounter(hz); beginTechnique(danger, kind); danger.advance(S.cancel + 0.01);
      danger.step({ hold: ['guard'] }); danger.incoming();
      assert.equal(danger.C.player.poise, 100 - TIMING.poise.hit, 'a late guard cannot rescue a committed technique');
      assert.equal(danger.techniqueEvents('cancel').length, 0);
      danger.advance(0.8);
      assert.equal(danger.techniqueEvents('hit').length, 0, 'the incoming blow interrupts the technique');
    }
  });

  test(`a held guard never cancels preparation and a newer decision replaces one follow-up at ${hz} Hz`, () => {
    const held = encounter(hz); beginTechnique(held, 'break', true); held.advance(1);
    assert.equal(held.techniqueEvents('cancel').length, 0);
    assert.equal(held.techniqueEvents('hit').length, 1);

    const h = encounter(hz); beginTechnique(h, 'break'); h.advance(0.25);
    h.step({ press: ['technique'] });
    h.step({ press: ['strike'] });
    assert.equal(h.C.actionState('strike').state, 'queued');
    assert.equal(h.C.technique.state, 'recovering');
    assert.equal(h.C.technique.queuedAction, 'strike');
    h.advance(2);
    assert.equal(h.techniqueEvents('start').length, 1);
    assert.equal(h.events.filter(e => e.name === 'combat:swing').length, 1);
  });
}

test('queued follow-ups are discarded by pointer cancellation, pause, injury and encounter end', () => {
  for (const reason of ['pointer', 'pause', 'hit', 'end']) {
    const h = encounter(); beginTechnique(h, 'break');
    h.step({ press: ['strike'] });
    assert.equal(h.C.actionState('strike').state, 'queued');
    if (reason === 'pointer') {
      h.C.cancelPending('technique');
      assert.equal(h.C.actionState('strike').state, 'queued', 'an unrelated pointer cannot cancel another action');
      h.C.cancelPending('strike');
    } else if (reason === 'pause') {
      h.G.state.mode = 'dialogue'; h.step();
      assert.equal(h.C.actionState('strike').state, 'locked');
      h.G.state.mode = 'play';
    } else if (reason === 'hit') h.incoming();
    else {
      h.fight.end();
      assert.equal(h.C.actionState('strike'), null);
      assert.equal(h.C.technique, null);
      continue;
    }
    assert.equal(h.C.actionState('strike').queuedAction, null);
    h.advance(1.5);
    assert.equal(h.events.filter(e => e.name === 'combat:swing').length, 0);
    assert.equal(h.techniqueEvents('start').length, 1);
    if (reason === 'hit') assert.equal(h.techniqueEvents('hit').length, 0);
  }
});

test('blur and a hidden document flush a queued decision without requiring a simulation tick', t => {
  const oldWindow = globalThis.window, oldDocument = globalThis.document;
  globalThis.window = new EventTarget(); globalThis.document = new EventTarget();
  t.after(() => {
    if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
  });
  for (const hidden of [false, true]) {
    document.hidden = false;
    const h = encounter(); beginTechnique(h, 'break'); h.step({ press: ['strike'] });
    assert.equal(h.C.actionState('strike').state, 'queued');
    if (hidden) { document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); }
    else window.dispatchEvent(new Event('blur'));
    assert.equal(h.C.actionState('strike').queuedAction, null);
    document.hidden = false; h.advance(1.5);
    assert.equal(h.events.filter(e => e.name === 'combat:swing').length, 0);
  }
});
