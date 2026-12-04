/**
 * HUD — read-only view of game state. World-tracking things move by transform only; DOM is written on change.
 * p5_smooth S3: no layout read after a DOM write in the same frame. Every read happens in hud.measure() (G.ui.early, first in the
 * tick, before anything writes: the geometry the browser laid out after the last frame), and only when something changed — the
 * strip's size on a resize / text-size change / its showing, the dialogue panel's height when a line changes, the pill's free spot
 * when it has to be placed (on change and 4× a second). A CSS restart (toast, subtitle, hint pulse) re-adds its class next frame.
 */
import { Vector3 } from 'three';
import { bearingDeg, pointOf, clamp, DEG } from '../core/math.js';
import { arDigits } from '../core/strings.js';
import { h, icon, flag, mover, fader, texter, numAttr, ring, pop, nextFrame } from './dom.js';
import { ICONS, SPEAKER } from './art.js';

const PPD = 4;                         // strip pixels per degree
const _v = new Vector3(), _e = { x: 0, y: 0 }, _sd = new Vector3();
const wrap180 = a => { a = (a + 180) % 360; if (a < 0) a += 360; return a - 180; };

/** point on the (inset) screen rectangle in the direction `rel` degrees clockwise from straight up */
function edgePos(rel, w, hh, m, out) {
  const s = Math.sin(rel * DEG), c = -Math.cos(rel * DEG), hw = w / 2 - m, hy = hh / 2 - m;
  const k = 1 / Math.max(Math.abs(s) / hw, Math.abs(c) / hy, 1e-6);
  out.x = w / 2 + s * k; out.y = hh / 2 + c * k; return out;
}

/** a prompt's gesture icon from its key (p1_ui UX-07): narrative prompts and keyboard wordings get none */
function glyphOf(key) {
  if (/\.kb$/.test(key)) return '';
  if (/\.(move|walk|run|ride|trot|pace)$/.test(key)) return 'thumb';
  if (/\.(look|turn|dwell)$/.test(key)) return 'swipe';
  if (/\.(hold|steady|eye|firasa|drink|brace|sky|qata|count|hang|light)$/.test(key)) return 'hold';
  if (/\.(swing|tap|use|talk|press)$/.test(key)) return 'tap';
  return '';
}
/** overlap area of two rects {l,t,r,b} */
const ovArea = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));

export function createHud(G, root, ctx) {
  const { t } = ctx;
  const el = h('div', 'hud off', root);
  const vis = ctx.vis;

  // ---- vignettes (behind everything)
  const vigF = h('div', 'vig firasa', el), vigT = h('div', 'vig thirst', el);
  const setVigF = fader(vigF), setVigT = fader(vigT), pulseT = flag(vigT, 'pulse');

  // ---- objective + hint
  const objW = h('div', 'obj', el), objBox = h('div', 'o none', objW);
  icon(ICONS.diamond, '', objBox);
  const objCopy = h('div', 'o-copy', objBox), objTx = h('span', '', objCopy);
  const guardRead = h('div', 'guard-read hidden', objCopy), guardHits = h('span', 'guard-hits', guardRead);
  const guardMastery = h('span', 'guard-mastery', guardRead), guardLost = flag(guardMastery, 'lost');
  const guardHidden = flag(guardRead, 'hidden', true), guardBox = flag(objBox, 'guard-active');
  guardRead.setAttribute('role', 'status'); guardRead.setAttribute('aria-atomic', 'true');
  const hintEl = h('div', 'hint', objW), hintOn = flag(hintEl, 'on'), hintL2 = flag(hintEl, 'l2');
  // S3: a text change moves what the prompt pill keeps clear of: the rects are read again (next frame) only then
  let objLast = null, hintLast = null, occDirty = true;
  const setObj = s => { if (s !== objLast) { objLast = s; objTx.textContent = s; occDirty = true; } };
  const setHint = s => { if (s !== hintLast) { hintLast = s; hintEl.textContent = s; occDirty = true; } };
  objW.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); const O = G.sys.objectives; if (O && O.poke) O.poke(); });
  let lastObjKey = null, evHint = null, evHintT = 0;
  let guardShown = false, guardHitCount = -1, guardNeed = -1, guardClean = null, guardCopy = '';
  let guardNote = '', guardNoteUntil = 0, guardNoteAttempt = 0;
  const guardRun = () => {
    const run = G.sys.world?.progress?.camp?.active;
    return G.state.beat === 'w_camp_guard' && run?.id === 'guard' && !run.deferred ? run : null;
  };
  const guardRemaining = left => t(left === 1 ? 'w.camp.guard.remainingOne' : left === 2 ? 'w.camp.guard.remainingTwo' : 'w.camp.guard.remainingMany', { n: left });
  function guardFeedback(text) {
    const run = guardRun(); if (!run) return;
    guardNote = text; guardNoteUntil = G.time.now + 1.6; guardNoteAttempt = run.attemptId;
  }
  function resetGuardRead() {
    guardNoteUntil = 0; guardCopy = null; guardHitCount = guardNeed = -1; guardClean = null;
    guardShown = false; guardHidden(true); guardBox(false); occDirty = true;
  }
  G.events.on('wolf:repelled', e => {
    if (!e?.responsive || e.kick || !guardRun()) return;
    const left = Math.max(0, e.required - e.hits);
    guardFeedback(e.final ? t('w.camp.guard.driven') : t('w.camp.guard.hitRemaining', { left: guardRemaining(left) }));
  });
  G.events.on('wolf:evaded', e => {
    if (e?.responsive && guardRun()) guardFeedback(t('w.camp.guard.evaded'));
  });
  function updateGuardRead(objective) {
    const run = guardRun(), saving = objective?.key === 'w.camp.saveGoal' || objective?.key === 'w.camp.checkpointGoal';
    const show = !!run && !!objective && !saving;
    if (show !== guardShown) { guardShown = show; guardHidden(!show); guardBox(show); occDirty = true; }
    if (!show) { guardHitCount = guardNeed = -1; guardClean = null; guardCopy = null; if (!run) guardNoteUntil = 0; return; }
    const duel = G.actors.wolves?.duelState;
    const active = duel?.active && duel.responsive, hits = active ? duel.hits : -1, required = active ? duel.required : -1;
    const notice = guardNoteAttempt === run.attemptId && G.time.now < guardNoteUntil ? guardNote : '';
    if (hits !== guardHitCount || required !== guardNeed || notice !== guardCopy) {
      guardHitCount = hits; guardNeed = required; guardCopy = notice;
      const left = Math.max(0, required - hits);
      guardHits.textContent = notice || (required > 0 ? left ? guardRemaining(left) : t('w.camp.guard.driven') : '');
      occDirty = true;
    }
    const clean = !run.errors && !run.damage && !run.assisted;
    if (clean !== guardClean) {
      guardClean = clean; guardLost(!clean);
      guardMastery.textContent = t(clean ? 'w.camp.guard.masteryLive' : 'w.camp.guard.masteryLost');
      occDirty = true;
    }
  }

  // ---- horizon strip
  const strip = h('div', 'strip off', el), trk = h('div', 'trk', strip); h('div', 'mid', strip);
  for (let a = 0; a < 1080; a += 15) {
    const d = a % 360, tk = h('div', 'tk' + (d % 45 === 0 ? ' m' : ''), trk); tk.style.left = a * PPD + 'px';
    const lab = d === 0 ? 'ش' : d === 90 ? 'ق' : d === 180 ? 'ج' : d === 270 ? 'غ' : '';
    if (lab) { const c = h('div', 'cd' + (d === 0 ? ' n' : ''), trk, lab); c.style.left = a * PPD + 'px'; }
  }
  const moveTrk = mover(trk), setStrip = flag(strip, 'off', true), setLite = flag(strip, 'lite'), setDim = flag(strip, 'dim');
  let stripLite = false, stripB = NaN, skyT = 0;   // p1_ui و٣: paper band under a dark sky · the heading the strip shows (smoothed)
  let stripW = 0, stripTop = 0, stripDirty = true, dlgH = 0;   // S3: measured in hud.measure() (strip size / position, dialogue panel height)
  /** relative luminance of the sky right behind the strip: the dome's own horizon→zenith mix along the camera ray through the strip */
  function skyLumAtStrip() {
    const u = G.world.sky && G.world.sky.uniforms; if (!u || !u.uZenithColor) return 0.3;
    _sd.set(0, 1 - 2 * (stripTop + 20) / G.stage.h, 0.5).unproject(G.camera).sub(G.camera.position).normalize();
    const zc = u.uZenithColor.value, hc = u.uHorizonColor.value, k = _sd.y > 0 ? Math.pow(_sd.y, 0.42) : 0, g = _sd.y > 0 ? 1 : 0.82;
    return g * (0.2126 * (hc.r + (zc.r - hc.r) * k) + 0.7152 * (hc.g + (zc.g - hc.g) * k) + 0.0722 * (hc.b + (zc.b - hc.b) * k));
  }
  const marks = [];
  for (let i = 0; i < 8; i++) {
    const m = h('div', 'mk', strip); const ic = h('span', '', m); const d = h('b', '', m);
    marks.push({ el: m, ic, mv: mover(m), edge: flag(m, 'edge'), txt: texter(d), shown: flag(m, 'hidden', true), icon: '' });
  }
  const _mp = { x: 0, z: 0 };
  function markAt(i, n, list, isMap, keys) { return isMap ? list.get(keys[i]) : list[i]; }

  // ---- world markers
  const steady = h('div', 'ring-w', el); h('div', 'halo', steady);
  const sRing = ring(steady, '', 44, 5), sMove = mover(steady), sOn = flag(steady, 'on'), sTense = flag(steady, 'tense');
  const wm = h('div', 'wmark', el); icon(ICONS.diamond, '', wm); const wmMove = mover(wm), wmOn = flag(wm, 'on');
  const ret = h('div', 'reticle', el), rRing = ring(ret, '', 52, 4), rOn = flag(ret, 'on');

  // ---- gust
  const gust = h('div', 'gust', el), flash = h('div', 'flash', el), setFlash = fader(flash);
  const streaks = []; let gustSign = 1, gustFlip = 0;
  for (let i = 0; i < 9; i++) {
    const s = h('i', '', gust); s.style.top = (8 + i * 10.5) + '%'; s.style.width = (150 + (i * 53) % 190) + 'px';
    streaks.push({ el: s, ph: (i * 0.37) % 1, sp: 0.9 + (i * 0.23) % 0.8, a: 0.35 + (i * 0.17) % 0.5, mv: mover(s), op: fader(s) });
  }
  let warnT = 0, warnTot = 1, gustT = 0, gustTot = 1, flashT = 0, gustOn = false;
  G.events.on('weather:gustWarn', e => {
    const cam = G.actors.cam, d = e.dir || { x: 0, z: 1 }, y = cam ? cam.yaw : 0;
    gustSign = (d.x * -Math.cos(y) + d.z * Math.sin(y)) >= 0 ? 1 : -1;
    warnTot = Math.max(0.3, e.in || 1.5); warnT = warnTot; gustT = 0;
  });
  G.events.on('weather:gust', e => { gustTot = gustT = Math.max(0.4, (e && e.duration) || 1.5); warnT = 0; flashT = 0.45; ctx.vib(35); });

  // ---- ripple / glint
  const rip = h('div', 'ripple', el); h('i', '', rip); h('i', '', rip); h('i', '', rip);
  const ripAr = h('span', 'ar', rip); icon(ICONS.arrow, '', ripAr);
  const ripMove = mover(rip), ripOn = flag(rip, 'on'), ripArrow = flag(rip, 'arrow');
  let ripFn = null, ripAsArrow = false;
  const glints = [];
  for (let i = 0; i < 4; i++) { const g = h('div', 'glint', el); icon(ICONS.suhail, '', g); glints.push({ el: g, t: 0, b: 0, mv: mover(g), op: fader(g) }); }

  // ---- toasts: their own layer above the HUD (p1_ui UX-01 / C3-17 / bark overlap). Timers run in every mode on sim time, so a
  //      line never freezes behind a dialogue or a cinematic and comes back out of context. A speaker's bark never shares the screen
  //      with an open dialogue (dropped). Narration carried into a dialogue moves above its panel (C5-08). A spent toast is
  //      emptied after its fade, so it takes no room in the stack and holds no stale text.
  const toastW = h('div', 'toasts off', root), slots = [];
  for (let i = 0; i < 2; i++) slots.push({ el: h('div', 'toast', toastW), t: 0, clr: 0, on: null, bark: false, load: false });
  slots.forEach(s => { s.on = flag(s.el, 'on'); s.onT = () => { if (s.t > 0) s.on(true); }; });   // S3: onT re-adds 'on' next frame
  const twOff = flag(toastW, 'off', true), twDlg = flag(toastW, 'over-dlg'), setDlgH = numAttr(toastW, '--dlg-h', 1, true, 'px');
  const cutToast = s => { s.t = 0; s.clr = 0; s.el.classList.add('cut'); s.on(false); s.el.textContent = ''; occDirty = true; };
  // ---- cinematic subtitles and the «تجاوز» chip (p1_ui UX-01 / P1-04): a voice sent during a cinematic is a subtitle over it
  const cineW = h('div', 'cine-ui', root);
  const sub = h('div', 'sub', cineW), subNm = h('span', 'nm', sub), subTx = h('span', 'tx', sub), subOn = flag(sub, 'on');
  const chip = h('div', 'skip-chip', cineW), chipTx = h('span', '', chip); icon(ICONS.next, '', chip); const chipOn = flag(chip, 'on');
  let subT = 0, chipKey = null;
  const subOnT = () => { if (subT > 0 && G.state.mode === 'cine') subOn(true); }, pulseOn = () => objBox.classList.add('pulse');
  const promptEl = h('div', 'prompt-w', el), glyphEl = h('span', 'gl', promptEl), promptTx = h('span', 'tx', promptEl), pOn = flag(promptEl, 'on');
  const pNoGlyph = flag(promptEl, 'nogl');
  let pKind = 'C', rideLesson = false, pDirty = false, pT = 0, pNew = false, pAge = 0, pG = '', pTx = '';   // pG / pTx: the text the pill shows once placed
  const countEl = h('div', 'count', el), setCountOp = fader(countEl), setCountTx = texter(countEl);
  const dlgUp = () => G.state.mode === 'dialogue' || !!ctx.dlgOn;
  const words = s => (String(s || '').trim().match(/\S+/g) || []).length;

  const hud = {
    el, vis,
    toast(msg, seconds = 3.5, { sticky = false } = {}) {   // sticky: a system notice (save failed, stand-ins) — its time runs only while it can be seen
      const who = msg && typeof msg === 'object' ? msg.who : null, text = typeof msg === 'string' ? msg : (msg && msg.text) || '';
      if (G.state.mode === 'cine') {                        // one subtitle at a time, held for its reading time
        subNm.textContent = (msg && msg.name) || ''; subTx.textContent = text; sub.style.setProperty('--plate', (who && SPEAKER[who]) || '');
        subT = Math.max(seconds, 1.2 + 0.3 * words(text)); sub.classList.remove('cut'); subOn(false); nextFrame(subOnT);
        return;
      }
      if (who && dlgUp()) return;                           // ambient chatter never talks over an open dialogue
      let s = slots.find(x => x.t <= 0);
      if (!s) { s = slots[0].t <= slots[1].t ? slots[0] : slots[1]; }
      s.el.textContent = ''; s.el.style.setProperty('--plate', '');
      if (typeof msg === 'string') s.el.textContent = msg;
      else {
        if (msg.who && SPEAKER[msg.who]) s.el.style.setProperty('--plate', SPEAKER[msg.who]);
        if (msg.name) h('span', 'nm', s.el, msg.name);
        s.el.appendChild(document.createTextNode(msg.text || ''));
      }
      // keep slot order stable: newest at the bottom
      toastW.appendChild(s.el); const i = slots.indexOf(s); slots.splice(i, 1); slots.push(s);
      s.bark = !!who; s.load = G.state.mode === 'loading'; s.sticky = sticky; s.el.classList.remove('cut');
      s.t = Math.max(0.5, seconds); s.on(false); nextFrame(s.onT); pDirty = true; occDirty = true;
    },
    prompt(key, glyph) {
      if (key && /(^|\.)skip$/.test(key)) { chipKey = key; chipTx.textContent = t(key); return; }   // the cinematic's skip label
      if (!key) { pOn(false); pShown = false; pWait = false; chipKey = null; return; }
      const g = glyph !== undefined ? glyph : glyphOf(key), tx = t(key);
      rideLesson = key === 'c1_ride.prompt.ride' || key === 'c1_ride.prompt.trot';
      pG = g; pTx = tx;                                     // fix (review 2): the pill takes the new text when it is placed for it
      pKind = g === 'thumb' ? 'L' : g === 'swipe' ? 'R' : 'C'; pDirty = true; pNew = true; pShown = true;
      measFill(!g, tx); pWait = true;                       // S3: shown once placed (next frame, from the copies' measured sizes)
    },
    count(n) {
      if (n === null || n === undefined) { setCountOp(0); return; }
      setCountTx(arDigits(n)); setCountOp(1);
      pop(countEl, [{ transform: 'translate(-50%,-50%) scale(1.7)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }], 260);
    },
    ripple(fn, opts) { ripFn = typeof fn === 'function' ? fn : null; ripAsArrow = !!(opts && opts.arrow); if (!ripFn) ripOn(false); },
    glint(bearing) {
      let g = glints.find(x => x.t <= 0) || glints[0];
      g.t = 1.2; g.b = bearing;
    },
    show(v) {
      if (!v) return;
      if ('eye' in v) vis.eye = !!v.eye; if ('water' in v) vis.water = !!v.water; if ('strip' in v) { if (vis.strip !== !!v.strip) stripDirty = true; vis.strip = !!v.strip; }
      setStrip(!vis.strip);
    },
    pulseHint() { objBox.classList.remove('pulse'); nextFrame(pulseOn); },
  };
  G.events.on('hint:show', e => {
    const lvl = e.level || 1;
    if (evHintT > 0 && evHint && evHint.level > lvl) { evHintT = 9; return; }   // a poke refreshes the stronger hint instead of replacing it
    evHint = { key: e.key, text: e.text, level: lvl }; evHintT = 9;
  });
  let evObjKey = null;   // a poke re-emits objective:set with the same key: keep the event hint then
  G.events.on('objective:set', e => { const k = e && e.key; if (k !== evObjKey) evHintT = 0; evObjKey = k; });
  G.events.on('objective:done', () => { evHintT = 0; evObjKey = null; });
  G.events.on('objective:set', e => { evHint = null; hud.pulseHint(); });
  G.events.on('firasa:ping', e => { if (e && e.bearing !== undefined) hud.glint(e.bearing); });
  G.events.on('wolf:telegraph', e => {
    const p = G.actors.player && G.actors.player.pos; if (!p || e.x === undefined) return;
    // In the guard duel the body warns first, and the thumb cue belongs to the leap.
    // Keep the old direction glint only when that warning is outside the view.
    if (guardRun() && G.actors.wolves?.duelState?.responsive) {
      _v.set(e.x, G.world.terrain.heightAt(e.x, e.z) + 0.7, e.z).project(G.camera);
      if (_v.z <= 1 && Math.abs(_v.x) < 0.88 && Math.abs(_v.y) < 0.9) return;
    }
    hud.glint(bearingDeg(Math.atan2(e.x - p.x, e.z - p.z)));
  });
  G.events.on('steady:stage', () => ctx.vib(12));
  G.events.on('steady:start', () => ctx.vib(10));

  const _gp = { x: 0, y: 0 }, _pp = { x: 0, y: 0, z: 0 };   // _pp: the point handed to project() (no literal per call)
  function project(p, out) {
    _v.set(p.x, p.y, p.z).project(G.camera);
    if (_v.z > 1) return false;
    out.x = (_v.x * 0.5 + 0.5) * G.stage.w; out.y = (-_v.y * 0.5 + 0.5) * G.stage.h; return true;
  }

  // ---- prompt pill placement (p1_ui P1-05 / UX-07): next to its thumb (move: above the stick · look: the right side · others:
  //      the top band), then the nearest spot that covers no HUD element, toast, button, the stick or the current target.
  //      S3: what it must keep clear of and its own size at both candidate widths are read in hud.measure() (two hidden copies of
  //      the pill carry its text at those widths), so placePill() itself only computes and writes.
  const occ = []; let nOcc = 0;
  for (let i = 0; i < 24; i++) occ.push({ l: 0, t: 0, r: 0, b: 0, w: 1 });
  const cand = { l: 0, t: 0, r: 0, b: 0 }, best = { x: 0, y: 0, w: 0, s: 0, wi: 0 };
  const safe = { l: 12, r: 12, t: 12, b: 12 }; let safeDirty = true;
  const setPL = numAttr(promptEl, 'left', 2, true, 'px'), setPT = numAttr(promptEl, 'top', 2, true, 'px'), setPW = numAttr(promptEl, 'max-width', 1, true, 'px');
  let tbs = null, stk = null, objectiveBounds = null, combatPoise = null, combatResult = null, combatText = null;
  const combatReadShown = () => combatPoise && !combatPoise.classList.contains('off') && !combatPoise.parentElement.classList.contains('off');
  const meas = [0, 1].map(() => { const e = h('div', 'prompt-w', el); e.setAttribute('aria-hidden', 'true'); e.style.cssText = 'visibility:hidden;pointer-events:none;transition:none'; h('span', 'gl', e); h('span', 'tx', e); return { e, nogl: flag(e, 'nogl'), mw: numAttr(e, 'max-width', 1, true, 'px'), w: 0, h: 0 }; });
  const widths = [0, 0]; let measAt = -1, measW = -1, measK = '', pWait = false, fresh = false, wantPlace = false, measV = 0, measRead = -1, nD = 0, occS = -1;
  /** what is on screen for the pill to avoid, from class flags only (no layout): the DOM rects are read again only when it changes */
  function occSig() {
    let g = (objBox.classList.contains('none') ? 0 : 1) * 2 + (hintEl.classList.contains('on') ? 1 : 0); g = g * 2 + (vis.strip ? 1 : 0);
    for (let i = 0; i < slots.length; i++) g = g * 2 + (slots[i].t > 0 ? 1 : 0);
    for (let i = 0; i < tbs.length; i++) { const c = tbs[i].classList; g = g * 2 + (c.contains('hidden') || c.contains('none') ? 0 : 1); }
    g = g * 2 + (combatReadShown() ? 1 : 0);
    if (stk) g = g * 4 + (stk.closest('.touch.off') ? 0 : stk.classList.contains('on') ? 2 : 1);
    return g;
  }
  function widthsFor(W) {
    if (pKind === 'C') { widths[0] = Math.min(W * 0.6, 470); widths[1] = Math.min(W * 0.46, 360); }
    else if (pKind === 'L') { widths[0] = Math.min(W * 0.5, 380); widths[1] = Math.min(W * 0.4, 300); }
    else { widths[0] = Math.min(W * 0.44, 380); widths[1] = Math.min(W * 0.36, 300); }
  }
  /** write the pill's text into the measuring copies at both candidate widths (read next frame) */
  function measFill(nogl, tx) {
    widthsFor(G.stage.w); measW = G.stage.w; measK = pKind; measAt = G.time.frame; measV++; fresh = false;   // review 2: sizes read next frame
    for (let i = 0; i < 2; i++) { const m = meas[i]; m.nogl(nogl); m.e.lastChild.textContent = tx; m.mw(widths[i]); }
  }
  // weights: what must never be covered first (buttons 3, HUD text and the target 2, toasts 1, the faint resting stick ring ¼)
  function occAdd(l, t, r, b, pad, w = 2) { if (nOcc >= occ.length) return; const o = occ[nOcc++]; o.l = l - pad; o.t = t - pad; o.r = r + pad; o.b = b + pad; o.w = w; return o; }
  function occEl(e, pad = 6, w = 2) {
    if (!e || !e.getClientRects().length) return;
    const q = e.getBoundingClientRect(); if (q.width < 1 || q.height < 1) return;
    if (G.stage.rotated) { const H = G.stage.h; return occAdd(q.top, H - q.right, q.bottom, H - q.left, pad, w); }
    return occAdd(q.left, q.top, q.right, q.bottom, pad, w);
  }
  /**
   * S3: every layout read of the frame — called first in the tick (G.ui.early), before scopes, systems and the UI write anything, so
   * each read returns the browser's last layout without forcing a new one. Reads only what changed or what a placement needs.
   */
  hud.measure = function measure() {
    fresh = false;
    if (stripDirty && vis.strip && !el.classList.contains('off')) { stripW = strip.clientWidth; stripTop = strip.offsetTop; stripDirty = false; }
    if (ctx.dlgDirty && ctx.dlgEl && ctx.dlgOn) { dlgH = ctx.dlgEl.offsetHeight || 0; ctx.dlgDirty = false; }
    if (!pShown || !wasLive || !(wantPlace || pDirty || pWait)) return;   // review 3: nothing placed while the HUD is off (dialogue, cine)
    if (safeDirty) {
      const css = getComputedStyle(G.stage.el);
      for (const side of ['l', 'r', 't', 'b']) safe[side] = 12 + (parseFloat(css.getPropertyValue('--sa-' + side)) || 0);
      safeDirty = false;
    }
    if (measAt >= G.time.frame) return;                    // the copies were written this frame: next frame
    if (measW !== G.stage.w || measK !== pKind) { measFill(!pG, pTx); return; }
    if (measRead !== measV) { measRead = measV; for (let i = 0; i < 2; i++) { const m = meas[i]; m.w = m.e.offsetWidth; m.h = m.e.offsetHeight; } }
    const O = G.sys.objectives;
    if (!tbs) {
      tbs = Array.from(root.querySelectorAll('.tb'));
      combatPoise = root.querySelector('.chud .poise'); combatResult = combatPoise?.querySelector('.result');
    }
    if (!stk) stk = root.querySelector('.touch .stick');
    // textContent replaces the result's Text node; its identity catches changes/expiry without a per-frame string copy.
    const resultText = combatResult?.firstChild;
    if (resultText !== combatText) { combatText = resultText; occDirty = true; }
    const sg = occSig();
    if (occDirty || sg !== occS) {                                   // the rects of the HUD things on screen (only after a change)
      occDirty = false; occS = sg; nOcc = 0;
      objectiveBounds = objBox.classList.contains('none') ? null : occEl(objBox);
      if (hintEl.classList.contains('on')) occEl(hintEl);
      if (vis.strip) occEl(strip);
      if (combatReadShown()) { occEl(combatPoise); if (combatText) occEl(combatResult); }
      for (let i = 0; i < slots.length; i++) if (slots[i].t > 0) occEl(slots[i].el, 6, 1);
      for (let i = 0; i < tbs.length; i++) { const b = tbs[i]; if (!b.classList.contains('hidden') && !b.classList.contains('none')) occEl(b, 8, 3); }
      if (stk && !stk.closest('.touch.off')) occEl(stk, 10, stk.classList.contains('on') ? 3 : 0.25);
      nD = nOcc;
    }
    nOcc = nD;                                                       // + the current target: projected every time (no layout)
    const combat = G.sys.combat, foe = combat?.ui.mode === 'melee' ? combat.active?.focus : null;
    const at = foe?.pos || (O && O.current && O.current.at);
    if (at) {
      const p = pointOf(at), x = p.x, z = p.z, y0 = p.y || G.world.terrain.heightAt(x, z);
      _pp.x = x; _pp.y = y0 + 1.85; _pp.z = z;
      if (project(_pp, _gp)) {
        const hx = _gp.x, hy = _gp.y; _pp.y = y0;
        if (project(_pp, _gp) && hx > -40 && hx < G.stage.w + 40) occAdd(Math.min(hx, _gp.x) - 34, hy - 26, Math.max(hx, _gp.x) + 34, Math.max(hy, _gp.y) + 8, 0);
        // The same 0.93 m sword tip as the raider's glint: keep the raised blade readable too.
        if (foe?.weapon === 'sword' && foe.wObj) {
          foe.wObj.localToWorld(_v.set(0, .93, 0));
          if (project(_v, _gp)) occAdd(Math.min(hx, _gp.x), Math.min(hy, _gp.y), Math.max(hx, _gp.x), Math.max(hy, _gp.y), 16);
        }
      }
    }
    fresh = true;
  };
  function placePill() {
    const W = G.stage.w, H = G.stage.h;
    const l = safe.l, r = W - safe.r, t = safe.t, b = H - safe.b;
    // The riding lesson points toward a distant crest. On a small phone, keep the instructions in the sky
    // beside the written goal so Dhari, his mount and both thumb areas remain visible.
    const besideGoal = rideLesson && W <= 700 && H <= 350 && objectiveBounds;
    const obstacles = besideGoal ? nD : nOcc;
    // the spot it holds stays while it is free; once a second a clearly better free spot (nearer its thumb) may take over
    let keepS = Infinity;
    if (!pNew && best.w) {
      const sz = meas[best.wi];
      cand.l = best.x; cand.t = best.y; cand.r = best.x + sz.w; cand.b = best.y + sz.h;
      let a = 0; for (let i = 0; i < obstacles; i++) a += ovArea(cand, occ[i]);
      if (a < 1 && cand.l >= l && cand.r <= r && cand.t >= t && cand.b <= b) { if (pAge < 1) return; keepS = best.s; }
    }
    pNew = false; pAge = 0;
    let bs = Infinity, bx = 0, by = 0, bw = 0, bi = 0;
    for (let wi = 0; wi < 2; wi++) {
      const pw = meas[wi].w, ph = meas[wi].h;
      const xp = besideGoal ? objectiveBounds.l - pw : pKind === 'L' ? l + 4 : pKind === 'R' ? r - pw - 4 : (l + r - pw) / 2;
      const yp = besideGoal ? t : pKind === 'L' ? H - 110 - 56 - 14 - ph : pKind === 'R' ? H * 0.36 - ph / 2 : Math.max(H * 0.2, 56);
      for (let k = 0; k <= 40; k++) {
        const dy = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 8, y = clamp(yp + dy, t, b - ph);
        for (let j = 0; j < 4; j++) {
          const x = clamp(j === 0 ? xp : j === 1 ? (l + r - pw) / 2 : j === 2 ? l + 4 : r - pw - 4, l, r - pw);
          cand.l = x; cand.t = y; cand.r = x + pw; cand.b = y + ph;
          let a = 0; for (let i = 0; i < obstacles; i++) a += ovArea(cand, occ[i]) * occ[i].w;
          const sc = a * 50 + Math.abs(y - yp) + Math.abs(x - xp) * 0.6 + wi * 30;
          if (sc < bs) { bs = sc; bx = x; by = y; bw = widths[wi]; bi = wi; }
        }
        if (bs < 1) break;
      }
    }
    if (bs < keepS - 40) { best.x = bx; best.y = by; best.w = bw; best.s = bs; best.wi = bi; }
    setPW(best.w); setPL(best.x); setPT(best.y);
  }

  let wasLive = false, pShown = false;   // (both read by hud.measure, defined above: hoisted by the closure)
  hud.update = function update(dt) {
    const S = G.sys, W = G.stage.w, Hh = G.stage.h;
    const mode = G.state.mode, cardUp = !!(ctx.cardUp && ctx.cardUp());
    const live = mode === 'play' && !cardUp;                 // a card over play hides the HUD like a cinematic does (p1_ui UX-09)
    el.classList.toggle('off', !live);
    // toasts and subtitles count down in every mode on sim time (they wait only while paused, or for a chapter load to end)
    const sdt = G.time.scale === 0 || mode === 'loading' ? 0 : dt, dlg = dlgUp(), seen = live || dlg;
    let nT = 0;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (s.t <= 0) { if (s.clr > 0) { s.clr -= dt; if (s.clr <= 0) s.el.textContent = ''; } continue; }
      if (s.bark && dlg) { cutToast(s); pDirty = true; continue; }
      s.t -= s.sticky && !seen ? 0 : sdt; if (s.t <= 0) { s.on(false); s.clr = 0.3; pDirty = true; occDirty = true; } else nT++;   // a sticky notice waits out cinematics and cards (release review: 'save failed' expired unseen behind ch1's intro)
    }
    twDlg(dlg); twOff(!(live || dlg));
    if (dlg && nT && ctx.dlgEl) setDlgH(dlgH);                 // narration carried into a dialogue sits above its panel (height: measure())
    if (mode === 'cine') { if (subT > 0) { subT -= sdt; if (subT <= 0) subOn(false); } }
    else { if (subT > 0) { subT = 0; sub.classList.add('cut'); subOn(false); } chipKey = null; }
    chipOn(mode === 'cine' && !!chipKey);
    if (live !== wasLive) { wasLive = live; pDirty = true; stripDirty = true; occDirty = true; }
    if (!live) { if (ripFn) { ripOn(false); } return; }
    const cam = G.actors.cam, camB = cam ? bearingDeg(cam.yaw) : 0;

    // objective + hint
    const O = S.objectives, cur = O && O.current;
    const txt = cur ? (cur.text || t(cur.key)) : '';
    setObj(txt); objBox.classList.toggle('none', !txt);
    updateGuardRead(cur);
    // the objective's own hint wins; a hint that arrived only as an event (e.g. the Suhail decoy) shows for 9 s otherwise
    if (evHintT > 0) evHintT -= dt;
    const own = O && O.hint, ev = evHintT > 0 ? evHint : null;
    const hint = ev && (!own || (ev.level || 1) > (own.level || 1)) ? ev : own;
    if (hint && cur) { setHint(hint.text || t(hint.key)); hintOn(true); hintL2(hint.level >= 2); } else hintOn(false);

    // horizon strip
    if (vis.strip) {
      // p1_ui و٣: the band takes the colour that reads against the sky right behind it — dark glass on a bright sky, paper on a dark
      // one (night, a dark storm); the switch sits where both give the same worst-case contrast (L ≈ 0.15), with hysteresis — and
      // the strip shows a lightly smoothed heading (a thumb's tremor or a gait sway never shimmers the ticks; turns pass through)
      skyT -= dt;
      if (skyT <= 0) {
        skyT = 0.25; const L = skyLumAtStrip(), u = G.world.sky && G.world.sky.uniforms;
        if (stripLite ? L > 0.17 : L < 0.13) stripLite = !stripLite;
        setLite(stripLite); setDim(stripLite && !!u && !!u.uNight && u.uNight.value > 0.5);
      }
      const dB = wrap180(camB - stripB);
      stripB = !(Math.abs(dB) < 25) ? camB : stripB + dB * (1 - Math.exp(-18 * dt)); stripB = ((stripB % 360) + 360) % 360;
      const camS = stripB;
      moveTrk(-(360 + camS) * PPD, 0);
      const list = O && O.marks, isMap = list && !Array.isArray(list) && typeof list.get === 'function';
      const keys = isMap ? Array.from(list.keys()) : null;   // legacy Map only (small, rare)
      const n = list ? (isMap ? keys.length : list.length) : 0;
      for (let i = 0; i < marks.length; i++) {
        const M = marks[i]; const m = i < n ? markAt(i, n, list, isMap, keys) : null;
        let b = m ? m.bearing : null, dist = m ? m.dist : null;
        if (m && isMap && m.at) {
          const p = G.actors.player.pos, q = pointOf(m.at);
          b = bearingDeg(Math.atan2(q.x - p.x, q.z - p.z)); dist = Math.hypot(q.x - p.x, q.z - p.z);
        }
        if (!m || b === null || b === undefined) { M.shown(true); continue; }
        M.shown(false);
        if (M.icon !== m.icon) { M.icon = m.icon; M.ic.innerHTML = ICONS[m.icon] || ICONS.diamond; M.ic.className = 'ic'; }
        const x = wrap180(b - camS) * PPD, lim = stripW ? stripW / 2 - 30 : 130;   // an edge mark stays clear of the faded ends (S3: measured)
        M.edge(Math.abs(x) > lim); M.mv(clamp(x, -lim, lim), 0);
        M.txt(typeof dist === 'number' && isFinite(dist) ? arDigits(Math.round(dist / 10) * 10) : '');
      }
    }

    // steady ring around the projected world target
    const req = S.steady && S.steady.activeRequest; let ok = false;
    if (req && req.target) {
      const p = pointOf(req.target); let py = p.y;
      if (!py) py = G.world.terrain.heightAt(p.x, p.z) + 1.2;
      _pp.x = p.x; _pp.y = py; _pp.z = p.z; ok = project(_pp, _gp);
      if (ok) { sMove(_gp.x, _gp.y); sRing.set(S.steady.progress || 0); sTense((S.steady.tension || 0) > 0.35); }
    }
    sOn(ok);

    // interact world marker
    const verb = S.interact && S.interact.verb; let mk = false;
    if (verb && verb.kind && verb.at) { mk = project(verb.at, _gp) && _gp.x > 0 && _gp.x < W && _gp.y > 0 && _gp.y < Hh; if (mk) wmMove(_gp.x, _gp.y); }
    wmOn(mk);

    // star-gaze reticle
    const sa = S.stars && S.stars.active; rOn(!!sa); if (sa) rRing.set(sa.progress || 0);

    // gust streaks + impact flash
    if (warnT > 0) warnT -= dt; if (gustT > 0) gustT -= dt;
    const inten = gustT > 0 ? 1 : warnT > 0 ? 0.15 + 0.6 * (1 - warnT / warnTot) : 0;
    if (inten > 0) {
      gustOn = true;
      if (gustSign !== gustFlip) { gustFlip = gustSign; gust.style.transform = gustSign < 0 ? 'scaleX(-1)' : ''; }
      const sp = gustT > 0 ? 1.5 : 0.7 + inten;
      for (let i = 0; i < streaks.length; i++) {
        const s = streaks[i]; s.ph += dt * s.sp * sp * 0.6; if (s.ph > 1) s.ph -= 1;
        s.mv(s.ph * (W + 500) - 350, 0); s.op(inten * s.a * (0.4 + 0.6 * Math.sin(s.ph * Math.PI)));
      }
    } else if (gustOn) { gustOn = false; for (let i = 0; i < streaks.length; i++) streaks[i].op(0); }
    if (flashT > 0) { flashT -= dt; setFlash(Math.max(0, flashT / 0.45) * 0.7); } else setFlash(0);

    // direction ripple
    if (ripFn) {
      const b = ripFn();
      if (typeof b === 'number' && isFinite(b)) {
        const rel = wrap180(b - camB); ripOn(true); ripArrow(ripAsArrow);
        if (ripAsArrow) { edgePos(rel, W, Hh, 70, _e); ripMove(_e.x, _e.y); ar_rot(rel); }
        else {
          const a = Math.abs(rel); const x = W / 2 + clamp(rel, -90, 90) / 90 * (W / 2 - 60);
          ripMove(x, Hh * 0.55 + (a > 90 ? (a - 90) / 90 * Hh * 0.3 : 0));
        }
      } else ripOn(false);
    }
    // glints
    for (let i = 0; i < glints.length; i++) {
      const g = glints[i]; if (g.t <= 0) continue;
      g.t -= dt;
      if (g.t <= 0) { g.op(0); continue; }
      edgePos(wrap180(g.b - camB), W, Hh, 34, _e); g.mv(_e.x, _e.y);
      const k = g.t / 1.2; g.op(Math.min(1, (1 - k) * 8) * Math.min(1, k * 2.2) * (0.75 + 0.25 * Math.sin(g.t * 18)));
    }
    // the prompt pill keeps clear of whatever else is on screen (re-measured on change and 4× a second); on a tiny stage a
    // tutorial pill leaves room for one toast only (the newest)
    if (pShown && Hh <= 350 && slots[0].t > 0 && slots[1].t > 0) { cutToast(slots[0]); pDirty = true; }
    // S3: the spot is computed from what measure() read at the start of this frame; a need that arose this frame waits for the next
    if (pShown) {
      pT -= dt; pAge += dt; if (pDirty || pT <= 0 || pWait) wantPlace = true;
      // A new objective or bark can arrive after this frame's geometry read.
      if (wantPlace && fresh && !occDirty) {
        placePill(); pDirty = false; wantPlace = false; pT = 0.25; fresh = false;
        if (pWait) { pWait = false; glyphEl.innerHTML = pG ? ICONS[pG] || '' : ''; pNoGlyph(!pG); promptTx.textContent = pTx; pOn(true); }
      }
    }
    // vignettes
    setVigF(clamp(S.firasa ? S.firasa.amount || 0 : 0, 0, 1) * 0.95);
    const th = S.survival ? S.survival.thirst : 100;
    const tv = clamp((55 - th) / 55, 0, 1); setVigT(tv * tv * 0.85 + (th < 25 ? 0.1 : 0)); pulseT(th < 25);
  };
  function ar_rot(rel) { const st = ripAr.style; const r = Math.round(rel / 3) * 3; if (ripAr._r !== r) { ripAr._r = r; st.transform = 'rotate(' + r + 'deg)'; } }
  hud.reset = () => { warnT = gustT = flashT = 0; ripFn = null; ripOn(false); pOn(false); pShown = false; pWait = false; setCountOp(0); resetGuardRead(); slots.forEach(s => { if (!(s.sticky && s.t > 0)) cutToast(s); }); subT = 0; subOn(false); chipKey = null; glints.forEach(g => { g.t = 0; g.op(0); }); };
  const cutBarks = () => { for (let i = 0; i < slots.length; i++) if (slots[i].bark && slots[i].t > 0) cutToast(slots[i]); };
  // the title / a chapter load: nothing from before may linger. A cold (re)start of a beat (a retry, a jump) is a new take:
  // every line of the old run goes — only a notice raised during the chapter load (e.g. stand-in characters) waits for the story.
  // A new beat or an opening dialogue drops the barks (narration finishes its own time).
  G.events.on('state:mode', e => { if (e && (e.mode === 'title' || e.mode === 'loading')) hud.reset(); });
  G.events.on('beat:reset', () => { resetGuardRead(); for (let i = 0; i < slots.length; i++) if (slots[i].t > 0 && !slots[i].load && !slots[i].sticky) cutToast(slots[i]); pOn(false); pShown = false; pWait = false; subT = 0; subOn(false); chipKey = null; });
  G.events.on('beat:start', cutBarks);
  G.events.on('dialogue:open', cutBarks);
  G.events.on('resize', () => { pDirty = true; stripDirty = true; ctx.dlgDirty = true; measW = -1; occDirty = true; safeDirty = true; });
  G.events.on('settings:changed', () => { pDirty = true; stripDirty = true; ctx.dlgDirty = true; measW = -1; occDirty = true; });   // the text size
  const combatReadChanged = () => { pDirty = true; occDirty = true; };
  for (const event of ['combat:start', 'combat:end', 'combat:hit', 'combat:parry', 'combat:evade', 'combat:technique']) G.events.on(event, combatReadChanged);
  return hud;
}
