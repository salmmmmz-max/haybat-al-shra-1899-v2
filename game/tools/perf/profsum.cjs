// Summarise a V8 CPU profile (CDP Profiler) of the dev harness bundle by source module (esbuild "// path" comments) and function.
//   node profsum.cjs runs/r_wave3.cpuprofile [harness.js; default: tools/perf/_ws.cjs HARNESS_JS]
const fs = require('fs'); const W = require('./_ws.cjs');
const prof = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const bundle = fs.readFileSync((process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : W.HARNESS_JS), 'utf8').split('\n');
const marks = []; for (let i = 0; i < bundle.length; i++) { const m = /^\/\/ (\S*?((?:node_modules|src|harness)\/[^\s]+))$/.exec(bundle[i]); if (m) marks.push([i, m[2]]); }
const modOf = line => { let lo = 0, hi = marks.length - 1, r = '?'; while (lo <= hi) { const mid = (lo + hi) >> 1; if (marks[mid][0] <= line) { r = marks[mid][1]; lo = mid + 1; } else hi = mid - 1; } return r; };
const byId = new Map(prof.nodes.map(n => [n.id, n]));
const dt = prof.timeDeltas; const cnt = new Map();
for (let i = 0; i < prof.samples.length; i++) cnt.set(prof.samples[i], (cnt.get(prof.samples[i]) || 0) + (dt[i] || 0));
const total = [...cnt.values()].reduce((a, b) => a + b, 0);
const selfBy = {}, fnBy = {}; let idle = 0, gc = 0, prog = 0;
for (const [id, us] of cnt) {
  const n = byId.get(id), cf = n.callFrame; const name = cf.functionName || '(anon)';
  if (name === '(idle)') { idle += us; continue; } if (name === '(garbage collector)') { gc += us; continue; } if (name === '(program)') { prog += us; continue; }
  let mod = cf.url && cf.url.includes('harness.js') ? modOf(cf.lineNumber) : (cf.url ? cf.url.replace(/^.*\//, '') : '(native)');
  mod = mod.replace(/^node_modules\/three\/build\/three.module.js/, 'three/core').replace(/^node_modules\/three\/examples\/jsm\//, 'three-addons/');
  selfBy[mod] = (selfBy[mod] || 0) + us; const fk = name + ' @' + mod; fnBy[fk] = (fnBy[fk] || 0) + us;
}
const busy = total - idle;
console.log(`total ${(total / 1000).toFixed(0)} ms, idle ${(idle / 1000).toFixed(0)} ms, busy ${(busy / 1000).toFixed(0)} ms, gc ${(gc / busy * 100).toFixed(1)}%, (program) ${(prog / busy * 100).toFixed(1)}%`);
const group = k => k.startsWith('three/') ? 'three.js' : k.startsWith('three-addons') ? 'three addons' : k.split('/').slice(0, 2).join('/');
const g = {}; for (const [k, v] of Object.entries(selfBy)) g[group(k)] = (g[group(k)] || 0) + v;
console.log('\nself time by group (% of busy):'); for (const [k, v] of Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 18)) console.log(`${(v / busy * 100).toFixed(1).padStart(6)}%  ${k}`);
console.log('\nself time by module:'); for (const [k, v] of Object.entries(selfBy).sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(`${(v / busy * 100).toFixed(1).padStart(6)}%  ${k}`);
console.log('\ntop functions:'); for (const [k, v] of Object.entries(fnBy).sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`${(v / busy * 100).toFixed(1).padStart(6)}%  ${k}`);
