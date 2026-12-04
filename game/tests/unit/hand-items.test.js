import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { loadModel, makeG } from '../../tools/quadlib.mjs';
import { createPlayer } from '../../src/actors/player.js';
import { createHumanoid } from '../../src/actors/humanoid.js';
import { attachHandItem, pointHandItem, SUPPORT_PALMS, RIFLE_PALM } from '../../src/actors/sword.js';

const models = Object.fromEntries(await Promise.all(['dhari', 'jaber', 'rifle', 'jambiya'].map(async id => [id, await loadModel(id)])));

test('changing held tools closes the matching hand and a slung rifle releases it', () => {
  const G = makeG(models);
  G.world.props = { make: () => new Group(), flame: () => ({ setLit() {}, remove() {} }) };
  const p = createPlayer(G); p.equip(null);
  const mesh = p.actor.root.getObjectByProperty('isSkinnedMesh', true), open = mesh.geometry;
  const other = createHumanoid(G, 'dhari').root.getObjectByProperty('isSkinnedMesh', true);
  const data = open.attributes.position.array.slice(), variants = new Map();
  for (const [item, height, radius, depth = 0] of [['staff', 0, .024], ['torch', 0, .019], ['jambiya', .05, .0165], ['rifle', .4, RIFLE_PALM.radius, RIFLE_PALM.depth]]) {
    p.equip(item, { hand: true });
    assert.equal(p.itemObject.parent, p.actor.socket('gripR'));
    p.itemObject.updateMatrix();
    const at = new Vector3(0, height, depth).applyMatrix4(p.itemObject.matrix);
    assert.ok(at.distanceTo(new Vector3(.041 + radius - .0165, 0, .045)) < 1e-6);
    assert.notDeepEqual(mesh.geometry.attributes.position.array, data);
    variants.set(item, mesh.geometry.attributes.position);
    assert.deepEqual(other.geometry.attributes.position.array, data);
  }
  assert.equal(new Set(variants.values()).size, 4);
  p.equip('staff'); assert.equal(mesh.geometry.attributes.position, variants.get('staff'));
  p.equip('rifle');
  assert.equal(p.itemObject.parent, p.actor.socket('back'));
  assert.equal(mesh.geometry, open);
  p.equip(null); assert.equal(mesh.geometry, open);
});

test('Jaber closes the rifle hand without mutating another instance, then releases it', () => {
  const G = makeG(models), a = createHumanoid(G, 'jaber'), b = createHumanoid(G, 'jaber');
  const mesh = a.root.getObjectByProperty('isSkinnedMesh', true), other = b.root.getObjectByProperty('isSkinnedMesh', true);
  const open = mesh.geometry, data = open.attributes.position.array.slice();
  attachHandItem(a, 'jaber', new Group(), 0, .02);
  assert.notDeepEqual(mesh.geometry.attributes.position.array, data);
  const rightOnly = mesh.geometry, rightJoint = mesh.skeleton.bones.findIndex(b => b.name === 'RightHand');
  a.setHandGrip(.02, true);
  const both = mesh.geometry;
  assert.notDeepEqual(both.attributes.position.array, rightOnly.attributes.position.array);
  for (let i = 0; i < both.attributes.position.count; i++) {
    if (![0, 1, 2, 3].some(j => both.attributes.skinIndex.getComponent(i, j) === rightJoint && both.attributes.skinWeight.getComponent(i, j) > .9)) continue;
    for (let axis = 0; axis < 3; axis++) assert.equal(both.attributes.position.getComponent(i, axis), rightOnly.attributes.position.getComponent(i, axis));
  }
  a.setHandGrip(.02); assert.equal(mesh.geometry, rightOnly);
  assert.deepEqual(other.geometry.attributes.position.array, data);
  a.setHandGrip(0); assert.equal(mesh.geometry, open);
});

test('a final rifle rotation repositions the left palm without compounding the support solve', () => {
  const G = makeG(models), a = createHumanoid(G, 'jaber'), rifle = new Group();
  G.world.terrain.normalAt = (x, z, out) => Object.assign(out, { x: 0, y: 1, z: 0 });
  rifle.scale.setScalar(.9); attachHandItem(a, 'jaber', rifle, 0, .02);
  a.play('aim', { fade: 0, from: 1.5, speed: 0, loop: false }); a.update(.25);
  const target = new Vector3(-3, 2, 8); pointHandItem(a, 'jaber', rifle, target);
  a.supportRifle(rifle);
  const palm = () => a.socket('gripL').localToWorld(new Vector3().fromArray(SUPPORT_PALMS.jaber));
  const expected = rifle.localToWorld(new Vector3(0, .24, 0)), first = palm();
  assert.ok(first.distanceTo(expected) < .005, `left palm is ${first.distanceTo(expected)}m from fore-end`);
  a.supportRifle(rifle); assert.ok(first.distanceTo(palm()) < 1e-7);
});

test('Jaber holds his rifle pose facing the requested heading beyond one source clip', () => {
  const G = makeG(models), a = createHumanoid(G, 'jaber');
  G.world.terrain.normalAt = (x, z, out) => Object.assign(out, { x: 0, y: 1, z: 0 });
  a.place(0, 0, .9); a.play('aim', { fade: 0 });
  for (let i = 0; i < 360; i++) {
    G.time.now += 1 / 60; a.update(1 / 60);
    if (i < 90) continue;
    const r = a.socket('handR').getWorldPosition(new Vector3()), l = a.socket('handL').getWorldPosition(new Vector3()).sub(r);
    assert.ok(Math.abs(Math.atan2(l.x, l.z) - .9) < .01);
    assert.ok(a.clipTime >= 1 - 1 / 60 && a.clipTime <= 2 + 1 / 60, `hold replayed the initial turn at ${a.clipTime}`);
  }
});
