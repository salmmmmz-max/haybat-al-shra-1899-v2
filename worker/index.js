// Prepared for GDD-P0. The live static site has no Worker binding.
import { WEEK_MS, isoWeek, allowedKey } from '../game/src/systems/count-keys.js';
export { isoWeek } from '../game/src/systems/count-keys.js';

const LIMIT = 2048;
const tooLarge = Symbol('body exceeds limit');
const upsert = 'INSERT INTO c (wk,cohort,mode,rel,os,k,n) VALUES (?,?,?,?,?,?,?) ' +
  'ON CONFLICT(wk,cohort,mode,rel,os,k) DO UPDATE SET n = c.n + excluded.n';

function recentCohort(value, now) {
  if (typeof value !== 'string' || !/^\d{4}-W\d{2}$/.test(value)) return false;
  if (value < isoWeek(now - 56 * WEEK_MS) || value > isoWeek(now)) return false;
  const year = Number(value.slice(0, 4)), week = Number(value.slice(6));
  // Dec 28 always belongs to the last ISO week of its own year.
  return week >= 1 && week <= Number(isoWeek(Date.UTC(year, 11, 28)).slice(6));
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function valid(batch, now) {
  if (!record(batch) || Object.keys(batch).sort().join(',') !== 'c,k,m,os,r,v') return false;
  if (batch.v !== 1 || !['w','s'].includes(batch.m) || !Number.isInteger(batch.r) || batch.r < 0 || batch.r > 999 ||
      !['ios','android','other'].includes(batch.os) || !recentCohort(batch.c, now) || !record(batch.k)) return false;
  const entries = Object.entries(batch.k);
  return entries.length >= 1 && entries.length <= 40 && entries.every(([key, n]) =>
    allowedKey(batch.m, key) && Number.isInteger(n) && n >= 1 && n <= 20);
}

const response = (status, headers) => new Response(null, { status, headers });
async function readBody(request) {
  if (Number(request.headers.get('Content-Length')) > LIMIT) return tooLarge;
  const reader = request.body?.getReader();
  if (!reader) throw new Error('empty');
  const bytes = new Uint8Array(LIMIT);
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > LIMIT) { await reader.cancel(); return tooLarge; }
      bytes.set(value, size);
      size += value.length;
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/t' || request.method !== 'POST') return response(404);
    if (request.headers.get('Origin') !== url.origin) return response(403);
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'text/plain') return response(415);
    let batch;
    try { batch = await readBody(request); } catch { return response(400); }
    if (batch === tooLarge) return response(413);
    const now = Date.now();
    if (!valid(batch, now)) return response(400);
    try {
      if (!(await env.RL.limit({ key: 't' })).success) return response(429);
      const wk = isoWeek(now), statement = env.DB.prepare(upsert);
      await env.DB.batch(Object.entries(batch.k).map(([key, n]) =>
        statement.bind(wk, batch.c, batch.m, batch.r, batch.os, key, n)));
      return response(204);
    } catch { return response(503, { 'Retry-After': '3600' }); }
  },
  async scheduled(event, env) {
    await env.DB.prepare('DELETE FROM c WHERE wk < ?').bind(isoWeek(event.scheduledTime - 56 * WEEK_MS)).run();
  },
};
