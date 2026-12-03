/**
 * Tiny DOM helpers for the UI views. Everything that is written every frame goes through a cached setter
 * (`flag`, `mover`, `fader`, `texter`, `attr`) so the DOM is touched only when a value really changes.
 */

/** create an element */
export function h(tag, cls, parent, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}

/** an inline-SVG icon wrapper (`<span class="ic …">`) */
export function icon(markup, cls, parent) {
  const e = h('span', cls ? 'ic ' + cls : 'ic', parent);
  e.innerHTML = markup;
  e.setAttribute('aria-hidden', 'true');
  return e;
}

/** cached class toggle → set(on) */
export function flag(el, cls, init = false) {
  let cur = !!init;
  if (cur) el.classList.add(cls);
  return on => { on = !!on; if (on !== cur) { cur = on; el.classList.toggle(cls, on); } return on; };
}

/** cached translate → set(x, y) (half-pixel steps) */
export function mover(el) {
  let lx = NaN, ly = NaN;
  return (x, y) => {
    x = Math.round(x * 2) / 2; y = Math.round(y * 2) / 2;
    if (x !== lx || y !== ly) { lx = x; ly = y; el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'; }
  };
}

/** cached opacity → set(0..1) (2 % steps) */
export function fader(el) {
  let lo = NaN;
  return o => { o = Math.round(o * 50) / 50; if (o !== lo) { lo = o; el.style.opacity = String(o); } };
}

/** cached textContent → set(string) */
export function texter(el) {
  let lt = null;
  return s => { if (s !== lt) { lt = s; el.textContent = s; } };
}

/** cached numeric attribute / style property → set(number); `q` = quantisation steps per unit */
export function numAttr(el, name, q = 100, asStyle = false, unit = '') {
  let lv = NaN;
  return v => {
    v = Math.round(v * q) / q;
    if (v !== lv) { lv = v; if (asStyle) el.style.setProperty(name, v + unit); else el.setAttribute(name, String(v)); }
  };
}

/** a ring (SVG circle) whose stroke fills with progress 0..1 → { el, set(p) } */
export function ring(parent, cls, r, stroke) {
  const size = (r + stroke) * 2, c = size / 2, len = 2 * Math.PI * r;
  const wrap = h('span', 'ring ' + (cls || ''), parent);
  wrap.innerHTML =
    `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">` +
    `<circle class="trk" cx="${c}" cy="${c}" r="${r}" fill="none" stroke-width="${stroke}"/>` +
    `<circle class="bar" cx="${c}" cy="${c}" r="${r}" fill="none" stroke-width="${stroke}" stroke-linecap="round" ` +
    `stroke-dasharray="${len.toFixed(2)}" stroke-dashoffset="${len.toFixed(2)}" transform="rotate(-90 ${c} ${c})"/></svg>`;
  const bar = wrap.querySelector('.bar');
  let lp = 0;
  return {
    el: wrap,
    set(p) {
      p = p < 0 ? 0 : p > 1 ? 1 : p; p = Math.round(p * 250) / 250;
      if (p !== lp) { lp = p; bar.setAttribute('stroke-dashoffset', (len * (1 - p)).toFixed(2)); }
    },
  };
}

/** Rotated stage (phone held upright): the browser does not pan a rotated scroller, so touch drag-scroll is done here (CSS turns native panning off there).
 *  Capture phase: a drag may start on a button. A drag longer than 8 px swallows the click that would follow it. A slider (.sl) keeps a
 *  sideways drag; a vertical one scrolls (the slider itself never moves on it — p1_ui UX-04). */
export function enablePanelScroll(stage, body) {
  const point = { x: 0, y: 0 };
  let id = null, py = 0, sy = 0, sx = 0, dragged = false, rng = null;
  body.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !stage.rotated || id !== null) return;
    rng = e.target.closest ? e.target.closest('.sl') : null;
    if (!rng && e.target.closest && e.target.closest('input,textarea')) return;
    id = e.pointerId; dragged = false; stage.toLocal(e.clientX, e.clientY, point); py = sy = point.y; sx = point.x;
  }, true);
  body.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    stage.toLocal(e.clientX, e.clientY, point);
    if (!dragged) {
      const ay = Math.abs(point.y - sy), ax = Math.abs(point.x - sx);
      if (rng) { if (ax > 6 && ax > ay) { id = null; return; } if (ay < 8 || ay < ax) return; }   // on a slider: sideways = adjust it, vertical = scroll
      else if (ay < 8) return;
    }
    dragged = true; if (rng) { e.preventDefault(); e.stopPropagation(); } body.scrollTop -= point.y - py; py = point.y;
  }, true);
  const end = e => { if (e.pointerId === id) id = null; };
  body.addEventListener('pointerup', end, true); body.addEventListener('pointercancel', end, true);
  body.addEventListener('click', e => { if (dragged) { dragged = false; e.stopPropagation(); e.preventDefault(); } }, true);
}

/**
 * Activation for menu-style buttons: click (touch / mouse / pen) plus Enter / Space on a focused button
 * (the kernel's key handler calls preventDefault on those keys, which suppresses the native click).
 */
export function onPress(el, fn) {
  el.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(e); });
  el.addEventListener('keydown', e => {
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) fn(e); }
  });
  el.addEventListener('pointerdown', e => e.stopPropagation());
}

/**
 * p5_smooth S3: run `fn` at the start of the next frame (G.ui.early, after the browser has laid this frame out) — restarts a CSS
 * transition / animation (class off now, on next frame) without reading layout right after a write (`void el.offsetWidth`, a forced
 * layout). Pass a function made once (no closure per call); a function queued twice runs once. Guards inside `fn` re-check the state.
 */
let qA = [], qB = [];
export function nextFrame(fn) { if (qA.indexOf(fn) < 0) qA.push(fn); }
/** run what was queued for this frame (what these functions queue runs on the next one) */
export function flushNext() {
  if (!qA.length) return;
  const q = qA; qA = qB; qB = q;
  for (let i = 0; i < q.length; i++) q[i]();
  q.length = 0;
}

/** one-shot keyframe animation (Web Animations API; silently skipped where it is missing) */
export function pop(el, frames, ms, easing = 'ease-out') {
  if (!el.animate) return null;
  try { return el.animate(frames, { duration: ms, easing, fill: 'none' }); } catch { return null; }
}
