/**
 * Audio (ARCHITECTURE §9) — one WebAudio engine that only PLAYS SAMPLES from the manifest. Code only shapes them
 * (gain, pan, distance, restrained outdoor reflections, loop points). Close movement and voices stay dry.
 * EVENT-DRIVEN: gameplay only emits its documented events; chapters and the director may also call the API directly.
 *
 *   audio.unlock() · setVolumes({ master, music, sfx, voice }) · suspend() / resume() · unlocked
 *   audio.music(id | null, { fade = 2 })            seamless loop (manifest loopStart / loopEnd); the victory sting rides the music bus
 *   audio.sfx(id, { volume = 1, rate = 1, pan?, at?: {x,z} })   id = a file or a variant pool (sfx_foo → sfx_foo_1…n, no repeat)
 *   audio.loop(id, { volume = 1, fade = 0.4 }) → { setVolume(v, t = 0.3), stop(t = 0.4) }
 *   audio.ambience({ wind, storm, fire, night, rain })   0..1 overrides (null → automatic from weather / fires / sky)
 *   audio.heartbeat(bpm | 0, volume = 1) · duck(db, seconds) · note(i, volume = 1) · ui(kind) · thump(volume) · installMotion() → Promise
 *   audio.level (RMS of the master bus) · pcmBytes (decoded PCM held now, PF-04) · musicMode 'stream'|'buffer' · gr (limiter dB)
 *   audio.stats { played, stolen, dropped, peak } — voices: at MAX_VOICES the quietest / oldest voice is stolen (never the new sound)
 * Mix: files are loudness-matched per category in tools/assets.mjs (manifest `cat`); MIX below = per-category gain and reverb
 * send. Variety: pools with no immediate repeat (G.vrng), category-specific pitch / level variation; UI is stable and human
 * voices keep their identity. Music streams (PF-04) through <audio> elements; `?music=buffer` decodes it instead. Every call is safe before
 * unlock and with missing buffers (silent no-op). Nothing allocates per frame; nodes are created per sound event only.
 * P7-TIMING — every motion sound fires on the frame of its own motion:
 *   - ./motion.js (a lazy chunk installed at the first unlock: the boot keeps its size) maps the contacts and the fight / wolf / gun events.
 *   - `anim:contact` {actor, kind, foot, clip, layer, in} (humanoid.js / animal.js / the camel solver / player.js / raiders.js announce
 *     each contact a little ahead: `in` real s) and the hero's player:step drive the steps of everyone (each foot plant, camel pad, wolf
 *     paw), the whooshes (the blow's hand-speed peak), the falls (the hips impact), the kick, the stab, the bite (jaw closure), the bark
 *     (jaw opening), the camel's kneel / rise, the mount (the saddle) and the dismount (the landing). Two contacts of one kind on one
 *     actor within 80 ms are ONE sound (a pace couplet). Others' contacts beyond 30 m are not heard.
 *   - An event plays the layers of manifest.sounds (game/assets-src/sound-map.json → tools/sound_markers.mjs): {ids, pk (each file's
 *     decoded peak delay inside its play window, ms), seg / segs (play window), gain, off (s from the contact), rate, j (±st), g (±dB)}.
 *     Each layer is scheduled on the AudioContext clock so its PEAK lands on the contact (+ off); a start already past skips into the
 *     buffer (4 ms fade-in). Impacts decided by the fight (hit, block, parry) fire on their event with windows that start at the transient.
 *   - The report of a distant gun lags its flash by d / 343 s; the whiz and the sand impact land when the ball does (BALL m/s).
 */
import { clamp, clamp01 } from '../core/math.js';

const MAX_VOICES = 24;
/** master trim: the mix targets were set against the limiter's own make-up gain at a −2 dB threshold (+0.6 dB) */
const TRIM = 1.07;
/** category → [gain, outdoor reverb send] */
const MIX = { gun: [1, 0.045], impact: [0.94, 0.015], swing: [1, 0], effort: [0.88, 0], foot: [1, 0], camel: [1, 0], creature: [0.9, 0], foley: [1, 0],
  env: [1, 0.02], body: [1, 0], cue: [0.85, 0], ui: [0.85, 0], amb: [1, 0], sting: [1, 0], music: [1, 0] };
/** [maximum pitch variation in semitones, level variation in dB]. Sample variants supply the main variety. */
const VARIATION = { ui: [0, 0], cue: [0, 0.3], effort: [0.18, 0.6], body: [0.15, 0.6], creature: [0.35, 0.8], gun: [0.15, 0.4] };
const pitchJitter = (cat, value = 1) => Math.min(value, VARIATION[cat]?.[0] ?? 1);
const gainJitter = (cat, value = 1.5) => Math.min(value, VARIATION[cat]?.[1] ?? 1.5);
/** Hijaz on D — star / clue notes from the recording palette's plucked string (legacy sfx_oud_pluck asset id). */
const SCALE = [293.66, 311.13, 369.99, 392.0, 440.0, 466.16, 523.25, 587.33];
/** the story's rain (ch5) is weather.rain(0.5): that is the rain bed's normal (full) strength */
const RAIN_FULL = 0.5;
/** old ids that chapters still name */
const ALIAS = { sfx_shot: 'sfx_musket', sfx_camel: 'sfx_camel_bellow', sfx_water: 'sfx_water_pour', sfx_rain: 'amb_rain', sfx_bell_loop: 'amb_bell_run' };
/** P7-TIMING: speed of sound (m/s) · a matchlock ball (m/s, assumed: ≈ 300–450 for black powder) · others' contacts heard within (m) */
const BALL = 320, HEAR = 30;

let SILENT = null;
function silentWavUrl() {
  if (SILENT) return SILENT;
  // Prime the media elements in the score’s stereo format so WebKit keeps the same channels on first play.
  const sampleRate = 44100, channels = 2, n = sampleRate * channels / 2; // half a second of 8-bit PCM
  const b = new Uint8Array(44 + n), dv = new DataView(b.buffer);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, channels, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate * channels, true); dv.setUint16(32, channels, true); dv.setUint16(34, 8, true); w(36, 'data'); dv.setUint32(40, n, true);
  b.fill(128, 44);
  SILENT = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  return SILENT;
}
const isMusic = id => /^music_/.test(id);
// The 44.1 kHz LAME one-shots carry 1105 encoder/decoder priming samples. A
// decoder can keep them ahead of a contact. Align only the known cues whose
// surplus duration and measured quiet lead-in both confirm the delay.
export function alignCombatAttack(id, buf, entry) {
  // These recordings have signal in their first 10 ms, often well before their
  // strongest resonance. Compare that opening window.
  const recordedOpening = /^sfx_(?:(?:musket|saddle|nostril|whiff|wolf_lunge|camel_run|bell)_[12]|camel_walk_[123]|wolf_bite|aim|reload_(?:lock|rod|leather))$/.test(id);
  const mark = recordedOpening ? 5 : entry?.pk;
  if (!(mark >= 5 && mark <= 20) || buf.numberOfChannels !== 1) return;
  if (!recordedOpening && !/^sfx_(?:hit_body_|block_|clash_|bodyfall_2$|dodge_|evade_|wolf_(?:paw|yelp)_)/.test(id)) return;
  const padding = 1105 / 44100, excess = buf.duration - entry?.dur;
  if (!(excess >= padding - 0.001 && excess <= padding + 1152 / 44100 + 0.001)) return;
  const samples = buf.getChannelData(0), shift = Math.round(padding * buf.sampleRate);
  // Compare the same 10 ms window with and without the MPEG delay. Preserve
  // the recording when the decoder supplied only trailing padding.
  const start = Math.round((mark - 5) * buf.sampleRate / 1000);
  const end = start + Math.round(0.010 * buf.sampleRate);
  if (end + shift > samples.length) return;
  let prefix = 0, attack = 0;
  for (let i = start; i < end; i++) {
    prefix += samples[i] * samples[i];
    attack += samples[i + shift] * samples[i + shift];
  }
  if (prefix >= attack * 0.01) return;
  samples.copyWithin(0, shift);
  samples.fill(0, samples.length - shift);
}
const MUSIC_MODE = (() => { try { return new URLSearchParams(location.search).get('music') === 'buffer' ? 'buffer' : 'stream'; } catch { return 'stream'; } })();

// Touch and pen activate playback on release. Mouse and keyboard activate on press.
export function listenForAudioGesture(audio) {
  const events = ['pointerdown', 'pointerup', 'keydown'];
  function unlock(event) {
    if (!event.isTrusted || navigator.userActivation?.isActive === false) return;
    if (event.type === 'pointerdown' && event.pointerType !== 'mouse') return;
    audio.unlock();
  }
  for (const type of events) window.addEventListener(type, unlock, true);
}

export function createAudio(G) {
  /** @type {AudioContext|null} */
  let ctx = null;
  let unlocked = false, suspendedByApp = false, keepAlive = null;
  let pendingUi = null, uiDeadline = 0;
  let master, limiter, musicBus, sfxBus, ambBus, ambDry, duckNode, analyser, analyserBuf, fadeIn, fadeOut;
  const send = {};                     // category → reverb send gain
  const vol = { master: 0.9, music: 0.7, sfx: 1, voice: 1 };
  const buffers = new Map();           // id → AudioBuffer | null (failed) ; absent = not decoded yet
  const decoding = new Set();
  const pools = new Map(), lastPick = new Map();
  let poolSrc = null;
  const stats = { played: 0, stolen: 0, dropped: 0, peak: 0, missing: 0, vocalSkipped: 0 };
  const V = []; for (let i = 0; i < MAX_VOICES; i++) V.push({ src: null, g: null, lvl: 0, t0: 0, actor: null, rank: 0, utterance: 0 });
  let busy = 0;
  const vocalClocks = new WeakMap(), heroVoice = {};
  let vocalActor = null, vocalRank = 0, vocalId = 0, nextVocalId = 0, ambientFocus = 1;

  let track = null, wantedMusic = null, wantedFade = 2, fightMusic = null;
  const beds = {};
  const manual = { wind: null, storm: null, fire: null, night: null, rain: null };
  let bedClock = 0, lfo = 0, rush = 0;
  let firePanner = null, firePanTarget = 0;
  let bpm = 0, beatVol = 1, nextBeat = 0, duckUntil = Infinity, duckDb = 0, steadyOn = false, thirstBeat = false, lowBeat = false, hbReq = 0, hbReqVol = 1;
  let noteIx = 0, paused = false;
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
    ctx.addEventListener('statechange', flushUi);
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
    if (ctx.createStereoPanner) {
      firePanner = ctx.createStereoPanner();
      firePanner.connect(ambDry);
    }
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    // A small reflection only for reports, hard impacts and environmental accents; no room tail on close foley or voices.
    const conv = ctx.createConvolver(), sr = ctx.sampleRate, n = Math.floor(sr * 0.45), ir = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {                                   // decaying white noise, unit energy (a flat response) …
      const d = ir.getChannelData(c); let e = 0, lp = 0;
      for (let i = Math.floor(sr * 0.018); i < n; i++) { const t = i / sr; d[i] = (lcg() * 2 - 1) * Math.exp(-t * 13) * (t < 0.06 ? 1.3 : 1); e += d[i] * d[i]; }
      e = 1 / Math.sqrt(e);
      for (let i = 0; i < n; i++) { const k = Math.min(0.9, 0.2 + (i / sr) * 0.9); lp += (1 - k) * (d[i] * e - lp); d[i] = lp; }   // … then darker as it decays (unity at DC)
    }
    conv.buffer = ir; conv.normalize = false; conv.connect(sfxBus);
    for (const k in MIX) if (MIX[k][1]) { const s = ctx.createGain(); s.gain.value = MIX[k][1]; s.connect(conv); send[k] = s; }
    fadeIn = new Float32Array(32); fadeOut = new Float32Array(32);
    for (let i = 0; i < 32; i++) { const k = i / 31; fadeIn[i] = Math.sin(k * Math.PI / 2); fadeOut[i] = Math.cos(k * Math.PI / 2); }
    return true;
  }

  function decode(id, decoder = ctx) {
    if (!decoder || buffers.has(id) || decoding.has(id)) return;
    const data = G.assets.audioData(id);
    if (!data || !data.byteLength) return;
    decoding.add(id);
    let fin = false;
    const done = buf => {
      if (fin) return;
      fin = true; decoding.delete(id);
      if (buf) alignCombatAttack(id, buf, meta(id));
      if (buf || decoder === ctx) buffers.set(id, buf || null);
      if (id === pendingUi) flushUi();
      if (id === 'sfx_ui_tap') decodeAll();
    };
    try {
      // PF-04: an effect decodes from the downloaded bytes themselves (detached: the encoded copy is freed); music from a copy
      const p = decoder.decodeAudioData(isMusic(id) || decoder !== ctx ? data.slice(0) : data, b => done(b), () => done(null));
      if (p && p.catch) p.catch(() => done(null));
    } catch { done(null); }
  }
  function decodeAll() {
    if (!ctx || decoding.has('sfx_ui_tap')) return;
    const a = G.assets.manifest && G.assets.manifest.audio;
    if (a) for (const id in a) if (!isMusic(id)) decode(id);
  }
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
  const pausedVoice = v => v.playing && v.el.paused && !v.el.ended;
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
  function cameraPan(dx, dz, distance) {
    // A cinematic cut can face away from the orbit camera's stored yaw.
    const right = G.camera.matrixWorld?.elements;
    const yaw = G.actors?.cam?.yaw || 0;
    const lateral = right ? dx * right[0] + dz * right[2] : -dx * Math.cos(yaw) + dz * Math.sin(yaw);
    return clamp(lateral / Math.max(distance, 1) * 0.85, -1, 1);
  }
  function spatial(at, pan, ref) {
    sp.gain = 1; sp.pan = pan || 0;
    if (!at) return sp;
    const c = G.camera.position, dx = at.x - c.x, dz = at.z - c.z, d = Math.hypot(dx, dz);
    sp.pan = cameraPan(dx, dz, d);
    sp.gain = 1 / (1 + Math.pow(d / ref, 1.5));
    return sp;
  }
  /** One voice per actor. Pain can replace an effort; an idle breath cannot replace pain. Never queue a stale vocal response. */
  function vocal(actor, rank, gap, action) {
    if (!live()) return false;
    actor = actor || G.actors?.player?.actor || heroVoice;
    const t = now(), clock = vocalClocks.get(actor);
    if (clock && t < clock.until && rank <= clock.rank) { stats.vocalSkipped++; return false; }
    for (const v of V) if (v.src && v.actor === actor && v.rank > rank) { stats.vocalSkipped++; return false; }
    const prevActor = vocalActor, prevRank = vocalRank, prevId = vocalId, played = stats.played, id = ++nextVocalId;
    vocalActor = actor; vocalRank = rank; vocalId = id;
    try { action(); } finally { vocalActor = prevActor; vocalRank = prevRank; vocalId = prevId; }
    if (stats.played === played) return false;
    for (const v of V) {
      if (!v.src || v.actor !== actor || v.utterance === id) continue;
      try { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.006); v.src.stop(t + 0.025); } catch { /* already over */ }
      v.actor = null;
    }
    if (clock) { clock.until = t + gap; clock.rank = rank; }
    else vocalClocks.set(actor, { until: t + gap, rank });
    return true;
  }
  /** a free voice slot, or the quietest / oldest one stolen (a 15 ms fade) — the new sound is never dropped (unless every voice is
   *  scheduled ahead: stats.dropped) */
  function slot(t) {
    if (busy < MAX_VOICES) for (let i = 0; i < MAX_VOICES; i++) if (!V[i].src) return V[i];
    let w = null, ws = Infinity;
    for (let i = 0; i < MAX_VOICES; i++) { const v = V[i], s = v.t0 > t + 1e-3 ? Infinity : v.lvl / (1 + (t - v.t0) * 3); if (v.src && s < ws) { ws = s; w = v; } }   // (P7: a sound scheduled ahead is never the one stolen)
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
    const v = (o.volume === undefined ? 1 : o.volume) * mx[0] * s.gain * Math.pow(10, (rnd() * 2 - 1) * gainJitter(cat) / 20);
    if (v < 0.003) return;
    const J = pitchJitter(cat, o.j);
    const st = o.exact ? 12 * Math.log2(o.exact) : clamp(12 * Math.log2(o.rate || 1) + (rnd() * 2 - 1) * J, -J, J);
    const t = Math.max(now(), o.t || 0), vs = slot(t); if (!vs) { stats.dropped++; return; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = Math.pow(2, st / 12);
    const g = ctx.createGain(); g.gain.value = v; src.connect(g);
    route(vs, src, g, v, s.pan, cat, mx, o.bus, t);
    src.start(t);
  }
  /** a voice's graph: gain → equal-power panner → bus (+ the reverb send of its category); the slot keeps it */
  function route(vs, src, g, v, pan, cat, mx, bus, t) {
    let out = g;                                                            // every voice through an equal-power panner: the same
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; } else g.gain.value = v * Math.SQRT1_2;   // power centred or not
    out.connect(bus || sfxBus); if (send[cat] && mx[1] > 0) out.connect(send[cat]);
    vs.src = src; vs.g = g; vs.lvl = v; vs.t0 = t; vs.actor = vocalActor; vs.rank = vocalRank; vs.utterance = vocalId;
    busy++; stats.played++; if (busy > stats.peak) stats.peak = busy;
    src.onended = () => { if (vs.src === src) { vs.src = null; vs.actor = null; busy--; } };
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
    const base = ALIAS[id] || id;
    if (K.pre && K.pre(base, o)) return;                                    // P7 (motion.js): a gun's report by distance, a bellow, a timed whiz
    O.volume = o.volume; O.rate = o.rate; O.at = o.at || null; O.pan = o.pan || 0; O.ref = o.ref || 14; O.t = o.delay ? now() + o.delay : 0; O.j = undefined; O.bus = null; O.id = null; O.exact = 0; play(id, O);
    if (K.post) K.post(base, o, meta(pickedId));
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
    b.g = ctx.createGain(); b.g.gain.value = 0; b.g.connect(b.dest === 'dry' ? (firePanner || ambDry) : ambBus);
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
    if (Math.abs(v - b.level) > 0.004) {
      b.level = v;
      // The mono fire panner already splits power between the two output channels.
      b.g.gain.setTargetAtTime(v * (b.dest === 'dry' && firePanner ? 1 : Math.SQRT1_2), now(), tc);
    }
    if (v <= 0.002) { b.off += 0.15; if (b.off > 2.5) bedStop(b); } else b.off = 0;
  }
  function updateBeds() {
    lfo += 0.15;
    // Give contact sounds space in a fight without overriding a chapter's music / ambience duck or fire-only scene.
    const fighting = G.sys?.combat?.active || G.actors?.wolves?.fighting;
    const focus = G.state.mode === 'play' && fighting ? 0.63 : 1;
    if (focus !== ambientFocus) {
      const tc = focus < ambientFocus ? 0.12 : 0.55;
      ambientFocus = focus;
      ambBus.gain.setTargetAtTime(vol.sfx * 0.9 * focus, now(), tc);
      ambDry.gain.setTargetAtTime(vol.sfx * 0.9 * focus, now(), tc);
    }
    const W = G.world || {}, weather = W.weather, sky = W.sky;
    let wind = 0.12, storm = 0, fire = 0, night = 0, rain = 0;
    if (weather && weather.wind) wind = 0.1 + 0.75 * clamp01(weather.wind.strength || 0);
    if (weather && weather.visibility < 400) storm = clamp01(1 - (weather.visibility - 12) / 70);
    if (weather && weather.stormLevel) storm = Math.max(storm, clamp01(weather.stormLevel));
    if (weather && weather.gusting) { wind = 1; storm = Math.max(storm, 0.6); }
    if (weather && weather.rainLevel) rain = clamp01(weather.rainLevel / RAIN_FULL);
    if (sky && sky.uniforms && sky.uniforms.uNight) night = clamp01(sky.uniforms.uNight.value);
    const fires = W.props && W.props.fires;
    let firePower = 0, fireBalance = 0;
    if (fires && fires.length) {
      const c = G.camera.position;
      for (const f of fires) {
        if (!f?.lit || !f.position) continue;
        const dx = f.position.x - c.x, dz = f.position.z - c.z, distance = Math.hypot(dx, dz);
        if (distance >= 20) continue;
        const level = Math.pow(1 - distance / 20, 1.6);
        fire = Math.max(fire, level);
        firePower += level * level;
        fireBalance += level * level * cameraPan(dx, dz, distance);
      }
    }
    // Nearby fires share one crackle loop. Blend their bearings as the listener passes between them.
    const pan = firePower ? fireBalance / firePower : 0;
    if (firePanner && Math.abs(pan - firePanTarget) > 0.005) {
      firePanTarget = pan;
      firePanner.pan.setTargetAtTime(pan, now(), 0.10);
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

  // ---------------------------------------------------------------------------------------------------- P7: contacts → sounds (./motion.js)
  /** P7: the motion part (./motion.js — the sound-map events of layers, contacts → sounds, the fight / wolf / gun events): a lazy chunk
   *  installed at the first unlock and retried until it loads (every ≈ 4 s while live: a failed fetch on a phone never leaves the
   *  session without its motion sounds); K = the voice internals it plays through */
  const K = { fx, now, buffer, meta, MIX, spatial, slot, route, rnd, live, stats, vocal, pitchJitter, gainJitter, get ctx() { return ctx; }, budget: { n: 0 }, A: null, HEAR, BALL, pre: null, post: null };
  let motionP = null, motionN = 0;
  function installMotion() {
    if (!motionP) {
      // a failed fetch stays failed under its URL (the module map: the same import() never asks again): a retry asks for the chunk under
      // a new query — its path is the bundler's literal in this very function
      const u = motionN && /import\("([^"]+)"\)/.exec(String(installMotion));
      motionP = (u ? import(new URL(u[1], import.meta.url).href + '?r=' + motionN) : import('./motion.js')).then(m => { K.A = A; m.installMotion(G, K); }, e => { motionP = null; motionN++; console.warn('[audio] motion', e); });
    }
    return motionP;
  }

  // ---------------------------------------------------------------------------------------------------- body, cues, UI
  function thump(volume = 1) { fx('sfx_thump', volume); }
  function exhale(volume = 1) { vocal(null, 0, 1, () => fx('sfx_exhale', volume)); }
  function dryBreath(volume = 1) { vocal(null, 0, 1.4, () => fx('sfx_breath_dry', volume)); }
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
  function flushUi() {
    if (!pendingUi || !live() || !buffers.get(pendingUi)) return;
    const id = pendingUi;
    pendingUi = null;
    if (performance.now() <= uiDeadline) fx(id);
  }
  async function prepareTitleTap() {
    const id = 'sfx_ui_tap', Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (buffers.has(id) || decoding.has(id) || !G.save.settings.master || !G.save.settings.sfx) return;
    try {
      await G.assets.loadAudio(id);
      if (!buffers.has(id) && !decoding.has(id)) decode(id, ctx || (Offline && new Offline(1, 1, 44100)));
    } catch { /* The button can retry when pressed. */ }
  }
  function ui(kind) {
    const id = kind === 'confirm' ? 'sfx_ui_confirm' : kind === 'back' ? 'sfx_ui_back' : kind === 'tick' ? 'sfx_ui_hint' : kind === 'blip' ? 'sfx_ui_blip' : 'sfx_ui_tap';
    if (kind === 'tap' || kind === 'confirm') {
      pendingUi = null;
      if (!ctx || suspendedByApp || !vol.master || !vol.sfx) return;
      if (!live() || !buffers.get(id)) {
        // The first button starts the decoder in this same gesture. Keep only this press while it is timely.
        pendingUi = id; uiDeadline = performance.now() + 180;
        if (G.assets.audioData(id)) decode(id);
        else G.assets.loadAudio?.(id).then(() => decode(id), () => {});
        return;
      }
    }
    fx(id);
  }
  function beatBpm() { return Math.max(steadyOn ? bpm : 0, hbReq, thirstBeat ? 72 : 0, lowBeat ? 96 : 0); }

  // ---------------------------------------------------------------------------------------------------- API
  const A = {
    runWhenPaused: true,
    /** P7-TIMING tests: true tags each voice with its sound-map event (tools/check_sync.cjs reads it) */
    trace: false,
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
      if (suspendedByApp) return;
      if (unlocked) {
        if (!live() || keepAlive?.paused || mvoices.some(pausedVoice)) this.resume();
        return;
      }
      if (!ctx && !build()) return;
      if (ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      if (!keepAlive) {
        // iOS: a playing <audio> element moves the page to the "playback" session, so WebAudio is audible with the ring switch off
        try {
          keepAlive = document.createElement('audio');
          keepAlive.setAttribute('playsinline', ''); keepAlive.setAttribute('x-webkit-airplay', 'deny');
          keepAlive.loop = true; keepAlive.preload = 'auto'; keepAlive.src = silentWavUrl();
          const p = keepAlive.play(); if (p && p.catch) p.catch(() => {});
        } catch { keepAlive = null; }
      }
      makeVoices(); installMotion();                                         // PF-04: inside the gesture · P7: (again, if its fetch failed)
      unlocked = true;
      for (const id of ['amb_wind_calm', 'amb_wind_strong', 'amb_sandstorm', 'amb_storm_whistle', 'amb_rain']) bed(id, true);
      for (const id of ['amb_night', 'amb_rush', 'amb_firasa']) bed(id, false);
      bed('amb_fire', false, 'dry');
      decode('sfx_ui_tap'); decode('sfx_ui_confirm'); decodeAll(); G.events.emit('audio:unlocked');
    },
    setVolumes(v = {}) {
      for (const k of ['master', 'music', 'sfx', 'voice']) if (typeof v[k] === 'number') vol[k] = clamp01(v[k]);
      if (!vol.master || !vol.sfx) pendingUi = null;
      if (!ctx) return;
      const t = now();
      master.gain.setTargetAtTime(vol.master * TRIM * (paused ? 0.35 : 1), t, 0.05);
      musicBus.gain.setTargetAtTime(vol.music, t, 0.05);
      sfxBus.gain.setTargetAtTime(vol.sfx, t, 0.05);
      ambBus.gain.setTargetAtTime(vol.sfx * 0.9 * ambientFocus, t, 0.05); ambDry.gain.setTargetAtTime(vol.sfx * 0.9 * ambientFocus, t, 0.05);
    },
    suspend() {
      pendingUi = null;
      suspendedByApp = true; if (ctx && ctx.state === 'running') { const p = ctx.suspend(); if (p && p.catch) p.catch(() => {}); } if (keepAlive) { try { keepAlive.pause(); } catch { /* ignore */ } }
      for (const v of mvoices) if (v.playing) { try { v.el.pause(); } catch { /* ignore */ } }
    },
    resume() {
      suspendedByApp = false;
      if (!ctx || !unlocked) return;
      if (ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      if (keepAlive?.paused) { const p = keepAlive.play(); if (p && p.catch) p.catch(() => {}); }
      for (const v of mvoices) if (pausedVoice(v)) { const p = v.el.play(); if (p && p.catch) p.catch(() => {}); }
    },
    get pcmBytes() { let b = 0; for (const x of buffers.values()) if (x) b += x.length * x.numberOfChannels * 4; return b; },
    get musicMode() { return musicMode; },
    music(id, o = {}) { wantedMusic = id || null; wantedFade = o.fade === undefined ? 2 : o.fade; if (live() && (!track || track.id !== wantedMusic)) startMusic(wantedMusic, wantedFade); },
    sfx, loop,
    ambience(o = {}) { for (const k of ['wind', 'storm', 'fire', 'night', 'rain']) if (k in o) manual[k] = o[k] === null || o[k] === undefined ? null : clamp01(o[k]); bedClock = 0; },
    thump, exhale, note, ui, installMotion,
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
      if ((G.time.frame & 255) === 0) { decodeAll(); installMotion(); }    // PF-04: effects that arrived since (never music) · P7: the motion chunk, if its fetch failed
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
      K.budget.n = 4;                                                      // P7: others' steps heard per frame
    },
  };

  // ---------------------------------------------------------------------------------------------------- events
  const on = (name, fn) => G.events.on(name, e => { try { fn(e || {}); } catch (err) { console.warn('[audio]', name, err); } });
  const foe = e => (e && e.foe && e.foe.pos ? e.foe.pos : null), atE = e => (e && e.x !== undefined ? e : null);
  on('audio:unlocked', () => { A.setVolumes(G.save.settings); });
  on('settings:changed', () => A.setVolumes(G.save.settings));
  on('level:loaded', () => decodeAll());
  on('pause', e => { paused = !!e.paused; A.setVolumes({}); });
  on('weather:gustWarn', () => fx('sfx_gust_warn', 0.8));
  on('weather:gust', e => fx('sfx_gust', 0.75 + 0.25 * clamp01(e.strength || 1)));
  on('steady:start', () => { steadyOn = true; A.duck(-9, Infinity); bpm = 60; });
  on('steady:progress', e => { if (steadyOn) bpm = 60 + 36 * clamp01(e.p || 0); });
  on('steady:stage', () => fx('sfx_steady_hit', 1));
  on('steady:end', e => { steadyOn = false; A.duck(0, 0); if (e.ok) { fx('sfx_drum', 0.9); exhale(1); } else thump(0.8); });
  on('survival:drink', () => fx('sfx_drink', 1));
  on('survival:level', e => { if (e.step === 40) exhale(0.8); else if (e.step === 30) dryBreath(0.8); else if (e.step === 15) thirstBeat = true; });
  on('survival:changed', () => { const s = G.sys && G.sys.survival; if (thirstBeat && s && s.thirst > 15) thirstBeat = false; });
  // (survival:collapse: he falls — director.js — and the fall sounds at its hips impact)
  on('survival:breath', e => dryBreath(e && e.thirst < 20 ? 0.9 : 0.7));
  const heardClues = new Set();
  on('firasa:seen', e => {
    if (e.group && heardClues.has(e.group)) return;
    if (e.group) heardClues.add(e.group);
    note(0, 0.7);
  });
  on('firasa:ping', e => {
    const b = (e.bearing || 0) * Math.PI / 180, right = G.camera.matrixWorld?.elements;
    const pan = right ? right[0] * Math.sin(b) - right[2] * Math.cos(b) : -Math.sin(b + (G.actors.cam?.yaw || 0));
    fx('sfx_firasa_ping', 0.9, null, 1, pan * 0.8);
  });
  on('stars:found', () => note(noteIx++, 1));
  on('beat:start', () => { heardClues.clear(); noteIx = 0; hbReq = 0; });
  on('beat:fail', () => fx('sfx_drum', 0.7));
  on('card:show', () => fx('sfx_drum', 0.5));
  on('choice:made', () => ui('confirm'));
  on('hint:show', () => ui('tick'));
  on('dialogue:open', () => ui('blip'));
  on('objective:done', () => note(2, 0.45));
  on('state:mode', e => { if (e.mode === 'title') { hbReq = 0; steadyOn = false; thirstBeat = false; A.duck(0, 0); prepareTitleTap(); } });
  // ---- the fight (sound mapping only: the fight emits, this listens)
  on('combat:start', () => {                                               // (no sword draw / sheathe: there is no draw motion)
    if (G.assets.audioData && G.assets.audioData('music_battle')) { fightMusic = { prev: wantedMusic }; A.music('music_battle', { fade: 1.2 }); }
    if (musicMode === 'buffer') decode('music_victory');
  });
  on('combat:end', e => {
    if (e.result === 'won') sfx('music_victory', { volume: 0.9 });
    if (fightMusic) { A.music(fightMusic.prev, { fade: e.result === 'won' ? 5 : 2.5 }); fightMusic = null; }
  });
  return A;
}
