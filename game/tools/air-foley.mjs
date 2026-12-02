// Original, deterministic offline sources. Shape turbulent air at the lips or nostrils
// separately from the intermittent grains in a smouldering wick. No runtime DSP.
import audio from './audiolib.cjs';
export function renderAir({ sound, seed, seconds }) {
  const sr = 44100, samples = new Float32Array(Math.round(sr * seconds));
  let state = seed;
  function noise() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2147483648 - 1;
  }
  for (let i = 0; i < samples.length; i++) samples[i] = noise();
  const camel = sound === 'camel', ember = sound === 'ember';
  const band = (low, high) => audio.biquad(audio.hp4(samples, sr, low), audio.lpCoefs(sr, high));
  const body = camel ? band(125, 680) : ember ? band(1700, 4700) : band(550, 1750);
  const air = camel ? band(730, 1600) : ember ? band(4700, 6500) : band(1750, 3700);
  let grain = 0, phase = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / sr, p = i / samples.length;
    if (ember) {
      if (noise() > 0.9994) grain = 0.75 + 0.25 * noise();
      grain *= 0.995;
      samples[i] = body[i] * (0.14 + 0.05 * Math.sin(4.3 * t)) + air[i] * grain;
    } else {
      const pressure = (1 - Math.exp(-t / (camel ? 0.033 : 0.018))) * Math.pow(1 - p, camel ? 1.7 : 1.15);
      phase += (camel ? 32 - 12 * p : 78 + 15 * p) * 2 * Math.PI / sr;
      const flutter = 1 + (camel ? 0.42 : 0.08) * Math.sin(phase);
      samples[i] = pressure * (body[i] * flutter + air[i] * (camel ? 0.22 : 0.5));
    }
  }
  return { sr, ch: 1, data: [samples] };
}
