/** Small, deterministic courses. The same saved seed always restores the same gates. */
export const RIDE_START = Object.freeze({ x: -31, z: 24 });
const BASIC = [[-70, 36], [-112, 82], [-75, 134], [-25, 90]];
const ADVANCED = [[-74, 28], [-138, 50], [-148, 110], [-88, 162], [-25, 150], [-15, 88]];

export function makeRideCourse(tier = 1, seed = 0) {
  const advanced = tier === 2, source = advanced ? ADVANCED : BASIC;
  const reverse = ((seed >>> 0) & 1) !== 0;
  const offset = (((seed >>> 3) % 5) - 2) * 1.2;
  const gates = source.map(([x, z]) => ({ x: x + offset, z }));
  if (reverse) gates.reverse();
  gates.push({ ...RIDE_START });
  return { gates, start: { ...RIDE_START }, radius: advanced ? 4 : 5.5,
    corridor: advanced ? 18 : 24, cleanTime: advanced ? 110 : 120 };
}

export function segmentDistance(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz;
  const k = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length)) : 0;
  return Math.hypot(p.x - a.x - dx * k, p.z - a.z - dz * k);
}

export function guardRules(tier = 1) {
  return tier === 2 ? { rounds: 2, swings: 3, feints: 0.45, tele: 1.05, maxBites: 4, maxSeconds: 240 }
    : { rounds: 1, swings: 2, feints: 0.12, tele: 1.45, maxBites: 4, maxSeconds: 180 };
}
