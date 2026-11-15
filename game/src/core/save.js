/**
 * Save data (localStorage is the source of truth; net.js mirrors it to the platform room best-effort).
 *   save.data = { v, id, chapter, beat, flags, settings, stats, done, unlocked }
 *   save.settings                       shortcut to data.settings
 *   save.commit()                       persist now (debounced writes are not needed: called at checkpoints/settings changes)
 *   save.reset()                        new journey (keeps settings and unlocked chapters)
 */
const KEY = 'hs1899.save.v1';

export const DEFAULT_SETTINGS = {
  quality: 'auto',      // auto | low | medium | high
  master: 0.9, music: 0.7, sfx: 1, voice: 1,
  sens: 1, invertY: false,
  firasaToggle: false,  // false = hold, true = tap to toggle
  textScale: 1,
  haptics: true,
};

function fresh() {
  return {
    v: 1,
    id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4),
    chapter: 1, beat: null,
    flags: {},
    cp: null,            // { beat, thirst, sips, flags } snapshot taken at the last beat start
    stats: { started: Date.now(), playSeconds: 0, retries: 0 },
    done: false,
    unlocked: 1,
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function createSave(G) {
  let data = fresh();
  let storage = null;
  try { storage = window.localStorage; const t = '__hs_t'; storage.setItem(t, '1'); storage.removeItem(t); } catch { storage = null; }

  function load() {
    if (!storage) return data;
    try {
      const raw = storage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && d.v === 1) {
          data = { ...fresh(), ...d, settings: { ...DEFAULT_SETTINGS, ...(d.settings || {}) }, flags: { ...(d.flags || {}) }, stats: { ...fresh().stats, ...(d.stats || {}) } };
        }
      }
    } catch (e) { console.warn('[save] load failed', e); }
    return data;
  }
  function commit() {
    if (storage) { try { storage.setItem(KEY, JSON.stringify(data)); } catch (e) { console.warn('[save] write failed', e); } }
    G.events.emit('save:committed', data);
  }
  function reset() {
    const keep = { settings: data.settings, unlocked: data.unlocked, id: data.id };
    data = { ...fresh(), ...keep };
    commit();
  }
  return {
    load, commit, reset,
    get data() { return data; },
    get settings() { return data.settings; },
    /** true when there is progress worth "continue" */
    get hasProgress() { return !!data.beat || data.chapter > 1; },
  };
}
