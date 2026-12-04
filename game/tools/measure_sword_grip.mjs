/** Measure the rendered sword after manifest alignment and scaling.
 * node tools/measure_sword_grip.mjs [--game /path/to/game] [--baseline /previous/game] [--contacts contacts.json]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Box3, Line3, Ray, Triangle, Vector3 } from 'three';

function option(name) {
  const i = process.argv.indexOf(name);
  if (i < 0) return null;
  if (!process.argv[i + 1] || process.argv[i + 1].startsWith('--')) throw new Error('Missing argument for ' + name);
  return path.resolve(process.argv[i + 1]);
}
const game = option('--game') || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mm = metres => Math.round(metres * 100000) / 100;
const cuts = [0.09, 0.11, 0.14, 0.19, 0.23, 0.50];

function convexHull(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function chain(order) {
    const row = [];
    for (const p of order) {
      while (row.length >= 2) {
        const a = row[row.length - 2], b = row[row.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        row.pop();
      }
      row.push(p);
    }
    row.pop();
    return row;
  }
  const lower = chain(points);
  return lower.concat(chain(points.reverse()));
}

function section(vertices, indices, height) {
  const points = [];
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = vertices[indices[i + j]], b = vertices[indices[i + (j + 1) % 3]];
      if ((a.y > height) === (b.y > height)) continue;
      const t = (height - a.y) / (b.y - a.y);
      points.push([a.x + t * (b.x - a.x), a.z + t * (b.z - a.z)]);
    }
  }
  const hull = convexHull(points);
  if (hull.length < 3) throw new Error('No closed sword section at y=' + height);
  // A minimum-area bounding rectangle has an edge parallel to one side of the convex hull.
  let best = Infinity, width, thickness;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    if (!length) continue;
    const along = hull.map(([x, z]) => (x * dx + z * dz) / length);
    const across = hull.map(([x, z]) => (-x * dz + z * dx) / length);
    const u = Math.max(...along) - Math.min(...along), v = Math.max(...across) - Math.min(...across);
    if (u * v < best) { best = u * v; width = Math.max(u, v); thickness = Math.min(u, v); }
  }
  return { heightMm: mm(height), widthMm: mm(width), thicknessMm: mm(thickness) };
}

async function measure(root) {
  const { loadModel, makeG } = await import(pathToFileURL(path.join(root, 'tools/quadlib.mjs')).href);
  const model = await loadModel('sword');
  const sword = makeG({ sword: model }).assets.instance('sword');
  sword.updateMatrixWorld(true);
  const meshes = [];
  sword.traverse(o => { if (o.isMesh) meshes.push(o); });
  if (meshes.length !== 1) throw new Error('Expected one sword mesh for its LOD sidecar');
  const mesh = meshes[0], geometry = mesh.geometry, positions = geometry.attributes.position;
  const vertices = Array.from({ length: positions.count }, (_, i) => new Vector3().fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld));
  const indices = geometry.index.array;
  const lod = model.meta.lod1;
  const bytes = await fs.readFile(path.join(root, '../app/public/assets', lod.url));
  const Index = lod.u16 ? Uint16Array : Uint32Array;
  const far = new Index(bytes.buffer, bytes.byteOffset, bytes.byteLength / Index.BYTES_PER_ELEMENT);
  const report = { vertices: vertices.length, apexYmm: mm(Math.max(...vertices.map(p => p.y))) };
  for (const [name, list] of [['near', indices], ['far', far]]) {
    report[name] = { triangles: list.length / 3, sections: cuts.map(h => section(vertices, list, h)) };
  }
  return { vertices, indices, report };
}

/** Cut triangles crossing the guard boundary, retaining the original outer surface on the blade side. */
function bladeSurface(model, lowY) {
  const triangles = [];
  for (let i = 0; i < model.indices.length; i += 3) {
    const polygon = [];
    for (let j = 0; j < 3; j++) {
      const a = model.vertices[model.indices[i + j]], b = model.vertices[model.indices[i + (j + 1) % 3]];
      if (a.y >= lowY) polygon.push(a);
      if ((a.y >= lowY) !== (b.y >= lowY)) polygon.push(a.clone().lerp(b, (lowY - a.y) / (b.y - a.y)));
    }
    for (let j = 1; j + 1 < polygon.length; j++) {
      const t = new Triangle(polygon[0], polygon[j], polygon[j + 1]);
      if (t.getArea() > 1e-13) triangles.push(t);
    }
  }
  return triangles;
}

function posed(surface, matrix) {
  // Shared vertex references (and per-plane intersections) need exactly one transform per weapon.
  const cache = new Map();
  function transformed(p) {
    if (!cache.has(p)) cache.set(p, new Vector3(
      matrix[0] * p.x + matrix[4] * p.y + matrix[8] * p.z + matrix[12],
      matrix[1] * p.x + matrix[5] * p.y + matrix[9] * p.z + matrix[13],
      matrix[2] * p.x + matrix[6] * p.y + matrix[10] * p.z + matrix[14]));
    return cache.get(p);
  }
  return surface.map(t => {
    const points = [t.a, t.b, t.c].map(transformed);
    return { tri: new Triangle(...points), points, box: new Box3().setFromPoints(points) };
  }).sort((a, b) => a.box.min.x - b.box.min.x);
}

const ray = new Ray(), nearest = new Vector3(), line = new Line3();
function edgeTriangleDistance(p, q, other) {
  const { tri, points } = other, lengthSq = p.distanceToSquared(q);
  ray.origin.copy(p); ray.direction.subVectors(q, p).normalize();
  // Intersections can occur in the middle of a triangle, clear of all its edges.
  if (ray.intersectTriangle(tri.a, tri.b, tri.c, false, nearest) && nearest.distanceToSquared(p) <= lengthSq) return 0;
  let best = p.distanceToSquared(tri.closestPointToPoint(p, nearest));
  for (let i = 0; i < 3; i++) {
    line.set(points[i], points[(i + 1) % 3]);
    let d = ray.distanceSqToSegment(line.start, line.end, nearest);
    if (nearest.distanceToSquared(p) > lengthSq) d = q.distanceToSquared(line.closestPointToPoint(q, true, nearest));
    best = Math.min(best, Math.max(0, d));
  }
  return best;
}

function meshGap(surface, matrices) {
  const [first, second] = matrices.map(m => posed(surface, m));
  let best = Infinity;
  for (const a of first) {
    for (const b of second) {
      if (b.box.min.x > a.box.max.x + best) break;
      const dx = Math.max(0, a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x);
      const dy = Math.max(0, a.box.min.y - b.box.max.y, b.box.min.y - a.box.max.y);
      const dz = Math.max(0, a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z);
      if (dx * dx + dy * dy + dz * dz >= best * best) continue;
      let sq = best * best;
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        sq = Math.min(sq, edgeTriangleDistance(a.points[i], a.points[j], b), edgeTriangleDistance(b.points[i], b.points[j], a));
        if (sq < 1e-20) return 0;
      }
      best = Math.sqrt(sq);
    }
  }
  return Math.round(best * 1e5) / 1e3; // centimetres
}

const current = await measure(game), report = { current: current.report };
const baselinePath = option('--baseline');
if (baselinePath) {
  const baseline = await measure(baselinePath);
  report.baseline = baseline.report;
  const sameTopology = current.vertices.length === baseline.vertices.length &&
    current.indices.length === baseline.indices.length && current.indices.every((index, i) => index === baseline.indices[i]);
  report.sameIndexedTopology = sameTopology;
  if (sameTopology) {
    const shifts = baseline.vertices.flatMap((p, i) => p.y >= 0.18 ? [p.distanceTo(current.vertices[i])] : []);
    report.maxGuardOrBladeVertexShiftMm = Math.round(Math.max(...shifts) * 1e7) / 1e4;
  }
}
const capture = option('--contacts');
if (capture) {
  const data = JSON.parse(await fs.readFile(capture, 'utf8'));
  const surfaces = { blade: bladeSurface(current, 0.225), guardAndBlade: bladeSurface(current, 0.181) };
  function frame(sample) {
    const matrices = sample.matrices || sample.weaponWorld;
    if (!Array.isArray(matrices) || matrices.length !== 2 || matrices.some(m => m.length !== 16 || !m.every(Number.isFinite))) {
      throw new Error('Capture both sword world matrices with capture_duel.cjs --contacts');
    }
    return Object.fromEntries(Object.entries(surfaces).map(([name, surface]) => [name, meshGap(surface, matrices)]));
  }
  if (data.break?.poses?.length) {
    const decision = data.break.events.find(event => event.name === 'combat:technique' && event.phase === 'hit');
    if (!decision) throw new Error('No guard break contact in the capture');
    const poses = data.break.poses, tick = poses.findIndex(pose => pose.t >= decision.t - 1e-8);
    data.approach = 'guard break';
    data.parries = [{ tick, decision, held: poses.slice(Math.max(0, tick - 2), tick + 3) }];
  }
  report.contact = { approach: data.approach, unit: 'cm', parries: data.parries.map(p =>
    ({ tick: p.tick, decision: frame(p.decision), held: p.held.map(frame) })) };
}
console.log(JSON.stringify(report, null, 2));
