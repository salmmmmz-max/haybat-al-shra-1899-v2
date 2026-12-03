/** Skinned camel pads on chapter one's ride home. From game/, run
 * node tools/camel_ridge_contact.mjs for the home, reverse and cross-slope routes at 30/60/120 Hz.
 * --phases exercises direct acceleration with seven initial strides on the home and reverse routes. */
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Vector3 } from 'three';
import { LEVELS } from '../src/chapters/levels.js';
import { createTerrain } from '../src/world/terrain.js';
import { loadAnimal } from '../src/actors/quadruped.js';
import { loadModel, makeG } from './quadlib.mjs';

const camp = LEVELS.camp;
const ledge = { x: camp.pois.ledge.x + 2, z: camp.pois.ledge.z - 3 };
const crest = camp.pois.crestHome;
const routes = { home: [ledge, crest], back: [crest, ledge], across: [{ x: -35, z: 93 }, { x: 35, z: 93 }] };

export async function camelRidgeContext(model) {
  const G = makeG({ camel: model });
  G.world.terrain = createTerrain(G);
  G.world.terrain.build({ seed: camp.seed, ...camp.terrain });
  const { createAnimal } = await loadAnimal(G);
  return { G, createAnimal };
}

export function measureCamelRoute({ G, createAnimal }, route, speed, hz = 60, ride = false) {
  const camel = createAnimal(G, 'camel'), terrain = G.world.terrain, skin = camel.skin;
  const feet = [], point = new Vector3(), dt = 1 / hz;
  camel.ridden = true;
  try {
    camel.root.updateMatrixWorld(true); camel.feet(feet);
    const soles = feet.map(foot => {
      const near = [];
      for (let i = 0; i < skin.geometry.attributes.position.count; i++) {
        skin.localToWorld(skin.getVertexPosition(i, point));
        if (Math.hypot(point.x - foot.x, point.z - foot.z) < 0.10) near.push({ i, y: point.y });
      }
      if (near.length < 16) throw Error('Incomplete camel pad surface');
      return near.sort((a, b) => a.y - b.y).slice(0, 16).map(p => p.i);
    });
    const [start, end] = routes[route], length = Math.hypot(end.x - start.x, end.z - start.z);
    const ux = (end.x - start.x) / length, uz = (end.z - start.z) / length, yaw = Math.atan2(ux, uz);
    const anchors = soles.map(() => null);
    let travelled = 0, v = 0, hold = 0, wholeBuried = 0, clear = 0, deepest = 0, drift = 0, samples = 0;
    camel.place(start.x, start.z, yaw);
    for (let i = 0; i < 2 * hz; i++) { G.step(dt); camel.update(dt); }
    for (let frame = 0; travelled < length; frame++) {
      // Default gate varies the stride at a direct acceleration. The ride profile also holds
      // the pace before gallop and accounts for forward grade/soft sand, as player.js does.
      let distance;
      if (ride) {
        if (v >= 0.85 * 7) hold += dt;
        let target = speed === 10 && hold < 1.2 ? 7 : speed;
        const rate = target === 10 ? (v < 6.3 ? 2.2 : 1) : target > v ? 2.2 : 3;
        const x = camel.pos.x, z = camel.pos.z;
        const dh = terrain.heightAt(x + 1.5 * ux, z + 1.5 * uz) - terrain.heightAt(x, z);
        target *= (1 - 0.2 * Math.max(0, Math.min(1, dh))) * (1 - 0.1 * terrain.softAt(x, z));
        const blend = 1 - Math.exp(-rate * dt);
        distance = target * dt + (v - target) * blend / rate;
        v += (target - v) * blend;
      } else {
        v += (speed - v) * (1 - Math.exp(-2.2 * dt));
        distance = v * dt;
      }
      travelled = Math.min(length, travelled + distance);
      camel.place(start.x + ux * travelled, start.z + uz * travelled, yaw); camel.setSpeed(v);
      G.step(dt); camel.update(dt); camel.root.updateMatrixWorld(true); camel.feet(feet);
      for (let k = 0; k < feet.length; k++) {
        const foot = feet[k];
        if (!foot.stance) { anchors[k] = null; continue; }
        const anchor = anchors[k] ||= { x: foot.x, z: foot.z };
        drift = Math.max(drift, Math.hypot(foot.x - anchor.x, foot.z - anchor.z));
        let low = Infinity, high = -Infinity;
        for (const i of soles[k]) {
          skin.localToWorld(skin.getVertexPosition(i, point));
          const h = point.y - terrain.heightAt(point.x, point.z);
          low = Math.min(low, h); high = Math.max(high, h);
        }
        deepest = Math.max(deepest, -low); wholeBuried = Math.max(wholeBuried, -high); clear = Math.max(clear, low); samples++;
      }
    }
    if (!samples) throw Error('Route had no stance samples');
    const cm = m => +(100 * m).toFixed(3);
    return { route, speed, hz, samples, deepestVertexCm: cm(deepest), wholePadBuriedCm: cm(wholeBuried),
      wholePadClearCm: cm(clear), anchorDriftCm: cm(drift) };
  } finally { camel.dispose(); }
}

if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const model = await loadModel('camel'), result = [], phases = process.argv.includes('--phases');
  for (const hz of [30, 60, 120]) for (const phase of phases ? [0.01, 0.15, 0.30, 0.48, 0.65, 0.82, 0.98] : [null]) {
    for (const speed of [2.4, 7, 10]) for (const route of phases ? ['home', 'back'] : Object.keys(routes)) {
      const context = await camelRidgeContext(model);
      if (phase !== null) context.G.vrng.next = () => phase;
      result.push({ phase, ...measureCamelRoute(context, route, speed, hz, !phases) });
    }
  }
  console.log(JSON.stringify(result));
}
