import test from 'node:test';
import assert from 'node:assert/strict';
import { alignCombatAttack } from '../../src/audio/audio.js';

function contact(sampleRate, padSeconds = 0) {
  const duration = 0.16, samples = new Float32Array(Math.round(sampleRate * (duration + padSeconds)));
  return {
    samples,
    buffer: { sampleRate, numberOfChannels: 1, duration: samples.length / sampleRate, getChannelData: () => samples },
    entry: { dur: duration, pk: 18 },
  };
}

test('a decoded, padded contact keeps its complete attack and is aligned only once', () => {
  for (const sr of [44100, 48000]) {
    const padding = Math.round(sr * 1105 / 44100), { samples, buffer, entry } = contact(sr, 0.04);
    // Eight milliseconds of low-level texture precedes the main strike.
    samples.fill(0.004, padding, padding + Math.round(sr * 0.008));
    samples.fill(0.5, padding + Math.round(sr * 0.013), padding + Math.round(sr * 0.023));
    const original = samples.slice(padding);
    alignCombatAttack('sfx_clash_3', buffer, entry);
    assert.deepEqual(samples.subarray(0, original.length), original);
    const once = samples.slice();
    alignCombatAttack('sfx_clash_3', buffer, entry);
    assert.deepEqual(samples, once);
  }
});

test('an immediate recording keeps its attack and later resonance with either decoder', () => {
  for (const sr of [44100, 48000]) for (const frontPadding of [0, Math.round(sr * 1105 / 44100)]) {
    const { samples, buffer, entry } = contact(sr, 0.04);
    samples.fill(0.2, frontPadding, frontPadding + Math.round(sr * 0.018));
    samples.fill(0.8, frontPadding + Math.round(sr * 0.105), frontPadding + Math.round(sr * 0.115));
    const expected = samples.slice(frontPadding);
    alignCombatAttack('sfx_musket_1', buffer, { ...entry, pk: 110 });
    assert.deepEqual(samples.subarray(0, expected.length), expected);
    const once = samples.slice();
    alignCombatAttack('sfx_musket_1', buffer, { ...entry, pk: 110 });
    assert.deepEqual(samples, once);
  }
});

test('a quiet recorded lead-in and end padding keep the authored contact in place', () => {
  for (const pad of [0, 0.04]) {
    const sr = 44100, { samples, buffer, entry } = contact(sr, pad);
    samples.fill(0.0001, 0, Math.round(0.017 * sr));
    samples.fill(0.5, Math.round(0.017 * sr), Math.round(0.023 * sr));
    samples.fill(0.3, Math.round(0.036 * sr), Math.round(0.046 * sr));
    const original = samples.slice();
    alignCombatAttack('sfx_hit_body_1', buffer, entry);
    assert.deepEqual(samples, original);
  }
});

test('incomplete metadata or a truncated decoded buffer keeps all samples', () => {
  const sr = 44100, { samples, buffer } = contact(sr, 0.04);
  samples.fill(0.35, 1700, 2200);
  const original = samples.slice();
  alignCombatAttack('sfx_hit_body_1', buffer, { pk: 18 });
  assert.deepEqual(samples, original);

  const short = samples.slice(0, 2000);
  short[1900] = 0.8;
  const before = short.slice();
  const truncated = { ...buffer, duration: 2000 / sr, getChannelData: () => short };
  alignCombatAttack('sfx_hit_body_1', truncated, { pk: 19, dur: 0.009 });
  assert.deepEqual(short, before);
});
