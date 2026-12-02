/** P8-WOLF §6. Drive the exported hero rig at 60 Hz on level sand, using the ridge and duel orbit paths.
 * Report the largest increase in a hind-thigh triangle edge length and horizontal travel from each
 * toe's first planted frame. These diagnostics describe the asset; they do not change game thresholds. */
import fs from 'node:fs';
import * as THREE from 'three';
import { loadAnimal } from '../src/actors/quadruped.js';
import { ridgeWolfHeading } from '../src/chapters/ch1.js';
import { loadModel, makeG } from './quadlib.mjs';

const model = await loadModel('wolf');
const { gaits } = JSON.parse(fs.readFileSync(new URL('../assets-src/animals/wolf_rigged.json', import.meta.url)));
const legs = ['l_front', 'r_front', 'l_hind', 'r_hind'];
const dt = 1 / 60;
const cm = metres => Number((metres * 100).toFixed(2));

// Keep the same region when testing different weight maps. The glTF's integer positions use
// mesh quantization; the neutral skinned surface gives metric lengths including the inverse bind.
function thighSurface(skin, scale) {
  const geometry = skin.geometry;
  const rest = Array.from({ length: geometry.attributes.position.count }, (_, i) =>
    skin.localToWorld(skin.getVertexPosition(i, new THREE.Vector3())));
  const inside = rest.map(p => p.z >= -0.43 * scale && p.z <= -0.14 * scale && p.y >= 0.26 * scale && p.y <= 0.65 * scale);
  const edges = new Map(), index = geometry.index.array;
  for (let i = 0; i < index.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const u = index[i + j], v = index[i + (j + 1) % 3];
      if (!inside[u] && !inside[v]) continue;
      const a = Math.min(u, v), b = Math.max(u, v);
      edges.set(a * rest.length + b, { a, b, length: rest[a].distanceTo(rest[b]) });
    }
  }
  const vertices = new Set();
  for (const { a, b } of edges.values()) { vertices.add(a); vertices.add(b); }
  const posed = rest.map(() => new THREE.Vector3());
  return {
    count: edges.size,
    maxExtension() {
      for (const i of vertices) skin.localToWorld(skin.getVertexPosition(i, posed[i]));
      let max = 0;
      for (const { a, b, length } of edges.values()) max = Math.max(max, posed[a].distanceTo(posed[b]) - length);
      return max;
    },
  };
}

function plantedTravel(stances) {
  const values = stances.map(s => s.drift).sort((a, b) => a - b);
  return {
    median: cm(values[Math.floor(values.length / 2)]),
    p95: cm(values[Math.floor(values.length * 0.95)]),
    max: cm(values.at(-1)),
  };
}

async function measure(path) {
  const G = makeG({ wolf: model });
  const { createAnimal } = await loadAnimal(G);
  const scale = path === 'ridge' ? 1.22 : 1;
  const body = createAnimal(G, 'wolf', { name: 'review', scale });
  body.root.updateMatrixWorld(true);
  const surface = thighSurface(body.skin, scale), skeleton = body.skin.skeleton;
  const toes = legs.map(n => skeleton.getBoneByName(n + '_foot_end'));
  const hind = legs.slice(2).map(n => [skeleton.getBoneByName(n + '_upper'), skeleton.getBoneByName(n + '_lower')]);
  const min = [Infinity, Infinity], max = [0, 0], point = new THREE.Vector3(), other = point.clone();
  const plants = toes.map(() => null), stances = [];
  let extension = 0, previous = null, yaw = 0;
  if (path === 'ridge') {
    body.place(4.2, -2.6, ridgeWolfHeading(0.75, 0, true));
    body.pose('crouch', { duration: 0.4 });
  }
  for (let i = 0; i < 18 * 60; i++) {
    const t = i * dt;
    if (path === 'run') {
      body.place(0, 8 * t, 0);
      body.setSpeed(8);
    } else if (path === 'ridge') {
      // ch1.c1_ridge: the wolf paces a 3.1 m arc in front of Wadha and reverses at each end.
      const a = 0.75 + 0.9 * Math.sin(t * 0.7), x = 3.1 * Math.sin(a), z = -3.1 * Math.cos(a);
      body.place(x, z);
      body.face(ridgeWolfHeading(a, t * 0.7, true), 5);
      body.setSpeed(previous ? Math.hypot(x - previous.x, z - previous.z) / dt : 0);
      previous = { x, z };
    } else {
      // wolves.duel: measure its sustained orbit at the normal 4.4 m radius in both directions.
      const side = path === 'orbitCW' ? 1 : -1;
      const a = t * side * 0.45, x = 4.4 * Math.sin(a), z = 4.4 * Math.cos(a);
      const delta = Math.atan2(-x, -z) - side * 1.2 - yaw;
      const turn = Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-5 * dt));
      yaw += THREE.MathUtils.clamp(turn, -10 * dt, 10 * dt);
      body.place(x, z, yaw);
      body.setSpeed(4.4 * 0.45);
    }
    G.step(dt);
    body.update(dt);
    if (i < 120) continue;
    body.root.updateMatrixWorld(true);
    if (i % 3 === 0) extension = Math.max(extension, surface.maxExtension());
    for (const [k, [hip, knee]] of hind.entries()) {
      const n = hip.getWorldPosition(point).distanceTo(knee.getWorldPosition(other));
      min[k] = Math.min(min[k], n); max[k] = Math.max(max[k], n);
    }
    const weights = body.gaitWeights({});
    const gait = Object.keys(weights).reduce((a, b) => weights[b] > weights[a] ? b : a);
    const { off, duty } = gaits[gait];
    for (const [k, toe] of toes.entries()) {
      const phase = (1 + body.phase - off[k]) % 1;
      if (weights[gait] < 0.6 || phase >= duty) {
        if (plants[k]?.frames >= 3) stances.push(plants[k]);
        plants[k] = null;
        continue;
      }
      toe.getWorldPosition(point);
      const plant = plants[k] ||= { x: point.x, z: point.z, frames: 0, drift: 0, outward: Math.cos(t * 0.7) > 0 };
      plant.frames++;
      plant.drift = Math.max(plant.drift, Math.hypot(point.x - plant.x, point.z - plant.z));
    }
  }
  body.dispose();
  return {
    path, scale, edges: surface.count, maxThighEdgeExtensionCm: cm(extension),
    maxFemurLengthChangeMm: Number((1000 * Math.max(...max.map((n, i) => n - min[i]))).toFixed(4)),
    completedStances: stances.length, plantedTravelCm: plantedTravel(stances),
    ...(path === 'ridge' && { outwardCm: plantedTravel(stances.filter(s => s.outward)),
      returnCm: plantedTravel(stances.filter(s => !s.outward)) }),
  };
}

for (const path of ['run', 'ridge', 'orbitCW', 'orbitCCW']) console.log(JSON.stringify(await measure(path)));
