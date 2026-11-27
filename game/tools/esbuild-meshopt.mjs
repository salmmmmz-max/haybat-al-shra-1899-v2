// p4_stable PF-18: bundler-safe MeshoptDecoder.useWorkers. three r170's decoder builds its worker from `decode.toString() +
// workerProcess.toString()` next to a hand-written "var ready = …; self.onmessage = workerProcess;" — esbuild renames those locals
// (dev: `ready` → `ready2` on a name clash; release: every local is minified), so the worker died with "ready2 is not defined" and
// every GLB load hung. This plugin swaps the two toString() calls for string literals of the ORIGINAL function text (read from the
// pinned file at build time), so the worker source no longer depends on what the bundler calls things. Nothing else changes.
import fs from 'fs';

function fnText(src, head) {
  const i = src.indexOf(head);
  if (i < 0) throw new Error(`meshopt plugin: "${head}" not found (three upgraded? re-check the worker source)`);
  let depth = 0;
  for (let j = src.indexOf('{', i); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  throw new Error(`meshopt plugin: unbalanced "${head}"`);
}

export const meshoptWorkerPlugin = {
  name: 'meshopt-worker-source',
  setup(build) {
    build.onLoad({ filter: /meshopt_decoder\.module\.js$/ }, args => {
      const src = fs.readFileSync(args.path, 'utf8'), CALL = 'decode.toString() + workerProcess.toString()';
      if (!src.includes(CALL)) throw new Error('meshopt plugin: worker source call not found (three upgraded? re-check)');
      const text = fnText(src, 'function decode(') + '\n' + fnText(src, 'function workerProcess(');
      return { contents: src.replace(CALL, JSON.stringify(text)), loader: 'js' };
    });
  },
};
