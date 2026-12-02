/**
 * Save data (localStorage is the source of truth; net.js mirrors it to the platform room best-effort).
 *   save.data = { v, id, chapter, beat, flags, settings, stats, done, unlocked, help, storyOffered }
 *   save.settings                       shortcut to data.settings
 *   save.commit()                       persist now (called at checkpoints/settings changes) → true when written; on failure it
 *                                       emits `save:failed` (never `save:committed`) and the next commit simply tries again
 *   save.reset()                        new journey (keeps settings, unlocked chapters, the "finished once" record)
 *   save.hasProgress                    a resumable journey exists (≠ finished the story once: `data.finished`, kept across resets)
 *   data.done                           the LAST journey ended (nothing to resume until a new beat is entered)
 */
export const STORY_KEY = 'hs1899.save.v1', STORY_BACKUP = 'hs1899.save.bak';
// phase 2 (save v2): chapter NUMBERS are unchanged (chapters/index.js); `chapter: 0` = nothing started yet (the first chapter
// in story order is not always 1: the cold open is number 6); `unlocked` counts story positions of ORDER = [6, 1, 2, 3, 7, 4, 5].
// v1 `unlocked` k meant chapters 1..k: mapped to the position count that keeps the same chapters open (ch4 open → the raid
// before it is open too). Kept in sync by a unit test.
export const V1_UNLOCKED = { 1: 2, 2: 3, 3: 4, 4: 6, 5: 7 };

export const DEFAULT_SETTINGS = {
  quality: 'auto',      // auto | low | medium | high
  master: 0.9, music: 0.7, sfx: 1, voice: 1,
  sens: 1, invertY: false,
  firasaToggle: false,  // false = hold, true = tap to toggle
  textScale: 1,
  haptics: true,
  // p4_combat: «قصة / متوازن / تحدٍّ» (E4-02 + C2-14) · «تقليل الاهتزاز» (C2-12: no camera shake) · dialogue (E4-06)
  difficulty: 'balanced', reduceShake: false, autoAdvance: false, textSpeed: 1,
};

function fresh() {
  return {
    v: 2,
    id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4),
    chapter: 0, beat: null,
    flags: {},
    cp: null,            // { beat, thirst, sips, flags } snapshot taken at the last beat start
    stats: { started: Date.now(), playSeconds: 0, retries: 0 },
    done: false,
    finished: false,     // the story was finished at least once (survives reset; unrelated to resuming)
    unlocked: 1,
    help: {},            // p4_combat E4-02: fight id → defeats (the help of that fight; a new journey starts empty, «تحدٍّ» clears it)
    storyOffered: false, // E4-02: «قصة» was offered once this journey (after a third defeat)
    settings: { ...DEFAULT_SETTINGS },
  };
}

/** The same migration is used for an on-device save and for a previewed export code. */
export function readStory(d) {
  if (!d || (d.v !== 1 && d.v !== 2)) return null;
  if (d.chapter !== undefined && (!Number.isInteger(d.chapter) || d.chapter < 0 || d.chapter > (d.v === 1 ? 5 : 7))) return null;
  if (d.beat != null && typeof d.beat !== 'string') return null;
  const base = fresh();
  const data = { ...base, ...d, settings: { ...base.settings, ...d.settings }, flags: { ...d.flags }, stats: { ...base.stats, ...d.stats } };
  if (d.done) data.finished = true;
  if (d.v === 1) {
    data.v = 2;
    data.unlocked = V1_UNLOCKED[Math.max(1, Math.min(5, d.unlocked || 1))];
    if (d.chapter === 1 && !d.beat && !d.done) data.chapter = 0;
  }
  return data;
}

export function createSave(G, sessionOnly = false) {
  let data = fresh();
  // The original duel uses the story keys in sessionStorage. Named trials get separate slots in the same tab.
  const suffix = typeof sessionOnly === 'string' ? '.' + sessionOnly : '';
  const key = STORY_KEY + suffix, backupKey = STORY_BACKUP + suffix;
  // reading and writing are independent: a store that refuses writes (quota, private mode) can still be read
  const store = () => { try { return sessionOnly ? window.sessionStorage : window.localStorage; } catch { return null; } };
  let failing = false, saved = null, newer = false;

  function load() {
    try {
      const st = store();
      saved = st?.getItem(key) ?? null;
      let d;
      try { d = JSON.parse(saved); } catch { /* try the previous journey below */ }
      newer = d?.v > 2;
      const loaded = readStory(d);
      if (loaded) data = loaded;
      else if (!newer) {
        const backup = readStory(JSON.parse(st?.getItem(backupKey) ?? null));
        if (backup) data = backup;
        else if (sessionOnly && !saved) {
          const story = JSON.parse(window.localStorage.getItem(STORY_KEY));
          if (story?.settings) Object.assign(data.settings, story.settings);
        }
      }
    } catch (e) { console.warn('[save] load failed', e); }
    return data;
  }
  /** @returns {boolean} true when the data really reached the store */
  function commit() {
    let err = null;
    try {
      const st = store();
      if (!st || newer || st.getItem(key) !== saved) throw new Error('storage changed or unavailable');
      const raw = JSON.stringify(data);
      st.setItem(key, raw);
      saved = raw;
    }
    catch (e) { err = e; }
    if (!err) { failing = false; G.events.emit('save:committed', data); return true; }
    console.warn('[save] write failed', err);
    const first = !failing; failing = true;                   // `first`: the start of a failure streak (one notice per streak)
    G.events.emit('save:failed', { error: String((err && err.name) || err), first });
    return false;
  }
  function reset() {
    const keep = { settings: data.settings, unlocked: data.unlocked, id: data.id, finished: data.finished };
    data = { ...fresh(), ...keep };
    commit();
  }
  return {
    load, commit, reset, readStory, backupKey,
    get data() { return data; },
    get settings() { return data.settings; },
    /** true when there is a journey worth "continue": a checkpoint exists, or a chapter was finished and the next one is waiting.
     *  A finished story (done, no checkpoint) is not resumable — but re-entering any chapter afterwards saves a checkpoint again. */
    get hasProgress() { return !!data.beat || (!data.done && data.chapter > 0); },
    /** the story was finished at least once */
    get finished() { return !!data.finished || !!data.done; },
    /** the last write failed (a later commit retries) */
    get failing() { return failing; },
  };
}
