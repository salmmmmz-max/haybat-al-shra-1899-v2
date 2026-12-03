/** Seeded paths for «الشارد». L1 ground coordinates (+z south); two nearby forks followed by the animal.
 * The gate starts both routes. Successive attempts start on opposite sides of the pen, and
 * the seed controls the distance, bends and false branch at each individual fork.
 */
import { makeRng } from '../core/rng.js';

const gate = { x: 6, z: 27 };

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const round = value => Math.round(value * 10) / 10;
const point = (x, z) => ({ x: round(x), z: round(z) });

// Enlarged no-trail areas around the fixed camp props, gravel outcrops and wadi trees.
// Scattered decorative ground cover between them has no player colliders.
const blocked = [
  [-19, -9, 10], [-7, -20, 10], [9, -21, 10], [22, -10, 11], [8, 6, 5], [0, -6, 4],
  [9, 23, 3.5], [-5, 23, 5], [-10, 17, 5], [-5, 27, 3], [60, 52, 5], [85, 100, 25],
  [-19, 141, 5], [-189, 95, 11], [222, 30, 12], [219, 58, 12], [231, 84, 12], [221, 101, 12],
];

function openSegment(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, lengthSquared = dx * dx + dz * dz;
  return blocked.every(([x, z, radius]) => {
    const along = ((x - a.x) * dx + (z - a.z) * dz) / lengthSquared;
    const t = Math.max(0, Math.min(1, along));
    return Math.hypot(x - a.x - t * dx, z - a.z - t * dz) > radius;
  });
}

function bend(a, b, fraction, offset) {
  const dx = b.x - a.x, dz = b.z - a.z, length = distance(a, b);
  return point(a.x + fraction * dx - dz / length * offset, a.z + fraction * dz + dx / length * offset);
}

function trace(seed, rng, tier = 1) {
  const side = seed & 1 ? 1 : -1;
  const offset = (x, z) => point(gate.x + side * x, gate.z + z);
  const anchors = [
    offset(rng.range(12, 20), rng.range(12, 19)),
    offset(rng.range(20, 35), rng.range(50, 62)),
    offset(rng.range(48, 68), rng.range(76, 91)),
  ];
  const paths = [];
  let from = gate;
  for (let i = 0; i < anchors.length; i++) {
    const to = anchors[i];
    const middle = bend(from, to, 0.64, rng.range(-3, 3));
    paths.push([from, middle, to]);
    from = to;
  }
  const legs = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    const approach = paths[i], fork = anchors[i], next = paths[i + 1][1];
    const heading = Math.atan2(next.z - fork.z, next.x - fork.x);
    const length = rng.range(13, 16);
    const away = heading + (rng.chance(0.5) ? 1 : -1) * (tier === 2 ? rng.range(0.9, 1.16) : rng.range(1.22, 1.55));
    const good = point(fork.x + Math.cos(heading) * length, fork.z + Math.sin(heading) * length);
    const bad = point(fork.x + Math.cos(away) * length, fork.z + Math.sin(away) * length);
    legs.push({ approach, fork, good, bad, old: tier === 2 || (i + (seed >>> 3)) % 2 === 1 });
    // The next approach starts precisely where the player confirmed these prints.
    paths[i + 1][0] = good;
  }
  return { legs, final: paths[paths.length - 1] };
}

const openPath = path => path.slice(1).every((p, i) => distance(path[i], p) > 2 && openSegment(path[i], p));
function playable(route) {
  return openPath(route.final) && route.legs.every(({ approach, fork, good, bad }) =>
    openPath(approach) && openSegment(fork, good) && openSegment(fork, bad));
}

export function chooseStraySeed(previous, first) {
  return previous == null ? first >>> 0 : (previous + 0x9e3779b9) >>> 0;
}

export function makeStrayTrail(seed, tier = 1) {
  tier = tier === 2 ? 2 : 1;
  const routeSeed = tier === 2 ? (seed ^ 0x4f1bbcdc) >>> 0 : seed;
  const rng = makeRng(routeSeed);
  for (let n = 0; n < 80; n++) {
    const route = trace(seed, rng, tier);
    if (playable(route)) return route;
  }
  // Independently checked safe layouts, one per starting side, for bounded generation.
  // Keep the independently checked baseline geometry if the more acute decoys fail.
  // The advanced clue still compares two camel prints, never an easy wolf decoy.
  const fallback = trace(seed, makeRng(seed & 1 ? 1 : 5));
  if (tier === 2) fallback.legs.forEach(leg => { leg.old = true; });
  return fallback;
}
