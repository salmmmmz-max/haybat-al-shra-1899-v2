#!/usr/bin/env node
/**
 * Client build — bundles game/src into app/public/{game.js,game.css}, copies fonts.
 *   node tools/build.mjs            production build (minified)
 *   node tools/build.mjs --dev      unminified + inline sourcemap
 *   node tools/build.mjs --harness  also build the dev harness bundle into .cache/harness/
 *   node tools/build.mjs --watch    rebuild on change (dev)
 *   node tools/build.mjs --release  production build of a release (tools/pack.sh): its chunks stay for the next two releases (keepChunks)
 * S1-WORLD: two entries, two separate esbuild builds (so the story bundle is exactly what it was): the story (src/main.js → game.js,
 * game.css; page index.html) and the world (src/world-main.js → world.js, world.css; page world.html). Both share chunks/ (content-hashed
 * names), are checked for notices and written together (a refused build writes nothing), and one keepChunks entry lists both.
 */
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNotices, shippedFiles } from './notices.mjs';   // p4_base OSS-01
import { meshoptWorkerPlugin } from './esbuild-meshopt.mjs';   // p4_stable PF-18: worker source survives renaming/minify

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.resolve(__dirname, '..');
const PUB = path.resolve(GAME, '../app/public');
const argv = process.argv.slice(2);
const args = new Set(argv);
/** --tag <name>: private harness build into .cache/harness-<name>/ (parallel engineers never clobber each other) */
const tag = argv.includes('--tag') ? argv[argv.indexOf('--tag') + 1] : '';
const HDIR = path.join(GAME, '.cache', tag ? `harness-${tag}` : 'harness');
const dev = args.has('--dev') || args.has('--watch');
const version = JSON.parse(fs.readFileSync(path.join(GAME, 'package.json'), 'utf8')).version || '0.0.0';
// Git-backed previews identify their exact source in the existing world badge and tester line.
// A local build without deployment metadata still needs its own cache key.
const sourceCommit = [process.env.VERCEL_GIT_COMMIT_SHA, process.env.GIT_COMMIT_SHA]
  .find(value => value && /^[a-f0-9]{40}$/i.test(value));
const stamp = dev ? 'dev' : `${version}-${sourceCommit?.toLowerCase() || Date.now().toString(36)}`;
// One same-origin feed for the installed app: its build stamp always matches both entry pages.
// Validate before writing any bundles; release notes are source, app-release.json is generated.
const releases = JSON.parse(fs.readFileSync(path.join(GAME, 'release-notes.json'), 'utf8'));
const releaseIds = new Set();
if (!Array.isArray(releases) || releases.length === 0 || releases.length > 30 || releases.some(r => {
  if (!r || typeof r.id !== 'string' || !r.id || releaseIds.has(r.id) || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)
    || typeof r.title !== 'string' || !r.title || !Array.isArray(r.changes) || r.changes.length === 0
    || r.changes.some(s => typeof s !== 'string' || !s)) return true;
  releaseIds.add(r.id); return false;
})) throw new Error('Invalid release-notes.json: expected unique releases with a date, title and changes.');

if (!tag) fs.mkdirSync(path.join(PUB, 'fonts'), { recursive: true });
const FONTS = [
  ['@fontsource/aref-ruqaa/files/aref-ruqaa-arabic-400-normal.woff2', 'aref-ruqaa-400.woff2'],
  ['@fontsource/aref-ruqaa/files/aref-ruqaa-arabic-700-normal.woff2', 'aref-ruqaa-700.woff2'],
  ['@fontsource/tajawal/files/tajawal-arabic-400-normal.woff2', 'tajawal-400.woff2'],
  ['@fontsource/tajawal/files/tajawal-arabic-500-normal.woff2', 'tajawal-500.woff2'],
  ['@fontsource/tajawal/files/tajawal-arabic-700-normal.woff2', 'tajawal-700.woff2'],
];
for (const [src, dst] of tag ? [] : FONTS) {
  const from = path.join(GAME, 'node_modules', src);
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(PUB, 'fonts', dst));
  else console.warn('font missing:', src);
}

// The public preview stays static until its reviewed full notice, contact and counting host are supplied.
const tm = JSON.parse(fs.readFileSync(path.join(PUB, 'tm.json'), 'utf8'));
if (tm.enabled && (!tm.hosts?.length || !fs.existsSync(path.join(PUB, 'privacy.html')))) {
  throw new Error('Counting requires the approved privacy page and a configured host.');
}

const common = {
  bundle: true,
  format: 'esm',
  target: ['es2020', 'safari15'],
  logLevel: 'info',
  define: { __DEV__: JSON.stringify(dev), __BUILD__: JSON.stringify(stamp), __COUNTS__: JSON.stringify(!dev && tm.enabled === true),
    __COUNT_HOSTS__: JSON.stringify(tm.hosts || []) },
  loader: { '.glsl': 'text', '.css': 'css', '.woff2': 'file' },
  external: ['/fonts/*', 'fonts/*'],
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  plugins: [meshoptWorkerPlugin],
  charset: 'utf8',   // p4 integ: Arabic text ships as UTF-8, not \uXXXX escapes (−3.5 KB gzip at boot); module scripts and workers are always decoded as UTF-8
  legalComments: 'none',   // p4_base OSS-01: notices live in app/public/THIRD_PARTY_NOTICES.txt (0 B on the boot budget), checked per file below
};

// p2_pacing (boot size): the game bundle is split — each chapter module is a lazy chunk (chapters/index.js loadChapter). The harness
// stays one file (__SPLIT__ false: every chapter is in it at once). Old chunks: see keepChunks (p2_fix2 F2).
/** S1-WORLD: the entries (page → bundle name → source); gate_budget.cjs checks each boot closure against its own cap */
const ENTRIES = [{ page: 'index.html', name: 'game', src: 'src/main.js' }, { page: 'world.html', name: 'world', src: 'src/world-main.js' }];
const builds = tag ? [] : ENTRIES.map(e => ({
  ...common,
  define: { ...common.define, __SPLIT__: 'true' },
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  entryPoints: { [e.name]: path.join(GAME, e.src) },
  outdir: PUB,
}));
if (tag || args.has('--harness') || args.has('--watch')) {
  // auto-registry: every harness/<name>.js (except main.js) becomes a selectable module (?m=<name>)
  const hdir = path.join(GAME, 'harness');
  const names = fs.readdirSync(hdir).filter(f => f.endsWith('.js') && f !== 'main.js').map(f => f.slice(0, -3)).sort();
  fs.mkdirSync(HDIR, { recursive: true });
  fs.writeFileSync(path.join(HDIR, '_registry.js'),
    names.map((n, i) => `import * as m${i} from '../../harness/${n}.js';`).join('\n') + `\nexport const MODS = { ${names.map((n, i) => `'${n}': m${i}`).join(', ')} };\n`);
  builds.push({
    ...common,
    minify: false,
    sourcemap: 'inline',
    entryPoints: { harness: path.join(GAME, 'harness/main.js') },
    alias: { 'hs-registry': path.join(HDIR, '_registry.js') },
    define: { ...common.define, __SPLIT__: 'false' },
    outdir: HDIR,
  });
}

/**
 * p2_fix2 F2: a tab still open from the last release imports ITS hashed chunks (a chapter it has not loaded yet) after the next
 * deploy, so they must stay on the server. chunks/builds.json lists what each build wrote; a build keeps its own chunks and those of
 * the two newest earlier RELEASE builds with other files (tools/pack.sh builds with --release; two, so a pack that was never deployed
 * does not push the live release out) and prunes the rest (older releases, dev and test builds). The deploy zip carries them.
 */
function keepChunks(outputs) {
  const dir = path.join(PUB, 'chunks'), logF = path.join(dir, 'builds.json');
  const files = outputs.map(f => path.relative(dir, path.resolve(f))).filter(f => !f.startsWith('..')).sort();
  let log = []; try { log = JSON.parse(fs.readFileSync(logF, 'utf8')); } catch { log = []; }
  const prev = [];
  for (const b of Array.isArray(log) ? log : []) {
    if (prev.length < 2 && b && b.release && Array.isArray(b.files) && ![files, ...prev.map(x => x.files)].some(f => f.join() === b.files.join())) prev.push(b);
  }
  log = [{ stamp, release: args.has('--release'), files }, ...prev];
  const keep = new Set(log.flatMap(b => b.files)); let pruned = 0;
  for (const f of fs.readdirSync(dir)) if (f !== 'builds.json' && !keep.has(f)) { fs.rmSync(path.join(dir, f), { recursive: true, force: true }); pruned++; }
  fs.writeFileSync(logF, JSON.stringify(log, null, 1) + '\n');
  console.log(`  chunks: ${files.length} of this build + ${keep.size - files.length} of releases ${prev.map(b => b.stamp).join(', ') || '-'} kept, ${pruned} pruned`);
}

if (args.has('--watch')) {
  for (const b of builds) { const ctx = await esbuild.context(b); await ctx.watch(); }
  console.log('watching…');
} else {
  const pending = [];                                  // the split builds' outputs, written together once all are checked
  for (const b of builds) {
    // the game bundles are built in memory and written only after the notices check (review R1: a refused build writes nothing, so
    // app/public keeps the previous, consistent build — game.js / world.js, chunks, the pages' stamps and builds.json all of one build)
    const r = await esbuild.build({ ...b, metafile: true, write: !b.splitting });
    for (const [file, o] of Object.entries(r.metafile.outputs)) console.log(`  ${path.relative(GAME, file)}  ${(o.bytes / 1024).toFixed(0)} KB`);
    if (b.splitting) {   // p4_base OSS-01: every shipped third-party file needs its notice (production: a missing one fails the build)
      let notices = ''; try { notices = fs.readFileSync(path.join(PUB, 'THIRD_PARTY_NOTICES.txt'), 'utf8'); } catch { /* reported below */ }
      const n = checkNotices({ files: shippedFiles(r.metafile, FONTS.map(f => f[0]), { game: GAME }), notices, nodeModules: path.join(GAME, 'node_modules'), game: GAME });
      console.log(`  notices (${Object.keys(b.entryPoints)[0]}): ${n.files.length} third-party files, ${n.ok ? 'all listed in THIRD_PARTY_NOTICES.txt' : n.problems.length + ' problem(s)'}`);
      if (!n.ok) { for (const p of n.problems) console.error('  notices: ' + p); if (!dev) { console.error('build refused: fix app/public/THIRD_PARTY_NOTICES.txt (nothing written: app/public keeps the previous build)'); process.exit(1); } }
      pending.push(r);
    }
  }
  for (const r of pending) for (const o of r.outputFiles) { fs.mkdirSync(path.dirname(o.path), { recursive: true }); fs.writeFileSync(o.path, o.contents); }
  if (pending.length) keepChunks([...new Set(pending.flatMap(r => Object.keys(r.metafile.outputs)))]);
  // stamp the pages so browsers never mix old and new bundles
  for (const e of tag ? [] : ENTRIES) {
    const html = path.join(PUB, e.page);
    if (!fs.existsSync(html)) continue;
    const re = new RegExp(`(${e.name}\\.(?:js|css))\\?v=[\\w.-]*`, 'g');
    const outputs = pending[ENTRIES.indexOf(e)].metafile.outputs;
    // WebKit caches failed module fetches. Real hashed URLs let these two loaders retry in the same page.
    const recoveryModules = { 'model-loader': 'src/core/model-loader.js', 'settings-controls': 'src/ui/settings-controls.js' };
    const attrs = Object.entries(recoveryModules).map(([name, source]) => {
      const entry = Object.entries(outputs).find(([, out]) => out.entryPoint?.endsWith(source));
      if (!entry) throw new Error('Missing ' + name + ' chunk for ' + e.name);
      return 'data-' + name + '="' + path.posix.join('chunks', path.basename(entry[0])) + '"';
    }).join(' ');
    const page = fs.readFileSync(html, 'utf8').replace(re, `$1?v=${stamp}`).replace(
      /<script type="module"(?: data-(?:model-loader|settings-controls)="[^"]*")* src=/, '<script type="module" ' + attrs + ' src=');
    fs.writeFileSync(html, page);
  }
  if (pending.length) fs.writeFileSync(path.join(PUB, 'app-release.json'), JSON.stringify({ build: stamp, releases }, null, 2) + '\n');
  console.log('build', stamp);
}
