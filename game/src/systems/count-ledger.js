import { allowedKey, isoWeek, WEEK_MS } from './count-keys.js';
import { stopped } from './count-preference.js';

export const optionKey = 'hs1899.tm.v1';
export const ledgerKey = mode => optionKey + '.' + mode;
const dayMs = 86400000;
export function osFamily(nav) {
  if (/iPad|iPhone|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)) return 'ios';
  return /Android/.test(nav.userAgent) ? 'android' : 'other';
}
export function eligible(config, url, dev, gpc) {
  return !dev && !gpc && config?.enabled === true && config.consent === 'optout' &&
    Number.isInteger(config.r) && config.r >= 0 && config.r <= 999 &&
    Number.isFinite(config.sample) && config.sample > 0 && config.sample <= 1 &&
    (config.pfs === undefined || (Number.isFinite(config.pfs) && config.pfs >= 0 && config.pfs <= 1)) &&
    Array.isArray(config.hosts) && config.hosts.includes(url.host) && url.protocol === 'https:' &&
    !['localhost','127.0.0.1','[::1]'].includes(url.hostname) && !url.hostname.endsWith('.localhost') &&
    !url.pathname.includes('/harness') && !['test','try','dev','tester','perf','ch','beat'].some(k => url.searchParams.has(k));
}
function dayNumber(ms) {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / dayMs;
}

// One origin-wide Web Lock serializes each short read/modify/write. The asynchronous request has a
// separate non-queuing lock so play and opt-out never wait for the network. Neither lock is an identifier.
export function createLedger({ mode, store, session, locks, enabled, send, os, release, now = Date.now }) {
  const key = ledgerKey(mode), sidKey = key + '.session';
  let dropped = 0;
  function permitted() {
    if (!enabled() || stopped(store, false)) return false;
    const opt = JSON.parse(store.getItem(optionKey) || 'null');
    return opt?.v === 1 && opt.seen === true && opt.on !== false;
  }
  function withState(change, create = true) {
    return locks.request(optionKey, () => {
      if (!permitted()) return;
      const t = now();
      let state = JSON.parse(store.getItem(key) || 'null');
      if (!state && !create) return;
      if (!state) state = { wk: isoWeek(t), day: dayNumber(t), firsts: {}, queue: [], sessions: 0, last: null };
      const kept = state.queue.filter(item => t - item.at < WEEK_MS);
      state.queue = kept;
      let sid = Number(session.getItem(sidKey));
      if (!sid || sid > state.sessions) { sid = ++state.sessions; session.setItem(sidKey, String(sid)); }
      const result = change(state, t, sid);
      if (permitted()) store.setItem(key, JSON.stringify(state));
      return result;
    }).catch(() => undefined);  // blocked storage, lock or corrupt record: fail closed
  }
  function add(state, t, k, once) {
    if (!allowedKey(mode,k) || (once && state.firsts[k])) return false;
    if (once) state.firsts[k] = 1;
    // Keep a separate expiry per batch; new activity cannot extend the age of an older count.
    let bucket = state.queue.at(-1);
    if (!bucket || bucket.at !== t || bucket.r !== release) { bucket = { at: t, r: release, k: {} }; state.queue.push(bucket); }
    bucket.k[k] = (bucket.k[k] || 0) + 1;
    return true;
  }
  const mark = (k, once = true) => withState((s,t) => add(s,t,k,once));
  function active() {
    return withState((s,t,sid) => {
      const age = dayNumber(t) - s.day;
      if ([1,7,30].includes(age)) add(s,t,'rd:' + age,true);
      if (age === 1 && mode === 's' && s.firsts.st1 && !s.firsts.fin0) add(s,t,'k4s',true);
      // An in-session reload or a brief app switch does not turn a previous loss into an exit.
      if (s.left?.sid === sid) delete s.left;
      else if (s.left) { add(s,t,'dfx',false); delete s.left; }
    });
  }
  function storyStart(replay) {
    return withState((s,t) => {
      if (s.firsts.ge1) add(s,t,'k5s',true);
      if (!replay && add(s,t,'st1',true)) { s.day = dayNumber(t); s.wk = isoWeek(t); }
    });
  }
  function finishStory() {
    return withState((s,t) => {
      if (add(s,t,'ge1',true) && s.firsts.st1 && dayNumber(t) === s.day) add(s,t,'fin0',true);
    });
  }
  function activity() {
    return withState((s,t,sid) => {
      if (sid === 1) add(s,t,'ac1',true);
      else if (s.firsts.ac1) add(s,t,'k5w',true);
    });
  }
  function defeat() {
    return withState((s,t,sid) => { add(s,t,'df',false); s.defeat = { at: t, sid }; });
  }
  function hidden() {
    return withState((s,t,sid) => {
      if (s.defeat?.sid === sid && t >= s.defeat.at && t - s.defeat.at <= 60000) s.left = { sid };
    }, false);
  }
  function flush() {
    return locks.request(key + '.send', { ifAvailable: true }, async lock => {
      if (!lock) return;
      const packet = await withState((s,t) => {
        if (!s.queue.length || (s.last !== null && t - s.last < 30000)) return;
        const k = {}, claims = [];
        const batchRelease = s.queue[0].r ?? release;
        for (const bucket of s.queue) {
          if ((bucket.r ?? release) !== batchRelease) continue;
          const take = {};
          for (const [name,n] of Object.entries(bucket.k)) {
            if (!allowedKey(mode,name) || !Number.isInteger(n) || n < 1) continue;
            if (k[name] === undefined && Object.keys(k).length >= 40) continue;
            const count = Math.min(20 - (k[name] || 0), n);
            if (count) { take[name] = count; k[name] = (k[name] || 0) + count; }
          }
          if (Object.keys(take).length) claims.push([bucket.at,take]);
        }
        if (!Object.keys(k).length) return;
        const body = {v:1,m:mode,r:batchRelease,os,c:s.wk,k};
        if (new TextEncoder().encode(JSON.stringify(body)).length > 2048) return;
        s.last = t;
        return { body, epoch: s.epoch || 0, claims };
      }, false);
      if (!packet || !permitted()) return;
      let status;
      try { status = await send(packet.body); } catch { return; }
      if (!(status >= 200 && status < 300) && status !== 400) return;
      if (status === 400) dropped++;
      await withState(s => {
        // An opt-out deletes the ledger. A later opt-in starts with a fresh send clock.
        if ((s.epoch || 0) !== packet.epoch) return;
        // A count can expire while offline or arrive while this send is in flight.
        const claims = new Map(packet.claims);
        for (const bucket of s.queue) {
          if ((bucket.r ?? release) !== packet.body.r) continue;
          const take = claims.get(bucket.at);
          if (!take) continue;
          for (const [key,n] of Object.entries(take)) {
            bucket.k[key] -= n;
            if (!(bucket.k[key] > 0)) delete bucket.k[key];
          }
        }
        s.queue = s.queue.filter(b => Object.keys(b.k).length);
      });
    }).catch(() => undefined);
  }
  return { mark, active, storyStart, finishStory, activity, defeat, hidden, flush,
    get droppedBatches() { return dropped; } };
}
