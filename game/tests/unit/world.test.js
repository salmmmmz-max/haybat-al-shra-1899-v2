// S1-WORLD: the shared encoder (codec.js, GDD-P0 item 18), the tester line (tester.js, PRIVACY-REVIEW §15) and the world save
// (worldsave.js) — pure parts, no browser. Node ≥ 18 has CompressionStream('deflate-raw'), so both the compressed and the plain path run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, clean, TYPES, PREFIX, MAX } from '../../src/systems/codec.js';
import { testerLine, createTesterLog } from '../../src/systems/tester.js';
import { createWorldSave, seal, unseal, normalize, freshWorld, isNewer, COPY_KEYS, WORLD_KEY, WORLD_VERSION } from '../../src/systems/worldsave.js';
import { crc32, crc32Text } from '../../src/systems/crc32.js';
import { DEFAULT_SETTINGS } from '../../src/core/save.js';

// a tester line as a test play leaves it (beats, hints, help steps, frame times)
const sampleLine = () => testerLine({
  beats: [['w_free', 0], ['w_sleep', 61.2], ['w_free', 62.4], ['c1_ridge', 300.5]],
  hints: [['c1_scream.hint1', 1, 25.1], ['c1_scream.hint2', 2, 50]],
  help: [['ridgeWolf', 1, 310.2]],
  frames: Float32Array.from({ length: 600 }, (_, i) => 16.6 + (i % 50 === 0 ? 14 : (i % 7) * 0.1)),
  seconds: 333.37,
}, { entry: 'world', build: '0.0.0-mx3b42me', day: 1 });

test('crc32: the IEEE check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32Text(''), 0);
});

test('codec: encode → paste → decode round trip, compressed and plain', async () => {
  const line = sampleLine();
  for (const compress of [true, false]) {
    const code = await encode(TYPES.tester, line, { compress });
    assert.ok(code.startsWith(PREFIX), code.slice(0, 12));
    assert.match(code.slice(PREFIX.length), /^[A-Za-z0-9_-]+$/);
    // as a phone paste may deliver it: line breaks, spaces, a bidi mark, zero-width joiners, guillemets, lower-case prefix
    const pasted = '«‏ ' + code.slice(0, 7).toLowerCase() + code.slice(7, 9) + '\n' + code.slice(9, 40) + ' ​' + code.slice(40) + ' »\n';
    const r = await decode(pasted);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.type, TYPES.tester);
    assert.equal(r.compressed, compress);
    assert.deepEqual(r.value, line);
  }
});

test('codec: compression makes the line shorter where the browser has deflate-raw', async () => {
  const line = sampleLine(), z = await encode(TYPES.tester, line), p = await encode(TYPES.tester, line, { compress: false });
  assert.ok(z.length < p.length, `${z.length} < ${p.length}`);
});

test('codec: a damaged code is refused — every one-character change, a cut, an extra byte', async () => {
  const code = await encode(TYPES.tester, sampleLine());
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let refused = 0, tried = 0;
  for (let i = PREFIX.length; i < code.length; i++) {
    const c = code[i], d = ALPHA[(ALPHA.indexOf(c) + 17) % 64];
    const bad = code.slice(0, i) + d + code.slice(i + 1); tried++;
    const r = await decode(bad);
    // the last character of base64url may carry unused low bits: a change there can leave the bytes as they were
    const same = Buffer.from(bad.slice(PREFIX.length), 'base64url').equals(Buffer.from(code.slice(PREFIX.length), 'base64url'));
    if (!r.ok) { refused++; assert.ok(['damaged', 'newer', 'unsupported'].includes(r.error), r.error); } else assert.ok(same, 'a changed code decoded: position ' + i);
  }
  assert.ok(refused >= tried - 1, `${refused} of ${tried} refused`);
  assert.deepEqual(await decode(code.slice(0, -6)), { ok: false, error: 'damaged' });
  assert.equal((await decode(code + 'AA')).ok, false);
});

test('codec: not a code, newer version, unsupported type, too big', async () => {
  assert.deepEqual(await decode('hello'), { ok: false, error: 'notCode' });
  assert.deepEqual(await decode(''), { ok: false, error: 'notCode' });
  assert.deepEqual(await decode(PREFIX + '!!!'), { ok: false, error: 'damaged' });
  const code = await encode(TYPES.world, { v: 1 }, { compress: false });
  const b = Buffer.from(code.slice(PREFIX.length), 'base64url');
  const reseal = buf => { const c = crc32(buf, 0, buf.length - 4); buf.writeUInt32BE(c, buf.length - 4); return PREFIX + buf.toString('base64url'); };
  const newer = Buffer.from(b); newer[0] = 2;
  assert.deepEqual(await decode(reseal(newer)), { ok: false, error: 'newer' });
  const odd = Buffer.from(b); odd[1] = 9;
  assert.deepEqual(await decode(reseal(odd)), { ok: false, error: 'unsupported' });
  assert.deepEqual(await decode(code, { types: [TYPES.story] }), { ok: false, error: 'unsupported' });   // a world code where a story save is asked
  assert.equal((await decode(code, { types: [TYPES.world] })).ok, true);
  const t0 = Date.now();
  assert.deepEqual(await decode(PREFIX + 'A'.repeat(1 << 20)), { ok: false, error: 'tooBig' });           // a 1 MB paste, refused fast
  assert.ok(Date.now() - t0 < 200);
  assert.deepEqual(await decode(PREFIX + 'A'.repeat(Math.ceil(MAX * 4 / 3) + 40)), { ok: false, error: 'tooBig' });
  await assert.rejects(() => encode(7, {}));
});

test('codec: clean() strips what a paste carries and nothing of the code', () => {
  assert.equal(clean(' "HS1899-Ab_c-9"⁦\n'), 'HS1899-Ab_c-9');
  assert.equal(clean('﻿؜HS1899-xyz‍'), 'HS1899-xyz');
});

// ------------------------------------------------------------------------------------------------ the tester line: no identifier
const ID_KEYS = /^(id|uid|uuid|user|device|ua|agent|ip|email|name|seq|started|date|time|ts|clock|gpu|tz|lang|locale)$/i;
function scan(v, path, out) {
  if (Array.isArray(v)) v.forEach((x, i) => scan(x, path + '[' + i + ']', out));
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) { if (ID_KEYS.test(k)) out.push('key ' + path + '.' + k); scan(v[k], path + '.' + k, out); }
  else if (typeof v === 'number' && Math.abs(v) > 1e9) out.push('a clock-sized number at ' + path + ': ' + v);   // ms since 1970 ≈ 1.7e12
  else if (typeof v === 'string' && (/mozilla|applewebkit|android|iphone|windows|macintosh|@|\d{1,3}(\.\d{1,3}){3}/i.test(v) || /^[a-z0-9]{12,}$/i.test(v))) out.push('identifier-like string at ' + path + ': ' + v);
}

test('tester line: round trip through the codec keeps exactly its fields and carries no identifier', async () => {
  const line = sampleLine();
  assert.deepEqual(Object.keys(line).sort(), ['b', 'bt', 'd', 'e', 'f', 'h', 'hp', 's', 'v']);
  assert.equal(line.f.n, 600); assert.ok(line.f.p95 >= 16.6 && line.f.p95 <= 31, String(line.f.p95)); assert.equal(line.e, 'world');
  const r = await decode(await encode(TYPES.tester, line));
  const found = []; scan(r.value, 'line', found);
  assert.deepEqual(found, []);
});

test('tester line: the scan itself catches an identifier (broken case)', () => {
  const found = []; scan({ ...sampleLine(), id: 'k3j4h5g6f7d8', ua: 'Mozilla/5.0 (iPhone)', at: Date.now() }, 'line', found);
  assert.ok(found.length >= 3, JSON.stringify(found));
});

test('tester log: records beats, hints and help steps from the events, frame times without allocation', () => {
  const handlers = {}, G = { state: { mode: 'play' }, input: {}, time: { now: 100 }, opts: { test: true }, events: { on: (n, f) => { (handlers[n] = handlers[n] || []).push(f); } } };
  const log = createTesterLog(G);                                     // (?test=1: frame time from dt)
  const emit = (n, e) => (handlers[n] || []).forEach(f => f(e));
  G.time.now = 101.26; emit('beat:start', { chapter: 'w1', beat: 'w_free' });
  G.time.now = 130; emit('hint:show', { key: 'x.hint1', text: 'نص', level: 1 });
  emit('combat:start', { id: 'duel', help: 0 }); emit('combat:start', { id: 'duel', help: 2 });
  for (let i = 0; i < 2000; i++) log.update(1 / 60);
  const line = log.line({ entry: 'world', build: 'dev', day: 0 });
  assert.deepEqual(line.bt, [['w_free', 1.3]]); assert.deepEqual(line.h, [['x.hint1', 1, 30]]); assert.deepEqual(line.hp, [['duel', 2, 30]]);
  assert.equal(line.f.n, 1024); assert.equal(line.f.p95, 16.7); assert.equal(line.s, 30);
  const found = []; scan(line, 'line', found); assert.deepEqual(found, []);
});

test('tester log waits for gameplay input and keeps separate activity completions', () => {
  let milestone;
  const G = { time: { now: 0, scale: 1 }, state: { mode: 'play' }, opts: { test: true },
    events: { on(name, fn) { if (name === 'world:milestone') milestone = fn; } },
    input: { moveMag: 0, pressed: () => false } };
  const log = createTesterLog(G), tick = t => { G.time.now = t; log.update(1 / 60); };
  milestone({ id: 'firstControl' });
  tick(1);
  G.input.moveMag = 1; G.time.scale = 0; tick(2);
  G.time.scale = 1; tick(3); tick(4);
  milestone({ id: 'strayDone' }); tick(5); milestone({ id: 'strayDone' });
  assert.deepEqual(log.line({}).bt, [['w_firstControl', 0], ['w_firstInput', 3],
    ['w_strayDone', 4], ['w_strayDone', 5]]);
});

test('tester log counts long gameplay frames and excludes interruptions and inactive screens', () => {
  const events = {}, G = { state: { mode: 'play' }, input: {}, time: { now: 0 }, save: { settings: { fps: 60 } }, events: { on(n, fn) { events[n] = fn; } } };
  let t = 1000; const clock = () => t;
  const log = createTesterLog(G, clock);
  log.update(1 / 60);                                                 // the first frame: no interval yet
  for (let i = 0; i < 80; i++) { t += 16.7; log.update(1 / 60); }    // 80 smooth frames
  for (let i = 0; i < 20; i++) { t += 320; log.update(1 / 20); }     // foreground stalls last longer than the loop's clamped dt
  events.pause({ paused: true }); t += 100; events.pause({ paused: false }); log.update(1 / 20);
  log.interrupt(); t += 4000; log.update(1 / 20);                     // browser hid the page
  G.state.mode = 'loading'; t += 20; log.update(1 / 60);
  G.state.mode = 'play'; t += 20; log.update(1 / 60);
  G.input.locked = true; t += 20; log.update(1 / 60);
  G.input.locked = false; t += 20; log.update(1 / 60);
  const f = log.line({}).f;
  assert.equal(f.n, 100); assert.equal(f.p50, 16.7); assert.equal(f.p95, 320);
  events['settings:changed'](); assert.equal(log.line({}).f.n, 100);
  G.save.settings.fps = 30; events['settings:changed'](); assert.equal(log.line({}).f.n, 0);
  const plain = createTesterLog(G, null); for (let i = 0; i < 10; i++) plain.update(1 / 30);   // ?test=1: the tick's dt
  assert.equal(plain.line({}).f.p95, 33.3);
});

// ------------------------------------------------------------------------------------------------ the world save
function memStore(init = {}) { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => m.delete(k), m }; }

test('world save: keys, two copies, seal holds, save → load restores', () => {
  assert.equal(WORLD_KEY, 'hs1899.world.v1'); assert.deepEqual(COPY_KEYS, ['hs1899.world.v1', 'hs1899.world.v1.b']);
  const st = memStore(), events = [], ws = createWorldSave({ store: () => st, events: { emit: (n, e) => events.push([n, e]) }, defaults: DEFAULT_SETTINGS });
  assert.equal(ws.load().from, 'fresh');
  ws.data.progress.day = 2; ws.data.progress.phase = 'morning'; ws.data.world.player = { x: 12.5, z: -3, yaw: 1.2 }; ws.data.world.camel = { x: 10, z: -1, yaw: 0 };
  ws.data.character.name = 'ضيف'; ws.data.profile.settings = { ...DEFAULT_SETTINGS, master: 0.4 };
  assert.equal(ws.save('sleep'), true);
  assert.deepEqual(events.map(e => e[0]), ['world:saved']);
  assert.equal(st.m.get(COPY_KEYS[0]), st.m.get(COPY_KEYS[1]));
  assert.equal(st.m.has('hs1899.save.v1'), false);                    // the story key is never written
  const ws2 = createWorldSave({ store: () => st, defaults: DEFAULT_SETTINGS }), got = ws2.load();
  assert.deepEqual(got, { from: 'a', damaged: [], seq: 1, newer: false });
  assert.deepEqual(ws2.data, ws.data);
});

test('world save: a damaged copy falls back to the other; both damaged → fresh; the newer valid copy wins', () => {
  const st = memStore(), ws = createWorldSave({ store: () => st, defaults: DEFAULT_SETTINGS });
  ws.load(); ws.data.progress.day = 3; ws.save('x');
  const good = st.m.get(COPY_KEYS[0]);
  st.setItem(COPY_KEYS[0], good.slice(0, 30) + (good[30] === '1' ? '2' : '1') + good.slice(31));   // one character flipped in A
  let ws2 = createWorldSave({ store: () => st, defaults: DEFAULT_SETTINGS }), got = ws2.load();
  assert.deepEqual(got, { from: 'b', damaged: ['a'], seq: 1, newer: false }); assert.equal(ws2.data.progress.day, 3);
  st.setItem(COPY_KEYS[1], 'garbage{');
  ws2 = createWorldSave({ store: () => st, defaults: DEFAULT_SETTINGS }); got = ws2.load();
  assert.deepEqual(got, { from: 'fresh', damaged: ['a', 'b'], seq: 0, newer: false }); assert.equal(ws2.data.progress.day, 0);
  // A older than B (a save that reached only B): the newer one is taken
  const w = freshWorld(); w.seq = 4; w.progress.day = 1; st.setItem(COPY_KEYS[0], seal(w)); w.seq = 5; w.progress.day = 2; st.setItem(COPY_KEYS[1], seal(w));
  ws2 = createWorldSave({ store: () => st, defaults: DEFAULT_SETTINGS }); got = ws2.load();
  assert.deepEqual(got, { from: 'b', damaged: [], seq: 5, newer: false }); assert.equal(ws2.data.progress.day, 2);
});

test('world save: a store that refuses writes reports once per streak; a missing store loads fresh', () => {
  const ev = [], st = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  const ws = createWorldSave({ store: () => st, events: { emit: (n, e) => ev.push([n, e.first]) } });
  ws.load(); assert.equal(ws.save('a'), false); assert.equal(ws.save('b'), false);
  assert.deepEqual(ev, [['world:saveFailed', true], ['world:saveFailed', false]]); assert.equal(ws.failing, true);
  const ws2 = createWorldSave({ store: () => null }); assert.equal(ws2.load().from, 'fresh'); assert.equal(ws2.save(), false);
});

test('world save: a sealed copy of a NEWER version is not damaged and is never overwritten (going back a build keeps it)', () => {
  const later = seal({ v: WORLD_VERSION + 1, seq: 40, progress: { day: 9 } }), st = memStore({ [COPY_KEYS[0]]: later, [COPY_KEYS[1]]: later }), ev = [];
  assert.equal(isNewer(later), true); assert.equal(isNewer(seal({ v: WORLD_VERSION })), false); assert.equal(isNewer('00000000{"v":3}'), false);   // (a bad seal is damage)
  const ws = createWorldSave({ store: () => st, events: { emit: (n, e) => ev.push([n, e.error, e.first]) }, defaults: DEFAULT_SETTINGS });
  assert.deepEqual(ws.load(), { from: 'fresh', damaged: [], seq: 0, newer: true }); assert.equal(ws.data.progress.day, 0);
  ws.data.progress.day = 1; assert.equal(ws.save('sleep'), false); assert.equal(ws.save('hidden'), false);
  assert.equal(st.m.get(COPY_KEYS[0]), later); assert.equal(st.m.get(COPY_KEYS[1]), later);   // untouched
  assert.deepEqual(ev, [['world:saveFailed', 'newer', true], ['world:saveFailed', 'newer', false]]);
  // one newer copy beside a v1 copy: play from the v1 copy, still never write over the newer one
  const v1 = seal({ ...freshWorld(), seq: 3, progress: { day: 2, phase: 'morning' } }), st2 = memStore({ [COPY_KEYS[0]]: later, [COPY_KEYS[1]]: v1 });
  const ws2 = createWorldSave({ store: () => st2, defaults: DEFAULT_SETTINGS });
  assert.deepEqual(ws2.load(), { from: 'b', damaged: [], seq: 3, newer: true }); assert.equal(ws2.data.progress.day, 2);
  assert.equal(ws2.save('x'), false); assert.equal(st2.m.get(COPY_KEYS[0]), later); assert.equal(st2.m.get(COPY_KEYS[1]), v1);
});

test('world save: normalize migrates readable worlds and drops every bad field', () => {
  assert.equal(normalize(null), null); assert.equal(normalize({ v: WORLD_VERSION + 1 }), null); assert.equal(normalize([]), null);
  const w = normalize({ v: 1, seq: 'x', progress: { day: -4, phase: 'noon', standing: 'a' }, world: { player: { x: 'a', z: 1 }, camel: { x: 1, z: 2, yaw: 9e9 } },
    character: { name: 'x'.repeat(80), preset: 500 }, profile: { settings: { master: '1', sfx: 0.5, evil: true } }, extra: 1 }, DEFAULT_SETTINGS);
  assert.equal(w.seq, 0); assert.equal(w.progress.day, 0); assert.equal(w.progress.phase, 'night'); assert.equal(w.progress.standing, 0);
  assert.equal(w.world.player, null); assert.deepEqual(w.world.camel, { x: 1, z: 2, yaw: 0 });
  assert.equal(w.character.name.length, 24); assert.equal(w.character.preset, 0);
  assert.deepEqual(w.profile.settings, { sfx: 0.5 }); assert.equal('extra' in w, false);
  assert.equal(unseal('00000000{}'), null); assert.equal(unseal(seal({ v: 1 })).v, WORLD_VERSION);
});
