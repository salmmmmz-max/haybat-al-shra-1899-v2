#!/usr/bin/env node
/** Touch the actual world board at phone sizes. No isolated DOM copy of the view. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const GAME = path.resolve(__dirname, '..');
const OUT = path.resolve(GAME, '../docs/reviews/camp-expansion-20261204');
const arg = process.argv.indexOf('--broken');
const broken = arg >= 0 ? process.argv[arg + 1] : null;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { createServer } = await import('./serve.mjs');
  const server = createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const { freshWorld, seal } = await import('../src/systems/worldsave.js');
  const { refreshTasks } = await import('../src/systems/world-progress.js');
  const results = [];
  let browser;
  try {
    browser = await chromium.launch();
    for (const viewport of [{ width: 844, height: 390 }, { width: 568, height: 320 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true });
      try {
        const page = await context.newPage(), errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.setDefaultTimeout(180000);
        const save = freshWorld();
        save.character = { name: 'راكان', preset: 0 };
        save.profile.settings = { textScale: 1.3, quality: 'low' };
        Object.assign(save.progress, { day: 1, phase: 'morning', stage: 'free', skills: { firasa: 1, combat: 1, riding: 1 } });
        refreshTasks(save.progress);
        const blank = base + '/__ui_blank';
        await context.route(blank, r => r.fulfill({status:200,contentType:'text/html',body:'<!doctype html>'}));
        await page.goto(blank);
        const story = '{"v":2,"chapter":3,"beat":"c3_fire","flags":{"ration":"elder"}}';
        await page.evaluate(({saved,story}) => {
          localStorage.setItem('hs1899.save.v1',story);
          localStorage.setItem('hs1899.world.v1',saved); localStorage.setItem('hs1899.world.v1.b',saved);
        },{saved:seal(save),story});
        await page.goto(base + '/world.html?test=1&q=low');
        await page.waitForFunction(() => window.__hs?.G.sys.world && __hs.G.state.beat === 'w_free');
        await page.evaluate(async () => { await __hs.step(240); await document.fonts.ready; });
        await page.getByRole('button',{name:'يومي في المضرب',exact:true}).tap();
        const board = page.locator('[data-id="w-progress"]');
        await board.waitFor({state:'visible'});
        if (broken === 'missing-activity') await page.locator('section.w-activity[data-activity="stars"]').evaluate(el=>el.remove());
        if (broken === 'blocked-tabs') await page.getByRole('tab',{name:'ليالي الضيافة',exact:true}).evaluate(el=>el.disabled=true);
        assert.equal(await page.getByRole('tab',{name:'ليالي الضيافة',exact:true}).isDisabled(),false,'story tab must be reachable');
        const activities = await board.locator('section.w-activity').evaluateAll(rows=>rows.map(r=>r.dataset.activity));
        assert.deepEqual(activities,['stray','ride','guard','shoot','race','stars']);
        const tabs = await board.getByRole('tab').evaluateAll(rows=>rows.map(el=>({h:el.offsetHeight,w:el.offsetWidth,overflow:el.scrollWidth>el.clientWidth+1})));
        assert.ok(tabs.every(r=>r.h>=44&&r.w>=44&&!r.overflow),'tab text/touch fit '+JSON.stringify(tabs));
        const reached = [];
        for (const id of ['shoot','race','stars']) {
          const b=board.locator('section.w-activity[data-activity="'+id+'"] button[data-tier="1"]').first();
          await b.scrollIntoViewIfNeeded();
          const hit=await b.evaluate(el=>{const r=el.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return h===el||el.contains(h);});
          assert.ok(hit,'new activity button is covered: '+id);
          reached.push(id);
        }
        await page.getByRole('tab',{name:'ليالي الضيافة',exact:true}).tap();
        assert.equal(await page.locator('#w-page-story').isVisible(),true);
        assert.match(await page.locator('#w-page-story').innerText(),/الليلة ١/);
        assert.equal(await page.locator('#w-page-activities').isVisible(),false);
        await page.getByRole('tab',{name:'إنجازاتي',exact:true}).tap();
        assert.equal(await page.locator('#w-page-progress').isVisible(),true);
        assert.equal(await page.locator('#w-page-progress [role="progressbar"]').count(),3);
        await page.getByRole('tab',{name:'الأنشطة',exact:true}).tap();
        await board.locator('.body').evaluate(el=>{el.scrollTop=0;});
        if (viewport.width !== 390 && !broken) await page.screenshot({path:path.join(OUT,'board-after-'+viewport.width+'.png')});
        const overflow=await board.locator('.body').evaluate(el=>el.scrollWidth>el.clientWidth+1);
        assert.equal(overflow,false,'horizontal overflow');
        await page.getByRole('button',{name:'رجوع للمضرب',exact:true}).tap();
        assert.equal(await board.count(),0);
        assert.equal(await page.evaluate(()=>__hs.G.input.locked),false);
        const beforeSpar = await page.evaluate(() => {
          __hs.G.state.autoPlay = false;
          __hs.G.state.fastText = false;
          return __hs.G.sys.world.progress;
        });
        await page.getByRole('button',{name:'يومي في المضرب',exact:true}).tap();
        await board.getByRole('button',{name:'العب خط الرمل',exact:true}).tap();
        const opened = await page.evaluate(() => __hs.until(G => G.state.beat === 'w_sand_line'
          && document.querySelector('.choices:not(.hidden) button:not(.lock)'), 1800));
        assert.notEqual(opened,-1,'camp board offers the friendly match');
        await page.getByRole('button',{name:'انهِ المناوشة',exact:true}).tap();
        assert.notEqual(await page.evaluate(()=>__hs.until(G=>G.state.beat==='w_free',300)),-1,'return to camp');
        assert.deepEqual(await page.evaluate(()=>__hs.G.sys.world.progress),beforeSpar,'declining preserves camp progress');
        reached.push('sand-line');
        assert.equal(await page.evaluate(()=>localStorage.getItem('hs1899.save.v1')),story);
        assert.deepEqual(errors,[]);
        results.push({viewport,textScale:1.3,activities,reached,tabs,overflow,errors,pass:true});
        console.log('PASS board '+viewport.width+'×'+viewport.height);
      } finally { await context.close(); }
      if (broken) break;
    }
    if (!broken) fs.writeFileSync(path.join(OUT,'ui.json'),JSON.stringify({renderer:'Chromium/SwiftShader; touch emulation; not a physical phone',results},null,2)+'\n');
  } finally { if(browser) await browser.close(); server.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
