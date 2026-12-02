// Loaded only for an owner-enabled release. All inputs are selected here; no save, free-form text,
// render/device identifier or tester line is accepted by the sender.
import { createLedger, eligible, osFamily, optionKey } from './count-ledger.js';
import { acknowledgeNotice, readPreference, stopped } from './count-preference.js';

const actions = ['interact','firasa','run','drink','pause','strike','guard','dodge'];
const bands = [17,20,25,33,50];
const readConfig = async () => {
  const response = await fetch('/tm.json', { credentials:'omit', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer' });
  return response.ok ? response.json() : null;
};
export async function startCounts(G) {
  const url = new URL(location.href), nav = navigator;
  const config = await readConfig();
  const check = cfg => eligible(cfg, url, G.opts.dev || G.opts.test, nav.globalPrivacyControl === true);
  if (!check(config) || !nav.locks || !window.localStorage || !window.sessionStorage) return;
  const mode = G.sys.world ? 'w' : 's';
  let available = true;
  function choice() {
    try { return readPreference(localStorage); } catch { return null; }
  }
  if (!choice()) return;
  G.net.available = true;
  function notice() {
    const opts = choice();
    if (!opts || opts.seen || stopped(localStorage, nav.globalPrivacyControl)) return;
    if (G.state.mode === 'title') G.events.emit('counts:notice', allowed => {
      if (acknowledgeNotice(localStorage, allowed, nav.globalPrivacyControl === true)) {
        refresh();
        Promise.resolve(nav.storage?.persist?.()).catch(() => {});
      }
    });
  }
  G.events.on('state:mode', ({ mode }) => { if (mode === 'title') queueMicrotask(notice); });
  G.events.on('counts:enabled', () => { refresh(); queueMicrotask(notice); });
  // A fixed local sampling choice per browser installation (shared across releases) avoids biased resampling on reload.
  const sampled = () => {
    const opts = choice();
    if (!opts?.seen || stopped(localStorage, nav.globalPrivacyControl)) return false;
    if (typeof opts.sampleDraw !== 'number') {
      opts.sampleDraw = Math.random();
      localStorage.setItem(optionKey, JSON.stringify(opts));
    }
    return opts.sampleDraw < config.sample;
  };
  let collecting = false;
  function refresh() {
    try { collecting = available && !nav.globalPrivacyControl && sampled(); }
    catch { collecting = false; }
  }
  refresh();
  notice();
  window.addEventListener('storage', e => { if (!e.key || e.key === optionKey) refresh(); });
  const ledger = createLedger({ mode, release:config.r, os:osFamily(nav), store:localStorage, session:sessionStorage, locks:nav.locks,
    enabled: () => collecting && available && nav.globalPrivacyControl !== true, send: async body => {
      const latest = await readConfig();
      if (!check(latest) || latest.r !== config.r) { collecting = available = G.net.available = false; return 503; }
      const opts = choice();
      if (!opts?.seen || stopped(localStorage, nav.globalPrivacyControl) || !(opts.sampleDraw < latest.sample)) return 503;
      return (await fetch('/api/t', {method:'POST',keepalive:true,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'text/plain'},body:JSON.stringify(body)})).status;
    } });
  let chapter, beat, inputSeen = false, worldControl = false, activeToday;
  G.net.checkpoint = (n,i) => { chapter = n; beat = i; ledger.mark('bs:' + n + ':' + i); };
  G.net.retry = () => { if (chapter != null) ledger.mark('rt:' + chapter + ':' + beat,false); };
  G.events.on('ui:start', e => {
    if (mode === 's' && !e.continue) ledger.storyStart(!!e.chapter);
  });
  G.events.on('beat:fail', G.net.retry);
  G.events.on('chapter:end', e => {
    ledger.mark('ce1:' + e.chapter);
    endSamples();
    // The final game:end that follows the last chapter must be in this flush too.
    queueMicrotask(() => ledger.flush());
  });
  G.events.on('game:end', () => { ledger.finishStory(); ledger.flush(); });
  G.events.on('combat:end', e => { if (e.result === 'defeat') ledger.defeat(); });
  G.events.on('gl:lost', () => { if (chapter != null) ledger.mark('cl:' + chapter,false); });
  G.events.on('world:milestone', ({id}) => {
    if (id === 'firstControl') worldControl = true;
    if (id === 'threeNights') ledger.mark('tn1');
    if (id === 'strayDone') ledger.activity();
  });
  // World auto-arrival has no Start press; K1w and K2w have no denominator on this entry.
  // The local tester log remains separate from this optional queue.
  const sampleFrames = Math.random() < (config.pfs ?? 1);
  const frames = new Float32Array(1024);
  let index = 0, n = 0, prev;
  function endSamples() {
    if (sampleFrames && chapter != null && n && G.quality.tier) {
      const sorted = frames.slice(0,n).sort(), tier = G.quality.tier[0];
      for (const [kind,p] of [['pf',.95],['p99',.99]]) {
        const ms = sorted[Math.min(n-1,Math.floor(p*n))];
        ledger.mark(kind+':'+chapter+':'+tier+':'+(bands.find(b => ms <= b) || 'gt50'),false);
      }
    }
    n = 0; index = 0; prev = undefined;
  }
  G.events.on('pause', () => { prev = undefined; });
  G.events.on('state:mode', () => { prev = undefined; });
  function resumed() {
    ledger.active();
    if (matchMedia('(display-mode: standalone)').matches) ledger.mark('hs1');
  }
  const dayNow = () => new Date().toDateString();
  G.loop.add({ update() {
    if (!collecting || nav.globalPrivacyControl || G.state.mode !== 'play' || G.input.locked || document.hidden) { prev = undefined; return; }
    if (!inputSeen && (G.input.moveMag > 0 || actions.some(G.input.pressed))) {
      inputSeen = true; activeToday = dayNow(); resumed();
      if (mode === 's' || worldControl) ledger.mark(mode === 'w' ? 'fiw1' : 'fi1');
    }
    if (sampleFrames) {
      const t = performance.now();
      if (prev != null && t > prev) {
        frames[index] = t - prev; index = (index + 1) % frames.length; n = Math.min(n + 1,frames.length);
      }
      prev = t;
    }
  } }, 1);
  const onHidden = () => { prev = undefined; ledger.hidden().then(() => ledger.flush()); };
  if ('visibilityState' in document) document.addEventListener('visibilitychange', () => {
    if (document.hidden) onHidden(); else if (inputSeen) resumed();
  });
  else window.addEventListener('pagehide', onHidden);
  window.setInterval(() => {
    if (inputSeen && G.state.mode === 'play' && !document.hidden && activeToday !== dayNow()) {
      activeToday = dayNow(); resumed();
    }
    ledger.flush();
  }, 120000);
  if (mode === 'w') window.addEventListener('pagehide', endSamples);
}
