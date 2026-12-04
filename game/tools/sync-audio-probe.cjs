'use strict';

// An offline Web Audio clock that advances with the game. Use with check_sync or a normal
// story dev entry. Records decoded sample windows and cancellations for comparison to animation.
module.exports = function observeSyncAudio() {
  const game = () => window.__harness?.G || window.__G;
  const SR = 44100;
  // (fix stage: the context's clock follows the game's — its own never runs, and a voice scheduled ahead read as 'not started' forever)
  window.AudioContext = function () { const C = new OfflineAudioContext(2, SR * 2, SR); Object.defineProperty(C, 'state', { get: () => 'running' }); Object.defineProperty(C, 'currentTime', { get: () => { return game()?.time.now || 0; } }); C.resume = () => Promise.resolve(); C.suspend = () => Promise.resolve(); window.__hsCtx = C; return C; };
  window.webkitAudioContext = window.AudioContext;
  const idOf = new WeakMap(), dataId = new WeakMap(); window.__hsDataId = dataId; window.__hsIdOf = idOf;
  const decoded = window.__hsDecoded = new Set(), failed = window.__hsDecodeFailed = new Set();
  const dec0 = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (data, ok, err) {
    const id = dataId.get(data);
    const ready = b => { if (id) { idOf.set(b, id); decoded.add(id); } return b; };
    const p = dec0.call(this, data, b => { ready(b); if (ok) ok(b); }, e => { if (id) failed.add(id); if (err) err(e); });
    return p.then(ready);
  };
  const edges = new WeakMap(), con0 = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (d, ...r) { let a = edges.get(this); if (!a) edges.set(this, a = []); a.push(d); return con0.call(this, d, ...r); };
  const S = window.__hsSounds = [];
  const start0 = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, dur) {
    const G = game(), b = this.buffer;
    let gain = null, pan = null; const g = (edges.get(this) || [])[0];
    if (g && g.gain) { gain = g.gain.value; const pn = (edges.get(g) || []).find(n => n.pan); if (pn) pan = pn.pan.value; }
    this.__hsI = S.length;
    S.push({ who: this.hsWho || null, cue: this.hsCue || null, cn: this.hsN || 0, li: this.hsL || 0, off: this.hsOff || 0, id: b ? (idOf.get(b) || null) : null, gt: G ? G.time.now : 0, ct: this.context.currentTime, when, offset: offset || 0, dur: dur === undefined ? null : dur, rate: this.playbackRate.value, gain, pan, loop: !!this.loop, buf: b });
    const sr = this; live.push({ s: sr, end: S[S.length - 1].gt + Math.max(0, when - this.context.currentTime) + ((dur === undefined || dur === null ? (b ? b.duration - (offset || 0) : 0) : dur) / (this.playbackRate.value || 1)) });
    return start0.call(this, when, offset, dur);
  };
  // the context never renders: a voice 'ends' (its onended runs, its slot frees) once its buffer has played in game time
  const live = [];
  window.__hsTick = () => { const G = game(); if (!G) return; const t = G.time.now; for (let i = live.length - 1; i >= 0; i--) if (t >= live[i].end || live[i].s.__hsStopped) { const s = live[i].s; live.splice(i, 1); if (s.onended) try { s.onended(); } catch (e) { /* ignore */ } } };
  const stop0 = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.stop = function (when) { this.__hsStopped = true; const e = S[this.__hsI]; if (e && this.__hsI !== undefined && (when === undefined || when <= e.when + 1e-6) && e.ct + 0 < e.when + 1e-6) { const G = game(); if (!G || G.time.now < e.gt + Math.max(0, e.when - e.ct) - 1e-6) e.cancelled = true; } return stop0.apply(this, arguments); };
  // For a sustained recording the first audible attack and the loudest echo can be
  // hundreds of ms apart. Find the first 3 ms within 12 dB RMS of the played window's
  // strongest 3 ms. Return its centre, including any decoder padding at the start.
  window.__hsAttack = (buffer, offset, duration) => {
    const samples = buffer.getChannelData(0), rate = buffer.sampleRate;
    const begin = Math.round(offset * rate), end = duration == null ? samples.length : Math.min(samples.length, begin + Math.round(duration * rate));
    const size = Math.round(rate * 0.003), hop = Math.round(rate * 0.001), energy = [];
    let strongest = 0;
    for (let i = begin; i + size <= end; i += hop) {
      let sum = 0;
      for (let j = i; j < i + size; j++) sum += samples[j] * samples[j];
      energy.push(sum); strongest = Math.max(strongest, sum);
    }
    if (strongest === 0) return Infinity;
    const first = energy.findIndex(value => value >= strongest * 10 ** (-12 / 10));
    return (first * hop + size / 2) / rate;
  };
  /** loudest 10 ms frame (1 ms hop) of a buffer window [a, a + d] → its centre, s after a */
  const envs = new WeakMap();
  window.__hsPeak = (b, a, d) => {
    let e = envs.get(b);
    if (!e) { const x = b.getChannelData(0), sr = b.sampleRate, hop = Math.round(sr / 1000), W = Math.round(sr / 100); e = []; for (let i = 0; i + W <= x.length; i += hop) { let s = 0; for (let k = 0; k < W; k++) s += x[i + k] * x[i + k]; e.push(s); } envs.set(b, e); }
    const j0 = Math.max(0, Math.round(a * 1000)), j1 = d === null ? e.length : Math.min(e.length, Math.round((a + d) * 1000));
    let jm = j0; for (let j = j0; j < j1; j++) if (e[j] > e[jm]) jm = j;
    return (jm - j0 + 5) / 1000;
  };
};
