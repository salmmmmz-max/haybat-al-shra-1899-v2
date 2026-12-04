#!/usr/bin/env node
/** Production app-home acceptance: trusted touch, manifest identity and safe update failures.
 * Build the current source first. No __hs API, fake gameplay scene or service worker is used.
 * --only metadata|ui-568|ui-390|updates|missing-chunk|standalone|native selects checks (comma-separated allowed).
 * --dir DIR keeps new screenshots/reports separate from prior evidence; --out FILE overrides the report path.
 * --browser PATH uses an explicitly selected installed Chromium executable. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require('playwright');
const GAME = path.resolve(__dirname, '..');
const PUB = path.resolve(GAME, '../app/public');
const opt = (key, fallback) => { const i = process.argv.indexOf('--' + key); return i < 0 ? fallback : process.argv[i + 1]; };
const OUT = path.resolve(opt('dir', path.resolve(GAME, '../docs/reviews/app-home-20261204')));
const only = opt('only', null);
const outFile = path.resolve(opt('out', path.join(OUT, 'app-acceptance.json')));
const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { createServer } = await import('./serve.mjs');
  const { freshWorld, seal, unseal, COPY_KEYS } = await import('../src/systems/worldsave.js');
  const { refreshTasks } = await import('../src/systems/world-progress.js');
  const { readStory, STORY_KEY } = await import('../src/core/save.js');
  const release = JSON.parse(fs.readFileSync(path.join(PUB, 'app-release.json'), 'utf8'));
  assert.notEqual(release.build, 'dev', 'this acceptance requires a production build');
  const server = createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const results = [];
  const sourceFiles = ['src/ui/menus.js', 'src/ui/app-panel.js', 'src/ui/styles.css', 'tools/build.mjs'];
  const source = Object.fromEntries(sourceFiles.map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(GAME, f))).digest('hex')]));
  let browser;
  const report = () => {
    fs.writeFileSync(outFile, JSON.stringify({ pass: results.length > 0 && results.every(r => r.pass), build: release.build,
      renderer: 'Chromium/SwiftShader; trusted browser touch input; no physical iPhone/Safari installation or OS chrome claim',
      source, cases: results }, null, 2) + '\n');
  };
  const run = async (id, fn) => {
    if (only && !only.split(',').includes(id)) return;
    try { const details = await fn(); results.push({ id, ...details, pass: true }); console.log('PASS ' + id); }
    catch (error) { results.push({ id, pass: false, error: String(error.stack || error) }); console.error('FAIL ' + id + '\n' + error.stack); }
    report();
  };
  async function makePage(viewport, standalone = false, nativeApp = false) {
    const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true, userAgent: ua });
    await context.addInitScript(() => {
      window.__appTrustedTouches = 0;
      document.addEventListener('pointerdown', e => { if (e.isTrusted && e.pointerType === 'touch') window.__appTrustedTouches++; }, true);
    });
    if (standalone) await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }));
    // Only the UI's bridge detection is simulated. This is not a WKWebView/iPhone acceptance test.
    if (nativeApp) await context.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' }; });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(60000);
    const blank = origin + '/__app_accept_blank';
    await context.route(blank, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto(blank);
    const story = readStory({ v: 2, chapter: 3, beat: 'c3_fire', flags: { ration: 'elder' }, unlocked: 4,
      settings: { textScale: 1.3, quality: 'low' } });
    const world = freshWorld(); world.character = { name: 'عوّاد', preset: 2 };
    world.profile.settings = { ...story.settings };
    Object.assign(world.progress, { day: 2, phase: 'morning', stage: 'free' }); refreshTasks(world.progress);
    await page.evaluate(rows => rows.forEach(([k, v]) => localStorage.setItem(k, v)),
      [[STORY_KEY, JSON.stringify(story)], ...COPY_KEYS.map(k => [k, seal(world)])]);
    const menu = id => page.locator('.menu.on[data-id="' + id + '"]:visible');
    const button = (id, name) => menu(id).getByRole('button', { name, exact: true });
    const read = k => page.evaluate(key => localStorage.getItem(key), k);
    const toTitle = async () => {
      const board = menu('w-progress');
      if (await board.isVisible()) await board.getByRole('button', { name: 'رجوع للمضرب', exact: true }).tap();
      await page.getByRole('button', { name: 'استراحة', exact: true }).tap();
      await button('pause', 'القائمة الرئيسية').tap(); await menu('title').waitFor();
    };
    const openApp = async () => {
      await menu('title').waitFor(); await page.locator('#app-entry').tap(); await menu('app').waitFor();
      await page.waitForFunction(() => !document.querySelector('#app-check')?.disabled);
    };
    return { context, page, errors, menu, button, read, toTitle, openApp };
  }
  async function fitControls(locator) {
    const rows = await locator.evaluateAll(items => items.map(el => {
      const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { id: el.id, text: el.textContent, width: el.offsetWidth, height: el.offsetHeight,
        rect: r.toJSON(), visible: r.x >= -1 && r.y >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
        textFits: el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
        reachable: hit === el || el.contains(hit), blockedBy: hit === el || el.contains(hit) ? null : hit?.outerHTML?.slice(0,300) };
    }));
    const good = rows.every(r => r.width >= 44 && r.height >= 44 && r.visible && r.textFits && r.reachable);
    if (!good) {
      const geometry = await locator.evaluateAll(() => ({
        inner: [innerWidth, innerHeight], scroll: [scrollX, scrollY],
        visualViewport: {width:visualViewport.width,height:visualViewport.height,left:visualViewport.offsetLeft,top:visualViewport.offsetTop,scale:visualViewport.scale},
        nodes: ['html','body','#stage','#ui','.menu.on','.menu.on .tt','.menu.on .btns'].map(s => {
          const el=document.querySelector(s);return el&&{selector:s,rect:el.getBoundingClientRect().toJSON(),scroll:[el.scrollLeft,el.scrollTop],scrollSize:[el.scrollWidth,el.scrollHeight],clientSize:[el.clientWidth,el.clientHeight],transform:getComputedStyle(el).transform};
        })
      }));
      fs.writeFileSync(path.join(OUT,'fit-failure-'+geometry.inner[0]+'.json'),JSON.stringify({rows,geometry},null,2)+'\n');
    }
    assert.ok(good, JSON.stringify(rows));
    return rows;
  }
  async function swipeBody(page, body) {
    const before = await body.evaluate(el => el.scrollTop);
    const canScroll = await body.evaluate(el => el.scrollHeight > el.clientHeight + 5);
    if (!canScroll) return { needed: false, before };
    const rect = await body.boundingBox();
    const rotated = await page.locator('#stage').evaluate(el => el.classList.contains('rot'));
    const start = rotated ? { x: rect.x + rect.width * 0.22, y: rect.y + rect.height * 0.5 }
      : { x: rect.x + rect.width * 0.5, y: rect.y + rect.height * 0.8 };
    const end = rotated ? { x: rect.x + rect.width * 0.8, y: start.y }
      : { x: start.x, y: rect.y + rect.height * 0.2 };
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...start, id: 1 }] });
    for (let i = 1; i <= 10; i++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
      x: start.x + (end.x - start.x) * i / 10, y: start.y + (end.y - start.y) * i / 10, id: 1 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await session.detach();
    await page.waitForFunction(({selector, old}) => document.querySelector(selector).scrollTop > old + 5,
      {selector: '.menu.on[data-id="app"] .body', old: before}, {timeout: 3000});
    return { needed: true, before, after: await body.evaluate(el => el.scrollTop), trustedTouch: true };
  }
  async function backToTitle(page, menu) {
    await menu('app').locator('.hdr-back').tap(); await menu('title').waitFor();
    assert.ok(await page.locator('#app-entry').evaluate(el => document.activeElement === el), 'restore focus to app opener');
  }
  try {
    await run('metadata', async () => {
      const entries = [];
      for (const entry of ['/', '/world.html']) {
        const response = await fetch(origin + entry), html = await response.text();
        assert.equal(response.status, 200); assert.match(html, /<link[^>]+rel="manifest"[^>]+crossorigin="use-credentials"/);
        assert.match(html, /apple-mobile-web-app-title/); assert.match(html, /viewport-fit=cover/);
        entries.push({entry, manifest: true, credentials: true});
      }
      const response = await fetch(origin + '/manifest.webmanifest');
      assert.match(response.headers.get('content-type'), /application\/manifest\+json/);
      const manifest = await response.json();
      assert.equal(manifest.id, '/'); assert.equal(manifest.start_url, '/'); assert.equal(manifest.scope, '/');
      assert.equal(manifest.display, 'standalone'); assert.equal(manifest.lang, 'ar'); assert.equal(manifest.dir, 'rtl');
      const icons = [];
      for (const icon of manifest.icons) {
        const url = new URL(icon.src, origin); assert.equal(url.origin, origin);
        const res = await fetch(url); assert.equal(res.status, 200);
        const b = Buffer.from(await res.arrayBuffer());
        const width = b.readUInt32BE(16), height = b.readUInt32BE(20);
        assert.equal(icon.sizes, width + 'x' + height); icons.push({src: icon.src, width, height});
      }
      assert.ok(icons.some(i => i.width === 192)); assert.ok(icons.some(i => i.width === 512));
      assert.ok(release.releases.length > 1 && release.releases.every(r => r.id && r.date && r.title && r.changes?.length));
      const sourceFiles = ['src/main.js', 'src/world-main.js', 'src/ui/app-panel.js'];
      assert.ok(sourceFiles.every(f => !/serviceWorker\.register/.test(fs.readFileSync(path.join(GAME, f), 'utf8'))));
      return { entries, manifest, icons, releaseCount: release.releases.length };
    });
    browser = await chromium.launch({ executablePath: opt('browser', undefined), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    for (const viewport of [{width: 568, height: 320}, {width: 390, height: 844}]) {
      await run('ui-' + viewport.width, async () => {
        const {context, page, errors, menu, button, read, toTitle, openApp} = await makePage(viewport);
        try {
          const rows = [], storyBefore = await read(STORY_KEY), worldBefore = await read(COPY_KEYS[0]);
          for (const entry of ['story', 'world', 'trial']) {
            await page.goto(origin + (entry === 'story' ? '/?q=low' : '/world.html?q=low' + (entry === 'trial' ? '&try=camp' : '')));
            if (entry !== 'story') { await page.getByRole('button', {name: entry === 'trial' ? 'رجوع للمضرب' : 'يومي في المضرب', exact: true}).waitFor(); await toTitle(); }
            await menu('title').waitFor(); await page.evaluate(() => document.fonts.ready);
            await page.screenshot({path: path.join(OUT, 'after-' + entry + '-title-' + viewport.width + '.png')});
            const titleFit = await fitControls(menu('title').locator('button'));
            await openApp();
            assert.match(await page.locator('#app-update-status').innerText(), /آخر|الحالية|محدّث|نفس/);
            assert.equal(await page.locator('#app-update').isVisible(), false);
            const tabs = await fitControls(menu('app').locator('[id^="app-tab-"]'));
            assert.equal(await menu('app').locator('.body').evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
            const changeScroll = await swipeBody(page, menu('app').locator('.body'));
            await page.locator('#app-tab-install').tap();
            assert.match(await menu('app').innerText(), /Safari|سفاري/); assert.match(await menu('app').innerText(), /الشاشة الرئيسية/);
            assert.match(await menu('app').innerText(), /تطبيق ويب/);
            const installScroll = await swipeBody(page, menu('app').locator('.body'));
            await page.locator('#app-tab-save').tap(); assert.match(await menu('app').innerText(), /رمز الحفظ/);
            assert.match(await menu('app').innerText(), /رحلة ضاري|القصة/); assert.match(await menu('app').innerText(), /العالم/);
            await page.locator('#app-tab-changes').tap();
            await page.screenshot({path: path.join(OUT, 'after-' + entry + '-changes-' + viewport.width + '.png')});
            await backToTitle(page, menu);
            const uiScroll = await page.locator('#ui').evaluate(el => [el.scrollLeft, el.scrollTop]);
            assert.ok(uiScroll.every(value => value === 0), 'menu navigation must not scroll the whole game UI: ' + uiScroll);
            assert.equal(await read(STORY_KEY), storyBefore, 'viewing app info must leave story save intact');
            if (entry === 'story' || entry === 'trial') assert.equal(unseal(await read(COPY_KEYS[0])).character.name, unseal(worldBefore).character.name);
            const trustedTouches = await page.evaluate(() => window.__appTrustedTouches);
            assert.ok(trustedTouches >= 5, 'real browser touch events reached the game UI: ' + trustedTouches);
            rows.push({ entry, titleFit, tabs, changeScroll, installScroll, trustedTouches, uiScroll, focusRestored: true, sameOrigin: new URL(page.url()).origin === origin });
          }
          assert.deepEqual(errors, []);
          const serviceWorkers = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
          assert.equal(serviceWorkers, 0);
          return {viewport, textScale: 1.3, entries: rows, serviceWorkers, errors};
        } finally { await context.close(); }
      });
    }
    await run('updates', async () => {
      const {context, page, errors, menu, read, toTitle, openApp} = await makePage({width:568,height:320});
      try {
        let mode = 'current', calls = 0;
        await context.route(origin + '/app-release.json*', async route => {
          calls++;
          if (mode === 'network') return route.abort('internetdisconnected');
          if (mode === 'html') return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><h1>Sign in</h1>'});
          if (mode === 'unauthorized') return route.fulfill({status:401,contentType:'application/json',body:'{"error":"sign_in"}'});
          if (mode === 'timeout') { await new Promise(r => setTimeout(r, 15000)); try { await route.abort(); } catch {} return; }
          return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(mode === 'new' ? {...release,build:'0.0.0-acceptance-next'} : release)});
        });
        await page.goto(origin + '/?q=low'); await openApp();
        const checked = [];
        for (const failure of ['network', 'html', 'unauthorized', 'timeout']) {
          mode = failure; await page.locator('#app-check').tap();
          await page.waitForFunction(() => !document.querySelector('#app-check')?.disabled, null, {timeout:18000});
          const text = await page.locator('#app-update-status').innerText();
          assert.match(text, /تعذّر|ما قدرنا|تأكد|الاتصال/);
          assert.equal(await page.locator('#app-update').innerText(), 'أعد فتح اللعبة');
          assert.ok(await page.locator('#app-update').isVisible(), 'expired authentication keeps a safe document-reload path');
          mode = 'new'; await page.locator('#app-check').tap();
          await page.waitForFunction(() => !document.querySelector('#app-check')?.disabled);
          assert.equal(await page.locator('#app-update').innerText(), 'حمّل التحديث', 'a recovered version check restores the update label');
          assert.ok(await page.locator('#app-update').isVisible());
          mode = 'current'; await page.locator('#app-check').tap();
          await page.waitForFunction(() => !document.querySelector('#app-check')?.disabled);
          assert.match(await page.locator('#app-update-status').innerText(), /آخر|الحالية|محدّث|نفس/);
          checked.push({failure, truthfulFailure: true, safeReopenOffered: true, retryNewVersionLabelRestored: true, retryRecovered: true});
        }
        const saves = [];
        for (const entry of ['story','world']) {
          if (entry === 'world') {
            await backToTitle(page, menu); await page.goto(origin + '/world.html?q=low');
            await page.getByRole('button',{name:'يومي في المضرب',exact:true}).waitFor(); await toTitle(); await openApp();
          }
          mode = 'new'; await page.locator('#app-check').tap(); await page.locator('#app-update').waitFor({state:'visible'});
          const key = entry === 'story' ? STORY_KEY : COPY_KEYS[0];
          const before = await read(key), beforeURL = page.url();
          await page.evaluate(prefix => {
            window.__appRealStorageSet = Storage.prototype.setItem;
            Storage.prototype.setItem = function(key,value) {
              if (key.startsWith(prefix)) throw new DOMException('app acceptance','QuotaExceededError');
              return window.__appRealStorageSet.call(this,key,value);
            };
          }, entry === 'story' ? STORY_KEY : 'hs1899.world.');
          let navigation = 0; const navigated = f => { if (f === page.mainFrame()) navigation++; }; page.on('framenavigated', navigated);
          await page.locator('#app-update').tap(); await page.locator('#app-update-error').waitFor({state:'visible'});
          assert.match(await page.locator('#app-update-error').innerText(), /حفظ/);
          assert.equal(page.url(), beforeURL); assert.equal(navigation,0); assert.equal(await read(key), before);
          await page.locator('#app-update-error').scrollIntoViewIfNeeded();
          await page.screenshot({path:path.join(OUT,'update-save-blocked-'+entry+'.png')});
          await page.evaluate(() => { Storage.prototype.setItem=window.__appRealStorageSet; delete window.__appRealStorageSet; });
          const loaded = page.waitForEvent('framenavigated', f => f === page.mainFrame());
          await page.locator('#app-update').tap(); await loaded;
          if (entry === 'story') await menu('title').waitFor();
          else await page.getByRole('button',{name:'يومي في المضرب',exact:true}).waitFor();
          assert.equal(page.url(),beforeURL); assert.ok(navigation >= 1);
          const saved = await read(key); assert.ok(saved);
          if (entry === 'story') assert.equal(JSON.parse(saved).beat,'c3_fire'); else assert.equal(unseal(saved).progress.day,2);
          page.off('framenavigated',navigated); saves.push({entry,blockedFailure:true,retryReloaded:true,progressRetained:true});
          if (entry === 'story') { mode='current'; await openApp(); }
        }
        assert.deepEqual(errors, []); return { failures:checked,saves,releaseFetches:calls,errors };
      } finally { await context.close(); }
    });
    await run('missing-chunk', async () => {
      const {context,page,errors,menu,read,toTitle}=await makePage({width:568,height:320});
      try {
        let failedChunks=0;
        await context.route('**/chunks/app-panel-*.js',route=>{failedChunks++;return route.fulfill({status:404,contentType:'text/plain',body:'old deployment chunk removed'});});
        const cases=[];
        for(const entry of ['story','world']) {
          await page.goto(origin+(entry==='story'?'/?q=low':'/world.html?q=low'));
          if(entry==='world'){await page.getByRole('button',{name:'يومي في المضرب',exact:true}).waitFor();await toTitle();}
          await menu('title').waitFor();await page.locator('#app-entry').tap();
          await page.locator('#app-reload-fallback').waitFor();
          await backToTitle(page,menu);await page.locator('#app-entry').tap();await page.locator('#app-reload-fallback').waitFor();
          assert.equal(await menu('app').locator('[id^="app-tab-"]').count(),0,'failure UI must not depend on missing chunk');
          const controls=await fitControls(menu('app').locator('button'));
          const key=entry==='story'?STORY_KEY:COPY_KEYS[0],before=await read(key),beforeURL=page.url();
          await page.evaluate(prefix=>{
            window.__appRealStorageSet=Storage.prototype.setItem;
            Storage.prototype.setItem=function(key,value){
              if(key.startsWith(prefix))throw new DOMException('app missing-chunk acceptance','QuotaExceededError');
              return window.__appRealStorageSet.call(this,key,value);
            };
          },entry==='story'?STORY_KEY:'hs1899.world.');
          let navigation=0;const navigated=f=>{if(f===page.mainFrame())navigation++;};page.on('framenavigated',navigated);
          await page.locator('#app-reload').tap();await page.locator('#app-reload-error').waitFor({state:'visible'});
          assert.equal(navigation,0);assert.equal(page.url(),beforeURL);assert.equal(await read(key),before);
          await page.locator('#app-reload-error').scrollIntoViewIfNeeded();
          await page.screenshot({path:path.join(OUT,'missing-chunk-save-blocked-'+entry+'.png')});
          await page.evaluate(()=>{Storage.prototype.setItem=window.__appRealStorageSet;delete window.__appRealStorageSet;});
          const loaded=page.waitForEvent('framenavigated',f=>f===page.mainFrame());await page.locator('#app-reload').tap();await loaded;
          if(entry==='story')await menu('title').waitFor();else await page.getByRole('button',{name:'يومي في المضرب',exact:true}).waitFor();
          const saved=await read(key);
          if(entry==='story')assert.equal(JSON.parse(saved).beat,'c3_fire');else assert.equal(unseal(saved).progress.day,2);
          assert.equal(page.url(),beforeURL);assert.ok(navigation>=1);page.off('framenavigated',navigated);
          cases.push({entry,controls,fallbackWorks:true,backRestoresFocus:true,failedSaveBlocksReload:true,successfulSaveReloads:true});
        }
        assert.ok(failedChunks>=2);assert.deepEqual(errors,[]);return{failedChunks,cases,errors};
      }finally{await context.close();}
    });
    await run('native', async () => {
      const { context, page, errors, menu, read, toTitle, openApp } = await makePage({ width: 568, height: 320 }, false, true);
      try {
        const external = [], rows = [];
        page.on('request', req => { if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== origin) external.push(req.url()); });
        let broken = false;
        await context.route('**/app-release.json', route => broken
          ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'missing local release' })
          : route.continue());
        for (const entry of ['story', 'world']) {
          await page.goto(origin + (entry === 'story' ? '/?q=low' : '/world.html?q=low'));
          if (entry === 'world') { await page.getByRole('button', { name: 'يومي في المضرب', exact: true }).waitFor(); await toTitle(); }
          const key = entry === 'story' ? STORY_KEY : COPY_KEYS[0], before = await read(key);
          await openApp();
          const status = await page.locator('#app-update-status').innerText();
          assert.match(status, /النسخة المثبّتة/); assert.match(status, /TestFlight/);
          assert.doesNotMatch(status, /عندك آخر نسخة/, 'a bundled release file cannot prove it is the newest distributed app');
          assert.equal(await page.locator('#app-update').isVisible(), false);
          await page.locator('#app-tab-install').tap();
          assert.equal(await page.locator('#app-tab-install').innerText(), 'عن التطبيق');
          assert.doesNotMatch(await menu('app').innerText(), /إضافة إلى الشاشة الرئيسية/);
          assert.equal(await menu('app').locator('a[href*="vercel.app"]').count(), 0, 'native help stays in the installed app');
          const tabs = await fitControls(menu('app').locator('[role="tab"]'));
          await page.screenshot({ path: path.join(OUT, 'native-' + entry + '-about-568.png') });
          await page.locator('#app-tab-save').tap();
          assert.match(await menu('app').innerText(), /حفظ التطبيق/);
          await page.locator('#app-tab-changes').tap();
          broken = true; await page.locator('#app-check').tap();
          await page.waitForFunction(() => !document.querySelector('#app-check').disabled);
          assert.match(await page.locator('#app-update-status').innerText(), /TestFlight/);
          assert.equal(await page.locator('#app-update').isVisible(), false, 'a missing local file must not offer a web update');
          broken = false; await page.locator('#app-check').tap();
          await page.waitForFunction(() => !document.querySelector('#app-check').disabled);
          assert.match(await page.locator('#app-update-status').innerText(), /هذا سجل/);
          await backToTitle(page, menu); assert.equal(await read(key), before);
          rows.push({ entry, tabs, bundledReleaseExplained: true, missingReleaseRecovered: true, saveUnchanged: true });
        }
        assert.deepEqual(external, []); assert.deepEqual(errors, []);
        return { capacitorBridgeSimulated: true, physicalIOSVerified: false, rows, externalRequests: external, errors };
      } finally { await context.close(); }
    });
    await run('standalone', async () => {
      const {context,page,errors,menu,openApp}=await makePage({width:390,height:844},true);
      try {
        await page.goto(origin+'/?q=low');await openApp();await page.locator('#app-tab-install').tap();
        const text=await menu('app').innerText();assert.match(text,/مثبّت|مثبت|الأيقونة|أيقونتها|من التطبيق/);
        assert.doesNotMatch(text,/إضافة إلى الشاشة الرئيسية/,'installed guide does not ask to install again');
        await page.screenshot({path:path.join(OUT,'standalone-guide-390.png')});assert.deepEqual(errors,[]);
        return {navigatorStandaloneSimulated:true,explanation:text,errors};
      } finally {await context.close();}
    });
  } finally { await browser?.close(); server.close(); report(); }
  if (results.some(r => !r.pass)) process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
