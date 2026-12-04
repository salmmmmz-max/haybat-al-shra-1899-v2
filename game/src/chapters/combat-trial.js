import { runSandLine } from './sand-line.js';
import { yawOf } from '../core/math.js';
import { watchPractice, showPracticeResult, runPracticeExchange } from './practice-feedback.js';
import { createTrialSpar } from './trial-spar.js';

const EXIT = { key: 'practice.exit', value: 'exit' };
const TARGET = 2;

/** A short playable trial in the real wadi. Its own session save keeps both journeys intact. */
export async function runCombatTrial(G, field, d) {
  let drill = G.state.practiceDrill;
  if (!drill) drill = await d.choice('combatTrial.choose', [
    { key: 'combatTrial.sand', value: 'sand' },
    { key: 'combatTrial.step', value: 'step' },
    { key: 'combatTrial.wadi', value: 'wadi' },
    { key: 'combatTrial.break', value: 'break' },
    { key: 'combatTrial.shove', value: 'shove' },
    { key: 'combatTrial.spar', value: 'spar' },
    EXIT,
  ]);
  G.state.practiceDrill = drill;
  if (drill === 'exit' || drill === 'wadi') return;
  if (drill === 'exchange') return runPracticeExchange(G, field, d);

  const { raiders, player, cam } = G.actors;
  // The trial has its own three combatants; the story's seated spectators are not part of this spar.
  raiders.clear();
  if (drill === 'sand') {
    const score = await runSandLine(G, d, field.W);
    G.state.practiceDrill = score.winner === 'exit' ? null : await d.choice(
      score.winner === 'player' ? 'ring.won' : 'ring.lost',
      [{ key: 'practice.again', value: 'sand' }, { key: 'ui.changeDrill', value: null }, EXIT], score);
    return;
  }
  const fixedSlash = drill === 'shove' || drill === 'step';
  player.spawn(field.W.x, field.W.z + 1.8, Math.PI);
  player.equip('sword');
  const lineup = drill === 'spar'
    ? [['leader', 0, -6.3, 170], ['basic', -1.4, -0.3, 110], ['feinter', 1.4, -0.3, 130]]
    : [['leader', 0, fixedSlash ? 0 : -0.3, 240]];
  const foes = lineup.map(([style, dx, dz, poise], i) => {
    const x = field.W.x + dx, z = field.W.z + dz;
    return raiders.spawn('trial-' + i, { model: style === 'leader' ? 'leader' : 'raider',
      weapon: 'sword', style, poise, x, z, yaw: yawOf(player.pos.x - x, player.pos.z - z) });
  });
  // The leader waits in view with his blade down. He is not engaged or targetable
  // until the pair is out, then approaches from this same position.
  const pair = drill === 'spar' ? foes.slice(1) : foes;
  const spar = drill === 'spar' ? createTrialSpar(pair, foes[0], () =>
    d.objective('combatTrial.spar.leader', { mark: 'never', hints: [] })) : null;
  cam.snap();
  const fight = G.sys.combat.start({ id: 'combat-trial-' + drill, weapon: 'sword',
    arena: field.arena, foes: pair, adaptive: false,
    patterns: spar ? spar.patterns : fixedSlash ? { leader: { slash: 1 } } : undefined,
    onDown: spar ? () => spar.advance(fight) : undefined });
  let stopSpar;
  if (spar) {
    const offTele = G.events.on('combat:telegraph', e => spar.telegraph(e));
    const offFlee = G.events.on('combat:flee', e => { if (pair.includes(e.foe)) spar.advance(fight); });
    stopSpar = () => { spar.close(); offTele(); offFlee(); };
    d.onEnd(stopSpar);
  }
  const review = watchPractice(G, d, fight);
  let breaks = 0, shoves = 0, steps = 0;
  const score = () => drill === 'break' ? breaks : drill === 'step' ? steps : shoves;
  const objective = () => d.objective('combatTrial.' + drill + '.goal',
    { vars: { count: score(), target: TARGET }, mark: 'never', hints: [] });
  objective();
  d.onEnd(G.events.on('combat:technique', e => {
    if (e.phase !== 'hit') return;
    if (e.kind === 'break' && e.guarded) breaks++;
    if (e.kind === 'shove') shoves++;
    if (drill !== 'spar') objective();
  }));

  if (drill === 'step') d.onEnd(G.events.on('combat:hit', e => {
    if (fight.result || e.foe !== foes[0] || e.on !== foes[0].id || e.kind !== 'counter' || !e.stepSide) return;
    steps++;
    objective();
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
  stopSpar?.();
  lesson?.cancel();
  d.objectiveDone();
  const headline = drill === 'spar' ? 'combatTrial.' + (result.result === 'won' ? 'won' : 'lost')
    : 'combatTrial.' + (score() >= TARGET ? 'complete' : 'incomplete');
  await showPracticeResult(G, d, drill, review, G.t(headline, { count: Math.min(TARGET, score()), target: TARGET, breaks, shoves, hits: result.hits }));
}
