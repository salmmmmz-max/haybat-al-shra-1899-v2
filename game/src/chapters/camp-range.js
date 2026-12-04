/** Camp marksmanship and star navigation use the shipped rifle and sky controls.
 * Only course geometry is new; it is allocated once at region setup and reused. */
import * as THREE from 'three';
import { createRifle } from '../systems/rifle.js';
import { makeShootingRange, makeStarRoute, rangeOutcome, starResume } from '../systems/camp-range-rules.js';
import { segmentDistance } from '../systems/camp-activity-rules.js';
import { prompt, use } from './kit.js';

export { default as RANGE_STRINGS } from '../content/camp-range.ar.js';
const pools = new WeakMap();
const play = G => G.state.mode === 'play' && !G.input.locked;
const runFor = (G, id) => {
  const run = G.sys.world.progress.camp?.active;
  return run?.id === id && !run.deferred ? run : null;
};
const yawTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function setupRangeActivities(G, L) {
  const disc = new THREE.CircleGeometry(1, 24), pole = new THREE.CylinderGeometry(.055, .075, 1.7, 5);
  const stone = new THREE.IcosahedronGeometry(1, 0);
  const paint = G.shade.patch(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  const rock = G.shade.patch(new THREE.MeshLambertMaterial({ color: 0xb6aa91 }));
  // A backing and its painted face share one disc batch, with independent colour and depth.
  const boards = new THREE.InstancedMesh(disc, paint, 10);
  const poles = new THREE.InstancedMesh(pole, paint, 5), cairn = new THREE.InstancedMesh(stone, rock, 4);
  boards.name = 'campRangeBoards'; poles.name = 'campRangePoles'; cairn.name = 'campStarCairn';
  const pool = { boards, poles, cairn, matrix: new THREE.Matrix4(), position: new THREE.Vector3(),
    rotation: new THREE.Quaternion(), scale: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), colour: new THREE.Color() };
  // Allocate the instance-colour attribute during setup, not on the first shot.
  boards.setColorAt(0, pool.colour);
  const wood = pool.colour.setHex(0xa47b4e);
  for (let i = 0; i < poles.count; i++) poles.setColorAt(i, wood);
  for (const mesh of [boards, poles, cairn]) { mesh.count = 0; mesh.frustumCulled = false; G.scene.add(mesh); }
  pools.set(G, pool);
  G.sys.combat.installRifle(createRifle);
  L.own(() => {
    G.scene.remove(boards, poles, cairn);
    boards.dispose(); poles.dispose(); cairn.dispose();
    disc.dispose(); pole.dispose(); stone.dispose(); paint.dispose(); rock.dispose(); pools.delete(G);
  });
}

function hide(G) {
  const p = pools.get(G); if (p) p.boards.count = p.poles.count = p.cairn.count = 0;
}

function showTargets(G, rules, checkpoint) {
  const p = pools.get(G); if (!p) return;
  const { matrix, position, rotation, scale, up, colour } = p;
  for (let i = 0; i < rules.targets.length; i++) {
    const t = rules.targets[i], y = G.world.terrain.heightAt(t.x, t.z); t.y = y + t.height;
    rotation.setFromAxisAngle(up, yawTo(t, rules.start));
    position.set(t.x, t.y, t.z); scale.set(rules.radius, rules.radius, 1);
    matrix.compose(position, rotation, scale); p.boards.setMatrixAt(i * 2, matrix);
    p.boards.setColorAt(i * 2, colour.setHex(0xa47b4e));
    // The painted circle sits just in front of the wood, towards the firing line.
    position.x += Math.sin(yawTo(t, rules.start)) * .012;
    position.z += Math.cos(yawTo(t, rules.start)) * .012;
    scale.set(rules.radius * .72, rules.radius * .72, 1);
    matrix.compose(position, rotation, scale); p.boards.setMatrixAt(i * 2 + 1, matrix);
    colour.setHex(i < checkpoint ? 0x5f795e : i === checkpoint ? 0xc34128 : 0xd9c8a1); p.boards.setColorAt(i * 2 + 1, colour);
    position.set(t.x, y + .85, t.z); scale.set(1, 1, 1);
    matrix.compose(position, rotation, scale); p.poles.setMatrixAt(i, matrix);
  }
  p.poles.count = rules.targets.length;
  p.boards.count = p.poles.count * 2;
  p.boards.instanceMatrix.needsUpdate = p.poles.instanceMatrix.needsUpdate = true;
  p.boards.instanceColor.needsUpdate = true;
}

function showCairn(G, at) {
  const p = pools.get(G); if (!p) return;
  const { matrix, position, rotation, scale } = p;
  const y = G.world.terrain.heightAt(at.x, at.z);
  for (let i = 0; i < 4; i++) {
    position.set(at.x + (i < 2 ? (i ? .19 : -.19) : 0), y + .23 + (i > 1 ? (i - 1) * .30 : 0), at.z + (i === 1 ? .1 : 0));
    rotation.setFromAxisAngle(p.up, i * 1.2); scale.set(.43 - i * .05, .24, .34 - i * .035);
    matrix.compose(position, rotation, scale); p.cairn.setMatrixAt(i, matrix);
  }
  p.cairn.count = 4; p.cairn.visible = false; p.cairn.instanceMatrix.needsUpdate = true;
}

/** Failed storage blocks progression with the normal context button. */
async function saveRetry(G, d, action, key = 'w.camp.checkpointGoal') {
  let value = action(); if (value) return value;
  const view = G.sys.world.campView, phase = view?.phase;
  if (view) view.phase = 'save';
  d.objective(key, { at: G.actors.player.pos, mark: 'never', hints: [] });
  const h = G.sys.interact.add({ id: 'w_camp_range_save', at: G.actors.player.pos, radius: 5,
    label: 'w.camp.saveButton', onUse() { value = action(); if (!value) G.ui.hud.toast(G.t('w.saveFailed'), 3); } });
  await d.until(() => !!value); h.remove();
  if (view) view.phase = phase;
  return value;
}

async function checkpoint(G, d, run, next) {
  run.checkpoint = next;
  await saveRetry(G, d, () => G.sys.world.save('camp:' + run.id + ':checkpoint'));
}

async function finish(G, d, run, rules) {
  const result = { id: run.id, attemptId: run.attemptId, elapsed: run.elapsed,
    errors: run.errors, damage: run.damage, assisted: run.assisted, checkpoint: run.checkpoint, ...rangeOutcome(run.id, run, rules) };
  const receipt = await saveRetry(G, d, () => G.sys.world.finishCampActivity(result), 'w.camp.saveGoal');
  prompt(G, null); d.objectiveDone(); await d.fade(true, .35); return receipt;
}

function viewFor(G, d, run, rules, total) {
  const view = { id: run.id, phase: 'ready', total, done: run.checkpoint, errors: run.errors,
    elapsed: run.elapsed, cleanTime: rules.cleanTime, maxErrors: rules.maxErrors || 0, star: null,
    clean: !run.errors && !run.damage && !run.assisted && run.elapsed <= rules.cleanTime };
  G.sys.world.campView = view;
  if (G.opts.test) G.sys.world.campDebug = { id: run.id, rules, run, view };
  d.onEnd(() => { if (G.sys.world.campView === view) delete G.sys.world.campView; if (G.opts.test) delete G.sys.world.campDebug; });
  return view;
}

function restoreCamera(G) {
  const cam = G.actors.cam;
  cam.skyMode(false); cam.magnet(null, 0); cam.softLock(null); cam.setFov(null, .15); cam.setDistance(null); cam.follow();
  G.actors.player.actor?.setVisible(true);
  G.world.sky.stars.highlight(null, 0);
}

function enterShoot(G) {
  if (!runFor(G, 'shoot')) return;
  G.world.sky.setPreset('morning', { duration: 0 }); G.world.weather.setWind(250, .12);
  G.sys.firasa.setAllowed(false); G.ui.hud.show({ eye: false, water: false, strip: true });
  G.scope.onEnd(() => hide(G));
}

async function shoot(G, L, d) {
  const W = G.sys.world, run = runFor(G, 'shoot'); if (!run) return;
  const rules = makeShootingRange(run.tier, run.seed), pl = G.actors.player, cam = G.actors.cam;
  // Region 1 does not otherwise need the matchlock. Load only its existing model
  // and existing event cues, not the combat chapter's other characters.
  const sounds = new Set(['amb_wick']);
  for (const cue of ['gun.fire', 'reload.step']) for (const layer of G.assets.manifest.sounds?.[cue]?.L || []) for (const id of layer.ids) sounds.add(id);
  await d.wrap(Promise.all([G.assets.loadModel('rifle'), ...Array.from(sounds, id => G.assets.loadAudio(id))]));
  if (pl.mounted) await d.wrap(pl.dismount());
  const previousItem = pl.item, target = rules.targets[Math.min(run.checkpoint, rules.targets.length - 1)];
  pl.teleport(rules.start.x, rules.start.z, yawTo(rules.start, target)); pl.setScripted(false);
  cam.yaw = pl.yaw; cam.pitch = .12; cam.snap();
  d.own(pl.fence(rules.start.x, rules.start.z, 3.2));
  const host = G.actors.npcs.get('misfer');
  if (host) { host.stop(); host.place(rules.start.x - 2, rules.start.z + 2, pl.yaw); host.play('idle'); }
  showTargets(G, rules, run.checkpoint);
  const view = viewFor(G, d, run, rules, rules.targets.length);
  d.onEnd(() => { hide(G); prompt(G, null); pl.combat = null; pl.equip(previousItem); restoreCamera(G); });
  d.objective('w.camp.shoot.readyGoal', { at: rules.start, mark: 'never', hints: [] });
  prompt(G, 'w.camp.shoot.readyControls');
  if (!run.elapsed) d.bark('w.camp.shoot.start', 6);
  G.ui.hud.toast(G.t('w.camp.shoot.cleanGoal', { time: rules.cleanTime, limit: rules.maxErrors }), 7);
  await d.wrap(use(G, d, { id: 'w_camp_shoot_ready', at: pl.pos, label: 'w.camp.shoot.readyButton', radius: 4 }));
  G.ui.hud.reset(); // The explanation belongs to the untimed ready phase.
  // A saved shot is final, but skipping its unfinished reload is assistance. A
  // refresh/defer must never turn the shorter resumed clock into clean mastery.
  const resumedReload = !!run.reloading;
  if (resumedReload) {
    run.assisted = true; run.reloading = false;
    await saveRetry(G, d, () => W.save('camp:shoot:resume-reload'));
    G.ui.hud.toast(G.t('w.camp.shoot.resumedReload'), 5);
  }
  run.assisted ||= G.sys.combat.difficulty === 'story' || G.state.fastText;
  if (run.assisted && !resumedReload) G.ui.hud.toast(G.t('w.camp.shoot.assisted'), 4);
  let clockOn = false, shooting = false, saved = true, fired = false, timeShown = run.elapsed > rules.cleanTime;
  const timer = d.spawn(c => c.task(dt => {
    if (clockOn && play(G)) run.elapsed += dt;
    view.elapsed = run.elapsed; view.errors = run.errors; view.done = run.checkpoint;
    view.clean = !run.errors && !run.assisted && run.elapsed <= rules.cleanTime;
    if (clockOn && !timeShown && run.elapsed > rules.cleanTime) { timeShown = true; G.ui.hud.toast(G.t('w.camp.range.timePassed'), 4); }
  }));
  const off = G.events.on('rifle:fire', e => {
    if (!shooting || fired) return;
    fired = true;
    run.reloading = true;
    if (e.hit) run.checkpoint++; else run.errors++;
    saved = W.save('camp:shoot:shot');
    showTargets(G, rules, run.checkpoint);
    G.ui.hud.toast(G.t(e.hit ? 'w.camp.shoot.hit' : 'w.camp.shoot.miss',
      { n: e.hit ? run.checkpoint : run.errors, total: rules.targets.length, limit: rules.maxErrors }), 3);
  });
  d.onEnd(off);
  while (run.checkpoint < rules.targets.length && run.errors < rules.maxErrors) {
    const t = rules.targets[run.checkpoint];
    d.objective('w.camp.shoot.goal', { vars: { n: run.checkpoint + 1, total: rules.targets.length }, at: t, mark: 'never', hints: [] });
    view.phase = 'aim'; clockOn = true; shooting = true; fired = false;
    // Radians avoid the rifle API's degree/radian threshold. The hit cone fits the wooden disc.
    await d.wrap(G.sys.combat.rifle({ target: t, tolerance: Math.atan2(rules.radius, distance(pl.pos, t)), steady: rules.steady }));
    shooting = false; clockOn = false;
    if (!saved) await saveRetry(G, d, () => W.save('camp:shoot:shot-retry'));
    if (!fired) { run.errors++; await saveRetry(G, d, () => W.save('camp:shoot:interrupted')); }
    // The rifle's own reload owns the actor until it releases the combat hook.
    clockOn = true;
    await d.until(() => !pl.combat && G.sys.combat.rifleReady);
    clockOn = false;
    run.reloading = false;
    await saveRetry(G, d, () => W.save('camp:shoot:reloaded'));
  }
  timer.cancel(); off();
  if (run.errors >= rules.maxErrors) d.bark('w.camp.shoot.failed', 4);
  await finish(G, d, run, rules);
}

function enterStars(G) {
  const run = runFor(G, 'stars'); if (!run) return;
  const route = makeStarRoute(run.tier, run.seed);
  G.world.sky.setPreset('night', { duration: 0 }); G.world.sky.stars.setLST(route.lst, { duration: 0 });
  G.world.weather.setWind(250, .1); G.world.weather.setDust(.04, { duration: 0 });
  G.sys.firasa.setAllowed(true); G.ui.hud.show({ eye: true, water: false, strip: true });
  G.scope.onEnd(() => { hide(G); G.sys.firasa.setAllowed(false); restoreCamera(G); });
}

async function stars(G, L, d) {
  const W = G.sys.world, run = runFor(G, 'stars'); if (!run) return;
  const route = makeStarRoute(run.tier, run.seed), pl = G.actors.player, cam = G.actors.cam, sky = G.world.sky.stars;
  if (pl.mounted) await d.wrap(pl.dismount());
  const resume = starResume(route, run.checkpoint), first = route.legs[resume.leg];
  pl.teleport(resume.at.x, resume.at.z, yawTo(first.from, first.to)); pl.setScripted(false);
  cam.yaw = pl.yaw + .55; cam.pitch = .16; cam.snap();
  d.own(pl.limit('camp-star-walk', { run: false }));
  // The explanation is untimed. Keep its safe starting point until ready so
  // pre-walking the course cannot bypass navigation or shorten a clean result.
  const readyStill = pl.limit('camp-star-ready', { speed: 0 }); d.own(readyStill);
  const view = viewFor(G, d, run, route, route.legs.length * 2);
  d.onEnd(() => { hide(G); prompt(G, null); restoreCamera(G); });
  d.objective('w.camp.stars.readyGoal', { at: pl.pos, mark: 'never', hints: [] });
  prompt(G, 'w.camp.stars.readyControls');
  if (!run.elapsed) d.bark('w.camp.stars.start', 7);
  G.ui.hud.toast(G.t('w.camp.stars.cleanGoal', { time: route.cleanTime }), 6);
  await d.wrap(use(G, d, { id: 'w_camp_stars_ready', at: pl.pos, label: 'w.camp.stars.readyButton', radius: 4 }));
  readyStill.remove();
  G.ui.hud.reset();
  run.assisted ||= !!G.state.fastText;
  let clockOn = false, pendingSave = false, timeShown = run.elapsed > route.cleanTime;
  const timer = d.spawn(c => c.task(dt => {
    if (clockOn && play(G)) run.elapsed += dt;
    view.elapsed = run.elapsed; view.errors = run.errors; view.done = run.checkpoint;
    view.clean = !run.errors && !run.assisted && run.elapsed <= route.cleanTime;
    if (clockOn && !timeShown && run.elapsed > route.cleanTime) { timeShown = true; G.ui.hud.toast(G.t('w.camp.range.timePassed'), 4); }
  }));
  function mistake(key) { run.errors++; pendingSave = !W.save('camp:stars:mistake'); G.ui.hud.toast(G.t(key), 4); }
  while (run.checkpoint < route.legs.length * 2) {
    const index = Math.floor(run.checkpoint / 2), leg = route.legs[index]; view.star = leg.star;
    if (run.checkpoint % 2 === 0) {
      G.ui.hud.reset();
      view.phase = 'find';
      d.objective('w.camp.stars.find.' + leg.star, { mark: 'never', hints: [] });
      prompt(G, 'w.camp.stars.findControls');
      const still = pl.limit('camp-star-reading', { speed: 0 });
      pl.actor?.setVisible(false);
      const draw = d.spawn(c => c.task(() => {
        if (leg.star === 'polaris' && run.tier === 1 && G.sys.firasa.active) sky.highlight('pointer', .65);
      }));
      clockOn = true;
      try {
        await d.wrap(G.sys.stars.find({ star: leg.star, seconds: route.dwell, tolerance: route.tolerance,
          magnet: run.tier === 2 ? 8 : 12, decoys: [{ star: leg.star === 'polaris' ? 'kochab' : 'sirius', onGaze: () => mistake('w.camp.stars.decoy') }] }));
      } finally { still.remove(); draw.cancel(); pl.actor?.setVisible(true); }
      clockOn = false; await checkpoint(G, d, run, run.checkpoint + 1); pendingSave = false;
    }
    // Replace the reading guidance at once, including a still-visible intro bark.
    // The current objective and one movement prompt carry the next instruction.
    G.ui.hud.reset();
    view.phase = 'walk'; showCairn(G, leg.to);
    d.objective('w.camp.stars.walk', { vars: { star: G.t('w.camp.stars.' + leg.star), n: index + 1, total: route.legs.length }, mark: 'never', hints: [] });
    prompt(G, 'w.camp.stars.walkControls');
    let outside = false, peeking = false, peekPitch = -.35;
    cam.skyMode(false); cam.pitch = .16; sky.highlight(null, 0); clockOn = true;
    for (;;) {
      const reached = await d.task(() => {
        if (!play(G)) return;
        const eye = G.sys.firasa.active;
        if (eye !== peeking) {
          if (eye) cam.pitch = peekPitch; else { peekPitch = cam.pitch; cam.pitch = .16; }
          peeking = eye; cam.skyMode(eye); pl.actor?.setVisible(!eye); sky.highlight(leg.star, eye ? .5 : 0);
        }
        const off = segmentDistance(pl.pos, leg.from, leg.to) > route.corridor;
        if (off && !outside) { outside = true; mistake('w.camp.stars.offCourse'); } else if (!off) outside = false;
        const remaining = distance(pl.pos, leg.to), pool = pools.get(G);
        if (pool) pool.cairn.visible = remaining < 19;
        if (pendingSave) return false;
        return remaining <= route.radius ? true : undefined;
      });
      if (reached) break;
      clockOn = false; await saveRetry(G, d, () => W.save('camp:stars:mistake-retry')); pendingSave = false; clockOn = true;
      d.objective('w.camp.stars.walk', { vars: { star: G.t('w.camp.stars.' + leg.star), n: index + 1, total: route.legs.length }, mark: 'never', hints: [] });
    }
    clockOn = false; cam.skyMode(false); pl.actor?.setVisible(true); sky.highlight(null, 0); cam.pitch = .16;
    await checkpoint(G, d, run, run.checkpoint + 1);
    G.ui.hud.toast(G.t('w.camp.stars.arrived', { n: index + 1, total: route.legs.length }), 3);
  }
  timer.cancel(); await finish(G, d, run, route);
}

export const rangeActivityBeats = [
  { id: 'w_camp_shoot', enter: enterShoot, run: shoot },
  { id: 'w_camp_stars', enter: enterStars, run: stars },
];
