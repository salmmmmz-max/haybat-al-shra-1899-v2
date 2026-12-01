/** Repeatable world activity. A run stores only its seed, elapsed play time, last correct
 * fork, mistakes and whether it owes a return from a dead end. No wall clock or XP.
 */
import { makeStrayTrail } from '../systems/stray-trail.js';
import { finishStray } from '../systems/world-progress.js';

const camelId = 'w_stray_camel';
const yaw = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);
const near = (a,b,r) => (a.x-b.x)**2 + (a.z-b.z)**2 <= r*r;
const digits = '٠١٢٣٤٥٦٧٨٩';
export function strayTime(seconds) {
  const n = Math.floor(seconds);
  return (Math.floor(n / 60) + ':' + String(n % 60).padStart(2,'0')).replace(/\d/g, d => digits[d]);
}

function prints(G, id, points, kind = 'camel', fresh = 1) {
  return G.sys.tracks.add({ id, points, kind, fresh, spacing: kind === 'wolf' ? 0.65 : 1.25, reveal: 52 });
}

function lineToFork(G, i, leg) {
  const track = G.sys.tracks.add({ id: 'stray-lead-' + i, points: leg.approach,
    kind: 'camel', fresh: 1, spacing: 1.25, reveal: 52, chunk: 10 });
  // A gust takes a short exposed stretch. Prints in its lee and at the fork survive.
  const crest = track.length * 0.56;
  track.erode({ from: crest, to: crest - 8, rate: 1.6, delay: 20 });
  return track;
}

async function readFork(G, d, W, a, leg) {
  const i = a.leg, pl = G.actors.player;
  const lead = lineToFork(G, i, leg);
  const fresh = prints(G, 'stray-true-' + i, [leg.fork,leg.good]);
  const decoy = prints(G, 'stray-decoy-' + i, [leg.fork,leg.bad], leg.old ? 'camel' : 'wolf', leg.old ? 0.24 : 0.85);
  if (!a.wrong) {
    d.objective(i ? 'w.stray.next' : 'w.stray.follow', { at: leg.fork, mark: 'never', hints: [] });
    const last = { ...leg.approach[0] };
    let lost = false;
    const remember = d.spawn(child => child.task(() => {
      const away = lead.distanceTo(pl.pos);
      if (away < 7) {
        lead.pointAt(lead.arcOf(pl.pos), last);
        if (lost) {
          lost = false;
          d.objective(i ? 'w.stray.next' : 'w.stray.follow', { at: leg.fork, mark: 'never', hints: [] });
        }
      } else if (!lost && away > 25) {
        lost = true;
        d.objective('w.stray.recover', { at: last, mark: 'always', hints: [] });
      }
    }));
    await d.near(leg.fork, 5.5);
    remember.cancel();
  }
  for (;;) {
    if (a.wrong) {
      d.objective('w.stray.back', { at: leg.fork, mark: 'always', hints: [] });
      G.ui.hud.toast(G.t(leg.old ? 'w.stray.badOld' : 'w.stray.badWolf'), 4.5);
      await d.near(leg.fork, 4.5);
      a.wrong = false;
      W.save('stray:return');
    }
    d.objective('w.stray.read', { at: leg.fork, mark: 'never', hints: [] });
    G.ui.hud.toast(G.t(leg.old ? 'w.stray.oldClue' : 'w.stray.wolfClue'), 4.2);
    const correct = await d.task(() => {
      if (near(pl.pos, leg.good, 3.8)) return 'correct';
      if (near(pl.pos, leg.bad, 3.8)) return 'wrong';
      return undefined;
    });
    if (correct === 'correct') break;
    a.errors++;
    a.wrong = true;
    W.save('stray:wrong');
  }
  a.leg++;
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
    const route = makeStrayTrail(run.seed);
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
    // This scope stops with the director. Pausing, the menu and the end screen do not add time.
    const timer = d.spawn(clock => clock.task(dt => {
      if (G.state.mode === 'play') a.elapsed += dt;
    }));
    while (a.leg < route.legs.length) await readFork(G, d, W, a, route.legs[a.leg]);

    prints(G, 'stray-last', route.final);
    const pos = route.final[route.final.length-1];
    const camels = G.actors.camels, camel = camels.spawn(camelId, { x: pos.x, z: pos.z, yaw: yaw(pos,route.final[1]) });
    camel.stop();
    d.onEnd(() => camels.remove(camelId));
    d.objective('w.stray.final', { at: pos, mark: 'never', hints: [] });
    let caught = false;
    G.sys.interact.add({ id: 'w_stray_catch', at: camel.root, label: 'w.stray.catch', radius: 3, hold: 0.6,
      once: true, onUse() { caught = true; } });
    await d.until(() => caught);
    timer.cancel();
    const result = finishStray(W.progress);
    if (result) {
      W.save('activity:stray');
      W.notice = { key: 'w.stray.result', vars: { time: strayTime(result.elapsed), errors: result.errors } };
    }
    d.objectiveDone();
  },
};
