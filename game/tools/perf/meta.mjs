// Composition of the production boot bundle by source group (esbuild metafile). Workspace = this file's location or --ws <root>.
//   node tools/perf/meta.mjs [--ws <root>]      (writes a throw-away build to game/.cache/perf/metaout)
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const A = process.argv, wi = A.indexOf('--ws');
const WS = path.resolve(wi >= 0 ? A[wi + 1] : process.env.HS_WS || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..'));
const GAME = path.join(WS, 'game');
const esbuild = await import(pathToFileURL(path.join(GAME, 'node_modules/esbuild/lib/main.js')).href);
const r = await esbuild.build({bundle:true,format:'esm',target:['es2020','safari15'],define:{__DEV__:'false',__BUILD__:'"x"',__SPLIT__:'true'},
 loader:{'.glsl':'text','.css':'css','.woff2':'file'},external:['/fonts/*','fonts/*'],minify:true,splitting:true,chunkNames:'chunks/[name]-[hash]',
 entryPoints:{game:path.join(GAME,'src/main.js')},outdir:path.join(GAME,'.cache/perf/metaout'),metafile:true,write:true,logLevel:'error'});
const outs=r.metafile.outputs;
const agg={};
for(const [f,o] of Object.entries(outs)){ if(!f.endsWith('.js'))continue; const isCh=/chunks\/(ch\d|raid|perfpanel)-/.test(f);
 for(const [inp,v] of Object.entries(o.inputs)){ let k=inp.includes('node_modules/three/examples')?'three/addons':inp.includes('node_modules/three')?'three core':inp.replace(/^.*game\/src\//,'src/').replace(/\/[^/]+$/,'/');
  if(inp.includes('story.ar'))k='src/content/story.ar.js'; if(inp.includes('content/story/'))k='src/content/story/*.ar.js'; if(inp.includes('stars-data'))k='src/world/stars-data.js';
  const key=(isCh?'[lazy] ':'[boot] ')+k; agg[key]=(agg[key]||0)+v.bytesInOutput; } }
console.log(Object.entries(agg).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${(v/1024).toFixed(1).padStart(7)} KiB  ${k}`).join('\n'));
