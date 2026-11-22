// p4_base PF-06, review R1: the static release check must refuse a public dir whose game.js is not the build its index.html loads
// (what a refused production build used to leave behind: a new game.js, the old stamp in index.html and chunks/builds.json).
// Synthetic public dirs, no build: tools/gate_budget.cjs --static --pub <dir> → its JSON line.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TMP = path.join(GAME, '.cache/test-gate-static');

function pub(name, { htmlStamp, jsStamp, logStamp = htmlStamp }) {
  const d = path.join(TMP, name); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(path.join(d, 'chunks'), { recursive: true });
  fs.writeFileSync(path.join(d, 'game.js'), `import{x as o}from"./chunks/chunk-A.js";fetch("assets/manifest.json?t=${jsStamp}");console.log(o);\n`);
  fs.writeFileSync(path.join(d, 'chunks/chunk-A.js'), 'export const x=1;\n');
  fs.writeFileSync(path.join(d, 'index.html'), `<link rel="stylesheet" href="game.css?v=${htmlStamp}"><script type="module" src="game.js?v=${htmlStamp}"></script>\n`);
  fs.writeFileSync(path.join(d, 'chunks/builds.json'), JSON.stringify([{ stamp: logStamp, release: true, files: ['chunk-A.js'] }]));
  return d;
}
function gate(dir) {
  let out; try { out = execFileSync(process.execPath, [path.join(GAME, 'tools/gate_budget.cjs'), '--static', '--pub', dir], { stdio: ['ignore', 'pipe', 'ignore'] }).toString(); }
  catch (e) { out = e.stdout.toString(); }
  return JSON.parse(out.trim().split('\n').pop());
}

test('R1: a consistent release tree passes the static release check', () => {
  const r = gate(pub('ok', { htmlStamp: '0.0.0-aaaa1111', jsStamp: '0.0.0-aaaa1111' }));
  assert.equal(r.items.release.pass, true, JSON.stringify(r.items.release.problems));
});

test('R1: game.js from another build than index.html (a refused build that still wrote game.js) fails the release check', () => {
  const r = gate(pub('mixed', { htmlStamp: '0.0.0-aaaa1111', jsStamp: '0.0.0-bbbb2222' }));
  assert.equal(r.items.release.pass, false);
  assert.ok(r.items.release.problems.some(p => p.includes('game.js') && p.includes('0.0.0-aaaa1111')), JSON.stringify(r.items.release.problems));
  fs.rmSync(TMP, { recursive: true, force: true });
});
