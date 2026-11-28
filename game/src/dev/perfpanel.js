/**
 * OSS-03 (p4_base) — on-device measurement panel for production builds, opened with ?perf=1. main.js imports this module only when
 * the flag is present: it is a lazy chunk (esbuild splitting), so without the flag it costs nothing (not in the boot bundle, no
 * rAF callback, no DOM). Written here (no npm package).
 * Measures, per chapter (a chapter's window starts when it is first seen; loading, title and hidden-tab frames are not counted):
 *   frame interval p50 / p95 / p99 (intervals between DRAWN frames — rAF callbacks the frame cap skips are not counted — in a
 *   0.25 ms histogram, 0–250 ms; longer = overflow, shown ≥250),
 *   frames > 33 ms and > 50 ms per minute, peak draw calls and triangles (renderer.info after the game's own render: the game's
 *   rAF callback is registered first, so it runs first in every frame).
 * Shows also: quality tier, dynamic-resolution scale, canvas size, devicePixelRatio, GPU string when exposed (WEBGL_debug_renderer_info,
 *   else gl.RENDERER; Safari says "Apple GPU" — no error when empty), navigator.deviceMemory (Chromium only), cores.
 * «نسخ» copies ONE line of JSON (all chapters seen so far) with navigator.clipboard inside the click; when that is refused or
 * missing, the line is shown selected in a text box (and document.execCommand('copy') is tried) so it can be copied by hand.
 * p5_smooth S1 — long-frame attribution: every drawn interval over 33 ms is filed by the game's own work (G.loop.workMs: the tick,
 *   GC inside it included) of that frame and of the frame before it, the larger of the two deciding the bucket:
 *   lf.ours = work ≥ 12 ms (our tick) · lf.mid = 6–12 ms · lf.out = work < 6 ms (outside our tick: GC between frames, the compositor
 *   or GPU, Safari itself); lf.ev = how many of them had a resize, an orientation change or a visibility change within 500 ms (before
 *   or after). Per chapter also: lfb = the 3 beats with the most long frames, lfw = the 3 longest [ms, work, work before, beat, ev 0/1],
 *   wk = work p50/p95/p99 over all counted frames (0.1 ms bins; Safari rounds performance.now() to 1 ms), rs = resizes (bursts of
 *   window / visualViewport 'resize' events, ≥ 100 ms apart). Nothing here allocates per frame (a beat's counter: its first long frame).
 *   Fix (review 1b): a frame's work also counts the ms of prewarm.drawAll run since the last frame (G.prewarm.stats.dms): the director
 *   draws a cold-started beat once under the black fade (a retry, a continue) outside the loop's measured tick, so the long frame it
 *   causes is filed as ours, not as Safari's. drawAll leaves renderer.info reset, so calls / tris stay the game's own render's.
 */
const BIN = 0.25, NB = 1000, CAP = BIN * NB;      // histogram: 0.25 ms bins up to 250 ms, + overflow (reported as 250 = "≥ 250")
const WBIN = 0.1, WNB = 600;                      // work histogram: 0.1 ms bins up to 60 ms, + overflow
const LONG = 33.4, NEAR = 500;                    // a long frame (as gt33) · "within 500 ms" of a resize / orientation / visibility change

export default function createPerfPanel(G) {
  const chapters = {};                             // chapter number → stats
  let last = 0, lastF = -1, cur = null, shownAt = 0, prevWork = 0, dSeen = 0;
  const stat = n => chapters[n] || (chapters[n] = { h: new Uint32Array(NB + 1), n: 0, ms: 0, gt33: 0, gt50: 0, calls: 0, tris: 0,
    wh: new Uint32Array(WNB + 1), ours: 0, mid: 0, out: 0, ev: 0, rs: 0, beats: {}, top: [[0, 0, 0, '', 0, 0], [0, 0, 0, '', 0, 0], [0, 0, 0, '', 0, 0]] });
  const pct = (s, p) => {
    if (!s.n) return null; const k = Math.ceil(s.n * p); let c = 0;
    for (let i = 0; i <= NB; i++) { c += s.h[i]; if (c >= k) return i === NB ? CAP : +((i + 0.5) * BIN).toFixed(2); }
    return null;
  };
  const wpct = (s, p) => {
    if (!s.n) return null; const k = Math.ceil(s.n * p); let c = 0;
    for (let i = 0; i <= WNB; i++) { c += s.wh[i]; if (c >= k) return i === WNB ? WBIN * WNB : +((i + 0.5) * WBIN).toFixed(2); }
    return null;
  };
  // S1: resize / orientation / visibility changes. A change marks the long frames of the last 500 ms (a small ring), and a long frame
  // checks the last change before it, so «within 500 ms» holds on both sides.
  let evAt = -1e9, rsAt = -1e9; const RING = 8, ringTs = new Float64Array(RING), ringS = new Array(RING).fill(null), ringOn = new Uint8Array(RING); let ringK = 0;
  const change = () => {
    const t = performance.now(); evAt = t;
    for (let i = 0; i < RING; i++) if (ringS[i] && !ringOn[i] && t - ringTs[i] <= NEAR) { ringOn[i] = 1; ringS[i].ev++; markTop(ringS[i], ringTs[i]); }
  };
  // a resize counts once per burst (events ≥ 100 ms apart) in the chapter being played (the iOS bar sliding fires many)
  const onResize = () => { const t = performance.now(); if (cur && t - rsAt > 100) cur.rs++; rsAt = t; change(); };
  window.addEventListener('resize', onResize); window.addEventListener('orientationchange', change);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', change);
  /** the 3 longest frames of a chapter: rows [ms, work, work before, beat, ev, ts] (ts finds the row again when a later change marks it) */
  function keepTop(s, ms, w, w0, beat, ev, ts) {
    const t = s.top; let j = 0;
    while (j < 3 && ms <= t[j][0]) j++;
    if (j === 3) return;
    const r = t[2]; for (let i = 2; i > j; i--) t[i] = t[i - 1]; t[j] = r;   // reuse the dropped row (no allocation)
    r[0] = Math.round(ms * 10) / 10; r[1] = Math.round(w * 10) / 10; r[2] = Math.round(w0 * 10) / 10; r[3] = beat; r[4] = ev ? 1 : 0; r[5] = ts;
  }
  function markTop(s, ts) { for (let i = 0; i < 3; i++) if (s.top[i][5] === ts) s.top[i][4] = 1; }
  let gpu = '';
  try { const gl = G.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ''); } catch { gpu = ''; }
  const nav = typeof navigator !== 'undefined' ? navigator : {};

  function frame(ts) {
    requestAnimationFrame(frame);
    if (G.time.frame === lastF) return;            // p4 integration: the frame cap (loop.js PF-03) drew nothing this vsync
    lastF = G.time.frame;
    const dt = ts - last; last = ts;
    const mode = G.state.mode, pw = G.prewarm && G.prewarm.stats, dm = pw ? pw.dms || 0 : 0;
    const w = (G.loop.workMs || 0) + dm - dSeen; dSeen = dm;      // + drawAll run since the last frame (outside the tick)
    if (dt <= 0 || dt > 1000 || document.hidden || mode === 'loading' || mode === 'title' || mode === 'boot' || !G.state.chapter) { prevWork = w; return; }
    const s = cur = stat(G.state.chapter);
    s.h[Math.min(NB, Math.floor(dt / BIN))]++; s.n++; s.ms += dt;
    if (dt > LONG) s.gt33++; if (dt > 50) s.gt50++;
    const w0 = prevWork; prevWork = w;
    s.wh[Math.min(WNB, Math.floor(w / WBIN))]++;
    if (dt > LONG) {                                // S1: file the long frame by the game's work of this frame and the one before
      const wm = w > w0 ? w : w0, near = ts - evAt <= NEAR;
      if (wm >= 12) s.ours++; else if (wm < 6) s.out++; else s.mid++;
      if (near) s.ev++;
      const b = G.state.beat || '-'; s.beats[b] = (s.beats[b] || 0) + 1;
      ringTs[ringK] = ts; ringS[ringK] = s; ringOn[ringK] = near ? 1 : 0; ringK = (ringK + 1) % RING;
      keepTop(s, dt, w, w0, b, near, ts);
    }
    const inf = G.renderer.info.render; if (inf.calls > s.calls) s.calls = inf.calls; if (inf.triangles > s.tris) s.tris = inf.triangles;
    if (ts - shownAt > 500) { shownAt = ts; show(); }
  }

  function summary() {
    const c = G.renderer.domElement, q = G.quality, ch = {};
    for (const k in chapters) {
      const s = chapters[k], min = s.ms / 60000;
      const lfb = Object.keys(s.beats).sort((a, b) => s.beats[b] - s.beats[a]).slice(0, 3).map(b => [b, s.beats[b]]);
      ch[k] = { n: s.n, min: +min.toFixed(2), p50: pct(s, 0.5), p95: pct(s, 0.95), p99: pct(s, 0.99),
        gt33pm: min ? +(s.gt33 / min).toFixed(1) : 0, gt50pm: min ? +(s.gt50 / min).toFixed(1) : 0, calls: s.calls, tris: s.tris,
        lf: { ours: s.ours, mid: s.mid, out: s.out, ev: s.ev }, lfb, lfw: s.top.filter(r => r[0] > 0).map(r => r.slice(0, 5)),
        wk: [wpct(s, 0.5), wpct(s, 0.95), wpct(s, 0.99)], rs: s.rs };
    }
    return { v: 2, build: typeof __BUILD__ !== 'undefined' ? __BUILD__ : '', ua: nav.userAgent || '', gpu, mem: nav.deviceMemory || null, cores: nav.hardwareConcurrency || null,
      dpr: +(window.devicePixelRatio || 1).toFixed(2), css: [window.innerWidth, window.innerHeight], canvas: [c.width, c.height],
      tier: q.tier, scale: q.scale, now: { ch: G.state.chapter, beat: G.state.beat, mode: G.state.mode }, ch };
  }

  // ---- DOM (inside #stage, so it turns with the forced-landscape stage). Review R4: it sits at the left edge UNDER the top HUD row
  // (pause button, the combat poise bar, the compass strip), above the HUD, cards and cutscenes (z 75) and below the menus (z 80).
  // It takes no touch except on its two small buttons (and the copy box while shown): the text lets every tap through to the game.
  const root = document.createElement('div'); root.id = 'hs-perf';
  root.style.cssText = 'position:absolute;left:calc(var(--sa-l,0px) + 6px);top:calc(var(--sa-t,0px) + 68px);z-index:75;direction:ltr;text-align:left;' +
    'font:10.5px/1.3 ui-monospace,Menlo,monospace;color:#f3e6cf;pointer-events:none;user-select:none;-webkit-user-select:none;max-width:min(330px,42%)';
  const plate = 'background:rgba(11,8,6,.72);border:1px solid #e9b44c55;border-radius:5px;padding:3px 6px';
  const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:5px;align-items:center';
  const mini = document.createElement('span'); mini.style.cssText = plate + ';display:none;white-space:nowrap';
  const pre = document.createElement('pre'); pre.style.cssText = plate + ';margin:4px 0 0;white-space:pre-wrap;font:inherit';
  const stop = el => { for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove']) el.addEventListener(ev, e => e.stopPropagation()); return el; };
  const mk = (label, fn) => { const b = stop(document.createElement('button')); b.textContent = label; b.style.cssText = 'font:12px Tajawal,system-ui,sans-serif;padding:2px 9px;border-radius:5px;border:1px solid #e9b44c;background:#3a2414;color:#f3e6cf;pointer-events:auto;touch-action:manipulation'; b.addEventListener('click', fn); row.appendChild(b); return b; };
  const box = stop(document.createElement('textarea')); box.readOnly = true;
  box.style.cssText = 'display:none;width:300px;max-width:100%;height:5em;margin-top:4px;font:10px ui-monospace,monospace;pointer-events:auto;user-select:text;-webkit-user-select:text';
  const copyBtn = mk('نسخ', () => {
    const line = JSON.stringify(summary());
    const fallback = () => { box.value = line; box.style.display = 'block'; box.focus(); box.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; } copyBtn.textContent = ok ? 'نُسخ ✓' : 'انسخ النص'; };
    try {
      if (nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(line).then(() => { box.style.display = 'none'; copyBtn.textContent = 'نُسخ ✓'; }, fallback);
      else fallback();
    } catch { fallback(); }
  });
  let small = false; mk('—', () => { small = !small; pre.style.display = small ? 'none' : ''; mini.style.display = small ? '' : 'none'; box.style.display = 'none'; show(); });
  row.appendChild(mini);
  root.append(row, pre, box);
  (document.getElementById('stage') || document.body).appendChild(root);

  const f1 = v => (v === null || v === undefined ? '–' : v >= CAP ? '≥' + CAP : (+v).toFixed(1));
  const k = v => (v >= 1000 ? Math.round(v / 1000) + 'k' : String(v));
  const gpuShort = gpu.length > 46 ? gpu.slice(0, 45) + '…' : gpu;          // the JSON line carries the whole string
  function show() {
    const s = cur, inf = G.renderer.info.render, c = G.renderer.domElement, q = G.quality;
    const min = s ? s.ms / 60000 : 0, p50 = s && pct(s, 0.5), hz = p50 ? Math.round(1000 / p50) : '–';
    if (small) { mini.textContent = s ? `p95 ${f1(pct(s, 0.95))} ms · ${hz} Hz` : 'perf'; return; }
    pre.textContent =
      `perf · ch ${G.state.chapter} ${G.state.beat || ''} · ${G.state.mode}\n` +
      (s ? `frame p50 ${f1(p50)} p95 ${f1(pct(s, 0.95))} p99 ${f1(pct(s, 0.99))} ms (≈${hz} Hz)\n` +
        `>33ms ${f1(min ? s.gt33 / min : 0)}/min  >50ms ${f1(min ? s.gt50 / min : 0)}/min  (${s.n} fr, ${min.toFixed(1)} min)\n` +
        `long ours ${s.ours} mid ${s.mid} out ${s.out} ev ${s.ev} · work p95 ${f1(wpct(s, 0.95))} · rs ${s.rs}\n` : 'frame –\n') +
      `${q.tier} ×${(+q.scale).toFixed(1)} · ${c.width}×${c.height} · dpr ${(window.devicePixelRatio || 1).toFixed(2)}\n` +
      `calls ${inf.calls}${s ? ' (max ' + s.calls + ')' : ''} · tris ${k(inf.triangles)}${s ? ' (max ' + k(s.tris) + ')' : ''}\n` +
      `GPU ${gpuShort || '–'} · mem ${nav.deviceMemory || '–'} GB · cores ${nav.hardwareConcurrency || '–'}`;
  }
  show();
  requestAnimationFrame(t => { last = t; lastF = G.time.frame; dSeen = G.prewarm && G.prewarm.stats ? G.prewarm.stats.dms || 0 : 0; requestAnimationFrame(frame); });
  return { summary, el: root };
}
