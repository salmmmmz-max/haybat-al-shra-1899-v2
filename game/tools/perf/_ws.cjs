/**
 * Paths shared by the perf probes (p4_base). The workspace root is taken from this file's own location (game/tools/perf → root),
 * or from `--ws <root>` / env HS_WS. Probes load the dev harness build in game/.cache/harness (node tools/build.mjs --dev --harness);
 * `--tag <name>` uses a private build instead (node tools/build.mjs --dev --harness --tag <name> → .cache/harness-<name>).
 * The harness must contain harness/zz_perfprobe.js (exposes the bundled THREE as window.__THREE for frames.cjs / od.cjs).
 * Raw outputs go to game/.cache/perf/ (git-ignored).
 */
const path = require('path');
const fs = require('fs');
const A = process.argv;
const opt = k => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : null; };
const WS = path.resolve(opt('ws') || process.env.HS_WS || path.join(__dirname, '..', '..', '..'));
const GAME = path.join(WS, 'game');
const PUB = path.join(WS, 'app', 'public');
const TAG = opt('tag') || '';
const HARNESS = TAG ? `harness-${TAG}` : 'harness';
const HARNESS_JS = path.join(GAME, '.cache', HARNESS, 'harness.js');
const OUT = path.join(GAME, '.cache', 'perf');
fs.mkdirSync(OUT, { recursive: true });
function playwright() {
  for (const p of ['playwright', path.join(GAME, 'node_modules', 'playwright'), '/opt/node-tools/node_modules/playwright']) { try { return require(p); } catch { /* next */ } }
  return require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'));
}
if (!fs.existsSync(path.join(GAME, 'tools', 'serve.mjs'))) throw new Error(`perf probes: no workspace at ${WS} (pass --ws <root>)`);
module.exports = { WS, GAME, PUB, TAG, HARNESS, HARNESS_JS, OUT, playwright };
