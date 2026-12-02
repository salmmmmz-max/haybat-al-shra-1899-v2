// GDD-P0 T33. Called by check_telemetry.cjs --story in its intercepted, synthetic origin.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

async function prepare(game, fixture) {
  const dest = path.join(fixture, 'src');
  await fs.cp(path.join(game, 'src'), dest, { recursive: true });
  const main = path.join(dest, 'main.js');
  const source = await fs.readFile(main, 'utf8');
  const anchor = 'listenForAudioGesture(G.audio);';
  assert.equal(source.split(anchor).length, 2, 'fixture needs the story game after construction');
  // Only the temporary build exposes the engine driver. The production consent, host,
  // release, test/dev guards, client sender and Worker all execute without replacements.
  await fs.writeFile(main, "import { createTestApi } from './dev/testapi.js';\n" +
    source.replace(anchor, anchor + '\n  window.__countTestGame = G; createTestApi(G);'));
}

async function run(page, packets, sql) {
  assert.equal(packets.length, 0);
  page.on('console', message => { if (message.text().startsWith('[T33]')) console.error(message.text()); });
  await page.getByRole('button', { name: 'حسنًا', exact: true }).tap();
  await page.evaluate(() => {
    const G = window.__countTestGame;
    G.loop.stop();
    G.quality.set('low');
    G.state.fastText = true;
    window.completed = [];
    G.events.on('chapter:end', e => { window.completed.push('ce1:' + e.chapter); console.info('[T33] ended chapter', e.chapter); });
    G.events.on('game:end', () => window.completed.push('ge1'));
  });
  await page.getByRole('button', { name: 'ابدأ الرحلة', exact: true }).tap();
  const played = await page.evaluate(async () => {
    const { G, bot, errors } = window.__hs;
    const deadline = performance.now() + 480000;
    for (let step = 0; step < 100000 && performance.now() < deadline; step++) {
      if (G.state.mode === 'end') return { expected: window.completed, errors };
      if (G.state.mode === 'loading') await new Promise(resolve => setTimeout(resolve, 15));
      bot.tick(1 / 60);
      G.loop.render = false;
      G.loop.tick(1 / 60);
      for (let i = 0; i < 10; i++) await null;
      if (step % 200 === 199) await new Promise(resolve => setTimeout(resolve, 0));
    }
    throw Error('Story run stalled in ' + G.state.mode + ' at ' + G.state.beat + ' (' + window.completed.join(', ') + ')');
  });
  assert.deepEqual(played.errors, []);
  assert.deepEqual(played.expected, ['ce1:6','ce1:1','ce1:2','ce1:3','ce1:7','ce1:4','ce1:5','ge1']);
  await page.getByRole('button', { name: 'العب من جديد', exact: true }).tap();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('hs1899.tm.v1.s'))?.firsts?.k5s === 1,
    null, { timeout: 20000 }).catch(async error => {
    const state = await page.evaluate(() => ({ mode: window.__countTestGame.state.mode,
      firsts: JSON.parse(localStorage.getItem('hs1899.tm.v1.s'))?.firsts, errors: window.__hs.errors }));
    throw Error(error.message + '\nReplay state: ' + JSON.stringify(state));
  });

  // Use the same ordinary hidden-page flush as the short check. Advance only Date.now
  // between batches to exercise the 30-second send interval without a real-time wait.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  });
  for (let i = 0; i < 8; i++) {
    const remaining = await page.evaluate(() => JSON.parse(localStorage.getItem('hs1899.tm.v1.s')).queue.length);
    if (!remaining) break;
    await page.evaluate(() => {
      window.tickSendClock();
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(n => JSON.parse(localStorage.getItem('hs1899.tm.v1.s')).queue.length < n,
      remaining, { timeout: 15000 });
  }
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('hs1899.tm.v1.s')).queue.length), 0);
  assert(packets.every(p => p.status === 204));
  const rows = sql.prepare('SELECT k, SUM(n) AS n FROM c WHERE mode = ? GROUP BY k ORDER BY k').all('s');
  const counts = new Map(rows.map(row => [row.k, row.n]));
  for (const key of [...played.expected, 'st1', 'fi1', 'fin0', 'k5s']) assert.equal(counts.get(key), 1, key);
  const frameBands = rows.filter(row => /^(pf|p99):/.test(row.k)).map(row => row.k);
  for (const key of played.expected.filter(k => k.startsWith('ce1:'))) {
    const chapter = key.substring(4);
    for (const percentile of ['pf','p99']) {
      assert.equal(frameBands.filter(k => k.startsWith(percentile + ':' + chapter + ':')).length, 1);
    }
  }
  return {
    check: 'T33', method: 'Private production fixture, accelerated engine bot, Playwright, local Worker and SQLite',
    completionEvents: played.expected, expected: played.expected.length, counted: played.expected.length,
    percent: 100, replayCount: counts.get('k5s'), firstInput: counts.get('fi1'),
    frameBands, requests: packets.length, rows: rows.length,
    payloadBytes: packets.map(p => Buffer.byteLength(JSON.stringify(p.body))),
  };
}
module.exports = { prepare, run };
