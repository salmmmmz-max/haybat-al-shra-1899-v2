// static-import closure + gzip/brotli sizes per entry (boot = game.js, chapters = lazy chunk + its new static deps)
const fs=require('fs'),path=require('path'),zlib=require('zlib');
const PUB=process.argv[2];
const rd=f=>fs.readFileSync(path.join(PUB,f));
function deps(f){const s=rd(f).toString();const out=new Set();const re=/(?:import|export)\s*(?:[^"';]*?from\s*)?"\.\/(?:chunks\/)?([^"]+)"/g;let m;const dir=path.dirname(f);
 while((m=re.exec(s))){const p=path.normalize(path.join(dir,m[0].includes('./chunks/')?'chunks/'+m[1]:m[1]));out.add(p);}return [...out];}
function closure(f,seen=new Set()){if(seen.has(f))return seen;seen.add(f);for(const d of deps(f))closure(d,seen);return seen;}
const gz=b=>zlib.gzipSync(b,{level:9}).length, br=b=>zlib.brotliCompressSync(b,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:11}}).length;
const sum=(fs_)=>fs_.reduce((a,f)=>{const b=rd(f);a.raw+=b.length;a.gz+=gz(b);a.br+=br(b);return a;},{raw:0,gz:0,br:0});
const boot=closure('game.js');
const kb=x=>(x/1024).toFixed(1);
const b=sum([...boot]);console.log('BOOT files',[...boot].join(' '));console.log(`BOOT raw ${kb(b.raw)} KiB gzip9 ${kb(b.gz)} KiB brotli11 ${kb(b.br)} KiB`);
const css=rd('game.css');console.log(`game.css raw ${kb(css.length)} gzip ${kb(gz(css))} br ${kb(br(css))}`);
// dynamic imports in game.js
const dyn=[];for(const f of boot){for(const m of rd(f).toString().matchAll(/import\("\.\/([^"]+)"\)/g)){dyn.push(path.normalize(path.join(path.dirname(f),m[1])));}}
for(const d of dyn){const c=[...closure(d)].filter(f=>!boot.has(f));const s=sum(c);console.log(`${d}: +${c.length} files raw ${kb(s.raw)} gzip ${kb(s.gz)} br ${kb(s.br)}  [${c.join(' ')}]`);}
