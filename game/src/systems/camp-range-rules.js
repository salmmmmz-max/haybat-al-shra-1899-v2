/** Reproducible target order and sky bearings. The saved seed is the whole course.
 * Polaris indicates north: https://science.nasa.gov/solar-system/what-is-the-north-star-and-how-do-you-find-it/
 * Other stars are bearings at this saved sky time, not permanent compass directions.
 * Positions use the game's existing catalogue and latitude (stars-data.js). */
import { makeRng } from '../core/rng.js';
import { starDir } from '../world/stars-data.js';

export function makeShootingRange(tier = 1, seed = 0) {
  const advanced = tier === 2, rng = makeRng(seed);
  const sites = advanced ? [[84, 87], [87, 94], [83, 101], [87, 108], [83, 115]] : [[84, 89], [85, 101], [83, 113]];
  const targets = sites.map(([x, z]) => ({ x, z: z + rng.range(-1, 1), height: 1.65 }));
  for (let i = targets.length - 1; i > 0; i--) { const j = rng.int(0, i); [targets[i], targets[j]] = [targets[j], targets[i]]; }
  return { start: { x: advanced ? 44 : 55, z: 101 }, targets, radius: advanced ? .95 : 1.1,
    steady: advanced ? 1.4 : 1.05, maxErrors: advanced ? 3 : 4, cleanTime: advanced ? 150 : 110 };
}

/** One discovered star and one reached cairn per leg. Both stars stay above the
 * horizon at the saved LST. The course remains well inside the region's soft edge. */
export function makeStarRoute(tier = 1, seed = 0) {
  const advanced = tier === 2, rng = makeRng(seed), lst = 5.8 + rng.range(0, .9);
  const start = { x: -172 + rng.range(-3, 3), z: 122 + rng.range(-3, 3) };
  let from = start;
  const legs = (advanced ? ['polaris', 'canopus'] : ['polaris']).map(star => {
    const direction = starDir(star, lst, { x: 0, y: 0, z: 0 });
    const length = (advanced ? 48 : 43) + rng.range(0, 8), h = Math.hypot(direction.x, direction.z);
    const to = { x: from.x + direction.x / h * length, z: from.z + direction.z / h * length };
    const leg = { star, from, to, direction, length }; from = to; return leg;
  });
  return { start, lst, legs, corridor: advanced ? 8 : 12, radius: 3.2,
    dwell: advanced ? 1.1 : .8, tolerance: advanced ? 5 : 7, cleanTime: advanced ? 230 : 150 };
}

export function rangeOutcome(id, run, rules) {
  const total = id === 'shoot' ? rules.targets.length : rules.legs.length * 2;
  const completed = run.checkpoint >= total;
  return { completed, clean: completed && !run.errors && !run.damage && !run.assisted && run.elapsed <= rules.cleanTime,
    reason: completed ? undefined : id === 'shoot' && run.errors >= rules.maxErrors ? 'misses' : 'timeout' };
}

/** A checkpoint restores its last safe place, without changing the sky or order. */
export function starResume(route, checkpoint) {
  const leg = Math.min(route.legs.length - 1, Math.floor(checkpoint / 2));
  return { leg, found: checkpoint % 2 === 1, at: checkpoint >= route.legs.length * 2 ? route.legs.at(-1).to : route.legs[leg].from };
}
