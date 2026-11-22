// Summarise a CDP sampling heap profile (HeapProfiler.stopSampling) by allocating function + source module of the harness bundle.
//   node heapsum.cjs runs/c0_full.heapprofile [ticks]
const fs = require('fs'); const W = require('./_ws.cjs');
const prof = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); const ticks = +((process.argv[3] && !process.argv[3].startsWith('--')) ? process.argv[3] : 0);
const bundle = fs.readFileSync(W.HARNESS_JS, 'utf8').split('\n');
const marks = []; for (let i = 0; i < bundle.length; i++) { const m = /^\/\/ (\S*?((?:node_modules|src|harness)\/[^\s]+))$/.exec(bundle[i]); if (m) marks.push([i, m[2]]); }
const modOf = line => { let lo = 0, hi = marks.length - 1, r = '?'; while (lo <= hi) { const mid = (lo + hi) >> 1; if (marks[mid][0] <= line) { r = marks[mid][1]; lo = mid + 1; } else hi = mid - 1; } return r; };
const by = {}; let total = 0;
// sampled allocations: self sizes per node (samples list gives individual sampled allocations with nodeId and size)
const nodes = new Map(); const walk = (n, parents) => { nodes.set(n.id, { n, parents }); for (const c of n.children || []) walk(c, [...parents, n]); }; walk(prof.head, []);
const samples = prof.samples || [];
for (const s of samples) {
  const e = nodes.get(s.nodeId); if (!e) continue; total += s.size;
  // attribute to the nearest frame in game code (src/...), else the leaf
  const chain = [e.n, ...e.parents.slice().reverse()];
  const leaf = chain[0].callFrame; let game = null;
  for (const f of chain) { const cf = f.callFrame; if (cf.url && cf.url.includes('harness.js')) { const m = modOf(cf.lineNumber); if (m.startsWith('src/')) { game = (cf.functionName || '(anon)') + ' @' + m + ':' + (cf.lineNumber + 1); break; } } }
  const leafK = (leaf.functionName || '(anon)') + ' @' + (leaf.url && leaf.url.includes('harness.js') ? modOf(leaf.lineNumber).replace(/^node_modules\/three\/build\/three.module.js/, 'three') : (leaf.url || 'native').replace(/^.*\//, ''));
  const k = (game || '(no game frame)') + '  ←  ' + leafK;
  by[k] = (by[k] || 0) + s.size;
}
console.log(`sampled allocation total ${(total / 1048576).toFixed(1)} MB` + (ticks ? ` over ${ticks} ticks = ${(total / ticks / 1024).toFixed(1)} KB/tick (sampling estimate)` : ''));
for (const [k, v] of Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`${(v / total * 100).toFixed(1).padStart(5)}%  ${(v / 1048576).toFixed(2)} MB  ${k}`);
