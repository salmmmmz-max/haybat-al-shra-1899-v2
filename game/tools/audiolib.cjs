/**
 * audiolib.cjs — measurement + processing helpers for the audio pipeline (P6-SOUND). Used by tools/assets.mjs (processing),
 * tools/check_audio.cjs (checks) and the raw-take picker. Node only; decoding / encoding through ffmpeg.
 *
 *   decode(file, { sr = 44100, ch, af }) → decoded PCM, optionally filtered before resampling.
 *   loudness(pcm) → { mmax, smax, I, peak, tp } — EBU R128 / BS.1770-4 (K-weighting at any rate, 400 ms momentary, 3 s short-term,
 *                   gated integrated), sample peak and 4× oversampled true peak, all dB
 *   envelope(pcm, winMs, hopMs) → Float32Array of RMS dBFS (mono sum)
 *   onsetMs(pcm, rel = -24) → first time (ms) the 2 ms envelope reaches peak + rel dB
 *   events(pcm) → count of separate attacks (a re-attack ≥ 10 dB out of a dip, within 12 dB of the loudest, ≥ 80 ms apart)
 *   tailRel(pcm, ms = 20) → RMS of the last `ms` relative to the sample peak (dB)
 *   floorDb(pcm) → quietest 30 ms window between 10 ms in and the last 80 ms (dBFS) · dc(pcm) → mean
 *   rolloff(pcm, frac = 0.99) → frequency (Hz) under which `frac` of the spectral energy lies (Welch, 4096-pt)
 *   mainMs(pcm) → first ms the 10 ms RMS is within 6 dB of its max (where the main event is)
 *   pitch(pcm) → { hz, clarity, spreadCents } — YIN fundamental of a pitched one-shot (clarity 1 = a pure period)
 *   regionLag(pcm, a, b) → { lagMs, c }: onset-flux lag between two points of a raw music take (0 = same point of the bar)
 *   loopSeam(pcm) → { jumpDb, clickDb }: level change across the wrap (50 ms either side) and the largest sample step at the
 *                   wrap relative to the file's typical step (a click shows as a step far above the local ones)
 */
'use strict';
const { execFileSync } = require('node:child_process');

function decode(file, { sr = 44100, ch, af } = {}) {
  const info = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', file]).toString().trim();
  const nch = ch || Math.max(1, Math.min(2, parseInt(info, 10) || 1));
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, ...(af ? ['-af', af] : []), '-f', 'f32le', '-ac', String(nch), '-ar', String(sr), '-'], { maxBuffer: 1 << 30 });
  const all = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4), n = all.length / nch, data = [];
  for (let c = 0; c < nch; c++) { const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = all[i * nch + c]; data.push(d); }
  return { sr, ch: nch, data, dur: n / sr };
}
/** BS.1770 K-weighting biquads for any sample rate (pyloudnorm's derivation) */
function kCoefs(sr) {
  const shelf = (() => { const G = 3.999843853973347, Q = 0.7071752369554196, fc = 1681.974450955533;
    const A = Math.pow(10, G / 40), w = 2 * Math.PI * fc / sr, al = Math.sin(w) / (2 * Q), c = Math.cos(w), sA = 2 * Math.sqrt(A) * al;
    const b0 = A * ((A + 1) + (A - 1) * c + sA), b1 = -2 * A * ((A - 1) + (A + 1) * c), b2 = A * ((A + 1) + (A - 1) * c - sA);
    const a0 = (A + 1) - (A - 1) * c + sA, a1 = 2 * ((A - 1) - (A + 1) * c), a2 = (A + 1) - (A - 1) * c - sA;
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]; })();
  const hp = (() => { const Q = 0.5003270373238773, fc = 38.13547087602444, w = 2 * Math.PI * fc / sr, al = Math.sin(w) / (2 * Q), c = Math.cos(w);
    const b0 = (1 + c) / 2, b1 = -(1 + c), b2 = (1 + c) / 2, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]; })();
  return [shelf, hp];
}
function biquad(x, [b0, b1, b2, a1, a2]) {
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
const db = v => (v > 0 ? 10 * Math.log10(v) : -200);
/** mean-square of K-weighted signal summed over channels, per block (win s, hop s) — zero-padded so a short file still gets one block */
function blocks(pcm, win, hop) {
  const { sr, data } = pcm, k = kCoefs(sr), W = Math.round(win * sr), H = Math.round(hop * sr);
  const kw = data.map(d => biquad(biquad(d, k[0]), k[1]));
  const n = kw[0].length, out = [];
  for (let s = 0; s === 0 || s + W <= n + H - 1; s += H) {
    let z = 0;
    for (const d of kw) { let a = 0; for (let i = s; i < s + W && i < n; i++) a += d[i] * d[i]; z += a / W; }
    out.push(z);
    if (s + W >= n) break;
  }
  return out;
}
function truePeak(pcm) {
  // 4× oversampling with a 48-tap windowed sinc per phase (≈ ITU-R BS.1770-4 Annex 2 accuracy for checks)
  const T = 12, taps = [];
  for (let p = 0; p < 4; p++) { const row = []; for (let k = -T; k < T; k++) { const t = k - p / 4; const s = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t); const w = 0.5 + 0.5 * Math.cos(Math.PI * t / T); row.push(s * w); } taps.push(row); }
  let m = 0;
  for (const d of pcm.data) for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]); if (a > m) m = a;
    if (a < m * 0.5) continue;                                              // inter-sample overs only matter near the peak
    for (let p = 1; p < 4; p++) { let v = 0; const row = taps[p]; for (let k = -T; k < T; k++) { const j = i + k; if (j >= 0 && j < d.length) v += d[j] * row[k + T]; } if (Math.abs(v) > m) m = Math.abs(v); }
  }
  return m;
}
function loudness(pcm) {
  const M = blocks(pcm, 0.4, 0.1), S = blocks(pcm, 3, 0.1);
  const lk = z => -0.691 + db(z);
  const mmax = Math.max(...M.map(lk)), smax = Math.max(...S.map(lk));
  const abs = M.filter(z => lk(z) > -70); let I = -70;
  if (abs.length) { const mean = abs.reduce((a, b) => a + b, 0) / abs.length, rel = lk(mean) - 10, g = abs.filter(z => lk(z) > rel); if (g.length) I = lk(g.reduce((a, b) => a + b, 0) / g.length); }
  let pk = 0; for (const d of pcm.data) for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; }
  return { mmax: +mmax.toFixed(2), smax: +smax.toFixed(2), I: +I.toFixed(2), peak: +(20 * Math.log10(pk || 1e-9)).toFixed(2), tp: +(20 * Math.log10(truePeak(pcm) || 1e-9)).toFixed(2) };
}
function mono(pcm) { if (pcm.ch === 1) return pcm.data[0]; const a = pcm.data[0], b = pcm.data[1], m = new Float32Array(a.length); for (let i = 0; i < a.length; i++) m[i] = 0.5 * (a[i] + b[i]); return m; }
function envelope(pcm, winMs = 10, hopMs = 5) {
  const x = mono(pcm), W = Math.max(1, Math.round(winMs * pcm.sr / 1000)), H = Math.max(1, Math.round(hopMs * pcm.sr / 1000)), out = [];
  for (let s = 0; s < x.length; s += H) { let a = 0, n = 0; for (let i = s; i < s + W && i < x.length; i++) { a += x[i] * x[i]; n++; } out.push(10 * Math.log10(a / Math.max(1, n) + 1e-20)); }
  return Float32Array.from(out);
}
function onsetMs(pcm, rel = -24) {
  const e = envelope(pcm, 2, 1), mx = Math.max(...e);
  for (let i = 0; i < e.length; i++) if (e[i] >= mx + rel) return i;           // hop 1 ms
  return 0;
}
function events(pcm) {
  const e = envelope(pcm, 10, 5), mx = Math.max(...e); let n = 0, runMin = Infinity, last = -1e9, armed = true;
  for (let i = 0; i < e.length; i++) {
    if (e[i] < runMin) runMin = e[i];
    if (e[i] >= mx - 12 && (armed && (n === 0 || e[i] - runMin >= 10)) && (i - last) * 5 >= 80) { n++; last = i; armed = false; runMin = e[i]; }
    if (!armed && e[i] < (e[last] || mx) - 10) armed = true;
    if (!armed && e[i] > runMin) runMin = Math.min(runMin, e[i]);
  }
  return n;
}
function tailRel(pcm, ms = 20) {
  const x = mono(pcm), n = Math.max(1, Math.round(ms * pcm.sr / 1000)); let a = 0, pk = 0;
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > pk) pk = v; }
  for (let i = Math.max(0, x.length - n); i < x.length; i++) a += x[i] * x[i];
  return +(10 * Math.log10(a / n + 1e-20) - 20 * Math.log10(pk || 1e-9)).toFixed(1);
}
function floorDb(pcm) {
  const x = mono(pcm), W = Math.round(0.03 * pcm.sr), s0 = Math.round(0.01 * pcm.sr), s1 = x.length - Math.round(0.08 * pcm.sr);
  let best = Infinity;
  for (let s = s0; s + W <= s1; s += Math.round(W / 2)) { let a = 0; for (let i = s; i < s + W; i++) a += x[i] * x[i]; best = Math.min(best, a / W); }
  return best === Infinity ? null : +(10 * Math.log10(best + 1e-20)).toFixed(1);
}
function dc(pcm) { const x = mono(pcm); let s = 0; for (let i = 0; i < x.length; i++) s += x[i]; return s / x.length; }
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr; re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
}
function spectrum(pcm, N = 4096) {
  const x = mono(pcm), P = new Float64Array(N / 2);
  for (let s = 0; s + N <= Math.max(N, x.length); s += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = (x[s + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    fft(re, im); for (let k = 0; k < N / 2; k++) P[k] += re[k] * re[k] + im[k] * im[k];
  }
  return P;
}
function rolloff(pcm, frac = 0.99) {
  const N = 4096, P = spectrum(pcm, N); let tot = 0; for (let k = 1; k < P.length; k++) tot += P[k];
  let a = 0; for (let k = 1; k < P.length; k++) { a += P[k]; if (a >= frac * tot) return Math.round(k * pcm.sr / N); }
  return pcm.sr / 2;
}
/**
 * fundamental of a pitched one-shot (the pluck's note for pitching math): YIN (de Cheveigné & Kawahara) on 30 ms frames every
 * 10 ms from 20 ms to 220 ms → { hz: median f0, clarity: median (1 − CMNDF minimum), 1 = a pure period, spreadCents: f0 IQR }.
 * (The strongest spectral peak is often a harmonic: an octave or a twelfth off.)
 */
function pitch(pcm, lo = 70, hi = 900) {
  const x = mono(pcm), sr = pcm.sr, W = Math.round(0.03 * sr), tMin = Math.floor(sr / hi), tMax = Math.ceil(sr / lo), f = [], cl = [];
  for (let s = Math.round(0.02 * sr); s + W + tMax < Math.min(x.length, Math.round(0.22 * sr) + W + tMax); s += Math.round(0.01 * sr)) {
    const c = new Float64Array(tMax + 2); let run = 0;
    for (let t = 1; t <= tMax + 1; t++) { let v = 0; for (let i = 0; i < W; i++) { const u = x[s + i] - x[s + i + t]; v += u * u; } run += v; c[t] = v * t / (run || 1e-12); }
    let best = -1; for (let t = tMin; t <= tMax; t++) if (c[t] < 0.25) { while (t < tMax && c[t + 1] < c[t]) t++; best = t; break; }
    if (best < 0) { best = tMin; for (let t = tMin; t <= tMax; t++) if (c[t] < c[best]) best = t; }
    const a0 = c[best - 1], a1 = c[best], a2 = c[best + 1], den = a0 - 2 * a1 + a2, tt = den ? best + 0.5 * (a0 - a2) / den : best;
    f.push(sr / tt); cl.push(1 - a1);
  }
  if (!f.length) return { hz: 0, clarity: 0, spreadCents: 0 };
  const sf = f.slice().sort((a, b) => a - b), sc = cl.slice().sort((a, b) => a - b);
  return { hz: +sf[sf.length >> 1].toFixed(1), clarity: +sc[sc.length >> 1].toFixed(2), spreadCents: Math.round(1200 * Math.log2(sf[Math.floor(sf.length * 0.75)] / sf[Math.floor(sf.length * 0.25)])) };
}
/**
 * musical alignment of a loop region in the RAW take: onset flux (log-magnitude spectral flux, 5.8 ms hop) around a and around b
 * (5 s either side, less at the take's edges) cross-correlated for lags of ±0.3 s → { lagMs, c }. lagMs ≈ 0 = b is the same point
 * of the beat / bar as a, so a loop of period b − a keeps time.
 */
function regionLag(pcm, a, b, win = 5) {
  const x = mono(pcm), sr = pcm.sr, N = 2048, H = 256, F = [], prev = new Float64Array(N / 2);
  for (let s = 0; s + N <= x.length; s += H) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    fft(re, im); let v = 0; for (let k = 1; k < N / 2; k++) { const m = Math.log1p(100 * Math.hypot(re[k], im[k])); v += Math.max(0, m - prev[k]); prev[k] = m; } F.push(v);
  }
  const fps = sr / H, i = Math.round(a * fps), j = Math.round(b * fps), M = Math.round(0.3 * fps);
  const w0 = Math.round(Math.min(win, a) * fps), w1 = Math.round(Math.min(win, x.length / sr - b - 0.35) * fps);
  const corr = l => { let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, n = 0; for (let k = -w0; k < w1; k++) { const u = F[i + k], v = F[j + k + l]; if (u === undefined || v === undefined) continue; sx += u; sy += v; sxx += u * u; syy += v * v; sxy += u * v; n++; }
    return n < 20 ? -1 : (sxy - sx * sy / n) / Math.sqrt((sxx - sx * sx / n) * (syy - sy * sy / n) + 1e-12); };
  let bl = 0, bc = -2; for (let l = -M; l <= M; l++) { const c = corr(l); if (c > bc) { bc = c; bl = l; } }
  return { lagMs: Math.round(bl / fps * 1000), c: +bc.toFixed(2) };
}
/** the loop point against the loop's own texture: level change across the wrap (50 ms either side) minus the 95th percentile
 *  of the same change at 400 points inside the loop (jumpDb ≤ 0 = no worse than the sound itself), and the largest sample step
 *  at the wrap against the 99.9th percentile of all steps (clickDb) */
function loopSeam(pcm) {
  const x = mono(pcm), n = x.length, w = Math.round(0.05 * pcm.sr), rms = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[((i % n) + n) % n] ** 2; return Math.sqrt(s / (b - a)); };
  const jump = at => Math.abs(20 * Math.log10((rms(at - w, at) + 1e-9) / (rms(at, at + w) + 1e-9)));
  const nat = []; for (let k = 1; k <= 400; k++) nat.push(jump(Math.floor(k * n / 401)));
  nat.sort((a, b) => a - b); const p95 = nat[Math.floor(nat.length * 0.95)];
  const st = []; for (let i = 1; i < n; i += 3) st.push(Math.abs(x[i] - x[i - 1])); st.sort((a, b) => a - b); const p999 = st[Math.floor(st.length * 0.999)];
  let wrapMax = 0; for (let i = -4; i < 4; i++) wrapMax = Math.max(wrapMax, Math.abs(x[((i + 1) % n + n) % n] - x[(i % n + n) % n]));
  return { seamDb: +jump(0).toFixed(2), naturalDb: +p95.toFixed(2), jumpDb: +(jump(0) - p95).toFixed(2), clickDb: +(20 * Math.log10((wrapMax + 1e-9) / (p999 + 1e-9))).toFixed(2) };
}

// ------------------------------------------------------------------------------------------------ processing (tools/assets.mjs)
/** RBJ biquad high-pass (Q 0.707) */
function hpCoefs(sr, f) {
  const w = 2 * Math.PI * f / sr, al = Math.sin(w) / (2 * Math.SQRT1_2), c = Math.cos(w), a0 = 1 + al;
  return [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, -2 * c / a0, (1 - al) / a0];
}
function lpCoefs(sr, f) {
  const w = 2 * Math.PI * f / sr, al = Math.sin(w) / (2 * Math.SQRT1_2), c = Math.cos(w), a0 = 1 + al;
  return [(1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, -2 * c / a0, (1 - al) / a0];
}
const hp4 = (x, sr, f) => (f > 0 ? biquad(biquad(x, hpCoefs(sr, f)), hpCoefs(sr, f)) : x);
const envOf = (x, sr, winMs, hopMs) => envelope({ sr, ch: 1, data: [x] }, winMs, hopMs);
/** RMS (dBFS) of the 30 ms before sample `at` — the residual level a one-shot hands to its fade-out (its noise floor) */
function preFadeDb(x, sr, at) { const n = Math.round(0.03 * sr), a = Math.max(0, at - n); let s = 0; for (let i = a; i < at; i++) s += x[i] * x[i]; return 10 * Math.log10(s / Math.max(1, at - a) + 1e-20); }

/**
 * One-shot editor: high-pass, find the main event, cut it out (start at its attack, end before a re-attack, at its natural
 * decay or at maxLen), shape a too-loud tail into an exponential decay (to `floorRel` dB under the peak before the fade),
 * 2 ms raised-cosine fade-in and a cubic fade-out (`fade` s, 10–60 ms). o: { hp, lp, maxLen, trim:[s,e], fade, floorRel, keepPre }
 * → { x: Float32Array, info }
 */
function shapeOneShot(x0, sr, o = {}) {
  let x = hp4(Float32Array.from(x0), sr, o.hp ?? 60);
  if (o.lp) x = biquad(biquad(x, lpCoefs(sr, o.lp)), lpCoefs(sr, o.lp));
  const info = {};
  let s, e;
  if (o.trim) { s = Math.round(o.trim[0] * sr); e = Math.min(x.length, Math.round(o.trim[1] * sr)); info.mode = 'trim'; }
  else {
    const e10 = envOf(x, sr, 10, 1), mx = Math.max(...e10);
    let pk = e10.findIndex(v => v >= mx - (o.cont ? 3 : 6));                    // the first strong part = the event
    while (pk + 1 < e10.length && e10[pk + 1] > e10[pk]) pk++;                   // climb to its local top
    const e2 = envOf(x, sr, 2, 1);
    // attack start: the steepest 5 ms rise in the 300 ms before the top, then back to where that rise begins
    let best = pk, slope = -1e9;
    for (let i = Math.max(0, pk - 300); i <= pk; i++) { const d = (e2[Math.min(e2.length - 1, i + 5)] || -120) - (e2[i] || -120); if (d > slope) { slope = d; best = i; } }
    let st = best; const ref = e2[best];
    for (let k = 0; k < 25 && st > 0 && e2[st - 1] < e2[st] + 0.5 && e2[st - 1] > ref - 12; k++) st--;
    const keep = o.keepPre ?? (o.cont ? 0.25 : 0);
    if (keep) { let k = Math.max(0, pk - Math.round(keep * 1000)); while (k < st && e2[k] < mx - 30) k++; st = Math.min(st, k); }
    { const m2 = Math.max(...e2); let k = st; while (k < e2.length - 1 && e2[k] < m2 - 22) k++; st = Math.max(st, k - 2); }
    s = Math.max(0, st) * sr / 1000 | 0;
    // end: before a re-attack (≥ 10 dB out of a dip, within 15 dB of the top), at the −45 dB decay, or at maxLen
    let end = e10.length - 1, runMin = Infinity, runMinAt = pk;
    for (let i = pk + 30; i < e10.length; i++) {
      if (e10[i] < runMin) { runMin = e10[i]; runMinAt = i; }
      if (!o.cont && e10[i] - runMin >= 10 && e10[i] >= mx - 15 && runMin < mx - 15) { end = runMinAt; info.reattack = +(i / 1000).toFixed(3); break; }
      if (e10[i] <= mx - 50) { end = i; break; }
    }
    e = Math.min(x.length, Math.round(end * sr / 1000));
    if (o.maxLen) e = Math.min(e, s + Math.round(o.maxLen * sr));
    info.mode = 'auto';
  }
  x = x.slice(s, e);
  { let m = 0; for (let i = 0; i < x.length; i++) m += x[i]; m /= x.length || 1; for (let i = 0; i < x.length; i++) x[i] -= m; }   // no DC
  info.start = +(s / sr).toFixed(3); info.len = +(x.length / sr).toFixed(3);
  // tail: exponential decay so that the level before the fade is ≤ floorRel dB under the peak
  const F = Math.round(Math.max(0.01, Math.min(0.06, o.fade ?? 0.04)) * sr), floorRel = o.floorRel ?? -62;
  let pkA = 0, pkI = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > pkA) { pkA = a; pkI = i; } }
  const env = envOf(x, sr, 10, 1), pdb = 20 * Math.log10(pkA || 1e-9), fadeAt = Math.max(pkI + 1, x.length - F);
  const tailDb = preFadeDb(x, sr, fadeAt) - pdb;
  if (tailDb > floorRel) {
    // start the decay where the sound has dropped 6 dB below its top (or 35 % into the clip), reach floorRel at the fade
    let d0 = Math.floor(pkI * 1000 / sr); while (d0 < env.length - 1 && env[d0] > pdb - 6) d0++;
    const hold = Math.round(0.06 * sr), room = fadeAt - hold;   // reach the floor 60 ms before the fade (mp3 frames smear ~26 ms), hold it
    let a = Math.max(Math.round(d0 * sr / 1000), pkI + 1, Math.round(x.length * 0.35));
    if (a > room - Math.round(0.05 * sr)) a = Math.max(Math.round(x.length * 0.35), room - Math.round(0.15 * sr));   // a late peak: decay through it
    const n = Math.max(1, room - a), D = (floorRel - tailDb) - 3;
    for (let i = Math.max(0, a); i < x.length; i++) { const u = Math.min(1, (i - a) / n); x[i] *= Math.pow(10, D * u / 20); }
    info.decayFrom = +(a / sr).toFixed(3); info.decayDb = +D.toFixed(1);
  }
  const Fi = Math.round(0.002 * sr);
  for (let i = 0; i < Fi && i < x.length; i++) x[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / Fi);
  for (let i = 0; i < F && i < x.length; i++) { const u = i / F; x[x.length - 1 - i] *= u * u * u; }
  // zero mean without a step at either end: subtract the mean as a Hann-shaped bump (its ends are 0)
  { const n = x.length; let sx = 0, sw = 0; for (let i = 0; i < n; i++) { sx += x[i]; sw += 0.5 - 0.5 * Math.cos(2 * Math.PI * i / Math.max(1, n - 1)); }
    const k = sw ? sx / sw : 0; for (let i = 0; i < n; i++) x[i] -= k * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / Math.max(1, n - 1))); }
  return { x, info };
}

/** pull the residual a one-shot hands to its fade-out (the 30 ms before `fade`) down to `needDb` dBFS: an extra exponential ramp
 *  from the middle of the clip to 60 ms before the fade, held there (a loud transient that the limiter will clamp otherwise
 *  leaves the tail too high relative to the final peak) */
function deepenTail(x, sr, fade, needDb) {
  const F = Math.round(fade * sr), at = x.length - F, cur = preFadeDb(x, sr, at), d = needDb - cur;
  if (!(d < 0)) return 0;
  // never ramp the main event itself: start after the peak (+30 ms) and past the middle; a clip too short for that is left as it
  // is (fix stage: on a 0.17 s clash the ramp began at 21 ms, and the loudness loop then ate the whole body, −54 dB)
  let pk = 0, pv = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > pv) { pv = v; pk = i; } }
  const room = at - Math.round(0.06 * sr), a = Math.max(Math.round(x.length * 0.5), pk + Math.round(0.03 * sr)), n = room - a;
  if (n < Math.round(0.02 * sr)) return 0;
  for (let i = Math.max(0, a); i < x.length; i++) { const u = Math.min(1, (i - a) / n); x[i] *= Math.pow(10, d * u / 20); }
  return +d.toFixed(1);
}
/** a slow leveller for ambience beds: the 300 ms level is pulled toward its median (≤ ±maxDb, 0.25 s smoothing), so a "continuous"
 *  take with silent stretches and bursts becomes a steady bed (crackles, chirps and gusts inside it are kept) */
function levelBed(chans, sr, { win = 0.3, maxDb = 12, tau = 0.25 } = {}) {
  const m = mono({ sr, ch: chans.length, data: chans }), e = envelope({ sr, ch: 1, data: [m] }, win * 1000, 10);
  const med = Array.from(e).sort((a, b) => a - b)[e.length >> 1], g = new Float32Array(e.length);
  for (let i = 0; i < e.length; i++) g[i] = Math.max(-maxDb, Math.min(maxDb, med - e[i]));
  const k = 1 - Math.exp(-0.01 / tau); let z = g[0];
  for (let i = 0; i < g.length; i++) { z += k * (g[i] - z); g[i] = z; }
  for (let i = g.length - 1, w = g[g.length - 1]; i >= 0; i--) { w += k * (g[i] - w); g[i] = 0.5 * (g[i] + w); }   // zero-phase-ish
  const H = Math.round(0.01 * sr);
  return chans.map(c => { const o = new Float32Array(c.length); for (let i = 0; i < c.length; i++) { const f = i / H, j = Math.min(g.length - 2, Math.floor(f)), u = Math.min(1, f - j); o[i] = c[i] * Math.pow(10, (g[j] + (g[j + 1] - g[j]) * u) / 20); } return o; });
}
/** a longer bed from a short steady stretch [from, to) of a take: chunks of min–max s in seeded random order (never the chunk just
 *  used), joined by `xf` s equal-power crossfades, `len` s long — a stochastic texture (fire roar and crackle) that does not
 *  repeat on the stretch's own short period */
function shuffleBed(chans, sr, { from, to, len, min = 0.35, max = 0.8, xf = 0.05, seed = 1 }) {
  let s = seed >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const A = Math.round(from * sr), B = Math.round(to * sr), X = Math.round(xf * sr), N = Math.round(len * sr), out = chans.map(() => new Float32Array(N));
  let w = 0, last = -1e9;
  while (w < N) {
    const n = Math.round((min + rnd() * (max - min)) * sr); let st, k = 0;
    do st = A + Math.floor(rnd() * Math.max(1, B - A - n - X)); while (Math.abs(st - last) < n && k++ < 20);
    last = st;
    for (let c = 0; c < chans.length; c++) for (let i = 0; i < n + X && w + i < N; i++) {
      const v = chans[c][st + i]; if (i < X && w > 0) { const u = i / X; out[c][w + i] = out[c][w + i] * Math.cos(u * Math.PI / 2) + v * Math.sin(u * Math.PI / 2); } else out[c][w + i] = v;
    }
    w += n;
  }
  return out;
}
/** best loop region of a music file: matching onset-flux and spectral envelopes around a (start) and b (end), b before any fade */
function findMusicLoop(pcm, { minLen = 40, search = 20, win = 4 } = {}) {
  const x = mono(pcm), sr = pcm.sr, N = 2048, H = 1024, frames = Math.floor((x.length - N) / H);
  const bands = 24, prev = new Float64Array(N / 2), F = [], E = [];
  for (let f = 0; f < frames; f++) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[f * H + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    fft(re, im); let flux = 0; const b = new Float64Array(bands);
    for (let k = 1; k < N / 2; k++) { const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]); flux += Math.max(0, m - prev[k]); prev[k] = m; b[Math.min(bands - 1, Math.floor(Math.log2(k) / Math.log2(N / 2) * bands))] += m; }
    F.push(flux); E.push(Array.from(b, v => Math.log10(v + 1e-6)));
  }
  const fps = sr / H, W = Math.round(win * fps), st = blocks(pcm, 3, 1).map(z => -0.691 + db(z)), med = st.slice().sort((a, b) => a - b)[st.length >> 1];
  let lastOk = st.length - 1; while (lastOk > 0 && st[lastOk] < med - 3) lastOk--;            // no fade-out region
  const bMax = Math.min(frames - W - 1, Math.floor((lastOk + 1) * fps));
  const corr = (i, j) => { let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, n = 0;
    for (let k = -W; k < W; k++) { const a = F[i + k], c = F[j + k]; sx += a; sy += c; sxx += a * a; syy += c * c; sxy += a * c; n++; }
    const fl = (sxy - sx * sy / n) / Math.sqrt((sxx - sx * sx / n) * (syy - sy * sy / n) + 1e-12);
    let sd = 0; for (let k = -8; k < 8; k++) for (let q = 0; q < bands; q++) { const d = E[i + k][q] - E[j + k][q]; sd += d * d; }
    return fl - 0.02 * Math.sqrt(sd / (16 * bands)) * 10; };
  let best = { s: -1e9 };
  for (let i = Math.max(W + 1, Math.round(1.5 * fps)); i < Math.min(frames - W, Math.round(search * fps)); i += 2)
    for (let j = Math.max(i + Math.round(minLen * fps), bMax - Math.round(search * fps)); j <= bMax; j += 2) { const s = corr(i, j); if (s > best.s) best = { s, i, j }; }
  return { a: +(best.i * H / sr).toFixed(3), b: +(best.j * H / sr).toFixed(3), score: +best.s.toFixed(3), lastOk };
}

/**
 * Seamless periodic loop. The file holds the body plus `pre` s of its end before and `post` s of its start after, so ANY window
 * of the body's length inside is seamless (loopStart = pre, loopEnd = pre + body). chans: [Float32Array] → { chans, loopStart, loopEnd }
 *  - ambience: body = [a, b − X) with the last X seconds of [a, b) crossfaded (equal power) into its head (period b − a − X).
 *  - `aligned` (music): a and b are the SAME musical point (matched beat / bar), so the period is exactly b − a and the head is
 *    crossfaded with the X seconds that FOLLOW b — the beat runs on across the loop point (the ambience scheme would jump X
 *    seconds of the bar at every loop). Needs X seconds of take after b.
 */
function makeLoop(chans, sr, { a, b, xfade = 1.5, pre = 0.05, post = 0.05, aligned = false }) {
  const A = Math.round(a * sr), B = Math.round(b * sr), X = Math.round(xfade * sr), N = aligned ? B - A : B - A - X, P0 = Math.round(pre * sr), P1 = Math.round(post * sr);
  if (A + N + X > chans[0].length) throw new Error(`makeLoop: ${(xfade).toFixed(2)} s of crossfade needed after ${b} s, the take ends at ${(chans[0].length / sr).toFixed(2)} s`);
  const out = chans.map(c => {
    const s = c.subarray(A, A + N + X), body = new Float32Array(N);
    for (let i = 0; i < N; i++) body[i] = s[i];
    for (let i = 0; i < X; i++) { const u = i / X; body[i] = s[i] * Math.sin(u * Math.PI / 2) + s[N + i] * Math.cos(u * Math.PI / 2); }
    const f = new Float32Array(P0 + N + P1);
    for (let i = 0; i < f.length; i++) f[i] = body[((i - P0) % N + N) % N];
    return f;
  });
  return { chans: out, loopStart: +(P0 / sr).toFixed(5), loopEnd: +((P0 + N) / sr).toFixed(5), body: +(N / sr).toFixed(3) };
}
function writeWav(file, chans, sr) {
  const n = chans[0].length, ch = chans.length, buf = Buffer.alloc(44 + n * ch * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * ch * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(3, 20); buf.writeUInt16LE(ch, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * ch * 4, 28); buf.writeUInt16LE(ch * 4, 32); buf.writeUInt16LE(32, 34); buf.write('data', 36); buf.writeUInt32LE(n * ch * 4, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) buf.writeFloatLE(chans[c][i], 44 + (i * ch + c) * 4);
  require('node:fs').writeFileSync(file, buf);
}

/** time (ms) at which a one-shot's 10 ms RMS first comes within 6 dB of its maximum: where its main event is (a quiet lead-in
 *  passes the onset test but leaves the sound late against the action it marks) */
function mainMs(pcm) { const e = envelope(pcm, 10, 1), mx = Math.max(...e); return e.findIndex(v => v >= mx - 6); }

module.exports = { shuffleBed, levelBed, deepenTail, preFadeDb, hp4, lpCoefs, biquad, shapeOneShot, findMusicLoop, makeLoop, writeWav, blocks, fft, decode, loudness, envelope, onsetMs, mainMs, events, tailRel, floorDb, dc, rolloff, pitch, regionLag, loopSeam, mono };
