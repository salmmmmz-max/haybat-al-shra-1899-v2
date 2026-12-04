import test from 'node:test';
import assert from 'node:assert/strict';
import { outsideOnSand, ringWinner, SAND_RADIUS, SAND_TACTICS, createSandTactics } from '../../src/systems/sand-line-rules.js';

const centre = { x: -7, z: 7 };
const slope = (x, z) => 3 + .2 * (x + 7) - .1 * (z - 7);
const point = (r, height) => ({ x: centre.x + r, z: centre.z, y: slope(centre.x + r, centre.z) + height });

test('the outer lip and a shoe that still straddles it stay in play', () => {
  assert.equal(outsideOnSand(point(SAND_RADIUS, .08), point(SAND_RADIUS + .2, .02), centre, slope), false);
  assert.equal(outsideOnSand(point(SAND_RADIUS + .2, .08), point(SAND_RADIUS - .02, .02), centre, slope), false);
});

test('a grounded toe or heel beyond the sand line counts, an airborne foot does not', () => {
  for (const [ankle, toe, result] of [[.09, .12, true], [.19, .03, true], [.22, .14, false]]) {
    assert.equal(outsideOnSand(point(SAND_RADIUS + .3, ankle), point(SAND_RADIUS + .4, toe), centre, slope), result);
  }
});

test('a healthy opponent can score and a simultaneous ring-out awards neither side', () => {
  assert.equal(ringWinner(false, false), null);
  assert.equal(ringWinner(true, false), 'opponent');
  assert.equal(ringWinner(false, true), 'player');
  assert.equal(ringWinner(true, true), 'draw');
});

function spar(foeX = 2.4, playerX = -1) {
  const origin = { x: 0, z: 0 }, patterns = { slash: 1, thrust: 0 };
  const player = { pos: { x: playerX, z: 0 } };
  const foe = { pos: { x: foeX, z: 0 }, state: 'circle', pattern: null, guardT: 0,
    guard(seconds) { this.state = 'guard'; this.guardT = seconds; return true; } };
  return { foe, player, patterns, tactics: createSandTactics(origin, foe, player, patterns) };
}

test('the same neutral partner guards toward the centre only when his position needs it', () => {
  const s = spar(.9);
  s.tactics.update(0);
  assert.equal(s.foe.state, 'circle');
  assert.equal(s.tactics.mode, 'measure');
  s.foe.pos.x = 2.4;
  s.tactics.update(0);
  assert.equal(s.foe.state, 'guard');
  assert.equal(s.tactics.mode, 'recover');
  assert.ok(s.tactics.x < 0);
  assert.equal(Math.hypot(s.tactics.x, s.tactics.z), SAND_TACTICS.speed);
});

test('an earned hit or committed attack cannot be cancelled into a return to the centre', () => {
  for (const state of ['stagger', 'windup', 'strike', 'recover', 'chain']) {
    const s = spar(); s.foe.state = state; s.tactics.update(.05);
    assert.equal(s.foe.state, state);
    assert.equal(s.tactics.recovering, false);
    assert.deepEqual([s.tactics.x, s.tactics.z], [0, 0]);
  }
  const s = spar(); s.tactics.update(0);
  s.foe.state = 'stagger'; s.tactics.update(.05);
  assert.equal(s.tactics.recovering, false);
  assert.deepEqual([s.tactics.x, s.tactics.z], [0, 0]);
  s.foe.state = 'circle'; s.tactics.update(.2);
  assert.equal(s.tactics.recovering, false, 'the previous displacement still has a recovery grace period');
});

test('guarded return is a bounded step at every cadence and cannot repeat immediately', () => {
  const results = [];
  for (const hz of [20, 30, 60, 120]) {
    const s = spar(2.6); s.tactics.update(0);
    for (let i = 0; i < hz; i++) {
      s.tactics.update(1 / hz);
      s.foe.pos.x += s.tactics.x / hz; s.foe.pos.z += s.tactics.z / hz;
      if (!s.tactics.recovering) s.foe.state = 'circle';
    }
    const travel = 2.6 - s.foe.pos.x;
    assert.ok(travel >= .68 && travel <= .77, `${hz}Hz moved ${travel}m`);
    assert.equal(s.tactics.recovering, false);
    assert.ok(s.tactics.cooldown > 1);
    s.foe.pos.x = 2.5; s.tactics.update(.1);
    assert.equal(s.tactics.recovering, false, 'repositioning cannot create an endless guard retreat');
    results.push(travel);
  }
  assert.ok(Math.max(...results) - Math.min(...results) < .05);
});

test('a player between the partner and the centre makes him take a side, never a step through the body', () => {
  const s = spar(2.3, 1.2); s.tactics.update(0);
  const towardPlayer = (s.player.pos.x - s.foe.pos.x) * s.tactics.x;
  assert.ok(towardPlayer <= 0);
  assert.ok(Math.abs(s.tactics.z) > .8);
  assert.equal(Math.hypot(s.tactics.x, s.tactics.z), SAND_TACTICS.speed);
});

test('the edge invites a readable thrust, but movement never rewrites an attack already committed', () => {
  const s = spar(1, 2.3); s.tactics.update(0);
  assert.deepEqual(s.patterns, { slash: 0, thrust: 1 });
  assert.equal(s.tactics.mode, 'pressure');
  assert.equal(s.tactics.telegraph, .15);
  s.foe.state = 'windup'; s.foe.pattern = 'thrust'; s.player.pos.x = 0; s.tactics.update(.1);
  assert.equal(s.foe.pattern, 'thrust');
  assert.deepEqual(s.patterns, { slash: 0, thrust: 1 });
  s.foe.state = 'circle'; s.foe.pattern = null; s.tactics.update(0);
  assert.deepEqual(s.patterns, { slash: 1, thrust: 0 });
});

test('return stops at the inner position or when the participant leaves, and a new point has no old cooldown', () => {
  const s = spar(); s.tactics.update(0); s.foe.pos.x = SAND_TACTICS.home; s.tactics.update(.05);
  assert.equal(s.tactics.recovering, false);
  assert.equal(s.foe.guardT, 0);
  const left = spar(); left.tactics.update(0); left.foe.out = true; left.tactics.update(.05);
  assert.deepEqual([left.tactics.recovering, left.tactics.x, left.tactics.z], [false, 0, 0]);
  const next = spar(); assert.equal(next.tactics.cooldown, 0); next.tactics.update(0);
  assert.equal(next.tactics.recovering, true);
});
