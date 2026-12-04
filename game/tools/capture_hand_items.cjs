/** Capture real chapter timelines (fastText off), then inspect the same frames with a close camera.
 * node tools/capture_hand_items.cjs /absolute/game /absolute/output [private-harness-tag]
 * GRIP_CASES=rifle0,rifle5,playerRifle limits capture to affected scenes.
 * The staff phases use actual move/strike input; rifle phases drive the chapter's normal aiming/shot inputs.
 * Torch/jambiya are equipment probes in the loaded raid scene, not complete encounter acceptance.
 * metrics.json retains raw hand vertices, final weapon matrices, palm markers, state and render counters.
 */
const fs=require('fs'),path=require('path');
const {chromium}=require('playwright');
const [game,out,tag='']=process.argv.slice(2);
(async()=>{
 const {createServer}=await import(path.resolve(game,'tools/serve.mjs'));
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 fs.mkdirSync(out,{recursive:true});const report={};
 try{
  for(const [name,ch,beat]of [['staff',1,'c1_ridge'],['rifle0',6,'c0_walk'],['rifle5',5,'c5_walk'],['playerRifle',7,'r_rifle']].filter(([n])=>!process.env.GRIP_CASES||process.env.GRIP_CASES.split(',').includes(n))){
   const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+server.address().port+'/harness'+(tag?'-'+tag:'')+'/harness.html?m=play&test=1&seed=71&q=low');
   await page.waitForFunction(()=>window.__harness?.ready||window.__harness?.error,{timeout:60000});
   await page.evaluate(async({ch,beat})=>{__hs.G.state.fastText=false;__hs.G.state.autoPlay=false;await __hs.chapter(ch,beat);for(let i=0;i<600;i++){await __hs.step(1);if(__hs.G.actors.player.actor?.root&&__hs.G.state.mode!=='loading')return;await new Promise(r=>setTimeout(r,20));}throw Error('Chapter load '+JSON.stringify({state:__hs.state(),errors:__hs.errors}));},{ch,beat});
   report[name]=await page.evaluate(async name=>{
    const {G}=__hs;window.gripShots=[];G.events.on('rifle:fire',e=>gripShots.push({...e,time:G.time.now}));
    const ready=await __hs.until(()=>{
     if(name==='staff')return G.state.mode==='play'&&G.sys.objectives.current?.key==='c1_ridge.obj';
     if(name==='rifle0')return G.actors.npcs.get('rf1')?.actor.clip==='aim'&&G.time.now>7;
     if(name==='rifle5'){__hs.bot.steer({x:0,z:242},.75);return G.actors.npcs.get('rf1')?.actor.clip==='aim'&&G.actors.npcs.get('rf1').actor.clipTime>.3;}
     __hs.bot.tick(1/60);return G.sys.combat.ui.mode==='rifle';
    },2200);
    if(ready<0)throw Error('Not ready '+name+' '+JSON.stringify(__hs.state()));
    if(name==='staff')await __hs.step(4);
    return {state:__hs.state(),errors:__hs.errors,frames:[]};
   },name);
   const phases=name==='staff'?[['rest',0],['move',20],['swing',12]]:name==='rifle5'?[['raise',0],['aim',28],['idle',90]]:name==='playerRifle'?[['raise',0],['aim',45],['fire',-1],['reload',40],['restored',230],['slung',0],['torch',30],['jambiya',20]]:[['aim',0],['hold',30],['hold2',60]];
   for(const [phase,count]of phases){
    const sample=await page.evaluate(async({name,phase,count})=>{
     const {G}=__hs,p=G.actors.player;if(phase==='slung')p.equip('rifle');if(phase==='torch'||phase==='jambiya')p.equip(phase);
     if(name==='staff'){
      if(phase==='move')__hs.input({move:{x:.35,y:.55}});
      if(phase==='swing')__hs.input({move:{x:0,y:0},press:['interact']});
     }
     if(phase==='torch'||phase==='jambiya'){__hs.input({move:{x:0,y:0},hold:[]});await __hs.step(count);count=0;}
     if(name==='playerRifle'||name==='rifle5'){
      if(count<0){await __hs.until(()=>{__hs.bot.tick(1/60);return gripShots.length>0;},300);await __hs.step(4);}
      else for(let i=0;i<count;i++){if(name==='rifle5')__hs.bot.steer({x:0,z:242},.75);else __hs.bot.tick(1/60);G.loop.render=i===count-1;G.loop.tick(1/60);for(let k=0;k<10;k++)await null;}G.loop.render=true;
     }else if(count)await __hs.step(count);
     const a=name.startsWith('rifle')?G.actors.npcs.get('rf1').actor:p.actor;
     const weapon=name.startsWith('rifle')?a.userData.rifle:p.itemObject;
     const grip=a.socket('gripR'),mesh=a.root.getObjectByProperty('isSkinnedMesh',true);
     G.scene.updateMatrixWorld(true);G.renderer.render(G.scene,G.camera);
     const v=p.pos.clone(),point=o=>o.getWorldPosition(v).toArray();
     const right=point(grip),left=point(a.socket('handL'));
     const h=p.item==='jambiya'?.05:name==='playerRifle'&&p.item==='rifle'?.4:0;
     const handle=weapon?grip.worldToLocal(v.set(0,h,name==='playerRifle'&&p.item==='rifle'?.1:0).applyMatrix4(weapon.matrixWorld)).toArray():null;
     const axis=weapon?v.set(0,1,0).transformDirection(weapon.matrixWorld).toArray():null;
     const lg=a.root.getObjectByName('socket:gripL');const leftPalm=lg&&weapon?weapon.worldToLocal(lg.localToWorld(v.fromArray(a.modelId==='jaber'?[.01,.015,.045]:[.053,0,.05]))).toArray():null;const gripAxis=v.set(0,1,0).transformDirection(grip.matrixWorld).toArray();
     const support=weapon?weapon.worldToLocal(a.socket('handL').getWorldPosition(v)).toArray():null;
     const samples=[];const hi=mesh.skeleton.bones.findIndex(b=>b.name==='RightHand');
     for(const id of new Set(mesh.geometry.index.array)){
      if(![0,1,2,3].some(j=>mesh.geometry.attributes.skinIndex.getComponent(id,j)===hi&&mesh.geometry.attributes.skinWeight.getComponent(id,j)>.9))continue;
      mesh.localToWorld(mesh.getVertexPosition(id,v));grip.worldToLocal(v);samples.push(v.toArray());
     }
     return {phase,clip:a.clip,clipTime:a.clipTime,overlay:a.overlayClip,parent:weapon?.parent?.name,item:p.item,state:__hs.state(),right,left,handle,axis,gripAxis,support,leftPalm,hand:samples,weaponMatrix:weapon?.matrixWorld.toArray(),render:{calls:G.renderer.info.render.calls,triangles:G.renderer.info.render.triangles},shots:[...gripShots]};
    },{name,phase,count});
    await page.screenshot({path:path.join(out,name+'-'+phase+'.png')});
    await page.evaluate(name=>{
     const G=__hs.G,a=name.startsWith('rifle')?G.actors.npcs.get('rf1').actor:G.actors.player.actor,w=a.socket('handR'),p=w.getWorldPosition(G.actors.player.pos.clone());
     if(name==='staff'){G.camera.position.set(p.x-.5,p.y+.08,p.z+.55);G.camera.lookAt(p);}else {const obj=name.startsWith('rifle')?a.userData.rifle:G.actors.player.itemObject,d=p.clone().set(0,1,0).transformDirection(obj.matrixWorld);let rx=d.z,rz=-d.x,len=Math.hypot(rx,rz);if(len<.1){rx=Math.cos(a.yaw);rz=-Math.sin(a.yaw);len=1;}G.camera.position.set(p.x+d.x*(name==='playerRifle'?1.0:.32)+rx/len*(name==='playerRifle'?-.65:.48),p.y+.28,p.z+d.z*(name==='playerRifle'?1.0:.32)+rz/len*(name==='playerRifle'?-.65:.48));G.camera.lookAt(p.x+d.x*.12,p.y,p.z+d.z*.12);}G.camera.updateMatrixWorld(true);G.renderer.render(G.scene,G.camera);
    },name);
    await page.screenshot({path:path.join(out,name+'-'+phase+'-hand.png')});
    report[name].frames.push(sample);
   }
   report[name].pageErrors=errors;await page.close();fs.writeFileSync(path.join(out,'metrics.json'),JSON.stringify(report,null,2));
   console.log(name+' '+JSON.stringify(report[name].frames.map(({phase,clip,clipTime,handle,parent,shots})=>({phase,clip,clipTime,handle,parent,shots}))));
  }
 }finally{await browser.close();server.close();fs.writeFileSync(path.join(out,'metrics.json'),JSON.stringify(report,null,2));}
})().catch(e=>{console.error(e);process.exitCode=1;});
