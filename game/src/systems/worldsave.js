/**
 * The world save `hs1899.world.v1` (S1-WORLD item 5, study §5.2) — separate from the story save `hs1899.save.v1`, which the world
 * entry never writes. Two copies (`hs1899.world.v1`, `hs1899.world.v1.b`), each sealed with a CRC-32 of its JSON; every save writes
 * both; a load takes the newest copy whose seal holds (a damaged copy falls back to the other, a missing or damaged pair starts fresh).
 * No wall clock and no identifier in it: copies are ordered by a save counter (`seq`).
 *   data = { v: 3, seq, profile: { settings }, character: { name, preset }, progress: see world-progress.js,
 *            world: { player, camel, wadha } }     (each place is { x, z, yaw } or null)
 *   createWorldSave({ store, events, defaults }) → { data, load() → { from: 'a'|'b'|'fresh', damaged: ['a'|'b'], newer }, save(reason) → bool,
 *     failing, last }
 *   A copy with a sound seal but a NEWER version (v > WORLD_VERSION: written by a later build) is not
 *   damaged and is never overwritten: this page plays from the newest readable copy (or fresh) without saving (save() → false,
 *   world:saveFailed once), so going back to an older build cannot wipe a newer save.
 *   v1/v2 migrate to v3 without changing storage keys. Older pages refuse to overwrite v3.
 *   seal(obj) → string · unseal(string, defaults) → obj | null · normalize(obj, defaults) → a clean v3 object | null · freshWorld()
 *   defaults: the settings object whose keys and value types a saved settings block may carry (core/save.js DEFAULT_SETTINGS or the
 *   live settings — passed in: this module imports nothing the boot bundle has)
 * Events: world:saved { reason, seq } · world:saveFailed { reason, error, first }.
 */
import { crc32Text, hex8 } from './crc32.js';
import { freshProgress, readSliceProgress } from './world-progress.js';
import { readCamp } from './camp-progress.js';
import { readGuestNights } from './guest-nights.js';

export const WORLD_VERSION = 3;
export const WORLD_KEY = 'hs1899.world.v1';
export const COPY_KEYS = [WORLD_KEY, WORLD_KEY + '.b'];
export const PHASES = ['night', 'morning'];          // S1: the arrival night, then each morning after a sleep (S3 adds the rest)
export const MAX_DAY = 999;

export function freshWorld() {
  return {
    v: WORLD_VERSION, seq: 0,
    profile: { settings: null },                      // this entry's settings (null: start from the story's, read only)
    character: { name: '', preset: 0 },
    progress: freshProgress(),
    world: { player: null, camel: null, wadha: null },
  };
}

const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const place = p => { if (!p || typeof p !== 'object') return null; const x = num(p.x, -5000, 5000), z = num(p.z, -5000, 5000), yaw = num(p.yaw, -100, 100); return x === null || z === null ? null : { x, z, yaw: yaw || 0 }; };
const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);

/** Read v1/v2/v3, checking known fields and migrating to the current format. */
export function normalize(o, defaults = {}) {
  if (!plain(o) || ![1, 2, WORLD_VERSION].includes(o.v)) return null;
  if (o.progress?.camp != null && !readCamp(o.progress.camp)) return null;
  if (o.progress?.guest != null && !readGuestNights(o.progress.guest)) return null;
  const w = freshWorld();
  w.seq = num(o.seq, 0, 2 ** 52) || 0;
  if (plain(o.profile) && plain(o.profile.settings)) {
    const s = {}, src = o.profile.settings;
    for (const k in defaults) if (k in src && typeof src[k] === typeof defaults[k]) s[k] = src[k];
    if (typeof src.fps === 'number') s.fps = src.fps;
    for (const k of ['camFollow', 'reduceMotion']) if (typeof src[k] === 'boolean') s[k] = src[k];
    w.profile.settings = s;
  }
  if (plain(o.character)) {
    if (typeof o.character.name === 'string') w.character.name = o.character.name.slice(0, 24);
    if (Number.isInteger(o.character.preset) && o.character.preset >= 0 && o.character.preset <= 2) w.character.preset = o.character.preset;
  }
  const p = o.progress;
  if (plain(p)) {
    const day = num(p.day, 0, MAX_DAY); if (day !== null) w.progress.day = Math.floor(day);
    if (PHASES.includes(p.phase)) w.progress.phase = p.phase;
    w.progress.standing = num(p.standing, -1000, 1000) || 0;
    readSliceProgress(w.progress, p);
  }
  if (plain(o.world)) { w.world.player = place(o.world.player); w.world.camel = place(o.world.camel); w.world.wadha = place(o.world.wadha); }
  return w;
}
export const seal = o => { const j = JSON.stringify(o); return hex8(crc32Text(j)) + j; };
/** the parsed object of a copy whose seal holds (any version) — null when damaged */
function opened(s) {
  if (typeof s !== 'string' || s.length < 10 || !/^[0-9a-f]{8}\{/.test(s)) return null;
  const j = s.slice(8);
  if (hex8(crc32Text(j)) !== s.slice(0, 8)) return null;
  try { return JSON.parse(j); } catch { return null; }
}
export function unseal(s, defaults) { const o = opened(s); return o ? normalize(o, defaults) : null; }
/** a sealed copy of a later version than this build reads */
export const isNewer = s => { const o = opened(s); return plain(o) && typeof o.v === 'number' && o.v > WORLD_VERSION; };

export function createWorldSave({ store = () => { try { return window.localStorage; } catch { return null; } }, events = null, defaults = {}, copyKeys = COPY_KEYS } = {}) {
  let data = freshWorld(), failing = false, newer = false, lastSeq = 0;
  const ws = {
    get data() { return data; },
    get failing() { return failing; },
    last: null,                                      // what the last load found (tests, the tester line never sees it)
    load() {
      const st = store(), got = [], damaged = [];
      copyKeys.forEach((k, i) => {
        let raw = null; try { raw = st ? st.getItem(k) : null; } catch { raw = null; }
        if (raw == null) return;
        const o = unseal(raw, defaults); if (o) got.push({ o, from: i ? 'b' : 'a' }); else if (isNewer(raw)) newer = true; else damaged.push(i ? 'b' : 'a');
      });
      got.sort((a, b) => b.o.seq - a.o.seq);
      data = got.length ? got[0].o : freshWorld();
      lastSeq = data.seq;
      ws.last = { from: got.length ? got[0].from : 'fresh', damaged, seq: data.seq, newer };
      return ws.last;
    },
    /** write both copies (seq + 1) → true when at least one reached the store */
    save(reason = 'manual') {
      let ok = 0, err = null;
      const st = store();
      // Another tab may have saved since load(). A hide/menu write from a stale
      // tab must not undo a reward, a finished activity or a newer save format.
      if (!newer && st) {
        try {
          for (const key of copyKeys) {
            const copy = opened(st.getItem(key));
            if (copy?.v > WORLD_VERSION) newer = true;
            else if ([1, 2, WORLD_VERSION].includes(copy?.v) && Number.isSafeInteger(copy.seq) && copy.seq > lastSeq) err = 'stale';
          }
        } catch (e) { err = e; }
      }
      if (newer) err = 'newer';                      // a later build's save is on this device: never overwritten from here
      else if (!err) {
        data.seq = lastSeq + 1;
        const s = seal(data);
        for (const k of copyKeys) { try { if (!st) throw new Error('storage unavailable'); st.setItem(k, s); ok++; } catch (e) { err = e; } }
      }
      if (ok) { lastSeq = data.seq; failing = false; if (events) events.emit('world:saved', { reason, seq: data.seq }); return true; }
      const first = !failing; failing = true;
      if (events) events.emit('world:saveFailed', { reason, error: String((err && err.name) || err), first });
      return false;
    },
    /** a new world (keeps this device's settings) */
    reset() { const s = data.profile.settings; data = freshWorld(); data.profile.settings = s; },
  };
  return ws;
}
