/**
 * Durable Azwah checkpoints, independent from both existing journeys. The CRC
 * protects UTF-8 JSON including its version and monotonic revision. It detects
 * accidental damage; it is not an authentication or anti-cheat signature.
 *
 * load() must run before save(). Unknown versions, conflicting revisions, and
 * an entirely damaged existing save are preserved until an explicit reload can
 * read a sound state. A quota error can be retried without consuming a revision.
 */
import { crc32Text, hex8 } from './crc32.js';
import { createAzwahState, normalizeAzwahState } from './azwah-state.js';

const KEYS = ['hs1899.azwah.v1', 'hs1899.azwah.v1.b'];
const MAX_BYTES = 65536;
const MAX_REVISION = Number.MAX_SAFE_INTEGER;
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v)
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const number = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const copy = value => JSON.parse(JSON.stringify(value));
const freshWorld = () => ({ player: null, camel: null, mounted: false });

const SETTINGS = {
  quality: v => ['auto', 'low', 'medium', 'high'].includes(v),
  difficulty: v => ['story', 'balanced', 'challenge'].includes(v),
  master: v => number(v, 0, 1), music: v => number(v, 0, 1), sfx: v => number(v, 0, 1), voice: v => number(v, 0, 1),
  sens: v => number(v, 0.1, 4), textScale: v => number(v, 0.7, 2), textSpeed: v => number(v, 0.1, 4),
  fps: v => v === 30 || v === 60,
};
for (const key of ['invertY', 'firasaToggle', 'haptics', 'reduceShake', 'autoAdvance', 'camFollow', 'reduceMotion']) {
  SETTINGS[key] = v => typeof v === 'boolean';
}

function readWorld(raw) {
  if (raw == null) return freshWorld();
  if (!plain(raw) || (raw.mounted !== undefined && typeof raw.mounted !== 'boolean')) return null;
  const world = freshWorld();
  for (const key of ['player', 'camel']) {
    const p = raw[key];
    if (p == null) continue;
    if (!plain(p) || !number(p.x, -1000, 1000) || !number(p.z, -1000, 1000)
        || !number(p.yaw, -1000, 1000)) return null;
    world[key] = { x: p.x, z: p.z, yaw: p.yaw };
  }
  world.mounted = raw.mounted === true;
  if (world.mounted && (!world.player || !world.camel)) return null;
  return world;
}

function readSettings(raw) {
  if (raw == null) return {};
  if (!plain(raw)) return null;
  const settings = {};
  for (const key of Object.keys(SETTINGS)) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
    if (!SETTINGS[key](raw[key])) return null;
    settings[key] = raw[key];
  }
  return settings;
}

function readPayload(raw) {
  if (!plain(raw) || !plain(raw.state)) return null;
  const state = normalizeAzwahState(raw.state), world = readWorld(raw.world), settings = readSettings(raw.settings);
  return state && world && settings ? { state, world, settings } : null;
}

const seal = envelope => {
  const json = JSON.stringify(envelope);
  return hex8(crc32Text(json)) + json;
};

function opened(raw) {
  if (raw == null) return { kind: 'empty' };
  if (typeof raw !== 'string' || raw.length > MAX_BYTES || !/^[0-9a-f]{8}\{/.test(raw)) return { kind: 'damaged' };
  const json = raw.slice(8);
  if (hex8(crc32Text(json)) !== raw.slice(0, 8)) return { kind: 'damaged' };
  let envelope;
  try { envelope = JSON.parse(json); } catch { return { kind: 'damaged' }; }
  if (!plain(envelope)) return { kind: 'damaged' };
  if ((Number.isInteger(envelope.v) && envelope.v > 1)
      || (Number.isInteger(envelope.payload?.state?.v) && envelope.payload.state.v > 1)) return { kind: 'newer' };
  if (envelope.v !== 1 || !Number.isSafeInteger(envelope.revision)
      || envelope.revision < 1 || envelope.revision > MAX_REVISION) return { kind: 'damaged' };
  const payload = readPayload(envelope.payload);
  return payload ? { kind: 'valid', revision: envelope.revision, payload, raw } : { kind: 'damaged' };
}

/** storage can be a Storage object or a provider, useful when availability changes. */
export function createAzwahSave({ storage, events } = {}) {
  let loaded = false, failing = false, blocked = false, revision = 0, lastSeal = null;
  let status = 'fresh';
  const getStorage = () => {
    try {
      const store = storage === undefined ? globalThis.localStorage : typeof storage === 'function' ? storage() : storage;
      return store && typeof store.getItem === 'function' && typeof store.setItem === 'function' ? store : null;
    } catch { return null; }
  };
  const emit = (name, value) => { try { events?.emit?.(name, value); } catch { /* a listener cannot reverse a durable write */ } };
  const failed = (reason, block = false) => {
    const first = !failing;
    failing = true;
    if (block) blocked = true;
    emit('azwah:saveFailed', { reason, first, blocked });
    return false;
  };
  function scan(store) {
    const rows = KEYS.map((key, index) => {
      if (!store) return { key, index, kind: 'unavailable', raw: null };
      try { const raw = store.getItem(key); return { key, index, raw, ...opened(raw) }; }
      catch { return { key, index, kind: 'unavailable', raw: null }; }
    });
    const valid = rows.filter(row => row.kind === 'valid').sort((a, b) => b.revision - a.revision || a.index - b.index);
    let found;
    if (rows.some(row => row.kind === 'newer')) found = 'newer';
    else if (rows.some(row => row.kind === 'unavailable')) found = 'unavailable';
    else if (valid.length === 2 && valid[0].revision === valid[1].revision && valid[0].raw !== valid[1].raw) found = 'conflict';
    else if (!valid.length) found = rows.every(row => row.kind === 'empty') ? 'fresh' : 'damaged';
    else found = valid.length === 2 && valid[0].raw === valid[1].raw ? 'loaded' : 'recovered';
    return { rows, valid, found };
  }

  const api = {
    load() {
      const result = scan(getStorage()), top = result.valid[0];
      loaded = true;
      status = result.found;
      blocked = ['newer', 'damaged', 'conflict'].includes(status);
      failing = blocked || status === 'unavailable';
      revision = top?.revision || 0;
      lastSeal = top?.raw || null;
      const payload = top?.payload || { state: createAzwahState(), world: freshWorld(), settings: {} };
      return { ...copy(payload), status };
    },
    save(state, world, settings) {
      if (!loaded) return failed('load-required');
      if (blocked) return failed(status, true);
      let payload;
      try { payload = readPayload({ state, world, settings }); } catch { return failed('invalid'); }
      if (!payload) return failed('invalid');
      const store = getStorage(), result = scan(store);
      if (result.found === 'newer' || result.found === 'damaged' || result.found === 'conflict') {
        status = result.found;
        return failed(status, true);
      }
      if (result.found === 'unavailable') return failed('unavailable');
      const top = result.valid[0];
      if ((top?.revision || 0) !== revision || (top?.raw || null) !== lastSeal) {
        status = 'conflict';
        return failed('stale', true);
      }
      if (revision >= MAX_REVISION) return failed('revision-limit', true);
      let raw;
      try { raw = seal({ v: 1, revision: revision + 1, payload }); } catch { return failed('invalid'); }
      const checked = opened(raw);
      if (checked.kind !== 'valid' || checked.revision !== revision + 1) return failed('invalid');

      // Replace an absent, damaged or older slot first. Keep the latest old copy
      // until its replacement has been read back and verified.
      const order = [...result.rows].sort((a, b) => (a.revision || 0) - (b.revision || 0) || b.index - a.index);
      let durable = 0, interrupted = false;
      for (const row of order) {
        try { store.setItem(row.key, raw); } catch { /* the other slot may still be writable */ }
        let observed;
        try { observed = store.getItem(row.key); } catch { interrupted = true; break; }
        if (observed === raw && opened(observed).kind === 'valid') { durable++; continue; }
        // A broken storage implementation changed a slot but did not retain a
        // sound replacement. Do not risk the last good old slot as well.
        if (!durable && observed !== row.raw) { interrupted = true; break; }
      }
      if (!durable) return failed(interrupted ? 'verify' : 'write');
      revision++;
      lastSeal = raw;
      status = durable === 2 ? 'loaded' : 'recovered';
      failing = false;
      emit('azwah:saved', { revision, copies: durable });
      return true;
    },
    get failing() { return failing; },
    get blocked() { return blocked; },
  };
  return api;
}
