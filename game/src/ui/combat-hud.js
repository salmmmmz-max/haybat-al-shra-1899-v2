/**
 * Combat HUD (p2_combat) — mounted by the UI root with one line (it registers itself in the loop, runWhenPaused). A dumb view of
 * G.sys.combat: Dhari's poise bar «الثبات», hit / block / parry flashes, the tutorial prompt (combat.teach → hud.prompt, keyboard
 * wording on desktop), the edge glint for an attacker winding up off screen, the matchlock reticle with its steady ring, and the
 * close-quarters glint (G.sys.combat.ui.qte). Owns the CSS of the fight buttons that touch.js makes («صدّ», «تنحَّ», the counter glow).
 * p4_combat: the perfect-dodge edge flash + word (C2-05), the grandfather's offer of «قصة» after a third defeat (E4-02: combat
 * holds the fight until it is answered — combat.answerOffer). P6-SOUND: its fight sounds (evade hiss, whiff, the charge's war cry)
 * moved into audio.js's event table (one place maps every event to a sample; the charge no longer stacks three grunts).
 */
import { Vector3 } from 'three';
import { bearingDeg, clamp } from '../core/math.js';
import { arDigits } from '../core/strings.js';
import { h, flag, fader, mover, ring, pop } from './dom.js';
import { UI_STRINGS } from './strings.ui.ar.js';


const _v = new Vector3();

export function createCombatHud(G, root, ctx) {
  const el = h('div', 'chud off', root), on = flag(el, 'off', true);
  const poise = h('div', 'poise off', el), playerName = h('b', '', poise, G.t('combat.poise'));
  const trk = h('div', 'trk', poise), fill = h('i', 'fill', trk);
  const poiseOff = flag(poise, 'off', true), poiseLow = flag(poise, 'low');
  const leader = h('div', 'leader', poise); leader.hidden = true;
  const name = h('div', 'name', leader), foeName = h('b', '', name);
  const value = h('span', 'value', name);
  const leaderTrack = h('div', 'trk', leader), loss = h('i', 'loss', leaderTrack), remaining = h('i', 'remaining', leaderTrack);
  leaderTrack.setAttribute('role', 'progressbar');
  let leaderFoe = null, lastPoise = -1, lossUntil = 0;
  function showLeader(foe) {
    if (foe !== leaderFoe) {
      leaderFoe = foe; lastPoise = -1; lossUntil = 0;
      leader.hidden = !foe;
      playerName.textContent = G.t(foe ? 'combat.poise.dhari' : 'combat.poise');
      if (foe) {
        foeName.textContent = foe.poiseLabel || G.story.names.leader;
        leaderTrack.setAttribute('aria-label', foe.poiseLabel || G.t('combat.poise.leader'));
        leaderTrack.setAttribute('aria-valuemax', String(foe.maxPoise));
      }
    }
    if (!foe) return;
    if (foe.poise !== lastPoise) {
      const k = clamp(foe.poise / foe.maxPoise, 0, 1);
      if (foe.poise < lastPoise) {
        loss.style.transform = 'scaleX(' + (lastPoise / foe.maxPoise) + ')';
        lossUntil = G.time.now + 0.65;
      }
      remaining.style.transform = 'scaleX(' + k + ')';
      if (!lossUntil) loss.style.transform = remaining.style.transform;
      value.textContent = arDigits(Math.ceil(foe.poise));
      leaderTrack.setAttribute('aria-valuenow', String(foe.poise));
      lastPoise = foe.poise;
    }
    if (lossUntil && G.time.now >= lossUntil) { loss.style.transform = remaining.style.transform; lossUntil = 0; }
  }
  const flashes = { hit: h('div', 'flash hit', el), parry: h('div', 'flash parry', el), block: h('div', 'flash block', el), evade: h('div', 'flash evade', el) };
  const result = h('span', 'result', poise);
  result.setAttribute('role', 'status');
  result.setAttribute('aria-atomic', 'true');
  let resultUntil = 0, lastQueued = null;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => reduced.matches || G.save.settings.reduceMotion || G.save.settings.reduceShake;
  const calmClass = flag(root, 'calm-combat');
  function feedback(key) {
    result.textContent = G.t(key);
    resultUntil = G.time.now + 1.0;
  }
  // E4-02: the grandfather's offer (a panel of its own: the fight waits for the answer)
  const offer = h('div', 'offer off', el), offOff = flag(offer, 'off', true); h('b', '', offer, (G.story && G.story.names && G.story.names.mani) || '');
  const offLine = h('p', '', offer), offRow = h('div', 'row', offer);
  const offBtn = (key, yes) => { const b = h('button', yes ? 'yes' : '', offRow, G.t(key)); b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); ctx.vib(8); if (G.sys.combat) G.sys.combat.answerOffer(yes); }); };
  offBtn('combat.offer.story', true); offBtn('combat.offer.keep', false);
  let offerShown = null;
  const ret = h('div', 'ret', el); for (const c of ['a', 'b', 'c', 'd']) h('i', c, ret);
  const retRing = ring(ret, '', 23, 3), retOn = flag(ret, 'on');
  const gl = h('div', 'glint', el), glRing = ring(gl, '', 36, 3), glMove = mover(gl), glFade = fader(gl);
  let lastFill = -1, teachKey = null, teachDevice = null, rifleTaught = false;
  let techniquePending = 0, techniqueTaught = 0, techniqueUntil = 0, techniqueLesson = null;
  const hintTechnique = bit => { if (!(techniqueTaught & bit) && G.sys.combat?.technique) techniquePending = bit; };

  const flashFx = (k, a, ms) => { if (!calm()) pop(flashes[k], [{ opacity: a }, { opacity: 0 }], ms); };
  G.events.on('combat:hit', e => {
    if (!e) return;
    if (e.kind === 'block') { feedback(e.on === 'player' ? 'combat.read.block' : 'combat.read.deflected'); if (e.on !== 'player') hintTechnique(1); }
    else if (e.kind === 'counter') feedback('combat.read.counter');
    if (e.on !== 'player') return;
    if (e.kind === 'hit') { flashFx('hit', 0.85, 420); ctx.vib(0); } else flashFx('block', 0.4, 220);
  });
  G.events.on('combat:parry', () => { feedback('combat.read.parry'); flashFx('parry', 0.7, 360); hintTechnique(2); });
  G.events.on('combat:technique', e => {
    if (e.phase === 'whiff') feedback('combat.read.miss');
    else if (e.phase === 'cancel') feedback('combat.read.cancel');
    else if (e.phase === 'hit' && (e.kind === 'shove' || e.guarded)) feedback(e.kind === 'shove' ? 'combat.read.shove' : 'combat.read.break');
  });
  G.events.on('combat:end', () => { result.textContent = ''; resultUntil = techniqueUntil = techniquePending = 0; });
  // A plain evade only hisses softly. The perfect dodge opens the same touch counter as a parry.
  G.events.on('combat:evade', e => {
    if (e && e.perfect) { feedback('combat.evade'); flashFx('evade', 0.75, 380); hintTechnique(2); }
  });
  G.events.on('combat:knockdown', () => flashFx('hit', 1, 900));
  G.events.on('wolf:grapple', () => flashFx('hit', 0.7, 500));
  // an attacker winding up off screen: a glint on that edge (the camera turns to him too)
  G.events.on('combat:telegraph', e => {
    const F = e && e.foe, p = G.actors.player && G.actors.player.pos; if (!F || !p || !G.ui.hud) return;
    _v.set(F.pos.x, F.pos.y + 1.2, F.pos.z).project(G.camera);
    if (_v.z > 1 || Math.abs(_v.x) > 0.92 || Math.abs(_v.y) > 0.95) G.ui.hud.glint(bearingDeg(Math.atan2(F.pos.x - p.x, F.pos.z - p.z)));
  });
  G.events.on('rifle:reload', () => { if (G.ui.hud) G.ui.hud.toast(G.t('combat.rifle.reload'), 3); });

  const H = {
    runWhenPaused: true,
    update() {
      const C = G.sys.combat; if (!C) return;
      calmClass(calm());
      const queued = C.actionState?.('strike')?.queuedAction || null;
      if (queued && queued !== lastQueued) feedback(queued === 'dodge' ? 'combat.read.queuedDodge' : 'combat.read.queued');
      lastQueued = queued;
      if (resultUntil && G.time.now >= resultUntil) { result.textContent = ''; resultUntil = 0; }
      const play = G.state.mode === 'play', ui = C.ui, fight = C.active;
      let solo = null;
      if (fight) for (const foe of fight.foes) if (!foe.out && foe.engaged && foe.visible) {
        if (solo) { solo = null; break; }
        solo = foe;
      }
      showLeader(solo && solo.style === 'leader' ? solo : null);
      const shown = play && (!!fight || !!ui.mode || !!ui.qte);
      on(!shown);
      const of = shown && ui.offer ? ui.offer : null;
      if (of !== offerShown) { offerShown = of; offOff(!of); if (of) offLine.textContent = G.t(of.line); }
      // the tutorial prompt (also outside `shown`: cleared when the fight ends)
      let want = C.teach;
      if (!ui.counter) {
        if (techniquePending === 2) techniquePending = 0;
        if (techniqueLesson === 'combat.teach.shove') techniqueUntil = 0;
      }
      if (!want && play && C.technique) {
        if (techniquePending) {
          techniqueLesson = techniquePending === 2 ? 'combat.teach.shove' : 'combat.teach.technique';
          techniqueTaught |= techniquePending; techniquePending = 0; techniqueUntil = G.time.now + 4;
        }
        if (G.time.now < techniqueUntil) want = techniqueLesson;
      }
      if (ui.mode === 'rifle' && !rifleTaught && !want) want = 'combat.teach.rifle';
      const device = G.input.device;
      if (want !== teachKey || (want && device !== teachDevice)) {
        teachKey = want; teachDevice = device;
        const variant = want && device !== 'touch' && want + (device === 'gamepad' ? '.pad' : '.kb');
        G.ui.hud?.prompt?.(UI_STRINGS[variant] ? variant : want, want === 'combat.teach.dodge' ? 'swipe' : want === 'combat.teach.guard' || want === 'combat.teach.rifle' ? 'hold' : want === techniqueLesson ? null : want ? 'tap' : undefined);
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
