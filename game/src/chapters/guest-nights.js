/** Camp nights and the departure scene use the same world save and existing cast.
 * The water choice is saved first; the night is counted only after this scene ends. */
import * as THREE from 'three';
import { at, cast, hud, yawTo } from './kit.js';
import { guestStatus } from '../systems/guest-nights.js';
import { COUNCIL_SEAT } from './camp-rewards.js';
export { default as GUEST_NIGHT_STRINGS } from '../content/guest-nights.ar.js';

const props = new WeakMap();
const floor = (G, p) => G.world.terrain.heightAt(p.x, p.z);
const duration = (G, seconds) => G.state.fastText ? 0.05 : seconds;

/** Geometry is prepared at level load and reused; no new asset or paid generation. */
export function setupGuestNights(G, L) {
  const bucket = G.world.props.make('bucket');
  const discGeometry = new THREE.CircleGeometry(0.096, 12).rotateX(-Math.PI / 2);
  const surfaceMaterial = G.shade.patch(new THREE.MeshLambertMaterial({ color: 0x918b68 }));
  const surface = new THREE.Mesh(discGeometry, surfaceMaterial);
  surface.position.y = -0.078; bucket.add(surface);
  const ropeGeometry = new THREE.CylinderGeometry(0.012, 0.012, 1, 5);
  const ropeMaterial = G.shade.patch(new THREE.MeshLambertMaterial({ color: 0xa08660 }));
  const rope = new THREE.Mesh(ropeGeometry, ropeMaterial);
  const gripRope = new THREE.Mesh(ropeGeometry, ropeMaterial);
  bucket.visible = rope.visible = gripRope.visible = false;
  G.scene.add(bucket, rope, gripRope);
  props.set(G, { bucket, surface, rope, gripRope, hand: new THREE.Vector3(), otherHand: new THREE.Vector3(),
    pulley: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) });
  L.own(() => {
    bucket.removeFromParent(); rope.removeFromParent(); gripRope.removeFromParent();
    discGeometry.dispose(); surfaceMaterial.dispose(); ropeGeometry.dispose(); ropeMaterial.dispose(); props.delete(G);
  });
}

function person(G, id, p, face, clip = 'sit') {
  const n = cast(G, id, id, p, yawTo(p, face), { clip });
  n.actor.setVisible(true); n.lookAtPlayer(false);
  return n;
}

function evening(G, L, d) {
  const pl = G.actors.player, fire = L.poi('fire');
  G.world.sky.setPreset('night', { duration: 0 });
  G.world.sky.stars?.setLST(18, { duration: 0 });
  G.world.weather.setWind(250, 0.12); G.world.weather.setDust(0.08, { duration: 0 });
  L.fires.camp.setLit(true); hud(G, { strip: false }); G.sys.firasa.setAllowed(false);
  person(G, 'mani', at(L, 'fire', -1.8, -1.05), fire);
  person(G, 'dhari', at(L, 'fire', 2.1, -0.65), fire);
  person(G, 'misfer', at(L, 'fire', 1.8, 1.9), fire);
  person(G, 'fuhaid', at(L, 'fire', -0.45, 2.6), fire);
  const seat = at(L, 'fire', -2.1, 1.4);
  pl.teleport(seat.x, seat.z, yawTo(seat, fire)); pl.equip(null); pl.setScripted(true); pl.pose('sit');
  G.actors.cam.yaw = pl.yaw; G.actors.cam.pitch = 0.15; G.actors.cam.snap();
  const view = props.get(G);
  if (view) {
    const spot = at(L, 'fire', -1.25, 1.9);
    view.bucket.position.set(spot.x, floor(G, spot) + 0.32, spot.z);
    view.surface.material.color.setHex(0x918b68); view.surface.visible = true; view.bucket.visible = true;
  }
  d.onEnd(() => {
    pl.setScripted(false); pl.pose(null); G.actors.cam.release({ duration: 0.25 });
    if (view) view.bucket.visible = view.rope.visible = view.gripRope.visible = false;
  });
}

async function save(G, d, action, key = 'w.guest.saveGoal') {
  if (action()) return true;
  let saved = false;
  await d.fade(false, duration(G, 0.2));
  const player = G.actors.player, mode = G.state.mode, scripted = player.mode === 'scripted';
  const pose = player.actor?.clip, still = player.limit('guest-save-retry', { speed: 0, run: false });
  d.own(still);
  if (scripted) { player.setScripted(false); if (pose === 'sit' || pose === 'kneel') player.pose(pose); }
  G.setMode('play');
  d.objective(key, { at: G.actors.player.pos, mark: 'never', hints: [] });
  const h = G.sys.interact.add({ id: 'w_guest_save', at: G.actors.player.pos, radius: 5,
    label: 'w.guest.saveButton', onUse() {
      saved = !!action();
      if (!saved) G.ui.hud.toast(G.t('w.saveFailed'), 3);
    } });
  d.own(h);
  await d.until(() => saved); h.remove(); still.remove(); d.objectiveDone();
  if (scripted) { player.setScripted(true); if (pose === 'sit' || pose === 'kneel') player.pose(pose); }
  G.setMode(mode);
  return true;
}

/** Called by w_sleep, while the normal camp is under black. Does not count a night. */
export async function runGuestNight(G, L, d) {
  const W = G.sys.world, status = guestStatus(W.progress);
  if (!status.canSleep) return false;
  evening(G, L, d);
  await d.fade(false, duration(G, 0.55));
  await d.talk('w.guest.night' + status.night);
  let choice = status.bucket;
  if (!choice) {
    choice = await d.choice('w.guest.bucketPrompt', ['drink', 'fuhaid', 'calf'].map(value => ({ key: 'w.guest.water.choice.' + value, value })));
    await save(G, d, () => W.chooseBucket(choice));
  }
  await d.talk('w.guest.water.' + choice);
  const view = props.get(G);
  if (view) view.surface.visible = false;
  if (choice === 'calf') {
    const fuhaid = G.actors.npcs.get('fuhaid'), pen = L.poi('pen');
    // His reply has a visible follow-through; no second reward is granted on resume.
    const task = d.spawn(child => child.wrap(fuhaid.goTo(pen.x, pen.z, { speed: 1.6 })));
    d.onEnd(() => { task.cancel(); fuhaid.stop(); });
  }
  await d.talk('w.guest.rest' + status.night);
  await d.fade(true, duration(G, 0.7));
  return true;
}

async function wellScene(G, L, d) {
  const pl = G.actors.player, well = L.poi('well'), view = props.get(G);
  G.world.sky.setPreset('morning', { duration: 0 });
  const seat = at(L, 'well', 1.8, 1.9);
  pl.pose(null); pl.teleport(seat.x, seat.z, yawTo(seat, well)); pl.equip(null); pl.setScripted(true);
  const mani = person(G, 'mani', at(L, 'well', -1.75, -0.25), well, 'idle');
  person(G, 'dhari', at(L, 'well', -2.7, 2.1), well, 'idle');
  person(G, 'misfer', at(L, 'well', 0.1, -1.65), well, 'idle');
  G.actors.cam.yaw = pl.yaw; G.actors.cam.snap();
  await d.fade(false, duration(G, 0.5));
  await d.talk('w.guest.end.scouts');
  if (view) {
    const ground = floor(G, well), top = ground + 2.5;
    view.surface.visible = true; view.surface.material.color.setHex(0x211c17);
    view.bucket.visible = view.rope.visible = view.gripRope.visible = true;
    view.pulley.set(well.x + 0.05, top, well.z);
    const update = k => {
      const height = ground + 0.12 + k * 1.2;
      view.bucket.position.set(well.x + 0.05, height, well.z);
      view.rope.position.set(well.x + 0.05, (height + top) / 2, well.z);
      view.rope.scale.y = top - height;
      mani.actor.socket('handR').getWorldPosition(view.hand);
      mani.actor.socket('handL').getWorldPosition(view.otherHand); view.hand.lerp(view.otherHand, 0.5);
      view.gripRope.position.copy(view.hand).add(view.pulley).multiplyScalar(0.5);
      view.hand.sub(view.pulley); view.gripRope.scale.y = view.hand.length();
      view.gripRope.quaternion.setFromUnitVectors(view.up, view.hand.normalize());
    };
    mani.play('pull'); update(0);
    G.actors.cam.cut([well.x - 3.1, ground + 2.1, well.z - 2.6], [well.x, ground + 1.2, well.z], 42);
    G.audio.sfx('sfx_pulley', { at: well });
    await d.tween(duration(G, 2.8), update);
    mani.play('idle');
    await d.wait(duration(G, 0.6));
    G.actors.cam.release({ duration: 0.35 });
  }
  await d.talk('w.guest.end.mud');
  await d.fade(true, duration(G, 0.5));
  if (view) view.bucket.visible = view.rope.visible = view.gripRope.visible = false;
}

const ending = {
  id: 'w_guest_ending', startBlack: true,
  async run(G, L, d) {
    const W = G.sys.world, status = guestStatus(W.progress), pl = G.actors.player;
    if (!status.endingReady && !status.ended) return;
    if (pl.mounted) await d.wrap(pl.dismount());
    hud(G, { strip: false }); G.sys.firasa.setAllowed(false);
    d.onEnd(() => {
      pl.setScripted(false); pl.pose(null); G.actors.cam.release({ duration: 0.25 });
      const view = props.get(G); if (view) view.bucket.visible = view.rope.visible = view.gripRope.visible = false;
    });
    if (!status.ended) {
      await wellScene(G, L, d);
      evening(G, L, d);
      const view = props.get(G); if (view) view.bucket.visible = false;
      const fire = L.poi('fire');
      person(G, 'moudi', at(L, 'fire', 2.1, 3.3), fire);
      if (W.progress.camp?.rewards.seat) {
        // Keep the guest's earned closer seat in the final council as well.
        person(G, 'mani', { x: -1.8, z: -8.2 }, COUNCIL_SEAT);
        pl.teleport(COUNCIL_SEAT.x, COUNCIL_SEAT.z, COUNCIL_SEAT.yaw); pl.pose('sit');
        G.actors.cam.yaw = pl.yaw; G.actors.cam.snap();
      }
      await d.fade(false, duration(G, 0.6));
      await d.talk('w.guest.end.council');
      if (status.shared) await d.talk('w.guest.end.shared');
      await d.talk(status.companion ? 'w.guest.end.companion' : 'w.guest.end.guest');
      await d.talk('w.guest.end.road');
      await save(G, d, () => W.finishGuestEnding(), 'w.guest.endSaved');
    }
    await d.fade(true, duration(G, 0.6));
    await d.card('w_guest_departure', { seconds: 5 });
    await d.fade(false, duration(G, 0.6));
    // Persisted endings reopen here if the tab closed before the card or menu.
    const choice = await d.choice('w.guest.endPrompt', [
      { key: 'w.guest.end.choice.back', value: 'back' }, { key: 'w.guest.end.choice.replay', value: 'replay' },
    ]);
    if (choice === 'replay') await save(G, d, () => W.replayGuestDays(), 'w.guest.replaySaved');
  },
};

export const guestNightBeats = [ending];
