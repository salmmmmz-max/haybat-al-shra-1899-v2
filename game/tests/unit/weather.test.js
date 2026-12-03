import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';
import { createEvents } from '../../src/core/events.js';
import { createWeather } from '../../src/world/weather.js';

test('the graphics setting and intensity budget the active dust and rain geometry in play', () => {
  const G = {
    scene: new Scene(), camera: new PerspectiveCamera(), events: createEvents(),
    quality: { tier: 'high' }, shade: { uFirasa: { value: 0 } }, vrng: { next: () => 0.4 },
    world: { sky: { setVisibility() {} }, terrain: { heightAt: () => 0 } },
    renderer: { domElement: { height: 390 } },
  };
  const weather = createWeather(G);
  const lines = G.scene.children.filter(mesh => mesh.isLineSegments);
  function segments() {
    weather.update(1 / 60);
    return lines.reduce((count, mesh) => count + mesh.geometry.drawRange.count / 2, 0);
  }
  weather.storm(1);
  assert.equal(segments(), 300);
  G.events.emit('quality:changed', { tier: 'low' });
  assert.equal(segments(), 120);
  assert.equal(weather.visibility, 12);
  weather.storm(0.25);
  assert.equal(segments(), 30);
  weather.storm(0);
  weather.rain(0.5);
  assert.equal(segments(), 125);
  G.events.emit('quality:changed', { tier: 'medium' });
  assert.equal(segments(), 225);
  weather.onLevelUnload();
  assert.equal(segments(), 0);
});
