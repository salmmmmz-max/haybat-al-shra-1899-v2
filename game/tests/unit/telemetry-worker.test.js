import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { isoWeek } from '../../../worker/index.js';

const file = name => readFileSync(new URL('../../../worker/' + name, import.meta.url), 'utf8');
const origin = 'https://game.example';
const envelope = overrides => ({ v: 1, m: 's', os: 'ios', c: isoWeek(Date.now()), r: 1, k: { st1: 1 }, ...overrides });
function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(file('migrations/0001_init.sql'));
  const env = {
    RL: { async limit(arg) { assert.deepEqual(arg, { key: 't' }); return { success: true }; } },
    DB: {
      prepare(statement) { return { bind(...params) { return { run: () => sql.prepare(statement).run(...params) }; } }; },
      batch(queries) { for (const item of queries) item.run(); },
    },
  };
  const post = (body, options = {}) => worker.fetch(new Request(origin + (options.path || '/api/t'), {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'text/plain;charset=UTF-8', ...options.headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), env);
  return { sql, env, post };
}

test('only approved envelope, mode-specific events, byte and count limits reach the database', async () => {
  const { sql, post } = fixture();
  const week = envelope().c;
  for (const body of [
    { ...envelope(), id: 'private' }, envelope({ k: { st1: 21 } }), envelope({ k: { st1: 0 } }),
    envelope({ k: { st1: 1.1 } }), envelope({ k: {} }), envelope({ k: { ws1: 1 } }),
    envelope({ k: { 'bs:w1:1': 1 } }), envelope({ k: { 'pf:1:h:18': 1 } }),
    envelope({ k: { custom: 1 } }), envelope({ k: [] }), envelope({ r: 1000 }),
    envelope({ c: '2000-W01' }), envelope({ c: week.slice(0,4) + '-W54' }), envelope({ c: '9999-W01' }),
    envelope({ os: 'model' }), envelope({ m: 'any' }),
    envelope({ k: Object.fromEntries(Array.from({ length: 41 }, (_, i) => ['bs:1:' + i, 1])) }),
    'null', 'malformed',
  ]) assert.equal((await post(body)).status, 400);
  assert.equal((await post(envelope(), { path: '/anything' })).status, 404);
  assert.equal((await post(envelope(), { headers: { Origin: 'https://other.example' } })).status, 403);
  assert.equal((await post(envelope(), { headers: { 'Content-Type': 'application/json' } })).status, 415);
  assert.equal((await post('ع'.repeat(1025))).status, 413);
  assert.equal((await post(envelope(), { headers: { 'Content-Length': '3000' } })).status, 413);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM c').get().n, 0);
  assert.equal(isoWeek(Date.UTC(2021,0,1)), '2020-W53');
  assert.equal(isoWeek(Date.UTC(2024,11,30)), '2025-W01');
  sql.close();
});

test('atomic D1 batch contract groups by receipt week, cohort, mode, release, OS family and event', async () => {
  const { sql, env, post } = fixture();
  const send = await post(envelope({ k: { st1: 1, fi1: 1, 'pf:1:m:20': 1, 'rt:1:2': 2 } }));
  assert.equal(send.status, 204);
  assert.equal(send.headers.has('Set-Cookie'), false);
  assert.equal((await post(envelope({ k: { st1: 2 } }))).status, 204);
  assert.equal((await post(envelope({ m: 'w', k: { ws1: 1, 'pf:w1:h:gt50': 1, 'tn_t:15': 1 } }))).status, 204);
  assert.equal(sql.prepare("SELECT n FROM c WHERE k='st1'").get().n, 3);
  assert.deepEqual(sql.prepare('PRAGMA table_info(c)').all().map(row => row.name), ['wk','cohort','mode','rel','os','k','n']);
  env.RL.limit = () => ({ success: false });
  assert.equal((await post(envelope())).status, 429);
  env.RL.limit = () => ({ success: true });
  sql.exec('DROP TABLE c');
  const failure = await post(envelope());
  assert.equal(failure.status, 503);
  assert.equal(failure.headers.get('Retry-After'), '3600');
  sql.close();
});

test('report suppresses small cells before ranking scenes and calculating percentages', async () => {
  const { sql, post } = fixture();
  assert.equal((await post(envelope({ k: {
    st1: 18, fin0: 5, k4s: 6, fi1: 4, 'bs:1:1': 4, 'rt:1:1': 15,
    'bs:1:2': 9, 'rt:1:2': 7, 'pf:1:m:20': 3, 'p99:1:m:33': 5,
  } }))).status, 204);
  const report = sql.prepare(file('indicators.sql')).all();
  for (const weeks of [2,4]) {
    const get = indicator => report.find(row => row.weeks === weeks && row.indicator === indicator);
    assert.equal(get('K1').numerator, null);
    assert.equal(get('K1').value, null);
    assert.equal(get('K4').denominator, 13);
    assert.equal(get('K4').value, 46.15);
    assert.equal(get('K7').scene, '1:2');
    assert.equal(get('K7').value, 0.78);
    assert.equal(get('K8').denominator, null);
    assert.equal(get('K8').directional, 1);
  }
  const bands = sql.prepare(file('frame-bands.sql')).all();
  assert.equal(bands.find(row => row.chapter_tier_band === 'pf:1:m:20').plays, null);
  assert.equal(bands.find(row => row.chapter_tier_band === 'p99:1:m:33').plays, 5);
  sql.close();
});

test('scheduled retention keeps the most recent 57 UTC week buckets including the current one', async () => {
  const { sql, env } = fixture();
  const now = Date.UTC(2026,0,2), insert = sql.prepare("INSERT INTO c VALUES (?,?, 's',1,'other','st1',1)");
  const week = 7 * 86400000;
  for (const age of [0,56,57,58]) {
    const key = isoWeek(now - age * week); insert.run(key, key);
  }
  await worker.scheduled({ scheduledTime: now }, env);
  assert.deepEqual(sql.prepare('SELECT wk FROM c ORDER BY wk DESC').all().map(row => row.wk),
    [isoWeek(now), isoWeek(now - 56 * week)]);
  sql.close();
});
