import { yawOf } from '../core/math.js';
import { watchPractice, showPracticeResult, runPracticeExchange } from './practice-feedback.js';

// Each exercise uses the raid leader, the real combat clock and the player's selected difficulty.
const DRILLS = {
  counter: { leader: { slash: 1 } },
  evade: { leader: { thrust: 1 } },
};
const TARGET = 2;
const EXIT = { key: 'practice.exit', value: 'exit' };

export async function runDuelPractice(G, field, d) {
  let drill = G.state.practiceDrill;
  if (!drill) {
    drill = await d.choice('practice.choose', [
      { key: 'practice.counter', value: 'counter' },
      { key: 'practice.evade', value: 'evade' },
      { key: 'practice.spar', value: 'spar' },
      EXIT,
    ]);
  }
  G.state.practiceDrill = drill;
  if (drill === 'exit') return;
  if (drill === 'exchange') return runPracticeExchange(G, field, d);

  const { raiders, player } = G.actors;
  const spot = field.duelL;
  raiders.remove('leader');
  const leader = raiders.spawn('leader', { model: 'leader', weapon: 'sword', style: 'leader', poise: 420,
    x: spot.x, z: spot.z, yaw: yawOf(player.pos.x - spot.x, player.pos.z - spot.z) });
  leader.lookAt(player.actor);
  const fight = G.sys.combat.start({ id: 'practice-' + drill, weapon: 'sword', arena: field.arena,
    foes: [leader], patterns: DRILLS[drill], adaptive: false });
  const review = watchPractice(G, d, fight);
  let counters = 0, evades = 0;
  const score = () => drill === 'counter' ? counters : evades;
  const objective = () => d.objective('practice.' + drill + '.goal', { vars: { count: score(), target: TARGET },
    at: () => leader.pos, mark: 'never', hints: [] });
  objective();
  d.onEnd(G.events.on('combat:hit', e => {
    if (e.foe !== leader || e.on !== leader.id || e.kind !== 'counter') return;
    counters++;
    if (drill === 'counter') objective();
  }));
  d.onEnd(G.events.on('combat:evade', e => {
    if (e.foe !== leader) return;
    evades++;
    if (drill === 'evade') objective();
  }));

  if (drill !== 'spar') {
    await d.until(() => score() >= TARGET || fight.result);
    if (!fight.result) {
      await d.wait(0.35); // show the successful contact before the result covers it
      if (!fight.result) fight.end();
    }
  }
  const result = await fight.done;
  d.objectiveDone();
  const headline = drill === 'spar' ? (result.result === 'won' ? 'practice.won' : 'practice.lost')
    : score() >= TARGET ? 'practice.complete' : 'practice.incomplete';
  await showPracticeResult(G, d, drill, review, G.t(headline, { count: Math.min(TARGET, score()), target: TARGET, counters, strikes: result.strikes, hits: result.hits }));
}
