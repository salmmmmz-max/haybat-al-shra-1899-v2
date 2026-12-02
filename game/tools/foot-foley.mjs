import audio from './audiolib.cjs';

// Weight, sole friction and falling grains occupy different parts of a single step.
// Every layer is cut from the take listed in assets.sources.json. Keep the footprint
// in one mono buffer so a contact uses one voice and all material follows the foot.
const MATERIAL = {
  walk:   { low: 95, top: 540, friction: 0.50, grit: 0.19, bright: 4600, load: 25, roll: 41, release: 65, length: 290 },
  run:    { low: 85, top: 650, friction: 0.46, grit: 0.23, bright: 5200, load: 21, roll: 34, release: 50, length: 242 },
  soft:   { low: 98, top: 470, friction: 0.43, grit: 0.11, bright: 3350, load: 32, roll: 55, release: 78, length: 336 },
  gravel: { low: 98, top: 650, friction: 0.50, grit: 0.47, bright: 6600, load: 22, roll: 35, release: 55, length: 261 },
};

// Pressure shifts from heel to toe. Loose sand drags under the sole, while on
// gravel the last few grains settle in separate clusters after the heel lands.
const RELEASE = {
  walk: { drag: 0.46, scatter: 0.26, delay: 14 },
  run: { drag: 0.28, scatter: 0.35, delay: 8 },
  soft: { drag: 0.96, scatter: 0.08, delay: 28 },
  gravel: { drag: 0.20, scatter: 1.42, delay: 21 },
};

function rolloff(samples, sr, low, high) {
  return audio.biquad(audio.hp4(samples, sr, low), audio.lpCoefs(sr, high));
}

// Level just this excerpt. The gentle saturation takes the bite off isolated MP3
// ticks without flattening the small, irregular changes in pressure within a step.
function excerpt(band, at, count, sr) {
  const start = Math.round(at * sr);
  const out = band.slice(start, start + count);
  let energy = 0;
  for (const sample of out) energy += sample * sample;
  const rms = Math.sqrt(energy / Math.max(1, out.length));
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.tanh(out[i] / Math.max(rms * 3.4, 0.0001));
  }
  return out;
}

function press(ms, attack, decay) {
  if (ms <= 0) return 0;
  return (1 - Math.exp(-ms / attack)) * Math.exp(-ms / decay);
}

export function shapeFootFoley(take, sr, recipe) {
  const material = MATERIAL[recipe.surface];
  if (!material) throw new Error('Unknown footstep material: ' + recipe.surface);
  const surface = RELEASE[recipe.surface];
  const duration = material.length + recipe.length;
  const count = Math.round(sr * duration / 1000);
  const heel = excerpt(rolloff(take, sr, material.low, material.top), recipe.heel, count, sr);
  const sole = excerpt(rolloff(take, sr, 440, 2050), recipe.sole, count, sr);
  const grains = excerpt(rolloff(take, sr, 1450, material.bright), recipe.grains, count, sr);
  if ([heel, sole, grains].some(layer => layer.length !== count)) throw new Error('Footstep cut exceeds its source');
  const result = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const ms = 1000 * i / sr;
    const heelWeight = press(ms, 3.5, material.load);
    const roll = 0.74 * press(ms - 2, 6, material.roll) + surface.drag * press(ms - recipe.toe * 0.7, 12, material.release);
    const grainTime = ms - surface.delay;
    const spill = 0.60 * press(ms - 3, 3, material.roll)
      + surface.scatter * (press(grainTime, 3, 13) + 0.62 * press(grainTime - recipe.toe * 0.72, 4, 22));
    // Let the last grains settle into sand; no cut noise or repeat attack at the trim.
    const tail = Math.min(1, (duration - ms) / (duration * 0.47));
    result[i] = (heel[i] * heelWeight + material.friction * sole[i] * roll + material.grit * grains[i] * spill) * tail * tail;
  }
  return { x: result, info: { mode: 'sole-press-and-grains', len: duration / 1000 } };
}
