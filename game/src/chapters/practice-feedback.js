// Keep the cue that produced the feedback. A retry starts one real exchange at that
// distance and heading, using the original wind-up, including both beats of a double.
function capture(G, fight, foe, pattern) {
  const pose = actor => ({ x: actor.pos.x, z: actor.pos.z, yaw: actor.yaw });
  return {
    pattern, windup: foe.tele, guardTime: foe.guardT, guardAge: foe.t,
    model: foe.model, style: foe.style, foe: pose(foe), player: pose(G.actors.player),
    foeMax: foe.maxPoise, foePoise: foe.poise, playerPoise: G.sys.combat.player.poise,
    help: fight.help, cameraYaw: G.actors.cam.yaw, cameraPitch: G.actors.cam.pitch,
  };
}

export function watchPractice(G, d, fight) {
  const cues = new Map();
  const review = { outcome: null, cue: null };
  const on = (name, fn) => d.onEnd(G.events.on('combat:' + name, e => {
    if (G.sys.combat.active === fight && fight.foes.includes(e.foe)) fn(e);
  }));
  function resolved(foe, outcome) {
    review.outcome = outcome;
    review.cue = cues.get(foe) || null;
  }
  on('telegraph', e => cues.set(e.foe, capture(G, fight, e.foe, e.kind)));
  on('parry', e => resolved(e.foe, 'parry'));
  on('evade', e => resolved(e.foe, e.perfect ? 'perfectEvade' : 'evade'));
  on('whiff', e => { if (e.by !== 'player') resolved(e.foe, 'clear'); });
  on('hit', e => {
    if (e.on === 'player') resolved(e.foe, e.kind === 'block' ? 'block' : 'hit');
    else if (e.kind === 'counter') resolved(e.foe, e.stepSide ? 'step' : 'counter');
    else if (e.kind === 'block') {
      cues.set(e.foe, capture(G, fight, e.foe, 'guard'));
      resolved(e.foe, 'deflected');
    }
  });
  on('technique', e => {
    if (e.kind === 'break' && e.phase === 'start' && e.foe.state === 'guard')
      cues.set(e.foe, capture(G, fight, e.foe, 'guard'));
    if (e.phase === 'hit' && (e.kind === 'shove' || e.guarded))
      resolved(e.foe, e.kind === 'shove' ? 'shove' : 'break');
  });
  return review;
}

export async function showPracticeResult(G, d, drill, review, headline, repeatCue = review.cue) {
  let outcome = review.outcome;
  if (outcome === 'parry' && drill === 'shove') outcome = 'parryShove';
  if (outcome === 'parry' && drill === 'step') outcome = 'parryStep';
  if (outcome === 'counter' && drill === 'step') outcome = 'straightCounter';
  if (outcome === 'hit' && repeatCue?.pattern === 'charge') outcome = 'charge';
  const options = [];
  if (repeatCue) options.push({ key: 'practice.repeatAttack', value: 'exchange' });
  options.push({ key: 'practice.again', value: drill }, { key: 'ui.changeDrill', value: null },
    { key: 'practice.exit', value: 'exit' });
  const next = await d.choice('practice.review', options, {
    result: headline, cue: outcome ? G.t('practice.read.' + outcome) : '',
  });
  G.state.practiceReplay = next === 'exchange' ? { drill, cue: repeatCue } : null;
  G.state.practiceDrill = next;
}

export async function runPracticeExchange(G, field, d) {
  // A director restart can re-enter this same beat before the player has chosen a result.
  if (!G.state.practiceReplay) { G.state.practiceDrill = null; return; }
  const { drill, cue } = G.state.practiceReplay;
  const { player, raiders, cam } = G.actors, combat = G.sys.combat;
  raiders.clear();
  player.spawn(cue.player.x, cue.player.z, cue.player.yaw);
  player.equip('sword');
  const foe = raiders.spawn('practice-exchange', { model: cue.model, style: cue.style, weapon: 'sword',
    x: cue.foe.x, z: cue.foe.z, yaw: cue.foe.yaw, poise: cue.foeMax });
  cam.snap();
  cam.yaw = cue.cameraYaw; cam.pitch = cue.cameraPitch;
  const fight = combat.start({ id: 'practice-exchange', foes: [foe], arena: field.arena, adaptive: false });
  fight.help = cue.help;
  fight.maxAttackers = 0; // This exchange explicitly grants the selected foe the only turn.
  foe.maxPoise = cue.foeMax; foe.poise = cue.foePoise;
  combat.player.poise = cue.playerPoise;
  const review = watchPractice(G, d, fight);
  let seconds;
  if (cue.pattern === 'guard') {
    foe.guard(cue.guardTime);
    foe.t = cue.guardAge;
    foe.actor.play('guard', { fade: 0 });
    seconds = Math.max(2, cue.guardTime);
  } else {
    fight.attackers.push(foe);
    foe.attack(cue.pattern, cue.windup);
    seconds = cue.windup + 2.5; // Leave time for the charge, second beat, and a committed response.
  }
  await d.until(() => fight.result || combat.clock >= seconds ||
    (cue.pattern === 'guard' && review.outcome === 'break'));
  if (!fight.result) {
    await d.wait(0.35);
    if (!fight.result) fight.end();
  }
  await fight.done;
  if (cue.pattern === 'guard' && !review.outcome) review.outcome = 'noBreak';
  await showPracticeResult(G, d, drill, review, G.t('practice.exchangeDone'), cue);
}
