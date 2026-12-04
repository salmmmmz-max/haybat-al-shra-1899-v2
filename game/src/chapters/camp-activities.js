/** Ride and defend with the normal controls. Checkpoints, counters and rewards belong
 * to world mode; no activity writes the story save or advances a day. */
import * as THREE from 'three';
import { makeRideCourse, segmentDistance, guardRules } from '../systems/camp-activity-rules.js';
import { prompt, use } from './kit.js';

export { default as CAMP_STRINGS } from '../content/camp-activities.ar.js';
const pools = new WeakMap();
const CAMEL = 'rahila';
const MAX_GATES = 7;
const yawTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const near = (a, b, radius) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 <= radius * radius;
const play = G => G.state.mode === 'play' && !G.input.locked;
const runFor = (G, id) => {
  const run = G.sys.world.progress.camp?.active;
  return run?.id === id && !run.deferred ? run : null;
};

/** Two instanced batches, allocated at level setup and reused for both courses. */
export function setupCampActivities(G, L) {
  const poleGeometry = new THREE.CylinderGeometry(0.055, 0.075, 2.8, 5);
  const flagGeometry = new THREE.PlaneGeometry(1.0, 0.66);
  const poleMaterial = new THREE.MeshLambertMaterial({ color: 0x6e4d32 });
  const flagMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  G.shade.patch(poleMaterial); G.shade.patch(flagMaterial);
  const poles = new THREE.InstancedMesh(poleGeometry, poleMaterial, MAX_GATES * 2);
  const flags = new THREE.InstancedMesh(flagGeometry, flagMaterial, MAX_GATES * 2);
  poles.name = 'campRidePoles'; flags.name = 'campRideFlags';
  poles.count = flags.count = 0;
  // These seven positions change with the saved route. The camera stays in this small region.
  poles.frustumCulled = flags.frustumCulled = false;
  G.scene.add(poles, flags);
  const pool = { poles, flags, matrix: new THREE.Matrix4(), position: new THREE.Vector3(),
    rotation: new THREE.Quaternion(), scale: new THREE.Vector3(1, 1, 1), colour: new THREE.Color(), course: null };
  // Prewarm the same coloured flag program that the riding course draws.
  flags.setColorAt(0, pool.colour);
  pools.set(G, pool);
  L.own(() => {
    G.scene.remove(poles, flags);
    poles.dispose(); flags.dispose();
    poleGeometry.dispose(); flagGeometry.dispose(); poleMaterial.dispose(); flagMaterial.dispose();
    pools.delete(G);
  });
}

function showCourse(G, course, checkpoint) {
  const pool = pools.get(G);
  if (!pool) return;
  pool.course = course;
  const { poles, flags, matrix, position, rotation, scale, colour } = pool;
  const up = new THREE.Vector3(0, 1, 0);
  let previous = course.start;
  for (let i = 0; i < course.gates.length; i++) {
    const point = course.gates[i], heading = yawTo(previous, point);
    const dx = Math.cos(heading) * course.radius, dz = -Math.sin(heading) * course.radius;
    for (let side = 0; side < 2; side++) {
      const sign = side ? 1 : -1, x = point.x + sign * dx, z = point.z + sign * dz;
      const y = G.world.terrain.heightAt(x, z), index = i * 2 + side;
      rotation.setFromAxisAngle(up, heading);
      position.set(x, y + 1.4, z); matrix.compose(position, rotation, scale); poles.setMatrixAt(index, matrix);
      position.set(x + Math.cos(heading) * 0.45, y + 2.36, z - Math.sin(heading) * 0.45);
      matrix.compose(position, rotation, scale); flags.setMatrixAt(index, matrix);
      colour.setHex(i < checkpoint ? 0x56705a : i === checkpoint ? 0xc74832 : 0xe2cb9d);
      flags.setColorAt(index, colour);
    }
    previous = point;
  }
  poles.count = flags.count = course.gates.length * 2;
  poles.instanceMatrix.needsUpdate = flags.instanceMatrix.needsUpdate = true;
  flags.instanceColor.needsUpdate = true;
}

function hideCourse(G) {
  const pool = pools.get(G);
  if (pool) { pool.poles.count = pool.flags.count = 0; pool.course = null; }
}

/** A failed write never removes the active run. Ordinary context input retries it. */
async function retrySave(G, d, action, key = 'w.camp.saveGoal') {
  let value = action();
  if (value) return value;
  d.objective(key, { at: G.actors.player.pos, mark: 'never', hints: [] });
  const handle = G.sys.interact.add({ id: 'w_camp_save', at: G.actors.player.pos,
    radius: 5, mountedOk: true, label: 'w.camp.saveButton', onUse() {
      value = action();
      if (!value) G.ui.hud.toast(G.t('w.saveFailed'), 3);
    } });
  await d.until(() => !!value);
  handle.remove();
  return value;
}

async function checkpoint(G, d, run, next) {
  const previous = run.checkpoint;
  return retrySave(G, d, () => {
    run.checkpoint = next;
    if (G.sys.world.save('camp:' + run.id + ':checkpoint')) return true;
    run.checkpoint = previous;
    return false;
  }, 'w.camp.checkpointGoal');
}

async function finish(G, d, run, result) {
  const pl = G.actors.player;
  if (pl.mounted) await d.wrap(pl.dismount());
  const detail = { id: run.id, attemptId: run.attemptId, elapsed: run.elapsed,
    errors: run.errors, damage: run.damage, assisted: run.assisted, checkpoint: run.checkpoint, ...result };
  const receipt = await retrySave(G, d, () => G.sys.world.finishCampActivity(detail));
  d.objectiveDone(); prompt(G, null);
  await d.fade(true, 0.35);
  return receipt;
}

function activityDebug(G, d, value) {
  if (!G.opts.test) return;
  G.sys.world.campDebug = value;
  d.onEnd(() => { delete G.sys.world.campDebug; });
}

function enterRide(G) {
  const run = runFor(G, 'ride');
  if (!run) return;
  const course = makeRideCourse(run.tier, run.seed);
  showCourse(G, course, run.checkpoint);
  G.scope.onEnd(() => hideCourse(G));
  G.world.sky.setPreset('morning', { duration: 0 });
  G.world.weather.setWind(250, 0.2);
  G.sys.firasa.setAllowed(false);
  G.ui.hud.show({ eye: false, water: false, strip: true });
}

async function ride(G, L, d) {
  const W = G.sys.world, run = runFor(G, 'ride');
  if (!run) return;
  const course = pools.get(G)?.course || makeRideCourse(run.tier, run.seed);
  const pl = G.actors.player, camel = G.actors.camels.get(CAMEL);
  if (!camel) throw new Error('The camp riding camel is missing');
  if (pl.mounted) await d.wrap(pl.dismount());
  // Resume beside the last completed gate. Mounting remains a deliberate player action.
  const at = run.checkpoint ? course.gates[run.checkpoint - 1] : course.start;
  const target = course.gates[run.checkpoint] || course.start, yaw = yawTo(at, target);
  camel.stop(); camel.place(at.x, at.z, yaw);
  await d.wrap(camel.pose('rise', { duration: 0.15 }));
  pl.teleport(at.x + Math.cos(yaw) * 1.5, at.z - Math.sin(yaw) * 1.5, yaw);
  G.actors.cam.yaw = yaw; G.actors.cam.snap();
  d.objective('w.camp.ride.mount', { at: camel.pos, mark: 'always', hints: [] });
  await use(G, d, { id: 'w_camp_mount', at: camel.root, label: 'w.camp.ride.mountButton', radius: 3.5 });
  await d.wrap(pl.mount(camel));
  if (run.elapsed === 0) d.bark('w.camp.ride.start', 5);
  G.ui.hud.toast(G.t('w.camp.ride.cleanGoal', { time: course.cleanTime }), 5);
  prompt(G, 'w.camp.ride.controls');
  d.onEnd(() => prompt(G, null));
  activityDebug(G, d, { id: 'ride', course, run });
  let clockOn = true, outside = false, timeNotified = run.elapsed > course.cleanTime;
  const timer = d.spawn(c => c.task(dt => {
    if (!clockOn || !play(G)) return;
    run.elapsed += dt;
    if (!timeNotified && run.elapsed > course.cleanTime) {
      timeNotified = true; G.ui.hud.toast(G.t('w.camp.ride.timePassed'), 4);
    }
  }));
  while (run.checkpoint < course.gates.length) {
    const n = run.checkpoint, gate = course.gates[n], previous = n ? course.gates[n - 1] : course.start;
    d.objective('w.camp.ride.gate', { vars: { n: n + 1, total: course.gates.length }, at: gate, mark: 'always', hints: [] });
    const lostMount = G.sys.interact.add({ id: 'w_camp_remount', at: camel.root,
      label: 'w.camp.ride.mountButton', radius: 3.5, enabled: false,
      onUse: () => { pl.mount(camel).catch(() => {}); } });
    await d.task(() => {
      if (!play(G)) return;
      lostMount.setEnabled(!pl.mounted);
      if (pl.mounted !== camel) return;
      const off = segmentDistance(pl.pos, previous, gate) > course.corridor;
      if (off && !outside) {
        run.errors++; outside = true;
        W.save('camp:ride:off-course');
        G.ui.hud.toast(G.t('w.camp.ride.offCourse'), 4);
      } else if (!off) outside = false;
      return near(pl.pos, gate, Math.max(2.5, course.radius - 0.2)) ? true : undefined;
    });
    lostMount.remove();
    clockOn = false;
    await checkpoint(G, d, run, n + 1);
    showCourse(G, course, run.checkpoint);
    G.events.emit('world:milestone', { id: 'rideGate' });
    G.ui.hud.toast(G.t('w.camp.ride.next', { n: run.checkpoint, total: course.gates.length }), 1.8);
    outside = false; clockOn = true;
  }
  clockOn = false; timer.cancel();
  await finish(G, d, run, { completed: true, clean: run.elapsed <= course.cleanTime && run.errors === 0 });
}

function enterGuard(G) {
  if (!runFor(G, 'guard')) return;
  G.world.sky.setPreset('dusk', { duration: 0 });
  G.world.weather.setWind(250, 0.18);
  G.sys.firasa.setAllowed(true);
  G.ui.hud.show({ eye: true, water: false, strip: true });
  G.scope.onEnd(() => G.sys.firasa.setAllowed(false));
}

async function guard(G, L, d) {
  const W = G.sys.world, run = runFor(G, 'guard');
  if (!run) return;
  const rules = guardRules(run.tier), pl = G.actors.player, wolves = G.actors.wolves;
  if (pl.mounted) await d.wrap(pl.dismount());
  const pen = L.poi('pen'), centre = { x: pen.x - 6, z: pen.z + 20 };
  pl.teleport(centre.x, centre.z, 0); G.actors.cam.yaw = 0; G.actors.cam.snap();
  pl.equip('staff');
  d.own(pl.fence(centre.x, centre.z, 11));
  const aim = { x: centre.x, y: G.world.terrain.heightAt(centre.x, centre.z) + 0.8, z: centre.z + 5 };
  G.actors.cam.softLock(aim);
  d.onEnd(() => { G.actors.cam.softLock(null); pl.equip(null); prompt(G, null); });
  if (run.elapsed === 0) d.bark('w.camp.guard.start', 3.2);
  activityDebug(G, d, { id: 'guard', rules, centre, run });
  // Read the stance and controls before a live threat starts, including after a resume.
  // This is the normal context action; neither the activity clock nor a wolf runs yet.
  d.objective('w.camp.guard.readyGoal', { at: centre, mark: 'never', hints: [] });
  prompt(G, 'w.camp.guard.readyControls');
  await d.wrap(use(G, d, { id: 'w_camp_guard_ready', at: pl.pos, label: 'w.camp.guard.readyButton', radius: 3 }));
  prompt(G, 'w.camp.guard.controls');
  let clockOn = false;
  let masteryLost = run.errors > 0 || run.damage > 0 || run.assisted;
  function noteMasteryLoss(announce = false) {
    if (masteryLost) return;
    masteryLost = true;
    if (announce) G.ui.hud.toast(G.t('w.camp.guard.cleanLost'), 3.6);
  }
  const timer = d.spawn(c => c.task(dt => {
    if (clockOn && play(G)) run.elapsed += dt;
    const threat = wolves.next;
    if (threat) { aim.x = threat.x; aim.y = G.world.terrain.heightAt(threat.x, threat.z) + 0.7; aim.z = threat.z; }
  }));
  const offWhiff = G.events.on('wolf:whiff', e => {
    if (!clockOn) return;
    run.errors++;
    W.save('camp:guard:whiff');
    noteMasteryLoss();
    G.ui.hud.toast(G.t(e?.feint ? 'w.camp.guard.feint' : 'w.camp.guard.early'), 2.3);
  });
  const offGrapple = G.events.on('wolf:grapple', () => {
    if (!clockOn) return;
    // Escaping with the kick keeps the attempt alive, but a missed defence is not mastery.
    run.errors++;
    W.save('camp:guard:grapple');
    noteMasteryLoss(true);
  });
  const offBite = G.events.on('wolf:bite', () => {
    if (!clockOn) return;
    run.damage++;
    W.save('camp:guard:bite');
    noteMasteryLoss();
    G.ui.hud.toast(G.t('w.camp.guard.bite', { n: run.damage, limit: rules.maxBites }), 2.5);
  });
  const offHit = G.events.on('wolf:repelled', e => {
    if (clockOn && e?.responsive && !e.kick) prompt(G, null);
  });
  d.onEnd(offWhiff); d.onEnd(offGrapple); d.onEnd(offBite); d.onEnd(offHit);
  while (run.checkpoint < rules.rounds) {
    if (run.damage >= rules.maxBites || run.elapsed >= rules.maxSeconds) break;
    const n = run.checkpoint;
    d.objective('w.camp.guard.goal', { vars: { n, total: rules.rounds }, at: centre, mark: 'never', hints: [] });
    if (n > 0) d.bark('w.camp.guard.second', 3.4);
    // A second wolf approaches from the other side. Only one full wolf is active.
    const angle = n % 2 ? -0.85 : 0.6;
    const spawn = { x: centre.x + Math.sin(angle) * 7.5, z: centre.z + Math.cos(angle) * 7.5 };
    clockOn = true;
    const result = await d.wrap(wolves.duel({ wolf: spawn, swings: rules.swings, responsive: true,
      feints: rules.feints, tele: rules.tele, grapple: 'kick',
      maxBites: Math.max(0, rules.maxBites - run.damage), maxSeconds: Math.max(0, rules.maxSeconds - run.elapsed) }));
    clockOn = false;
    if (result.result !== 'driven') break;
    await checkpoint(G, d, run, n + 1);
    if (run.checkpoint < rules.rounds) await d.wait(G.state.fastText ? 0.05 : 1.3);
  }
  clockOn = false; timer.cancel(); offWhiff(); offGrapple(); offBite(); offHit();
  const completed = run.checkpoint === rules.rounds;
  if (!completed) d.bark('w.camp.guard.help', 4);
  await finish(G, d, run, { completed, clean: completed && run.damage === 0 && run.errors === 0,
    reason: completed ? undefined : run.damage >= rules.maxBites ? 'bites' : 'timeout' });
}

export const campActivityBeats = [
  { id: 'w_camp_ride', enter: enterRide, run: ride },
  { id: 'w_camp_guard', enter: enterGuard, run: guard },
];
