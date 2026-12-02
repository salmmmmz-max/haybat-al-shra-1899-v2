/**
 * The shared export encoder (S1-WORLD item 6 · GDD-P0 item 18) — a lazy chunk: imported only when a code is built or read (the tester
 * panel today; the save-export screen of GDD-P0 later). Pure apart from the browser's CompressionStream.
 *   code = 'HS1899-' + base64url( [ver = 1][type][flags: bit0 = deflate-raw][payload][CRC-32 big-endian over every byte before it] )
 *   type: 1 = story save v2 · 2 = world save v1 (reserved: hs1899.world.v1) · 3 = tester line (سطر المختبر, PRIVACY-REVIEW §15)
 *   payload = the value as UTF-8 JSON; deflate-raw (CompressionStream: Safari / iOS 16.4+, Chromium, Firefox) when present and
 *   smaller, else plain (flag 0). Decoding caps the code and the payload at 16 KB (a 1 MB paste is refused before any work).
 *   encode(type, value, { compress = true }) → Promise<string>
 *   decode(text, { types }) → Promise<{ ok: true, type, value, compressed } | { ok: false, error: 'notCode'|'damaged'|'newer'|'unsupported'|'tooBig' }>
 *   clean(text) → the code as pasted, without spaces, line breaks, zero-width and bidi marks or quotes (GDD-P0 item 19)
 */
import { crc32 } from './crc32.js';

export const PREFIX = 'HS1899-', VERSION = 1, MAX = 16384;
export const TYPES = { story: 1, world: 2, tester: 3 };
const KNOWN = new Set([1, 2, 3]);

const deflateOk = () => { try { return typeof CompressionStream === 'function' && !!new CompressionStream('deflate-raw'); } catch { return false; } };
async function pipe(bytes, stream, cap = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(), parts = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    n += value.length; if (n > cap) { try { await reader.cancel(); } catch { /* */ } return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function b64url(bytes) {
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(s) {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b64url(b) === s ? b : null; }
  catch { return null; }
}

export async function encode(type, value, { compress = true } = {}) {
  if (!KNOWN.has(type)) throw new Error('codec: unknown type ' + type);
  let payload = new TextEncoder().encode(JSON.stringify(value)), flags = 0;
  if (payload.length > MAX) throw new RangeError('codec: payload too big');
  if (compress && deflateOk()) { const z = await pipe(payload, new CompressionStream('deflate-raw')); if (z && z.length < payload.length) { payload = z; flags = 1; } }
  const out = new Uint8Array(3 + payload.length + 4);
  out[0] = VERSION; out[1] = type; out[2] = flags; out.set(payload, 3);
  const c = crc32(out, 0, out.length - 4), e = out.length - 4;
  out[e] = c >>> 24; out[e + 1] = (c >>> 16) & 255; out[e + 2] = (c >>> 8) & 255; out[e + 3] = c & 255;
  return PREFIX + b64url(out);
}

/** spaces, line breaks, zero-width / bidi marks and quotes a paste may carry (iOS Notes, chat apps) */
export const clean = text => String(text == null ? '' : text).replace(/[\s؜​-‏‪-‮⁠-⁩﻿"'`«»“”‘’]/g, '');

export async function decode(text, { types = null } = {}) {
  if (typeof text === 'string' && text.length > MAX * 4) return { ok: false, error: 'tooBig' };   // a 1 MB paste: refused before cleaning it
  const s = clean(text);
  if (s.slice(0, PREFIX.length).toUpperCase() !== PREFIX) return { ok: false, error: 'notCode' };
  const body = s.slice(PREFIX.length);
  if (body.length > Math.ceil(MAX * 4 / 3) + 16) return { ok: false, error: 'tooBig' };
  const b = unb64url(body);
  if (!b || b.length < 8) return { ok: false, error: 'damaged' };
  const e = b.length - 4, want = ((b[e] << 24) | (b[e + 1] << 16) | (b[e + 2] << 8) | b[e + 3]) >>> 0;
  if (b[0] < 1 || crc32(b, 0, e) !== want) return { ok: false, error: 'damaged' };   // (every version keeps this envelope)
  if (b[0] > VERSION) return { ok: false, error: 'newer' };
  const type = b[1], flags = b[2];
  if (!KNOWN.has(type) || (types && !types.includes(type)) || (flags & ~1)) return { ok: false, error: 'unsupported' };
  let payload = b.subarray(3, e);
  if (flags & 1) {
    if (typeof DecompressionStream !== 'function') return { ok: false, error: 'unsupported' };
    try { payload = await pipe(payload, new DecompressionStream('deflate-raw'), MAX); } catch { return { ok: false, error: 'damaged' }; }
    if (!payload) return { ok: false, error: 'tooBig' };
  }
  if (payload.length > MAX) return { ok: false, error: 'tooBig' };
  try { return { ok: true, type, value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)), compressed: !!(flags & 1) }; }
  catch { return { ok: false, error: 'damaged' }; }
}
