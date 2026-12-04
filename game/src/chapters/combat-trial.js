import { yawOf } from '../core/math.js';

const EXIT = { key: 'practice.exit', value: 'exit' };
const TARGET = 2;

/** A short playable trial in the real wadi. Its own session save keeps both journeys intact. */
export async function runCombatTrial(G, field, d) {
  let drill = G.state.practiceDrill;
  if (!drill) drill = await d.choice('combatTrial.choose', [
    { key: 'combatTrial.break', value: 'break' },
    { key: 'combatTrial.shove', value: 'shove' },
    { key: 'combatTrial.spar', value: 'spar' },
    EXIT,
  ]);
  G.state.practiceDrill = drill;
  if (drill === 'exit') return;

  const { raiders, player, cam } = G.actors;
  // The trial has its own three combatants; the story's seated spectators are not part of this spar.
  raiders.clear();
  player.spawn(field.W.x, field.W.z + 1.8, Math.PI);
  player.equip('sword');
  const lineup = drill === 'spar'
    ? [['leader', 0, -1.3, 170], ['basic', -2.5, 0.1, 110], ['feinter', 2.5, -0.2, 130]]
    : [['leader', 0, drill === 'shove' ? 0 : -0.3, 240]];
  const foes = lineup.map(([style, dx, dz, poise], i) => {
    const x = field.W.x + dx, z = field.W.z + dz;
    return raiders.spawn('trial-' + i, { model: style === 'leader' ? 'leader' : 'raider',
      weapon: 'sword', style, poise, x, z, yaw: yawOf(player.pos.x - x, player.pos.z - z) });
  });
  cam.snap();
  const fight = G.sys.combat.start({ id: 'combat-trial-' + drill, weapon: 'sword',
    arena: field.arena, foes, adaptive: false,
    patterns: drill === 'shove' ? { leader: { slash: 1 } } : undefined });
  let breaks = 0, shoves = 0;
  const score = () => drill === 'break' ? breaks : shoves;
  const objective = () => d.objective('combatTrial.' + drill + '.goal',
    { vars: { count: score(), target: TARGET }, mark: 'never', hints: [] });
  objective();
  d.onEnd(G.events.on('combat:technique', e => {
    if (e.phase !== 'hit') return;
    if (e.kind === 'break' && e.guarded) breaks++;
    if (e.kind === 'shove') shoves++;
    if (drill !== 'spar') objective();
  }));

  // A held blade makes the first lesson readable. The spar and shove lesson use the real attacking AI.
  const lesson = drill === 'break' ? d.spawn(async branch => {
    fight.nextAttack = Infinity;
    foes[0].guard(2);
    await branch.task(() => {
      if (fight.result) return true;
      if (foes[0].state === 'circle') foes[0].guard(2);
    });
  }) : null;
  if (drill !== 'spar') {
    await d.until(() => score() >= TARGET || fight.result);
    if (!fight.result) {
      await d.wait(0.5);
      if (!fight.result) fight.end();
    }
  }
  const result = await fight.done;
  lesson?.cancel();
  d.objectiveDone();
  const headline = drill === 'spar' ? 'combatTrial.' + (result.result === 'won' ? 'won' : 'lost')
    : 'combatTrial.' + (score() >= TARGET ? 'complete' : 'incomplete');
  G.state.practiceDrill = await d.choice(headline, [
    { key: 'practice.again', value: drill },
    { key: 'ui.changeDrill', value: null },
    EXIT,
  ], { count: Math.min(TARGET, score()), target: TARGET, breaks, shoves, hits: result.hits });
}
