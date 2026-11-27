/**
 * Quality tiers + dynamic resolution.
 *   quality.tier ('low'|'medium'|'high') · quality.isMobile · quality.scale (0.6..1 in 0.1 steps) · quality.pixelRatio
 *   quality.set(tier | 'auto') · quality.pick(lo, mid, hi) · quality.freeze(bool)
 * pixelRatio = min(devicePixelRatio, CAP[tier], sqrt(MAXPX[tier] / (cssW·cssH))) · scale
 * Dynamic scale works on 1 s MEDIANS of the drawn-frame interval. p4_stable PF-03: it lowers the resolution only when the GPU is
 * the bottleneck — measured against the cadence the loop aims at (loop.frameTarget = max(1000 / cap, display period): a 30 fps
 * cap, iOS Low Power Mode's 30 Hz or a 45 fps cap is not «slow»), never while the main thread is busy (median work per frame
 * > 60 % of the target: fewer pixels would not help), and a step down that brings no gain (≥ 8 % faster frames, judged after it
 * settles; vsync quantises, so it tries down to 0.7 before it decides) is undone and not tried again for 60 s (doubling to 8 min) —
 * a vertex-bound or OS-paced frame keeps its resolution.
 * Step down 0.1 after 2 slow seconds; step up 0.1 after 5 good seconds, with a growing back-off for a level that proved too heavy.
 * Emits 'quality:changed' {tier}.
 */
const CAP = { low: 1.25, medium: 1.75, high: 2 };
const MAXPX = { low: 0.9e6, medium: 1.6e6, high: 3.2e6 };

export function createQuality(G) {
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
  const isAndroid = /Android/i.test(ua);
  const isMobile = isIOS || isAndroid || /Mobile/i.test(ua);
  const auto = () => (isIOS ? 'medium' : isAndroid ? ((navigator.deviceMemory || 4) <= 3 ? 'low' : 'medium') : isMobile ? 'medium' : 'high');
  let tier = auto(), scale = 1, frozen = false, pixelRatio = 1;
  // frame statistics (1 s windows of drawn-frame intervals and main-thread work)
  const win = new Float32Array(240), wwin = new Float32Array(240); let wn = 0, wt = 0;
  let slowS = 0, goodS = 0, ema = 16.7, check = null;
  const blockedUntil = {}; const backoff = {}; const noGainUntil = {}; const noGain = {}; let clock = 0;

  function applyPixelRatio() {
    const w = (G.stage && G.stage.w) || window.innerWidth, h = (G.stage && G.stage.h) || window.innerHeight;
    pixelRatio = Math.min(window.devicePixelRatio || 1, CAP[tier], Math.sqrt(MAXPX[tier] / Math.max(1, w * h))) * scale;
    G.renderer.setPixelRatio(pixelRatio);
  }
  function set(t) {
    tier = (t === 'auto' || !CAP[t]) ? auto() : t;
    scale = 1; slowS = goodS = 0; check = null;
    applyPixelRatio();
    G.events.emit('quality:changed', { tier });
  }
  const median = (a, n) => { if (!n) return 0; const v = a.subarray(0, n); v.sort(); return v[n >> 1]; };
  /** Called by the loop with the drawn-frame interval and the main-thread work of the previous frame, in ms. */
  function onFrame(ms, work = 0) {
    ema += (ms - ema) * 0.05;
    if (frozen) return;
    if (wn < win.length) { win[wn] = ms; wwin[wn] = work; wn++; }
    wt += ms; clock += ms / 1000;
    if (wt < 1000) return;
    const med = median(win, wn), wmed = median(wwin, wn); wn = 0; wt = 0;
    const target = (G.loop && G.loop.frameTarget) || 1000 / 60;
    if (check) {                                              // the steps down so far: did they make the frames faster?
      if (++check.n < 2) return;                              // (the first window after a step is still settling)
      if (med <= check.med * 0.92) { check = null; return; }  // yes: keep this scale
      if (scale > 0.75) { scale = +(scale - 0.1).toFixed(1); check.n = 0; applyPixelRatio(); return; }   // vsync quantises: one more step (to 0.7)
      const key = check.from.toFixed(1);                      // no gain down to 0.7: not fill-bound — back to where it started,
      noGain[key] = Math.min(480, (noGain[key] || 30) * 2); noGainUntil[key] = clock + noGain[key];   // and leave it alone a while
      scale = check.from; applyPixelRatio(); slowS = goodS = 0; check = null; return;
    }
    const busy = wmed > target * 0.6;                         // CPU-bound: fewer pixels would not help
    if (med > target * 1.3 && !busy) { slowS++; goodS = 0; } else if (med < target * 1.12) { goodS++; slowS = 0; } else { slowS = 0; goodS = 0; }
    if (slowS >= 2 && scale > 0.6 && clock >= (noGainUntil[scale.toFixed(1)] || 0)) {
      const key = scale.toFixed(1);
      backoff[key] = Math.min(240, (backoff[key] || 15) * 2); blockedUntil[key] = clock + backoff[key];
      check = { from: scale, med, n: 0 };
      scale = Math.max(0.6, +(scale - 0.1).toFixed(1)); slowS = 0; applyPixelRatio();
    } else if (goodS >= 5 && scale < 1) {
      const up = +(scale + 0.1).toFixed(1);
      if (clock >= (blockedUntil[up.toFixed(1)] || 0)) { scale = up; applyPixelRatio(); }
      goodS = 0;
    }
  }
  return {
    get tier() { return tier; },
    get scale() { return scale; },
    get pixelRatio() { return pixelRatio; },
    get frameMs() { return ema; },
    isMobile, isIOS,
    set, onFrame, applyPixelRatio,
    /** tests / harness: keep resolution fixed */
    freeze(v = true) { frozen = v; },
    /** tier → value helper */
    pick: (lo, mid, hi) => (tier === 'low' ? lo : tier === 'medium' ? mid : hi),
  };
}
