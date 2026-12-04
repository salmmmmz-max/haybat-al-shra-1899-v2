// The outer lip of the visible groove is the scoring boundary.
export const SAND_RADIUS = 2.65;
export const SAND_TARGET = 2;

export const SAND_TACTICS = { edge: 2.05, home: 1.6, speed: .85, time: .85, cooldown: 1.5, telegraph: .15 };

/** The partner reacts to space, never to the player's buttons. Owned by one point. */
export function createSandTactics(centre, foe, player, patterns) {
  const T = { mode: 'measure', recovering: false, remaining: 0, cooldown: 0, x: 0, z: 0,
    telegraph: SAND_TACTICS.telegraph, update };
  function update(dt) {
    T.cooldown = Math.max(0, T.cooldown - dt); T.x = T.z = 0;
    if (foe.out) { T.recovering = false; T.mode = 'measure'; T.remaining = 0; return; }
    const fx = centre.x - foe.pos.x, fz = centre.z - foe.pos.z, radius = Math.hypot(fx, fz);
    const neutral = foe.state === 'circle' || foe.state === 'approach' && !foe.pattern;
    if (foe.state === 'stagger') T.cooldown = Math.max(T.cooldown, .35); // let the earned displacement finish
    if (T.recovering && foe.state !== 'guard') { T.recovering = false; T.mode = 'measure'; T.remaining = 0; }
    if (!T.recovering && neutral) {
      const playerRadius = Math.hypot(player.pos.x - centre.x, player.pos.z - centre.z);
      const pressure = playerRadius >= SAND_TACTICS.edge && playerRadius - radius >= .35;
      patterns.slash = pressure ? 0 : 1; patterns.thrust = pressure ? 1 : 0;
      T.mode = pressure ? 'pressure' : 'measure';
      if (radius >= SAND_TACTICS.edge && !T.cooldown && foe.guard(SAND_TACTICS.time)) {
        T.recovering = true; T.mode = 'recover'; T.remaining = SAND_TACTICS.time;
        T.cooldown = SAND_TACTICS.time + SAND_TACTICS.cooldown;
      }
    }
    if (!T.recovering) return;
    if (radius <= SAND_TACTICS.home || T.remaining <= 0) {
      T.recovering = false; T.mode = 'measure'; foe.guardT = 0; return;
    }
    let x = fx / radius, z = fz / radius;
    const px = player.pos.x - foe.pos.x, pz = player.pos.z - foe.pos.z, distance = Math.hypot(px, pz);
    // A body blocking the centre makes him go around it, not walk through it.
    if (distance > 0 && distance < 1.45 && x * px + z * pz > 0) {
      const side = -pz * x + px * z >= 0 ? 1 : -1;
      x = -pz / distance * side; z = px / distance * side;
    }
    const speed = Math.min(SAND_TACTICS.speed, dt > 0 ? Math.max(0, radius - SAND_TACTICS.home) / dt : SAND_TACTICS.speed);
    T.x = x * speed; T.z = z * speed; T.remaining = Math.max(0, T.remaining - dt);
  }
  return T;
}

export function outsideOnSand(ankle, toe, centre, heightAt) {
  const r2 = SAND_RADIUS * SAND_RADIUS + 1e-8;
  if ((ankle.x - centre.x) ** 2 + (ankle.z - centre.z) ** 2 <= r2
    || (toe.x - centre.x) ** 2 + (toe.z - centre.z) ** 2 <= r2) return false;
  // Either the heel or the ball of the foot can carry the weight. The markers
  // are inside the rig, above the sole, even when the shoe is flat on the sand.
  return ankle.y - heightAt(ankle.x, ankle.z) <= .12 || toe.y - heightAt(toe.x, toe.z) <= .07;
}

export function ringWinner(playerOutside, opponentOutside) {
  if (playerOutside && opponentOutside) return 'draw';
  if (playerOutside) return 'opponent';
  if (opponentOutside) return 'player';
  return null;
}
