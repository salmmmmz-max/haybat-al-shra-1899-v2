/**
 * The tester panel «سطر المختبر» (S1-WORLD item 6 · PRIVACY-REVIEW §15) — a lazy chunk opened by world mode (the version label's long
 * press, or a tap on it with ?tester=1). The line is built and encoded (systems/codec.js, type 3) when the panel opens, so «انسخ السطر»
 * writes the clipboard synchronously inside the tap (Safari may refuse a copy after async work in the tap [unverified on a device]);
 * if the write is refused, the code stays selected in a read-only box for a manual copy. One Arabic line says what is in it before
 * anything is copied. Nothing is sent from here.
 *   openTester(G, world) → Promise (resolves once the code is shown) · the panel element is made once and reused
 */
// (its own two DOM helpers, as ui/dom.js's h / onPress: importing dom.js would split it out of the world entry's boot bundle)
const h = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; };
const onPress = (el, fn) => { el.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(e); }); el.addEventListener('pointerdown', e => e.stopPropagation()); };

let el = null, code = '';

export async function openTester(G, world) {
  const t = G.t;
  if (!el) {
    el = h('div', 'menu dim w-tester', G.ui.root); el.style.zIndex = '84';
    el.addEventListener('pointerdown', e => e.stopPropagation());
    const p = h('div', 'panel', el); h('div', 'sadu t', p); h('h2', '', p, t('w.tester.title'));
    const body = h('div', 'body', p); h('div', 'sadu b', p);
    const ex = h('p', 'w-t-ex', body, t('w.tester.explain')); ex.style.cssText = 'margin:0;text-align:center;line-height:1.7';
    const ta = h('textarea', 'w-t-code', body); ta.readOnly = true; ta.rows = 3; ta.dir = 'ltr'; ta.setAttribute('aria-label', t('w.tester.title'));
    ta.style.cssText = 'width:100%;box-sizing:border-box;font:12px/1.4 monospace;word-break:break-all;resize:none;border-radius:6px;padding:6px;background:#fffaf0;color:#2a1c12;border:1px solid #8a6a48;user-select:text;-webkit-user-select:text';
    const note = h('p', 'w-t-note', body); note.style.cssText = 'margin:0;text-align:center;font-size:.9em;min-height:1.2em';
    const row = h('div', 'col pair', body);
    const copy = h('button', 'opt primary', row, t('w.tester.copy'));
    onPress(copy, () => {
      if (!code) return;
      const manual = () => { ta.focus(); ta.select(); ta.setSelectionRange(0, code.length); let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; } note.textContent = ok ? t('w.tester.copied') : t('w.tester.manual'); };
      try {
        const w = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(code) : null;   // inside the tap, no await before it
        if (w) w.then(() => { note.textContent = t('w.tester.copied'); }, manual); else manual();
      } catch { manual(); }
    });
    onPress(h('button', 'opt', row, t('w.tester.close')), () => { el.classList.remove('on'); el.classList.add('hidden'); });
    el._ta = ta; el._note = note; el._copy = copy;
  }
  el._note.textContent = t('w.tester.building'); el._ta.value = ''; code = ''; el._copy.disabled = true;
  el.classList.remove('hidden'); void el.offsetWidth; el.classList.add('on');
  const { encode, TYPES } = await import('../systems/codec.js');
  code = await encode(TYPES.tester, world.testerLine());
  el._ta.value = code; el._note.textContent = ''; el._copy.disabled = false;
  return code;
}
