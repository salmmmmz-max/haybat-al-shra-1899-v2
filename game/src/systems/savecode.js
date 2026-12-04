/** Portable progress. The codec, schema checks and replacement screen load only from Settings. */
import { encode, decode, TYPES } from './codec.js';
import { normalize, WORLD_VERSION, WORLD_KEY, PHASES, MAX_DAY } from './worldsave.js';
import { OPENING_STAGES } from './world-progress.js';

const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const fields = (obj, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(obj, k)).map(k => [k, obj[k]]));

const OPTIONS = {
  c2_ration: ['self', 'child', 'elder'],
  r_duel: ['spare', 'ransom'],
  c4_stranger: ['give', 'refuse'],
  'c5_words.r1': ['a', 'b', 'c'],
  'c5_words.r2': ['a', 'b', 'c'],
};
function validChoices(cp) {
  if (cp.choices === undefined) return true;
  if (!plain(cp.choices)) return false;
  return Object.entries(cp.choices).every(([prompt, key]) => {
    const stem = prompt.endsWith('.ask') ? prompt.slice(0, -4) : '';
    return stem.split('.')[0] === cp.beat && Object.hasOwn(OPTIONS, stem) &&
      OPTIONS[stem].some(option => key === stem + '.choice.' + option);
  });
}

const FLAG_KEYS = ['ration', 'raid', 'gaveWater', 'leftRifle', 'sawWolfPrint', 'jambiya', 'haybah'];
function flags(values) {
  const result = fields(values || {}, FLAG_KEYS);
  // Legacy saves may represent an unanswered choice with null. Let the director supply
  // its defaults, including 'self' for the ration. An unplayed raid explicitly uses null.
  for (const key of FLAG_KEYS) if (key !== 'raid' && result[key] == null) delete result[key];
  return result;
}
function validFlags(values) {
  return Object.entries(flags(values)).every(([key, value]) => {
    if (key === 'ration') return OPTIONS.c2_ration.includes(value);
    if (key === 'raid') return value === null || OPTIONS.r_duel.includes(value);
    if (key === 'haybah') return integer(value, 0, 4);
    return typeof value === 'boolean';
  });
}

export function storyPayload(data) {
  const copy = fields(data, ['v', 'chapter', 'beat', 'flags', 'cp', 'done', 'finished', 'unlocked', 'help', 'storyOffered']);
  if (copy.flags) copy.flags = flags(copy.flags);
  if (copy.cp) copy.cp = { ...fields(copy.cp, ['beat', 'thirst', 'sips', 'choices', 'step']), flags: flags(copy.cp.flags) };
  if (data.stats) copy.stats = fields(data.stats, ['playSeconds', 'retries']);
  return copy;
}
function worldPayload(data) { return fields(data, ['v', 'character', 'progress', 'world']); }
export function exportProgress(world, data) {
  return encode(world ? TYPES.world : TYPES.story, world ? worldPayload(data) : storyPayload(data));
}

function storySnapshot(value, readStory) {
  if (!integer(value.chapter, 0, value.v === 1 ? 5 : 7) ||
      (value.beat != null && (typeof value.beat !== 'string' || !value.chapter)) ||
      (value.unlocked != null && !integer(value.unlocked, 1, value.v === 1 ? 5 : 7)) ||
      (value.flags != null && !plain(value.flags)) || (value.help != null && !plain(value.help)) ||
      (value.stats != null && !plain(value.stats))) return null;
  for (const key of ['done', 'finished', 'storyOffered']) if (value[key] != null && typeof value[key] !== 'boolean') return null;
  const cp = value.cp;
  if (cp?.step !== undefined && (value.chapter !== 7 || cp.beat !== 'r_wadi' || !['pair', 'three', 'rescued'].includes(cp.step))) return null;
  if (cp != null && (!plain(cp) || !value.beat || cp.beat !== value.beat || !Number.isFinite(cp.thirst) ||
      cp.thirst < 0 || cp.thirst > 100 || !Number.isFinite(cp.sips) || cp.sips < -1 || !plain(cp.flags) || !validChoices(cp))) return null;
  if (!Object.entries(value.help || {}).every(([key, n]) => /^[a-z][a-z0-9._-]*$/i.test(key) &&
      !Object.hasOwn(Object.prototype, key) && integer(n, 0, Number.MAX_SAFE_INTEGER))) return null;
  if (!validFlags(value.flags) || !validFlags(cp?.flags)) return null;
  if (value.stats && Object.values(fields(value.stats, ['playSeconds', 'retries'])).some(n => !Number.isFinite(n) || n < 0)) return null;
  return readStory(storyPayload(value));
}

function worldSnapshot(value) {
  const p = value.progress;
  if (!plain(p) || !plain(value.world) || (!plain(value.character) && (value.character != null || p.stage != null)) ||
      !integer(p.day, 0, MAX_DAY) || !PHASES.includes(p.phase) ||
      (p.stage != null && p.stage !== 'legacy' && !OPENING_STAGES.includes(p.stage))) return null;
  const data = normalize(worldPayload(value));
  if (!data) return null;
  for (const key of ['active', 'last']) if (p.stray?.[key] && !data.progress.stray[key]) return null;
  if (p.camp?.active && !data.progress.camp.active) return null;
  for (const key of ['player', 'camel', 'wadha']) if (value.world[key] && !data.world[key]) return null;
  return data;
}

function inspectProgress(G, value) {
  const world = G.sys.world;
  if (!plain(value) || !Number.isInteger(value.v)) return { error: 'damaged' };
  if (value.v > (world ? WORLD_VERSION : 2)) return { error: 'newer' };
  const data = world ? worldSnapshot(value) : storySnapshot(value, G.save.readStory);
  return data ? { data } : { error: 'damaged' };
}
export async function readCode(G, text) {
  const world = G.sys.world;
  const decoded = await decode(text, { types: [world ? TYPES.world : TYPES.story] });
  return decoded.ok ? inspectProgress(G, decoded.value) : decoded;
}

const backupKey = G => G.sys.world ? WORLD_KEY + '.bak' : G.save.backupKey;
export function previousProgress(G, store) {
  try {
    const previous = JSON.parse(store.getItem(backupKey(G)));
    return inspectProgress(G, previous).data || null;
  } catch { return null; }
}

/** Persist the previous journey first. A rejected replacement leaves both the running game
 * and its previous backup intact. The world's own writer also guards its redundant copies. */
export function replaceProgress(G, next, store) {
  const world = G.sys.world, key = backupKey(G);
  const before = { ...(world ? world.data : G.save.data) };
  let oldBackup;
  try {
    oldBackup = store.getItem(key);
    store.setItem(key, JSON.stringify(before));
  } catch { return false; }
  let ok;
  if (world) ok = world.restore(next);
  else {
    Object.assign(G.save.data, next, { settings: before.settings, id: before.id,
      stats: { ...next.stats, started: before.stats.started },
      finished: !!(before.finished || next.finished), unlocked: Math.max(before.unlocked, next.unlocked) });
    ok = G.save.commit();
    if (!ok) Object.assign(G.save.data, before);
  }
  if (!ok) {
    try { if (oldBackup == null) store.removeItem(key); else store.setItem(key, oldBackup); } catch { /* the primary save was preserved */ }
  }
  return ok;
}
