#!/usr/bin/env node
/**
 * P7-TIMING sync test. Exit 0 = pass. One JSON line { gate: 'sync', pass, items } on stdout (verify_checks style), the table on stderr,
 * the full record in game/.cache/sync/<label>.json.
 *   node tools/check_sync.cjs [--label before|after] [--only walk,run,…] [--seed s]      (needs the dev harness: node tools/build.mjs --dev --harness)
 * The real game in the dev harness (harness/sync.js), headless, sim time stepped at 1/60 s: scripted fights (Dhari's combo, a raider's
 * blows taken / blocked / parried / dodged, the counter, a knock-down and get-up, the leader's charge and shove, the foe's fall and
 * yield), a walk and a run, a raider walking past, a ride (mount, walk, pace, gallop, dismount: the camel's kneel and rise), a free
 * camel, the ridge wolf's duel (staff, a bite, the kick win), the torch wave (a whiff, the jambiya win), the matchlock, a raider's shot,
 * a knock-down outside a fight, the thirst collapse and a camel's bellow.
 *   contacts  harness/sync.js's observer (independent of the game's own contact events): every action at weight ≥ 0.5 crossing a marker
 *             of manifest.markers (tools/sound_markers.mjs), its time interpolated inside the tick; the camel's knees / hocks reaching the
 *             sand; the torch arm's procedural peak; Dhari reaching the saddle / landing.
 *             BONES (fix stage: the marker observer reads the same markers and camel phase model as the game, so a marker or solver error
 *             passed it at 0 ms): the steps (A1 A2 A5) = a foot's ground contact on the actor's own bones (after a swing, the ankle or the toe
 *             within 1.5 cm of the stance it lands on — its lowest in the next 0.35 s —, interpolated in the tick; counted over the steady
 *             gait: the first / last 0.45 s of a walk or run blend with standing, whose own stance height differs — those are A*e, info); the camel pads (A9 A9b) = each solver pad's height back on the sand (≤ 3 mm after > 12 mm: a pad
 *             that barely leaves the sand as she sets off makes no step);
 *             the kick (B23) = the speed peak of Dhari's right foot about his root; the duel wolf's paws stay on the clip markers of its
 *             heaviest gait (A10; A10b = the paw bones, info: a paw settles over ≈ 30 ms and the skinned gaits blend, ±20 ms is not decidable); the get-up's plants (B16) = the named foot within 1.5 cm
 *             of its rest (its lowest in the next 0.2 s), never before the clip's own marker (a placement ends the foot's movement)
 *   sounds    AudioBufferSourceNode.start patched before the page loads (the game's AudioContext is an OfflineAudioContext that never
 *             renders: its clock stays 0, so a start at `when` is `when` s after the tick that asked for it): file id (decodeAudioData
 *             tagged with the manifest id), start, buffer offset / duration, rate, the voice's pan; each sound's PEAK = the loudest 10 ms
 *             frame of the window it plays, measured on the buffer Chrome decoded (encoder delay included), divided by the rate
 * Per sheet row (docs REFERENCE-SHEET A–F): offset = start + peak − contact (ms; median and worst), sounds per contact, unmatched sounds,
 * doubles (two sounds of one kind on one actor within 80 ms — the same file twice counts: fix stage). Pass (contact-bound rows): |offset| ≤
 * 20 ms for every matched sound, step counts = foot plants ± 0, no sound without its event, no double; B15d: one hurt grunt of Dhari's per
 * blow (none within 0.3 s of another). Also: Chrome's decoded peak vs the manifest's pk (ffmpeg) per file.
 */
'use strict';
const fs = require('fs'), path = require('path');
const W = require('./perf/_ws.cjs');
const GAME = W.GAME;
const A = process.argv.slice(2), opt = k => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : null; };
const LABEL = opt('label') || 'run', ONLY = opt('only') ? opt('only').split(',') : null, SEED = opt('seed');   // (--seed s: harness/sync.js's other RNG stream; none = the default one)
const log = (...a) => console.error(...a);

const INIT = `(() => {
  const SR = 44100;
  // (fix stage: the context's clock follows the game's — its own never runs, and a voice scheduled ahead read as 'not started' forever)
  window.AudioContext = function () { const C = new OfflineAudioContext(2, SR * 2, SR); Object.defineProperty(C, 'state', { get: () => 'running' }); Object.defineProperty(C, 'currentTime', { get: () => { const H = window.__harness; return H && H.G ? H.G.time.now : 0; } }); C.resume = () => Promise.resolve(); C.suspend = () => Promise.resolve(); window.__hsCtx = C; return C; };
  window.webkitAudioContext = window.AudioContext;
  const idOf = new WeakMap(), dataId = new WeakMap(); window.__hsDataId = dataId; window.__hsIdOf = idOf;
  const dec0 = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (data, ok, err) {
    const id = dataId.get(data);
    const p = dec0.call(this, data, b => { if (id) idOf.set(b, id); if (ok) ok(b); }, e => { if (err) err(e); });
    return p.then(b => { if (id) idOf.set(b, id); return b; });
  };
  const edges = new WeakMap(), con0 = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (d, ...r) { let a = edges.get(this); if (!a) edges.set(this, a = []); a.push(d); return con0.call(this, d, ...r); };
  const S = window.__hsSounds = [];
  const start0 = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, dur) {
    const H = window.__harness, G = H && H.G, b = this.buffer;
    let gain = null, pan = null; const g = (edges.get(this) || [])[0];
    if (g && g.gain) { gain = g.gain.value; const pn = (edges.get(g) || []).find(n => n.pan); if (pn) pan = pn.pan.value; }
    this.__hsI = S.length;
    S.push({ who: this.hsWho || null, cue: this.hsCue || null, cn: this.hsN || 0, li: this.hsL || 0, off: this.hsOff || 0, id: b ? (idOf.get(b) || null) : null, gt: G ? G.time.now : 0, ct: this.context.currentTime, when, offset: offset || 0, dur: dur === undefined ? null : dur, rate: this.playbackRate.value, gain, pan, loop: !!this.loop, buf: b });
    const sr = this; live.push({ s: sr, end: S[S.length - 1].gt + Math.max(0, when - this.context.currentTime) + ((dur === undefined || dur === null ? (b ? b.duration - (offset || 0) : 0) : dur) / (this.playbackRate.value || 1)) });
    return start0.call(this, when, offset, dur);
  };
  // the context never renders: a voice 'ends' (its onended runs, its slot frees) once its buffer has played in game time
  const live = [];
  window.__hsTick = () => { const G = window.__harness && window.__harness.G; if (!G) return; const t = G.time.now; for (let i = live.length - 1; i >= 0; i--) if (t >= live[i].end || live[i].s.__hsStopped) { const s = live[i].s; live.splice(i, 1); if (s.onended) try { s.onended(); } catch (e) { /* ignore */ } } };
  const stop0 = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.stop = function (when) { this.__hsStopped = true; const e = S[this.__hsI]; if (e && this.__hsI !== undefined && (when === undefined || when <= e.when + 1e-6) && e.ct + 0 < e.when + 1e-6) { const H = window.__harness, G = H && H.G; if (!G || G.time.now < e.gt + Math.max(0, e.when - e.ct) - 1e-6) e.cancelled = true; } return stop0.apply(this, arguments); };
  /** loudest 10 ms frame (1 ms hop) of a buffer window [a, a + d] → its centre, s after a */
  const envs = new WeakMap();
  window.__hsPeak = (b, a, d) => {
    let e = envs.get(b);
    if (!e) { const x = b.getChannelData(0), sr = b.sampleRate, hop = Math.round(sr / 1000), W = Math.round(sr / 100); e = []; for (let i = 0; i + W <= x.length; i += hop) { let s = 0; for (let k = 0; k < W; k++) s += x[i + k] * x[i + k]; e.push(s); } envs.set(b, e); }
    const j0 = Math.max(0, Math.round(a * 1000)), j1 = d === null ? e.length : Math.min(e.length, Math.round((a + d) * 1000));
    let jm = j0; for (let j = j0; j < j1; j++) if (e[j] > e[jm]) jm = j;
    return (jm - j0 + 5) / 1000;
  };
})();`;

(async () => {
  const { chromium } = W.playwright();
  const { createServer } = await import(path.join(GAME, 'tools/serve.mjs'));
  const server = createServer(); await new Promise(r => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 } });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e).slice(0, 300)));
  await page.goto(`${base}/${W.HARNESS}/harness.html?m=sync&test=1&q=low${SEED ? '&seed=' + encodeURIComponent(SEED) : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__harness && (window.__harness.ready || window.__harness.error)', null, { timeout: 300000 });
  const herr = await page.evaluate(() => window.__harness.error);
  if (herr) { log('harness error', herr); process.exit(2); }
  const scenes = await page.evaluate(async () => {
    const G = window.__harness.G, ad = G.assets.audioData.bind(G.assets);
    G.assets.audioData = id => { const d = ad(id); if (d) window.__hsDataId.set(d, id); return d; };
    G.audio.trace = true; G.audio.unlock();
    let last = -1; for (let k = 0; k < 400; k++) { await new Promise(r => setTimeout(r, 50)); const b = G.audio.pcmBytes; if (b === last && b > 0) break; last = b; }
    return window.__harness.api.scenes;
  });
  const run = ONLY ? scenes.filter(s => ONLY.includes(s)) : scenes;
  for (const s of run) { const t0 = Date.now(); const r = await page.evaluate(n => window.__harness.api.run(n), s); log(`scene ${s}: ${(r.t1 - r.t0).toFixed(1)} game-s in ${((Date.now() - t0) / 1000).toFixed(1)} s${r.error ? ' ERROR ' + r.error : ''}`); }
  const rec = await page.evaluate(() => {
    const G = window.__harness.G, L = window.__harness.api.log, man = G.assets.manifest.audio;
    const sounds = window.__hsSounds.filter(s => !s.cancelled).map(s => ({ who: s.who, cue: s.cue, cn: s.cn, li: s.li, off: s.off, id: s.id, gt: s.gt, start: s.gt + Math.max(0, s.when - s.ct), offset: s.offset, dur: s.dur, rate: s.rate, gain: s.gain, pan: s.pan, loop: s.loop,
      peak: s.buf && !s.loop ? window.__hsPeak(s.buf, s.offset, s.dur) / (s.rate || 1) : 0 }));
    // Chrome's decode vs the manifest's pk (ffmpeg): every one-shot buffer seen
    const seen = new Map(); for (const s of window.__hsSounds) if (s.buf && s.id && !seen.has(s.id)) seen.set(s.id, s.buf);
    const pkdiff = []; for (const [id, b] of seen) if (man[id] && man[id].pk !== undefined) pkdiff.push([id, Math.round(window.__hsPeak(b, 0, null) * 1000) - man[id].pk]);
    return { ...L, sounds, cancelled: window.__hsSounds.filter(s => s.cancelled).length, pkdiff, stats: G.audio.stats, errors: window.__hs ? window.__hs.errors : [] };
  });
  await browser.close(); server.close();
  rec.pageErrors = errors;
  const res = analyse(rec); printTable(res);
  if (res.pkdiff.length) log('Chrome decode vs manifest pk (ms):', JSON.stringify(res.pkdiff));
  log(`cancelled before they started (announced contacts that did not happen): ${rec.cancelled} · Chrome decode vs manifest pk: max ${res.pkMax} ms · layers of one event: worst ${res.layerDev} ms (${res.layerWorst}) · voices: ${JSON.stringify(res.stats)}`);
  fs.mkdirSync(path.join(GAME, '.cache/sync'), { recursive: true });
  fs.writeFileSync(path.join(GAME, '.cache/sync', LABEL + '.json'), JSON.stringify({ label: LABEL, res, rec }, null, 1));
  const pass = res.rows.every(r => r.pass !== false) && errors.length === 0 && Math.abs(res.layerDev) <= 20;
  console.log(JSON.stringify({ gate: 'sync', pass, label: LABEL, items: Object.fromEntries(res.rows.map(r => [r.id, { pass: r.pass, n: r.n, sounds: r.sounds, med: r.med, worst: r.worst, ratio: r.ratio, extra: r.extra, doubles: r.doubles }])), pkMaxDiffMs: res.pkMax, errors }));
  process.exit(pass ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });

// ------------------------------------------------------------------------------------------------ analysis
function analyse(R) {
  const scene = n => R.scenes.find(s => s.name === n);
  const inScene = (n, t) => { const s = scene(n); return s && t >= s.t0 && t <= s.t1 + 0.5; };
  const arrival = s => s.start + s.peak;
  const ev = (n, f) => R.events.filter(e => e.n === n && (!f || f(e)));
  const hero = s => (s.who ? s.who === 'hero' : s.pan === null || Math.abs(s.pan) <= 0.1001);   // (P7 voices name their actor)
  const rx = re => s => re.test(s.id || '');
  const rows = [];
  /**
   * one sheet row: contacts (game times + tags) vs sounds; each contact takes the nearest unused sound arriving within ±win s;
   * contact-bound rows pass when every matched |offset| ≤ 20 ms, counts match (count rows), nothing unmatched, no double
   */
  function row(id, label, scn, contacts, sounds, o = {}) {
    const S = sounds.filter(s => inScene(scn, s.start)), used = new Set(), cused = new Set(), offs = [];
    // contacts of one actor within 80 ms are one sound (the brief's no-double rule: a pace couplet)
    const Cs = []; for (const c of contacts.filter(c => inScene(scn, c.t)).sort((a, b) => a.t - b.t)) { const p = Cs.find(q => q.who === c.who && Math.abs(q.t - c.t) < 0.08); if (!p) Cs.push(c); }
    const win = o.win || 0.35, pairs = [];
    // the closest pairs first (a free-running stream is measured against its nearest contact; each contact / sound used once)
    const at = o.start ? (s => s.start) : arrival;
    for (let j = 0; j < Cs.length; j++) for (let i = 0; i < S.length; i++) { const d = at(S[i]) - Cs[j].t; if (Math.abs(d) <= win) pairs.push([Math.abs(d), d, i, j]); }
    pairs.sort((a, b) => a[0] - b[0]);
    const bad = [];
    for (const [, d, i, j] of pairs) { if (used.has(i) || cused.has(j)) continue; used.add(i); cused.add(j); offs.push(Math.round(d * 1000)); if (Math.abs(d) > 0.02) bad.push({ c: +Cs[j].t.toFixed(3), f: Cs[j].f || null, s: +at(S[i]).toFixed(3), off: Math.round(d * 1000) }); }
    Cs.forEach((c, j) => { if (!cused.has(j)) bad.push({ c: +c.t.toFixed(3), f: c.f || null, s: null }); });
    S.forEach((x, i) => { if (!used.has(i)) bad.push({ c: null, s: +at(x).toFixed(3), id: x.id }); });
    const extra = S.length - used.size;
    // doubles: two of this row's sounds starting within 80 ms of each other (one actor: by pan within 0.05)
    let doubles = 0; for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) if (Math.abs(arrival(S[j]) - arrival(S[i])) < 0.08 && (S[i].who || '') === (S[j].who || '') && (S[i].pan === null || S[j].pan === null || Math.abs(S[i].pan - S[j].pan) < 0.05) && (o.layered ? (S[i].id || '').replace(/_\d+$/, '') === (S[j].id || '').replace(/_\d+$/, '') : true)) doubles++;
    const so = offs.slice().sort((a, b) => a - b), med = so.length ? so[so.length >> 1] : null, worst = so.length ? so.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0) : null;
    const ratio = Cs.length ? +(S.length / Cs.length).toFixed(2) : null;
    let pass;
    if (o.info) pass = undefined;
    else if (!Cs.length && !S.length) pass = o.mustHave ? false : undefined;
    else {
      pass = offs.every(x => Math.abs(x) <= 20) && extra === 0 && doubles === 0 && offs.length === Cs.length;
      if (o.count && Cs.length !== S.length) pass = false;
    }
    const r = { id, label, scene: scn, n: Cs.length, sounds: S.length, matched: offs.length, med, worst, ratio, extra, doubles, pass, ids: [...new Set(S.map(s => (s.id || '?').replace(/_\d+$/, '')))].join(' ') };
    if (o.note) r.note = o.note;
    if (bad.length) r.bad = bad.slice(0, 12);
    rows.push(r); return r;
  }
  // the hero camel's kneel / rise contacts from its traced joints: an episode = kneelK running 0 → 1 (kneel) or 1 → 0 (rise); a joint is on
  // the sand from the first tick within 2 cm of its lowest height in that episode (kneel) / until the last such tick (rise)
  { const byJ = {}; for (const o of R.obs) (byJ[o.who + '|' + o.k] ||= []).push(o);
    for (const [key, L] of Object.entries(byJ)) {
      const [who, k] = key.split('|'); let i = 0;
      while (i < L.length) {
        let j = i; while (j + 1 < L.length && L[j + 1].t - L[j].t < 0.05) j++;
        // the joint lands where it stops falling (its speed under 10 % of its fastest fall) / lifts where it starts rising (10 % of its fastest rise)
        const ep = L.slice(i, j + 1), kneel = ep[ep.length - 1].kk > ep[0].kk, v = ep.map((o, n) => (n ? (o.h - ep[n - 1].h) / (o.t - ep[n - 1].t) : 0));
        let on = null;
        if (kneel) { let im = 0; for (let n = 1; n < v.length; n++) if (v[n] < v[im]) im = n; for (let n = im; n < v.length; n++) if (v[n] > 0.1 * v[im]) { on = ep[n]; break; } }
        else { let im = 0; for (let n = 1; n < v.length; n++) if (v[n] > v[im]) im = n; for (let n = 1; n <= im; n++) if (v[n] > 0.1 * v[im]) { on = ep[n - 1]; break; } }
        if (on && ep.length > 5) R.contacts.push({ t: on.t, model: 'camel', who, clip: kneel ? 'kneel' : 'rise', k: kneel ? k : k + 'Up', kk: on.kk, h: on.h });
        i = j + 1;
      }
    } }
  const C = (f) => R.contacts.filter(f);
  // ---- BONES (see the header)
  const BN = R.bones || {}, TOUCH = 0.015, PADS = ['LF', 'RF', 'LH', 'RH'], cl01 = x => Math.min(1, Math.max(0, x));
  /** a human's foot plants (foot 0 L, 1 R) in scene scn: armed while the ankle is 6 cm above the stance it lands on, the contact = the first
   *  tick the ankle or the toe is within TOUCH of that stance, interpolated; keep(clip) filters by the actor's clip at that tick */
  function bonePlants(key, foot, scn, keep) {
    const rows = BN[key] || [], ia = 2 + foot * 2, it = ia + 1, out = []; let armed = false;
    for (let i = 1; i < rows.length; i++) {
      const t = rows[i][0]; if (!inScene(scn, t)) { armed = false; continue; }
      let sa = Infinity, st = Infinity; for (let j = i; j < rows.length && rows[j][0] <= t + 0.35; j++) { sa = Math.min(sa, rows[j][ia]); st = Math.min(st, rows[j][it]); }
      const a = rows[i][ia], o = rows[i][it];
      if (a > sa + 0.06) { armed = true; continue; }
      const p = rows[i - 1], q = rows[i - 2] || p;
      // (or the heel stops dead within 2 cm of it after falling > 2 m/s: a clip's held loop seam drops the foot onto the sand in one frame)
      const stop = a <= sa + 0.02 && Math.abs(p[ia] - a) / (t - p[0]) < 0.3 && (q[ia] - p[ia]) / ((p[0] - q[0]) || 1) > 2;
      if (!armed || (a > sa + TOUCH && o > st + TOUCH && !stop)) continue;
      armed = false;
      const e0 = Math.min(p[ia] - sa, p[it] - st) - TOUCH, e1 = Math.min(a - sa, o - st) - TOUCH;
      const tc = stop && e1 > 0 ? p[0] : p[0] + (t - p[0]) * (e0 > 0 && e0 > e1 ? cl01(e0 / (e0 - e1)) : 1);
      if (!keep || keep(rows[i][1])) out.push({ t: tc, who: key, f: foot ? 'R' : 'L', k: 'step', bone: 1 });
    }
    return out;
  }
  const feet = (key, scn, keep) => [...bonePlants(key, 0, scn, keep), ...bonePlants(key, 1, scn, keep)];
  /** the skinned wolves' paw touchdowns: armed while the paw is 3 cm above the rest it lands on (its lowest in the next 0.3 s), the contact =
   *  the tick before the paw stops falling (< 0.15 m/s) within 2 cm of it (the reviewer's "paw stopping") */
  function bonePaws(scn) {
    const out = [];
    for (const [key, rows] of Object.entries(BN)) if (key.startsWith('wolf:')) for (let p = 0; p < 4; p++) {
      let armed = false;
      for (let i = 1; i < rows.length; i++) {
        const t = rows[i][0]; if (!inScene(scn, t) || rows[i][0] - rows[i - 1][0] > 0.1) { armed = false; continue; }
        let mn = Infinity; for (let j = i; j < rows.length && rows[j][0] <= t + 0.3; j++) mn = Math.min(mn, rows[j][2 + p]);
        const h = rows[i][2 + p], v = (h - rows[i - 1][2 + p]) / (t - rows[i - 1][0]);
        if (h > mn + 0.03) { armed = true; continue; }
        if (!armed || h > mn + 0.02 || v < -0.15) continue;                 // (the paw stops falling, near its rest)
        armed = false; out.push({ t: rows[i - 1][0], who: key, f: PADS[p], k: 'pad', bone: 1 });
      }
    }
    return out;
  }
  /** the camel solver's pads back on the sand (≤ 3 mm after > 12 mm), ridden or free */
  function bonePads(scn, ridden) {
    const out = [];
    for (const [key, rows] of Object.entries(BN)) if (key.startsWith('camel:')) for (let p = 0; p < 4; p++) {
      let up = false;
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i], t = r[0], h = r[2 + p]; if (!inScene(scn, t) || !!r[1] !== ridden) { up = false; continue; }
        if (h > 0.012) { up = true; continue; }
        if (up && h <= 0.003) { up = false; const h0 = rows[i - 1][2 + p]; out.push({ t: rows[i - 1][0] + (t - rows[i - 1][0]) * (h0 > h ? cl01((h0 - 0.003) / (h0 - h)) : 1), who: key, f: PADS[p], k: 'pad', bone: 1 }); }
      }
    }
    return out;
  }
  /** the kick: the speed peak of Dhari's right foot about his root in the first 0.45 s of each 'kick' (parabolic inside the ticks) */
  function boneKicks(scn) {
    const rows = BN.dhari || [], out = []; let k0 = -1;
    for (let i = 1; i < rows.length; i++) {
      const t = rows[i][0]; if (!inScene(scn, t)) continue;
      if (rows[i][1] === 'kick' && rows[i - 1][1] !== 'kick') k0 = t;
      if (k0 < 0 || t > k0 + 0.45) continue;
      const end = rows.findIndex((r, j) => j > i && r[0] > k0 + 0.45), last = end < 0 ? rows.length - 1 : end;
      const sp = []; for (let j = i; j <= last; j++) { const a = rows[j - 1], b = rows[j]; sp.push([(a[0] + b[0]) / 2, Math.hypot(b[6] - a[6], b[7] - a[7], b[8] - a[8]) / (b[0] - a[0])]); }
      let m = 0; for (let j = 1; j < sp.length; j++) if (sp[j][1] > sp[m][1]) m = j;
      let tp = sp[m][0];
      if (m > 0 && m < sp.length - 1) { const [y0, y1, y2] = [sp[m - 1][1], sp[m][1], sp[m + 1][1]], d = y0 - 2 * y1 + y2, h = sp[m + 1][0] - sp[m][0]; if (d < 0) tp += h * Math.max(-0.5, Math.min(0.5, 0.5 * (y0 - y2) / d)); }
      out.push({ t: tp, who: 'dhari', k: 'kick', bone: 1 }); k0 = -1; i = last;
    }
    return out;
  }
  /** the camel pads over her moving gait (A9 A9b) and apart, as info, the 0.45 s around each start and stop (A9e A9be: the swing in flight at
   *  a stop becomes a slow re-step under her, the first swings barely lift) */
  function padRows(id, label, scn, ridden, sounds) {
    const iv = []; for (const [key, rows] of Object.entries(BN)) if (key.startsWith('camel:')) { let a = null, b = null; for (const r of rows) { if (!inScene(scn, r[0]) || !!r[1] !== ridden) continue; if (r[6] && r[6] !== 'idle') { if (a === null) a = r[0]; b = r[0]; } else if (a !== null) { iv.push([a, b]); a = null; } } if (a !== null) iv.push([a, b]); }
    const all = bonePads(scn, ridden), at = s => s.start + s.peak;
    row(id, label + ' (pad heights; moving gait)', scn, all.filter(c => !edge(iv, c.t)), sounds.filter(s => !edge(iv, at(s))), { count: true });
    row(id + 'e', label + ': starts and stops', scn, all.filter(c => edge(iv, c.t)), sounds.filter(s => edge(iv, at(s))), { info: true, win: 0.25 });
  }
  /** a get-up plant: the named foot within TOUCH of its rest (its lowest in the next 0.2 s: the get-up keeps sinking it slowly), searched from
   *  0.3 s before the clip's marker — never before that marker */
  function bonePlant(c) {
    const rows = BN.dhari || [], ia = c.f === 'R' ? 4 : 2, it = ia + 1;
    for (let i = 1; i < rows.length; i++) {
      const t = rows[i][0]; if (t < c.t - 0.3) continue; if (t > c.t + 0.8) break;
      let sa = Infinity, st = Infinity; for (let j = i; j < rows.length && rows[j][0] <= t + 0.2; j++) { sa = Math.min(sa, rows[j][ia]); st = Math.min(st, rows[j][it]); }
      if (rows[i][ia] <= sa + TOUCH || rows[i][it] <= st + TOUCH) {
        const p = rows[i - 1], e0 = Math.min(p[ia] - sa, p[it] - st) - TOUCH, e1 = Math.min(rows[i][ia] - sa, rows[i][it] - st) - TOUCH;
        const tb = p[0] + (t - p[0]) * (e0 > 0 && e0 > e1 ? cl01(e0 / (e0 - e1)) : 1);
        return { ...c, t: Math.max(c.t, tb), tb, tm: c.t, bone: 1 };
      }
    }
    return { ...c, bone: 0 };
  }
  const loco = c => c === 'walk' || c === 'run' || c === 'backstep';
  /** an actor's locomotion spans in a scene; their first and last 0.45 s are the blends with standing (k = 6/s) — the stance height itself changes
   *  there (the idle pose stands lower or higher), so the bones cannot define the plant: those steps are reported apart (A*e, info) */
  function spans(key, scn) { const iv = []; let a = null, b = null; for (const r of BN[key] || []) { if (!inScene(scn, r[0])) continue; if (loco(r[1])) { if (a === null) a = r[0]; b = r[0]; } else if (a !== null) { iv.push([a, b]); a = null; } } if (a !== null) iv.push([a, b]); return iv; }
  const edge = (iv, t) => iv.some(([a, b]) => (t >= a - 0.05 && t < a + 0.45) || (t > b - 0.45 && t <= b + 0.35)) || !iv.some(([a, b]) => t >= a - 0.05 && t <= b + 0.35);
  function stepRows(id, label, scn, key, sounds) {
    const iv = spans(key, scn), all = feet(key, scn, null), at = s => s.start + s.peak;
    row(id, label + ' (bones; steady gait)', scn, all.filter(c => !edge(iv, c.t)), sounds.filter(s => !edge(iv, at(s))), { count: true });
    row(id + 'e', label + ': starts and stops (blends with standing)', scn, all.filter(c => edge(iv, c.t)), sounds.filter(s => edge(iv, at(s))), { info: true, win: 0.25 });
  }
  const E2C = (n, f, dt = 0) => ev(n, f).map(e => ({ t: e.t + dt, ...e }));
  /** a row's sounds: the sound-map event (its first layer: P7 voices are tagged) or, untagged (the base code, plain fx calls), the file id */
  const S = (cue, re, f) => R.sounds.filter(s => (s.cue ? ([].concat(cue).includes(s.cue) && s.li === 0) : re.test(s.id || '')) && (!f || f(s)));
  // ---- A: feet
  stepRows('A1', 'hero walk steps', 'walk', 'dhari', S(['step.sand', 'step.run', 'step.soft', 'step.gravel'], /^sfx_foot_/, hero));
  stepRows('A2', 'hero run steps', 'run', 'dhari', S(['step.sand', 'step.run', 'step.soft', 'step.gravel'], /^sfx_foot_/, hero));
  stepRows('A5', 'NPC / raider steps', 'npc', 'walker', S(['step.sand', 'step.run'], /^sfx_foot_/));
  row('A6', 'dodge step (first plant)', 'defend', C(c => c.who === 'dhari' && c.k === 'plant' && /^dodge/.test(c.clip)), S(['step.run', 'step.sand', 'step.plant'], /^sfx_foot_/, hero));
  row('A7', 'robe swish at the dodge start', 'defend', E2C('combat:dodge'), S('dodge', /^sfx_dodge/));
  row('A8', 'perfect-dodge spray (at the evade)', 'defend', E2C('combat:evade', e => e.perfect), S('evade', /^sfx_evade/));
  padRows('A9', 'ridden camel pads', 'ride', true, S(['pad.camel', 'pad.camel_run'], /^sfx_camel_(walk|run)/, hero));
  padRows('A9b', 'free camel pads', 'camel', false, S(['pad.camel', 'pad.camel_run'], /^sfx_camel_(walk|run)/, s => !hero(s)));
  row('A10', 'wolf paws (duel; the heaviest gait clip\'s markers)', 'wolfduel', C(c => c.model === 'wolf' && c.k === 'pad'), S('pad.wolf', /^sfx_wolf_paw/), { count: true });
  row('A10b', 'wolf paws (duel) vs the paw bones (info: a paw settles over ≈ 30 ms)', 'wolfduel', bonePaws('wolfduel'), S('pad.wolf', /^sfx_wolf_paw/), { info: true, win: 0.15 });
  // ---- B: sword
  row('B1', "Dhari's swing whoosh (peak on the hand peak)", 'strikes', C(c => c.who === 'dhari' && c.k === 'swing' && c.clip !== 'thrust'), S('swing.sword', /^sfx_swing_\d/, hero));
  row('B1c', 'counter whoosh', 'defend', C(c => c.who === 'dhari' && c.k === 'swing' && c.clip === 'counter'), S('swing.sword', /^sfx_swing/, hero));
  row('B2', 'heavy swing (combo 3)', 'strikes', C(c => c.who === 'dhari' && c.k === 'swing' && c.clip === 'thrust'), S('swing.heavy', /^sfx_swing_heavy/, hero));
  row('B3', "Dhari's effort grunt (vs his blow's hand peak)", 'strikes', C(c => c.who === 'dhari' && c.k === 'swing'), S('effort.dhari', /^sfx_effort_dhari/), { info: true, win: 0.4 });
  row('B4', "raider's swing whoosh", 'defend', C(c => c.who === 'r2' && c.k === 'swing'), S('swing.sword', /^sfx_swing/, s => !hero(s)));
  row('B4L', "leader's swing whoosh", 'leader', C(c => c.who === 'leader' && c.k === 'swing'), S('swing.sword', /^sfx_swing/, s => !hero(s)));
  row('B5', "raider's effort grunt (vs the blow)", 'defend', C(c => c.who === 'r2' && c.k === 'swing'), S('effort.raider.blow', /^sfx_effort_raider/), { win: 0.35 });
  row('B6', 'blade lands on a body (Dhari hits)', 'strikes', E2C('combat:hit', e => e.on !== 'player' && e.kind !== 'block'), S(['hit.body', 'hit.counter'], /^sfx_hit_body/));
  row('B6t', 'blade lands on Dhari', 'defend', E2C('combat:hit', e => e.on === 'player' && e.kind === 'hit'), S('hit.body', /^sfx_hit_body/, hero));
  row('B7', 'block / deflect', 'defend', E2C('combat:hit', e => e.kind === 'block'), S('block', /^sfx_block/));
  row('B8', 'parry clash (vs the visible catch)', 'defend', C(c => c.who === 'dhari' && c.k === 'catch'), S('clash', /^sfx_clash/));
  row('B10', 'whiff: no second sample on the whoosh', 'strikes', E2C('combat:whiff'), S('whiff', /^sfx_whiff/), { info: true });
  row('B11', 'Dhari knocked down in a fight (hips impact)', 'knockfight', C(c => c.who === 'dhari' && c.k === 'fall'), S('fall.body', /^sfx_bodyfall/), { win: 1.0 });
  row('B12', 'knock-down outside fights (hips impact)', 'knock', C(c => c.who === 'dhari' && c.k === 'fall'), S('fall.body', /^sfx_bodyfall/), { win: 0.8 });
  row('B13', 'foe falls (hips impact)', 'strikes', C(c => c.who === 'r1' && c.k === 'fall'), S('fall.body', /^sfx_bodyfall/), { win: 0.6 });
  row('B14', 'groan as a foe falls (before the impact)', 'strikes', C(c => c.who === 'r1' && c.k === 'fall'), S('groan', /^sfx_groan/), { info: true, win: 1.2 });
  row('B15', 'hurt grunt after the hit transient', 'defend', E2C('combat:hit', e => e.kind === 'hit' && e.on === 'player'), S('hurt.dhari', /^sfx_hurt_dhari/), { info: true, win: 0.4 });
  row('B16', 'get-ups (foot plants, bones)', 'knockfight', C(c => c.who === 'dhari' && c.k === 'plant' && c.clip === 'getup').map(bonePlant), S('step.plant', /^sfx_foot_/, hero), { win: 0.25 });
  row('B16r', 'raider sit-up (foot plant)', 'strikes', C(c => c.who === 'r1' && c.k === 'plant'), S('step.plant', /^sfx_foot_/), { win: 0.25 });
  row('B17', "leader's shove (left-hand peak) — thump, no blade", 'leader', C(c => c.who === 'leader' && c.k === 'shove'), S('shove', /^sfx_hit_body|^sfx_bodyfall/), { win: 0.3 });
  row('B18', 'war cry (start of the clip)', 'leader', E2C('combat:shout'), S('warcry.mouth', /^sfx_warcry/), { mustHave: !!scene('leader'), start: true });
  row('B19', 'sword draw (no motion: dropped)', 'strikes', [], R.sounds.filter(rx(/^sfx_sword_draw/)), { info: true });
  row('B20', 'sword sheathe (no motion: dropped)', 'strikes', [], R.sounds.filter(rx(/^sfx_sword_sheathe/)), { info: true });
  row('B21', 'yield: the blade falls (prop landing)', 'strikes', R.events.filter(e => e.n === 'anim:contact' && e.k === 'drop').map(e => ({ t: e.t + (e.at !== undefined ? e.at - e.t : 0) })), S('drop', /^sfx_sword_drop/), { win: 1.5 });
  row('B23', 'kick win (right foot speed peak, bones)', 'wolfduel', boneKicks('wolfduel'), S('kick', /^sfx_bodyfall|^sfx_thump|^sfx_hit_body/, hero), { win: 0.4 });
  row('B23t', 'kick win: no torch', 'wolfduel', [], R.sounds.filter(s => /^sfx_torch/.test(s.id || '')), { info: true });
  row('B24', 'jambiya stab win (thrust hand peak)', 'wave', C(c => c.who === 'dhari' && c.k === 'swing' && c.clip === 'thrust' && c.part === 'O'), S('stab', /^sfx_hit_body/, hero), { win: 0.6 });
  row('B25', 'jambiya draw (no motion: dropped)', 'wave', [], R.sounds.filter(rx(/^sfx_jambiya_draw/)), { info: true });
  // ---- C: matchlock
  row('C1', 'aim: stock to the shoulder', 'rifle', C(c => c.who === 'dhari' && c.k === 'handle'), S('aim', /^sfx_aim/), { win: 0.6 });
  row('C3', 'fire on the flash', 'rifle', E2C('rifle:fire'), S('gun.fire', /^sfx_musket/), { win: 0.2 });
  { const sh = ev('raider:fire'); const cam = R.events; void cam;
    row('C4', 'distant report lags the flash by d/343', 'raidershot', sh.map(e => ({ t: e.t + Math.hypot((e.x || 0) - 0, (e.z || 0) - 4) / 343 })), S('gun.report', /^sfx_musket/), { win: 0.3, note: 'camera ≈ at Dhari (0, 4): d from the muzzle' });
    row('C5', 'ball whiz at its arrival', 'raidershot', sh.map(e => ({ t: e.t + Math.hypot((e.x || 0) - (e.tx || 0), (e.z || 0) - (e.tz || 0)) / 320 })), S('gun.whiz', /^sfx_whiz/), { win: 0.3, note: 'ball 320 m/s (assumed)' }); }
  row('C7', 'reload handling at the hand strokes', 'rifle', C(c => c.who === 'dhari' && c.k === 'reload'), S('reload.step', /^sfx_reload/), { win: 0.2, mustHave: !!scene('rifle') });
  row('E10', 'standing Wadha exhales within earshot', 'camelRest', ev('anim:contact', e => e.k === 'breath' && e.x < 10), S('camel.breath', /^sfx_nostril/), { win: 0.25, start: true, mustHave: !!scene('camelRest') });
  // ---- D: torch, staff, wolf
  row('D1', 'torch swing (arm peak +195 ms), one per swing', 'wave', C(c => c.k === 'torch'), S('swing.torch', /^sfx_torch/), { win: 0.5 });
  row('D2', 'staff swing (not the torch)', 'wolfduel', C(c => c.k === 'torch'), S('swing.staff', /^sfx_torch|^sfx_whiff/, hero), { win: 0.5 });
  row('D2t', 'staff duel: torch samples heard', 'wolfduel', [], R.sounds.filter(s => /^sfx_torch/.test(s.id || '')), { info: true });
  row('D4', 'wolf snarl (only with the snarl clip / jaw)', 'wolfduel', E2C('wolf:telegraph').concat(E2C('wolf:feint')), S('snarl', /^sfx_snarl/), { info: true });
  row('D5', 'wolf lunge bark (jaw open)', 'wolfduel', C(c => c.model === 'wolf' && c.k === 'bark'), S('bark', /^sfx_wolf_lunge/), { win: 0.4 });
  row('D6', 'wolf bite: one snap at jaw closure', 'wolfduel', C(c => c.model === 'wolf' && c.k === 'bite' && ev('wolf:bite', e => c.t - e.t > 0 && c.t - e.t < 0.6).length), S('bite', /^sfx_wolf_bite/), { win: 0.5 });
  row('D8', 'yelp at the hit pose', 'wolfduel', E2C('wolf:repelled').concat(E2C('wolf:driven')), S('yelp', /^sfx_wolf_yelp/), { win: 0.3 });
  // ---- E: camel and riding
  row('E1', 'mount: on the saddle (end of the hop)', 'ride', C(c => c.k === 'mount'), S('saddle', /^sfx_saddle/), { win: 2.0 });
  row('E2', 'camel rise (hind / front push)', 'ride', C(c => c.model === 'camel' && (c.k === 'hockUp' || c.k === 'kneeUp')), S('camel.push', /^\b$/), { win: 0.3, note: 'joint lift-off (stifle / knee) vs the push sounds' });
  row('E3', 'camel kneel (knees, hind on the sand)', 'ride', C(c => c.model === 'camel' && c.clip === 'kneel' && c.k !== 'hock'), S('camel.knee', /^\b$/), { win: 0.3 });
  row('E4', 'dismount landing (end of the hop)', 'ride', C(c => c.k === 'land'), S('land', /^sfx_foot/, s => !s.cue || s.cue === 'land'), { win: 1.5 });
  row('E5', 'ridden saddle creaks as the seat reverses', 'ride', C(c => c.k === 'seatTurn'), S('saddle.stride', /^$/), { mustHave: !!scene('ride'), count: true });
  row('E11', 'Wadha bell strikes on her neck swing', 'ride', ev('anim:contact', e => e.k === 'bellSwing'), S('bell.stride', /^sfx_bell/), { mustHave: !!scene('ride'), count: true });
  row('E7', 'camel grumble at the start of the rise', 'ride', C(c => c.model === 'camel' && c.k === 'stifleUp'), S('camel.groan', /^sfx_camel_grunt/), { info: true, win: 2 });
  row('E6', 'camel bellow (jaw opens)', 'bellow', R.events.filter(e => e.n === 'anim:contact' && e.k === 'bellow'), S('bellow', /^sfx_camel_bellow/), { info: true, start: true, note: 'the sound STARTS as the jaw opens (its own peak comes later)' });
  // ---- F
  row('F2', 'thirst collapse (fall clip hips impact)', 'collapse', C(c => c.who === 'dhari' && c.k === 'fall'), S('fall.body', /^sfx_bodyfall/), { win: 1.0 });
  // B15d: ONE hurt grunt of Dhari's per blow — two within 0.3 s are a double (the same file twice included)
  { const H = R.sounds.filter(s => /^sfx_hurt_dhari/.test(s.id || '')).sort((a, b) => a.start - b.start); let d = 0; const pairs = [];
    for (let i = 1; i < H.length; i++) if (H[i].start - H[i - 1].start < 0.3) { d++; pairs.push([+H[i - 1].start.toFixed(3), H[i - 1].id, +H[i].start.toFixed(3), H[i].id]); }
    rows.push({ id: 'B15d', label: "one hurt grunt of Dhari's per blow", scene: 'all', n: 0, sounds: H.length, matched: 0, med: null, worst: null, ratio: null, extra: 0, doubles: d, pass: d === 0, ids: 'sfx_hurt_dhari', pairs }); }
  // every layer of one event lands on the same contact (+ its own off): the worst deviation from its first layer
  const groups = {}; for (const s of R.sounds) if (s.cue && s.cn) (groups[s.cn] ||= []).push(s);
  let layerDev = 0, layerWorst = null;
  for (const g of Object.values(groups)) { const l0 = g.find(s => s.li === 0); if (!l0) continue; for (const s of g) { const d = Math.round(((arrival(s) - s.off) - (arrival(l0) - l0.off)) * 1000); if (Math.abs(d) > Math.abs(layerDev)) { layerDev = d; layerWorst = s.cue + ':' + s.li + ' ' + s.id; } } }
  const pkMax = R.pkdiff.reduce((a, [, d]) => Math.max(a, Math.abs(d)), 0);
  return { rows, pkMax, pkdiff: R.pkdiff.filter(([, d]) => Math.abs(d) > 1), stats: R.stats, layerDev, layerWorst };
}

/** the table (stderr) */
function printTable(res) { for (const r of res.rows) log(`${r.id.padEnd(4)} ${r.pass === undefined ? 'info' : r.pass ? 'PASS' : 'FAIL'}  ${r.label.padEnd(46)} contacts ${String(r.n).padStart(3)} sounds ${String(r.sounds).padStart(3)} matched ${String(r.matched).padStart(3)} med ${String(r.med).padStart(5)} worst ${String(r.worst).padStart(5)} extra ${r.extra} dbl ${r.doubles}  [${r.ids}]`); }
