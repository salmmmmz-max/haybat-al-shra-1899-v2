/** Recorded palette, December 2026. Build-time only: no generated noise/oscillators.
 * Every layer resolves to an admitted recording and its SHA-256 in audio-recordings.json.
 * Timing, crops and any pitch change are explicit in assets.sources.json. The score is
 * an original sparse arrangement of recorded instrument notes, rendered to normal files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import AL from './audiolib.cjs';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(GAME, '.cache/raw/recordings');
const catalogue = JSON.parse(fs.readFileSync(path.join(GAME, 'assets-src/audio-recordings.json'), 'utf8')).sources;
const decoded = new Map();
fs.mkdirSync(CACHE, { recursive: true });

export function recordingFingerprint(recipe) {
  return [...new Set(recipe.layers.map(l => l.source))].map(id => [id, catalogue[id]?.sha256]);
}

function source(id, channels) {
  const key = `${id}:${channels}`;
  if (decoded.has(key)) return decoded.get(key);
  const s = catalogue[id];
  if (!s || s.license !== 'CC0-1.0' || !s.sha256) throw new Error(`Unadmitted recording: ${id}`);
  let file;
  if (s.file) file = path.resolve(GAME, s.file);
  else {
    file = path.join(CACHE, `${id}${path.extname(new URL(s.download_url).pathname)}`);
    if (!fs.existsSync(file)) {
      const temp = `${file}.part`;
      execFileSync('curl', ['-fSL', '--retry', '2', '--max-time', '90', '-o', temp, s.download_url], { stdio: 'pipe' });
      fs.renameSync(temp, file);
    }
  }
  const hash = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (hash !== s.sha256) throw new Error(`Recording SHA-256 mismatch: ${id}`);
  const pcm = AL.decode(file, { ch: channels });
  decoded.set(key, pcm);
  return pcm;
}

/** Only the source's measured samples are interpolated. No extrapolated waveform. */
export function renderRecording(recipe, stereo = false) {
  const sr = 44100, nch = stereo ? 2 : 1, parts = [];
  let length = recipe.length || 0;
  for (const l of recipe.layers) {
    const p = source(l.source, nch), a = l.start || 0, b = Math.min(l.end ?? p.dur, p.dur), rate = l.rate || 1;
    if (!(b > a && rate > 0 && a >= 0)) throw new Error(`Invalid crop: ${l.source} ${a}..${b}`);
    const n = Math.floor((b - a) * sr / rate), at = Math.round((l.at || 0) * sr);
    let channels = p.data.map(c => {
      let out = new Float32Array(n);
      for (let i = 0; i < n; i++) { const j = a * sr + i * rate, k = Math.floor(j), f = j - k; out[i] = (c[k] || 0) * (1 - f) + (c[k + 1] || 0) * f; }
      out = AL.hp4(out, sr, l.hp ?? 45);
      if (l.lp) out = AL.biquad(AL.biquad(out, AL.lpCoefs(sr, l.lp)), AL.lpCoefs(sr, l.lp));
      const fi = Math.min(n / 2, Math.round((l.fadeIn ?? 0.002) * sr)), fo = Math.min(n / 2, Math.round((l.fadeOut ?? 0.025) * sr));
      for (let i = 0; i < fi; i++) out[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / fi);
      for (let i = 0; i < fo; i++) out[n - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / fo);
      return out;
    });
    if (recipe.contact) {
      // A composite hit must not contain each source's unrelated microphone lead-in.
      // Align each physical layer's first strong contact before layering, so wood and
      // clothing land together rather than sounding like two separate impacts.
      const e = AL.envelope({ sr, ch: nch, data: channels }, 10, 1), top = Math.max(...e);
      const cut = Math.max(0, Math.round((e.findIndex(v => v >= top - 6) - 4) * sr / 1000));
      channels = channels.map(c => c.slice(cut));
    }
    // Relative layer weights refer to each recording's own peak, so a quiet microphone
    // does not disappear beneath a hot close-miked layer. Final loudness is set downstream.
    let peak = 0; for (const c of channels) for (const v of c) peak = Math.max(peak, Math.abs(v));
    const gain = (l.gain ?? 1) / Math.max(peak, 1e-8);
    channels = channels.map(c => c.map(v => v * gain));
    parts.push({ channels, at }); length = Math.max(length, (at + n) / sr);
  }
  const data = Array.from({ length: nch }, () => new Float32Array(Math.ceil(length * sr)));
  for (const { channels, at } of parts) for (let c = 0; c < nch; c++) for (let i = 0; i < channels[c].length && i + at < data[c].length; i++) data[c][i + at] += channels[c][i];
  return { sr, ch: nch, data, dur: data[0].length / sr };
}

/** Keep the actual body's envelope. Old AI-take shaping forced an exponential tail
 * across voices/foley; recordings instead receive a short endpoint fade and silence
 * margin for MP3 priming. Leading silence is removed before motion-peak measurement.
 */
export function finishRecording(x0, sr, entry) {
  let x = AL.hp4(x0, sr, entry.hp ?? 45);
  if (entry.lp) x = AL.biquad(AL.biquad(x, AL.lpCoefs(sr, entry.lp)), AL.lpCoefs(sr, entry.lp));
  const env = AL.envelope({ sr, ch: 1, data: [x] }, 2, 1), max = Math.max(...env);
  const first = Math.max(0, env.findIndex(v => v >= max - 22) - 2);
  const last = env.length - 1 - [...env].reverse().findIndex(v => v >= max - 40);
  const start = Math.round(first * sr / 1000);
  let end = Math.min(x.length, Math.round((last + 15) * sr / 1000));
  if (entry.cat === 'foot' || entry.cat === 'camel') {
    // One gait contact per file. Sand recordings can include a subsequent toe drag;
    // keep the first complete contact, not a second strong attack on the next stride.
    const e = AL.envelope({ sr, ch: 1, data: [x] }, 10, 1), peak = Math.max(...e);
    let low = peak, lowAt = first + 50;
    for (let i = first + 50; i < e.length; i++) {
      if (e[i] < low) { low = e[i]; lowAt = i; }
      if (i - first >= 80 && e[i] - low > 10 && e[i] >= peak - 12 && low < peak - 12) { end = Math.min(end, Math.round((lowAt + 15) * sr / 1000)); break; }
    }
    end = Math.min(end, start + Math.round((entry.cat === 'camel' ? .34 : .38) * sr));
  }
  x = x.slice(start, end);
  if (entry.recording.tailDb) {
    // Retain the original first attack and ringing tail, easing to the marked tail level.
    const attack = Math.round(0.010 * sr), blend = Math.round(0.014 * sr);
    const tail = 10 ** (entry.recording.tailDb / 20);
    for (let i = attack; i < x.length; i++) {
      const t = Math.min(1, (i - attack) / blend);
      x[i] *= 1 + (tail - 1) * t * t * (3 - 2 * t);
    }
  }
  // A soft taper after the chosen source event, not through the middle of it.
  const fi = Math.min(x.length, Math.round(0.002 * sr)), fo = Math.min(x.length / 3, Math.round((entry.fade || 0.06) * sr));
  for (let i = 0; i < fi; i++) x[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / fi);
  for (let i = 0; i < fo; i++) x[x.length - 1 - i] *= (i / fo) ** 3;
  const out = new Float32Array(x.length + Math.round(0.12 * sr)); out.set(x);
  return { x: out, info: { mode: 'recorded', start: +(start / sr).toFixed(3), body: +(x.length / sr).toFixed(3), margin: 0.12 } };
}
