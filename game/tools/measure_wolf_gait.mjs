/** P8-WOLF §6. Drive the exported hero rig at 60 Hz on level sand, using the ridge and duel orbit paths.
 * Report the largest increase in a hind-thigh triangle edge length and horizontal travel from each
 * toe's first planted frame. --dense samples the skinned thighs at 60 Hz (the historical figure uses 20 Hz).
 * --check-ridge-contact checks the returning hind in the 4.24 s flat rig fixture and its repeated path.
 * --ridge-scene replays the actual chapter terrain/initial speed; --reference <trace.json> compares against the browser;
 * --phase <0..1> can reproduce a different observed initial stride.
 * With --check-ridge-contact, --trace <file.json> writes every posed sole patch. --hz 30|60|120 sets the simulation rate. */
import fs from 'node:fs';
import * as THREE from 'three';
import { loadAnimal } from '../src/actors/quadruped.js';
import { ridgeWolfHeading } from '../src/chapters/ch1.js';
import { loadModel, makeG } from './quadlib.mjs';
import { measureRidgeScene, neutralSoleIndices } from './wolf_ridge_scene.mjs';

const model = await loadModel('wolf');
const { gaits } = JSON.parse(fs.readFileSync(new URL('../assets-src/animals/wolf_rigged.json', import.meta.url)));
const legs = ['l_front', 'r_front', 'l_hind', 'r_hind'];
const hzArg = process.argv.indexOf('--hz');
const hz = hzArg < 0 ? 60 : Number(process.argv[hzArg + 1]);
if (![30, 60, 120].includes(hz)) throw new Error('--hz must be 30, 60 or 120');
const dt = 1 / hz;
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
  const peak = { extension: 0, frame: 0, a: 0, b: 0 };
  return {
    count: edges.size, peak,
    sample(frame) {
      for (const i of vertices) skin.localToWorld(skin.getVertexPosition(i, posed[i]));
      for (const { a, b, length } of edges.values()) {
        const extension = posed[a].distanceTo(posed[b]) - length;
        if (extension > peak.extension) Object.assign(peak, { extension, frame, a, b });
      }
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

// Track the same underside vertices after skinning. A toe joint can move after the pad has
// already lifted; the rendered support patch distinguishes early lift from a scrape on sand.
function solePatch(skin, toe, scale) {
  const indices = neutralSoleIndices(skin, toe, scale), point = new THREE.Vector3();
  return () => {
    let x = 0, z = 0, low = Infinity;
    for (const i of indices) {
      skin.localToWorld(skin.getVertexPosition(i, point));
      x += point.x; z += point.z; low = Math.min(low, point.y);
    }
    return { x: x / indices.length, z: z / indices.length, low };
  };
}

function measureSupport(plant, sample) {
  const start = plant.soleStart ||= sample;
  plant.travel = Math.max(plant.travel || 0, Math.hypot(sample.x - start.x, sample.z - start.z));
  plant.peak = Math.max(plant.peak ?? -Infinity, sample.low);
  plant.lowest = Math.min(plant.lowest ?? Infinity, sample.low);
  if (sample.low <= 0.01) {
    const contact = plant.groundStart ||= sample;
    plant.scrape = Math.max(plant.scrape || 0, Math.hypot(sample.x - contact.x, sample.z - contact.z));
  } else plant.groundStart = null;
}

async function measure(path, contactCheck = false, startFrame = 2 * hz, frameCount = 18 * hz, trace = null) {
  const G = makeG({ wolf: model });
  const { createAnimal } = await loadAnimal(G);
  const scale = path === 'ridge' ? 1.22 : 1;
  const body = createAnimal(G, 'wolf', { name: 'review', scale });
  body.root.updateMatrixWorld(true);
  const surface = thighSurface(body.skin, scale), skeleton = body.skin.skeleton;
  const toes = legs.map(n => skeleton.getBoneByName(n + '_foot_end'));
  const soles = contactCheck ? toes.map((toe, k) => !trace && k < 2 ? null : solePatch(body.skin, toe, scale)) : null;
  const hind = legs.slice(2).map(n => [skeleton.getBoneByName(n + '_upper'), skeleton.getBoneByName(n + '_lower')]);
  const min = [Infinity, Infinity], max = [0, 0], point = new THREE.Vector3(), other = point.clone();
  const plants = toes.map(() => null), stances = [];
  const dense = process.argv.includes('--dense');
  let previous = null, yaw = 0;
  if (path === 'ridge') {
    body.place(4.2, -2.6, ridgeWolfHeading(0.75, 0, true));
    body.pose('crouch', { duration: 0.4 });
  }
  for (let i = 0; i < frameCount; i++) {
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
    if (i < startFrame) continue;
    body.root.updateMatrixWorld(true);
    if (dense || Math.floor(i * 20 / hz) !== Math.floor((i - 1) * 20 / hz)) surface.sample(i);
    for (const [k, [hip, knee]] of hind.entries()) {
      const n = hip.getWorldPosition(point).distanceTo(knee.getWorldPosition(other));
      min[k] = Math.min(min[k], n); max[k] = Math.max(max[k], n);
    }
    const weights = body.gaitWeights({});
    const gait = Object.keys(weights).reduce((a, b) => weights[b] > weights[a] ? b : a);
    const { off, duty } = gaits[gait];
    const frameSoles = trace && soles.map(sample => sample());
    if (trace) trace.push({ frame: i, time: t, root: body.pos.toArray(), yaw: body.yaw, gait, weights, phase: body.phase, soles: frameSoles });
    for (const [k, toe] of toes.entries()) {
      const phase = (1 + body.phase - off[k]) % 1;
      if (weights[gait] < 0.6 || phase >= duty) {
        if (plants[k]?.frames >= Math.ceil(0.05 * hz)) stances.push(plants[k]);
        plants[k] = null;
        continue;
      }
      toe.getWorldPosition(point);
      const plant = plants[k] ||= { x: point.x, z: point.z, frames: 0, drift: 0, outward: Math.cos(t * 0.7) > 0 };
      if (k >= 2 && soles) {
        if (!plant.frames) {
          const cycle = t * 0.7 - Math.PI / 2;  // each return begins at the arc's positive extremum
          plant.turn = Math.floor(cycle / (2 * Math.PI));
          const sinceTurn = (cycle - plant.turn * 2 * Math.PI) / 0.7;
          plant.inspect = plant.turn >= 0 && sinceTurn < 0.65;
          plant.leg = legs[k]; plant.startS = t;
        }
        if (plant.inspect) measureSupport(plant, frameSoles ? frameSoles[k] : soles[k]());
      }
      plant.frames++;
      plant.drift = Math.max(plant.drift, Math.hypot(point.x - plant.x, point.z - plant.z));
    }
  }
  body.dispose();
  // Either hind can carry the long return stance, depending on the gait phase at the stop.
  const returns = new Map();
  for (const s of stances) if (s.inspect && (!returns.has(s.turn) || s.frames > returns.get(s.turn).frames)) returns.set(s.turn, s);
  const supports = Array.from(returns.values(), s => ({ leg: s.leg, startS: +s.startS.toFixed(3), frames: s.frames,
    toeTravelCm: cm(s.drift), soleTravelCm: cm(s.travel), groundedTravelCm: cm(s.scrape ?? Infinity), peakLowestVertexCm: cm(s.peak), minLowestVertexCm: cm(s.lowest) }));
  return {
    ...(contactCheck && { hz, fromFrame: startFrame, frameCount, returnHindSupports: supports }),
    path, scale, edges: surface.count, maxThighEdgeExtensionCm: cm(surface.peak.extension),
    thighPeak: { hz: dense ? hz : 20, frame: surface.peak.frame, edge: [surface.peak.a, surface.peak.b] },
    maxFemurLengthChangeMm: Number((1000 * Math.max(...max.map((n, i) => n - min[i]))).toFixed(4)),
    completedStances: stances.length, plantedTravelCm: plantedTravel(stances),
    ...(path === 'ridge' && { outwardCm: plantedTravel(stances.filter(s => s.outward)),
      returnCm: plantedTravel(stances.filter(s => !s.outward)) }),
  };
}

if (process.argv.includes('--ridge-scene')) {
  const refArg = process.argv.indexOf('--reference'), phaseArg = process.argv.indexOf('--phase');
  const reference = refArg === -1 ? undefined : process.argv[refArg + 1];
  const phase = phaseArg === -1 ? undefined : Number(process.argv[phaseArg + 1]);
  if (refArg >= 0 && (!reference || reference.startsWith('--'))) throw new Error('--reference requires a browser trace filename');
  if (phaseArg >= 0 && (!Number.isFinite(phase) || phase < 0 || phase >= 1)) throw new Error('--phase must be the initial gait phase in [0,1)');
  console.log(JSON.stringify(await measureRidgeScene(model, reference, phase)));
} else if (process.argv.includes('--check-ridge-contact')) {
  // First 4.24 s from spawn, then the repeated arc. Both are rig fixtures on level sand.
  const option = process.argv.indexOf('--trace');
  if (option >= 0 && (!process.argv[option + 1] || process.argv[option + 1].startsWith('--'))) throw new Error('--trace requires a filename');
  const traces = [];
  for (const [start, count, turns] of [[0, Math.ceil(4.24 * hz), 1], [2 * hz, 18 * hz, 2]]) {
    const frames = option >= 0 ? [] : null;
    const result = await measure('ridge', true, start, count, frames);
    if (frames) traces.push({ result, frames });
    console.log(JSON.stringify(result));
    if (result.returnHindSupports.length !== turns || result.returnHindSupports.some(s =>
      !Number.isFinite(s.groundedTravelCm) || s.soleTravelCm > 3 || s.groundedTravelCm > 3 || s.peakLowestVertexCm > 3 || s.minLowestVertexCm < -3)) process.exitCode = 1;
  }
  if (option >= 0) fs.writeFileSync(process.argv[option + 1], JSON.stringify({ hz, legs, traces }));
} else {
  for (const path of ['run', 'ridge', 'orbitCW', 'orbitCCW']) console.log(JSON.stringify(await measure(path)));
}
