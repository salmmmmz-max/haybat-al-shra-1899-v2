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

test('standard gamepad trigger techniques coexist with guard and release when the controller disconnects', t => {
  const pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [pad.connected ? pad : null] } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'navigator', previous); else delete globalThis.navigator; });
  const input = createInput({});
  pad.buttons[1].pressed = true; input.sample();
  assert.equal(input.held('guard'), true);
  assert.equal(input.device, 'gamepad', 'digital input selects the controller even with both sticks centered');
  pad.buttons[6].pressed = true; input.sample();
  assert.equal(input.pressed('technique'), true);
  assert.equal(input.held('guard'), true);
  for (const action of ['strike', 'run', 'dodge', 'drink', 'interact', 'firasa']) assert.equal(input.held(action), false);
  input.sample();
  assert.equal(input.pressed('technique'), false);
  input.lock('menu'); input.sample(); input.unlock('menu'); input.sample();
  assert.equal(input.held('technique'), false);
  pad.buttons[6].pressed = false; input.sample(); pad.buttons[6].pressed = true; input.sample();
  assert.equal(input.pressed('technique'), true);
  pad.buttons[1].pressed = false; input.sample(); pad.buttons[1].pressed = true; input.sample();
  assert.equal(input.held('guard'), true);
  input.setHeld('strike', true, 'ui'); pad.connected = false; input.sample();
  assert.equal(input.released('technique'), true);
  assert.equal(input.held('guard'), false);
  assert.equal(input.held('strike'), true, 'disconnecting preserves the touch owner');
  assert.equal(input.device, 'touch');
});

test('L acts independently of strike and cannot replay through a menu, blur, or cancelled touch', t => {
  const previousWindow = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => { if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow; });
  const input = createInput({});
  const key = (type, code) => window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false }));

  key('keydown', 'KeyL'); input.sample();
  assert.equal(input.pressed('technique'), true);
  assert.equal(input.pressed('strike'), false);
  key('keydown', 'KeyJ'); input.sample();
  assert.equal(input.pressed('strike'), true, 'normal strike is immediate while technique is held');
  assert.equal(input.pressed('technique'), false, 'holding L does not repeat');
  key('keyup', 'KeyL'); key('keyup', 'KeyJ'); input.sample();

  input.lock('menu'); key('keydown', 'KeyL'); input.sample();
  input.unlock('menu'); input.sample();
  assert.equal(input.held('technique'), false, 'a held key stays suppressed when the menu closes');
  key('keyup', 'KeyL'); input.sample();
  key('keydown', 'KeyL'); input.sample();
  assert.equal(input.pressed('technique'), true);
  key('keyup', 'KeyL'); input.sample();

  key('keydown', 'KeyL'); input.setHeld('strike', true, 'ui');
  window.dispatchEvent(new Event('blur')); input.sample();
  assert.equal(input.pressed('technique'), false, 'blur cancels a keyboard press not yet sampled');
  assert.equal(input.pressed('strike'), false, 'blur cancels a touch press not yet sampled');
  assert.equal(input.held('technique'), false);
  assert.equal(input.held('strike'), false);
  key('keydown', 'KeyL'); input.sample();
  assert.equal(input.pressed('technique'), true, 'a new press after blur works');
  key('keyup', 'KeyL'); input.sample();

  input.setHeld('technique', true); assert.equal(input.cancel('technique'), false); input.sample();
  assert.equal(input.pressed('technique'), false, 'pointer cancellation before sampling is not a quick tap');
  input.setHeld('technique', true); input.setHeld('technique', false); input.sample();
  assert.equal(input.pressed('technique'), true, 'an ordinary quick tap still registers');
  input.sample();
  key('keydown', 'KeyL'); input.setHeld('technique', true); assert.equal(input.cancel('technique'), true); input.sample();
  assert.equal(input.pressed('technique'), true, 'cancelling a touch preserves keyboard ownership');
});

test('cancelling an older gesture preserves a newer dodge and its direction, even after that key is released', () => {
  const input = createInput({});
  const old = input.dodge(1, 0);
  input.sample();
  input.dodge(-1, 0); input.setHeld('dodge', true, 'key'); input.setHeld('dodge', false, 'key');
  assert.equal(input.cancel('dodge', 'ui', old), true, 'the older gesture cannot revoke the newer decision');
  input.sample();
  assert.equal(input.pressed('dodge'), true);
  assert.deepEqual(input.dodgeDir, { x: -1, y: 0 });
  const current = input.dodgeFromMove();
  assert.equal(input.cancel('dodge', 'ui', current), false, 'the current cancelled gesture releases the queued action');
  input.sample();
  assert.equal(input.pressed('dodge'), false, 'a cancelled touch is not a tap');
});
