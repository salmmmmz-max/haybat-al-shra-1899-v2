/** Dialogue panel with typewriter, and the choices overlay (0.7 s input lock; `confirm` options need a 0.5 s hold). */
import { h, icon, flag, ring, onPress, nextFrame } from './dom.js';
import { ICONS, SPEAKER } from './art.js';

export function createDialogue(G, root, ctx) {
  const tap = h('div', 'dlg-tap hidden', root);
  const el = h('div', 'dlg hidden', root), name = h('div', 'name', el), text = h('div', 'text', el);
  const tA = h('span', 'a', text), tB = h('span', 'b', text); icon(ICONS.next, 'next', el);
  const on = flag(el, 'on'), done = flag(el, 'done');
  let full = '', shown = 0, vis = false, hideT = 0;
  const speed = () => (G.state.fastText ? 1e5 : 55 * ((G.save && G.save.settings.textSpeed) || 1));   // p4_combat E4-06: «سرعة النص»
  let autoT = 0;                                                     // p4_combat E4-06: «تقدّم الحوار تلقائيًا» (a reading time, then skip)
  const skip = e => { e.preventDefault(); e.stopPropagation(); G.input.tap('skip'); };
  tap.addEventListener('pointerdown', skip); el.addEventListener('pointerdown', skip);

  const box = h('div', 'choices hidden', root);
  let opts = [], lockT = 0, holdIdx = -1, holdT = 0, chosen = false, boxOn = false, holdHint = null;
  // a choice is made by the player's hand on the open screen: never while paused or while a menu covers it
  const blocked = () => G.time.scale === 0 || ctx.menuOpen();
  function choose(i) { if (chosen || blocked()) return; chosen = true; ctx.vib(18); G.events.emit('ui:choice', { index: i }); }
  // p1_ui C2-09 / C4-11 / UX-08: letting go before the fill completes says why nothing happened — the fill sinks back from at
  // least a third and the «hold» line under the options pulses (with a soft tick)
  const NUDGE = 0.45;
  function cancelHold(nudge) {
    if (holdIdx < 0) return;
    const o = opts[holdIdx]; holdIdx = -1;
    if (!nudge || chosen) { o.el.style.setProperty('--p', 0); return; }
    o.p0 = Math.max(0.34, Math.min(1, holdT / holdTime())); o.nudge = NUDGE; o.el.classList.add('nudge'); ctx.vib(10);
    if (holdHint) { holdHint.classList.remove('nudge'); nextFrame(nudgeOn); }   // p5_smooth S3: restarted next frame (no forced layout)
  }
  const nudgeOn = () => { if (holdHint) holdHint.classList.add('nudge'); };
  const onT = () => { if (vis) on(true); };
  const holdTime = () => (G.state.fastText ? 0.05 : 0.5);

  const dialogue = {
    get typing() { return shown < full.length; },
    show({ who, name: nm, text: tx }) {
      full = tx || ''; shown = 0; name.textContent = nm || ''; el.style.setProperty('--plate', SPEAKER[who] || '#5b3a22');
      tA.textContent = ''; tB.textContent = full; done(false);
      if (G.state.fastText) dialogue.finishTyping();
      if (!vis && ctx.lbSnap) ctx.lbSnap();                       // p1_ui C2-18: no black bar still sliding out under a new panel
      // p5_smooth S3: a hidden panel fades in from the next frame (it was `void el.offsetWidth` — a forced layout on every line);
      // the HUD re-reads its height then (ctx.dlgDirty)
      const wasHidden = el.classList.contains('hidden');
      vis = true; ctx.dlgOn = true; ctx.dlgDirty = true; hideT = 0; el.classList.remove('hidden'); tap.classList.toggle('hidden', boxOn);
      if (wasHidden) nextFrame(onT); else on(true);
    },
    hide() { vis = false; ctx.dlgOn = false; on(false); tap.classList.add('hidden'); hideT = 0.25; },
    finishTyping() { shown = full.length; tA.textContent = full; tB.textContent = ''; done(true); },
    choices(prompt, options) {
      box.textContent = ''; opts = []; chosen = false; holdIdx = -1; boxOn = true; holdHint = null; tap.classList.add('hidden');
      box.classList.toggle('many-options', options.length >= 4);
      if (prompt) h('div', 'prompt', box, prompt);
      options.forEach((o, i) => {
        const b = h('button', 'opt lock' + (o.confirm ? ' confirm' : ''), box); h('i', 'fill', b); h('span', 'lbl', b, o.label);
        const rec = { el: b, confirm: !!o.confirm, nudge: 0, p0: 0 };
        if (o.confirm) {
          b.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); if (lockT > 0 || chosen) return; rec.nudge = 0; b.classList.remove('nudge'); holdIdx = i; holdT = 0; try { b.setPointerCapture(e.pointerId); } catch { /* */ } });
          const rel = () => { if (holdIdx === i) cancelHold(true); };
          b.addEventListener('pointerup', rel); b.addEventListener('pointercancel', rel); b.addEventListener('lostpointercapture', rel);
          b.addEventListener('keydown', e => { if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat && lockT <= 0 && !chosen) { e.preventDefault(); e.stopPropagation(); rec.nudge = 0; holdIdx = i; holdT = 0; } });
          b.addEventListener('keyup', e => { if (holdIdx === i) cancelHold(true); });
        } else onPress(b, () => { if (lockT <= 0) choose(i); });
        opts.push(rec);
      });
      // the hold is said, not guessed: one line under the options (SCRIPT §3 `prompt.confirm`)
      if (options.some(o => o.confirm)) {
        holdHint = h('div', 'hold-hint', box); icon(ICONS.hold, '', holdHint);
        h('span', '', holdHint, G.t(G.story && G.story.text && G.story.text['prompt.confirm'] ? 'prompt.confirm' : 'ui.hold'));
      }
      lockT = G.state.fastText ? 0.05 : 0.7;
      box.classList.remove('hidden');
    },
    hideChoices() { box.classList.add('hidden'); boxOn = false; cancelHold(false); if (vis) tap.classList.remove('hidden'); },
    get choosing() { return boxOn; },
    update(dt) {
      if (G.time.scale === 0) { cancelHold(false); return; }
      if (shown < full.length) {
        shown = Math.min(full.length, shown + dt * speed()); const n = Math.floor(shown);
        if (n !== tA._n) { tA._n = n; tA.textContent = full.slice(0, n); tB.textContent = full.slice(n); }
        if (shown >= full.length) done(true);
      }
      if (vis && !boxOn && shown >= full.length && G.save && G.save.settings.autoAdvance && G.state.mode === 'dialogue') {
        autoT += dt; if (autoT >= 1.2 + 0.06 * full.length / ((G.save.settings.textSpeed) || 1)) { autoT = 0; G.input.tap('skip'); }
      } else autoT = 0;
      if (hideT > 0) { hideT -= dt; if (hideT <= 0 && !vis) el.classList.add('hidden'); }
      if (lockT > 0) { lockT -= dt; if (lockT <= 0) for (const o of opts) o.el.classList.remove('lock'); }
      if (holdIdx >= 0 && blocked()) cancelHold(false);          // pause / a menu interrupts a hold: it restarts from zero on the next press
      if (holdIdx >= 0) {
        holdT += dt; const p = Math.min(1, holdT / holdTime()); opts[holdIdx].el.style.setProperty('--p', p.toFixed(2));
        if (p >= 1) { const i = holdIdx; holdIdx = -1; choose(i); }
      }
      for (let i = 0; i < opts.length; i++) {                      // a released hold sinks back (the nudge)
        const o = opts[i]; if (!(o.nudge > 0) || i === holdIdx) continue;
        o.nudge -= dt; const k = Math.max(0, o.nudge / NUDGE);
        o.el.style.setProperty('--p', (o.p0 * k).toFixed(2)); if (k <= 0) o.el.classList.remove('nudge');
      }
    },
  };
  dialogue.el = el; ctx.dlgEl = el;
  return dialogue;
}
