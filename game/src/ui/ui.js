/**
 * UI root (`G.ui`) — ARCHITECTURE §8. A dumb view: shows what it is told, reports through G.input and events
 * ('ui:choice', 'ui:start', 'settings:changed'). Views live in hud.js, touch.js, dialogue.js, cards.js, menus.js.
 */
import './styles.css';
import { h, icon, flag, flushNext } from './dom.js';
import { ICONS, installSadu } from './art.js';
import { createHud } from './hud.js';
import { createTouch } from './touch.js';
import { createDialogue } from './dialogue.js';
import { createCards, createLoading } from './cards.js';
import { createMenus } from './menus.js';
import { createCombatHud } from './combat-hud.js';

export function createUI(G) {
  const root = document.getElementById('ui') || h('div', '', document.getElementById('stage') || document.body);
  root.id = 'ui'; root.dir = 'rtl'; root.lang = 'ar'; installSadu(root);
  root.addEventListener('contextmenu', e => e.preventDefault());
  const ctx = {
    t: G.t, vis: { eye: false, water: false, strip: false },
    vib(ms) { if (ms > 0 && G.save.settings.haptics !== false && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) { try { navigator.vibrate(ms); } catch { /* */ } } },
    applyScale() { const ts = G.save.settings.textScale || 1; root.style.setProperty('--ts', String(ts)); root.classList.toggle('ts-l', ts >= 1.25); },
    menuOpen: () => false,
  };
  ctx.applyScale();

  const touch = createTouch(G, root, ctx);       // z 5 (under the hud)
  const hud = createHud(G, root, ctx);
  const dialogue = createDialogue(G, root, ctx);
  const cards = createCards(G, root);
  const menus = createMenus(G, root, ctx);
  const loading = createLoading(G, root);
  ctx.menuOpen = () => menus.open;
  ctx.cardUp = () => cards.up;                    // p1_ui UX-09: a card over play stands the HUD and the stick down
  ctx.lbSnap = () => cards.snapLetterbox();       // p1_ui C2-18
  G.loop.add(createCombatHud(G, root, ctx), 96);   // p2_combat: poise, flashes, fight prompts, reticle, close-quarters glint

  let rotDone = false, rotT = 0;
  // the stage's own size picks the compact layouts (media queries see the viewport, which is portrait on the rotated stage)
  const fit = () => { const sh = G.stage.h; root.classList.toggle('h-short', sh <= 420); root.classList.toggle('h-tiny', sh <= 350); root.classList.toggle('w-narrow', G.stage.w <= 700); rotT = 0; };
  G.events.on('resize', fit);

  // rotate hint while the stage is drawn rotated, until the first input. p1_ui ب١: it sits in the free band between the title and
  // the buttons (measured), and a tap on it only dismisses it — it never presses the button under it.
  const rot = h('div', 'rot-hint hidden', root); icon(ICONS.phone, '', rot); h('span', '', rot, G.t('ui.rotate'));
  root.addEventListener('pointerdown', () => { if (!rotDone) { rotDone = true; rot.style.opacity = '0'; setTimeout(() => rot.classList.add('hidden'), 600); } }, true);
  rot.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
  rot.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
  const rotShow = flag(rot, 'hidden', true);
  function placeRot() {
    const H = G.stage.h, R = r => { const q = r.getBoundingClientRect(); return G.stage.rotated
      ? { l: q.top, r: q.bottom, t: H - q.right, b: H - q.left } : { l: q.left, r: q.right, t: q.top, b: q.bottom }; };
    const tt = root.querySelector('.menu.title.on .tt'), bt = root.querySelector('.menu.title.on .btns');
    rot.style.visibility = ''; rot.style.left = '50%'; rot.style.transform = 'translateX(-50%)';
    if (!tt || !bt || !bt.getClientRects().length) { rot.style.top = rot.style.bottom = ''; rot.style.visibility = menus.open ? 'hidden' : ''; return; }
    rot.style.bottom = 'auto';
    const a = R(tt).b, b = R(bt).t, hh = rot.offsetHeight || 54, ww = rot.offsetWidth;
    const app = root.querySelector('.menu.title.on .app-entry'), ar = app?.getClientRects().length ? R(app) : null;
    const gaps = ar ? [[a, ar.t], [ar.b, b]] : [[a, b]];
    for (const [top, bottom] of gaps) if (bottom - top >= hh + 12) {
      rot.style.top = Math.round((top + bottom - hh) / 2) + 'px'; return;
    }
    // The new app control may occupy the middle band. Place the hint beside it if
    // the measured space permits; never cover a button just to show a rotation hint.
    if (ar && b - a >= hh + 12 && ar.l - ww - 16 >= 24) {
      rot.style.top = Math.round(Math.max(a + 4, Math.min(b - hh - 8, (ar.t + ar.b - hh) / 2))) + 'px';
      rot.style.left = Math.round(ar.l - ww - 16) + 'px'; rot.style.transform = 'none'; return;
    }
    rot.style.visibility = 'hidden';
  }
  fit();

  // p1_ui UX-13: the system back gesture (Android) / edge swipe never drops a journey. One guard entry sits in the session history
  // (pushed on a touch, so the browser keeps it); back pops it: an open sub-menu goes back one screen, a journey pauses — and the
  // guard is armed again; on the title or the ending back leaves the page as asked. (No extra save on pagehide: the journey resumes
  // from beat checkpoints, which are written at every beat start, and a late write could overwrite a newer save from another tab.)
  let guard = false;
  const inJourney = () => { const m = G.state.mode; return m === 'play' || m === 'dialogue' || m === 'cine' || m === 'loading'; };
  function pauseJourney() {
    if (!inJourney() || G.state.mode === 'loading' || G.time.scale === 0) return;
    const opener = document.activeElement;
    G.setPaused(true);
    menus.showPause(true, opener);
  }
  const arm = () => { if (guard || typeof history === 'undefined' || !history.pushState) return; try { history.pushState({ hs1899: 1 }, ''); guard = true; } catch { /* */ } };
  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', arm, true); window.addEventListener('keydown', arm, true);
    window.addEventListener('popstate', () => {
      guard = false;
      if (menus.back()) { arm(); return; }
      if (!inJourney()) { try { history.back(); } catch { /* */ } return; }
      pauseJourney();
      arm();
    });
  }

  const kb = flag(root, 'kb');
  const ui = {
    hud, touch, dialogue, menus, cards, loading, root, pauseJourney,
    runWhenPaused: true,
    /** p5_smooth S3: first in the tick (loop.js early): every layout read of the frame, then the class changes deferred from the last one */
    early() { hud.measure(); flushNext(); },
    update(dt) {
      // pause UX: the UI owns it
      if (G.input.pressed('pause') && !menus.back()) pauseJourney();
      kb(G.input.device !== 'touch');
      if (!rotDone && rotShow(!G.stage.rotated) === false) { rotT -= dt; if (rotT <= 0) { rotT = 0.5; placeRot(); } }
      touch.update(); hud.update(dt); dialogue.update(dt); cards.update(dt); loading.update(dt);
    },
  };
  return ui;
}
