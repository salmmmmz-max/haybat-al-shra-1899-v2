/**
 * Audio (ARCHITECTURE §9) — one WebAudio engine that only PLAYS SAMPLES: every sound is a Higgsfield generation from the
 * manifest (P6-SOUND); code only shapes them (gain, pan, distance, pitch, the shared outdoor reverb send, loop points).
 * EVENT-DRIVEN: gameplay only emits its documented events; chapters and the director may also call the API directly.
 *
 *   audio.unlock() · setVolumes({ master, music, sfx, voice }) · suspend() / resume() · unlocked
 *   audio.music(id | null, { fade = 2 })            seamless loop (manifest loopStart / loopEnd); the victory sting rides the music bus
 *   audio.sfx(id, { volume = 1, rate = 1, pan?, at?: {x,z} })   id = a file or a variant pool (sfx_foo → sfx_foo_1…n, no repeat)
 *   audio.loop(id, { volume = 1, fade = 0.4 }) → { setVolume(v, t = 0.3), stop(t = 0.4) }
 *   audio.ambience({ wind, storm, fire, night, rain })   0..1 overrides (null → automatic from weather / fires / sky)
 *   audio.step(surface, weight) · heartbeat(bpm | 0, volume = 1) · duck(db, seconds) · note(i, volume = 1) · ui(kind) · thump(volume)
 *   audio.level (RMS of the master bus) · pcmBytes (decoded PCM held now, PF-04) · musicMode 'stream'|'buffer' · gr (limiter dB)
 *   audio.stats { played, stolen, dropped, peak } — voices: at MAX_VOICES the quietest / oldest voice is stolen (never the new sound)
 * Mix: files are loudness-matched per category in tools/assets.mjs (manifest `cat`); MIX below = per-category gain and reverb
 * send. Variety: pools with no immediate repeat (G.vrng), pitch jitter ≤ ±1.5 st (±2 for steps, every caller rate is folded into
 * that range), volume jitter ±1 dB. Steps of NPCs, raiders, free camels and wolves are made here from their movement
 * (stride accumulators), panned and attenuated by distance. Music streams (PF-04) through <audio> elements; `?music=buffer`
 * decodes it instead. Every call is safe before unlock and with missing buffers (silent no-op). Nothing allocates per frame;
 * nodes are created per sound event only.
 */
import { clamp, clamp01 } from '../core/math.js';

const MAX_VOICES = 24;
/** master trim: the mix targets were set against the limiter's own make-up gain at a −2 dB threshold (+0.6 dB) */
const TRIM = 1.07;
/** category → [gain, outdoor reverb send] */
const MIX = { gun: [1, 0.2], impact: [0.94, 0.15], swing: [1, 0.08], effort: [1, 0.1], foot: [1, 0.05], camel: [1, 0.05], creature: [1, 0.22], foley: [1, 0.08],
  env: [1, 0.18], body: [1, 0.03], cue: [1, 0.25], ui: [1, 0], amb: [1, 0.1], sting: [1, 0], music: [1, 0] };
/** Hijaz on D — the plucked star / clue notes (one oud pluck pitched, ≤ 7 semitones) */
const SCALE = [293.66, 311.13, 369.99, 392.0, 440.0, 466.16, 523.25, 587.33];
/** the story's rain (ch5) is weather.rain(0.5): that is the rain bed's normal (full) strength */
const RAIN_FULL = 0.5;
/** old ids that chapters still name */
const ALIAS = { sfx_shot: 'sfx_musket', sfx_camel: 'sfx_camel_bellow', sfx_water: 'sfx_water_pour', sfx_rain: 'amb_rain', sfx_bell_loop: 'amb_bell_run' };

let SILENT = null;
function silentWavUrl() {
  if (SILENT) return SILENT;
  const n = 4000, b = new Uint8Array(44 + n), dv = new DataView(b.buffer);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); w(36, 'data'); dv.setUint32(40, n, true);
  b.fill(128, 44);
  SILENT = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  return SILENT;
}
const isMusic = id => /^music_/.test(id);
const MUSIC_MODE = (() => { try { return new URLSearchParams(location.search).get('music') === 'buffer' ? 'buffer' : 'stream'; } catch { return 'stream'; } })();

export function createAudio(G) {
  /** @type {AudioContext|null} */
  let ctx = null;
  let unlocked = false, suspendedByApp = false, keepAlive = null;
  let master, limiter, musicBus, sfxBus, ambBus, ambDry, duckNode, analyser, analyserBuf, fadeIn, fadeOut;
  const send = {};                     // category → reverb send gain
  const vol = { master: 0.9, music: 0.7, sfx: 1, voice: 1 };
  const buffers = new Map();           // id → AudioBuffer | null (failed) ; absent = not decoded yet
  const decoding = new Set();
  const pools = new Map(), lastPick = new Map();
  let poolSrc = null;
  const stats = { played: 0, stolen: 0, dropped: 0, peak: 0, missing: 0 };
  const V = []; for (let i = 0; i < MAX_VOICES; i++) V.push({ src: null, g: null, lvl: 0, t0: 0 });
  let busy = 0;

  let track = null, wantedMusic = null, wantedFade = 2, fightMusic = null;
  const beds = {};
  const manual = { wind: null, storm: null, fire: null, night: null, rain: null };
  let bedClock = 0, lfo = 0, rush = 0;
  let bpm = 0, beatVol = 1, nextBeat = 0, duckUntil = Infinity, duckDb = 0, steadyOn = false, thirstBeat = false, lowBeat = false, hbReq = 0, hbReqVol = 1;
  let noteIx = 0, paused = false, combo = 0;
  let seed = 12345;
  const lcg = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const rnd = () => (G.vrng ? G.vrng.next() : lcg());
  const now = () => (ctx ? ctx.currentTime : 0);
  const live = () => !!ctx && ctx.state === 'running';
  const meta = id => (G.assets.manifest && G.assets.manifest.audio && G.assets.manifest.audio[id]) || null;

  function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch { try { ctx = new AC(); } catch { ctx = null; return false; } }
    master = ctx.createGain(); master.gain.value = vol.master * TRIM;
    // a true limiter for the rare overs only (the mix sits under it): no pumping in normal play
    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.12;
    // then a safety clip: identity under −1 dBFS, a soft knee above it (≤ −0.2 dBFS), for the rare coincident overs the 2 ms limiter
    // lets through (a dense fight reached +0.2…+0.9 dBFS) — a curve that shapes, never a source
    const clip = ctx.createWaveShaper(), cv = new Float32Array(2049);
    for (let i = 0; i < 2049; i++) { const x = i / 1024 - 1, a = Math.abs(x); cv[i] = a <= 0.89 ? x : Math.sign(x) * (0.89 + 0.11 * Math.tanh((a - 0.89) / 0.11)); }
    clip.curve = cv; master.connect(limiter); limiter.connect(clip); clip.connect(ctx.destination);
    analyser = ctx.createAnalyser(); analyser.fftSize = 512; analyserBuf = new Float32Array(analyser.fftSize); master.connect(analyser);
    duckNode = ctx.createGain(); duckNode.connect(master);
    musicBus = ctx.createGain(); musicBus.connect(duckNode);
    ambBus = ctx.createGain(); ambBus.connect(duckNode);
    ambDry = ctx.createGain(); ambDry.connect(master);           // the fire: not ducked (ch3 "the fire crackles alone")
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    // ONE shared outdoor reverb: a short, sparse desert tail (impulse response built here; it shapes sound, it is not heard alone)
    const conv = ctx.createConvolver(), sr = ctx.sampleRate, n = Math.floor(sr * 1.1), ir = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {                                   // decaying white noise, unit energy (a flat response) …
      const d = ir.getChannelData(c); let e = 0, lp = 0;
      for (let i = Math.floor(sr * 0.012); i < n; i++) { const t = i / sr; d[i] = (lcg() * 2 - 1) * Math.exp(-t * 7.5) * (t < 0.06 ? 1.6 : 1); e += d[i] * d[i]; }
      e = 1 / Math.sqrt(e);
      for (let i = 0; i < n; i++) { const k = Math.min(0.9, 0.2 + (i / sr) * 0.9); lp += (1 - k) * (d[i] * e - lp); d[i] = lp; }   // … then darker as it decays (unity at DC)
    }
    conv.buffer = ir; conv.normalize = false; conv.connect(master);
    for (const k in MIX) { const s = ctx.createGain(); s.gain.value = MIX[k][1]; s.connect(conv); send[k] = s; }
    fadeIn = new Float32Array(32); fadeOut = new Float32Array(32);
    for (let i = 0; i < 32; i++) { const k = i / 31; fadeIn[i] = Math.sin(k * Math.PI / 2); fadeOut[i] = Math.cos(k * Math.PI / 2); }
    return true;
  }

  function decode(id) {
    if (!ctx || buffers.has(id) || decoding.has(id)) return;
    const data = G.assets.audioData(id);
    if (!data || !data.byteLength) return;
    decoding.add(id);
    let fin = false;
    const done = buf => { if (fin) return; fin = true; decoding.delete(id); buffers.set(id, buf || null); };
    try {
      // PF-04: an effect decodes from the downloaded bytes themselves (detached: the encoded copy is freed); music from a copy
      const p = ctx.decodeAudioData(isMusic(id) ? data.slice(0) : data, b => done(b), () => done(null));
      if (p && p.catch) p.catch(() => done(null));
    } catch { done(null); }
  }
  function decodeAll() { const a = G.assets.manifest && G.assets.manifest.audio; if (a) for (const id in a) if (!isMusic(id)) decode(id); }
  function releaseMusic(...keep) { for (const id of buffers.keys()) if (isMusic(id) && !keep.includes(id)) buffers.delete(id); }
  function buffer(id) { const b = buffers.get(id); if (b === undefined) decode(id); return b || null; }
  /** variant pools from the manifest: sfx_foo_1 … sfx_foo_n → 'sfx_foo' */
  function pool(base) {
    const a = G.assets.manifest && G.assets.manifest.audio;
    if (!a) return null;
    if (a !== poolSrc) {                                                   // built once per manifest (no per-sound allocation)
      poolSrc = a; pools.clear();
      for (const id in a) { const m = /^(.+)_(\d+)$/.exec(id), b = m ? m[1] : id; let p = pools.get(b); if (!p) pools.set(b, p = []); p.push(id); if (m) { let q = pools.get(id); if (!q) pools.set(id, [id]); } }
    }
    return pools.get(ALIAS[base] || base) || null;
  }
  /** a decoded variant of `base`, never the one played last time */
  function pick(base) {
    const p = pool(base); if (!p) return null;
    let k = p.length > 1 ? Math.floor(rnd() * p.length) : 0;
    const last = lastPick.get(base);
    if (p.length > 1 && k === last) k = (k + 1 + Math.floor(rnd() * (p.length - 1))) % p.length;
    for (let i = 0; i < p.length; i++) { const j = (k + i) % p.length, b = buffer(p[j]); if (b) { lastPick.set(base, j); pickedId = p[j]; return b; } }
    return null;
  }
  let pickedId = '';

  // ---------------------------------------------------------------------------------------------------- PF-04 streamed music
  let musicMode = MUSIC_MODE;
  const mvoices = [], urls = new Map();
  function makeVoices() {
    if (musicMode !== 'stream' || mvoices.length || !ctx || !ctx.createMediaElementSource) { if (!ctx || !ctx.createMediaElementSource) musicMode = 'buffer'; return; }
    try {
      for (let i = 0; i < 5; i++) {
        const el = document.createElement('audio');
        el.setAttribute('playsinline', ''); el.setAttribute('x-webkit-airplay', 'deny'); el.preload = 'auto'; el.src = silentWavUrl();
        const p = el.play(); if (p && p.then) p.then(() => { if (!v.busy) el.pause(); }, () => {});   // blessed inside the gesture
        const g = ctx.createGain(); g.gain.value = 0; ctx.createMediaElementSource(el).connect(g);
        const v = { el, g, busy: false, playing: false };
        el.addEventListener('error', () => { if (v.busy && el.src !== SILENT) streamFailed(); });
        mvoices.push(v);
      }
    } catch (e) { console.warn('[audio] music streaming unavailable', e); musicMode = 'buffer'; }
  }
  function urlOf(id) {
    let u = urls.get(id); if (u) return u;
    const data = G.assets.audioData(id); if (!data || !data.byteLength) return null;
    u = URL.createObjectURL(new Blob([data], { type: 'audio/mpeg' })); urls.set(id, u); return u;
  }
  function takeVoice() {
    let v = mvoices.find(x => !x.busy);
    if (!v) { const d = dying.find(t => t.stream); if (d) { killTrack(d); dying.splice(dying.indexOf(d), 1); v = mvoices.find(x => !x.busy); } }
    if (v) v.busy = true;
    return v || null;
  }
  function freeVoice(v) { if (!v) return; try { v.el.pause(); } catch { /* ignore */ } v.playing = false; v.busy = false; v.g.gain.cancelScheduledValues(now()); v.g.gain.value = 0; try { v.g.disconnect(); } catch { /* ignore */ } }
  function playVoice(v, url, dest, from = 0) {
    if (v.el.getAttribute('src') !== url) v.el.src = url;
    v.el.loop = false; try { v.el.currentTime = from; } catch { /* not seekable yet */ }
    try { v.g.disconnect(); } catch { /* ignore */ } v.g.connect(dest);
    v.playing = true;
    const p = v.el.play(); if (p && p.catch) p.catch(e => { if (e && (e.name === 'NotAllowedError' || e.name === 'NotSupportedError')) streamFailed(); });
  }
  function killTrack(tr) { if (tr.stream) { freeVoice(tr.v[0]); freeVoice(tr.v[1]); } else if (tr.src) { try { tr.src.stop(); } catch { /* stopped */ } } try { tr.gain.disconnect(); } catch { /* ignore */ } }
  function streamFailed() {
    if (musicMode !== 'stream') return;
    console.warn('[audio] music streaming failed — decoded buffers from now on');
    musicMode = 'buffer';
    if (track && track.stream) { killTrack(track); track = null; }
    for (let i = dying.length - 1; i >= 0; i--) if (dying[i].stream) { killTrack(dying[i]); dying.splice(i, 1); }
  }
  /** the file is periodic (loop body + margins): at loopEnd the other voice takes over at the SAME musical point (t − body),
   *  a 0.2 s equal-power crossfade of identical audio hides the element clocks' slop */
  function streamSeam(tr, t) {
    const a = tr.v[tr.cur], b = tr.v[1 - tr.cur];
    if (tr.swapEnd && t >= tr.swapEnd) { try { b.el.pause(); } catch { /* ignore */ } b.playing = false; tr.swapEnd = 0; }
    const ct = a.el.currentTime;
    if (tr.swapEnd || ct < tr.end - 0.1) return;
    playVoice(b, a.el.getAttribute('src'), tr.gain, Math.max(0, ct - tr.body));
    curve(b.g.gain, fadeIn, t, 0.2); curve(a.g.gain, fadeOut, t, 0.2);
    tr.cur = 1 - tr.cur; tr.swapEnd = t + 0.3;
  }
  function curve(param, c, t, x) {
    param.cancelScheduledValues(t);
    try { param.setValueCurveAtTime(c, t, x); } catch { param.setTargetAtTime(c[c.length - 1], t, x / 3); }
  }
  function streamOnce(id, volume) {
    const url = urlOf(id), v = url && takeVoice(); if (!v) return false;
    const o = ctx.createGain(); o.gain.value = volume; o.connect(musicBus);         // the sting obeys the music slider
    v.g.gain.value = 1; playVoice(v, url, o);
    v.el.addEventListener('ended', () => { freeVoice(v); try { o.disconnect(); } catch { /* ignore */ } }, { once: true });
    return true;
  }
  const dying = [], NOMETA = {};
  let releasedFor = null;
  function newTrack(id, t, fade, ls, le) {
    const tr = { id, gain: ctx.createGain(), dead: 0, end: le, body: le - ls };
    tr.gain.gain.value = 0; tr.gain.connect(musicBus); tr.gain.gain.setTargetAtTime(1, t, Math.max(0.05, fade / 3));
    return tr;
  }
  /** update() calls this every frame until the wanted file is playable: nothing is built before it is (no per-frame nodes) */
  function startMusic(id, fade) {
    const t = now();
    if (track) { const old = track; track = null; old.gain.gain.cancelScheduledValues(t); old.gain.gain.setTargetAtTime(0, t, Math.max(0.05, fade / 3)); old.dead = t + fade + 1; dying.push(old); }
    if (!id) return;
    const m = meta(id) || NOMETA, ls = m.loopStart || 0, le = m.loopEnd || 0;
    let tr;
    if (musicMode === 'stream') {
      const url = urlOf(id); if (!url || !(le > ls)) return;
      const a = takeVoice(), b = a && takeVoice();
      if (!b) { freeVoice(a); return; }
      tr = newTrack(id, t, fade, ls, le); Object.assign(tr, { stream: true, v: [a, b], cur: 0, swapEnd: 0 });
      a.g.gain.value = 1; playVoice(a, url, tr.gain, ls);
    } else {
      if (releasedFor !== id) { releasedFor = id; releaseMusic(id, fightMusic && fightMusic.prev); }
      const buf = buffer(id); if (!buf) return;
      tr = newTrack(id, t, fade, ls, le);
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = le > ls; s.loopStart = ls; s.loopEnd = le || buf.duration;
      s.connect(tr.gain); s.start(t + 0.02, ls); tr.src = s;
    }
    track = tr;
  }

  // ---------------------------------------------------------------------------------------------------- one-shots
  const sp = { gain: 1, pan: 0 };
  function spatial(at, pan, ref) {
    sp.gain = 1; sp.pan = pan || 0;
    if (!at) return sp;
    const c = G.camera.position, dx = at.x - c.x, dz = at.z - c.z, d = Math.hypot(dx, dz);
    const yaw = (G.actors && G.actors.cam && G.actors.cam.yaw) || 0, rx = -Math.cos(yaw), rz = Math.sin(yaw);   // camera right
    sp.pan = clamp(((dx * rx + dz * rz) / Math.max(d, 1)) * 0.85, -1, 1);
    sp.gain = 1 / (1 + Math.pow(d / ref, 1.5));
    return sp;
  }
  /** a free voice slot, or the quietest / oldest one stolen (a 15 ms fade) — the new sound is never dropped */
  function slot(t) {
    if (busy < MAX_VOICES) for (let i = 0; i < MAX_VOICES; i++) if (!V[i].src) return V[i];
    let w = null, ws = Infinity;
    for (let i = 0; i < MAX_VOICES; i++) { const v = V[i], s = v.lvl / (1 + (t - v.t0) * 3); if (v.src && s < ws) { ws = s; w = v; } }
    if (!w) return null;
    try { w.g.gain.cancelScheduledValues(t); w.g.gain.setTargetAtTime(0, t, 0.005); w.src.stop(t + 0.03); } catch { /* already over */ }
    w.src.onended = null; w.src = null; busy--; stats.stolen++;
    return w;
  }
  /**
   * play a file or pool: o { volume, rate, j (± semitones), at, pan, ref (distance m), t (start time), bus }
   * Every rate a caller asks for is folded into the jitter range (no more ×1.7 "yelps").
   */
  function play(base, o) {
    if (!live()) return;
    const buf = o.id ? buffer(pickedId = o.id) : pick(base);
    if (!buf) { stats.missing++; return; }
    const m = meta(pickedId), cat = (m && m.cat) || 'foley', mx = MIX[cat] || MIX.foley;
    const s = spatial(o.at, o.pan, o.ref || 14);
    const v = (o.volume === undefined ? 1 : o.volume) * mx[0] * s.gain * Math.pow(10, (rnd() * 2 - 1) / 20);   // ±1 dB
    if (v < 0.003) return;
    const J = o.j !== undefined ? o.j : (cat === 'foot' || cat === 'camel' ? 2 : 1.5);
    const st = o.exact ? 12 * Math.log2(o.exact) : clamp(12 * Math.log2(o.rate || 1) + (rnd() * 2 - 1) * J, -J, J);
    const t = Math.max(now(), o.t || 0), vs = slot(t); if (!vs) { stats.dropped++; return; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = Math.pow(2, st / 12);
    const g = ctx.createGain(); g.gain.value = v; src.connect(g);
    let out = g;                                                            // every voice through an equal-power panner: the same
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = s.pan; g.connect(p); out = p; } else g.gain.value = v * Math.SQRT1_2;   // power centred or not
    out.connect(o.bus || sfxBus); if (send[cat] && mx[1] > 0) out.connect(send[cat]);
    vs.src = src; vs.g = g; vs.lvl = v; vs.t0 = t; busy++; stats.played++; if (busy > stats.peak) stats.peak = busy;
    src.onended = () => { if (vs.src === src) { vs.src = null; busy--; } };
    src.start(t);
  }
  const O = { volume: 1, rate: 1, at: null, pan: 0, j: undefined, ref: 14, t: 0, bus: null, id: null, exact: 0 };
  /** play with a reused options object (event handlers: no per-event allocation besides the nodes) */
  function fx(base, volume = 1, at = null, rate = 1, pan = 0, ref = 14, t = 0) {
    O.volume = volume; O.at = at; O.rate = rate; O.pan = pan; O.ref = ref; O.t = t; O.j = undefined; O.bus = null; O.id = null; O.exact = 0; play(base, O);
  }
  function sfx(id, o = {}) {
    if (!live()) return;
    if (isMusic(id)) {                                                       // the victory sting: music bus, music slider
      if (musicMode === 'stream' && streamOnce(id, o.volume === undefined ? 1 : o.volume)) return;
      const b = buffer(id); if (!b) return;
      const s = ctx.createBufferSource(); s.buffer = b; const g = ctx.createGain(); g.gain.value = o.volume === undefined ? 1 : o.volume;
      s.connect(g); g.connect(musicBus); s.start(); return;
    }
    O.volume = o.volume; O.rate = o.rate; O.at = o.at || null; O.pan = o.pan || 0; O.ref = 14; O.t = 0; O.j = undefined; O.bus = null; O.id = null; O.exact = 0; play(id, O);
  }
  function loop(id, o = {}) {
    const h = { setVolume() {}, stop() {} };
    if (!live()) return h;
    id = ALIAS[id] || id;
    const buf = buffer(id); if (!buf) return h;
    const m = meta(id) || {};
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    if (m.loopEnd) { src.loopStart = m.loopStart; src.loopEnd = m.loopEnd; }
    const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(ambBus);
    if (send.amb) g.connect(send.amb);
    g.gain.setTargetAtTime((o.volume === undefined ? 1 : o.volume) * Math.SQRT1_2, now(), (o.fade === undefined ? 0.4 : o.fade) / 3 + 0.01);
    src.start(now(), m.loopStart || 0);
    let stopped = false;
    h.setVolume = (v, t = 0.3) => { if (!stopped) g.gain.setTargetAtTime(v * Math.SQRT1_2, now(), t / 3 + 0.01); };
    h.stop = (t = 0.4) => { if (stopped) return; stopped = true; g.gain.setTargetAtTime(0, now(), t / 3 + 0.01); try { src.stop(now() + t + 0.2); } catch { /* already stopped */ } };
    return h;
  }

  // ---------------------------------------------------------------------------------------------------- beds (sample loops)
  /** a bed is started when it is wanted and its file is here, stopped 2 s after it fell silent; `wide` = two copies of the mono
   *  loop half a loop apart, panned apart (a decorrelated stereo bed from one file) */
  function bed(id, wide, dest) {
    const b = { id, wide, dest, g: null, srcs: [], level: 0, on: false, off: 0 };
    beds[id] = b; return b;
  }
  function bedStart(b) {
    const buf = buffer(b.id), m = meta(b.id); if (!buf || !m) return;
    b.g = ctx.createGain(); b.g.gain.value = 0; b.g.connect(b.dest === 'dry' ? ambDry : ambBus); if (send.amb) b.g.connect(send.amb);
    const n = b.wide ? 2 : 1, L = (m.loopEnd || buf.duration) - (m.loopStart || 0);
    for (let i = 0; i < n; i++) {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = m.loopStart || 0; s.loopEnd = m.loopEnd || buf.duration;
      let o = s; if (n > 1 && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = i ? 0.6 : -0.6; s.connect(p); o = p; }
      o.connect(b.g); s.start(now(), (m.loopStart || 0) + (i * 0.5 + rnd() * 0.3) * L * 0.9); b.srcs.push(s);
    }
    b.on = true;
  }
  function bedStop(b) { for (const s of b.srcs) { try { s.stop(); } catch { /* stopped */ } } b.srcs.length = 0; try { b.g.disconnect(); } catch { /* ignore */ } b.g = null; b.on = false; }
  function setBed(b, v, tc = 0.5) {
    if (!b) return;
    if (v > 0.002 && !b.on) bedStart(b);
    if (!b.on) return;
    if (Math.abs(v - b.level) > 0.004) { b.level = v; b.g.gain.setTargetAtTime(v * Math.SQRT1_2, now(), tc); }   // two channels (or two copies): −3 dB keeps the file's power
    if (v <= 0.002) { b.off += 0.15; if (b.off > 2.5) bedStop(b); } else b.off = 0;
  }
  function updateBeds() {
    lfo += 0.15;
    const W = G.world || {}, weather = W.weather, sky = W.sky;
    let wind = 0.12, storm = 0, fire = 0, night = 0, rain = 0;
    if (weather && weather.wind) wind = 0.1 + 0.75 * clamp01(weather.wind.strength || 0);
    if (weather && weather.visibility < 400) storm = clamp01(1 - (weather.visibility - 12) / 70);
    if (weather && weather.stormLevel) storm = Math.max(storm, clamp01(weather.stormLevel));
    if (weather && weather.gusting) { wind = 1; storm = Math.max(storm, 0.6); }
    if (weather && weather.rainLevel) rain = clamp01(weather.rainLevel / RAIN_FULL);
    if (sky && sky.uniforms && sky.uniforms.uNight) night = clamp01(sky.uniforms.uNight.value);
    const fires = W.props && W.props.fires;
    if (fires && fires.length) {
      const c = G.camera.position; let best = 1e9;
      for (let i = 0; i < fires.length; i++) { const f = fires[i]; if (!f || !f.lit || !f.position) continue; const d = Math.hypot(f.position.x - c.x, f.position.z - c.z); if (d < best) best = d; }
      fire = Math.pow(clamp01(1 - best / 20), 1.6);
    }
    if (manual.wind !== null) wind = manual.wind;
    if (manual.storm !== null) storm = manual.storm;
    if (manual.fire !== null) fire = manual.fire;
    if (manual.night !== null) night = manual.night;
    if (manual.rain !== null) rain = manual.rain;
    if (G.state.mode === 'title' || G.state.mode === 'boot' || G.state.mode === 'loading') { storm = 0; fire = 0; rain = 0; }
    // wind: the calm bed under ~0.5 strength, the strong one above it (equal-power), a slow breathing of ±1.5 dB
    const w = clamp01(wind), k = clamp01((w - 0.4) / 0.45), br = 1 + 0.18 * Math.sin(lfo * 0.31) * Math.sin(lfo * 0.13 + 1);
    setBed(beds.amb_wind_calm, Math.min(1, w * 3.1) * Math.cos(k * Math.PI / 2) * (1 - 0.5 * storm) * br);   // full at the usual 0.3 strength
    setBed(beds.amb_wind_strong, w * Math.sin(k * Math.PI / 2) * (1 - 0.4 * storm) * br);
    setBed(beds.amb_sandstorm, storm);
    setBed(beds.amb_storm_whistle, clamp01(storm * 0.7 + (w > 0.8 ? 0.25 : 0)) * (0.75 + 0.25 * Math.sin(lfo * 0.57)));
    setBed(beds.amb_fire, fire, 0.4);
    setBed(beds.amb_night, night > 0.3 ? (night - 0.3) / 0.7 * (1 - storm) * (1 - rain) * 0.9 : 0, 1);
    setBed(beds.amb_rain, rain, 0.8);
    setBed(beds.amb_firasa, ((G.sys && G.sys.firasa && G.sys.firasa.amount) || 0) * 0.85, 0.25);
    // p5_smooth S5: wind at speed (player.windRush while she trots or gallops under him), smoothed; ambience bus
    const pl = G.actors && G.actors.player, gait = pl && pl.mounted ? pl.rideGait : null;
    const rushT = G.state.mode === 'play' && (gait === 'pace' || gait === 'gallop') ? clamp01(pl.windRush || 0) : 0;
    rush += (rushT - rush) * 0.32; if (rush < 0.005 && rushT === 0) rush = 0;
    setBed(beds.amb_rush, rush * 0.85, 0.3);
  }

  // ---------------------------------------------------------------------------------------------------- steps of the others
  const walkers = new WeakMap(), _p = { x: 0, z: 0 };            // actor → { x, z, acc } (dropped with the actor)
  let stepBudget = 0;
  function walker(a, x, z, dt, stride, base, vol) {
    const c = G.camera.position;
    let s = walkers.get(a); if (!s) walkers.set(a, s = { x, z, acc: 0 });
    const d = Math.hypot(x - s.x, z - s.z); s.x = x; s.z = z;
    if (d > 2 || Math.hypot(x - c.x, z - c.z) > 30) { s.acc = 0; return; }
    s.acc += d;
    const sd = typeof stride === 'function' ? stride(d / Math.max(dt, 1e-3)) : stride;
    if (s.acc < sd) return;
    s.acc -= sd;
    if (stepBudget-- <= 0) return;
    _p.x = x; _p.z = z; fx(typeof base === 'function' ? base(d / Math.max(dt, 1e-3)) : base, vol, _p, 1, 0, 9);
  }
  const humanStride = v => (v > 3.2 ? 1.05 : 0.72), humanStep = v => (v > 3.2 ? 'sfx_foot_sand_run' : 'sfx_foot_sand_walk');
  const camelStride = v => (v > 3 ? 1.6 : 1.15), camelStep = v => (v > 3 ? 'sfx_camel_run' : 'sfx_camel_walk');
  function updateWalkers(dt) {
    const A = G.actors; if (!A || !live() || G.state.mode === 'title') return;
    stepBudget = 3;
    for (let l = 0; l < 2; l++) { const L = l ? A.raiders && A.raiders.all : A.npcs && A.npcs.all; if (L) for (let i = 0; i < L.length; i++) { const a = L[i], p = a.pos; if (!p || (a.root && !a.root.visible) || a.visible === false) continue; walker(a, p.x, p.z, dt, humanStride, humanStep, 0.85); } }
    const cm = A.camels && A.camels.all;
    if (cm) for (let i = 0; i < cm.length; i++) { const a = cm[i], p = a.pos; if (!p || a.ridden || (a.root && !a.root.visible)) continue; walker(a, p.x, p.z, dt, camelStride, camelStep, 0.9); }
    const wp = A.wolves && A.wolves.pack;
    if (wp) for (let i = 0; i < wp.length; i++) { const w = wp[i]; if (w.hidden) continue; walker(w, w.x, w.z, dt, 0.55, 'sfx_wolf_paw', 0.8); }
  }

  // ---------------------------------------------------------------------------------------------------- body, cues, UI
  function step(surface, weight = 1, pan = 0) {
    const run = weight > 0.9, b = surface === 'gravel' ? 'sfx_foot_gravel' : surface === 'soft' ? 'sfx_foot_soft' : surface === 'camel' ? (run ? 'sfx_camel_run' : 'sfx_camel_walk') : run ? 'sfx_foot_sand_run' : 'sfx_foot_sand_walk';
    fx(b, clamp(weight, 0.4, 1.3), null, 1, pan);
  }
  function thump(volume = 1) { fx('sfx_thump', volume); }
  function exhale(volume = 1) { fx('sfx_exhale', volume); }
  function note(i, volume = 1) {
    if (!live()) return;
    const p = pool('sfx_oud_pluck'); if (!p) return;
    const k = ((i % 16) + 16) % 16, f0 = SCALE[k % 8] * (k >= 8 ? 2 : 1);
    let best = null, bs = 99, bf = 0;
    for (const id of p) { const hz = (meta(id) || {}).hz; if (!hz) continue; for (let o = -3; o <= 2; o++) { const f = f0 * Math.pow(2, o), s = Math.abs(12 * Math.log2(f / hz)); if (s < bs) { bs = s; best = id; bf = f / hz; } } }
    if (!best) return;
    O.volume = 0.9 * volume; O.rate = 1; O.at = null; O.pan = 0; O.t = 0; O.bus = null; O.j = 0; O.ref = 14; O.id = best; O.exact = bf;   // the nearest pluck, pitched exactly
    play('sfx_oud_pluck', O);
  }
  function ui(kind) { fx(kind === 'confirm' ? 'sfx_ui_confirm' : kind === 'back' ? 'sfx_ui_back' : kind === 'tick' ? 'sfx_ui_hint' : kind === 'blip' ? 'sfx_ui_blip' : 'sfx_ui_tap', 1); }
  function beatBpm() { return Math.max(steadyOn ? bpm : 0, hbReq, thirstBeat ? 72 : 0, lowBeat ? 96 : 0); }

  // ---------------------------------------------------------------------------------------------------- API
  const A = {
    runWhenPaused: true,
    get unlocked() { return unlocked; },
    get level() {
      if (!live()) return 0;
      analyser.getFloatTimeDomainData(analyserBuf);
      let s = 0; for (let i = 0; i < analyserBuf.length; i++) s += analyserBuf[i] * analyserBuf[i];
      return Math.sqrt(s / analyserBuf.length);
    },
    get state() { return ctx ? ctx.state : 'none'; },
    get rush() { return rush; },
    get gr() { return limiter ? limiter.reduction : 0; },
    get stats() { return stats; },
    get voices() { return busy; },
    unlock() {
      if (!ctx && !build()) return;
      if (ctx.state !== 'running' && !suspendedByApp) { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      if (!keepAlive) {
        // iOS: a playing <audio> element moves the page to the "playback" session, so WebAudio is audible with the ring switch off
        try {
          keepAlive = document.createElement('audio');
          keepAlive.setAttribute('playsinline', ''); keepAlive.setAttribute('x-webkit-airplay', 'deny');
          keepAlive.loop = true; keepAlive.preload = 'auto'; keepAlive.src = silentWavUrl();
          const p = keepAlive.play(); if (p && p.catch) p.catch(() => {});
        } catch { keepAlive = null; }
      }
      makeVoices();                                                          // PF-04: inside the gesture
      if (!unlocked) {
        unlocked = true;
        for (const id of ['amb_wind_calm', 'amb_wind_strong', 'amb_sandstorm', 'amb_storm_whistle', 'amb_rain']) bed(id, true);
        for (const id of ['amb_night', 'amb_rush', 'amb_firasa']) bed(id, false);
        bed('amb_fire', false, 'dry');
        decodeAll(); G.events.emit('audio:unlocked');
      }
    },
    setVolumes(v = {}) {
      for (const k of ['master', 'music', 'sfx', 'voice']) if (typeof v[k] === 'number') vol[k] = clamp01(v[k]);
      if (!ctx) return;
      const t = now();
      master.gain.setTargetAtTime(vol.master * TRIM * (paused ? 0.35 : 1), t, 0.05);
      musicBus.gain.setTargetAtTime(vol.music, t, 0.05);
      sfxBus.gain.setTargetAtTime(vol.sfx, t, 0.05);
      ambBus.gain.setTargetAtTime(vol.sfx * 0.9, t, 0.05); ambDry.gain.setTargetAtTime(vol.sfx * 0.9, t, 0.05);
    },
    suspend() {
      suspendedByApp = true; if (ctx && ctx.state === 'running') { const p = ctx.suspend(); if (p && p.catch) p.catch(() => {}); } if (keepAlive) { try { keepAlive.pause(); } catch { /* ignore */ } }
      for (const v of mvoices) if (v.playing) { try { v.el.pause(); } catch { /* ignore */ } }
    },
    resume() {
      suspendedByApp = false;
      if (!ctx || !unlocked) return;
      if (ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      if (keepAlive) { const p = keepAlive.play(); if (p && p.catch) p.catch(() => {}); }
      for (const v of mvoices) if (v.playing) { const p = v.el.play(); if (p && p.catch) p.catch(() => {}); }
    },
    get pcmBytes() { let b = 0; for (const x of buffers.values()) if (x) b += x.length * x.numberOfChannels * 4; return b; },
    get musicMode() { return musicMode; },
    music(id, o = {}) { wantedMusic = id || null; wantedFade = o.fade === undefined ? 2 : o.fade; if (live() && (!track || track.id !== wantedMusic)) startMusic(wantedMusic, wantedFade); },
    sfx, loop,
    ambience(o = {}) { for (const k of ['wind', 'storm', 'fire', 'night', 'rain']) if (k in o) manual[k] = o[k] === null || o[k] === undefined ? null : clamp01(o[k]); bedClock = 0; },
    step, thump, exhale, note, ui,
    heartbeat(v, volume = 1) { hbReq = v ? clamp(v, 40, 140) : 0; hbReqVol = volume; },
    duck(db, seconds) {
      duckDb = Math.min(0, db || 0);
      if (!ctx) return;
      duckNode.gain.setTargetAtTime(Math.pow(10, duckDb / 20), now(), 0.12);
      duckUntil = duckDb < 0 && seconds !== Infinity && seconds !== undefined ? now() + seconds : Infinity;
    },
    update(dt) {
      if (!ctx) return;
      if (unlocked && !suspendedByApp && ctx.state !== 'running' && (G.time.frame & 63) === 0) { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      if (!live()) return;
      const t = now();
      if ((G.time.frame & 255) === 0) decodeAll();                         // PF-04: effects that arrived since (never music)
      if ((track ? track.id : null) !== wantedMusic && (track || wantedMusic)) startMusic(wantedMusic, wantedFade);
      if (track && track.stream) streamSeam(track, t);
      for (let i = dying.length - 1; i >= 0; i--) if (t > dying[i].dead) { killTrack(dying[i]); dying.splice(i, 1); }
      if (duckUntil !== Infinity && t >= duckUntil) { duckUntil = Infinity; duckDb = 0; duckNode.gain.setTargetAtTime(1, t, 0.3); }
      // heartbeat: ONE beat sample fired at the wanted bpm (steady 60→96, thirst 72, low poise in a fight 96, scripted)
      const cb = G.sys && G.sys.combat;
      lowBeat = !!(cb && cb.active && cb.player && cb.player.poise < 30 && cb.player.state !== 'down');
      const b = beatBpm();
      if (b > 0) { if (nextBeat < t) nextBeat = t + 0.02; let guard = 0; while (nextBeat < t + 0.2 && guard++ < 4) { fx('sfx_heartbeat', b === hbReq ? hbReqVol * beatVol : beatVol, null, 1, 0, 14, nextBeat); nextBeat += 60 / b; } } else nextBeat = 0;
      bedClock -= Math.min(dt || 0.016, 0.1); if (bedClock <= 0) { bedClock = 0.15; updateBeds(); }
      updateWalkers(Math.min(dt || 0.016, 0.1));
    },
  };

  // ---------------------------------------------------------------------------------------------------- events
  const on = (name, fn) => G.events.on(name, e => { try { fn(e || {}); } catch (err) { console.warn('[audio]', name, err); } });
  const foe = e => (e && e.foe && e.foe.pos ? e.foe.pos : null), atE = e => (e && e.x !== undefined ? e : null);
  on('audio:unlocked', () => { A.setVolumes(G.save.settings); });
  on('settings:changed', () => A.setVolumes(G.save.settings));
  on('level:loaded', () => decodeAll());
  on('pause', e => { paused = !!e.paused; A.setVolumes({}); });
  on('player:step', e => { if (e.camel) step('camel', e.run ? 1 : 0.85); else step(e.surface || 'sand', e.run ? 1 : 0.8, e.foot === 'L' ? -0.08 : 0.08); });
  on('player:swing', e => fx('sfx_torch', 0.9, atE(e)));
  on('player:mounted', () => { fx('sfx_saddle', 1); fx('sfx_camel_grunt', 0.8); });
  on('player:dismounted', () => { fx('sfx_saddle', 0.7); fx('sfx_foot_sand_run', 1); });
  on('player:knockdown', () => { fx('sfx_bodyfall', 1); fx('sfx_hurt_dhari', 0.6); });
  on('weather:gustWarn', () => fx('sfx_gust_warn', 0.8));
  on('weather:gust', e => fx('sfx_gust', 0.75 + 0.25 * clamp01(e.strength || 1)));
  on('wolf:telegraph', e => fx('sfx_snarl', 1, atE(e)));
  on('wolf:lunge', e => fx('sfx_wolf_lunge', 1, atE(e)));
  on('wolf:feint', e => fx('sfx_snarl', 0.6, atE(e)));
  on('wolf:whiff', () => fx('sfx_torch', 0.7));
  on('wolf:repelled', e => { fx('sfx_wolf_yelp', 0.8, atE(e)); fx('sfx_torch', 0.6); });
  on('wolf:bite', e => { fx('sfx_wolf_bite', 1, atE(e)); if (e.target !== 'player') fx('sfx_calf', 0.8, atE(e)); else fx('sfx_hurt_dhari', 0.8); });
  on('wolf:grapple', e => { fx('sfx_wolf_close', 1, atE(e)); if (G.state.flags && G.state.flags.jambiya) fx('sfx_jambiya_draw', 0.9); });
  on('wolf:driven', e => fx('sfx_wolf_yelp', 1, atE(e)));
  on('steady:start', () => { steadyOn = true; A.duck(-9, Infinity); bpm = 60; });
  on('steady:progress', e => { if (steadyOn) bpm = 60 + 36 * clamp01(e.p || 0); });
  on('steady:stage', () => fx('sfx_steady_hit', 1));
  on('steady:end', e => { steadyOn = false; A.duck(0, 0); if (e.ok) { fx('sfx_drum', 0.9); exhale(1); } else thump(0.8); });
  on('survival:drink', () => fx('sfx_drink', 1));
  on('survival:level', e => { if (e.step === 40) exhale(0.8); else if (e.step === 30) fx('sfx_breath_dry', 0.9); else if (e.step === 15) thirstBeat = true; });
  on('survival:changed', () => { const s = G.sys && G.sys.survival; if (thirstBeat && s && s.thirst > 15) thirstBeat = false; });
  on('survival:collapse', () => { fx('sfx_bodyfall', 1); thump(0.6); });   // two coincident impacts: the thump under the fall (−13.8 → impact row)
  on('survival:breath', e => fx('sfx_breath_dry', e && e.thirst < 20 ? 1.1 : 0.9));
  on('firasa:seen', () => note(noteIx++ % 8, 0.7));
  on('firasa:ping', e => { const yaw = (G.actors.cam && G.actors.cam.yaw) || 0, b = ((e.bearing || 0) * Math.PI) / 180; fx('sfx_firasa_ping', 0.9, null, 1, clamp(Math.sin(b - (Math.PI - yaw)), -1, 1) * 0.8); });
  on('stars:found', () => note(noteIx++, 1));
  on('beat:start', () => { noteIx = 0; hbReq = 0; });
  on('beat:fail', () => fx('sfx_drum', 0.7));
  on('card:show', () => fx('sfx_drum', 0.5));
  on('choice:made', () => ui('confirm'));
  on('hint:show', () => ui('tick'));
  on('dialogue:line', () => ui('blip'));
  on('objective:done', () => note(2, 0.45));
  on('state:mode', e => { if (e.mode === 'title') { hbReq = 0; steadyOn = false; thirstBeat = false; A.duck(0, 0); } });
  // ---- the fight (sound mapping only: the fight emits, this listens)
  on('combat:start', e => {
    if (G.assets.audioData && G.assets.audioData('music_battle')) { fightMusic = { prev: wantedMusic }; A.music('music_battle', { fade: 1.2 }); }
    if (musicMode === 'buffer') decode('music_victory');
    if (e.weapon === 'sword') fx('sfx_sword_draw', 1);
    combo = 0;
  });
  on('combat:end', e => {
    if (e.result === 'won') { sfx('music_victory', { volume: 0.9 }); if (e.weapon === 'sword') fx('sfx_sword_sheathe', 0.9, null, 1, 0, 14, now() + 1.2); }
    if (fightMusic) { A.music(fightMusic.prev, { fade: e.result === 'won' ? 5 : 2.5 }); fightMusic = null; }
  });
  on('combat:telegraph', e => { if (e.kind !== 'charge') fx('sfx_effort_raider', 0.85, foe(e)); });   // the charge: its war cry comes with combat:shout
  on('combat:shout', e => { fx('sfx_warcry', 1, foe(e)); fx('sfx_drum', 0.5); });
  on('combat:feint', e => fx('sfx_effort_raider', 0.5, foe(e)));
  on('combat:strike', e => fx(e.kind === 'charge' ? 'sfx_swing_heavy' : 'sfx_swing', 1, foe(e)));
  on('combat:swing', e => { const k = e.combo || 1; fx(k >= 3 ? 'sfx_swing_heavy' : 'sfx_swing', 0.9); if (k >= 2 || (combo++ & 1)) fx('sfx_effort_dhari', 0.6); });
  on('combat:hit', e => {
    if (e.kind === 'block') { fx('sfx_block', 1, foe(e)); return; }
    fx('sfx_hit_body', e.kind === 'counter' ? 1.1 : 0.95, e.on === 'player' ? null : foe(e));
    if (e.on === 'player') fx('sfx_hurt_dhari', 0.9); else fx('sfx_hurt_raider', 0.85, foe(e));
  });
  on('combat:parry', e => fx('sfx_clash', 1, foe(e)));
  on('combat:riposte', () => fx('sfx_cue_counter', 0.9));
  on('combat:dodge', () => { fx('sfx_dodge', 0.9); fx('sfx_foot_sand_run', 0.9); });
  on('combat:evade', e => { fx('sfx_evade', e.perfect ? 1 : 0.7); if (e.perfect) fx('sfx_dodge', 0.7); });
  on('combat:whiff', e => fx('sfx_whiff', e.by === 'player' ? 0.8 : 0.9, e.by === 'player' ? null : foe(e)));
  on('combat:qte', e => { if (e.glint) fx('sfx_cue_glint', 1); else if (e.ok === true) { if (G.state.flags && G.state.flags.jambiya) fx('sfx_hit_body', 1); else fx('sfx_bodyfall', 0.8); } });   // the stab, or the kick's thud
  on('combat:bodyfall', e => fx('sfx_bodyfall', 1, atE(e)));
  on('combat:knockdown', () => { fx('sfx_bodyfall', 1); fx('sfx_hurt_dhari', 0.6); });
  on('combat:down', e => fx('sfx_groan', 0.9, foe(e)));
  on('combat:yield', e => { fx('sfx_groan', 0.7, foe(e)); fx('sfx_sword_drop', 0.9, foe(e)); });
  on('combat:flee', e => fx('sfx_foot_sand_run', 1, foe(e)));
  on('rifle:aim', () => fx('sfx_aim', 1));
  on('rifle:fire', () => fx('sfx_musket', 1));
  on('rifle:reload', () => fx('sfx_reload', 0.9));
  on('raider:fire', e => { fx('sfx_musket', 1, atE(e)); fx('sfx_whiz', 0.8); });
  on('shot:impact', e => fx('sfx_impact_sand', 0.9, atE(e), 1, 0, 9));
  return A;
}
