/**
 * Main loop. One tick = sample input → advance scopes → systems.update (ascending order) → systems.lateUpdate → render.
 * dt is the clamped real frame time (variable); in test mode nobody calls start() and the test API ticks with dt = 1/60.
 * Paused (G.time.scale === 0): sim time and scopes stop; only systems with `runWhenPaused = true` update. Rendering continues.
 * p4_stable PF-03 frame cap (study §4.3 (1), decision ق٢): a requestAnimationFrame callback draws a frame only when
 *   elapsed since the last DRAWN frame ≥ 1000 / cap − vsync / 2   (the «tolerant» rule: even pacing, no judder at any refresh)
 * where vsync is a rolling estimate of the display period (low quantile of the raw rAF deltas, snapped to 144/120/90/60/30 Hz).
 * cap: 30 in the «battery» setting (settings.fps = 30); else 60 on 120/144 Hz panels (an even 60 / 72), uncapped on 90 Hz while
 * the drawn frames keep p95 ≤ 11.1 ms (else 45 — re-tried uncapped after 60 s, doubling to 8 min), 60 elsewhere (no effect at 60 Hz
 * or below: iOS Low Power Mode's 30 Hz draws every callback). dt stays the real elapsed time of the drawn frames (simulation
 * timing never depends on the cap — tools/gate_fps.cjs). loop.cap · loop.vsync · loop.frameTarget (ms: max(1000/cap, vsync),
 * the cadence quality.js measures against; the display part is the measured cadence on iOS — Low Power Mode paces rAF at 30 Hz —
 * and the fastest period seen elsewhere, at most 16.7 ms) · loop.workMs (main-thread ms of the last drawn frame).
 * p5_smooth S3: a system may have `early()` — run first in every tick (paused too), before input, scopes and updates write anything:
 *   the UI reads layout there (the browser laid the page out after the last frame) and applies its deferred class changes.
 */
import { clamp } from './math.js';

/** Canonical system orders (ARCHITECTURE §2). */
export const ORDER = {
  director: 10, player: 20, npcs: 30, camels: 32, caravan: 34, wolves: 36,
  interact: 40, firasa: 42, steady: 44, survival: 46, objectives: 48, stars: 50, tracks: 52,
  weather: 60, sky: 62, props: 64, decals: 66, terrain: 68,
  cam: 80, audio: 90, ui: 95, dev: 99,
};

const PERIODS = [1000 / 144, 1000 / 120, 1000 / 90, 1000 / 60, 1000 / 30];
const COMBAT_STEP = 1 / 60, FRAME_JITTER = 0.001;
/** snap a measured period to the nearest common display period (within 12 %) */
export const snapPeriod = ms => { for (const p of PERIODS) if (Math.abs(ms - p) < p * 0.12) return p; return ms; };

export function createLoop(G) {
  /** @type {{sys:any, order:number}[]} */
  const systems = [], early = [];
  let coupled = null;
  let raf = 0, last = 0, lastDraw = 0, running = false, renderOn = true;
  // ---- p4_stable PF-03: frame cap state
  const raw = new Float32Array(32), rawS = new Float32Array(32); let rn = 0, rk = 0, vsync = 1000 / 60, fastest = 1000 / 60, work = 0;
  const drawn = new Float32Array(256); let dn = 0, dt0 = 0, bad90 = 0, hold90 = 0, until90 = 0, wall = 0;
  let cap = 60, forced = 0;                 // forced: a cap set by tests / the harness (0 = the policy, < 0 = uncapped)
  /** display period: the 25th percentile of the last 32 raw callback deltas (GPU back-pressure delays some callbacks, never all) */
  function period() { rawS.set(raw); const v = rn < 32 ? rawS.subarray(0, rn) : rawS; v.sort(); return snapPeriod(v[(v.length * 0.25) | 0]); }
  function policy() {
    if (forced) return forced > 0 ? forced : 0;
    if (G.save && G.save.settings && +G.save.settings.fps === 30) return 30;
    const hz = 1000 / vsync;
    if (hz > 100) return 60;                // 120 / 144 Hz → an even 60 (144 Hz: 72, the nearest even cadence)
    if (hz > 80) return wall < until90 ? 45 : 0;   // 90 Hz: uncapped while it keeps up, else an even 45
    return 60;
  }
  /** the display's own period for dynamic resolution: on iOS the measured cadence (Low Power Mode / thermal mitigation pace rAF at
   *  30 Hz: not the GPU's fault); elsewhere the fastest seen, never slower than 60 Hz (a GPU-bound phone also paces rAF slower) */
  const display = () => (G.quality && G.quality.isIOS ? vsync : Math.min(1000 / 60, fastest));
  /** 90 Hz: p95 of the drawn intervals over 4 s windows; two bad windows → 45 for 60 s (doubling to 8 min) */
  function judge90(ms) {
    if (cap !== 0) { dn = 0; dt0 = 0; return; }
    if (dn < drawn.length) drawn[dn++] = ms;
    dt0 += ms; if (dt0 < 4000) return;
    const v = drawn.subarray(0, dn); v.sort(); const p95 = v[Math.min(dn - 1, (dn * 0.95) | 0)]; dn = 0; dt0 = 0;
    if (p95 > 1000 / 90 * 1.15) { if (++bad90 >= 2) { hold90 = Math.min(480, hold90 ? hold90 * 2 : 60); until90 = wall + hold90 * 1000; bad90 = 0; } } else bad90 = 0;
  }

  function add(sys, order = 50) {
    if (!sys) return sys;
    systems.push({ sys, order });
    systems.sort((a, b) => a.order - b.order);
    if (typeof sys.early === 'function') early.push(sys);
    return sys;
  }

  // On a long frame, advance the interacting actors together before their ordinary final update.
  // World scopes, HUD, camera, input sampling and rendering keep their original frame cadence.
  function coupleUpdates(members, active) {
    const ordered = systems.map(({ sys }) => sys).filter(sys => members.includes(sys) && sys.update);
    coupled = { members: ordered, first: ordered[0], active };
  }
  function advanceCoupled(dt, owner) {
    // A 16.7 or 33.4 ms rAF interval is still one or two reference steps. Keep its full elapsed time.
    // rAF clamps to 50 ms; scripted long ticks get at most three updates too.
    const count = Math.min(3, Math.ceil((dt - FRAME_JITTER) / COMBAT_STEP)), step = dt / count;
    const t = G.time, end = t.now;
    let done = 0;
    try {
      while (done < count - 1 && coupled.active() === owner) {
        t.dt = step;
        t.now = end - (count - done - 1) * step;
        // Only the first slice consumes the input edges sampled for this frame.
        for (const s of coupled.members) if (s.update) s.update(step, done === 0);
        done++;
      }
    } finally {
      t.dt = dt;
      t.now = end;
    }
    return done === count - 1 ? step : dt - done * step;
  }

  function tick(dt) {
    const t = G.time;
    t.dt = dt; t.frame++;
    for (let i = 0; i < early.length; i++) early[i].early();
    G.input.sample(dt);
    const paused = t.scale === 0;
    if (!paused) {
      t.now += dt;
      G.rootScope.update(dt);
      if (G.levelScope && G.levelScope !== G.rootScope) G.levelScope.update(dt);
      if (G.scope !== G.rootScope && G.scope !== G.levelScope) G.scope.update(dt);
    }
    let remaining = dt;
    for (let i = 0; i < systems.length; i++) {
      const s = systems[i].sys;
      if (!s.update || (paused && !s.runWhenPaused)) continue;
      if (coupled && s === coupled.first && !paused && dt > COMBAT_STEP + FRAME_JITTER) {
        const owner = coupled.active();
        if (owner) remaining = advanceCoupled(dt, owner);
      }
      if (remaining === dt || !coupled.members.includes(s)) { s.update(dt); continue; }
      // Keep the last slice at the registered position, including extensions between these actors.
      t.dt = remaining;
      try { s.update(remaining, false); } finally { t.dt = dt; }
    }
    for (let i = 0; i < systems.length; i++) {
      const s = systems[i].sys;
      if (s.lateUpdate && (!paused || s.runWhenPaused)) s.lateUpdate(dt);
    }
    if (renderOn) G.renderer.render(G.scene, G.camera);
    G.events?.emit('frame:presented'); // a stepped test with drawing disabled still completes its frame
  }

  function frame(ts) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const d = ts - last; last = ts;
    if (d > 0 && d < 250) { wall += d; raw[rk] = d; rk = (rk + 1) & 31; if (rn < 32) rn++; if ((rk & 7) === 0) { vsync = period(); if (rn >= 16 && vsync < fastest) fastest = vsync; cap = policy(); } }
    let ms = ts - lastDraw;
    if (ms > 250 || ms <= 0) ms = 16.7;                                   // tab was hidden / first frame
    else if (cap > 0 && ms < 1000 / cap - vsync / 2) return;              // the tolerant cap: not this vsync
    lastDraw = ts;
    judge90(ms);
    G.quality.onFrame(ms, work);
    const t0 = performance.now();
    tick(clamp(ms / 1000, 1 / 240, 1 / 20));
    work = performance.now() - t0;
  }

  return {
    add, tick, coupleUpdates,
    start() { if (running) return; running = true; last = performance.now(); lastDraw = 0; raf = requestAnimationFrame(frame); },   // the first callback always draws
    stop() { running = false; cancelAnimationFrame(raf); },
    get running() { return running; },
    /** PF-03: the frame cap in fps (0 = uncapped) · the display period estimate (ms) · the cadence aimed at (ms) · last frame's work */
    get cap() { return cap; },
    get vsync() { return vsync; },
    get frameTarget() { return Math.max(cap > 0 ? 1000 / cap : 0, display()); },
    get workMs() { return work; },
    /** tests / harness: force a cap (fps; −1 = uncapped; 0 = back to the policy) */
    setCap(fps) { forced = +fps || 0; cap = policy(); },
    refreshPolicy() { cap = policy(); },
    /** tests: skip the draw while fast-forwarding */
    get render() { return renderOn; }, set render(v) { renderOn = !!v; },
    systems,
  };
}
