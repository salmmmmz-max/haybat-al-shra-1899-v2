/**
 * Director (kernel) — runs chapters and beats; owns checkpoints, dialogue/choice/card sequencing, modes and fail→retry.
 * The ONLY module that changes G.state.chapter / G.state.beat / G.state.mode (besides boot).
 *
 * Chapter module (chapters/chN.js):
 *   { id, index, assets, level: LevelDef, sky?, lst?, survival?: { thirst, sips, drain }, setup?(G, L),
 *     beats: [{ id, enter?(G, L, ctx), run(G, L, d) }] }
 *   - setup(G, L): once after the level loads — spawn level-lifetime actors, `L.own()` their handles.
 *   - enter(G, L, ctx): ALWAYS called at beat start; idempotent absolute setup. ctx.resumed (= ctx.cold) is true when the
 *     beat starts cold (chapter start, checkpoint load, retry, test jump) → place every actor, set sky/weather, mount, equip.
 *   - run(G, L, d): the async sequence; returns when the beat is complete. Never catch BeatAbort.
 *
 * `d` — sim-time driven, everything aborts with the beat:
 *   d.wait(s) · d.until(fn,{timeout}) · d.task(tickFn) · d.tween(s, fn) · d.near(target, r) · d.wrap(promise)
 *   d.first({ name: promise, … }) → name of the first to settle (the others are cancelled)
 *   d.spawn(async d2 => …) → { cancel(), done }   background branch with its own child scope
 *   d.talk(blockId) · d.say(who, text) · d.bark(blockId, s) · d.choice(promptKey|null, [{key, value, confirm?}]) · d.card(cardId,{seconds}) · d.fade(toBlack, s)
 *   d.objective(key, opts) · d.objectiveDone() · d.flag(name, value) · d.flags · d.own(handle) · d.onEnd(fn) · d.cine(shots, { hold })
 *   d.letterbox(on)   the beat's own letterbox (a d.cine inside it gives it back when it closes)
 *   d.failAndRestart(textKey)   fade out, show the line, restart this beat cold (never resolves)
 */
import { createScope, BeatAbort } from '../core/scope.js';
import { pointOf, dist2 } from '../core/math.js';
import { CHAPTERS, loadChapter, nextChapter, storyPos, LAST_CHAPTER, displayNum } from '../chapters/index.js';
import { installJambiya } from '../chapters/jambiya.js';

export { BeatAbort };
export const FLAG_DEFAULTS = { ration: 'self', gaveWater: false, sawWolfPrint: false, leftRifle: false, haybah: 0, raid: null };   // raid: 'spare' | 'ransom' (الفزعة)
const LOCK_TAGS = ['dialogue', 'cine', 'card', 'fail', 'steady', 'scripted', 'director'];
const RELOAD_KEY = 'hs1899.codeReload';                 // p2_fix2 F1: set while the one reload after a lost chapter chunk is spent
const session = () => { try { return window.sessionStorage; } catch (e) { return null; } };

export function createDirector(G) {
  let token = 0;
  /** @type {null | {ch:any, n:number, i:number, beat:any, scope:any}} */
  let cur = null;
  let loadedKey = null;
  let L = null;
  let failScope = null;          // the fail→retry transition in flight (owns its card/fade writes; at most one)
  let solo = null;               // S1-WORLD: the beat world mode asked for (runOne: { def, resolve }) — at most one
  // p4_combat E4-06 «السالفة»: every continue of a saved journey opens on a two-line card (where you are · what is at stake), from
  // STORY.text 'recap.<beatId>|<chapter>.where|stake' — shown over black before the first beat starts (not over the beat: F24)
  let recapNext = false;
  G.events.on('ui:start', e => { recapNext = !!(e && e.continue && !e.chapter && G.save.hasProgress); });
  async function recap(n, beatId) {
    const T = k => (G.story.text && G.story.text[k] ? G.t(k) : '');
    const where = T('recap.' + beatId + '.where') || T('recap.' + n + '.where'), stake = T('recap.' + beatId + '.stake') || T('recap.' + n + '.stake');
    if (!where && !stake) return;
    const sc = G.scope; let open = true;
    const close = () => { if (!open) return; open = false; G.ui.cards.hide(); G.input.unlock('card'); };
    G.input.lock('card'); sc.onEnd(close);
    G.ui.cards.show({ num: G.t('ui.recap'), title: '', sub: [where, stake].filter(Boolean).join('\n'), more: fast() ? '' : G.t('ui.tapContinue') });
    G.events.emit('card:show', { id: 'recap' });
    let t = 0; const dur = fast() ? 0.1 : 6;
    await sc.task(dt => { t += dt; return t >= dur || (t > 0.8 && G.input.pressed('skip')) ? true : undefined; });
    close();
  }
  let standInStale = false;      // a failed model arrived after the level was built with a stand-in
  let rebuildQuiet = false;      // that rebuild happens mid-chapter: no load-failure prompt (the player already chose stand-ins)
  let fadeAlpha = 0;
  let choicePicked = -1;
  let lbBeat = false;            // the letterbox the beat asked for (d.letterbox): a d.cine restores it instead of dropping it (C3-07)
  G.events.on('ui:choice', e => { choicePicked = e.index; });
  // any unload (the title backdrop, a chapter switch) invalidates the cached level: the next startChapter rebuilds it fully
  G.events.on('level:unload', () => { loadedKey = null; L = null; });
  // a model that failed (and is on screen as a stand-in) arrived: the level is rebuilt with it at the next beat start
  G.events.on('assets:recovered', e => { if (e.kind === 'model') standInStale = true; });
  // shared story reactions every chapter gets for free: the turn-back line at the level boundary, the thirst lines
  // (p1_flow C4-06/P1-15/C5-17: the ONLY bounds listener — chapters add none; a beat may word it its own way with `<beat>.bounds`)
  G.events.on('player:bounds', () => { const b = `${G.state.beat}.bounds`, k = G.story.text && G.story.text[b] ? b : `c${G.state.chapter}.bounds`; if (G.state.mode === 'play' && G.story.text && G.story.text[k]) G.ui.hud.toast(G.t(k), 3.6); });
  G.events.on('survival:level', e => { const k = `thirst.toast.${e && e.step}`; if (G.state.mode === 'play' && G.story.text && G.story.text[k]) G.ui.hud.toast(G.t(k), 3.6); });
  installJambiya(G);             // p2_fix2 F4: the grandfather's jambiya follows its flag in every chapter after ch3 (a resumed raid too)
  G.state.flags = Object.assign({}, FLAG_DEFAULTS, G.save.data.flags || {});

  const fast = () => !!G.state.fastText;
  function setFade(a) { fadeAlpha = a; G.ui.cards.setFade(a); }
  const modules = () => [...Object.values(G.world), ...Object.values(G.actors), ...Object.values(G.sys), G.ui, G.audio];

  // ---------------------------------------------------------------------------------------- d API
  /** build a `d` bound to a scope getter (the beat scope, or a spawned child scope) */
  function makeD(scope) {
    const d = {
      get flags() { return G.state.flags; },
      wait: s => scope().sleep(s),
      until: (fn, o) => scope().until(fn, o),
      task: fn => scope().task(fn),
      tween: (s, fn, ease) => scope().tween(s, fn, ease),
      wrap: p => scope().wrap(p),
      own: h => scope().own(h),
      onEnd: fn => scope().onEnd(fn),
      /** resolves when the player is within `radius` metres (XZ) of target */
      near(target, radius = 2.5) {
        const r2 = radius * radius; const p = G.actors.player.pos;
        return scope().until(() => { const t = pointOf(target); return dist2(p.x, p.z, t.x, t.z) < r2; });
      },
      /** first of several named awaitables; losers are cancelled. @returns {Promise<string>} */
      first(map) {
        const keys = Object.keys(map);
        return new Promise((resolve, reject) => {
          let settled = false;
          const finish = (k, fn, v) => {
            if (settled) return; settled = true;
            for (const o of keys) if (o !== k && map[o] && map[o].cancel) map[o].cancel();
            fn(v);
          };
          for (const k of keys) Promise.resolve(map[k]).then(() => finish(k, resolve, k), e => finish(k, reject, e));
        });
      },
      /** background branch: `fn(d2)` runs with a child scope; ends with the beat or on cancel() */
      spawn(fn) {
        const child = scope().child('spawn'); const d2 = makeD(() => child);
        const done = (async () => {
          try { await fn(d2); }
          catch (e) { if (!(e instanceof BeatAbort)) { console.error('[director] spawned branch failed', e); G.events.emit('beat:error', { beat: G.state.beat, error: String(e && e.stack || e) }); } }
          finally { child.end(); }
        })();
        return { cancel() { child.abort(); }, done };
      },
      fade(toBlack, seconds = 0.6) {
        const from = fadeAlpha, to = toBlack ? 1 : 0;
        if (seconds <= 0 || from === to) { setFade(to); return Promise.resolve(); }
        return scope().tween(fast() ? 0.05 : seconds, k => setFade(from + (to - from) * k));
      },
      /** one raw dialogue line (blocking) */
      async say(who, text, at = null) {
        const sc = scope();
        G.ui.dialogue.show({ who, name: (G.story.names && G.story.names[who]) || '', text });
        G.events.emit('dialogue:line', at ? { who, text, id: at.id, i: at.i } : { who, text });
        const npc = G.actors.npcs.get(who); if (npc && npc.speak) npc.speak(true);
        let t = 0;
        try {
          await sc.task(dt => {
            t += dt;
            if (G.input.pressed('skip') && t > 0.15) { if (G.ui.dialogue.typing) G.ui.dialogue.finishTyping(); else return true; }
            if (fast() && t > 0.05) return true;
            return undefined;
          });
        } finally { if (npc && npc.speak) npc.speak(false); }
      },
      /** play a STORY.talk block (blocking; mode 'dialogue') */
      async talk(blockId) {
        const lines = G.story.talk && G.story.talk[blockId];
        if (!lines) { console.warn('[director] missing talk block', blockId); return; }
        const sc = scope(); const prev = G.state.mode;
        G.setMode('dialogue'); G.input.lock('dialogue');
        G.events.emit('dialogue:open', { id: blockId });
        let open = true;
        const close = () => { if (!open) return; open = false; G.ui.dialogue.hide(); G.input.unlock('dialogue'); if (G.state.mode === 'dialogue') G.setMode(prev === 'dialogue' || prev === 'loading' ? 'play' : prev); G.events.emit('dialogue:close', { id: blockId }); };
        sc.onEnd(close);
        for (let i = 0; i < lines.length; i++) await d.say(lines[i][0], lines[i][1], { id: blockId, i });   // the dialogue camera reads which line it is
        close();
      },
      /** non-blocking one-liner (first line of the block) */
      bark(blockId, seconds = 3.6) {
        const lines = G.story.talk && G.story.talk[blockId];
        if (!lines || !lines[0]) { console.warn('[director] missing bark', blockId); return; }
        G.ui.hud.toast({ who: lines[0][0], name: (G.story.names && G.story.names[lines[0][0]]) || '', text: lines[0][1] }, seconds);
        G.events.emit('dialogue:bark', { id: blockId, who: lines[0][0] });
      },
      /** @param {string|null} promptKey @param {{key:string, value:any, confirm?:boolean}[]} options @param {object} [vars] */
      async choice(promptKey, options, vars) {
        // A resumed story beat replays its staging. Use the answer already given during this checkpoint.
        const cp = cur && !cur.one && promptKey ? G.save.data.cp : null;
        const answered = options.find(o => o.key === cp?.choices?.[promptKey]);
        if (answered) return answered.value;
        const sc = scope(); const prev = G.state.mode;
        G.setMode('dialogue'); G.input.lock('dialogue');
        let open = true;
        const close = () => { if (!open) return; open = false; G.ui.dialogue.hideChoices(); G.input.unlock('dialogue'); if (G.state.mode === 'dialogue') G.setMode(prev === 'dialogue' || prev === 'loading' ? 'play' : prev); };
        sc.onEnd(close);
        choicePicked = -1;
        G.ui.dialogue.choices(promptKey ? G.t(promptKey, vars) : '', options.map(o => ({ label: G.t(o.key), confirm: !!o.confirm })));
        let t = 0;
        const idx = await sc.task(dt => {
          t += dt;
          if (t > 0.7 && choicePicked >= 0 && choicePicked < options.length) return choicePicked;
          if (t <= 0.7) choicePicked = -1;                                   // input lock while the options appear
          if ((fast() && t > 0.05) || (G.state.autoPlay && t > 1.4)) {      // tests / autoplay pick through G.state.autoChoice
            const want = G.state.autoChoice && G.state.autoChoice[options[0].key.replace(/\.choice\..*$/, '')];
            const i = options.findIndex(o => o.value === want); return i >= 0 ? i : 0;
          }
          return undefined;
        });
        close();
        if (cp) {
          cp.choices = { ...cp.choices, [promptKey]: options[idx].key };
          G.save.commit();
        }
        G.events.emit('choice:made', { key: options[idx].key, value: options[idx].value });
        return options[idx].value;
      },
      /** chapter / narration card (blocking) */
      async card(cardId, { seconds = 3.4 } = {}) {
        const c = G.story.cards && G.story.cards[cardId];
        if (!c) { console.warn('[director] missing card', cardId); return; }
        const sc = scope();
        G.input.lock('card');
        let open = true;
        const close = () => { if (!open) return; open = false; G.ui.cards.hide(); G.input.unlock('card'); };
        sc.onEnd(close);
        const num = c.chapter && displayNum(c.chapter) ? G.t('ui.chNum') + ' ' + G.t('ui.ord.' + displayNum(c.chapter)) : c.num;   // the number the player sees
        G.ui.cards.show(num === c.num ? c : { ...c, num }); G.events.emit('card:show', { id: cardId });
        let t = 0; const dur = fast() ? 0.1 : seconds;
        await sc.task(dt => { t += dt; if (t >= dur || (t > 0.8 && G.input.pressed('skip'))) return true; return undefined; });
        close();
      },
      objective(key, opts) { G.sys.objectives.set(key, opts); },
      objectiveDone() { G.sys.objectives.done(); },
      flag(name, value) {
        if (!(name in FLAG_DEFAULTS)) console.warn('[director] unknown flag', name);
        G.state.flags[name] = value; G.save.data.flags = { ...G.state.flags }; G.save.commit();
        G.net.flag(name, value);
      },
      /**
       * cinematic camera shots (camera.js). Mode 'cine'; 'skip' fast-forwards a shot. `hold` (a promise): stay in the cinematic —
       * no HUD, letterbox, the last shot held — until it settles (C5-13: the closing cards play over the last image).
       */
      async cine(shots, { hold = null } = {}) {
        const sc = scope(); const prev = G.state.mode;
        G.setMode('cine'); G.input.lock('cine'); G.ui.cards.letterbox(true);
        let open = true;
        const close = () => { if (!open) return; open = false; G.input.unlock('cine'); G.ui.cards.letterbox(lbBeat); if (G.state.mode === 'cine') G.setMode(prev === 'cine' || prev === 'loading' ? 'play' : prev); };
        sc.onEnd(close);
        await G.actors.cam.cine(shots);
        if (hold) await hold;
        close();
      },
      /** the beat's own letterbox (kept through its cinematics; dropped at the beat end) */
      letterbox(on) { lbBeat = !!on; G.ui.cards.letterbox(lbBeat); },
      failAndRestart(textKey) { return failAndRestart(textKey); },
    };
    return d;
  }
  const d = makeD(() => (cur ? cur.scope : G.rootScope));

  // ---------------------------------------------------------------------------------------- flow
  /** release everything beat-scoped (called at every beat end/abort and before a cold start) */
  function teardown() {
    for (const m of modules()) { if (m && m.onBeatEnd) { try { m.onBeatEnd(); } catch (e) { console.error('[director] onBeatEnd failed', e); } } }
    for (const tag of LOCK_TAGS) G.input.unlock(tag);
    const cam = G.actors.cam, pl = G.actors.player;
    if (cam.softLock) cam.softLock(null);
    if (cam.skyMode) cam.skyMode(false);
    if (cam.magnet) cam.magnet(null);
    if (cam.setFov) cam.setFov(null, 0.4);
    if (pl.setScripted) pl.setScripted(false);
    if (pl.clearLimits) pl.clearLimits('beat');
    G.ui.dialogue.hide(); G.ui.dialogue.hideChoices(); G.ui.cards.hide(); lbBeat = false; G.ui.cards.letterbox(false);
    G.sys.objectives.clear();
  }

  function snapshot(beatId) {
    const sv = G.sys.survival;
    const previous = G.save.data.cp;
    G.save.data.cp = { beat: beatId, thirst: sv.thirst, sips: sv.sips === Infinity ? -1 : sv.sips, flags: { ...G.state.flags } };
    if (previous?.beat === beatId && previous.step !== undefined) G.save.data.cp.step = previous.step;
  }

  /**
   * p2_fix2 F1: the chapter's code (a lazy chunk) is required like its models. A failed fetch shows the same prompt (Retry; the
   * connection coming back retries by itself) and asks loadChapter(n) again — never the rejection captured at the start. When a
   * retry fails too (an engine that keeps the failed module record, as Chromium does, or a 404: a new deploy removed the chunks)
   * the page reloads once (sessionStorage guard, cleared when a chapter's code arrives or the connection comes back, so it cannot
   * loop): the save already points at the chapter, «أكمل الرحلة» resumes it. 'fatal' stays for real crashes.
   * Called only while the code is missing (startChapter's `code()`): a chapter whose code is here awaits one resolved promise, as before.
   * @returns {Promise<boolean>} true = the code is here (false: superseded, or the page is reloading)
   */
  async function chapterCode(n, my) {
    for (let tries = 0; ; tries++) {
      try { await loadChapter(n); return my === token; }
      catch (e) { if (my !== token) return false; console.warn('[director] chapter code failed', e); }
      const s = session();
      if (tries > 0 && s && !s.getItem(RELOAD_KEY)) { s.setItem(RELOAD_KEY, '1'); location.reload(); return false; }
      if (G.state.mode !== 'loading') { G.setMode('loading'); setFade(1); G.ui.loading.show(true); }   // (a cached level shows no loading screen)
      await new Promise(res => {
        const online = () => { const s2 = session(); if (s2) s2.removeItem(RELOAD_KEY); G.ui.loading.problem(null); res(); };
        if (typeof window !== 'undefined') window.addEventListener('online', online, { once: true });
        G.ui.loading.problem(G.t('ui.loadFail'), { retry: G.t('ui.loadRetry') }, () => { if (typeof window !== 'undefined') window.removeEventListener('online', online); res(); });
      });
      if (my !== token) return false;
    }
  }

  // ---------------------------------------------------------------------------------------- p4_stable PF-01 / PF-05: files
  // A chapter starts when its start-critical files are here: every model, texture and sound of its groups EXCEPT the music, which
  // streams in behind the story (audio.music() starts a track when its file arrives). The rest of each group follows in the
  // background, then the next chapter's files. Items are shared with G.assets' group loads (one fetch per item).
  const LOADER = { model: 'loadModel', texture: 'loadTexture', audio: 'loadAudio' };
  /** [kind, id] of a manifest group: its start-critical items (later = false) or the ones that may arrive after the start */
  function groupItems(name, later = false) {
    const g = (G.assets.manifest.groups || {})[name] || {}, out = [];
    for (const id of g.models || []) if (!later) out.push(['model', id]);
    for (const id of g.textures || []) if (!later) out.push(['texture', id]);
    for (const id of g.audio || []) if (/^music_/.test(id) === later) out.push(['audio', id]);
    return out;
  }
  /** load these groups' start-critical items (models / textures 4 at a time, in order; sounds all at once); → the ones that failed
   *  [{kind, id}]. P6-SOUND: a group's sounds are many small files (common 71, ch1 45): one request round for all of them instead
   *  of one round trip per 4 files (11 extra round trips before chapter 1 when it was not prefetched) */
  async function criticalFiles(groups, force, onProgress) {
    const items = [], seen = new Set();
    for (const g of groups) for (const it of groupItems(g)) { const k = it[0] + ':' + it[1]; if (!seen.has(k)) { seen.add(k); items.push(it); } }
    let next = 0, n = 0; const total = items.length || 1;
    const done = () => { n++; if (onProgress) onProgress(n / total); };
    const heavy = items.filter(it => it[0] !== 'audio');
    const worker = async () => { while (next < heavy.length) { const [k, id] = heavy[next++]; await G.assets[LOADER[k]](id, force); done(); } };
    await Promise.all([...items.filter(it => it[0] === 'audio').map(it => G.assets.loadAudio(it[1], force).then(done)), ...Array.from({ length: Math.min(4, heavy.length) }, worker)]);
    const bad = new Set(G.assets.failed.map(f => f.kind + ':' + f.id));
    return items.filter(([k, id]) => bad.has(k + ':' + id)).map(([kind, id]) => ({ kind, id }));
  }
  let prefetching = Promise.resolve();
  /** background download, one group after another: each group's start-critical files, then the rest of it (its music) */
  function prefetch(groups) {
    const list = groups.filter(Boolean);
    prefetching = prefetching.then(async () => { for (const g of list) { await criticalFiles([g], false); await G.assets.loadGroup(g); } }).catch(() => {});
    return prefetching;
  }

  /** abort a fail transition that is still running: it must not touch the UI of whatever starts next */
  function cancelFail() {
    if (!failScope) return;
    failScope.abort(); failScope = null;
    G.ui.cards.hide(); G.input.unlock('fail');
  }

  async function runBeat(ch, n, i, cold, my, one, resumedChoices) {
    const beat = ch.beats[i];
    if (G.assets.failed.length) G.assets.retryFailed();            // models/sounds that failed earlier: try again (backoff-gated)
    const sc = createScope('beat:' + beat.id);
    G.scope = sc;
    cur = { ch, n, i, beat, scope: sc, one };
    G.state.chapter = n; G.state.beat = beat.id;
    const sd = G.save.data; sd.chapter = n; sd.beat = beat.id; sd.done = false;   // a journey with a checkpoint exists again
    sd.unlocked = Math.max(sd.unlocked || 1, storyPos(n) + 1);   // review: the chapter being played is always open in chapter select (deployed v2 saves mid-ch1)
    try {
      if (cold) {
        teardown(); G.setPaused(false); setFade(1);
        if (sd.cp && sd.cp.beat === beat.id) {                       // restore the checkpoint taken when this beat first started
          G.sys.survival.set({ thirst: sd.cp.thirst, sips: sd.cp.sips < 0 ? Infinity : sd.cp.sips });
          G.state.flags = Object.assign({}, FLAG_DEFAULTS, sd.cp.flags);
        }
        G.events.emit('beat:reset');
      }
      snapshot(beat.id);
      if (resumedChoices) sd.cp.choices = resumedChoices;
      G.save.commit(); G.net.checkpoint(n, i);
      if (cold && recapNext) { recapNext = false; await recap(n, beat.id); }   // p4_combat E4-06: over black, before the beat starts
      // a beat with `startBlack` opens on its own (title card / cinematic): no HUD, no automatic fade-in
      G.setMode(beat.startBlack && cold ? 'cine' : 'play');
      G.events.emit('beat:start', { chapter: n, beat: beat.id, resumed: cold });
      if (beat.enter) beat.enter(G, L, { resumed: cold, cold, flags: G.state.flags });
      // p5_smooth S6: a cold start stages the beat under the black fade, outside the frame loop: draw what it staged once now (new
      // materials' first use, geometry uploads — prewarm.drawAll), so the first frame of play does not pay for it (raid wave 3: 9.4 ms)
      if (cold && G.prewarm && G.prewarm.drawAll && !G.opts.test) G.prewarm.drawAll();
      if (cold) { await sc.sleep(0.05); if (!beat.startBlack) await d.fade(false, 0.9); }
      await beat.run(G, L, d);
      sc.end();
      G.events.emit('beat:end', { chapter: n, beat: beat.id });
      return 'done';
    } catch (e) {
      sc.abort();
      if (e instanceof BeatAbort || my !== token) return 'aborted';
      console.error(`[director] beat "${beat.id}" crashed`, e);
      G.events.emit('beat:error', { beat: beat.id, error: String(e && e.stack || e) });
      return 'error';
    } finally {
      if (G.scope === sc) G.scope = G.rootScope;
      if (my === token) teardown();
    }
  }

  /** Start (or jump to) a chapter. beatId = start cold at that beat. `one` (runOne): play only that beat, then hand control back. */
  async function startChapter(n, beatId = null, one = null, resumedChoices = null) {
    const my = ++token;
    cancelFail();
    if (solo !== one) { if (solo) solo.resolve('aborted'); solo = one; }   // any other start supersedes a beat run on request
    if (cur) { cur.scope.abort(); cur = null; }
    G.scope = G.rootScope;
    const ch = one && one.def || CHAPTERS[n - 1];
    if (!ch) return one ? one.resolve('error') : finish();
    G.state.chapter = n;
    loadChapter(n).catch(() => {});                      // p2_pacing: the chapter's code (a lazy chunk) arrives while the level loads
    const code = () => (ch.beats ? Promise.resolve(true) : chapterCode(n, my));   // p2_fix2 F1: asked again when missing, never a stale promise
    try {
      const key = ch.id;
      if (standInStale) loadedKey = null;               // rebuild even the cached level: the real model is here now
      if (loadedKey !== key) {
        G.setMode('loading'); setFade(1);
        G.ui.loading.show(true); G.ui.loading.set(0.02);
        const groups = ['common', ch.assets || ch.id];
        for (;;) {
          // a load the player is waiting for retries failed items at once (the backoff is for the automatic background retries);
          // p4_stable PF-05: only the start-critical files are waited for — the music arrives behind the story
          const failed = await criticalFiles(groups, true, p => G.ui.loading.set(0.02 + p * 0.83));
          if (my !== token) return;
          const lost = failed.filter(f => f.kind === 'model');
          if (!lost.length || fast() || rebuildQuiet) break;   // tests/fast runs and quiet rebuilds carry on with stand-ins
          // required models are missing: do not pretend the bar is full — say so and let the player retry or go on with stand-ins
          const again = await new Promise(res => {
            const online = () => { G.ui.loading.problem(null); res(true); };           // the connection is back: retry by itself
            if (typeof window !== 'undefined') window.addEventListener('online', online, { once: true });
            G.ui.loading.problem(G.t('ui.loadFail'), { retry: G.t('ui.loadRetry'), skip: G.t('ui.loadSkip') }, v => { if (typeof window !== 'undefined') window.removeEventListener('online', online); res(v); });
          });
          if (my !== token) return;
          if (!again) { G.events.emit('assets:standins', { ids: lost.map(f => f.id) }); break; }
          G.ui.loading.set(0.02);
        }
        standInStale = false; rebuildQuiet = false;
        G.world.level.unload();
        L = await G.world.level.load(ch.level);
        if (my !== token) return;
        if (!(await code()) || my !== token) return;
        if (ch.sky) G.world.sky.setPreset(ch.sky, { duration: 0 });
        if (ch.lst !== undefined && G.world.sky.stars) G.world.sky.stars.setLST(ch.lst, { duration: 0 });
        // P6-ANIMALS (critique H1): the chapter's static hero list — its skinned animal bodies made now, at level load, behind the cover
        // (prewarm draws them once; before setup: a chapter's own hero, ch1's ridge wolf, uses the loaded module); every other animal stays on the crowd body for the whole level
        const H = ch.heroes || {};
        try { await Promise.all([H.camels && G.actors.camels.heroes(H.camels), H.wolves && G.actors.wolves.prepare(H.wolves)]); }
        catch (e) { console.warn('[director] heroes', e); }                    // (a lost chunk: the crowd bodies serve)
        if (my !== token) return;
        loadedKey = key;
        if (ch.setup) ch.setup(G, L);
        G.ui.loading.set(0.92);
        // compile every program before the first frame is shown (no hitches in play). p4_stable PF-02: with throwaways of every
        // model of the chapter's groups in view (prewarm.js); compileAsync first (parallel links where the browser can), then the
        // first tick draws it all once behind the cover; then every texture is uploaded and the throwaways go
        const warm = G.prewarm ? await G.prewarm.stage(groups, () => my !== token) : null;
        try { if (G.renderer.compileAsync && !G.opts.test) await G.renderer.compileAsync(G.scene, G.camera); if (my === token) G.loop.tick(1 / 60); } catch (e) { console.warn('[director] warm-up skipped', e); }
        if (warm) warm.finish();
        if (my !== token) return;
        G.ui.loading.set(1); G.ui.loading.show(false);
        // the rest of this chapter's files (its music), then the next chapter's files, download in the background (story order)
        const nn = nextChapter(n), next = nn ? CHAPTERS[nn - 1] : null;
        prefetch([...groups, next ? next.assets || next.id : null]); if (next) loadChapter(nn).catch(() => {});
      }
      if (!(await code()) || my !== token) return;
      G.ui.loading.show(false);
      { const s = session(); if (s) s.removeItem(RELOAD_KEY); }   // the code arrived: a later lost chunk may reload once again
      let i = beatId ? ch.beats.findIndex(b => b.id === beatId) : 0;
      if (i < 0) { if (one) return one.resolve('error'); i = 0; }   // (S1-WORLD: a beat asked for by a wrong id is an error, not beat 0)
      const sd = G.save.data; const sv = ch.survival || { thirst: 100, sips: 0, drain: false };
      const hasCp = sd.cp && sd.cp.beat === ch.beats[i].id;
      if (!hasCp) { G.sys.survival.set({ thirst: sv.thirst, sips: sv.sips }); G.state.flags = Object.assign({}, FLAG_DEFAULTS, sd.flags || {}); }
      G.sys.survival.set({ drain: !!sv.drain });
      let cold = true; let crashes = 0;
      while (i < ch.beats.length) {
        if (my !== token) return;
        const outcome = await runBeat(ch, n, i, cold, my, one, ch.beats[i].id === beatId ? resumedChoices : null);
        if (outcome === 'aborted') return;
        if (one) { cur = solo = null; return one.resolve(outcome); }   // S1-WORLD: one beat, then control goes back to world mode
        if (outcome === 'error') { if (++crashes > 1) { crashes = 0; i++; } cold = true; continue; }   // retry once cold, then skip the beat
        crashes = 0; cold = false; i++;
        if (standInStale && i < ch.beats.length) {       // a failed model arrived meanwhile: restart cold on the next beat with a rebuilt level
          snapshot(ch.beats[i].id); loadedKey = null; rebuildQuiet = true;
          await G.rootScope.tween(fast() ? 0.01 : 0.45, k => setFade(Math.max(fadeAlpha, k)));   // fade out before the rebuild cut
          if (my !== token) return;
          return startChapter(n, ch.beats[i].id);
        }
      }
      if (my !== token) return;
      cur = null;
      G.events.emit('chapter:end', { chapter: n });
      const nn = nextChapter(n);                        // story order (ORDER); unlocked counts story positions (save v2)
      sd.unlocked = Math.max(sd.unlocked || 1, storyPos(nn || n) + 1);
      sd.flags = { ...G.state.flags };
      if (nn) { sd.chapter = nn; sd.beat = null; sd.cp = null; G.save.commit(); startChapter(nn); }
      else finish();
    } catch (e) {
      if (e instanceof BeatAbort) return;
      console.error('[director] chapter failed', e);
      G.events.emit('fatal', { error: String(e && e.stack || e) });
    }
  }

  function finish() {
    const sd = G.save.data; sd.done = true; sd.finished = true; sd.beat = null; sd.cp = null; sd.chapter = LAST_CHAPTER; sd.flags = { ...G.state.flags }; G.save.commit(); G.net.complete();
    cur = null; G.scope = G.rootScope;
    G.setMode('end');
    G.events.emit('game:end', { flags: G.state.flags, stats: sd.stats });
  }

  function restartBeat() {
    if (!cur) return Promise.resolve();
    if (typeof __COUNTS__ !== 'undefined' && __COUNTS__) G.net.retry?.();
    return startChapter(cur.n, cur.beat.id, cur.one);
  }

  /**
   * S1-WORLD (study §5.5 (ب)): run ONE beat on request and hand control back — world mode's door into the story.
   * `chapter`: a story chapter number (its level, code, heroes and setup load as the chain loads them) or a chapter-like def
   * { id, index, level, assets?, heroes?, setup?, sky?, lst?, survival?, beats } (a world region's own beats). Loads the level when
   * another one is up, starts the beat cold → Promise 'done' | 'error' (no such chapter or beat id; no `chapter`) | 'aborted'
   * (another start or stop() came first). A fail or
   * «أعد المشهد» restarts the same beat (the promise follows it; the beat's checkpoint — thirst, flags — is restored as in the chain).
   * Never goes on to the next beat or chapter, never finishes the story. Its progress writes go to G.save as the chain's do: in the
   * world entry that is world mode's in-memory save (systems/world.js), so the story save is never written there.
   * The chapter chain (startChapter) stays the default path, unchanged for the story entry.
   */
  function runOne(id, { chapter = 0 } = {}) {
    return new Promise(resolve => startChapter(chapter.index || chapter, id, { def: chapter.beats && chapter, resolve }));
  }

  function failAndRestart(textKey) {
    if (!cur) { const r = Promise.reject(new BeatAbort()); r.catch(() => {}); return r; }
    const n = cur.n, id = cur.beat.id, one = cur.one; const my = ++token;
    cur.scope.abort(); cur = null; G.scope = G.rootScope;
    cancelFail();
    G.save.data.stats.retries = (G.save.data.stats.retries || 0) + 1;
    G.input.lock('fail');
    G.events.emit('beat:fail', { beat: id, textKey });
    // the transition runs in its own scope and owns every card/fade write it makes: when anything else starts (continue after
    // quitting to the title, another chapter jump, a second failure) cancelFail() aborts it and it never touches the UI again
    const fs = G.rootScope.child('fail'); failScope = fs;
    (async () => {
      const from = fadeAlpha;
      try {
        await fs.tween(fast() ? 0.05 : 0.7, k => setFade(from + (1 - from) * k));
        // p1_ui UX-06: the line stays for its reading time (≥ 2.6 s, +0.3 s a word) and a tap goes on after 1 s
        const txt = textKey ? G.t(textKey) : '', hold = fast() ? 0.05 : Math.max(2.6, 1.2 + 0.3 * (txt.match(/\S+/g) || []).length);
        if (textKey) G.ui.cards.show({ num: '', title: '', sub: txt, more: fast() ? '' : G.t('ui.tapContinue') });
        let ft = 0; await fs.task(dt => { ft += dt; return ft >= hold || (ft > 1 && G.input.pressed('skip')) ? true : undefined; });
      } catch (e) { if (!(e instanceof BeatAbort)) console.error('[director] fail transition', e); }
      if (failScope !== fs || my !== token) return;                // superseded: cancelFail() already cleaned up
      failScope = null; G.ui.cards.hide(); G.input.unlock('fail');
      startChapter(n, id, one);
    })();
    const r = Promise.reject(new BeatAbort('beat failed: ' + (textKey || ''))); r.catch(() => {});
    return r;
  }

  /** Quit to title: cancel everything, keep the save. */
  function stop() {
    token++;
    cancelFail();
    if (solo) solo.resolve('aborted'); solo = null;
    if (cur) { cur.scope.abort(); cur = null; }
    G.scope = G.rootScope;
    teardown(); setFade(0);                                        // the title backdrop must not sit under a half-finished fade
  }

  G.events.on('survival:collapse', e => {
    // P7-TIMING (sheet F2): he falls — Dhari's fall clip (player.knockdown), whose hips impact sounds — under the fail card
    const pl = G.actors.player; if (pl && pl.knockdown && pl.mode !== 'down' && !pl.mounted) { const p = pl.knockdown(1.5, { slide: 0 }); if (p && p.catch) p.catch(() => {}); }   // (up again before the card ends)
    if (!cur) return;
    const key = (e && e.textKey) || (G.state.flags.ration !== 'self' ? 'fail.thirst.giver' : 'fail.thirst.self');
    failAndRestart(key);
  });

  return {
    startChapter, restartBeat, stop, failAndRestart, d, prefetch, runBeat: runOne,
    resumeChapter() {
      const { chapter, beat, cp } = G.save.data;
      return startChapter(chapter, beat, null, cp?.beat === beat ? cp?.choices : null);
    },
    get current() { return cur ? { chapter: cur.n, beat: cur.beat.id, index: cur.i, beatDef: cur.beat } : null; },
    get level() { return L; },
    get chapters() { return CHAPTERS; },
    /** forget the loaded level (forces a reload on the next startChapter) */
    invalidateLevel() { loadedKey = null; },
    update(dt) { if (cur && G.state.mode !== 'loading') G.save.data.stats.playSeconds += dt; },
  };
}
