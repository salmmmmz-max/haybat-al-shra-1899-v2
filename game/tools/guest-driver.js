/* Test-only script injected into the ordinary development world page by check_guest.cjs.
 * No chapter jumps, teleports, fast text, synthetic saves or direct completion calls.
 * Playwright and WebKit hosts may call runGuestCheck(opts), reload on status "reload",
 * reinject this file and pass the returned memo. The memo belongs to the test host.
 */
window.runGuestCheck = async function runGuestCheck(options = {}) {
  const H = window.__hs, G = H.G, W = G.sys.world, dt = 1 / 60;
  // ?test=1 normally accelerates text, choices and cinematics. Keep the manual clock
  // and dev hooks, but exercise ordinary pacing and actual selectable controls.
  G.state.fastText = false;
  G.state.autoPlay = false;
  const m = options.memo || { phase: 'opening', grants: [], results: [], routes: [], steps: [], pacing: [], hints: [] };
  const checks = m.checks ||= {};
  function checkReturnedCamel(id) {
    const camels = G.actors.camels, c = camels.get('w_stray_camel'), pen = G.world.level.current.poi('pen');
    const mount = camels.get('rahila');
    const distance = c ? Math.hypot(c.pos.x - pen.x, c.pos.z - pen.z) : null;
    check(id, c?.root.visible && distance < 7 && mount?.root.visible && c !== mount, { penDistance: distance });
  }
  const storyKey = 'hs1899.save.v1';
  if (!('story' in m)) m.story = localStorage.getItem(storyKey);
  const saved = () => ['hs1899.world.v1','hs1899.world.v1.b'].map(key => {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    try {
      const bytes = new TextEncoder().encode(raw.slice(8));
      let crc = -1;
      for (const byte of bytes) {
        crc ^= byte;
        for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
      }
      if (((crc ^ -1) >>> 0).toString(16).padStart(8, '0') !== raw.slice(0,8)) return null;
      return JSON.parse(raw.slice(8));
    } catch { return null; }
  });
  let failure = null;
  function check(id, condition, detail) {
    checks[id] = { pass: !!condition, detail };
    if (!condition && !failure) failure = { id, detail };
  }
  const n = x => Math.round(x * 100) / 100;
  const current = () => ({
    stage:W.progress.stage, beat:G.state.beat, mode:G.state.mode, obj:G.sys.objectives.current?.key,
    ia:G.sys.interact.current?.id, pos:[n(G.actors.player.pos.x),n(G.actors.player.pos.z)],
    target:G.sys.objectives.current?.at && [n(G.sys.objectives.current.at.x),n(G.sys.objectives.current.at.z)],
    mounted:G.actors.player.mode, errors:H.errors.slice(-4), sim:n(G.time.now),
  });
  const fail = (id, detail) => ({ status:'failed', failure:{id,detail}, state:current(), memo:m });
  const routeShape = route => JSON.stringify(route.legs.map(l => [l.approach.map(p=>[p.x,p.z]), l.good.x,l.good.z,l.bad.x,l.bad.z]));
  const wait = ms => new Promise(r => setTimeout(r,ms));
  const q = s => document.querySelector(s);
  const board = '.w-sheet[data-id="w-progress"]:not(.hidden)';
  const creator = '.w-sheet[data-id="w-creator"]:not(.hidden)';
  const boardOpen = '[data-id="w-board-open"]:not(.hidden)';
  const menuButton = (id,text) => Array.from(document.querySelectorAll('.menu[data-id="'+id+'"]:not(.hidden) button')).find(b => b.textContent === text);
  const cleanup = [], on = (name,fn) => cleanup.push(G.events.on(name,fn));
  const p = G.actors.player, halt = () => G.input.feed({move:{x:0,y:0},hold:[]});
  let lastSkip = -100, polyKey = '', waypoint = 1, currentRoute = false;
  let restoreStorage;
  let warm = m.phase === 'resume-result' ? 'pause' : null, openingClock = 0;
  function note(name) {
    if (m.phase === 'opening' && m.control != null && m.gate == null) m.pacing.push([n(G.time.now),name]);
  }
  on('world:milestone', e => {
    if (m.phase !== 'opening') return;
    if (e.id === 'firstControl' && m.control == null) m.control = n(G.time.now);
    if (e.id === 'danger' && m.danger == null) m.danger = n(G.time.now);
    note(e.id);
    if (e.id === 'threeNights' && m.gate == null) m.gate = n(G.time.now);
  });
  for (const event of ['pace','wolf:telegraph','wolf:lunge','wolf:bite','wolf:feint','shot:impact','weather:gust','combat:hit','rifle:fire','combat:start','combat:down','wolf:repelled','wolf:driven','choice:made','steady:start','firasa:seen']) {
    on(event, e => { if (event !== 'firasa:seen' || !String(e?.id).includes('#')) note(event + ':' + (e?.id || '')); });
  }
  on('anim:contact', e => {
    if (e.kind === 'swallow' && e.actor === p.actor)
      (m.bowlContacts ||= []).push({ clip: p.actor.overlayClip, sip: W.progress.sip });
  });
  on('hint:show', e => { if (m.phase === 'opening' && m.gate == null) m.hints.push([e.key,n(G.time.now)]); });
  on('beat:start', e => { if (m.phase === 'opening') m.steps.push([e.beat,n(G.time.now)]); });
  on('dialogue:bark', e => { if (e.id === 'w.stray.returned' && e.who === 'fuhaid') m.handovers = (m.handovers || 0) + 1; });
  const reward = { trail:'firasa', ridge:'combat', calm:'riding', ride:'standing' };
  on('world:saved', e => {
    if (!e.reason.startsWith('guest:')) return;
    const stage=e.reason.slice(6), field=reward[stage];
    if (!field) return;
    const both = saved();
    const value = o => field === 'standing' ? o?.progress.standing : o?.progress.skills[field];
    m.grants.push(field);
    check('reward-' + stage, both.every(o => value(o) === 1) && m.grants.filter(x => x === field).length === 1, both.map(value));
  });
  // Fault injection reproduces a store which silently omits the first earned-skill checkpoint.
  // A run must fail on the independently read sealed copies, even if the HUD looks correct.
  if (options.broken === 'lost-reward') {
    const old = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key,value) {
      if (key.startsWith('hs1899.world.v1') && JSON.parse(value.slice(8)).progress?.stage === 'ridge') return;
      return old.call(this,key,value);
    };
    cleanup.push(() => { Storage.prototype.setItem = old; });
  }
  function go(target, mag=1, stop=1.35) {
    if (!target) { halt(); return; }
    const t=typeof target==='function'?target():target, point=t.isObject3D?t.position:t;
    const x=point.x-p.pos.x, z=point.z-p.pos.z;
    if (Math.hypot(x,z) < stop) { halt(); return; }
    if (!p.mounted) { H.bot.steer(point, mag); return; }
    const angle=Math.atan2(x,z)-p.yaw, a=Math.atan2(Math.sin(angle),Math.cos(angle));
    G.input.feed({move:{x:-Math.max(-1,Math.min(1,a*1.3)),y:Math.abs(a)>0.83?0:mag},hold:[]});
  }
  function playOpening() {
    const beat=G.state.beat, mode=G.state.mode;
    const c=q(creator);
    if (c) {
      c.querySelector('fieldset:not(.w-looks) button[data-value="'+(options.name ?? 0)+'"]')?.click();
      c.querySelector('.w-looks button[data-value="'+(options.preset ?? 0)+'"]')?.click();
      c.querySelector('.w-actions button')?.click(); halt(); return;
    }
    if (G.ui.dialogue.choosing) {
      const buttons=document.querySelectorAll('.choices:not(.hidden) button.opt:not(.lock)');
      buttons[options.sip === 'half' ? 1 : 0]?.click(); halt(); return;
    }
    if (mode !== 'play') {
      halt();
      if (mode === 'dialogue' && G.time.now-lastSkip >= 0.95) { G.input.tap('skip'); lastSkip=G.time.now; }
      return;
    }
    const def=G.sys.director.current?.beatDef, v=G.sys.interact.current;
    if (beat === 'w_ridge' && def?.bot) { def.bot(G, {steer:H.bot.steer}); return; }
    if (G.sys.steady.activeRequest || (v && ['rope','sign_dung','sign_twig','mount'].includes(v.id))) {
      halt(); G.input.feed({hold:['interact']}); return;
    }
    if (beat === 'w_trail' && def?.bot && def.bot(G, {steer:H.bot.steer})) return;
    const target=G.sys.objectives.current?.at;
    go(target, beat==='w_calm' ? 0.58 : 1);
  }
  function walkLine(key, points) {
    if (polyKey !== key) { polyKey=key; waypoint=1; }
    while (waypoint < points.length-1 && Math.hypot(p.pos.x-points[waypoint].x,p.pos.z-points[waypoint].z)<2.3) waypoint++;
    go(points[waypoint],1,0.6);
  }
  function playStray() {
    const route=W.strayRoute, a=W.progress.stray.active;
    if (!route || !a || G.state.mode !== 'play') { halt(); return; }
    if (!currentRoute) {
      const geometry=routeShape(route);
      if (m.restoringWrong) {
        check('cold-route',m.routes[0]===geometry && a.seed === m.wrong.seed && a.leg === m.wrong.leg && a.errors === m.wrong.errors && a.wrong && a.elapsed+.1 >= m.wrong.elapsed, {active:{...a},saved:m.wrong});
        m.restoringWrong=false;
      } else m.routes.push(geometry);
      currentRoute=true;
    }
    const key=G.sys.objectives.current?.key, leg=route.legs[a.leg];
    if (key==='w.stray.read' && a.leg===0 && !checks['first-fork']) {
      check('first-fork',a.elapsed<=8,n(a.elapsed));
    }
    if (key==='w.stray.recover') {
      go(G.sys.objectives.current.at);
    } else if (key==='w.stray.findFork') {
      const goal=G.sys.objectives.marks.get('goal');
      check('wander-recovery', goal?.at===leg.fork && a.errors===0, {leg:a.leg, errors:a.errors});
      m.recoveredFork=true;
      // Cross the end of the false branch on the way back. The marker still points to the junction.
      if (!m.crossedDecoy && Math.hypot(p.pos.x-leg.bad.x,p.pos.z-leg.bad.z)>2) { go(leg.bad); return; }
      m.crossedDecoy=true;
      go(leg.fork);
    } else if (key==='w.stray.read' && !m.recoveredFork && !m.results.length && a.leg===0) {
      // Leave across the false branch, away from the true one. Rejoining from this side bypasses the junction.
      go({x:3*leg.fork.x-2*leg.good.x, z:3*leg.fork.z-2*leg.good.z});
    } else if (key==='w.stray.back') go(leg.fork);
    else if (key==='w.stray.read') go(m.results.length===0 && a.leg===0 && a.errors===0 ? leg.bad : leg.good);
    else if (key==='w.stray.final') {
      if (G.sys.interact.current?.id==='w_stray_catch') {
        if (!m.results.length && !restoreStorage && !m.retryChecked) {
          const setItem=Storage.prototype.setItem;
          m.departure={...W.data.world.player};
          Storage.prototype.setItem=function(key,value) {
            if (key.startsWith('hs1899.world.v1')) throw new DOMException('Full', 'QuotaExceededError');
            return setItem.call(this,key,value);
          };
          restoreStorage=() => { Storage.prototype.setItem=setItem; };
          cleanup.push(restoreStorage);
        }
        halt(); G.input.feed({hold:['interact']});
      }
      else walkLine('final',route.final);
    } else if (key==='w.stray.saveGoal') {
      halt();
      if (!m.retryChecked) {
        const keep = copy => copy?.progress.stray.active?.seed===a.seed && !copy.progress.stray.last &&
          JSON.stringify(copy.world.player)===JSON.stringify(m.departure);
        check('failed-handover', keep(W.data) && saved().every(keep), { position:W.data.world.player, errors:a.errors });
        restoreStorage(); m.retryChecked=true;
      } else if (G.sys.interact.current?.id==='w_stray_save') G.input.tap('interact');
    } else if (leg) walkLine(String(a.leg),leg.approach);
    else halt();
  }
  function boardForActivity() {
    const b=q(board);
    if (!b) { q(boardOpen)?.click(); return false; }
    if (!m.results.length) check('board-day-one', b.querySelectorAll('.w-tasks li').length === 2 && b.querySelectorAll('.w-skills li').length === 3 && b.textContent.includes('خويّ'), b.querySelector('.w-tasks')?.textContent);
    b.querySelector('.w-activity button')?.click();
    return true;
  }
  function completeOpening() {
    const elapsed=n(m.gate-m.control), first=n(m.danger-m.control);
    const gaps=m.pacing.slice(1).map((row,i)=>({seconds:n(row[0]-m.pacing[i][0]),from:m.pacing[i][1],to:row[1]}));
    const longest=gaps.sort((a,b)=>b.seconds-a.seconds)[0];
    check('control-and-danger',m.control!=null && m.danger!=null && first>=0 && first<=60,first);
    check('three-nights',m.gate!=null && elapsed>0 && elapsed<600,elapsed);
    check('largest-gap',!!longest && longest.seconds<=90,longest);
    check('hints',m.hints.length<=2,m.hints);
    check('checkpoint-rewards',m.grants.join(',')==='firasa,combat,riding,standing',m.grants);
    check('bowl-at-mouth', m.bowlContacts?.length === 1 && m.bowlContacts[0].clip === 'bowlSip'
      && m.bowlContacts[0].sip === (options.sip || 'drink'), m.bowlContacts || []);
    check('guest-choice',W.progress.sip===(options.sip||'drink') && W.data.character.preset===(options.preset??0) && W.data.character.name===['راكان','ناصر','عوّاد','سند'][options.name??0],W.data.character);
    const mapOn = root => {
      let map;
      root?.traverse(node => { if (node.isSkinnedMesh && !map) map = node.material.map; });
      return map;
    };
    const guestMap = mapOn(p.actor?.root), npcMap = mapOn(G.assets.model('jaber')?.scene);
    const image = guestMap?.image, hero = mapOn(G.assets.model('dhari')?.scene)?.image;
    const expected = ['sand','stone','samr'][options.preset ?? 0] + '.webp';
    check('guest-appearance', hero && image?.currentSrc && new URL(image.currentSrc).pathname.endsWith('/' + expected)
      && image.width >= hero.width && image.height >= hero.height && npcMap && guestMap.source !== npcMap.source,
      { preset:expected, guestWidth:image?.width, heroWidth:hero?.width, npcWidth:npcMap?.image?.width });
    if (G.stage.rotated) {
      const body = q(board).querySelector('.body'), bounds = body.getBoundingClientRect();
      const start = body.scrollTop, overflow = body.scrollHeight - body.clientHeight;
      // On a stage turned clockwise, dragging right scrolls down the board.
      const y = bounds.top + bounds.height / 2, x = bounds.left + bounds.width / 4;
      for (const [type, dx] of [['pointerdown',0],['pointermove',38],['pointerup',38]])
        body.dispatchEvent(new PointerEvent(type, { pointerId:83, pointerType:'touch', clientX:x+dx, clientY:y, bubbles:true }));
      check('portrait-board-scroll', overflow <= 1 || body.scrollTop > start, { overflow, moved:body.scrollTop-start });
      body.scrollTop = start;
    }
    m.openingSeconds=elapsed;
  }
  function finishAttempt() {
    const score=W.progress.stray.last, index=m.results.length;
    if (!score || score.seed===m.results[index-1]?.seed) return false;
    const both=saved(), expectedErrors=index===0?1:0;
    const observed=m.observed?.[score.seed] || 0;
    check('stray-score-'+index, Math.abs(observed-score.elapsed)<1.5 && score.elapsed>0 && score.elapsed<=75 && score.errors===expectedErrors &&
      both.every(o=>o && !o.progress.stray.active && o.progress.stray.last.seed===score.seed && o.progress.stray.last.errors===expectedErrors && o.progress.stray.last.elapsed===score.elapsed),
      {seed:score.seed,elapsed:n(score.elapsed),observed:n(observed),errors:score.errors});
    m.results.push({...score}); return true;
  }
  try {
    if (m.phase === 'resume-result') {
      check('result-after-reload',JSON.stringify(W.progress.stray.last)===JSON.stringify(m.results[0]) && !W.progress.stray.active,W.progress.stray.last);
    }
    if (m.phase==='opening') openingClock=G.time.now;
    const deadline=Date.now()+(options.timeoutMs||240000), maxTicks=(options.maxSeconds||1400)*60;
    let status='done', ticks=0, idleTicks=0, lastStage='';
    while (ticks++ < maxTicks && Date.now()<deadline && !failure) {
      const state=G.state, a=W.progress.stray.active;
      if (H.errors.length) return fail('runtime-errors',H.errors);
      if (m.phase==='opening') {
        if (state.beat==='w_free' && W.progress.stage==='free' && state.mode==='play' && q(board)) {
          completeOpening(); if (!options.full || failure) break;
          m.phase='lookout'; currentRoute=false;
        } else playOpening();
      }
      if (m.phase==='lookout') {
        const b=q(board); if (b) b.querySelector('.w-actions button').click();
        const at=G.world.level.current.poi('lookout');
        if (W.progress.tasks.find(t => t.id === 'lookout')?.done) {
          halt(); m.phase='stray';
        } else go(at);
      }
      if (m.phase==='resume-result') {
        if (warm==='pause' && state.beat==='w_free' && state.mode==='play') {
          checkReturnedCamel('returned-camel-after-reload');
          const b=q(board); if (b) b.querySelector('.w-actions button')?.click();
          G.input.tap('pause'); warm='menu';
        } else if (warm==='menu') {
          const b=menuButton('pause',G.t('ui.mainMenu')); if (b) { b.click(); warm='continue'; }
        } else if (warm==='continue') {
          const b=menuButton('title',G.t('w.menu.continue')); if (b) { b.click(); warm='back'; }
        } else if (warm==='back' && state.beat==='w_free' && state.mode==='play') {
          check('warm-result',W.progress.stray.last.seed===m.results[0].seed && !W.progress.stray.active,W.progress.stray.last);
          m.phase='requester'; currentRoute=false; warm=null;
        }
      }
      if (m.phase==='requester') {
        const b=q(board), fuhaid=G.actors.npcs.get('fuhaid');
        if (b) {
          check('requester-result', b.querySelector('.w-activity')?.textContent.includes('فهيد') && b.textContent.includes('آخر محاولة'), b.querySelector('.w-activity')?.textContent);
          if (!failure) { b.querySelector('.w-activity button').click(); m.phase='stray'; }
        } else if (G.sys.interact.current?.id==='w_fuhaid') {
          halt(); G.input.tap('interact');
        } else if (fuhaid) go(fuhaid.pos);
      }
      if (m.phase==='stray') {
        if (state.beat==='w_stray' && a) {
          if (m.results.length && a.leg === 0 && !checks['camel-out-again']) {
            check('camel-out-again', !G.actors.camels.get('w_stray_camel'), 'second search started');
          }
          playStray();
          if (a.wrong && !m.wrong && !failure) {
            const copies=saved(); m.wrong={...a};
            check('decoy-saved',copies.every(o=>o?.progress.stray.active?.wrong && o.progress.stray.active.errors===1),m.wrong);
            m.restoringWrong=true; status='reload'; break;
          }
        } else if (state.beat==='w_free' && state.mode==='play' && W.notice?.key !== 'w.stray.result') {
          if (finishAttempt()) {
            checkReturnedCamel('camel-back-in-pen-'+m.results.length);
            const fuhaid = G.actors.npcs.get('fuhaid'), home = saved()[0]?.world.player;
            const distance = pos => pos && fuhaid ? n(Math.hypot(pos.x-fuhaid.pos.x, pos.z-fuhaid.pos.z)) : Infinity;
            const inScene = distance(p.pos), stored = distance(home);
            check('returned-to-requester-'+m.results.length, inScene < 4 && stored < 4,
              { inScene, saved:stored, position:[n(p.pos.x),n(p.pos.z)] });
            check('heard-requester-'+m.results.length, m.handovers===m.results.length, m.handovers || 0);
            if (m.results.length===1) { m.phase='resume-result'; status='reload'; break; }
            check('walked-back-to-fork',m.recoveredFork===true,m.recoveredFork);
            check('crossed-decoy-while-lost',m.crossedDecoy===true,!!m.crossedDecoy);
            check('distinct-geometry', m.routes.length===2 && m.routes[0]!==m.routes[1] && m.results[0].seed!==m.results[1].seed,m.results.map(r=>r.seed));
            check('no-replay-XP',Object.values(W.progress.skills).join(',')==='1,1,1' && W.progress.standing===1,W.progress.skills);
            m.phase='sleep'; m.day=W.progress.day;
          } else if (!a) boardForActivity();
        }
      }
      if (m.phase==='sleep') {
        if (W.progress.day>m.day && state.beat==='w_free' && state.mode==='play') {
          checkReturnedCamel('returned-camel-next-morning');
          const both=saved();
          check('sleep-board',W.progress.day===m.day+1 && W.progress.tasks.some(t=>t.id==='stray' && !t.done) &&
            both.every(o=>o?.progress.day===W.progress.day && o.progress.taskDay===W.progress.day),W.progress.tasks);
          break;
        }
        const b=q(board); if (b) b.querySelector('.w-actions button').click();
        if (state.beat==='w_free' && state.mode==='play') {
          if (G.sys.interact.current?.id==='w_sleep') { halt(); G.input.feed({hold:['interact']}); }
          else go(G.world.level.current.poi('fire'));
        }
      }
      // Real asset loads use wall time. Simulation and input use ordinary 60 Hz ticks;
      // the software renderer is sampled occasionally, independently of game timing.
      if (state.beat==='w_stray' && state.mode==='play' && a && W.strayRoute && G.sys.objectives.current?.key.startsWith('w.stray.')) {
        m.observed ||= {};
        m.observed[a.seed]=(m.observed[a.seed] || 0)+dt;
      }
      G.loop.render=ticks%120===0; G.loop.tick(dt);
      for (let k=0;k<10;k++) await null;
      if (state.mode==='loading' || state.mode==='boot') { if (++idleTicks%6===0) await wait(8); }
      else if (ticks%120===0) await wait(0);
      if (state.beat!==lastStage) { lastStage=state.beat; window.__guestCheckState=current(); }
      if (ticks%300===0) window.__guestCheckState=current();
      if (m.phase==='opening' && G.time.now-openingClock>620) return fail('opening-timeout',current());
    }
    if (failure) return fail(failure.id,failure.detail);
    if (ticks >= maxTicks || Date.now()>=deadline) return fail('timeout',current());
    check('story-bytes',localStorage.getItem(storyKey)===m.story,{unchanged:localStorage.getItem(storyKey)===m.story});
    if (failure) return fail(failure.id,failure.detail);
    return {status,memo:m};
  } catch (e) { return fail('exception',String(e.stack||e)); }
  finally { cleanup.forEach(f=>f()); halt(); G.loop.render=true; }
};
