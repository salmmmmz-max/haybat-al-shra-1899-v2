import test from 'node:test';
import assert from 'node:assert/strict';
import { outsideOnSand, ringWinner, SAND_RADIUS } from '../../src/systems/sand-line-rules.js';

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
