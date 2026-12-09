/**
 * TEMPORARY LOCAL QA ONLY — never include qa/ or qa-azwah.html in a deployment.
 * From the repository root: node game/tools/build-azwah-qa.mjs
 * Serve the existing dist directory, then open /qa-azwah.html?test=1.
 * Production assets must already be present in dist; this only writes QA files.
 * It does not touch app/public, production bundles, checkpoints or saved data.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { meshoptWorkerPlugin } from './esbuild-meshopt.mjs';

const GAME = fileURLToPath(new URL('..', import.meta.url));
const ROOT = path.resolve(GAME, '..');
const DIST = path.join(ROOT, 'dist');
const stamp = 'azwah-cua-qa-' + Date.now().toString(36);
const template = fs.readFileSync(path.join(ROOT, 'app/public/survival.html'), 'utf8');
const result = await esbuild.build({
  absWorkingDir: GAME,
  entryPoints: { azwah: 'src/azwah-main.js', 'azwah-cua-harness': 'tests/browser/azwah-cua-harness.js' },
  bundle: true, format: 'esm', splitting: true,
  outdir: path.join(DIST, 'qa'), chunkNames: 'chunks/[name]-[hash]',
  target: ['es2020', 'safari15'],
  define: { __DEV__: 'true', __SPLIT__: 'true', __BUILD__: JSON.stringify(stamp), __COUNTS__: 'false', __COUNT_HOSTS__: '[]' },
  loader: { '.glsl': 'text', '.css': 'css', '.woff2': 'file' }, external: ['/fonts/*', 'fonts/*'],
  minify: false, sourcemap: false, plugins: [meshoptWorkerPlugin],
  charset: 'utf8', legalComments: 'none', metafile: true, write: false,
});
const attrs = Object.entries({
  'model-loader': 'src/core/model-loader.js',
  'settings-controls': 'src/ui/settings-controls.js',
}).map(([name, source]) => {
  const output = Object.entries(result.metafile.outputs).find(([, value]) => value.entryPoint?.endsWith(source));
  if (!output) throw new Error('Missing QA recovery chunk: ' + name);
  return 'data-' + name + '="qa/chunks/' + path.basename(output[0]) + '"';
}).join(' ');
const entryPattern = /<script type="module"[^>]*src="azwah\.js[^\"]*"><\/script>/;
if (!entryPattern.test(template)) throw new Error('survival.html no longer contains the expected Azwah entry.');
const html = template
  .replace(/<title>[^<]*<\/title>/, '<title>Azwah deterministic CUA QA — temporary</title>')
  .replace(/href="azwah\.css[^\"]*"/, 'href="qa/azwah.css?v=' + stamp + '"')
  .replace(entryPattern,
    '<!-- TEMPORARY QA ONLY: exclude this page and qa/ from deployment. -->\n' +
    '<script>const qaQuery = new URLSearchParams(location.search); qaQuery.set("test", "1"); history.replaceState(null, "", location.pathname + "?" + qaQuery + location.hash);</script>\n' +
    '<script type="module" src="qa/azwah-cua-harness.js?v=' + stamp + '"></script>\n' +
    '<script type="module" ' + attrs + ' src="qa/azwah.js?v=' + stamp + '"></script>');

// Leave old hashed QA chunks available to a currently open checkpoint review.
// Update the entry page only once every output has been successfully generated.
for (const output of result.outputFiles) {
  fs.mkdirSync(path.dirname(output.path), { recursive: true });
  fs.writeFileSync(output.path, output.contents);
}
fs.writeFileSync(path.join(DIST, 'qa-azwah.html'), html);
console.log('Temporary QA ready: /qa-azwah.html?test=1 (' + stamp + ')');
console.log('Exclude dist/qa/ and dist/qa-azwah.html from deployment; app/public was not changed.');
