/** Two opponents, then their waiting leader, within the same fight and its knockdown limit. */
export function createTrialSpar(pair, leader, onLeader) {
  // Only the first chosen attack is authored. The normal director still owns the
  // approach, attack token and wind-up; a player's interruption stays valid.
  const feinter = pair.find(foe => foe.style === 'feinter');
  const patterns = { feinter: { hitch: 1 }, leader: { charge: 1 } };
  let joined = false, closed = false;
  return {
    patterns,
    advance(fight) {
      if (closed || joined || !fight || fight.state !== 'fighting' || fight.endResult || !pair.every(foe => foe.out)) return;
      joined = true;
      // combat.onDown runs before its all-out check. Joining here avoids a win
      // between rounds and preserves the player's poise, knockdowns and position.
      fight.add(leader);
      onLeader();
    },
    telegraph({ foe, kind }) {
      if (closed) return;
      if (foe === feinter && kind === 'hitch') delete patterns.feinter;
      if (joined && foe === leader && kind === 'charge') delete patterns.leader;
    },
    close() { closed = true; },
  };
}
