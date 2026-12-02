import test from 'node:test';
import assert from 'node:assert/strict';
import { createInput } from '../../src/core/input.js';

test('dialogue taps on adjacent frames give separate presses; held controls still require release after unlock', () => {
  const input = createInput({});
  input.lock('dialogue');
  input.setHeld('guard', true);
  for (let i = 0; i < 3; i++) {
    input.tap('skip');
    input.sample(0.05);
    assert.equal(input.pressed('skip'), true);
    assert.equal(input.pressed('guard'), false);
  }
  input.unlock('dialogue');
  input.sample(0.05);
  assert.equal(input.released('skip'), true);
  assert.equal(input.held('guard'), false);
  input.setHeld('guard', false);
  input.sample(0.05);
  input.setHeld('guard', true);
  input.sample(0.05);
  assert.equal(input.pressed('guard'), true);
  input.sample(0.05);
  assert.equal(input.held('guard'), true);
  assert.equal(input.pressed('guard'), false);
});

test('the dodge button uses a stick move or release received since the last frame', () => {
  const input = createInput({});
  input.sample();
  input.setMove(0.8, 0);
  input.dodgeFromMove();
  assert.deepEqual(input.dodgeDir, { x: 1, y: 0 });
  input.sample();
  assert.equal(input.pressed('dodge'), true);
  input.setMove(0.1, 0); // back inside the stick dead zone before another input sample
  input.dodgeFromMove();
  assert.deepEqual(input.dodgeDir, { x: 0, y: -1 });
  input.sample();
  assert.equal(input.pressed('dodge'), true);
});
