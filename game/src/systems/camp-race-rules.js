/** Saved, closed camel courses. All distances are metres along the same centre line;
 * neither opponent speed nor course shape depends on the player's standing. */
const TAU = Math.PI * 2, SAMPLES = 192;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

export function makeRaceCourse(tier = 1, seed = 0) {
  const hard = tier === 2, gates = hard ? 8 : 6, laps = hard ? 3 : 2;
  const rx = hard ? 118 : 105, rz = hard ? 97 : 84, bend = hard ? 7 : 2;
  const direction = seed & 1 ? -1 : 1, offset = ((seed >>> 1) % 7) - 3;
  // West of the opening's ledge rocks and acacia: both lanes and every flag opening
  // remain clear, including the saved seed's six-metre horizontal variation.
  const points = [], cx = -142 + offset, cz = 110, start = .72;
  let length = 0;
  for (let i = 0; i <= SAMPLES; i++) {
    const a = start + direction * TAU * i / SAMPLES;
    const x = cx + rx * Math.sin(a) + bend * Math.sin(a * 3), z = cz - rz * Math.cos(a);
    const dx = direction * (rx * Math.cos(a) + bend * 3 * Math.cos(a * 3)), dz = direction * rz * Math.sin(a);
    const norm = Math.hypot(dx, dz);
    if (i) length += Math.hypot(x - points[i - 1].x, z - points[i - 1].z);
    points.push({ x, z, nx: dx / norm, nz: dz / norm, d: length });
  }
  const course = { points, length, total: length * laps, laps, gates: [], checkpoints: gates * laps,
    radius: hard ? 6 : 7, corridor: hard ? 24 : 28, speed: hard ? 8.55 : 7.65, maxSeconds: hard ? 420 : 330 };
  for (let i = 1; i <= gates; i++) course.gates.push(racePoint(course, length * i / gates, {}));
  return course;
}

/** Reuses `out`. Lane is perpendicular to travel; yaw follows the smooth curve. */
export function racePoint(course, distance, out, lane = 0) {
  const d = ((distance % course.length) + course.length) % course.length, points = course.points;
  let lo = 0, hi = points.length - 1;
  while (hi - lo > 1) { const mid = (hi + lo) >> 1; if (points[mid].d > d) hi = mid; else lo = mid; }
  const a = points[lo], b = points[hi], t = (d - a.d) / (b.d - a.d);
  let nx = a.nx + (b.nx - a.nx) * t, nz = a.nz + (b.nz - a.nz) * t;
  const norm = Math.hypot(nx, nz); nx /= norm; nz /= norm;
  out.x = a.x + (b.x - a.x) * t + nz * lane;
  out.z = a.z + (b.z - a.z) * t - nx * lane;
  out.nx = nx; out.nz = nz; out.yaw = Math.atan2(nx, nz);
  return out;
}

/** Forward crossing of the current gate's finite opening, including swept motion.
 * A parked rider, backwards crossing or a later gate cannot earn this checkpoint. */
export function raceCrossing(ax, az, bx, bz, gate, radius) {
  const before = (ax - gate.x) * gate.nx + (az - gate.z) * gate.nz;
  const after = (bx - gate.x) * gate.nx + (bz - gate.z) * gate.nz;
  if (before >= 0 || after < 0) return -1;
  const t = -before / (after - before), x = ax + (bx - ax) * t - gate.x, z = az + (bz - az) * t - gate.z;
  return Math.abs(x * gate.nz - z * gate.nx) <= radius ? t : -1;
}

/** Progress is projected only onto the current ordered leg. Used for standings and
 * off-course judgement; it never awards a gate or permits skipping a lap. */
export function raceProjection(course, checkpoint, x, z, out) {
  const n = course.gates.length, lap = Math.floor(checkpoint / n), leg = checkpoint % n;
  const from = course.length * leg / n, to = course.length * (leg + 1) / n, points = course.points;
  let best = Infinity, distance = from;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (b.d < from || a.d > to) continue;
    const dx = b.x - a.x, dz = b.z - a.z, len = b.d - a.d;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (len * len), Math.max(0, (from - a.d) / len), Math.min(1, (to - a.d) / len));
    const error = (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2;
    if (error < best) { best = error; distance = a.d + len * t; }
  }
  out.distance = Math.min(course.total, lap * course.length + distance); out.error = Math.sqrt(best);
  return out;
}

/** Exact exponential acceleration. Saved distance AND speed make split sessions fair. */
export function advanceRaceOpponent(race, target, dt) {
  const decay = Math.exp(-1.4 * dt), speed = race.opponentSpeed;
  race.opponentDistance += target * dt + (speed - target) * (1 - decay) / 1.4;
  race.opponentSpeed = target + (speed - target) * decay;
}

/** Fractions refer to the same simulation tick. A numerical tie favours the player. */
export function raceWinner(playerFraction, opponentFraction, timedOut = false) {
  if (playerFraction >= 0 && (opponentFraction < 0 || playerFraction <= opponentFraction + 1e-6)) return 'player';
  if (opponentFraction >= 0) return 'opponent';
  return timedOut ? 'timeout' : null;
}
