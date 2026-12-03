/** Repeatable world activity. A run stores only its seed, elapsed play time, last correct
 * fork, mistakes and whether it owes a return from a dead end. No wall clock or XP.
 */
import { makeStrayTrail } from '../systems/stray-trail.js';

const camelId = 'w_stray_camel';
const yaw = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);
const near = (a,b,r) => (a.x-b.x)**2 + (a.z-b.z)**2 <= r*r;

// The saved handover puts Fuhaid's camel back in the pen until he sends the guest
// out on another trail. The guest's mount keeps its own saved position.
export function showReturnedStray(G, L) {
  const { last, active } = G.sys.world.progress.stray;
  if (!last || active) return;
  const pen = L.poi('pen'), host = G.actors.npcs.get('fuhaid');
  const at = { x: pen.x - 4.3, z: pen.z + 1.7 };
  const camel = G.actors.camels.spawn(camelId, { ...at, yaw: yaw(at, host.pos) });
  G.scope.onEnd(() => G.actors.camels.remove(camelId));
  if (G.sys.world.progress.phase === 'morning') {
    host.actor.faceTo(at.x, at.z, 5);
    camel.lookAt(host.actor.socket('head'));
  }
}

const digits = '٠١٢٣٤٥٦٧٨٩';
export function strayTime(seconds) {
  const n = Math.floor(seconds);
  return (Math.floor(n / 60) + ':' + String(n % 60).padStart(2,'0')).replace(/\d/g, d => digits[d]);
}

function prints(G, id, points, kind = 'camel', fresh = 1) {
  return G.sys.tracks.add({ id, points, kind, fresh, spacing: kind === 'wolf' ? 0.65 : 1.25, reveal: 52 });
}

function lineToFork(G, i, leg, advanced) {
  const track = G.sys.tracks.add({ id: 'stray-lead-' + i, points: leg.approach,
    kind: 'camel', fresh: 1, spacing: 1.25, reveal: 52, chunk: 10 });
  // A gust takes a short exposed stretch. Prints in its lee and at the fork survive.
  const crest = track.length * 0.56;
  if (track.length > (advanced ? 15 : 32)) track.erode({ from: crest, to: crest - (advanced ? 7 : 4), rate: 1.6, delay: advanced ? 5 : 20 });
  return track;
}

function markAssisted(G, run) {
  if (run.assisted) return;
  run.assisted = true;
  G.sys.world.save('stray:help');
  G.ui.hud.toast(G.t('w.stray.helpUsed'), 5);
}

// A compass cue leads back to nearby prints only while the player needs it.
function followTrail(G, d, track, goal, key, run) {
  const pos = G.actors.player.pos, cue = { x: 0, z: 0 };
  let best = 0, idle = 0, guiding = false, cueArc = 0;
  const first = key === 'w.stray.follow';
  const normal = () => {
    const vars = first ? { eye: G.t(G.save.settings.firasaToggle ? 'w.stray.tapEye' : 'w.stray.holdEye') } : undefined;
    d.objective(key, { vars, at: goal, mark: 'never', hints: [] });
  };
  normal();
  function update(dt) {
    if (G.state.mode !== 'play' || G.input.locked) return;
    const arc = track.arcOf(pos), away = track.distanceTo(pos);
    if (guiding) {
      if (away < 6 && (near(pos, cue, 4) || arc >= cueArc + 4)) {
        guiding = false; idle = 0; best = arc;
        normal();
      }
      return;
    }
    if (away < 8 && arc > best + 2) { best = arc; idle = 0; }
    else idle += dt;
    if (away < 13 && idle < 9) return;
    cueArc = Math.min(track.length, best + 9);
    // Wind hides whole ten-metre sections. Point to surviving prints beyond the gap.
    if (track.front < track.shelter && cueArc >= track.front - 10 && cueArc <= track.shelter + 10)
      cueArc = Math.min(track.length, track.shelter + 12);
    track.pointAt(cueArc, cue);
    guiding = true;
    markAssisted(G, run);
    d.objective('w.stray.recover', { at: cue, mark: 'always', hints: [] });
  }
  return d.spawn(child => {
    if (first) child.onEnd(G.events.on('settings:changed', () => { if (!guiding) normal(); }));
    return child.task(update);
  });
}

async function readFork(G, d, W, a, leg) {
  const i = a.leg, pl = G.actors.player;
  const advanced = a.tier === 2;
  const lead = lineToFork(G, i, leg, advanced);
  const fresh = prints(G, 'stray-true-' + i, [leg.fork,leg.good], 'camel', advanced ? 0.82 : 1);
  const decoy = prints(G, 'stray-decoy-' + i, [leg.fork,leg.bad], leg.old ? 'camel' : 'wolf', leg.old ? (advanced ? 0.38 : 0.24) : 0.85);
  // Off-screen beacons for the two branches would give competing directions before the player reads them.
  fresh.setPing(false);
  decoy.setPing(false);
  if (!a.wrong) {
    const remember = followTrail(G, d, lead, leg.fork, i ? 'w.stray.next' : 'w.stray.follow', a);
    await d.near(leg.fork, 5.5);
    remember.cancel();
  }
  lead.setPing(false); // the incoming prints now lie behind the player
  for (;;) {
    if (a.wrong) {
      d.objective('w.stray.back', { at: leg.fork, mark: 'always', hints: [] });
      G.ui.hud.toast(G.t(leg.old ? 'w.stray.badOld' : 'w.stray.badWolf'), 4.5);
      await d.near(leg.fork, 4.5);
      a.wrong = false;
      W.save('stray:return');
    }
    const clue = G.t(leg.old ? 'w.stray.oldClue' : 'w.stray.wolfClue');
    const read = () => d.objective('w.stray.read', { vars: { clue }, at: leg.fork, mark: 'never', hints: [] });
    read();
    let offFork = false;
    const correct = await d.task(() => {
      if (offFork) {
        // A returning player can cross either branch on the way to the marked junction.
        if (near(pl.pos, leg.fork, 5.5)) {
          offFork = false;
          read();
        }
        return;
      }
      if (near(pl.pos, leg.good, 5)) return 'correct';
      if (near(pl.pos, leg.bad, 5)) return 'wrong';
      const away = Math.min(fresh.distanceTo(pl.pos), decoy.distanceTo(pl.pos));
      if (away > 12) {
        offFork = true;
        markAssisted(G, a);
        d.objective('w.stray.findFork', { at: leg.fork, mark: 'always', hints: [] });
      }
      return undefined;
    });
    if (correct === 'correct') break;
    a.errors++;
    a.wrong = true;
    W.save('stray:wrong');
  }
  a.leg++;
  a.checkpoint = a.leg;
  W.save('stray:fork');
  G.ui.hud.toast(G.t('w.stray.sheltered'), 2.8);
  lead.remove(); fresh.remove(); decoy.remove();
}

function placeAtCheckpoint(G, run, route) {
  const leg = route.legs[run.leg];
  const segment = leg ? leg.approach : route.final;
  const at = run.wrong ? leg.bad : segment[0];
  const facing = run.wrong ? leg.fork : segment[1];
  G.actors.player.teleport(at.x, at.z, yaw(at, facing));
  G.actors.cam.snap();
}

const routes = new WeakMap();
export const strayBeat = {
  id: 'w_stray',
  enter(G) {
    const W = G.sys.world, run = W.progress.stray.active;
    if (!run) return;
    const route = makeStrayTrail(run.seed, run.tier);
    routes.set(G, route);
    if (!G.actors.player.mounted) placeAtCheckpoint(G, run, route);
    G.world.sky.setPreset(W.progress.phase === 'night' ? 'night' : 'morning', { duration: 0 });
    G.world.weather.setWind(250, 0.32);
    G.sys.firasa.setAllowed(true);
    G.ui.hud.show({ eye: true, water: false, strip: true });
    G.scope.onEnd(() => {
      routes.delete(G);
      G.sys.firasa.setAllowed(false);
    });
  },
  async run(G, L, d) {
    const W = G.sys.world, a = W.progress.stray.active;
    if (!a) return;
    const route = routes.get(G);
    if (G.opts.test) {
      W.strayRoute = route;
      d.onEnd(() => { delete W.strayRoute; });
    }
    const pl = G.actors.player;
    if (pl.mounted) {
      await pl.dismount();
      placeAtCheckpoint(G, a, route);
    }
    if (a.leg === 0 && a.elapsed === 0) d.bark(a.tier === 2 ? 'w.stray.advanced' : 'w.stray.missing');
    // This scope stops with the director. Pausing, the menu and the end screen do not add time.
    const timer = d.spawn(clock => clock.task(dt => {
      if (G.state.mode === 'play' && !G.input.locked && !a.deferred) a.elapsed += dt;
    }));
    while (a.leg < route.legs.length) await readFork(G, d, W, a, route.legs[a.leg]);

    const last = prints(G, 'stray-last', route.final);
    const pos = route.final[route.final.length-1];
    const camels = G.actors.camels, camel = camels.spawn(camelId, { x: pos.x, z: pos.z, yaw: yaw(pos,route.final[1]) });
    camel.stop();
    // The stray is a crowd camel. Its short contact call also plays close up, where
    // a full bellow is reserved for a rig with an animated jaw.
    G.audio.sfx('sfx_camel_grunt', { at: camel.pos, volume: 0.95 });
    camel.pose('raiseHead', { duration: 0.6 }).catch(() => {});
    d.onEnd(() => camels.remove(camelId));
    const guide = followTrail(G, d, last, pos, 'w.stray.final', a);
    let caught = false;
    G.sys.interact.add({ id: 'w_stray_catch', at: camel.root, label: 'w.stray.catch', radius: 3, hold: 0.6,
      once: true, onUse() { caught = true; } });
    await d.until(() => caught);
    guide.cancel();
    timer.cancel();
    let result = W.finishStray();
    if (!result) {
      d.objective('w.stray.saveGoal', { at: pos, mark: 'always', hints: [] });
      G.sys.interact.add({ id: 'w_stray_save', at: camel.root, label: 'w.stray.retrySave', radius: 3,
        onUse() { result = W.finishStray(); if (!result) G.ui.hud.toast(G.t('w.saveFailed'), 3); } });
      await d.until(() => !!result);
    }
    G.events.emit('world:milestone', { id: 'strayDone' });
    W.notice = { key: 'w.stray.result', vars: { time: strayTime(result.elapsed), errors: result.errors } };
    d.objectiveDone();
    await d.fade(true, 0.45);
  },
};
