import test from 'node:test';
import assert from 'node:assert/strict';
import { createEvents } from '../../src/core/events.js';
import { createInput } from '../../src/core/input.js';
import { createCombat, TIMING } from '../../src/systems/combat.js';
import { createTrialSpar } from '../../src/chapters/trial-spar.js';

const noop = () => {};
function encounter(hz = 60) {
  const dt = 1 / hz, events = createEvents(), starts = [];
  const player = {
    item: 'sword', pos: { x: 0, y: 0, z: 0 }, yaw: 0,
    actor: { overlay: noop, update: noop, play: noop, retime: noop, flinch: noop },
    setScripted: noop, push: noop,
    drive(vx, vz, yaw, elapsed) { this.pos.x += vx * elapsed; this.pos.z += vz * elapsed; this.yaw = yaw; },
  };
  function foe(id, style, x, z, poise) {
    return {
      id, style, pos: { x, y: 0, z }, yaw: Math.PI, state: 'idle', visible: true,
      maxPoise: poise, poise, t: 0, out: false, engaged: null, busy: false,
      actor: { has: () => true, socket: () => ({ getWorldPosition: out => out.set(x, 1, z) }) },
      engage(ctx) { this.engaged = ctx; this.poise = ctx.poiseOf(this); this.state = 'approach'; },
      disengage() { this.engaged = null; },
      hurt(n) { this.poise -= n; return this.poise <= 0 ? 'down' : 'armor'; },
      knockDown() { this.out = true; this.state = 'down'; this.busy = false; },
      attack(pattern) { this.pattern = pattern; this.busy = true; this.state = 'approach'; return true; },
      stagger() { this.state = 'stagger'; this.pattern = null; this.busy = false; },
      tip: noop, flinch: noop,
    };
  }
  const pair = [foe('basic', 'basic', 0, 1.6, 110), foe('feinter', 'feinter', 4, 4, 130)];
  const leader = foe('leader', 'leader', 0, 6.3, 170);
  let transitions = 0;
  const spar = createTrialSpar(pair, leader, () => transitions++);
  const juice = {
    dt: x => x, realFor: x => x, slowmo: noop, hitStop: noop, reset: noop, shake: noop,
    haptic: noop, sparks: noop, dust: noop, scuff: noop, bladeContact: noop, clothImpact: noop,
  };
  const G = {
    time: { now: 0, scale: 1 }, state: { mode: 'play' }, actors: { player, cam: { yaw: 0 } },
    events, rng: { next: () => 0.99 }, scope: { task: noop, onEnd: noop },
    sys: { juice, firasa: { setAllowed: noop }, interact: { suspend: noop, resume: noop } },
  };
  G.input = createInput(G);
  const C = G.sys.combat = createCombat(G);
  events.on('combat:start', e => starts.push(e));
  events.on('combat:telegraph', spar.telegraph);
  const fight = C.start({ id: 'combat-trial-spar', foes: pair, adaptive: false,
    patterns: spar.patterns, onDown: () => spar.advance(fight) });
  events.on('combat:flee', e => { if (pair.includes(e.foe)) spar.advance(fight); });
  fight.nextAttack = Infinity;
  function step(input = {}) {
    G.input.feed(input); G.input.sample(dt); G.time.now += dt;
    player.combat?.update(dt); C.update(dt);
  }
  function advance(seconds) { for (let i = 0; i < Math.ceil(seconds * hz); i++) step(); }
  function cutDown(foe) {
    // Put only this hurt opponent within blade reach; damage and the down callback
    // still run through the real combat input, contact and victory code.
    foe.pos.x = player.pos.x; foe.pos.z = player.pos.z + 1.6; foe.poise = 1;
    step({ press: ['strike'] }); advance(0.3);
    assert.equal(foe.out, true);
    advance(0.75);
  }
  return { G, C, fight, pair, leader, player, spar, starts, step, advance, cutDown,
    transitions: () => transitions };
}

for (const hz of [20, 30, 60, 120]) test(`the second defeat joins the waiting leader before victory, without a new fight at ${hz} Hz`, () => {
  const h = encounter(hz), leaderPos = { ...h.leader.pos };
  h.C.player.poise = 62; h.C.player.knockdowns = h.fight.stats.knockdowns = 1;
  h.cutDown(h.pair[0]);
  assert.equal(h.transitions(), 0);
  assert.equal(h.leader.engaged, null);
  h.cutDown(h.pair[1]);
  assert.equal(h.transitions(), 1);
  assert.equal(h.C.active, h.fight);
  assert.equal(h.fight.endResult, null, 'no intermediate win while the leader is alive');
  assert.equal(h.fight.result, null);
  assert.deepEqual(h.fight.foes, [...h.pair, h.leader]);
  assert.equal(h.leader.engaged, h.fight.ctx);
  assert.deepEqual(h.leader.pos, leaderPos, 'joining does not relocate the visible leader');
  assert.equal(h.C.player.knockdowns, 1);
  assert.equal(h.fight.stats.knockdowns, 1);
  assert.equal(h.starts.length, 1, 'the same fight retains health and its loss limit');
  assert.ok(h.C.player.poise < 100, 'no full heal between phases; ordinary regeneration remains');
  h.spar.advance(h.fight);
  assert.equal(h.transitions(), 1);
  h.cutDown(h.leader); h.advance(1.25);
  assert.equal(h.fight.result.result, 'won');
  assert.equal(h.fight.result.downs, 3);
});

test('the waiting leader cannot be hit or selected before his round', () => {
  for (const action of ['strike', 'technique']) {
    const h = encounter();
    h.player.pos.z = h.leader.pos.z - 1;
    h.step({ press: [action] }); h.advance(0.8);
    assert.equal(h.leader.poise, 170);
    assert.equal(h.leader.engaged, null);
    assert.ok(!h.fight.foes.includes(h.leader));
    assert.notEqual(h.fight.focus, h.leader);
  }
});

test('a fleeing partner counts as out and does not strand the encounter', () => {
  const h = encounter();
  h.pair[0].out = true; h.pair[0].state = 'flee';
  h.G.events.emit('combat:flee', { foe: h.pair[0] });
  assert.equal(h.transitions(), 0);
  h.cutDown(h.pair[1]);
  assert.equal(h.transitions(), 1);
  assert.equal(h.fight.endResult, null);
  assert.equal(h.fight.foes[2], h.leader);
});

test('openers use the normal director, then release their local pattern override at the first real tell', () => {
  const defaults = JSON.stringify(TIMING.patterns), h = encounter();
  h.pair[0].out = true; h.fight.nextAttack = 0;
  h.C.update(0);
  assert.equal(h.pair[1].pattern, 'hitch');
  assert.deepEqual(h.fight.attackers, [h.pair[1]], 'the existing director grants the token');
  h.G.events.emit('combat:telegraph', { foe: h.leader, kind: 'hitch' });
  assert.deepEqual(h.spar.patterns.feinter, { hitch: 1 }, 'another actor cannot consume the feinter opening');
  h.G.events.emit('combat:telegraph', { foe: h.pair[1], kind: 'hitch' });
  assert.equal(h.spar.patterns.feinter, undefined);
  h.pair[1].out = true; h.fight.ctx.release(h.pair[1]); h.spar.advance(h.fight);
  h.fight.nextAttack = 0; h.C.update(0);
  assert.equal(h.leader.pattern, 'charge');
  assert.deepEqual(h.fight.attackers, [h.leader]);
  h.G.events.emit('combat:telegraph', { foe: h.leader, kind: 'charge' });
  assert.equal(h.spar.patterns.leader, undefined);
  h.leader.stagger();
  h.spar.advance(h.fight);
  assert.equal(h.leader.state, 'stagger', 'an interrupted first charge is not force-started again');
  assert.equal(h.spar.patterns.leader, undefined);
  assert.equal(JSON.stringify(TIMING.patterns), defaults, 'the story and other fights keep their normal weights');
});

test('closing or losing a trial prevents a late phase transition and a retry owns fresh openers', () => {
  for (const ended of ['close', 'defeat']) {
    const h = encounter();
    if (ended === 'close') h.spar.close(); else h.fight.endResult = 'defeat';
    for (const foe of h.pair) foe.out = true;
    h.spar.advance(h.fight);
    assert.equal(h.leader.engaged, null);
    assert.equal(h.transitions(), 0);
  }
  const old = encounter(); old.spar.close();
  old.G.events.emit('combat:telegraph', { foe: old.pair[1], kind: 'hitch' });
  const retry = encounter();
  assert.deepEqual(retry.spar.patterns, { feinter: { hitch: 1 }, leader: { charge: 1 } });
  assert.equal(retry.leader.engaged, null);
  assert.equal(retry.transitions(), 0);
});
