#!/usr/bin/env node
/** Diagnostic side-view capture with actual parry/technique inputs; build --dev --harness first. */
const fs=require('fs');
const path=require('path');
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=require(path.join(require('child_process').execSync('npm root -g').toString().trim(),'playwright')));}
(async()=>{
 const {createServer}=await import('./serve.mjs');
 const server=createServer();await new Promise(r=>server.listen(0,r));
 const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']});
 const ctx=await browser.newContext({viewport:{width:960,height:540},locale:'ar-SA'});
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 const dir=path.resolve(__dirname,'../../docs/reviews/combat-choice-20261204/motion');fs.mkdirSync(dir,{recursive:true});
 try{
 await page.goto(`http://127.0.0.1:${server.address().port}/harness/harness.html?m=combat&pose=1&test=1&q=medium`);await page.waitForFunction('window.__harness && window.__harness.ready',null,{timeout:60000});
 await page.evaluate(()=>{
  const G=__hs.G,C=G.sys.combat,R=G.actors.raiders,pl=G.actors.player;window.M={G,C,R,pl,events:[],samples:[],F:null,tele:null,parry:null,start:null,hit:null};
  M.feed=(press=[],hold=[])=>G.input.feed({move:{x:0,y:0},press,hold});
  M.step=async()=>{G.loop.render=false;G.loop.tick(1/60);for(let j=0;j<10;j++)await null;G.loop.render=true;};
  for(const name of ['combat:telegraph','combat:parry','combat:technique','combat:hit','combat:bump'])G.events.on(name,e=>{
    const row={name,t:C.clock,real:G.time.now,kind:e.kind,phase:e.phase,guarded:e.guarded,foe:e.foe?.id};if(name==='combat:technique'&&e.phase==='hit')row.contact=M.geometry();M.events.push(row);
    if(name==='combat:telegraph')M.tele={...row,in:e.in};if(name==='combat:parry')M.parry=row;if(name==='combat:technique'&&e.phase==='start')M.start=row;if(name==='combat:technique'&&e.phase!=='start')M.hit=row;
  });
  M.geometry=()=>{
    const a=pl.actor,f=M.F.actor,v=a.pos.clone();a.root.updateMatrixWorld(true);f.root.updateMatrixWorld(true);
    const hs=pl.itemObject.localToWorld(v.set(0,.15,0)).clone(),he=pl.itemObject.localToWorld(v.set(0,.93,0)).clone(),fs=M.F.wObj.localToWorld(v.set(0,.16,0)).clone(),fe=M.F.tip(v).clone();
    let gap=100;for(let i=0;i<=80;i++)for(let j=0;j<=80;j++){const h=hs.clone().lerp(he,i/80),ff=fs.clone().lerp(fe,j/80);gap=Math.min(gap,h.distanceTo(ff));}
    const hand=a.root.getObjectByName('LeftHand').getWorldPosition(v).clone();let meshGap=100;
    f.root.traverseVisible(o=>{if(!o.isSkinnedMesh||!o.visible)return;const p=o.geometry.attributes.position;for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i);o.applyBoneTransform(i,v);v.applyMatrix4(o.matrixWorld);meshGap=Math.min(meshGap,v.distanceTo(hand));}});
    const palms=[];a.root.traverseVisible(o=>{if(!o.isSkinnedMesh)return;const bone=o.skeleton.bones.findIndex(b=>b.name==='LeftHand');if(bone<0)return;const p=o.geometry.attributes.position,si=o.geometry.attributes.skinIndex,sw=o.geometry.attributes.skinWeight;for(let i=0;i<p.count;i++){let weight=0;for(let k=0;k<4;k++)if(si.getComponent(i,k)===bone)weight+=sw.getComponent(i,k);if(weight<.5)continue;v.fromBufferAttribute(p,i);o.applyBoneTransform(i,v);v.applyMatrix4(o.matrixWorld);if(v.distanceTo(hand)<.19)palms.push(v.clone());}});
    let palmGap=100,palmPoint=null,bodyPoint=null;f.root.traverseVisible(o=>{if(!o.isSkinnedMesh)return;const p=o.geometry.attributes.position;for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i);o.applyBoneTransform(i,v);v.applyMatrix4(o.matrixWorld);if(v.distanceTo(hand)>.45)continue;for(const palm of palms){const d=v.distanceTo(palm);if(d<palmGap){palmGap=d;palmPoint=palm.toArray();bodyPoint=v.toArray();}}}});
    return {dist:a.pos.distanceTo(f.pos),clipTime:a.clipTime,bladeGap:gap,leftHandMeshGap:meshGap,palmGap,palmPoint,bodyPoint,palmVertices:palms.length};
  };
  M.snap=(label)=>{
    const a=pl.actor,f=M.F.actor,v=a.pos.clone(),b=n=>{const o=a.root.getObjectByName(n);return o?o.getWorldPosition(v).toArray():null;};
    a.root.updateMatrixWorld(true);f.root.updateMatrixWorld(true);
    const row={label,t:C.clock,real:G.time.now,state:C.player.state,clip:a.clip,clipTime:a.clipTime,player:a.pos.toArray(),foe:f.pos.toArray(),foeState:M.F.state,dist:a.pos.distanceTo(f.pos),leftHand:b('LeftHand'),rightHand:b('RightHand'),leftFoot:b('LeftFoot'),rightFoot:b('RightFoot'),hips:b('Hips')};
    if(M.hit?.phase==='hit'&&label.includes('contact')){row.surfaceContact=M.geometry();
      const hand=a.root.getObjectByName('LeftHand').getWorldPosition(v).clone();let min=100,nearest=null;
      f.root.traverseVisible(o=>{if(!o.isSkinnedMesh||!o.visible)return;const p=o.geometry.attributes.position;for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i);o.applyBoneTransform(i,v);v.applyMatrix4(o.matrixWorld);const d=v.distanceTo(hand);if(d<min){min=d;nearest=v.toArray();}}});row.leftHandMeshGap=min;row.closestFoeSurface=nearest;
    }
    const gy=pl.pos.y;G.camera.position.set(4,gy+2.35,3);G.camera.lookAt(0,gy+1,2.7);G.renderer.render(G.scene,G.camera);M.samples.push(row);return row;
  };
  M.fresh=async(kind)=>{
   if(C.active)C.active.end();C.onBeatEnd();R.clear();G.sys.juice.enabled=true;G.sys.juice.reset();G.state.mode='play';G.state.fastText=false;
   pl.setScripted(false);pl.teleport(0,4,Math.PI);pl.equip('sword');G.actors.cam.yaw=Math.PI;G.actors.cam.snap();M.feed();await M.step();
   M.events=[];M.samples=[];M.tele=M.parry=M.start=M.hit=null;
   M.F=R.spawn('motion-'+kind,{model:'raider',weapon:'sword',style:'basic',x:0,z:kind==='shove'?2.1:1.9,yaw:0});
   M.f=C.start({id:'motion-'+kind,foes:[M.F],arena:{cx:0,cz:0,r:14}});M.f.nextAttack=1e9;
   if(kind==='shove'){M.f.attackers.push(M.F);M.F.attack('slash');}
   else M.F.guard(5);
  };
 });
 const result={};
 await page.evaluate(()=>M.fresh('shove'));
 await page.evaluate(async()=>{
   for(let i=0;i<600&&!M.parry;i++){const lead=M.tele?M.tele.t+M.tele.in-M.C.clock:100;M.feed([],lead<.1?['guard']:[]);await M.step();}
   if(!M.parry)throw new Error('No real parry');
 });
 let row=await page.evaluate(()=>M.snap('parry'));console.log(row.label,row.dist);await page.screenshot({path:dir+'/shove-00-parry.png'});
 await page.evaluate(async()=>{for(let i=0;i<300&&!M.start;i++){const press=M.G.time.now-M.parry.real>=.10?['technique']:[];M.feed(press);await M.step();}if(!M.start)throw new Error('No shove start');});
 for(const [label,time] of [['start',0],['windup-100',.10],['windup-200',.20],['contact',.301],['after-150',.451],['after-350',.651]]){
  row=await page.evaluate(async({label,time})=>{for(let i=0;i<600&&M.C.clock-M.start.t<time;i++){M.feed();await M.step();}return M.snap(label);},{label,time});
  console.log('shove',row.label,'clip',row.clipTime,'dist',row.dist,'meshGap',row.leftHandMeshGap);await page.screenshot({path:dir+`/shove-${label}.png`});
 }
 result.shove=await page.evaluate(()=>({events:M.events,samples:M.samples,stats:M.f.stats}));
 await page.evaluate(()=>M.fresh('break'));
 await page.evaluate(async()=>{for(let i=0;i<20;i++){M.feed();await M.step();}});
 row=await page.evaluate(()=>M.snap('guard-before'));await page.screenshot({path:dir+'/break-before.png'});
 await page.evaluate(async()=>{M.feed(['technique']);await M.step();if(!M.start)throw new Error('No break start');});
 for(const [label,time] of [['start',0],['windup-150',.15],['windup-300',.30],['contact',.45],['after-150',.60],['after-350',.80]]){
  row=await page.evaluate(async({label,time})=>{for(let i=0;i<600&&M.C.clock-M.start.t<time;i++){M.feed();await M.step();}return M.snap(label);},{label,time});
  console.log('break',row.label,'clip',row.clipTime,'dist',row.dist,'meshGap',row.leftHandMeshGap);await page.screenshot({path:dir+`/break-${label}.png`});
 }
 result.break=await page.evaluate(()=>({events:M.events,samples:M.samples,stats:M.f.stats}));result.errors=errors;fs.writeFileSync(dir+'/motion.json',JSON.stringify(result,null,2));console.log(JSON.stringify({events:result.shove.events,breakEvents:result.break.events,errors}));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
