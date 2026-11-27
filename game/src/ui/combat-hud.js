/**
 * Combat HUD (p2_combat) — mounted by the UI root with one line (it registers itself in the loop, runWhenPaused). A dumb view of
 * G.sys.combat: Dhari's poise bar «الثبات», hit / block / parry flashes, the tutorial prompt (combat.teach → hud.prompt, keyboard
 * wording on desktop), the edge glint for an attacker winding up off screen, the matchlock reticle with its steady ring, and the
 * close-quarters glint (G.sys.combat.ui.qte). Owns the CSS of the fight buttons that touch.js makes («صدّ», «تنحَّ», the counter glow).
 * p4_combat: the perfect-dodge edge flash + word (C2-05), the grandfather's offer of «قصة» after a third defeat (E4-02: combat
 * holds the fight until it is answered — combat.answerOffer), and the new fight sounds (C2-02 / C2-07: the perfect dodge's sand hiss,
 * a whiff's dull whoosh, the unguardable charge's war cry) through G.audio.sfx with the shipped samples — audio.js (p4_stable) is
 * not touched; the lead may move these four lines into audio.js's event table at the merge.
 */
import { Vector3 } from 'three';
import { bearingDeg, clamp } from '../core/math.js';
import { h, flag, fader, mover, ring, pop } from './dom.js';
import { UI_STRINGS } from './strings.ui.ar.js';

const CSS = `
.tb.guard { width: 66px; height: 66px; right: calc(var(--sa-r) + 128px); bottom: calc(var(--sa-b) + 70px); font-size: calc(17px * var(--ts)); background: radial-gradient(circle at 35% 30%, #f6ebd2, #d9c08e); }
.tb.guard.down { background: radial-gradient(circle at 35% 30%, #fff4da, #e9b44c); box-shadow: 0 0 16px #e9b44caa, 0 3px 12px #0009, inset 0 0 0 3px #fff4da; }
.tb.ctx.counter { box-shadow: 0 0 0 4px #ffd77a, 0 0 22px #ffcc55, 0 3px 12px #0009, inset 0 0 0 3px #b83a2c; }
.tb.ctx.qte { animation: cqte .32s ease-in-out infinite alternate; } @keyframes cqte { to { box-shadow: 0 0 0 6px #fff1c0, 0 0 26px #ffe08a, 0 3px 12px #0009; } }
.tb.ctx.locked { opacity: .45; filter: saturate(.2); transition: opacity .08s; }   /* a whiff: the brand / staff is locked (wolves.js) */
.chud { position: absolute; inset: 0; pointer-events: none; z-index: 6; }
.chud.off { display: none; }
.chud .poise { position: absolute; top: calc(var(--sa-t) + 18px); left: calc(var(--sa-l) + 86px); width: min(170px, calc(var(--sw) * 0.22)); direction: rtl; transition: opacity .3s; }
.chud .poise b { display: block; color: var(--ivory, #f1e4c8); font-size: calc(12px * var(--ts)); font-weight: 700; text-shadow: 0 1px 2px #000; margin-bottom: 3px; }
.chud .poise .trk { position: relative; height: 9px; border-radius: 5px; background: #1c120bb8; border: 1.5px solid #f1e4c8aa; overflow: hidden; }
.chud .poise .fill { position: absolute; inset: 0; transform-origin: right center; background: linear-gradient(90deg, #e9b44c, #b83a2c); will-change: transform; }
.chud .poise.low .fill { background: #d23a22; animation: cpl .5s ease-in-out infinite alternate; } @keyframes cpl { to { opacity: .45; } }
.chud .poise.off { opacity: 0; }
.chud .flash { position: absolute; inset: 0; opacity: 0; }
.chud .flash.hit { background: radial-gradient(ellipse at center, transparent 45%, #b0180c 100%); }
.chud .flash.parry { background: radial-gradient(ellipse at center, transparent 55%, #ffd77a 100%); }
.chud .flash.block { background: radial-gradient(ellipse at center, transparent 62%, #f1e4c8 100%); }
.chud .ret { position: absolute; left: 50%; top: 50%; width: 0; height: 0; opacity: 0; transition: opacity .2s; }
.chud .ret.on { opacity: 1; }
.chud .ret i { position: absolute; background: #f6ebd2; box-shadow: 0 0 2px #000; }
.chud .ret i.a { left: -1px; top: -16px; width: 2px; height: 9px; } .chud .ret i.b { left: -1px; top: 7px; width: 2px; height: 9px; }
.chud .ret i.c { top: -1px; left: -16px; height: 2px; width: 9px; } .chud .ret i.d { top: -1px; left: 7px; height: 2px; width: 9px; }
.chud .ret .ring { position: absolute; left: -26px; top: -26px; } .chud .ret .ring .bar { stroke: #e9b44c; } .chud .ret .ring .trk { stroke: #0b080655; }
.chud .glint { position: absolute; left: 0; top: 0; width: 90px; height: 90px; margin: -45px 0 0 -45px; opacity: 0; will-change: transform; }
.chud .glint::before { content: ''; position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle, #fffbe8 0 12%, #ffe08acc 22%, transparent 62%); }
.chud .glint::after { content: ''; position: absolute; left: 50%; top: 0; bottom: 0; width: 4px; margin-left: -2px; background: linear-gradient(transparent, #fffbe8, transparent); box-shadow: 0 0 8px #fff; transform: rotate(45deg); }
.chud .glint .ring { position: absolute; left: 6px; top: 6px; } .chud .glint .ring .bar { stroke: #fff1c0; } .chud .glint .ring .trk { stroke: transparent; }
.tb.dodge { width: 56px; height: 56px; right: calc(var(--sa-r) + 180px); bottom: calc(var(--sa-b) + 146px); font-size: calc(15px * var(--ts)); background: radial-gradient(circle at 35% 30%, #efe6d0, #c9b48a); }
.tb.dodge.down { background: radial-gradient(circle at 35% 30%, #fffaf0, #f0dca0); box-shadow: 0 0 14px #fff1c0aa, 0 3px 12px #0009; }
.chud .flash.evade { background: radial-gradient(ellipse at center, transparent 58%, #fff4d0 100%); }
.chud .evw { position: absolute; left: 50%; top: 30%; transform: translateX(-50%); color: #fff6dc; font-size: calc(22px * var(--ts)); font-weight: 800; text-shadow: 0 0 10px #e9b44c, 0 2px 3px #000; opacity: 0; }
.chud .offer { position: absolute; left: 50%; top: 18%; transform: translateX(-50%); width: min(460px, calc(var(--sw) * 0.8)); pointer-events: auto; background: #1c120be6; border: 2px solid #e9b44c; border-radius: 12px; padding: 12px 16px; color: var(--ivory, #f1e4c8); text-align: center; }
.chud .offer.off { display: none; }
.chud .offer b { display: block; color: #e9b44c; font-size: calc(13px * var(--ts)); margin-bottom: 4px; }
.chud .offer p { margin: 0 0 10px; font-size: calc(15px * var(--ts)); line-height: 1.6; }
.chud .offer .row { display: flex; gap: 10px; justify-content: center; }
.chud .offer button { min-height: 44px; min-width: 120px; padding: 6px 12px; border-radius: 22px; border: 2px solid #1c120b; font: inherit; font-size: calc(14px * var(--ts)); background: #f1e4c8; color: #1c120b; }
.chud .offer button.yes { background: #e9b44c; }
.card .sub { white-space: pre-line; }   /* p4_combat E4-06: «السالفة» is two lines (where · what is at stake) */
`;

const _v = new Vector3();

export function createCombatHud(G, root, ctx) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const el = h('div', 'chud off', root), on = flag(el, 'off', true);
  const poise = h('div', 'poise off', el); h('b', '', poise, G.t('combat.poise'));
  const trk = h('div', 'trk', poise), fill = h('i', 'fill', trk);
  const poiseOff = flag(poise, 'off', true), poiseLow = flag(poise, 'low');
  const flashes = { hit: h('div', 'flash hit', el), parry: h('div', 'flash parry', el), block: h('div', 'flash block', el), evade: h('div', 'flash evade', el) };
  const evw = h('div', 'evw', el, G.t('combat.evade'));
  // E4-02: the grandfather's offer (a panel of its own: the fight waits for the answer)
  const offer = h('div', 'offer off', el), offOff = flag(offer, 'off', true); h('b', '', offer, (G.story && G.story.names && G.story.names.mani) || '');
  const offLine = h('p', '', offer), offRow = h('div', 'row', offer);
  const offBtn = (key, yes) => { const b = h('button', yes ? 'yes' : '', offRow, G.t(key)); b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); ctx.vib(8); if (G.sys.combat) G.sys.combat.answerOffer(yes); }); };
  offBtn('combat.offer.story', true); offBtn('combat.offer.keep', false);
  let offerShown = null;
  const sfx = (id, o) => { if (G.audio && G.audio.sfx) G.audio.sfx(id, o); };
  const ret = h('div', 'ret', el); for (const c of ['a', 'b', 'c', 'd']) h('i', c, ret);
  const retRing = ring(ret, '', 23, 3), retOn = flag(ret, 'on');
  const gl = h('div', 'glint', el), glRing = ring(gl, '', 36, 3), glMove = mover(gl), glFade = fader(gl);
  let lastFill = -1, teachKey = null, rifleTaught = false;

  const flashFx = (k, a, ms) => pop(flashes[k], [{ opacity: a }, { opacity: 0 }], ms);
  G.events.on('combat:hit', e => {
    if (!e || e.on !== 'player') return;
    if (e.kind === 'hit') { flashFx('hit', 0.85, 420); ctx.vib(0); } else flashFx('block', 0.4, 220);
  });
  G.events.on('combat:parry', () => flashFx('parry', 0.7, 360));
  // C2-05 / C2-02(e): the perfect dodge — a white-gold edge, the word, a sand hiss; a plain evade only hisses softly
  G.events.on('combat:evade', e => {
    if (e && e.perfect) { flashFx('evade', 0.75, 380); pop(evw, [{ opacity: 0, transform: 'translateX(-50%) scale(.9)' }, { opacity: 1, transform: 'translateX(-50%) scale(1.05)', offset: 0.25 }, { opacity: 0, transform: 'translateX(-50%) scale(1)' }], 700); }
    sfx('sfx_scrape', { volume: e && e.perfect ? 0.8 : 0.45, rate: 1.6 }); if (e && e.perfect) sfx('sfx_whoosh2', { volume: 0.6, rate: 0.8 });
  });
  G.events.on('combat:whiff', e => sfx('sfx_whoosh', { volume: e && e.by === 'player' ? 0.45 : 0.55, rate: 0.66 }));   // a blow at nothing: dull
  G.events.on('combat:shout', () => { sfx('sfx_grunt', { volume: 1, rate: 0.55 }); sfx('sfx_drum', { volume: 0.55, rate: 0.62 }); });   // C2-07: the war cry (red = step aside)
  G.events.on('combat:knockdown', () => flashFx('hit', 1, 900));
  G.events.on('wolf:grapple', () => flashFx('hit', 0.7, 500));
  // an attacker winding up off screen: a glint on that edge (the camera turns to him too)
  G.events.on('combat:telegraph', e => {
    const F = e && e.foe, p = G.actors.player && G.actors.player.pos; if (!F || !p || !G.ui.hud) return;
    _v.set(F.pos.x, F.pos.y + 1.2, F.pos.z).project(G.camera);
    if (_v.z > 1 || Math.abs(_v.x) > 0.92 || Math.abs(_v.y) > 0.95) G.ui.hud.glint(bearingDeg(Math.atan2(F.pos.x - p.x, F.pos.z - p.z)));
  });
  G.events.on('rifle:reload', () => { if (G.ui.hud) G.ui.hud.toast(G.t('combat.rifle.reload'), 3); });

  const kb = key => (key && G.input.device !== 'touch' && UI_STRINGS[key + '.kb'] ? key + '.kb' : key);
  const H = {
    runWhenPaused: true,
    update() {
      const C = G.sys.combat; if (!C) return;
      const play = G.state.mode === 'play', ui = C.ui, fight = C.active;
      const shown = play && (!!fight || !!ui.mode || !!ui.qte);
      on(!shown);
      const of = shown && ui.offer ? ui.offer : null;
      if (of !== offerShown) { offerShown = of; offOff(!of); if (of) offLine.textContent = G.t(of.line); }
      // the tutorial prompt (also outside `shown`: cleared when the fight ends)
      let want = C.teach;
      if (ui.mode === 'rifle' && !rifleTaught && !want) want = 'combat.teach.rifle';
      if (want !== teachKey) {
        teachKey = want;
        if (G.ui.hud && G.ui.hud.prompt) G.ui.hud.prompt(want ? kb(want) : null, want === 'combat.teach.dodge' ? 'swipe' : want === 'combat.teach.guard' || want === 'combat.teach.rifle' ? 'hold' : want ? 'tap' : undefined);
      }
      if (ui.mode === 'rifle' && G.sys.steady && G.sys.steady.progress > 0.5) rifleTaught = true;
      if (!shown) return;
      // poise
      poiseOff(!fight);
      if (fight) {
        const k = clamp(C.player.poise / (C.player.maxPoise || 100), 0, 1), q = Math.round(k * 100) / 100;
        if (q !== lastFill) { lastFill = q; fill.style.transform = 'scaleX(' + q + ')'; }
        poiseLow(k < 0.3);
      }
      // matchlock reticle: the ring fills with the hold (الثبات)
      const aiming = ui.mode === 'rifle'; retOn(aiming);
      if (aiming) retRing.set(ui.hold === 'combat.rifle.fire' ? 1 : (G.sys.steady && G.sys.steady.activeRequest ? G.sys.steady.progress : 0));
      // close-quarters glint
      const Q = ui.qte;
      if (Q && Q.phase === 'glint') {
        let x = G.stage.w / 2, y = G.stage.h * 0.45;
        if (Q.at) {
          const a = typeof Q.at === 'function' ? Q.at() : Q.at;
          if (a) { if (a.isObject3D) a.getWorldPosition(_v); else _v.set(a.x, a.y === undefined ? G.world.terrain.heightAt(a.x, a.z) + 0.6 : a.y, a.z);
            _v.project(G.camera); if (_v.z < 1) { x = clamp((_v.x * 0.5 + 0.5) * G.stage.w, 60, G.stage.w - 60); y = clamp((-_v.y * 0.5 + 0.5) * G.stage.h, 60, G.stage.h - 60); } }
        }
        glMove(x, y); glFade(1); glRing.set(1 - Q.t / Q.window);
      } else glFade(0);
    },
  };
  return H;
}
