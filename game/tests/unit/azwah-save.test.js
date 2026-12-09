import test from 'node:test';
import assert from 'node:assert/strict';
import { createAzwahSave } from '../../src/systems/azwah-save.js';
import { createAzwahState, reduceAzwah } from '../../src/systems/azwah-state.js';
import { crc32Text, hex8 } from '../../src/systems/crc32.js';

const KEY = 'hs1899.azwah.v1', BACKUP = KEY + '.b';
const WORLD = { player: { x: 2, z: 45, yaw: -0.3 }, camel: { x: 4, z: 43, yaw: 1 }, mounted: false };
const SETTINGS = { quality: 'medium', master: 0.6, difficulty: 'balanced', textScale: 1.3, fps: 30, camFollow: true };
const clone = value => JSON.parse(JSON.stringify(value));
const seal = value => { const json = JSON.stringify(value); return hex8(crc32Text(json)) + json; };
const envelope = raw => JSON.parse(raw.slice(8));
function memory() {
  const map = new Map(), writes = [];
  return { map, writes, getItem: key => map.get(key) ?? null, setItem(key, value) { writes.push(key); map.set(key, value); } };
}
function setup() {
  const storage = memory(), events = [], ws = createAzwahSave({ storage, events: { emit: (name, data) => events.push({ name, data }) } });
  const loaded = ws.load();
  return { storage, ws, loaded, events };
}
function fullWater(state = createAzwahState()) { return reduceAzwah(state, { type: 'FILL_WATER' }).state; }

test('fresh checkpoint uses two UTF-8 checksummed copies and never touches other journeys', () => {
  const { storage, ws, loaded, events } = setup();
  storage.map.set('hs1899.save.v1', 'story'); storage.map.set('hs1899.world.v1', 'world');
  assert.equal(loaded.status, 'fresh'); assert.equal(storage.writes.length, 0);
  assert.equal(ws.save(loaded.state, WORLD, SETTINGS), true);
  assert.deepEqual(new Set(storage.writes), new Set([KEY, BACKUP]));
  assert.equal(storage.map.get(KEY), storage.map.get(BACKUP));
  const raw = storage.map.get(KEY), doc = envelope(raw);
  assert.equal(hex8(crc32Text(raw.slice(8))), raw.slice(0, 8));
  assert.equal(doc.v, 1); assert.equal(doc.revision, 1);
  assert.deepEqual(doc.payload, { state: loaded.state, world: WORLD, settings: SETTINGS });
  assert.equal(storage.map.get('hs1899.save.v1'), 'story'); assert.equal(storage.map.get('hs1899.world.v1'), 'world');
  assert.equal(ws.failing, false); assert.equal(ws.blocked, false);
  assert.equal(events.at(-1).name, 'azwah:saved'); assert.equal(events.at(-1).data.copies, 2);
  const reload = createAzwahSave({ storage }).load();
  assert.equal(reload.status, 'loaded'); assert.deepEqual(reload.world, WORLD);
  assert.deepEqual(reload.settings, SETTINGS); assert.deepEqual(reload.state, loaded.state);
  reload.world.player.x = 999;
  assert.equal(createAzwahSave({ storage }).load().world.player.x, WORLD.player.x, 'load snapshots have no stored aliases');
});

test('highest valid revision recovers after a partial save and repairs both slots on the next write', () => {
  const { storage, ws, loaded } = setup();
  assert.ok(ws.save(loaded.state, WORLD, SETTINGS));
  const old = storage.map.get(KEY), fresh = envelope(old);
  fresh.revision = 3; fresh.payload.state = fullWater();
  storage.map.set(BACKUP, seal(fresh));
  const resumed = createAzwahSave({ storage }), result = resumed.load();
  assert.equal(result.status, 'recovered'); assert.equal(result.state.water, 100);
  assert.ok(resumed.save(result.state, result.world, result.settings));
  assert.equal(envelope(storage.map.get(KEY)).revision, 4);
  assert.equal(storage.map.get(KEY), storage.map.get(BACKUP));
  storage.map.set(KEY, old.slice(0, -6));
  const recovered = createAzwahSave({ storage }).load();
  assert.equal(recovered.status, 'recovered'); assert.equal(recovered.state.water, 100);
});

test('one verified durable copy is sufficient, while a total quota failure preserves the last checkpoint', () => {
  for (const writable of [KEY, BACKUP]) {
    const { storage, ws, loaded, events } = setup(), write = storage.setItem;
    storage.setItem = (key, value) => { if (key !== writable) throw new Error('QuotaExceededError'); write(key, value); };
    assert.ok(ws.save(fullWater(loaded.state), WORLD, SETTINGS));
    assert.equal(events.at(-1).data.copies, 1); assert.equal(ws.failing, false);
    assert.equal(createAzwahSave({ storage }).load().state.water, 100);
    const before = new Map(storage.map);
    storage.setItem = () => { throw new Error('QuotaExceededError'); };
    assert.equal(ws.save(createAzwahState(), WORLD, SETTINGS), false);
    assert.equal(ws.failing, true); assert.equal(ws.blocked, false);
    assert.deepEqual(storage.map, before);
    storage.setItem = write;
    assert.ok(ws.save(fullWater(), WORLD, SETTINGS));
    assert.equal(envelope(storage.map.get(KEY)).revision, 2, 'failed writes did not consume a revision');
    assert.equal(ws.failing, false);
  }
});

test('a failed read-back cannot replace the final good old checkpoint', () => {
  const { storage, ws, loaded } = setup();
  assert.ok(ws.save(loaded.state, WORLD, SETTINGS));
  const old = storage.map.get(KEY), write = storage.setItem;
  storage.setItem = (key, value) => write(key, value.slice(0, -8));
  assert.equal(ws.save(fullWater(), WORLD, SETTINGS), false);
  assert.equal(storage.map.get(KEY), old, 'primary stays good after backup verification failed');
  assert.equal(createAzwahSave({ storage }).load().state.water, 25);
});

test('a future version in either copy blocks every write and keeps an older readable fallback', () => {
  for (const slot of [KEY, BACKUP]) for (const nested of [false, true]) {
    const { storage, ws, loaded } = setup();
    assert.ok(ws.save(loaded.state, WORLD, SETTINGS));
    const doc = envelope(storage.map.get(slot));
    if (nested) doc.payload.state.v = 2; else doc.v = 2;
    storage.map.set(slot, seal(doc));
    const before = new Map(storage.map), resumed = createAzwahSave({ storage }), snapshot = resumed.load();
    assert.equal(snapshot.status, 'newer'); assert.equal(resumed.blocked, true);
    assert.equal(resumed.save(fullWater(), WORLD, SETTINGS), false);
    assert.deepEqual(storage.map, before);
    assert.equal(snapshot.state.water, 25, 'the sound older slot can still be displayed');
  }
});

test('future data appearing after load is detected before the old page writes', () => {
  const { storage, ws, loaded } = setup();
  assert.ok(ws.save(loaded.state, WORLD, SETTINGS));
  const future = envelope(storage.map.get(BACKUP)); future.v = 3;
  storage.map.set(BACKUP, seal(future));
  const before = new Map(storage.map);
  assert.equal(ws.save(fullWater(), WORLD, SETTINGS), false);
  assert.equal(ws.blocked, true); assert.deepEqual(storage.map, before);
});

test('two corrupt copies, or corrupt data without a backup, remain preserved and blocked', () => {
  for (const count of [1, 2]) {
    const storage = memory(); storage.map.set(KEY, 'broken Arabic حفظ');
    if (count === 2) storage.map.set(BACKUP, 'also broken');
    const before = new Map(storage.map), ws = createAzwahSave({ storage }), data = ws.load();
    assert.equal(data.status, 'damaged'); assert.equal(ws.blocked, true);
    assert.equal(ws.save(fullWater(), WORLD, SETTINGS), false); assert.deepEqual(storage.map, before);
  }
});

test('stale tabs and two different checkpoints with the same revision cannot erase each other', () => {
  const { storage, ws, loaded } = setup();
  assert.ok(ws.save(loaded.state, WORLD, SETTINGS));
  const stale = createAzwahSave({ storage }); stale.load();
  assert.ok(ws.save(fullWater(), WORLD, SETTINGS));
  const current = new Map(storage.map);
  assert.equal(stale.save(createAzwahState(), WORLD, SETTINGS), false); assert.equal(stale.blocked, true);
  assert.deepEqual(storage.map, current);
  const restored = stale.load(); assert.equal(restored.state.water, 100); assert.equal(stale.blocked, false);
  assert.ok(stale.save(restored.state, restored.world, restored.settings));
  const competing = envelope(storage.map.get(BACKUP)); competing.payload.state.water = 75;
  storage.map.set(BACKUP, seal(competing));
  const clash = createAzwahSave({ storage }); assert.equal(clash.load().status, 'conflict');
  assert.equal(clash.blocked, true); assert.equal(clash.save(fullWater(), WORLD, SETTINGS), false);
});

test('unavailable storage is recoverable, but unreadable slots cannot be assumed empty', () => {
  let storage = null;
  const ws = createAzwahSave({ storage: () => storage });
  assert.equal(ws.load().status, 'unavailable'); assert.equal(ws.failing, true);
  assert.equal(ws.save(createAzwahState(), WORLD, SETTINGS), false);
  storage = memory();
  assert.ok(ws.save(fullWater(), WORLD, SETTINGS)); assert.equal(ws.failing, false);
  const read = storage.getItem;
  storage.getItem = key => { if (key === BACKUP) throw new Error('SecurityError'); return read(key); };
  assert.equal(ws.save(createAzwahState(), WORLD, SETTINGS), false);
  storage.getItem = read;
  assert.equal(createAzwahSave({ storage }).load().state.water, 100);
  const safeDefault = createAzwahSave();
  assert.doesNotThrow(() => safeDefault.load());
});

test('invalid state, location and settings do not write, and optional snapshots stay independent', () => {
  const { storage, ws, loaded } = setup();
  assert.ok(ws.save(loaded.state));
  assert.deepEqual(createAzwahSave({ storage }).load().world, { player: null, camel: null, mounted: false });
  const before = new Map(storage.map);
  for (const args of [
    [null, WORLD, SETTINGS], [{ ...loaded.state, v: 9 }, WORLD, SETTINGS],
    [loaded.state, { ...WORLD, player: { x: NaN, z: 45, yaw: 0 } }, SETTINGS],
    [loaded.state, { ...WORLD, player: { x: 1001, z: 45, yaw: 0 } }, SETTINGS],
    [loaded.state, { mounted: true }, SETTINGS],
    [loaded.state, WORLD, { master: Infinity }], [loaded.state, WORLD, { quality: 'impossible' }],
    [loaded.state, WORLD, { textScale: '1.3' }],
  ]) assert.equal(ws.save(...args), false);
  assert.deepEqual(storage.map, before);
  const settings = JSON.parse('{"master":0.4,"__proto__":{"polluted":true},"unknown":99}');
  assert.ok(ws.save(loaded.state, WORLD, settings));
  assert.deepEqual(createAzwahSave({ storage }).load().settings, { master: 0.4 });
  assert.equal({}.polluted, undefined);
});

test('loading first is required and a broken event listener cannot undo a durable write', () => {
  const storage = memory(), ws = createAzwahSave({ storage, events: { emit() { throw new Error('listener'); } } });
  assert.equal(ws.save(createAzwahState()), false); assert.equal(storage.map.size, 0);
  ws.load();
  assert.equal(ws.save(fullWater()), true);
  assert.equal(createAzwahSave({ storage }).load().state.water, 100);
});
