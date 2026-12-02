import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { loadModel, makeG } from '../../tools/quadlib.mjs';
import { makeRng } from '../../src/core/rng.js';
import { createHumanoid } from '../../src/actors/humanoid.js';
import { createPlayer } from '../../src/actors/player.js';
import { createRaiders } from '../../src/actors/raiders.js';

// The enemy's glint sprite needs a drawing surface even in this geometry-only test.
function raiders(G) {
  const noop = () => {};
  const ctx = { createRadialGradient: () => ({ addColorStop: noop }), fillRect: noop, beginPath: noop,
    moveTo: noop, lineTo: noop, closePath: noop, fill: noop };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  try { return createRaiders(G); } finally { delete globalThis.document; }
}

function fighter(G, model) {
  if (model === 'dhari') {
    const player = createPlayer(G);
    player.equip(null);
    return { actor: player.actor, arm() { player.equip('sword'); return player.itemObject; }, release() { player.equip(null); } };
  }
  const foes = raiders(G), foe = foes.spawn('test', { model, weapon: null });
  return { actor: foe.actor, arm() { foes.spawn('test', { weapon: 'sword' }); return foe.wObj; }, release() { foe.yield(); } };
}

// Select the outer quarter of the neutral right hand by distance from the wrist.
// Material vertices stay identifiable after posing and at the reduced index level.
function fingertips(mesh) {
  const hand = mesh.skeleton.bones.findIndex(b => b.name === 'RightHand');
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const wrist = mesh.skeleton.bones[hand].getWorldPosition(new Vector3());
  const points = [];
  for (const id of new Set(mesh.geometry.index.array)) {
    const joint = [0, 1, 2, 3].some(j => skinIndex.getComponent(id, j) === hand && skinWeight.getComponent(id, j) > .9);
    if (!joint) continue;
    const open = mesh.localToWorld(mesh.getVertexPosition(id, new Vector3()));
    points.push({ id, open, distance: open.distanceTo(wrist) });
  }
  return points.sort((a, b) => b.distance - a.distance).slice(0, Math.ceil(points.length / 4));
}

const sword = await loadModel('sword');
for (const model of ['dhari', 'leader', 'raider']) {
  test(`${model}'s sword closes its own fingers around the hilt and releasing restores them`, async () => {
    const G = makeG({ [model]: await loadModel(model), sword });
    G.rng = makeRng('sword-hand');
    G.actors = { player: { pos: new Vector3() } };
    let changeLevel;
    G.lod = { add({ set }) { changeLevel = set; set(0); return { remove() {} }; } };
    const neighbor = createHumanoid(G, model);
    const { actor, arm, release } = fighter(G, model);
    const mesh = actor.root.getObjectByProperty('isSkinnedMesh', true);
    const other = neighbor.root.getObjectByProperty('isSkinnedMesh', true);
    const original = mesh.geometry, rest = original.attributes.position.array.slice();
    assert.equal(original.attributes.position, other.geometry.attributes.position);

    changeLevel(1);
    actor.root.updateMatrixWorld(true);
    const reduced = mesh.geometry, distal = fingertips(mesh);
    assert.ok(reduced.index.count < original.index.count && distal.length > 0);
    const weapon = arm();
    assert.equal(weapon.parent, actor.socket('gripR'));
    assert.equal(mesh.geometry.index, reduced.index);
    let openRadius = 0, heldRadius = 0;
    for (const { id, open } of distal) {
      const held = mesh.localToWorld(mesh.getVertexPosition(id, new Vector3()));
      weapon.worldToLocal(held); weapon.worldToLocal(open);
      openRadius += Math.hypot(open.x, open.z);
      heldRadius += Math.hypot(held.x, held.z);
    }
    const ratio = heldRadius / openRadius;
    assert.ok(ratio < .75, `distal finger radius stayed at ${Math.round(ratio * 100)}% of the open hand`);
    changeLevel(0);
    assert.equal(mesh.geometry.index, original.index);
    assert.notDeepEqual(mesh.geometry.attributes.position.array, rest);
    assert.deepEqual(other.geometry.attributes.position.array, rest);
    release();
    assert.equal(mesh.geometry, original);
    changeLevel(1);
    assert.equal(mesh.geometry, reduced);
  });
}
