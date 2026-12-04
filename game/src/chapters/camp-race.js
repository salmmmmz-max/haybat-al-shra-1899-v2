/** A real, optional camp race. The saved clock, opponent and riding momentum all
 * stop together during readiness, menus and failed-storage recovery. */
import * as THREE from 'three';
import { makeRaceCourse, racePoint, raceCrossing, raceProjection, advanceRaceOpponent, raceWinner } from '../systems/camp-race-rules.js';
import { prompt, use } from './kit.js';
export { default as RACE_STRINGS } from '../content/camp-race.ar.js';

const pools = new WeakMap(), play = G => G.state.mode === 'play' && !G.input.locked;
const runFor = G => { const r = G.sys.world.progress.camp?.active; return r?.id === 'race' && !r.deferred ? r : null; };

export function setupRaceActivities(G, L) {
  const pole = new THREE.CylinderGeometry(.055, .075, 2.8, 5), cloth = new THREE.PlaneGeometry(1, .66);
  const wood = G.shade.patch(new THREE.MeshLambertMaterial({ color: 0x6e4d32 }));
  const paint = G.shade.patch(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  const poles = new THREE.InstancedMesh(pole, wood, 16), flags = new THREE.InstancedMesh(cloth, paint, 16);
  poles.name = 'campRacePoles'; flags.name = 'campRaceFlags';
  poles.count = flags.count = 0; poles.frustumCulled = flags.frustumCulled = false;
  const rival = G.actors.npcs.spawn('raceDhari', 'dhari'), camel = G.actors.camels.spawn('raceCamel');
  const pool = { poles, flags, rival, camel, update: null, course: null, matrix: new THREE.Matrix4(),
    position: new THREE.Vector3(), rotation: new THREE.Quaternion(), scale: new THREE.Vector3(1, 1, 1),
    up: new THREE.Vector3(0, 1, 0), colour: new THREE.Color(), sample: {}, projection: {} };
  // Allocate instance colours and both actors at region setup, never at the start gun.
  for (let i = 0; i < 16; i++) flags.setColorAt(i, pool.colour);
  rival.ride(camel); rival.actor.setVisible(false); camel.setVisible(false); camel.ridden = true;
  G.scene.add(poles, flags); pools.set(G, pool);
  // After the player's controller, before the camel bodies: both racers use THIS tick.
  const system = G.loop.add({ update(dt) { if (pool.update && play(G)) pool.update(dt); } }, 31);
  L.own(() => {
    pool.update = null;
    const index = G.loop.systems.findIndex(s => s.sys === system); if (index >= 0) G.loop.systems.splice(index, 1);
    G.scene.remove(poles, flags); poles.dispose(); flags.dispose();
    pole.dispose(); cloth.dispose(); wood.dispose(); paint.dispose(); pools.delete(G);
  });
}

function showCourse(G, pool, checkpoint) {
  const { course, poles, flags, matrix, position, rotation, scale, colour } = pool;
  const current = checkpoint % course.gates.length;
  for (let i = 0; i < course.gates.length; i++) {
    const p = course.gates[i]; rotation.setFromAxisAngle(pool.up, p.yaw);
    for (let side = 0; side < 2; side++) {
      const sign = side ? 1 : -1, x = p.x + sign * p.nz * course.radius, z = p.z - sign * p.nx * course.radius;
      const y = G.world.terrain.heightAt(x, z), index = i * 2 + side;
      position.set(x, y + 1.4, z); matrix.compose(position, rotation, scale); poles.setMatrixAt(index, matrix);
      position.set(x + p.nz * .45, y + 2.36, z - p.nx * .45); matrix.compose(position, rotation, scale); flags.setMatrixAt(index, matrix);
      colour.setHex(i < current ? 0x56705a : i === current ? 0xc74832 : 0xe2cb9d); flags.setColorAt(index, colour);
    }
  }
  poles.count = flags.count = course.gates.length * 2;
  poles.instanceMatrix.needsUpdate = flags.instanceMatrix.needsUpdate = flags.instanceColor.needsUpdate = true;
}

function enterRace(G) {
  const run = runFor(G), pool = pools.get(G); if (!run || !pool) return;
  pool.course = makeRaceCourse(run.tier, run.seed); showCourse(G, pool, run.checkpoint);
  G.world.sky.setPreset('morning', { duration: 0 }); G.world.weather.setWind(250, .2);
  G.sys.firasa.setAllowed(false); G.ui.hud.show({ eye: false, water: false, strip: true });
}

async function saveRetry(G, d, action) {
  let ok = action(); if (ok) return ok;
  d.objective('w.camp.saveGoal', { at: G.actors.player.pos, mark: 'never', hints: [] });
  const h = G.sys.interact.add({ id: 'w_camp_race_save', at: G.actors.player.pos, radius: 6,
    mountedOk: true, label: 'w.camp.saveButton', onUse() { ok = action(); if (!ok) G.ui.hud.toast(G.t('w.saveFailed'), 3); } });
  d.own(h); await d.until(() => !!ok); h.remove(); return ok;
}

async function race(G, L, d) {
  const W = G.sys.world, run = runFor(G), pool = pools.get(G); if (!run || !pool) return;
  const course = pool.course, pl = G.actors.player, mount = G.actors.camels.get('rahila'), opponent = pool.camel;
  if (!mount) return;
  if (!run.race) {
    racePoint(course, 0, pool.sample, 1.7);
    run.race = { v: 1, phase: 'ready', countdown: 3, opponentDistance: 0, opponentCheckpoint: 0, opponentSpeed: 0,
      playerDistance: 0, lastX: pool.sample.x, lastZ: pool.sample.z,
      motion: { speed: 0, yaw: pool.sample.yaw, yawRate: 0, rideTier: 0, gallopT: 0 } };
  }
  const r = run.race, view = W.campView = { id: 'race', phase: 'mount', total: course.checkpoints, done: run.checkpoint,
    errors: run.errors, elapsed: run.elapsed, position: r.playerDistance >= r.opponentDistance ? 1 : 2,
    opponentDone: r.opponentCheckpoint, laps: course.laps };
  let brake = null;
  function holdRiders() {
    // Context input stays usable: scripted mode would hide the ready/retry verb.
    pl.setScripted(true); pl.setScripted(false);
    if (!brake) brake = pl.limit('camp-race-hold', { speed: 0, run: false });
    mount.setSpeed(0); opponent.setSpeed(0);
  }
  function releaseRiders() { if (brake) { brake.remove(); brake = null; } pl.restoreRide(r.motion); }
  d.onEnd(() => {
    pool.update = null; pool.poles.count = pool.flags.count = 0;
    opponent.setSpeed(0); opponent.setVisible(false); pool.rival.actor.setVisible(false);
    if (brake) brake.remove(); pl.setScripted(false); prompt(G, null);
    if (W.campView === view) delete W.campView;
    if (W.campDebug?.id === 'race') delete W.campDebug;
  });
  if (G.opts.test) W.campDebug = { id: 'race', run, course, opponent, rival: pool.rival, view };
  if (pl.mounted) await d.wrap(pl.dismount());
  mount.stop(); mount.place(r.lastX, r.lastZ, r.motion.yaw);
  await d.wrap(mount.pose('rise', { duration: .1 }));
  pl.teleport(r.lastX - Math.cos(r.motion.yaw) * 1.5, r.lastZ + Math.sin(r.motion.yaw) * 1.5, r.motion.yaw);
  G.actors.cam.yaw = r.motion.yaw; G.actors.cam.snap();
  racePoint(course, r.opponentDistance, pool.sample, -1.7);
  opponent.stop(); opponent.ridden = true; opponent.place(pool.sample.x, pool.sample.z, pool.sample.yaw); opponent.setSpeed(0);
  opponent.setVisible(true); pool.rival.actor.setVisible(true);
  await saveRetry(G, d, () => W.save('camp:race:stage'));
  d.objective('w.camp.race.mount', { at: mount.pos, mark: 'always', hints: [] });
  await use(G, d, { id: 'w_camp_race_mount', at: mount.root, label: 'w.camp.race.mountButton', radius: 3.5 });
  await d.wrap(pl.mount(mount));
  // The mount animation is preparation, never a head start for either racer.
  holdRiders(); mount.place(r.lastX, r.lastZ, r.motion.yaw); pl.teleport(r.lastX, r.lastZ, r.motion.yaw);
  view.phase = 'ready'; d.objective('w.camp.race.ready', { vars: { laps: course.laps }, mark: 'never', hints: [] });
  await use(G, d, { id: 'w_camp_race_ready', at: pl.pos, mountedOk: true, label: 'w.camp.race.readyButton', radius: 5 });
  if (r.phase !== 'countdown') r.countdown = 3;
  r.phase = view.phase = 'countdown';
  await saveRetry(G, d, () => W.save('camp:race:ready'));
  let shown = -1;
  await d.task(dt => {
    if (!play(G)) return;
    const n = Math.ceil(r.countdown);
    if (n !== shown) { shown = n; d.objective('w.camp.race.countdown', { vars: { n }, mark: 'never', hints: [] }); }
    r.countdown = Math.max(0, r.countdown - dt * (G.state.fastText ? 60 : 1));
    return r.countdown === 0 ? true : undefined;
  });
  r.phase = view.phase = 'running'; r.countdown = 0;
  await saveRetry(G, d, () => W.save('camp:race:go'));
  releaseRiders();
  let teaching = run.elapsed < 6;
  prompt(G, teaching ? 'w.camp.race.controls' : null); G.ui.hud.toast(G.t('w.camp.race.go'), 3);
  let event = null, outside = false, lead = view.position, lastPass = -10;
  const vars = { lap: 1, laps: course.laps, n: 1, total: course.gates.length, place: '' };
  function objective() {
    vars.lap = Math.min(course.laps, 1 + Math.floor(run.checkpoint / course.gates.length));
    vars.n = 1 + run.checkpoint % course.gates.length; vars.place = G.t('w.camp.race.' + (lead === 1 ? 'ahead' : 'behind'));
    d.objective('w.camp.race.goal', { vars, at: course.gates[run.checkpoint % course.gates.length], mark: 'always', hints: [] });
  }
  function freeze(reason) {
    event = reason; pool.update = null; holdRiders();
  }
  function tick(dt) {
    const before = r.opponentDistance, gate = course.gates[run.checkpoint % course.gates.length];
    const crossing = pl.mounted === mount ? raceCrossing(r.lastX, r.lastZ, pl.pos.x, pl.pos.z, gate, course.radius) : -1;
    if (Math.hypot(pl.pos.x - r.lastX, pl.pos.z - r.lastZ) > 12 * dt + .6) run.assisted = true;
    racePoint(course, before, pool.sample, -1.7);
    const T = G.world.terrain, p = pool.sample;
    const rise = Math.max(0, Math.min(1, T.heightAt(p.x + p.nx * 1.5, p.z + p.nz * 1.5) - T.heightAt(p.x, p.z)));
    advanceRaceOpponent(r, course.speed * (1 - .2 * rise) * (1 - .1 * T.softAt(p.x, p.z)), dt);
    const rivalFinish = r.opponentDistance >= course.total ? (course.total - before) / (r.opponentDistance - before) : -1;
    r.opponentDistance = Math.min(course.total, r.opponentDistance);
    r.opponentCheckpoint = Math.min(course.checkpoints, Math.floor(r.opponentDistance * course.gates.length / course.length + 1e-8));
    racePoint(course, r.opponentDistance, p, -1.7); opponent.place(p.x, p.z, p.yaw); opponent.setSpeed(r.opponentSpeed);
    if (crossing >= 0) run.checkpoint++;
    const winner = raceWinner(run.checkpoint === course.checkpoints ? crossing : -1, rivalFinish, run.elapsed + dt >= course.maxSeconds);
    run.elapsed += dt * (winner === 'player' ? crossing : winner === 'opponent' ? rivalFinish : 1);
    if (teaching && run.elapsed >= 6) { teaching = false; prompt(G, null); }
    raceProjection(course, run.checkpoint, pl.pos.x, pl.pos.z, pool.projection);
    r.playerDistance = pool.projection.distance; r.lastX = pl.pos.x; r.lastZ = pl.pos.z;
    if (!pl.captureRide(r.motion)) { r.motion.speed = r.motion.yawRate = r.motion.rideTier = r.motion.gallopT = 0; r.motion.yaw = pl.yaw; }
    const off = pool.projection.error > course.corridor;
    if (off && !outside && !winner) { run.errors++; G.ui.hud.toast(G.t('w.camp.race.offCourse'), 3); }
    const changed = off && !outside; outside = off;
    const gap = r.playerDistance - r.opponentDistance;
    if (Math.abs(gap) > 1.5 && (gap > 0 ? 1 : 2) !== lead) {
      lead = gap > 0 ? 1 : 2;
      if (run.elapsed - lastPass > 5) { lastPass = run.elapsed; G.ui.hud.toast(G.t('w.camp.race.' + (lead === 1 ? 'pass' : 'passed')), 3); }
      objective();
    }
    view.done = run.checkpoint; view.opponentDone = r.opponentCheckpoint; view.errors = run.errors; view.elapsed = run.elapsed; view.position = lead;
    if (winner) { freeze(winner); return; }
    if (crossing >= 0) { showCourse(G, pool, run.checkpoint); objective(); }
    if ((crossing >= 0 || changed) && !W.save('camp:race:checkpoint')) { view.phase = 'save'; freeze('save'); }
  }
  objective(); pool.update = tick;
  const remount = G.sys.interact.add({ id: 'w_camp_race_remount', at: mount.root, mountedOk: false, radius: 4,
    label: 'w.camp.race.mountButton', enabled: () => !pl.mounted, onUse() { d.spawn(async () => { await d.wrap(pl.mount(mount)); }); } });
  d.own(remount);
  for (;;) {
    await d.until(() => !!event);
    if (event !== 'save') break;
    await saveRetry(G, d, () => W.save('camp:race:checkpoint-retry'));
    event = null; view.phase = 'running'; releaseRiders(); objective(); pool.update = tick;
  }
  const won = event === 'player'; view.phase = 'result'; view.position = won ? 1 : 2;
  const detail = { id: 'race', attemptId: run.attemptId, elapsed: run.elapsed, errors: run.errors, damage: run.damage,
    checkpoint: run.checkpoint, assisted: run.assisted, completed: won, clean: won && !run.errors && !run.assisted,
    reason: won ? null : event };
  await saveRetry(G, d, () => W.finishCampActivity(detail));
  G.ui.hud.toast(G.t('w.camp.race.' + (won ? run.assisted ? 'practice' : 'won' : event === 'opponent' ? 'lost' : 'timeout')), 5);
  d.objectiveDone(); prompt(G, null);
  if (pl.mounted) await d.wrap(pl.dismount());
  await d.fade(true, .35);
}

export const raceActivityBeats = [{ id: 'w_camp_race', enter: enterRace, run: race }];
