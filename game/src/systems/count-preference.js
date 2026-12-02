// This record is separate from both journey saves. Changing it never shows or accepts a notice.
const KEY = 'hs1899.tm.v1';

function read(store) {
  const raw = store.getItem(KEY);
  if (raw === null) return { v: 1, seen: false, pending: {} };
  try {
    const saved = JSON.parse(raw);
    if (saved?.v === 1 && typeof saved === 'object' && !Array.isArray(saved)) return saved;
  } catch { /* an unreadable preference defaults to stopped */ }
  return { v: 1, on: false, seen: false, pending: {} };
}

export function stopped(store, gpc) {
  if (gpc) return true;
  try { return read(store).on === false; } catch { return true; }
}

export function setSharing(store, allowed, gpc) {
  try {
    const saved = read(store);
    saved.on = !!allowed && !gpc;
    if (!saved.on) saved.pending = {};
    store.setItem(KEY, JSON.stringify(saved));
    if (!saved.on) {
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
    return true;
  } catch { return false; }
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
    const saved = read(store);
    saved.seen = true;
    store.setItem(KEY, JSON.stringify(saved));
    return true;
  } catch { return false; }
}

if (typeof navigator !== 'undefined' && navigator.globalPrivacyControl === true) respectBrowserPreference();
