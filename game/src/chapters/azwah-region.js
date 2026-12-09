/**
 * Compact, independent terrain for the عزوة survival prototype.
 *
 * Preload AZWAH_ASSETS with the entry's normal asset loader, then:
 * const L = await G.world.level.load(AZWAH_LEVEL);
 * const region = createAzwahRegion(G, L);
 * region.bindCamel(camel); region.applyCamp(save.upgrades);
 *
 * This module owns scenery only. Actors, encounters, UI and saves belong to the
 * entry. Props, terrain, light and footprints reuse the existing game factories.
 */

const point = (x, z) => Object.freeze({ x, z });

export const POIS = Object.freeze({
  camp: point(0, 0), spawn: point(0, 8), home: point(0, 8),
  fire: point(-1, -4), well: point(12, 1), camel: point(7, 8),
  companion1: point(-5, -3), companion2: point(3, -3),
  fork: point(6, 30), ridge: point(-37, 70),
  wadi: point(28, 49), ambush: point(28, 49), delivery: point(12, 103),
  tent: point(7, -11), shelter: point(-10, -12), stores: point(12, -5),
  merchant: point(15, 105), raider1: point(25, 52), raider2: point(32, 55),
});

export const AZWAH_ASSETS = Object.freeze(['tent', 'well', 'campfire', 'waterskins']);
export const AZWAH_BOUNDS = Object.freeze({ x: 0, z: 45, r: 130 });
export const AZWAH_ROUTES = Object.freeze({
  ridge: Object.freeze([POIS.fork, point(-14, 47), POIS.ridge, point(-16, 90), POIS.delivery]),
  wadi: Object.freeze([POIS.fork, POIS.wadi, point(26, 76), POIS.delivery]),
  home: Object.freeze([POIS.delivery, point(-8, 77), point(-9, 46), POIS.home]),
});

/** LevelDef for world/level.js; no region1 activities or story imports. */
export const AZWAH_LEVEL = {
  id: 'AZWAH', seed: 9122026,
  terrain: {
    duneAmp: 5.2, duneScale: 105, windDeg: 250,
    flats: [
      { x: 0, z: 0, r: 23, fall: 14 },
      { ...POIS.fork, r: 10, fall: 12 },
      { ...POIS.ridge, r: 9, fall: 16, y: 3.8 },
      { ...POIS.wadi, r: 15, fall: 16, y: -0.7 },
      { ...POIS.delivery, r: 17, fall: 16 },
    ],
    soft: [],
    gravel: [{ ...POIS.wadi, r: 18 }, { ...POIS.well, r: 4 }],
    ridges: [
      { x1: -58, z1: 54, x2: -27, z2: 83, h: 4.8, w: 20 },
      { x1: 46, z1: 39, x2: 47, z2: 69, h: 3.1, w: 12 },
    ],
  },
  // The existing noon preset has the strongest clear-day key and fill; no new lights.
  sky: 'noon', wind: { deg: 250, strength: 0.18 }, dust: 0.1,
  pois: POIS,
  props: [
    { model: 'tent', at: 'tent', yaw: -0.15 },
    { model: 'well', at: 'well' },
    { model: 'campfire', at: 'fire', scale: 0.65 },
    { model: 'waterskins', at: 'well', dx: 3.6, dz: -1.8, scale: 0.65, yaw: 0.3 },
    // A small receiving camp gives the far destination a readable silhouette.
    { model: 'tent', at: 'delivery', dx: 11, dz: 6, scale: 0.72, yaw: -0.65 },
    { model: 'waterskins', at: 'delivery', dx: 5.8, dz: 0, scale: 0.65, yaw: -0.3 },
  ],
  fires: [{ id: 'camp', at: 'fire', size: 0.55, lit: true }],
  scatter: [
    { kind: 'shrub', count: 56, x: 0, z: 52, r: 128, seed: 2901,
      avoid: [{ ...POIS.camp, r: 24 }, { ...POIS.fork, r: 11 }, { ...POIS.wadi, r: 18 }, { ...POIS.delivery, r: 19 }] },
    { kind: 'grass', count: 32, x: -20, z: 50, r: 118, seed: 2902,
      avoid: [{ ...POIS.camp, r: 23 }, { ...POIS.wadi, r: 17 }, { ...POIS.delivery, r: 18 }] },
    { kind: 'pebble', count: 70, at: 'wadi', r: 18, seed: 2903 },
  ],
  spawn: { at: 'spawn', yaw: Math.atan2(POIS.well.x - POIS.spawn.x, POIS.well.z - POIS.spawn.z) },
  bounds: AZWAH_BOUNDS,
};

const CAIRNS = [
  [3.5, 17, 0.85], [1.5, 30, 1.25], [-17, 46, 1.05],
  [-41, 67, 1.45], [-19, 91, 0.95], [25, 39, 0.85],
  [32, 76, 1.05], [7, 97, 1.3],
];
const OUTCROPS = [
  [17, 47, 3.1, 2.4, 291], [42, 53, 3.3, 2.9, 292],
  [-47, 74, 3.2, 2.6, 293], [23, 122, 2.5, 2.1, 294],
];

/** Install scenery after loading AZWAH_LEVEL. Safe to call applyCamp repeatedly. */
export function createAzwahRegion(G, L = G.world.level.current) {
  const P = G.world.props, scenery = [], trails = [];
  let disposed = false, camel = null, bagsEnabled = false;

  // The prop factory registers collision and camera volumes. Capture each prop's
  // registrations so a hidden upgrade cannot leave an invisible obstacle behind.
  function ownProp(create) {
    const c0 = P.colliders.length, b0 = P.camBlockers.length;
    const object = create();
    const row = { object, colliders: P.colliders.slice(c0), blockers: P.camBlockers.slice(b0), on: true };
    scenery.push(row);
    return row;
  }
  function removeFrom(list, value) {
    const i = list.indexOf(value);
    if (i !== -1) list.splice(i, 1);
  }
  function setVisible(row, on) {
    on = !!on;
    if (row.on === on) return;
    row.on = on; row.object.visible = on;
    for (const c of row.colliders) {
      if (on) { if (!P.colliders.includes(c)) P.colliders.push(c); }
      else removeFrom(P.colliders, c);
    }
    for (const b of row.blockers) {
      if (on) { if (!P.camBlockers.includes(b)) P.camBlockers.push(b); }
      else removeFrom(P.camBlockers, b);
    }
  }

  for (const [x, z, h] of CAIRNS) ownProp(() => P.cairn(x, z, { h }));
  for (const [x, z, r, h, seed] of OUTCROPS) ownProp(() => P.rockOutcrop(x, z, { r, h, seed }));

  // All upgrade geometry is allocated at level setup, not during gameplay.
  const shelter = ownProp(() => P.spawn('tent', { ...POIS.shelter, yaw: 0.25, scale: 1.05 }));
  const stores = [
    ownProp(() => P.spawn('waterskins', { ...POIS.stores, yaw: -0.3, scale: 1.05 })),
    ownProp(() => P.spawn('waterskins', { x: POIS.stores.x + 2.2, z: POIS.stores.z - 0.6, yaw: 0.25, scale: 0.8 })),
  ];
  setVisible(shelter, false);
  for (const row of stores) setVisible(row, false);

  // Existing leather waterskin props form the two carrying pouches. They attach
  // to the existing animated saddle, never to a replacement animal/body model.
  const bags = [-1, 1].map(side => {
    const o = P.make('waterskin');
    o.name = 'azwah-saddle-pouch-' + (side < 0 ? 'left' : 'right');
    o.position.set(side * 0.54, -0.12, -0.36);
    o.rotation.set(0, side * 0.14, side * 0.1);
    o.scale.setScalar(1.45); o.visible = false;
    return o;
  });

  // Real camel prints introduce the fork, with a short visible branch each way.
  // They occupy the existing pooled decal mesh (under 45 authored print slots).
  const D = G.world.decals;
  trails.push(D.trail([point(6, 20), POIS.fork, point(-2, 37)], 'camel', { fresh: 0.72, spacing: 1.1 }));
  trails.push(D.trail([POIS.fork, point(15, 38)], 'camel', { fresh: 0.92, spacing: 1.1 }));

  function bindCamel(next) {
    if (disposed) return;
    for (const bag of bags) bag.parent?.remove(bag);
    camel = next || null;
    if (camel?.saddle) for (const bag of bags) { camel.saddle.add(bag); bag.visible = bagsEnabled; }
  }
  function applyCamp(upgrades = {}) {
    if (disposed) return;
    setVisible(shelter, upgrades.shelter ?? upgrades.tent ?? false);
    for (const row of stores) setVisible(row, upgrades.stores ?? upgrades.storage ?? false);
    bagsEnabled = !!upgrades.saddlebags;
    for (const bag of bags) bag.visible = bagsEnabled && !!camel?.saddle;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const trail of trails) trail.remove();
    for (const bag of bags) bag.parent?.remove(bag);
    camel = null;
    for (const row of scenery) {
      for (const c of row.colliders) removeFrom(P.colliders, c);
      for (const b of row.blockers) {
        removeFrom(P.camBlockers, b);
        // Only the factory's per-instance fading material copies are ours.
        for (const mat of b.mats) mat.dispose();
      }
      row.object.parent?.remove(row.object);
      row.object.traverse(o => { if (o.isMesh && o.userData.ownGeo) o.geometry.dispose(); });
    }
  }
  const api = { applyCamp, updateCamp: applyCamp, bindCamel, dispose };
  L.own(api);
  return api;
}
