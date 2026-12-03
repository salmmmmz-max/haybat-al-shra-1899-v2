// Bake the back of the guest's shemagh on his three existing colourways.
// node game/tools/guest-back-weave.mjs <source-atlases> <output-directory>
// Use the unpainted guest atlases from c7fa2ff as source. Units and contour
// follow the shemagh folds in guest-tailoring.mjs. No new runtime texture.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const [input, output] = process.argv.slice(2);
if (!input || !output || path.resolve(input) === path.resolve(output))
  throw new Error('Provide distinct source and output directories.');
const size = 1024;
const smooth = (a, b, value) => {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const model = fileURLToPath(new URL('../../app/public/assets/models/jaber.glb', import.meta.url));
const mesh = (await io.read(model)).getRoot().listMeshes()[0].listPrimitives()[0];
const pos = mesh.getAttribute('POSITION'), tex = mesh.getAttribute('TEXCOORD_0');
const indices = mesh.getIndices().getArray();
const alpha = new Float32Array(size * size), yarn = alpha.slice(), shade = alpha.slice();
const positions = [[],[],[]], uvs = [[],[],[]];

// Project in bind space so cloth on either side of a UV seam keeps its weave.
for (let tri = 0; tri < indices.length; tri += 3) {
  for (let i = 0; i < 3; i++) {
    const v = indices[tri + i];
    pos.getElement(v, positions[i]);
    tex.getElement(v, uvs[i]);
  }
  if (positions.every(v => v[1] < .29) || positions.every(v => v[1] > .748) ||
      positions.every(v => v[2] > -.035)) continue;
  const [a,b,c] = uvs.map(([u,v]) => [u * size - .5, v * size - .5]);
  const det = (b[1]-c[1])*(a[0]-c[0]) + (c[0]-b[0])*(a[1]-c[1]);
  if (Math.abs(det) < 1e-8) continue;
  const x0 = Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0])));
  const x1 = Math.min(size-1,Math.floor(Math.max(a[0],b[0],c[0])));
  const y0 = Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1])));
  const y1 = Math.min(size-1,Math.floor(Math.max(a[1],b[1],c[1])));
  for (let j=y0; j<=y1; j++) for (let i=x0; i<=x1; i++) {
    const s=((b[1]-c[1])*(i-c[0])+(c[0]-b[0])*(j-c[1]))/det;
    const t=((c[1]-a[1])*(i-c[0])+(a[0]-c[0])*(j-c[1]))/det;
    const r=1-s-t;
    if (s<0 || t<0 || r<0) continue;
    const [x,y,z]=positions[0].map((p,k)=>s*p+t*positions[1][k]+r*positions[2][k]);
    const length = Math.max(0,Math.min(1,(.715-y)/.411));
    const u=x-(.035+.091*length-.04*Math.sin(Math.PI*length));
    const width=.106*(1-.22*length)*(1-smooth(.67,1,length));
    const edge=Math.abs(u)/Math.max(.001,width);
    const mask=smooth(1.02,.94,edge)*smooth(.29,.324,y)*smooth(.748,.699,y)*smooth(-.035,-.096,z);
    if (!mask) continue;
    const v=.722-y+.040*u+.013*Math.sin(17*u);
    const diamond=.25*(1+Math.cos(295*(u+.63*v)))*(1+Math.cos(295*(u-.64*v)));
    const hem=smooth(.72,.79,edge)*(1-smooth(.87,.93,edge));
    const pixel=j*size+i;
    alpha[pixel]=mask;
    yarn[pixel]=.20+.47*smooth(.18,.80,diamond)+.25*hem;
    shade[pixel]=.85+.12*Math.cos(37*u+3*length)+.07*Math.cos(72*u-1.6*length);
  }
}
const flax=[223,202,169];
await fs.mkdir(output,{recursive:true});
for (const [name,ink] of Object.entries({sand:[135,81,57],stone:[105,78,71],samr:[120,69,52]})) {
  const {data,info}=await sharp(path.join(input,name+'.webp')).removeAlpha().raw().toBuffer({resolveWithObject:true});
  if (info.width!==size || info.height!==size || info.channels!==3) throw new Error('Expected 1024px RGB atlas.');
  for (let p=0; p<alpha.length; p++) {
    if (!alpha[p]) continue;
    for (let c=0;c<3;c++) {
      const dyed=(flax[c]*(1-yarn[p])+ink[c]*yarn[p])*shade[p];
      data[3*p+c]=Math.round((1-alpha[p])*data[3*p+c]+alpha[p]*dyed);
    }
  }
  await sharp(data,{raw:{width:size,height:size,channels:3}}).webp({quality:90,effort:6}).toFile(path.join(output,name+'.webp'));
}
