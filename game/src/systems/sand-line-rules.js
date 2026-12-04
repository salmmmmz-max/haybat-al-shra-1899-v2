// The outer lip of the visible groove is the scoring boundary.
export const SAND_RADIUS = 2.65;
export const SAND_TARGET = 2;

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
