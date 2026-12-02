#!/usr/bin/env node
// Local only. Builds into a temporary directory; every HTTP request is answered by Playwright.
// --story also drives a complete journey and compares its events with SQLite (GDD-P0 T33).
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright');

const game = path.resolve(__dirname, '..');
const project = path.dirname(game);
const host = 'play.example.test';
const origin = 'https://' + host;
const fullStory = process.argv.includes('--story');
const contentTypes = {
  '.js':'text/javascript', '.html':'text/html', '.css':'text/css', '.json':'application/json',
  '.woff2':'font/woff2', '.jpg':'image/jpeg', '.png':'image/png', '.mp3':'audio/mpeg', '.wasm':'application/wasm',
};

async function buildFixture(temp) {
  const dir = path.join(temp, 'game'), pub = path.join(temp, 'app/public'), source = path.join(project,'app/public');
  await fs.mkdir(dir, {recursive:true}); await fs.mkdir(pub, {recursive:true});
  await fs.symlink(path.join(game,'node_modules'),path.join(dir,'node_modules'),'dir');
  if (fullStory || process.argv.includes('--frames')) await require('./telemetry-story.cjs').prepare(game,dir);
  else await fs.symlink(path.join(game,'src'),path.join(dir,'src'),'dir');
  await fs.cp(path.join(game,'tools'), path.join(dir,'tools'), {recursive:true});
  await fs.copyFile(path.join(game,'package.json'),path.join(dir,'package.json'));
  await fs.symlink(path.join(source,'assets'),path.join(pub,'assets'),'dir');
  for (const name of ['index.html','world.html','THIRD_PARTY_NOTICES.txt','cover.jpg','favicon.png']) {
    await fs.copyFile(path.join(source,name),path.join(pub,name));
  }
  const config = {enabled:true,hosts:[host],r:1,sample:1,pfs:1,consent:'optout'};
  await fs.writeFile(path.join(pub,'tm.json'),JSON.stringify(config));
  await fs.writeFile(path.join(pub,'privacy.html'),'<!doctype html><title>Offline test fixture</title>');
  execFileSync(process.execPath,[path.join(dir,'tools/build.mjs')],{cwd:dir,stdio:'pipe'});
  return pub;
}

async function check(pub) {
  const worker = (await import(path.join(project,'worker/index.js'))).default;
  const sql = new DatabaseSync(':memory:');
  sql.exec(await fs.readFile(path.join(project,'worker/migrations/0001_init.sql'),'utf8'));
  const env = {
    RL: { limit: () => ({success:true}) },
    DB: {
      prepare: q => ({ bind: (...args) => ({ run: () => sql.prepare(q).run(...args) }) }),
      batch: statements => { for (const s of statements) s.run(); },
    },
  };
  const browser = await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const packets = [], errors = [], foreign = [];
  async function enter({ sendClock = false } = {}) {
    const ctx = await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,hasTouch:true,isMobile:true});
    if (sendClock) await ctx.addInitScript(() => {
      const now = Date.now;
      let offset = 0;
      Date.now = () => now() + offset;
      window.tickSendClock = () => { offset += 31000; };
    });
    await ctx.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
      if (url.origin !== origin) { foreign.push(url.origin); return route.abort(); }
      if (url.pathname === '/api/t') {
        const response = await worker.fetch(new Request(req.url(), {method:req.method(),headers:req.headers(),body:req.postData()}), env);
        packets.push({status:response.status, body:req.postDataJSON()});
        return route.fulfill({status:response.status,body:''});
      }
      const f = path.join(pub,url.pathname === '/' ? 'index.html' : url.pathname);
      try { return await route.fulfill({contentType:contentTypes[path.extname(f)] || 'application/octet-stream',body:await fs.readFile(f)}); }
      catch { return route.fulfill({status:404,body:''}); }
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.locator('.menu.on[data-id=privacyNotice]').waitFor({timeout:90000});
    return { ctx, page };
  }
  try {
    if (fullStory || process.argv.includes('--frames')) {
      if (fullStory) {
        const story = await enter({ sendClock: true });
        try {
          const report = await require('./telemetry-story.cjs').run(story.page,packets,sql);
          assert.deepEqual(errors,[]); assert.deepEqual(foreign,[]);
          console.log(JSON.stringify(report));
        } finally { await story.ctx.close(); }
      }
      if (process.argv.includes('--frames')) await require('./telemetry-frames.cjs')({ enter, sql, packets });
      return;
    }
    const stop = await enter();
    assert.equal(packets.length,0);
    await stop.page.getByRole('button',{name:'أوقف القياس',exact:true}).click();
    await stop.page.getByRole('button',{name:'ابدأ الرحلة',exact:true}).click();
    await stop.page.waitForFunction(() => !!JSON.parse(localStorage.getItem('hs1899.save.v1'))?.beat, null, {timeout:90000});
    assert.equal(await stop.page.evaluate(() => localStorage.getItem('hs1899.tm.v1.s')),null);
    assert.equal(packets.length,0);
    await stop.ctx.close();
    const play = await enter();
    await play.page.getByRole('button',{name:'حسنًا',exact:true}).click();
    await play.page.getByRole('button',{name:'ابدأ الرحلة',exact:true}).click();
    await play.page.waitForFunction(() => JSON.parse(localStorage.getItem('hs1899.tm.v1.s'))?.firsts?.['bs:6:0'] === 1,null,{timeout:90000});
    await play.page.evaluate(() => {
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await play.page.waitForFunction(() => JSON.parse(localStorage.getItem('hs1899.tm.v1.s'))?.queue?.length === 0);
    assert.equal(packets[0].status,204);
    assert.equal(packets[0].body.k.st1,1);
    assert.equal(packets[0].body.k['bs:6:0'],1);
    assert.equal(sql.prepare("SELECT n FROM c WHERE k='st1'").get().n,1);
    assert.deepEqual(errors,[]); assert.deepEqual(foreign,[]);
    console.log('PASS  notice before sending; opt-out; story start and first beat; visibilitychange → Worker → SQLite');
  } finally { await browser.close(); sql.close(); }
}
(async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),'haybat-counts-'));
  try { await check(await buildFixture(temp)); }
  finally { await fs.rm(temp,{recursive:true,force:true}); }
})().catch(e => { console.error(e); process.exitCode=1; });
