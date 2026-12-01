/** Seeded paths for «الشارد». L1 ground coordinates (+z south); four forks followed by the animal.
 * The gate starts both routes. Successive attempts start on opposite sides of the pen, and
 * the seed controls the radius, turn, bends and false branch at each individual fork.
 */
import { makeRng } from '../core/rng.js';

const centre = { x: 45, z: 95 };
const gate = { x: 6, z: 27 };
const rad = Math.PI / 180;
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

function trace(seed, rng) {
  const east = (seed & 1) === 1;
  const turn = rng.chance(0.5) ? rad : -rad;
  let angle = east ? rng.range(-0.95, -0.25) : rng.range(2.8, 3.8);
  const anchors = [];
  for (let i = 0; i < 5; i++) {
    const radius = rng.range(203, 251);
    anchors.push(point(centre.x + radius * Math.cos(angle), centre.z + radius * Math.sin(angle)));
    angle += turn * rng.range(65, 81);
  }
  const first = east ? point(35, 34) : point(-21, 47);
  const paths = [];
  let from = gate;
  for (let i = 0; i < anchors.length; i++) {
    const to = anchors[i], start = i ? from : first;
    const middle = bend(start, to, rng.range(0.42, 0.62), rng.range(-22, 22));
    paths.push(i ? [from, middle, to] : [gate, first, middle, to]);
    from = to;
  }
  const legs = [];
  for (let i = 0; i < 4; i++) {
    const approach = paths[i], fork = anchors[i], next = paths[i + 1][1];
    const heading = Math.atan2(next.z - fork.z, next.x - fork.x);
    const length = rng.range(23, 30);
    const away = heading + (rng.chance(0.5) ? 1 : -1) * rng.range(0.91, 1.32);
    const good = point(fork.x + Math.cos(heading) * length, fork.z + Math.sin(heading) * length);
    const bad = point(fork.x + Math.cos(away) * length, fork.z + Math.sin(away) * length);
    legs.push({ approach, fork, good, bad, old: (i + (seed >>> 3)) % 2 === 1 });
    // The next approach starts precisely where the player confirmed these prints.
    paths[i + 1][0] = good;
  }
  return { legs, final: paths[4] };
}

const openPath = path => path.slice(1).every((p, i) => openSegment(path[i], p));
function playable(route) {
  return openPath(route.final) && route.legs.every(({ approach, fork, good, bad }) =>
    openPath(approach) && openSegment(fork, good) && openSegment(fork, bad));
}

export function chooseStraySeed(previous, first) {
  return previous == null ? first >>> 0 : (previous + 0x9e3779b9) >>> 0;
}

export function makeStrayTrail(seed) {
  const rng = makeRng(seed);
  for (let n = 0; n < 80; n++) {
    const route = trace(seed, rng);
    if (playable(route)) return route;
  }
  // Independently checked safe layouts, one per starting side, for bounded generation.
  return trace(seed, makeRng(seed & 1 ? 1 : 5));
}
