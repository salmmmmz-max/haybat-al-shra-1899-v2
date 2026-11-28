/**
 * Audio (ARCHITECTURE §9) — one WebAudio engine: generated files (music, sfx) + procedural beds, steps, heartbeat,
 * plucked notes and UI ticks. EVENT-DRIVEN: gameplay only emits its documented events; chapters and the director may
 * also call the API directly (music, one-off sfx, ambience overrides).
 *
 *   audio.unlock() · setVolumes({ master, music, sfx, voice }) · suspend() / resume() · unlocked
 *   audio.music(id | null, { fade = 2 })           looped, 2 s self-crossfade at the seam
 *   audio.sfx(id, { volume = 1, rate = 1, pan?, at?: {x,z} })
 *   audio.loop(id, { volume = 1, rate = 1, fade = 0.4 }) → { setVolume(v, t = 0.3), stop(t = 0.4) }
 *   audio.ambience({ wind, storm, fire, night })   0..1 overrides (null → automatic from weather / fires / sky)
 *   audio.step(surface, weight) · heartbeat(bpm | 0) · duck(db, seconds) · note(i, volume = 1) · ui(kind) · thump(volume)
 *   audio.level → RMS of the master bus (dev/tests) · audio.pcmBytes → decoded PCM held now (PF-04) · audio.musicMode 'stream'|'buffer'
 * p4_stable PF-04 (study §4.3 (2): 108 MB of decoded music was never released): music STREAMS through <audio> elements into the music
 * bus (MediaElementAudioSourceNode; a pool of 5 voices blessed inside the unlock gesture — iOS lets an element play later only if a
 * gesture started it once; two voices per track keep the 2 s crossfade at the loop seam; the victory sting is a one-shot voice), so
 * no music is ever decoded into memory. `?music=buffer` (or a failed element) uses AudioBuffers instead: a track is decoded when it
 * is asked for and only the current one and the one a fight returns to are kept. Sound effects are decoded once when their file is
 * here (on unlock, at each level load and a cheap sfx-only check every 256 frames — never music), from the downloaded bytes themselves
 * (decodeAudioData detaches them: the encoded copy is freed).
 * Every call is safe before unlock and with missing buffers (silent no-op). Nothing here allocates per frame; nodes are
 * created per sound event only.
 * p2_combat mapping: combat:telegraph → grunt (the leader's charge: a shout) · combat:strike / combat:swing → whoosh ·
 * combat:hit → thud + grunt / scrape (block) · combat:parry → clash · combat:dodge → soft whoosh · combat:bodyfall → bodyfall ·
 * combat:start → music_battle (when loaded; the chapter's track comes back at combat:end, over the victory sting when won) ·
 * Dhari's poise < 30 in a fight → sfx_heartbeat loop · rifle:fire → musket · rifle:reload → reload · raider:fire → musket + whiz ·
 * wolf:feint → short snarl · wolf:whiff → a dull whoosh + puff · wolf:grapple → close snarl · wolf:driven → yelp · wolf:bite (not on Dhari) → the calf cries.
 */
import { clamp, clamp01 } from '../core/math.js';

const FILES = ['music_march', 'music_night', 'music_haya', 'sfx_camel', 'sfx_calf', 'sfx_howl', 'sfx_snarl', 'sfx_shot', 'sfx_water',
  'sfx_torch', 'sfx_qata', 'sfx_thunder', 'sfx_pulley', 'sfx_drum', 'sfx_gust', 'sfx_rain',
  // p2 (decoded when their group loaded them)
  'sfx_whoosh', 'sfx_whoosh2', 'sfx_clash', 'sfx_scrape', 'sfx_grunt', 'sfx_bodyfall', 'sfx_musket', 'sfx_reload', 'sfx_heartbeat', 'sfx_whiz',
  'sfx_wolf_close', 'sfx_staff', 'sfx_bell', 'sfx_camels_panic', 'music_battle', 'music_victory', 'music_chase', 'music_coldopen'];
/** Hijaz on D — the plucked star / clue notes */
const SCALE = [293.66, 311.13, 369.99, 392.0, 440.0, 466.16, 523.25, 587.33];
const MAX_VOICES = 14;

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
  let master, limiter, musicBus, sfxBus, ambBus, duckNode, analyser, analyserBuf;
  let noise = null, fadeIn = null, fadeOut = null;
  const vol = { master: 0.9, music: 0.7, sfx: 1, voice: 1 };
  const buffers = new Map();           // id → AudioBuffer | null (failed) ; absent = not decoded yet
  const decoding = new Set();
  let voices = 0;

  // music
  let track = null;                    // { id, buffer, gain, nextAt, dur, x, wanted }
  let wantedMusic = null, wantedFade = 2;
  // beds
  const bed = { wind: null, whistle: null, storm: null, fire: null, crackle: null, chirp: null, focus: null, rush: null };
  const manual = { wind: null, storm: null, fire: null, night: null };
  const cur = { wind: -1, storm: -1, fire: -1, night: -1, focus: -1, rush: -1 };
  let bedClock = 0, lfo = 0, nextChirp = 2, nextCrackle = 0, rush = 0, rushF = -1;
  // heartbeat / duck
  let bpm = 0, nextBeat = 0, duckUntil = Infinity, duckDb = 0, steadyOn = false, thirstBeat = false;
  let noteIx = 0, paused = false;
  let fightMusic = null, heartLoop = null, whooshN = 0;            // p2_combat
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  const now = () => (ctx ? ctx.currentTime : 0);
  const live = () => !!ctx && ctx.state === 'running';

  function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch { try { ctx = new AC(); } catch { ctx = null; return false; } }
    master = ctx.createGain(); master.gain.value = vol.master;
    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9; limiter.knee.value = 8; limiter.ratio.value = 6; limiter.attack.value = 0.004; limiter.release.value = 0.18;
    master.connect(limiter); limiter.connect(ctx.destination);
    analyser = ctx.createAnalyser(); analyser.fftSize = 512; analyserBuf = new Float32Array(analyser.fftSize); master.connect(analyser);
    duckNode = ctx.createGain(); duckNode.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = vol.music; musicBus.connect(duckNode);
    ambBus = ctx.createGain(); ambBus.gain.value = vol.sfx * 0.9; ambBus.connect(duckNode);
    sfxBus = ctx.createGain(); sfxBus.gain.value = vol.sfx; sfxBus.connect(master);

    // shared 2 s noise buffer (deterministic)
    const len = Math.floor(ctx.sampleRate * 2);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = rnd() * 2 - 1;
    // equal-power fade curves
    fadeIn = new Float32Array(64); fadeOut = new Float32Array(64);
    for (let i = 0; i < 64; i++) { const k = i / 63; fadeIn[i] = Math.sin(k * Math.PI / 2); fadeOut[i] = Math.cos(k * Math.PI / 2); }

    const noiseBed = (type, freq, q) => {
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true; src.playbackRate.value = 0.9 + rnd() * 0.2;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(ambBus); src.start(0, rnd() * 1.5);
      return { src, f, g };
    };
    bed.wind = noiseBed('bandpass', 520, 0.55);
    bed.whistle = noiseBed('bandpass', 1500, 7);
    bed.storm = noiseBed('lowpass', 240, 0.4);
    bed.fire = noiseBed('lowpass', 900, 0.3);
    bed.crackle = noiseBed('highpass', 2400, 0.7);
    bed.rush = noiseBed('bandpass', 800, 0.8);           // p5_smooth S5: air rushing past a trotting / galloping rider (the same noise buffer)
    // night: a faint insect chirp (pulsed sine) — the desert night is nearly silent
    const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = 4300;
    const cg = ctx.createGain(); cg.gain.value = 0; osc.connect(cg); cg.connect(ambBus); osc.start();
    bed.chirp = { src: osc, g: cg };
    // الفراسة focus pad: two soft detuned sines
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(); o1.type = 'sine'; o2.type = 'sine'; o1.frequency.value = 110; o2.frequency.value = 164.6;
    const fg = ctx.createGain(); fg.gain.value = 0; o1.connect(fg); o2.connect(fg); fg.connect(ambBus); o1.start(); o2.start();
    bed.focus = { src: o1, g: fg };
    return true;
  }

  function decode(id) {
    if (!ctx || buffers.has(id) || decoding.has(id)) return;
    const data = G.assets.audioData(id);
    if (!data || !data.byteLength) return;   // not loaded (yet)
    decoding.add(id);
    let fin = false;
    const done = buf => { if (fin) return; fin = true; decoding.delete(id); buffers.set(id, buf || null); };
    try {
      // PF-04: an effect decodes from the downloaded bytes themselves (detached by the decoder: the encoded copy is freed); a music
      // track (buffer mode) from a copy, so it can be decoded again after it was released
      const p = ctx.decodeAudioData(isMusic(id) ? data.slice(0) : data, b => done(b), () => done(null));
      if (p && p.catch) p.catch(() => done(null));
    } catch { done(null); }
  }
  /** PF-04: sound effects only (music is streamed, or decoded when asked for in buffer mode) */
  function decodeAll() { for (const id of FILES) if (!isMusic(id)) decode(id); }
  /** buffer mode: keep the decoded music of `keep` ids only (the playing track and the one a fight returns to) */
  function releaseMusic(...keep) { for (const id of buffers.keys()) if (isMusic(id) && !keep.includes(id)) buffers.delete(id); }
  function buffer(id) { const b = buffers.get(id); if (b === undefined) decode(id); return b || null; }

  // ---------------------------------------------------------------------------------------------------- PF-04 streamed music
  let musicMode = MUSIC_MODE;
  const mvoices = [], urls = new Map();     // music voices: { el, g, busy, playing } · urls: music id → object URL of its downloaded bytes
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
  function playVoice(v, url, dest, { loop = false, from = 0 } = {}) {
    if (v.el.getAttribute('src') !== url) v.el.src = url;
    v.el.loop = loop; try { v.el.currentTime = from; } catch { /* not seekable yet */ }
    try { v.g.disconnect(); } catch { /* ignore */ } v.g.connect(dest);
    v.playing = true;
    const p = v.el.play(); if (p && p.catch) p.catch(e => { if (e && (e.name === 'NotAllowedError' || e.name === 'NotSupportedError')) streamFailed(); });
  }
  function killTrack(tr) { if (tr.stream) { freeVoice(tr.v[0]); freeVoice(tr.v[1]); } try { tr.gain.disconnect(); } catch { /* ignore */ } }
  /** an element could not play: music falls back to decoded buffers for the rest of the session */
  function streamFailed() {
    if (musicMode !== 'stream') return;
    console.warn('[audio] music streaming failed — decoded buffers from now on');
    musicMode = 'buffer';
    if (track && track.stream) { killTrack(track); track = null; }
    for (let i = dying.length - 1; i >= 0; i--) if (dying[i].stream) { killTrack(dying[i]); dying.splice(i, 1); }
  }
  /** the 2 s crossfade at the seam: the other voice starts from 0 as this one fades out (element clocks, checked every frame) */
  function streamSeam(tr, t) {
    const a = tr.v[tr.cur], b = tr.v[1 - tr.cur];
    if (!(tr.dur > 0)) { const d = a.el.duration; if (d > 0 && isFinite(d)) { tr.dur = d; tr.x = Math.min(2, d / 4); } else return; }
    if (tr.swapEnd && t >= tr.swapEnd) { try { b.el.pause(); } catch { /* ignore */ } b.playing = false; tr.swapEnd = 0; }
    if (tr.swapEnd || a.el.currentTime < tr.dur - tr.x - 0.05) return;
    playVoice(b, a.el.getAttribute('src'), tr.gain, { loop: true, from: 0 });
    curve(b.g.gain, fadeIn, t, tr.x); curve(a.g.gain, fadeOut, t, tr.x);
    tr.cur = 1 - tr.cur; tr.swapEnd = t + tr.x + 0.1;
  }
  function curve(param, c, t, x) {
    param.cancelScheduledValues(t);
    try { param.setValueCurveAtTime(c, t, x); } catch { param.setTargetAtTime(c[c.length - 1], t, x / 3); }
  }
  /** a one-shot music file (the victory sting) on a free voice */
  function streamOnce(id, volume) {
    const url = urlOf(id), v = url && takeVoice(); if (!v) return false;
    const out = ctx.createGain(); out.gain.value = volume; out.connect(sfxBus);
    v.g.gain.value = 1; playVoice(v, url, out, { loop: false });
    v.el.addEventListener('ended', () => { freeVoice(v); try { out.disconnect(); } catch { /* ignore */ } }, { once: true });
    return true;
  }

  // ---------------------------------------------------------------------------------------------------- spatial
  const sp = { gain: 1, pan: 0 };
  function spatial(at, panOverride) {
    sp.gain = 1; sp.pan = panOverride || 0;
    if (!at) return sp;
    const c = G.camera.position, dx = at.x - c.x, dz = at.z - c.z, d = Math.hypot(dx, dz);
    const yaw = (G.actors && G.actors.cam && G.actors.cam.yaw) || 0;
    const rx = -Math.cos(yaw), rz = Math.sin(yaw);                       // camera right (core/math.js convention)
    sp.pan = clamp(((dx * rx + dz * rz) / Math.max(d, 1)) * 0.85, -1, 1);
    sp.gain = 1 / (1 + Math.pow(d / 14, 1.5));
    return sp;
  }
  function out(gainValue, pan) {
    const g = ctx.createGain(); g.gain.value = gainValue;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(sfxBus); } else g.connect(sfxBus);
    return g;
  }

  // ---------------------------------------------------------------------------------------------------- files
  function sfx(id, o = {}) {
    if (!live()) return;
    if (isMusic(id) && musicMode === 'stream' && streamOnce(id, o.volume === undefined ? 1 : o.volume)) return;   // PF-04: the sting streams
    const buf = buffer(id);
    if (!buf || voices >= MAX_VOICES) return;
    const s = spatial(o.at, o.pan);
    const v = (o.volume === undefined ? 1 : o.volume) * s.gain;
    if (v < 0.004) return;
    const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = o.rate || 1;
    src.connect(out(v, s.pan));
    voices++; src.onended = () => { voices--; };
    src.start();
  }
  function loop(id, o = {}) {
    const h = { setVolume() {}, stop() {} };
    if (!live()) return h;
    const buf = buffer(id);
    if (!buf) return h;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.playbackRate.value = o.rate || 1;
    const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(ambBus);
    g.gain.setTargetAtTime(o.volume === undefined ? 1 : o.volume, now(), (o.fade === undefined ? 0.4 : o.fade) / 3 + 0.01);
    src.start();
    let stopped = false;
    h.setVolume = (v, t = 0.3) => { if (!stopped) g.gain.setTargetAtTime(v, now(), t / 3 + 0.01); };
    h.stop = (t = 0.4) => { if (stopped) return; stopped = true; g.gain.setTargetAtTime(0, now(), t / 3 + 0.01); try { src.stop(now() + t + 0.2); } catch { /* already stopped */ } };
    return h;
  }

  function scheduleMusicVoice(tr, when, first, fade) {
    const src = ctx.createBufferSource(); src.buffer = tr.buffer;
    const g = ctx.createGain(); src.connect(g); g.connect(tr.gain);
    const x = tr.x, end = when + tr.dur;
    if (first) g.gain.setValueAtTime(1, when);                             // the track gain performs the first fade-in
    else { g.gain.setValueAtTime(0, when); g.gain.setValueCurveAtTime(fadeIn, when, x); }
    g.gain.setValueCurveAtTime(fadeOut, end - x, x);
    src.start(when); src.stop(end + 0.05);
    tr.nextAt = end - x;
    void fade;
  }
  function startMusic(id, fade) {
    const t = now();
    if (track) {
      const old = track; track = null;
      old.gain.gain.cancelScheduledValues(t); old.gain.gain.setTargetAtTime(0, t, Math.max(0.05, fade / 3));
      old.dead = t + fade + 1;
      dying.push(old);
    }
    if (!id) return;
    if (musicMode === 'stream') {                                           // PF-04: two voices, no decoded copy
      const url = urlOf(id); if (!url) return;                              // (retried from update() once the file is here)
      const a = takeVoice(), b = a && takeVoice();
      if (!b) { freeVoice(a); return; }
      const tr = { id, stream: true, v: [a, b], cur: 0, dur: 0, x: 2, swapEnd: 0, gain: ctx.createGain(), dead: 0 };
      tr.gain.gain.value = 0; tr.gain.connect(musicBus);
      tr.gain.gain.setTargetAtTime(1, t, Math.max(0.05, fade / 3));
      a.g.gain.value = 1; playVoice(a, url, tr.gain, { loop: true });
      track = tr;
      return;
    }
    releaseMusic(id, fightMusic && fightMusic.prev);                        // PF-04 buffer mode: only this track and the fight's way back
    const buf = buffer(id);
    if (!buf) return;                                                       // will be retried from update() once decoded
    const tr = { id, buffer: buf, gain: ctx.createGain(), nextAt: 0, dur: buf.duration, x: Math.min(2, buf.duration / 4), dead: 0 };
    tr.gain.gain.value = 0; tr.gain.connect(musicBus);
    tr.gain.gain.setTargetAtTime(1, t, Math.max(0.05, fade / 3));
    scheduleMusicVoice(tr, t + 0.05, true, fade);
    track = tr;
  }
  const dying = [];

  // ---------------------------------------------------------------------------------------------------- procedural
  function burst(type, freq, q, dur, gainValue, pan, attack = 0.005, delay = 0) {
    if (!live() || voices >= MAX_VOICES || gainValue < 0.003) return;
    const t = now() + delay;
    const src = ctx.createBufferSource(); src.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = out(1, pan);
    const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(gainValue, t + attack); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(e); e.connect(g);
    voices++; src.onended = () => { voices--; };
    src.start(t, rnd() * 1.6, dur + 0.05);
  }
  function tone(freq, dur, gainValue, type = 'sine', slideTo = 0, pan = 0, bus = null) {
    if (!live() || gainValue < 0.003) return;
    const t = now();
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(gainValue, t + 0.006); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(e); e.connect(bus || out(1, pan));
    o.start(t); o.stop(t + dur + 0.05);
  }
  function step(surface, weight = 1, pan = 0) {
    const w = clamp(weight, 0.2, 1.6), j = 0.9 + rnd() * 0.2;
    if (surface === 'gravel') { burst('bandpass', 2700 * j, 1.1, 0.06, 0.2 * w, pan); burst('bandpass', 3400 * j, 1.4, 0.05, 0.09 * w, pan, 0.02); }
    else if (surface === 'soft') burst('lowpass', 620 * j, 0.5, 0.17, 0.2 * w, pan, 0.012);
    else if (surface === 'camel') burst('lowpass', 430 * j, 0.6, 0.15, 0.3 * w, pan, 0.008);
    else burst('lowpass', 1050 * j, 0.5, 0.11, 0.2 * w, pan);
  }
  function thump(volume = 1) { tone(70, 0.22, 0.5 * volume, 'sine', 38); burst('lowpass', 300, 0.5, 0.18, 0.25 * volume); }
  function exhale(volume = 1) { burst('bandpass', 950, 0.7, 0.55, 0.11 * volume, 0, 0.09); }
  /** p2_pacing: one heavy, dry breath (thirst < 30): a rasping intake, then a long low exhale */
  function breath(volume = 1) { burst('bandpass', 1500, 1.1, 0.62, 0.07 * volume, 0, 0.32); burst('bandpass', 620, 0.8, 0.9, 0.12 * volume, 0, 0.12, 0.78); }
  function note(i, volume = 1) {
    if (!live()) return;
    const k = ((i % 16) + 16) % 16, f = SCALE[k % 8] * (k >= 8 ? 2 : 1);
    tone(f, 1.4, 0.16 * volume, 'triangle');
    tone(f * 2, 0.5, 0.05 * volume, 'sine');
  }
  function ui(kind) {
    if (kind === 'confirm') { tone(587.33, 0.12, 0.09, 'triangle'); note(4, 0.5); }
    else if (kind === 'back') tone(440, 0.14, 0.07, 'triangle', 330);
    else if (kind === 'tick') tone(1500, 0.03, 0.03, 'sine', 900);
    else tone(1100, 0.05, 0.06, 'sine', 620);
  }
  function scheduleHeart(t) {
    const hit = (when, f, a) => {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(f, when); o.frequency.exponentialRampToValueAtTime(f * 0.6, when + 0.12);
      const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, when); e.gain.linearRampToValueAtTime(a, when + 0.012); e.gain.exponentialRampToValueAtTime(0.0001, when + 0.16);
      o.connect(e); e.connect(sfxBus); o.start(when); o.stop(when + 0.2);
    };
    hit(t, 62, 0.42); hit(t + Math.min(0.2, 13 / bpm), 50, 0.3);
  }

  function setBed(name, node, value, scale, tc = 0.5) {
    const v = clamp01(value);
    if (Math.abs(v - cur[name]) < 0.01) return v;
    cur[name] = v;
    node.g.gain.setTargetAtTime(v * scale, now(), tc);
    return v;
  }
  function updateBeds(dt) {
    bedClock -= dt;
    if (bedClock > 0) return;
    bedClock = 0.15; lfo += 0.15;
    const W = G.world || {}, weather = W.weather, sky = W.sky;
    let wind = 0.12, storm = 0, fire = 0, night = 0;
    if (weather && weather.wind) wind = 0.1 + 0.75 * clamp01(weather.wind.strength || 0);
    if (weather && weather.visibility < 400) storm = clamp01(1 - (weather.visibility - 12) / 70);
    if (weather && weather.gusting) { wind = 1; storm = Math.max(storm, 0.6); }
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
    const title = G.state.mode === 'title' || G.state.mode === 'boot' || G.state.mode === 'loading';
    if (title) { storm = 0; fire = 0; }

    setBed('wind', bed.wind, wind * (1 - 0.35 * storm), 0.2);
    bed.wind.f.frequency.setTargetAtTime(380 + 420 * wind + 120 * Math.sin(lfo * 0.31) + 60 * Math.sin(lfo * 0.83), now(), 0.4);
    bed.whistle.g.gain.setTargetAtTime(clamp01(storm * 0.9 + (wind > 0.8 ? 0.2 : 0)) * 0.035 * (0.6 + 0.4 * Math.sin(lfo * 0.57)), now(), 0.5);
    bed.whistle.f.frequency.setTargetAtTime(1300 + 500 * Math.sin(lfo * 0.21), now(), 0.6);
    setBed('storm', bed.storm, storm, 0.5);
    setBed('fire', bed.fire, fire, 0.1, 0.4);
    // crackles: short random pops whose rate and loudness follow the fire level
    nextCrackle -= 0.15;
    if (fire > 0.03 && nextCrackle <= 0) {
      nextCrackle = 0.05 + rnd() * 0.35;
      const t = now(), a = fire * (0.05 + rnd() * 0.16), g = bed.crackle.g.gain;
      g.cancelScheduledValues(t); g.setValueAtTime(a, t); g.exponentialRampToValueAtTime(0.0001, t + 0.03 + rnd() * 0.05);
    }
    // sparse night chirps (never during a storm)
    nextChirp -= 0.15;
    if (night > 0.5 && storm < 0.1 && nextChirp <= 0) {
      nextChirp = 2.5 + rnd() * 5;
      const t = now(), g = bed.chirp.g.gain, a = 0.006 * night;
      for (let k = 0; k < 3; k++) { const s = t + k * 0.07; g.setValueAtTime(0.0001, s); g.linearRampToValueAtTime(a, s + 0.012); g.linearRampToValueAtTime(0.0001, s + 0.05); }
    }
    const fz = (G.sys && G.sys.firasa && G.sys.firasa.amount) || 0;
    setBed('focus', bed.focus, fz, 0.035, 0.25);
    // p5_smooth S5: wind at speed — player.windRush (0..1, p4_move) while she trots or gallops under him, smoothed (≈ 0.4 s here, then
    // the gain's own 0.3 s glide); it rides the ambience bus, so the master / effects volumes and the pause dip apply
    const pl = G.actors && G.actors.player, gait = pl && pl.mounted ? pl.rideGait : null;
    const rushT = G.state.mode === 'play' && (gait === 'pace' || gait === 'gallop') ? clamp01(pl.windRush || 0) : 0;
    rush += (rushT - rush) * 0.32; if (rush < 0.005 && rushT === 0) rush = 0;
    setBed('rush', bed.rush, rush, 0.3, 0.3);
    const rf = 650 + 1100 * rush; if (Math.abs(rf - rushF) > 20) { rushF = rf; bed.rush.f.frequency.setTargetAtTime(rf, now(), 0.3); }
  }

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
    /** p5_smooth S5: the wind-at-speed layer's level (0..1, before the bus volumes) */
    get rush() { return rush; },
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
      if (!unlocked) { unlocked = true; decodeAll(); G.events.emit('audio:unlocked'); }
    },
    setVolumes(v = {}) {
      for (const k of ['master', 'music', 'sfx', 'voice']) if (typeof v[k] === 'number') vol[k] = clamp01(v[k]);
      if (!ctx) return;
      const t = now();
      master.gain.setTargetAtTime(vol.master * (paused ? 0.35 : 1), t, 0.05);
      musicBus.gain.setTargetAtTime(vol.music, t, 0.05);
      sfxBus.gain.setTargetAtTime(vol.sfx, t, 0.05);
      ambBus.gain.setTargetAtTime(vol.sfx * 0.9, t, 0.05);
    },
    suspend() {
      suspendedByApp = true; if (ctx && ctx.state === 'running') { const p = ctx.suspend(); if (p && p.catch) p.catch(() => {}); } if (keepAlive) { try { keepAlive.pause(); } catch { /* ignore */ } }
      for (const v of mvoices) if (v.playing) { try { v.el.pause(); } catch { /* ignore */ } }   // PF-04: the streamed music stops with the context
    },
    resume() {
      suspendedByApp = false;
      if (!ctx || !unlocked) return;
      if (ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      if (keepAlive) { const p = keepAlive.play(); if (p && p.catch) p.catch(() => {}); }
      for (const v of mvoices) if (v.playing) { const p = v.el.play(); if (p && p.catch) p.catch(() => {}); }
    },
    /** PF-04: decoded PCM held now (bytes) and how the music plays */
    get pcmBytes() { let b = 0; for (const x of buffers.values()) if (x) b += x.length * x.numberOfChannels * 4; return b; },
    get musicMode() { return musicMode; },
    music(id, o = {}) { wantedMusic = id || null; wantedFade = o.fade === undefined ? 2 : o.fade; if (live() && (!track || track.id !== wantedMusic)) startMusic(wantedMusic, wantedFade); },
    sfx, loop,
    ambience(o = {}) { for (const k of ['wind', 'storm', 'fire', 'night']) if (k in o) manual[k] = o[k] === null || o[k] === undefined ? null : clamp01(o[k]); bedClock = 0; },
    step, thump, exhale, note, ui,
    heartbeat(v) { const b = v ? clamp(v, 40, 140) : 0; if (b && !bpm && ctx) nextBeat = now() + 0.05; bpm = b; },
    duck(db, seconds) {
      duckDb = Math.min(0, db || 0);
      if (!ctx) return;
      duckNode.gain.setTargetAtTime(Math.pow(10, duckDb / 20), now(), 0.12);
      duckUntil = duckDb < 0 && seconds !== Infinity && seconds !== undefined ? now() + seconds : Infinity;
    },
    update(dt) {
      if (!ctx) return;
      // iOS may park the context ("interrupted") after a call or app switch
      if (unlocked && !suspendedByApp && ctx.state !== 'running' && (G.time.frame & 63) === 0) { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
      if (!live()) return;
      const t = now();
      if ((G.time.frame & 255) === 0) decodeAll();                         // PF-04: effects that arrived since (cheap: never music)
      // music: late start (buffer decoded after the request) + seam scheduling
      // reconcile with the request made while the context was suspended — including a request for silence (C01)
      if ((track ? track.id : null) !== wantedMusic && (track || wantedMusic)) startMusic(wantedMusic, wantedFade);
      if (track && track.stream) streamSeam(track, t);
      else if (track && track.nextAt - t < 1.0) scheduleMusicVoice(track, Math.max(track.nextAt, t + 0.02), false, 0);
      for (let i = dying.length - 1; i >= 0; i--) if (t > dying[i].dead) { killTrack(dying[i]); dying.splice(i, 1); }
      if (duckUntil !== Infinity && t >= duckUntil) { duckUntil = Infinity; duckDb = 0; duckNode.gain.setTargetAtTime(1, t, 0.3); }
      if (bpm > 0) { let guard = 0; while (nextBeat < t + 0.2 && guard++ < 4) { scheduleHeart(Math.max(nextBeat, t + 0.01)); nextBeat += 60 / bpm; } }
      // p2_combat: the heartbeat loop while Dhari's poise is low in a fight
      const cb = G.sys && G.sys.combat, low = !!(cb && cb.active && cb.player.poise < 30 && cb.player.state !== 'down');
      if (low && !heartLoop) heartLoop = loop('sfx_heartbeat', { volume: 0.75, fade: 0.3 }); else if (!low && heartLoop) { heartLoop.stop(0.6); heartLoop = null; }
      updateBeds(Math.min(dt || 0.016, 0.1));
    },
  };

  // ---------------------------------------------------------------------------------------------------- events
  const on = (name, fn) => G.events.on(name, e => { try { fn(e || {}); } catch (err) { console.warn('[audio]', name, err); } });
  on('audio:unlocked', () => { A.setVolumes(G.save.settings); });
  on('settings:changed', () => A.setVolumes(G.save.settings));
  on('level:loaded', () => decodeAll());
  on('pause', e => { paused = !!e.paused; A.setVolumes({}); });
  on('player:step', e => {
    if (e.camel) step('camel', e.run ? 1.1 : 0.85);
    else step(e.surface || 'sand', e.run ? 1 : 0.7, e.foot === 'L' ? -0.08 : 0.08);
  });
  on('player:swing', e => sfx('sfx_torch', { volume: 0.8, at: e }));
  on('player:mounted', () => sfx('sfx_camel', { volume: 0.7 }));
  on('player:dismounted', () => sfx('sfx_camel', { volume: 0.5, rate: 0.92 }));
  on('player:knockdown', () => { thump(1); burst('lowpass', 800, 0.5, 0.6, 0.2, 0, 0.05); });
  on('weather:gustWarn', () => sfx('sfx_gust', { volume: 0.3, rate: 0.82 }));
  on('weather:gust', e => sfx('sfx_gust', { volume: 0.7 + 0.3 * clamp01(e.strength || 1) }));
  on('wolf:telegraph', e => sfx('sfx_snarl', { volume: 0.85, rate: 0.9, at: e }));
  on('wolf:repelled', e => { sfx('sfx_snarl', { volume: 0.6, rate: 1.5, at: e }); sfx('sfx_torch', { volume: 0.6 }); });
  on('wolf:bite', e => { sfx('sfx_snarl', { volume: 1, rate: 1.12, at: e }); thump(0.7); });
  on('steady:start', () => { steadyOn = true; A.duck(-9, Infinity); A.heartbeat(60); });
  on('steady:progress', e => { if (steadyOn) bpm = 60 + 36 * clamp01(e.p || 0); });
  on('steady:stage', () => tone(110, 0.5, 0.1, 'sine', 82));
  on('steady:end', e => {
    steadyOn = false; A.duck(0, 0); A.heartbeat(thirstBeat ? 72 : 0);
    if (e.ok) { sfx('sfx_drum', { volume: 0.9 }); exhale(1); } else thump(0.6);
  });
  on('survival:drink', () => sfx('sfx_water', { volume: 0.9 }));
  on('survival:level', e => { if (e.step === 40) exhale(0.8); else if (e.step === 30) { exhale(1); } else if (e.step === 15) { thirstBeat = true; if (!steadyOn) A.heartbeat(72); } });
  on('survival:changed', () => { const s = G.sys && G.sys.survival; if (thirstBeat && s && s.thirst > 15) { thirstBeat = false; if (!steadyOn) A.heartbeat(0); } });
  on('survival:collapse', () => { thump(1); sfx('sfx_drum', { volume: 0.6, rate: 0.7 }); });
  on('survival:breath', e => breath(e && e.thirst < 20 ? 1.15 : 0.9));                 // p2_pacing: thirst bites (survival.js)
  on('firasa:seen', () => note(noteIx++ % 8, 0.7));
  on('firasa:ping', e => {
    const yaw = (G.actors.cam && G.actors.cam.yaw) || 0, b = ((e.bearing || 0) * Math.PI) / 180;
    tone(1320, 0.18, 0.07, 'sine', 990, clamp(Math.sin(b - (Math.PI - yaw)), -1, 1) * 0.8);
  });
  on('stars:found', () => note(noteIx++, 1));
  on('beat:start', () => { noteIx = 0; if (!steadyOn && bpm && !thirstBeat) A.heartbeat(0); });
  on('beat:fail', () => sfx('sfx_drum', { volume: 0.7, rate: 0.7 }));
  on('card:show', () => sfx('sfx_drum', { volume: 0.45, rate: 0.85 }));
  on('choice:made', () => ui('confirm'));
  on('hint:show', () => ui('tick'));
  on('dialogue:line', () => tone(700, 0.04, 0.018, 'sine', 520));
  on('objective:done', () => { note(2, 0.45); });
  on('state:mode', e => { if (e.mode === 'title') { A.heartbeat(0); steadyOn = false; thirstBeat = false; A.duck(0, 0); } });
  // ---- p2_combat (sound mapping only: the fight emits, this listens)
  const foeAt = e => (e && e.foe && e.foe.pos ? e.foe.pos : null), jit = () => 0.94 + rnd() * 0.12;
  on('combat:start', () => {
    if (G.assets.audioData && G.assets.audioData('music_battle')) { fightMusic = { prev: wantedMusic }; A.music('music_battle', { fade: 1.2 }); }
    if (musicMode === 'buffer') decode('music_victory');                   // PF-04 buffer mode: the sting is ready when the fight ends
  });
  on('combat:end', e => {
    if (e.result === 'won') sfx('music_victory', { volume: 0.85 });
    if (fightMusic) { A.music(fightMusic.prev, { fade: e.result === 'won' ? 5 : 2.5 }); fightMusic = null; }
  });
  on('combat:telegraph', e => sfx('sfx_grunt', { volume: e.kind === 'charge' ? 1 : 0.8, rate: e.kind === 'charge' ? 0.78 : jit(), at: foeAt(e) }));
  on('combat:shout', e => sfx('sfx_grunt', { volume: 1, rate: 0.7, at: foeAt(e) }));
  on('combat:feint', e => sfx('sfx_grunt', { volume: 0.4, rate: 1.1, at: foeAt(e) }));
  on('combat:strike', e => sfx(whooshN++ % 2 ? 'sfx_whoosh2' : 'sfx_whoosh', { volume: 0.9, rate: jit(), at: foeAt(e) }));
  on('combat:swing', e => sfx((e.combo || 1) % 2 ? 'sfx_whoosh' : 'sfx_whoosh2', { volume: 0.75, rate: 1.05 + 0.06 * (e.combo || 1) }));
  on('combat:hit', e => {
    if (e.kind === 'block') { sfx('sfx_scrape', { volume: 0.9, rate: jit(), at: foeAt(e) }); sfx('sfx_clash', { volume: 0.35, rate: 1.2 }); return; }
    thump(e.kind === 'counter' ? 1 : 0.6); burst('lowpass', 520, 0.6, 0.12, 0.3, 0, 0.004);
    if (e.on === 'player') sfx('sfx_grunt', { volume: 0.85, rate: 1.12 }); else sfx('sfx_grunt', { volume: 0.7, rate: 1.18 * jit(), at: foeAt(e) });
    if (e.kind === 'counter') sfx('sfx_clash', { volume: 0.5, rate: 0.8 });
  });
  on('combat:parry', e => { sfx('sfx_clash', { volume: 1, rate: jit(), at: foeAt(e) }); tone(1800, 0.25, 0.04, 'sine', 1200); });
  on('combat:dodge', () => { sfx('sfx_whoosh2', { volume: 0.4, rate: 1.35 }); step('sand', 1.2); });
  on('combat:bodyfall', e => sfx('sfx_bodyfall', { volume: 0.9, at: e && e.x !== undefined ? e : null }));
  on('combat:knockdown', () => { thump(1); sfx('sfx_grunt', { volume: 0.9, rate: 0.95 }); });
  on('rifle:fire', () => sfx('sfx_musket', { volume: 1 }));
  on('rifle:reload', () => sfx('sfx_reload', { volume: 0.8 }));
  on('raider:fire', e => { sfx('sfx_musket', { volume: 1, at: e }); sfx('sfx_whiz', { volume: 0.7 }); });
  on('wolf:feint', e => sfx('sfx_snarl', { volume: 0.55, rate: 1.25, at: e }));
  on('wolf:whiff', () => { sfx('sfx_whoosh', { volume: 0.5, rate: 0.62 }); burst('lowpass', 360, 0.7, 0.35, 0.18, 0, 0.03); });   // a swing at nothing: dull, the brand gutters
  on('wolf:grapple', () => { sfx('sfx_wolf_close', { volume: 1 }); thump(0.8); });
  on('wolf:driven', e => sfx('sfx_snarl', { volume: 0.8, rate: 1.7, at: e }));
  on('wolf:bite', e => { if (e.target !== 'player') sfx('sfx_calf', { volume: 0.7, rate: 1.1, at: e }); });
  return A;
}
