/** The world reuses chapter one's real animals, eroding tracks, fork, combat and riding.
 * Only the viewpoints, help, save boundaries and arrival at camp differ. */
import chapter from './ch1.js';
import { yawTo, use } from './kit.js';

const stages = [
  ['pen', 'c1_scream'], ['chase', 'c1_chase'], ['trail', 'c1_trail'],
  ['ridge', 'c1_ridge'], ['calm', 'c1_calm'], ['ride', 'c1_ride'],
];
const rewardStages = new Set(['trail', 'ridge', 'calm', 'ride']);
const sessions = new WeakMap();

export function setupGuestWadha(G, L) {
  const pen = L.poi('rope'), staff = G.world.props.make('staff');
  staff.rotation.z = 1.46;
  staff.position.set(pen.x - 0.6, G.world.terrain.heightAt(pen.x - 0.6, pen.z) + 0.11, pen.z);
  staff.visible = false;
  G.scene.add(staff);
  const session = { staff, nextStage: null, restoreRide: false };
  sessions.set(G, session);
  L.own(() => { G.scene.remove(staff); sessions.delete(G); });
  chapter.setup(G, L);
}

function placeDhari(G, L) {
  const well = L.poi('well'), x = well.x + 2, z = well.z + 2;
  const n = G.actors.npcs.get('dhari') || G.actors.npcs.spawn('dhari', 'dhari', { x, z });
  n.stop(); n.lookAtPlayer(false); n.place(x, z, yawTo({ x, z }, well)); n.play('idle');
  n.actor.setVisible(true);
  return n;
}

export function hideGuestWadha(G) {
  const session = sessions.get(G);
  if (session) { session.staff.visible = false; session.nextStage = null; }
  G.actors.camels.remove('hwar');
  if (G.actors.player.mounted !== G.actors.camels.get('wadha')) G.actors.camels.remove('wadha');
  G.actors.npcs.remove('dhari');
  G.actors.player.equip(null);
}

// A settings/menu round trip can reopen this beat in the very same level. Reconstruct the rider on foot
// and allow an ordinary context-button mount. The guest's other camel has its own, untouched place.
function rideStart(G, L) {
  const W = G.sys.world;
  const saved = W.data.world.wadha;
  const safe = saved && W.inCircle(saved.x, saved.z);
  const ledge = L.poi('ledge');
  return safe ? { ...saved } : { x: ledge.x + 2, z: ledge.z - 3, yaw: yawTo(ledge, L.poi('crestHome')) };
}

async function resumeRide(G, p, d) {
  const pl = G.actors.player, w = G.actors.camels.get('wadha');
  if (pl.mounted) await d.wrap(pl.dismount());
  w.stop(); w.place(p.x, p.z, p.yaw);
  pl.teleport(p.x + Math.cos(p.yaw) * 1.45, p.z - Math.sin(p.yaw) * 1.45, p.yaw);
  G.actors.cam.snap();
  await d.wrap(w.pose('kneel', { duration: 0.2 }));
  d.objective('c1_calm.mount.obj', { at: w.pos, hints: [] });
  await use(G, d, { id: 'mount', at: w.root, label: 'c1_calm.label.mount', radius: 3.4 });
  await d.wrap(pl.mount(w));
  d.objectiveDone();
}

// The clock runs only during playable time without movement along the trail or progress in the calm hold.
function helpWhenStalled(G, d, stage, storyBeat) {
  const bit = stage === 'trail' ? 1 : 2, W = G.sys.world;
  if (W.progress.hints & bit) return;
  let still = 0, best = -Infinity;
  d.task(dt => {
    if (G.state.mode !== 'play') return;
    let progress;
    if (stage === 'trail') {
      const line = storyBeat.state.tr;
      if (!line) return;
      progress = line.arcOf(G.actors.player.pos);
    } else {
      const p = G.actors.player.pos, w = G.actors.camels.get('wadha').pos, steady = G.sys.steady;
      progress = steady.activeRequest ? 1 + steady.progress * 12 : -Math.hypot(p.x - w.x, p.z - w.z);
    }
    if (progress > best + 1) { best = progress; still = 0; }
    else still += dt;
    if (still < 24) return;
    W.progress.hints |= bit;
    W.save('hint:' + stage);
    const key = 'w_' + stage + '.help';
    G.events.emit('hint:show', { key, text: G.t(key), level: 1 });
    return true;
  });
}

// The story derives two hints per objective. The world has exactly two for the whole opening,
// including in the unsplit development build where the chapter loader also contains the story's entire dictionary.
function worldObjectives(d) {
  const guest = Object.create(d);
  guest.objective = (key, options) => d.objective(key, { ...options, hints: [] });
  guest.spawn = fn => d.spawn(child => fn(worldObjectives(child)));
  return guest;
}

export const guestWadhaBeats = stages.map(([stage, id], i) => {
  const source = chapter.beats.find(b => b.id === id);
  return {
    id: 'w_' + stage, startBlack: source.startBlack, state: source.state, bot: source.bot,
    enter(G, L) {
      const session = sessions.get(G);
      const continuous = session.nextStage === stage;
      session.nextStage = null;
      session.restoreRide = stage === 'ride' && !continuous ? rideStart(G, L) : null;
      source.enter(G, L, { resumed: !continuous, resumeRideOnFoot: !!session.restoreRide });
      if (session.restoreRide) {
        const w = G.actors.camels.get('wadha'), p = session.restoreRide;
        if (!w.ridden) w.place(p.x, p.z, p.yaw);   // even a visibility save during the opening fade sees the restored camel
      }
      session.staff.visible = stage === 'pen';
      if (!continuous || stage === 'pen') placeDhari(G, L);
    },
    async run(G, L, d) {
      const session = sessions.get(G), W = G.sys.world, pl = G.actors.player;
      if (session.restoreRide) await resumeRide(G, session.restoreRide, d);
      if (stage === 'trail' || stage === 'calm') helpWhenStalled(G, d, stage, source);
      await source.run(G, L, worldObjectives(d));
      if (stage === 'calm') {
        // mount() may be interrupted by pause. Wait for actual seating before granting riding.
        const camel = G.actors.camels.get('wadha');
        while (pl.mounted !== camel || pl.mode !== 'mounted') {
          if (!pl.mounted) await d.wrap(pl.mount(camel));
          await d.wait(0.05);
        }
      }
      if (stage === 'ride') {
        const dhari = G.actors.npcs.get('dhari');
        const x = pl.pos.x + 2.5, z = pl.pos.z + 1.8;
        const arrival = dhari.goTo(x, z, { speed: 4.2, stop: 0.5 });
        await d.first({ arrived: arrival, nearby: d.wait(4) });
        dhari.stop(); dhari.lookAtPlayer(true);
        await d.talk('w_ride.greet');
      }
      if (W.finishStage(stage)) {
        session.nextStage = stages[i + 1] && stages[i + 1][0];
        if (W.lastStageSaved && rewardStages.has(stage)) G.ui.hud.toast(G.t('w_' + stage + '.reward'), 3.4, { sticky: true });
      }
    },
  };
});
