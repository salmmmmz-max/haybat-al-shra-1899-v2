/** Chapter one's resumed ridge cinematic. Compare the CPU-skinned surface and sand against
 * the independent browser trace from capture_wolf_ridge.cjs at seed 71 and normal pace. */
import fs from 'node:fs';
import * as THREE from 'three';
import { loadAnimal } from '../src/actors/quadruped.js';
import { ridgeWolfHeading, stageRidgeWolf } from '../src/chapters/ch1.js';
import { LEVELS } from '../src/chapters/levels.js';
import { createTerrain } from '../src/world/terrain.js';
import { makeG } from './quadlib.mjs';

const feet = ['l_front', 'r_front', 'l_hind', 'r_hind'];
const tables = JSON.parse(fs.readFileSync(new URL('../assets-src/animals/wolf_rigged.json', import.meta.url))).gaits;
const scale = 1.22;
const dt = 1 / 60;
const firstPlayFrame = 257;
// Initial stride recovered from the independently observed first phase at this checkpoint.
// The browser capture forks its review stream at level load. Its sampled phases are checked per frame.
const reviewPhase = 0.346266642678529;

// Keep the same region when testing different weight maps. The glTF's integer positions use
// mesh quantization; the neutral skinned surface gives metric lengths including the inverse bind.
export function thighSurface(skin, scale, origin) {
  const geometry = skin.geometry;
  const rest = Array.from({ length: geometry.attributes.position.count }, (_, i) =>
    skin.localToWorld(skin.getVertexPosition(i, new THREE.Vector3())).sub(origin));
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

export function neutralSoleIndices(skin, toe, bodyScale) {
  const center = toe.getWorldPosition(new THREE.Vector3()), point = new THREE.Vector3(), nearby = [];
  for (let i = 0; i < skin.geometry.attributes.position.count; i++) {
    skin.localToWorld(skin.getVertexPosition(i, point));
    if (Math.hypot(point.x - center.x, point.z - center.z) < 0.075 * bodyScale) nearby.push({ i, y: point.y });
  }
  if (nearby.length < 16) throw Error('Incomplete sole surface at ' + toe.name);
  return nearby.sort((a, b) => a.y - b.y).slice(0, 16).map(v => v.i);
}

export async function measureRidgeScene(model, referencePath, initialPhase = reviewPhase, trace = null) {
  if (!(initialPhase >= 0 && initialPhase < 1)) throw Error('Initial stride phase must be in [0, 1)');
  const G = makeG({ wolf: model });
  G.world.terrain = createTerrain(G);
  const level = LEVELS.camp, terrain = G.world.terrain, ledge = level.pois.ledge;
  terrain.build({ seed: level.seed, ...level.terrain });
  G.vrng.next = () => initialPhase;
  const { createAnimal } = await loadAnimal(G);
  const body = createAnimal(G, 'wolf', { scale });
  const point = new THREE.Vector3(), skin = body.skin;
  body.root.updateMatrixWorld(true);
  const surface = thighSurface(skin, scale, body.root.getWorldPosition(new THREE.Vector3()));
  const support = { withinOneCm: 0, withinTwoCm: 0, maxClearanceCm: -Infinity };
  const patches = feet.map(name => neutralSoleIndices(skin, skin.skeleton.getBoneByName(name + '_foot_end'), scale));
  const measured = referencePath && JSON.parse(fs.readFileSync(referencePath));
  const error = { rootMetres: 0, yawRadians: 0, phaseCycles: 0, gaitWeight: 0, vertexOrGroundMetres: 0 };
  const windows = [], active = feet.map(() => null);
  const close = feet.map(() => null), worstLow = feet.map(() => null);
  function endWindow(k) {
    if (active[k]?.frames >= 3) windows.push(active[k]);
    active[k] = null;
  }
  function endLow(k) {
    const run = close[k];
    if (run?.frames >= 3 && (!worstLow[k] || run.metres > worstLow[k].metres)) worstLow[k] = run;
    close[k] = null;
  }
  try {
    if (measured && (measured.start.scale !== scale || measured.frames.findIndex(f => f.mode === 'play') !== firstPlayFrame - 1)) {
      throw Error('Reference uses a different scale or cinematic cut');
    }
    body.setVisible(false);
    let prev = stageRidgeWolf(body, ledge);
    for (let tick = 1; tick <= firstPlayFrame; tick++) {
      const circ = tick * dt * 0.7, arc = 0.75 + 0.9 * Math.sin(circ);
      const x = ledge.x + 3.1 * Math.sin(arc), z = ledge.z - 3.1 * Math.cos(arc);
      body.setVisible(true); body.place(x, z); body.face(ridgeWolfHeading(arc, circ, true), 5);
      body.setSpeed(Math.hypot(x - prev.x, z - prev.z) / dt);
      prev = { x, z };
      G.step(dt); body.update(dt);
      body.lookAt({ x: ledge.x, y: terrain.heightAt(ledge.x, ledge.z), z: ledge.z });
      // capture_wolf_ridge starts its clock when the actor first becomes visible, after tick 1.
      if (tick === 1) continue;
      const frame = tick - 2, ref = measured?.frames[frame], weights = body.gaitWeights({});
      const gait = Object.keys(weights).reduce((a, b) => weights[a] >= weights[b] ? a : b);
      body.root.updateMatrixWorld(true);
      if (ref) {
        if (Math.abs(ref.time - measured.start.t - (frame + 1) * dt) > 1e-6 || !Array.isArray(ref.soles) || !ref.gait) {
          throw Error('Missing aligned terrain, geometry or gait at browser frame ' + frame);
        }
        error.rootMetres = Math.max(error.rootMetres, body.pos.distanceTo(point.fromArray(ref.root)));
        error.yawRadians = Math.max(error.yawRadians, Math.abs(body.root.rotation.y - ref.yaw));
        const delta = Math.abs(body.phase - ref.phase);
        error.phaseCycles = Math.max(error.phaseCycles, Math.min(delta, 1 - delta));
        for (const name of Object.keys(weights)) error.gaitWeight = Math.max(error.gaitWeight, Math.abs(weights[name] - ref.gait[name]));
      }
      surface.sample(frame);
      const soles = trace ? [] : null;
      let supportClearance = Infinity;
      for (const [k, indices] of patches.entries()) {
        let sx = 0, sz = 0, low = Infinity, high = -Infinity;
        const clearances = [];
        for (const [j, i] of indices.entries()) {
          skin.localToWorld(skin.getVertexPosition(i, point));
          const ground = terrain.heightAt(point.x, point.z);
          const clearance = point.y - ground;
          sx += point.x; sz += point.z;
          low = Math.min(low, clearance); high = Math.max(high, clearance);
          clearances.push(clearance);
          if (ref) {
            const [rx, ry, rz, rh] = ref.soles[k][j];
            error.vertexOrGroundMetres = Math.max(error.vertexOrGroundMetres, Math.hypot(point.x - rx, point.y - ry, point.z - rz), Math.abs(ground - rh));
          }
        }
        supportClearance = Math.min(supportClearance, low);
        sx /= indices.length; sz /= indices.length;
        if (soles) soles.push({ x: sx, z: sz, low, high });
        // Even a foot nominally in swing can drag or sink while two clips are fading.
        // Count this second set of windows only when the entire sampled patch is near the sand.
        if (high <= 0.01) {
          const run = close[k] ||= { x: sx, z: sz, firstFrame: frame, lastFrame: frame, frames: 0, metres: 0, heights: [] };
          run.frames++; run.lastFrame = frame; run.heights.push(...clearances);
          run.metres = Math.max(run.metres, Math.hypot(sx - run.x, sz - run.z));
        } else endLow(k);
        const phase = (body.phase - tables[gait].off[k] + 1) % 1;
        if (weights[gait] < 0.6 || phase >= tables[gait].duty || low > 0.01) { endWindow(k); continue; }
        const stance = active[k] ||= { foot: feet[k], gait, x: sx, z: sz, start: frame, end: frame, frames: 0, metres: 0 };
        stance.end = frame; stance.frames++;
        stance.metres = Math.max(stance.metres, Math.hypot(sx - stance.x, sz - stance.z));
      }
      if (trace) trace.push({ frame, phase: body.phase, gait, soles });
      if (supportClearance <= 0.01) support.withinOneCm++;
      if (supportClearance <= 0.02) support.withinTwoCm++;
      support.maxClearanceCm = Math.max(support.maxClearanceCm, supportClearance * 100);
    }
    support.maxClearanceCm = +support.maxClearanceCm.toFixed(2);
    feet.forEach((_, k) => { endWindow(k); endLow(k); });
    if (measured && (!Object.values(error).every(Number.isFinite) || error.rootMetres > 0.0001 || error.vertexOrGroundMetres > 0.0001 ||
        error.yawRadians > 0.00001 || error.phaseCycles > 0.00001 || error.gaitWeight > 0.00001)) {
      throw Error('CPU and normal story trace diverged ' + JSON.stringify(error));
    }
    return { scene: 'c1_ridge', seed: 71, initialPhase, hz: 60, frames: firstPlayFrame - 1, controlAtSeconds: firstPlayFrame * dt,
      edges: surface.count, maxThighEdgeExtensionCm: +(surface.peak.extension * 100).toFixed(2),
      thighPeak: { frame: surface.peak.frame, edge: [surface.peak.a, surface.peak.b] }, support,
      groundedWindows: windows.length, overThreeCm: windows.filter(w => w.metres > 0.03).length,
      lowTravelByFoot: worstLow.map((run, k) => {
        if (!run) return { foot: feet[k], travelCm: null };
        const mid = run.heights.length / 2;
        run.heights.sort((a, b) => a - b);
        return { foot: feet[k], firstFrame: run.firstFrame, lastFrame: run.lastFrame, travelCm: +(run.metres * 100).toFixed(2),
          minHeightCm: +(run.heights[0] * 100).toFixed(2), medianHeightCm: +((run.heights[mid - 1] + run.heights[mid]) * 50).toFixed(2) };
      }),
      worstByFoot: feet.map(foot => {
        const w = windows.filter(v => v.foot === foot).sort((a, b) => b.metres - a.metres)[0];
        return w ? { foot, gait: w.gait, firstFrame: w.start, lastFrame: w.end, travelCm: +(w.metres * 100).toFixed(2) } : { foot, travelCm: null };
      }), ...(measured && { maxError: error }) };
  } finally { body.dispose(); }
}
