/** S2: the guest enters Mani's camp, and returns to its well. Each entry reconstructs its own safe checkpoint. */
import * as THREE from 'three';
import { at, cast, hud, yawTo } from './kit.js';
import { fireShot, nearHero } from './walk-lib.js';

const ignoreAbort = promise => { if (promise && promise.catch) promise.catch(() => {}); };
const ground = (G, point) => G.world.terrain.heightAt(point.x, point.z);

function sceneAt(G, L, sky) {
  G.world.sky.setPreset(sky, { duration: 0 });
  if (sky === 'night' && G.world.sky.stars) G.world.sky.stars.setLST(18, { duration: 0 });
  G.world.weather.setWind(250, sky === 'night' ? 0.12 : 0.25);
  G.world.weather.setDust(sky === 'night' ? 0.08 : 0.2, { duration: 0 });
  G.world.weather.storm(0, { duration: 0 });
  G.world.weather.rain(0, { duration: 0 });
  L.fires.camp.setLit(true);
  hud(G, { strip: false });
  G.sys.firasa.setAllowed(false);
  G.audio.music(null, { fade: 0.8 });
}
function placeGuest(G, p, face) {
  const yaw = yawTo(p, face);
  G.actors.player.teleport(p.x, p.z, yaw);
  G.actors.cam.yaw = yaw;
  G.actors.cam.pitch = 0.12;
  G.actors.cam.snap();
}
function lendMisferClips(G) {
  const dest = G.assets.model('misfer'), src = G.assets.model('dhari');
  if (!dest || !src) return;
  for (const name of ['aim', 'pull']) {
    if (dest.animations.some(c => c.name === name)) continue;
    const clip = src.animations.find(c => c.name === name);
    if (clip) dest.animations.push(clip);
  }
}
function person(G, id, p, face, clip = 'idle') {
  const n = cast(G, id, id, p, yawTo(p, face), { clip });
  n.actor.setVisible(true);
  n.lookAtPlayer(false);
  return n;
}
function camp(G, L, approach) {
  sceneAt(G, L, 'night');
  lendMisferClips(G);
  const fire = L.poi('fire'), guest = at(L, 'fire', -2.15, 1.15);
  person(G, 'mani', at(L, 'fire', -1.8, -1.05), guest, 'sit');
  person(G, 'misfer', at(L, 'fire', -1.55, 4.25), approach ? L.poi('oldEnd') : fire);
  person(G, 'dhari', at(L, 'fire', 1.6, 1.85), approach ? L.poi('oldEnd') : L.poi('pen'));
  placeGuest(G, approach ? L.poi('oldEnd') : guest, approach ? fire : at(L, 'fire', -1.8, -1.05));
  G.actors.player.equip(null);
}
function attach(G, d, actor, item, socket, scale = 1) {
  const obj = G.world.props.make(item);
  actor.socket(socket).add(obj);
  obj.scale.setScalar(scale);
  d.onEnd(() => obj.removeFromParent());
  return obj;
}

/** The plate, four dates, pinch of salt and drinking bowl share low-poly primitives. All resources leave with the beat. */
function meal(G, L, d) {
  const group = new THREE.Group(), mani = G.actors.npcs.get('mani');
  G.scene.add(group);
  const shapes = [], materials = [];
  function shape(geometry, color) {
    const material = G.shade.patch(new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
    shapes.push(geometry); materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);
    return mesh;
  }
  const profile = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.05, 0), new THREE.Vector2(0.103, 0.055), new THREE.Vector2(0.108, 0.075)];
  const dish = shape(new THREE.LatheGeometry(profile, 12), 0x96663d);
  const p = at(L, 'fire', -1.83, 0.02), y = ground(G, p) + 0.02;
  dish.position.set(p.x, y, p.z); dish.scale.set(2.3, 0.36, 1.6);
  const date = shape(new THREE.IcosahedronGeometry(0.037, 0), 0x66381e);
  for (let i = 0; i < 4; i++) {
    const fruit = i ? date.clone() : date;
    if (i) group.add(fruit);
    fruit.position.set(p.x - 0.075 + 0.08 * (i % 2), y + 0.042, p.z - 0.055 + 0.073 * Math.floor(i / 2));
    fruit.scale.set(0.75, 0.55, 1); fruit.rotation.y = i * 0.6;
  }
  const salt = shape(new THREE.IcosahedronGeometry(0.05, 0), 0xd6cdb8);
  salt.position.set(p.x + 0.135, y + 0.038, p.z + 0.022); salt.scale.set(0.9, 0.42, 0.75);
  const bowl = shape(new THREE.LatheGeometry(profile, 16), 0xc3ac81);
  const water = shape(new THREE.CircleGeometry(0.1, 16).rotateX(-Math.PI / 2), 0x858980);
  bowl.add(water); water.position.y = 0.062;
  mani.actor.socket('handR').add(bowl); bowl.position.set(0, 0.012, 0.045);
  d.onEnd(() => {
    bowl.removeFromParent(); group.removeFromParent();
    shapes.forEach(shape => shape.dispose()); materials.forEach(material => material.dispose());
  });
  return { bowl, water, date };
}
function portrait(G) {
  const pl = G.actors.player, p = pl.pos, y = pl.yaw;
  const dx = Math.sin(y), dz = Math.cos(y);
  G.actors.cam.cut([p.x + dx * 2.65 + dz * 0.35, p.y + 1.43, p.z + dz * 2.65 - dx * 0.35],
    [p.x, p.y + 1.12, p.z], 36);
}
function steerGoal(G, bot) {
  const o = G.sys.objectives.current, pl = G.actors.player;
  if (G.state.mode !== 'play') return false;
  if (o && o.at && Math.hypot(o.at.x - pl.pos.x, o.at.z - pl.pos.z) > 1.25) bot.steer(o.at, 0.82);
  else G.input.feed({ move: { x: 0, y: 0 }, hold: [] });
  return true;
}

const night = {
  id: 'w_night',
  enter(G, L) {
    camp(G, L, true);
    for (const id of ['sfx_musket_1', 'sfx_musket_2']) ignoreAbort(G.assets.loadAudio(id));
  },
  async run(G, L, d) {
    const pl = G.actors.player, guard = G.actors.npcs.get('misfer'), dhari = G.actors.npcs.get('dhari');
    const fireSeat = at(L, 'fire', -2.15, 1.15), fire = L.poi('fire');
    const skin = attach(G, d, pl.actor, 'waterskin', 'back', 0.9);
    skin.position.set(-0.18, 0.09, -0.16); skin.scale.z *= 0.45;
    const rifle = attach(G, d, guard.actor, 'rifle', 'handR', 0.9);
    rifle.rotation.z = 0.16;
    attach(G, d, dhari.actor, 'staff', 'handR');
    await d.card('w_guest_place', { seconds: 2.4 });
    G.audio.sfx('sfx_breath_dry_1', { volume: 0.55 });
    d.objective('w_night.obj', { at: fireSeat, hints: [], mark: 'never' });
    G.events.emit('world:milestone', { id: 'firstControl' });
    const start = G.time.now;
    await d.until(() => Math.hypot(pl.pos.x - fire.x, pl.pos.z - fire.z) < 19 || G.time.now - start >= 27);
    guard.play('aim');
    // The reused prop's barrel is its +Y axis. Lower its line into empty sand,
    // independently of Misfer's different grip and the guest's running direction.
    const impact = nearHero(pl, 3, 4.5);
    const aimPoint = new THREE.Vector3(impact.x, ground(G, impact), impact.z);
    const origin = new THREE.Vector3(), direction = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const parent = new THREE.Quaternion(), aim = new THREE.Quaternion(), lowered = rifle.quaternion.clone();
    const pointRifle = () => {
      rifle.getWorldPosition(origin);
      direction.copy(aimPoint).sub(origin).normalize();
      rifle.parent.getWorldQuaternion(parent);
      rifle.quaternion.copy(parent.invert().multiply(aim.setFromUnitVectors(up, direction)));
    };
    pointRifle();
    const aiming = d.spawn(d2 => d2.task(() => { pointRifle(); }));
    G.events.emit('world:milestone', { id: 'danger' });
    G.events.emit('pace', { kind: 'danger', id: 'w_night_warning' });
    d.bark('w_night.bark.guard', 2.4);
    ignoreAbort(G.actors.cam.frame(guard.pos, { duration: 0.45 }));
    await fireShot(G, d, L, { id: 'misfer', x: guard.pos.x, z: guard.pos.z }, impact, 0.85, null,
      { sound: 'sfx_musket', hold: false });
    aiming.cancel(); rifle.quaternion.copy(lowered);
    await d.wait(1.2);
    d.bark('w_night.bark.guest', 3.4);
    await d.wait(3.45);
    d.bark('w_night.bark.mani', 3.4);
    await d.wait(3.45);
    await d.near(fireSeat, 3.3);
    d.objectiveDone();
    G.sys.world.finishStage('night');
  },
  bot: steerGoal,
};
const fire = {
  id: 'w_fire',
  enter(G, L) { camp(G, L, false); },
  async run(G, L, d) {
    const pl = G.actors.player, food = meal(G, L, d);
    pl.pose('kneel'); d.onEnd(() => pl.pose(null));
    const seat = at(L, 'fire', -1.85, 0.04), y = ground(G, seat);
    G.actors.cam.cut([seat.x - 1.25, y + 0.82, seat.z + 0.82], [seat.x, y + 0.2, seat.z], 39);
    d.onEnd(() => G.actors.cam.release({ duration: 0.35 }));
    await d.wait(G.state.fastText ? 0.06 : 1.3);
    food.date.visible = false;
    G.actors.cam.release({ duration: 0.4 });
    await d.talk('w_fire.offer');
    pl.actor.overlay('bowlHold', { fade: 0.2 });
    d.onEnd(() => pl.actor?.overlay(null));
    pl.actor.socket('handR').add(food.bowl);
    food.bowl.position.set(-0.01746, -0.09002, 0.00716);
    food.bowl.quaternion.set(-0.00433, 0.16211, -0.84027, 0.51735);
    const sip = await d.choice(null, [
      { key: 'w_fire.choice.drink', value: 'drink' }, { key: 'w_fire.choice.half', value: 'half' },
    ]);
    // Record the real choice immediately. The resumed name beat plays its reply from the world save.
    G.sys.world.finishStage('fire', { sip });
    const head = pl.actor.socket('head').getWorldPosition(new THREE.Vector3());
    const forwardX = Math.sin(pl.yaw), forwardZ = Math.cos(pl.yaw);
    G.actors.cam.cut([head.x + 1.24 * forwardX - 0.7 * forwardZ, head.y + 0.09, head.z + 1.24 * forwardZ + 0.7 * forwardX],
      [head.x + 0.19 * forwardX, head.y - 0.12, head.z + 0.19 * forwardZ], 36);
    d.own(G.events.on('anim:contact', e => {
      if (e.actor !== pl.actor || e.kind !== 'swallow' || e.clip !== 'bowlSip') return;
      const contactAt = e.at;
      d.task(() => {
        if (pl.actor.overlayClip !== 'bowlSip') return true;
        if (G.time.now < contactAt) return;
        food.water.scale.setScalar(sip === 'drink' ? 0.01 : 0.73);
        food.water.position.y = sip === 'drink' ? 0.005 : 0.03;
        return true;
      });
    }));
    await d.wrap(pl.actor.overlayOnce('bowlSip', { fade: 0.1, speed: sip === 'half' ? 1.15 : 0.9 }));
  },
};
const name = {
  id: 'w_name',
  enter(G, L) { camp(G, L, false); },
  async run(G, L, d) {
    const world = G.sys.world, cam = G.actors.cam;
    await d.talk(world.progress.sip === 'half' ? 'w_name.half' : 'w_name.drink');
    await d.talk('w_name.ask');
    portrait(G); d.onEnd(() => cam.release({ duration: 0.3 }));
    const picked = await d.wrap(world.chooseGuest(d));
    if (!picked) return;
    world.finishStage('name', picked);
    cam.release({ duration: 0.4 });
    G.story.talk['w_name.chosen'] = [['guest', G.t('w_name.introduce', { name: picked.name })]];
    await d.talk('w_name.chosen');
    await d.talk('w_name.watch');
    await d.fade(true, 0.55);
    await d.card('w_guest_dawn', { seconds: 1.8 });
  },
};

/** A small amount of cloudy water in the regular well bucket. Sim time moves it up under the crossbar. */
async function drawBucket(G, L, d, misfer) {
  const well = L.poi('well'), floor = ground(G, well), lip = floor + 0.97, top = floor + 2.5;
  const bucket = G.world.props.make('bucket');
  const ropeGeo = new THREE.CylinderGeometry(0.013, 0.013, 1, 5);
  const ropeMat = G.shade.patch(new THREE.MeshLambertMaterial({ color: 0xad8d63 }));
  const rope = new THREE.Mesh(ropeGeo, ropeMat), gripRope = new THREE.Mesh(ropeGeo, ropeMat);
  const waterGeo = new THREE.CircleGeometry(0.096, 12).rotateX(-Math.PI / 2);
  const waterMat = G.shade.patch(new THREE.MeshLambertMaterial({ color: 0x948b63 }));
  const water = new THREE.Mesh(waterGeo, waterMat);
  bucket.add(water); water.position.y = -0.081;
  G.scene.add(rope, gripRope, bucket);
  d.onEnd(() => {
    for (const mesh of [rope, gripRope, bucket]) mesh.removeFromParent();
    ropeGeo.dispose(); ropeMat.dispose(); waterGeo.dispose(); waterMat.dispose();
  });
  const pulley = new THREE.Vector3(well.x + 0.05, top, well.z), hand = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const handSocket = misfer.actor.socket('handR');
  const update = k => {
    const height = lip - 1.06 + 1.38 * k;
    bucket.position.set(pulley.x, height, pulley.z);
    rope.position.set(pulley.x, (height + top) / 2, pulley.z);
    rope.scale.y = top - height;
    handSocket.getWorldPosition(hand);
    gripRope.position.copy(hand).add(pulley).multiplyScalar(0.5);
    hand.sub(pulley); gripRope.scale.y = hand.length(); gripRope.quaternion.setFromUnitVectors(up, hand.normalize());
  };
  misfer.play('pull'); G.audio.sfx('sfx_pulley', { at: misfer.pos }); update(0);
  const cam = G.actors.cam;
  cam.cut([well.x - 3.1, floor + 2.1, well.z - 2.6], [well.x, floor + 1.24, well.z - 0.35], 42);
  d.onEnd(() => cam.release({ duration: 0.35 }));
  await d.tween(G.state.fastText ? 0.1 : 2.8, update);
  misfer.play('idle');
  await d.wait(G.state.fastText ? 0.05 : 0.6);
  cam.release({ duration: 0.4 });
  return bucket;
}

const well = {
  id: 'w_well',
  enter(G, L) {
    sceneAt(G, L, 'morning'); lendMisferClips(G);
    const well = L.poi('well'), home = L.poi('home');
    person(G, 'misfer', at(L, 'well', 0.1, -1.65), well);
    person(G, 'mani', at(L, 'well', -1.75, -0.25), well);
    person(G, 'dhari', at(L, 'well', -2.75, 2.4), home);
    if (!G.actors.player.mounted) placeGuest(G, home, well);
  },
  async run(G, L, d) {
    const pl = G.actors.player, well = L.poi('well'), home = L.poi('home');
    if (pl.mounted) { await d.wrap(pl.dismount()); placeGuest(G, home, well); }
    const cp = at(L, 'well', -3.5, 1.1);
    const camels = G.actors.camels;
    const wadha = camels.get('wadha') || camels.spawn('wadha', { x: cp.x, z: cp.z, tint: 0xf2ead8 });
    wadha.stop(); wadha.place(cp.x, cp.z, yawTo(cp, at(L, 'well', -1.75, -0.25)));
    wadha.setVisible(true);
    const goal = at(L, 'well', 0.2, 2.2);
    d.objective('w_well.obj', { at: goal, hints: [], mark: 'never' });
    await d.near(goal, 3);
    d.objectiveDone();
    const mani = G.actors.npcs.get('mani');
    const bucket = await drawBucket(G, L, d, G.actors.npcs.get('misfer'));
    mani.actor.lookAt(bucket);
    d.onEnd(() => { mani.actor.lookAt(null); wadha.lookAt(null); });
    await d.talk('w_well.bucket');
    mani.actor.faceTo(cp.x, cp.z, 5);
    mani.actor.lookAt(wadha.head);
    wadha.lookAt(mani.actor.socket('handR'));
    await d.wrap(wadha.pose('kneel', { duration: G.state.fastText ? 0.05 : 1.1 }));
    mani.play('kneel');
    await d.talk('w_well.green');
    mani.actor.lookAt(null);
    mani.actor.faceTo(well.x, well.z - 1.65, 4);
    await d.talk('w_well.scouts');
    const world = G.sys.world;
    d.onEnd(G.events.on('dialogue:line', event => {
      if (event.id !== 'w_well.hospitality') return;
      G.events.emit('world:milestone', { id: 'threeNights' });
      world.finishStage('well');
    }));
    await d.talk('w_well.hospitality');
  },
  bot: steerGoal,
};

export const guestOpeningBeats = [night, fire, name, well];
