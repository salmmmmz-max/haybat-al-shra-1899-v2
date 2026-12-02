// This record is separate from both journey saves. Changing it never shows or accepts a notice.
const KEY = 'hs1899.tm.v1';
// A denied write must still stop this document immediately, including a send awaiting its config.
const blocked = new WeakSet();

export function readPreference(store) {
  const raw = store.getItem(KEY);
  if (raw === null) return { v: 1, seen: false, pending: {} };
  try {
    const saved = JSON.parse(raw);
    if (saved?.v === 1 && typeof saved.seen === 'boolean' &&
        (saved.on === undefined || typeof saved.on === 'boolean')) return saved;
  } catch { /* an unreadable preference defaults to stopped */ }
  return { v: 1, on: false, seen: false, pending: {} };
}

export function stopped(store, gpc) {
  if (gpc || blocked.has(store)) return true;
  try { return readPreference(store).on === false; } catch { return true; }
}

function clearQueues(store) {
  for (const mode of ['s', 'w']) {
    const key = KEY + '.' + mode;
    const raw = store.getItem(key);
    if (!raw) continue;
    try {
      const data = JSON.parse(raw);
      data.queue = [];
      data.epoch = (data.epoch || 0) + 1;
      delete data.left;
      delete data.defeat;
      store.setItem(key, JSON.stringify(data));
    } catch { store.removeItem(key); }
  }
}

export function setSharing(store, allowed, gpc) {
  const allow = !!allowed && !gpc;
  if (!allow && store) blocked.add(store);
  let persisted = false;
  try {
    const saved = readPreference(store);
    if (allow && (blocked.has(store) || saved.on === false)) {
      // A denied opt-out may have left an old queue. Never send it when storage returns.
      clearQueues(store);
      saved.pending = {};
    }
    saved.on = allow;
    if (!allow) saved.pending = {};
    store.setItem(KEY, JSON.stringify(saved));
    persisted = true;
    if (!allow) clearQueues(store);
    blocked.delete(store);
    return true;
  } catch {
    if (!allow && store) {
      // Quota can reject writes but allow removal. Keep a persisted stop; otherwise remove the old permission.
      const staleKeys = [KEY + '.s', KEY + '.w'];
      if (!persisted) staleKeys.push(KEY);
      for (const key of staleKeys) {
        try { store.removeItem(key); } catch { /* the page-local stop still applies */ }
      }
    }
    return false;
  }
}

function respectBrowserPreference() {
  try {
    if (navigator.globalPrivacyControl === true && localStorage.getItem(KEY) !== null)
      setSharing(localStorage, false, true);
  } catch { /* blocked storage; this version sends no counts */ }
}

export function acknowledgeNotice(store, allowed, gpc) {
  if (!setSharing(store, allowed, gpc)) return false;
  try {
    const saved = readPreference(store);
    saved.seen = true;
    store.setItem(KEY, JSON.stringify(saved));
    return true;
  } catch { return false; }
}

if (typeof navigator !== 'undefined' && navigator.globalPrivacyControl === true) respectBrowserPreference();
