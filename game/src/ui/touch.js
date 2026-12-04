/** Touch controls: floating stick (left 45 %), look drag, context / eye / waterskin / pause buttons. Writes only to G.input.
 *  p2_combat: in a fight (G.sys.combat.ui) the context button is «اضرب» (taps 'strike', never steers the camera), «صدّ» (hold
 *  'guard') replaces the eye, and a flick on the look side (≥ FLICK_PX within FLICK_MS) is a dodge in its direction (the look it
 *  began is taken back); a slower drag still looks. Their styles live in combat-hud.js.
 *  p4_combat C2-08: «تنحَّ» (above the strike button) dodges toward the stick (none = backwards); a fast swipe off «صدّ» too. */
import { clamp } from '../core/math.js';
import { h, icon, flag, texter, numAttr, ring, pop, onPress } from './dom.js';
import { ICONS } from './art.js';

const R = 56, DEAD = 0.12;
/** p4_move M1-02: the run gate on the raw throw — on at ≥ RUN_IN (44.8 px), off below RUN_OUT (34.7 px) or on lift; gold knob + halo */
export const RUN_IN = 0.80, RUN_OUT = 0.62;
const FLICK_PX = 40, FLICK_MS = 180;                 // p2_combat: dodge flick
/** p4_move M1-08 run / ride lock: past the rim onto the mark (≥ LOCK_R·R, within ±LOCK_DEG of straight up) for LOCK_ARM s, then
 *  release → the gait is kept (G.input.cruise = true: the stick reads as pushed ahead with the run gate open). A touch on the stick
 *  side steers it; pulling back (y < −0.5) cancels; so do menus, cinematics and dialogue (the layer hides). Story limits still win. */
const LOCK_R = 1.2, LOCK_DEG = 30, LOCK_ARM = 0.25;
const _pt = { x: 0, y: 0 };

export function createTouch(G, root, ctx) {
  const { t, vis } = ctx;
  const el = h('div', 'touch off', root);
  const pad = h('div', 'pad', el);
  const stick = h('div', 'stick hint', el), knob = h('i', '', stick); h('b', 'lk', stick);
  const lookX = () => Math.PI / G.stage.w, lookY = () => Math.PI / 1.5 / G.stage.h;

  let moveId = null, lookId = null, ox = 0, oy = 0, lx = 0, ly = 0, run = false, used = false;
  let fT0 = 0, fsx = 0, fsy = 0, flicked = false, flickToken = null, accX = 0, accY = 0;      // p2_combat: the flick of the look pointer
  const CUI = () => G.sys.combat && G.sys.combat.ui;
  const cancelDodge = token => {
    if (token !== null && !G.input.cancel('dodge', 'ui', token)) G.sys.combat?.cancelPending?.('dodge');
  };
  const stOn = flag(stick, 'on'), stRun = flag(stick, 'run'), stHint = flag(stick, 'hint', true), stArm = flag(stick, 'arm'), stCruise = flag(stick, 'cruise');
  let cruise = false, overT = -1, armed = false, cruiseTaught = false;     // M1-08
  // A stable stop target below pause / the tester label: active only during cruise, clear of the default stick even on a 320 px stage.
  const cruiseStop = h('button', 'tb cruise-stop hidden', el, t('ui.cruise.stop')), stopHide = flag(cruiseStop, 'hidden', true);
  cruiseStop.type = 'button';
  const stopCruise = () => {
    if (!cruise) return;
    const id = moveId;
    setCruise(false); endMove();                       // also forget a held steering thumb: its later lift must not re-arm cruise
    if (id !== null) { try { pad.releasePointerCapture(id); } catch { /* synthetic pointer */ } }
    ctx.vib(8);
  };
  onPress(cruiseStop, stopCruise);
  // A second thumb does not generate click: stop on contact even while the steering pointer is still held.
  cruiseStop.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button !== 0) return; e.preventDefault(); stopCruise(); });
  G.input.cruise = false;
  function setCruise(on) {
    cruise = !!on; G.input.cruise = cruise; stCruise(cruise); stopHide(!cruise);
    if (cruise) {
      G.input.setMove(0, 1, 'ui'); if (!run) { run = true; G.input.setHeld('run', true, 'ui'); } knob.style.transform = `translate(0px,${-R}px)`; stRun(true);
      if (!cruiseTaught) { cruiseTaught = true; G.ui.hud.toast(t('ui.cruise.help'), 6); }
    }
  }
  function placeStick(x, y) { stick.style.transform = `translate3d(${x}px,${y}px,0)`; }
  placeStick(Math.max(110, G.stage.w * 0.14), G.stage.h - 110);
  G.events.on('resize', () => { if (moveId === null) placeStick(Math.max(110, G.stage.w * 0.14), G.stage.h - 110); });

  pad.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    const p = G.stage.toLocal(e.clientX, e.clientY, _pt);
    if (p.x < G.stage.w * 0.45 && moveId === null) {
      moveId = e.pointerId; ox = p.x; oy = p.y; placeStick(ox, oy); knob.style.transform = ''; stOn(true); stHint(false); used = true; overT = -1; armed = false; stArm(false);
    } else if (lookId === null) { lookId = e.pointerId; lx = p.x; ly = p.y; fsx = p.x; fsy = p.y; fT0 = e.timeStamp; flicked = false; flickToken = null; accX = accY = 0; }
  });
  pad.addEventListener('pointermove', e => {
    if (e.pointerId !== moveId && e.pointerId !== lookId) return;
    const p = G.stage.toLocal(e.clientX, e.clientY, _pt);
    if (e.pointerId === moveId) {
      let dx = p.x - ox, dy = p.y - oy; const d = Math.hypot(dx, dy) || 1e-6, mag = Math.min(1, d / R);
      const k = Math.min(1, R / d); knob.style.transform = `translate(${(dx * k).toFixed(1)}px,${(dy * k).toFixed(1)}px)`;
      const eff = mag < DEAD ? 0 : (mag - DEAD) / (1 - DEAD);
      if (cruise) {                                                         // M1-08: locked — this touch steers; pulled back, it cancels
        if (eff > 0.3 && -(dy / d) < -0.5) setCruise(false);
        else { if (eff < 0.15) G.input.setMove(0, 1, 'ui'); else G.input.setMove(dx / d, -dy / d, 'ui'); return; }
      }
      G.input.setMove((dx / d) * eff, -(dy / d) * eff, 'ui');
      const r = run ? mag >= RUN_OUT : mag >= RUN_IN; stRun(r); if (r !== run) { run = r; G.input.setHeld('run', r, 'ui'); }
      // M1-08: on the mark (past the rim, straight up) long enough → armed; a release now locks the gait
      const on = r && d >= LOCK_R * R && Math.abs(Math.atan2(dx, -dy)) <= LOCK_DEG * Math.PI / 180;
      if (!on) overT = -1; else if (overT < 0) overT = G.time.now;
      armed = on && G.time.now - overT >= LOCK_ARM; stArm(armed);
    } else {
      if (flicked) return;
      const cu = CUI();
      if (cu && cu.flick && e.timeStamp - fT0 <= FLICK_MS && Math.hypot(p.x - fsx, p.y - fsy) >= FLICK_PX) {   // p2_combat: a flick = dodge
        flicked = true; G.input.addLook(-accX, -accY); flickToken = G.input.dodge(p.x - fsx, -(p.y - fsy)); return;
      }
      const ax = (p.x - lx) * lookX(), ay = -(p.y - ly) * lookY(); G.input.addLook(ax, ay); accX += ax; accY += ay; lx = p.x; ly = p.y;
    }
  });
  const end = e => {
    if (e.pointerId === moveId) { const lock = overT >= 0 && G.time.now - overT >= LOCK_ARM && e.type === 'pointerup' && !cruise; endMove(); if (lock) setCruise(true); }
    if (e.pointerId === lookId) {
      if (e.type !== 'pointerup') cancelDodge(flickToken);
      lookId = null; flickToken = null;
    }
  };
  function endMove() {
    moveId = null; armed = false; overT = -1; stArm(false);
    if (cruise) { G.input.setMove(0, 1, 'ui'); knob.style.transform = `translate(0px,${-R}px)`; return; }   // locked: straight on
    stOn(false); stRun(false); stHint(!used); G.input.setMove(0, 0, 'ui');
    if (run) { run = false; G.input.setHeld('run', false, 'ui'); }
  }
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  pad.addEventListener('lostpointercapture', end);

  /** hold button: keeps the action down while pressed; after 12 px of drag also steers the camera at 0.6x */
  function holdBtn(b, down, up, steer = () => true) {
    let id = null, sx = 0, sy = 0, px = 0, py = 0, moved = false;
    b.addEventListener('pointerdown', e => {
      if (id !== null) return;
      e.preventDefault(); e.stopPropagation(); id = e.pointerId; moved = false;
      try { b.setPointerCapture(id); } catch { /* synthetic */ }
      const p = G.stage.toLocal(e.clientX, e.clientY, _pt); sx = px = p.x; sy = py = p.y;
      b.classList.add('down'); down(e); ctx.vib(8);
    });
    b.addEventListener('pointermove', e => {
      if (e.pointerId !== id) return;
      const p = G.stage.toLocal(e.clientX, e.clientY, _pt);
      if (!steer(e, p, sx, sy) || e.pointerType === 'mouse') return;
      if (!moved) { if (Math.hypot(p.x - sx, p.y - sy) < 12) return; moved = true; px = p.x; py = p.y; }
      G.input.addLook((p.x - px) * lookX() * 0.6, -(p.y - py) * lookY() * 0.6); px = p.x; py = p.y;
    });
    const rel = e => { if (e.pointerId !== id) return; id = null; b.classList.remove('down'); up(e); };
    b.addEventListener('pointerup', rel); b.addEventListener('pointercancel', rel); b.addEventListener('lostpointercapture', rel);
    b.addEventListener('contextmenu', e => e.preventDefault());
    return () => { if (id !== null) { id = null; b.classList.remove('down'); up(); } };
  }
  const badges = [];
  let padBadges = false;
  const kh = (b, key, padKey) => {
    const node = h('span', 'kh', b, key);
    badges.push([node, key, padKey]);
    return node;
  };

  // The label keeps its meaning while a quiet inner ring shows recovery or one saved follow-up.
  function actionView(button, radius) {
    const meter = ring(button, 'action-progress', radius, 2.5), hide = flag(meter.el, 'hidden', true);
    let shown = '';
    return action => {
      const state = action?.state || '';
      if (state !== shown) {
        shown = state; button.dataset.actionState = state;
        button.setAttribute('aria-busy', String(state === 'recovering' || state === 'queued'));
      }
      hide(state !== 'recovering' && state !== 'queued');
      meter.set(state === 'queued' ? 1 : action?.recovery || 0);
    };
  }

  // context button
  const ctxB = h('button', 'tb ctx none', el);
  const ctxRing = ring(ctxB, '', 40, 4), ctxL = h('span', 'l', ctxB), ctxTx = texter(ctxL), ctxNone = flag(ctxB, 'none', true), ctxK = h('span', 'kh', ctxB, 'E');
  const ctxAction = actionView(ctxB, 34);
  let ctxAct = 'interact', ctxAttacking = false, ctxToken = null;
  const ctxRel = holdBtn(ctxB, () => {
    const cu = CUI(); ctxAct = cu && cu.strike ? 'strike' : 'interact';
    // The staff uses interact, but its attack thumb must stay as steady as a sword's.
    // Remember the gesture at contact even if a grapple takes the button while it is held.
    ctxAttacking = ctxAct === 'strike' || G.sys.interact?.verb?.kind === 'swing';
    if (ctxAct === 'strike' && G.sys.combat.actionState?.('strike')?.acceptsInput === false) return;
    ctxToken = G.input.setHeld(ctxAct, true, 'ui');
  }, e => {
    if (ctxAct === 'strike' && e?.type !== 'pointerup') {
      if (ctxToken !== null && !G.input.cancel('strike', 'ui', ctxToken)) G.sys.combat?.cancelPending?.('strike');
    } else G.input.setHeld(ctxAct, false, 'ui');
    ctxAttacking = false; ctxToken = null;
  }, () => !ctxAttacking);
  const ctxCounter = flag(ctxB, 'counter'), ctxQte = flag(ctxB, 'qte'), ctxLock = flag(ctxB, 'locked');
  const ctxWolfWindow = flag(ctxB, 'wolf-window'), ctxWolfRecover = flag(ctxB, 'wolf-recover');
  let ctxDisabled = false;
  // p2_combat: «صدّ» (guard, hold) where the eye sits
  const grdB = h('button', 'tb guard hidden', el); h('span', 'l', grdB, t('combat.btn.guard')); kh(grdB, 'K', 'B'); grdB.setAttribute('aria-label', t('combat.btn.guard'));
  const guardTell = ring(grdB, 'tell', 30, 3), showGuardTell = flag(grdB, 'incoming');
  let guardStart = 0, guardSwiped = false, guardToken = null, guardDodgeToken = null;
  const grdShow = flag(grdB, 'hidden', true);
  const grdRel = holdBtn(grdB, e => {
    guardStart = e.timeStamp; guardSwiped = false; guardDodgeToken = null;
    guardToken = G.input.setHeld('guard', true, 'ui');
  }, e => {
    if (e?.type === 'pointerup') G.input.setHeld('guard', false, 'ui');
    else { if (guardToken !== null) G.input.cancel('guard', 'ui', guardToken); cancelDodge(guardDodgeToken); }
    guardToken = guardDodgeToken = null;
  }, (e, p, startX, startY) => {
    if (e.timeStamp - guardStart > FLICK_MS) return true;
    const dx = p.x - startX, dy = p.y - startY;
    if (!guardSwiped && Math.hypot(dx, dy) >= FLICK_PX) {
      guardSwiped = true;
      guardDodgeToken = G.input.dodge(dx, -dy);
    }
    return false;
  });
  // Toward the stick, or backwards when it rests.
  const dgB = h('button', 'tb dodge hidden', el); h('span', 'l', dgB, t('combat.btn.dodge')); kh(dgB, '␣', 'A'); dgB.setAttribute('aria-label', t('combat.btn.dodge'));
  const dodgeTell = ring(dgB, 'tell', 24, 3), showDodgeTell = flag(dgB, 'incoming');
  const dgShow = flag(dgB, 'hidden', true), dgQueued = flag(dgB, 'queued');
  let dodgeToken = null;
  const dgUp = holdBtn(dgB, () => { dodgeToken = G.input.dodgeFromMove(); }, e => {
    if (e?.type !== 'pointerup') cancelDodge(dodgeToken);
    dodgeToken = null;
  }, () => false);
  // Direct sword technique: its thumb owns its pointer and never becomes a look gesture.
  const techB = h('button', 'tb technique hidden', el), techTx = texter(h('span', 'l', techB)); kh(techB, 'L', 'LT');
  const techAction = actionView(techB, 24);
  techB.type = 'button';
  const techHide = flag(techB, 'hidden', true), techCounter = flag(techB, 'counter');
  let techKind = null, techReady = null, techToken = null;
  const canTech = () => touch.active && G.sys.combat?.ui.mode === 'melee' && G.sys.combat.technique?.acceptsInput;
  const techRel = holdBtn(techB, () => { if (canTech()) techToken = G.input.setHeld('technique', true, 'ui'); }, e => {
    if (e?.type === 'pointerup') G.input.setHeld('technique', false, 'ui');
    else if (techToken !== null && !G.input.cancel('technique', 'ui', techToken)) G.sys.combat?.cancelPending?.('technique');
    techToken = null;
  }, () => false);
  // Assistive activation has no pointerdown; physical pointer clicks already acted on contact.
  techB.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (!e.detail && canTech()) G.input.tap('technique'); });
  techB.addEventListener('keydown', e => {
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
      e.preventDefault(); e.stopPropagation(); if (!e.repeat && canTech()) G.input.tap('technique');
    }
  });
  // eye
  const eyeB = h('button', 'tb eye hidden', el); icon(ICONS.eye, '', eyeB); kh(eyeB, 'F', 'LB');
  const eyeShow = flag(eyeB, 'hidden', true), eyeOn = flag(eyeB, 'on');
  const eyeRel = holdBtn(eyeB, () => G.input.setHeld('firasa', true, 'ui'), () => G.input.setHeld('firasa', false, 'ui'));
  // waterskin
  const skB = h('button', 'tb skin hidden', el); icon(ICONS.skin, '', skB); kh(skB, 'R', 'Y');
  const skRing = ring(skB, '', 24, 3), skShow = flag(skB, 'hidden', true), skLow = flag(skB, 'low');
  const lvl = skB.querySelector('.lvl'), setLvl = numAttr(lvl, 'y', 4);
  const skRel = holdBtn(skB, () => G.input.setHeld('drink', true, 'ui'), () => G.input.setHeld('drink', false, 'ui'));
  G.events.on('survival:level', () => { pop(skB, [{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], 520); ctx.vib(20); });
  // pause: lives in the UI root (not in the touch layer) so it stays above the dialogue tap layer, cards and the cinematic fade
  const pauseB = h('button', 'tb pause hidden', root); icon(ICONS.pause, '', pauseB); kh(pauseB, 'Esc', '☰'); pauseB.setAttribute('aria-label', t('ui.paused'));
  let pauseDown = false;
  pauseB.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (e.pointerType === 'mouse' && e.button !== 0) return; pauseDown = true; G.input.tap('pause'); });
  pauseB.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (pauseDown) { pauseDown = false; return; } G.input.tap('pause'); });   // VoiceOver / TalkBack / switch access
  pauseB.addEventListener('keydown', e => { if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) G.input.tap('pause'); } });
  const pauseShow = flag(pauseB, 'hidden', true);
  let ctxLabel = null;

  function uncruise() { if (cruise) { setCruise(false); if (moveId === null) { stOn(false); stRun(false); G.input.setMove(0, 0, 'ui'); if (run) { run = false; G.input.setHeld('run', false, 'ui'); } } } }
  const touch = {
    el, active: false,
    reset() {
      G.sys.combat?.cancelPending?.();
      uncruise();
      if (moveId !== null) endMove(); cancelDodge(flickToken); lookId = null; flickToken = null; ctxRel(); eyeRel(); skRel(); grdRel(); dgUp(); techRel();
    },
    update() {
      const m = G.state.mode;
      const usingPad = G.input.device === 'gamepad';
      if (padBadges !== usingPad) {
        padBadges = usingPad;
        for (const [node, key, padKey] of badges) node.textContent = usingPad ? padKey : key;
      }
      pauseShow(!((m === 'play' || m === 'dialogue' || m === 'cine') && !ctx.menuOpen()));
      const act = G.state.mode === 'play' && G.time.scale !== 0 && !ctx.menuOpen() && !(ctx.cardUp && ctx.cardUp());   // p1_ui UX-09
      if (act !== touch.active) { touch.active = act; el.classList.toggle('off', !act); if (!act) touch.reset(); }
      if (!act) return;
      if (moveId !== null && overT >= 0 && !armed && G.time.now - overT >= LOCK_ARM) { armed = true; stArm(true); }   // M1-08: a still thumb arms too
      const S = G.sys, v = S.interact && S.interact.verb, req = S.steady && S.steady.activeRequest;
      let label = '', prog = 0;
      const cu = CUI();
      const strikeAction = cu?.mode === 'melee' ? S.combat.actionState?.('strike') : null;
      ctxAction(strikeAction);
      dgQueued(strikeAction?.queuedAction === 'dodge');
      const technique = cu?.mode === 'melee' && S.combat.technique;
      techAction(technique);
      techHide(!technique);
      if (!technique) techRel();
      else {
        const shove = technique.kind === 'shove';
        if (technique.kind !== techKind) {
          techKind = technique.kind;
          techTx(t(shove ? 'combat.btn.shove' : 'combat.btn.break'));
          techB.setAttribute('aria-label', t(shove ? 'combat.btn.shove' : 'combat.btn.breakLabel'));
          techCounter(shove);
        }
        if (technique.acceptsInput !== techReady) {
          techReady = technique.acceptsInput; techB.setAttribute('aria-disabled', String(!techReady));
        }
      }
      const duel = G.actors.wolves?.duelState;
      const responsiveWolf = !!(duel?.active && duel.responsive);
      if (cruise && ((cu && cu.guard) || responsiveWolf)) uncruise();
      const counter = !!(cu && cu.strike && cu.counter && !cu.qte);
      if (cu && cu.strike) {
        label = t(counter || strikeAction?.state === 'queued' && strikeAction.kind === 'counter' ? 'combat.btn.counter' : cu.strike);
        prog = counter ? cu.counterFraction : 0;
      }
      else if (v && v.kind) { label = t(v.labelKey); prog = v.progress || 0; }
      else if (req && req.labelKey) { label = t(req.labelKey); prog = S.steady.progress || 0; }
      else if (cu && cu.hold) label = t(cu.hold);                      // the matchlock: «أطلق» after the hold filled
      ctxCounter(counter); ctxQte(!!(cu && cu.qte && cu.qte.phase === 'glint')); grdShow(!(cu && cu.guard)); dgShow(!(cu && cu.guard && cu.flick));
      // Repeat the last part of the visible blade/charge tell near the thumb. A raised blade
      // without a crescent, or a blade still hanging in its hitch, gives no instruction.
      let guard = 0, dodge = 0;
      const fight = S.combat && S.combat.active;
      if (cu && cu.guard && fight && !cu.offer) {
        for (const foe of fight.attackers) {
          if (foe.state !== 'windup' || !foe.slot?.cres.visible) continue;
          if (foe.pattern === 'hitch' && foe.t < foe.raiseEnd + S.combat.TIMING.hitch) continue;
          const fill = foe.t / foe.tele;
          if (fill < 0.7) continue;
          if (foe.pattern === 'charge' || fight.id === 'practice-evade') dodge = Math.max(dodge, fill);
          else guard = Math.max(guard, fill);
        }
      }
      showGuardTell(guard > 0); guardTell.set(guard);
      showDodgeTell(dodge > 0); dodgeTell.set(dodge);
      const wolfSwing = !!(responsiveWolf && v?.kind === 'swing' && !(cu && cu.strike));
      const swingLocked = !!(v?.kind === 'swing' && G.actors.player.swingLocked);
      const recovery = wolfSwing ? clamp(duel.recovery || 0, 0, 1) : 0;
      // A crouch may still be a feint. Only the committed leap calls for a timed strike.
      ctxWolfWindow(wolfSwing && duel.phase === 'lunge' && recovery <= 0 && !swingLocked);
      ctxWolfRecover(recovery > 0);
      if (wolfSwing && recovery > 0) prog = recovery;
      ctxLock(swingLocked);
      const actionLocked = swingLocked || strikeAction?.acceptsInput === false;
      if (actionLocked !== ctxDisabled) {
        ctxDisabled = actionLocked;
        if (ctxDisabled) ctxB.setAttribute('aria-disabled', 'true'); else ctxB.removeAttribute('aria-disabled');
      }
      ctxNone(!label); ctxTx(label); ctxRing.set(prog);
      const k = cu && cu.strike ? (usingPad ? 'X' : 'J') : (usingPad ? 'A' : 'E');
      if (ctxK.textContent !== k) ctxK.textContent = k;
      if (label !== ctxLabel) { ctxLabel = label; if (label) ctxB.setAttribute('aria-label', label); else ctxB.removeAttribute('aria-label'); }
      eyeShow(!(vis.eye && (!S.firasa || S.firasa.allowed !== false) && !(cu && cu.guard))); eyeOn(S.firasa && S.firasa.active);
      skShow(!vis.water);
      if (vis.water && S.survival) {
        const th = S.survival.thirst; setLvl(28 - clamp(th, 0, 100) / 100 * 20); skLow(th < 30);
        skRing.set(S.survival.drinkProgress || 0); skB.style.opacity = S.survival.sips > 0 ? '' : '0.6';
      }
    },
  };
  // A focus change can swallow the final pointerup without hiding the page.
  window.addEventListener('blur', touch.reset);
  return touch;
}
