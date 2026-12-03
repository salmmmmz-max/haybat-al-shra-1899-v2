#!/usr/bin/env node
/** S2 + S3 on the real development world entry. Build --dev first. From game/:
 * node tools/check_guest.cjs [--runs 3] [--json file] [--opening-only]
 * node tools/check_guest.cjs --selftest  (a silent lost reward write must fail reward-trail)
 * node tools/check_guest.cjs --broken lost-reward  (intentionally exits non-zero)
 * Test logic is in guest-driver.js; a WebKit host can inject it without Playwright.
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const args = process.argv.slice(2);
const param = (key, otherwise) => args.includes(key) ? args[args.indexOf(key)+1] : otherwise;
const root = path.resolve(__dirname, '..');
const script = path.join(__dirname,'guest-driver.js');
const broken = args.includes('--selftest') ? 'lost-reward' : param('--broken',null);
const runs = broken ? 1 : Number(param('--runs','3'));
if (!Number.isInteger(runs) || runs<1 || runs>20 || (broken && broken!=='lost-reward')) {
  console.error('Expected --runs 1..20 or --broken lost-reward.'); process.exit(2);
}
function summary(result) {
  const m=result.memo;
  return {status:result.status, failure:result.failure, state:result.state, seconds:m?.openingSeconds,
    beats:m?.steps, checks:m?.checks, attempts:m?.results };
}
async function run(browser, origin, index) {
  const landscape=index%2===0, viewport=landscape?{width:844,height:390}:{width:390,height:844};
  const context=await browser.newContext({viewport,deviceScaleFactor:1,isMobile:true,hasTouch:true,locale:'ar-QA'});
  try {
    const page=await context.newPage();
    page.setDefaultTimeout(240000);
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e.message||e)));
    const blank=origin+'/__blank__';
    await context.route(blank,route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html>'}));
    await page.goto(blank);
    await page.evaluate(textScale => localStorage.setItem('hs1899.save.v1',JSON.stringify({v:2,chapter:3,beat:'c3_fire',settings:{quality:'low',textScale},done:false})),landscape ? 1 : 1.3);
    const url=origin+'/world.html?test=1&seed='+(71+index*157);
    const opts={full:index===0 && !broken && !args.includes('--opening-only'),broken,
      sip:index%2?'half':'drink',name:index%4,preset:index%3};
    let memo;
    for (let part=0;part<4;part++) {
      await page.goto(url,{waitUntil:'load'});
      await page.waitForFunction(()=>window.__hs?.G.sys.world);
      await page.addScriptTag({path:script});
      let heartbeat;
      if (args.includes('--trace')) heartbeat=setInterval(async()=>{
        try { console.error('  '+JSON.stringify(await page.evaluate(()=>window.__guestCheckState))); } catch {}
      },10000);
      let outcome;
      try { outcome=await page.evaluate(options=>window.runGuestCheck(options),{...opts,memo}); }
      finally { clearInterval(heartbeat); }
      if (errors.length) return {status:'failed',failure:{id:'browser-errors',detail:errors},memo:outcome.memo};
      if (outcome.status!=='reload') return outcome;
      memo=outcome.memo;
    }
    return {status:'failed',failure:{id:'reload-limit'},memo};
  } finally { await context.close(); }
}

(async () => {
  const {createServer}=await import(pathToFileURL(path.join(root,'tools/serve.mjs')));
  const server=createServer();
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']});
    const results=[];
    for (let i=0;i<runs;i++) {
      const out=await run(browser,origin,i);
      results.push(summary(out));
      process.stderr.write('Run '+(i+1)+' '+out.status+' '+JSON.stringify(out.failure||{opening:out.memo.openingSeconds,stray:out.memo.results}).slice(0,500)+'\n');
      if (out.status!=='done') break;
    }
    const times=results.map(r=>r.seconds).filter(Number.isFinite).sort((a,b)=>a-b);
    const k=Math.floor(times.length/2), median=times.length?(times.length%2?times[k]:(times[k-1]+times[k])/2):null;
    let pass=results.length===runs && results.every(r=>r.status==='done') && median!==null && median<=510;
    if (args.includes('--selftest')) pass=results[0]?.failure?.id==='reward-trail';
    const report={pass,engine:'Chromium',medianSeconds:median,results};
    const json=JSON.stringify(report,null,2);
    const file=param('--json',null);
    if (file) fs.writeFileSync(file,json+'\n');
    else console.log(json);
    process.exitCode=pass?0:1;
  } finally {
    if (browser) await browser.close();
    server.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
