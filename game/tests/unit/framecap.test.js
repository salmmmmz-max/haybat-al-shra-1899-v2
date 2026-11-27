// p4_stable PF-03 / study T27: the frame cap paces evenly at every refresh rate (and across a rate change), simulation timing
// follows the drawn frames, and dynamic resolution only drops when the GPU is the bottleneck (never at a steady 30 Hz cadence,
// never when CPU-bound, and a step that brings no gain is undone). Drives the REAL core/loop.js + core/quality.js with a
// simulated display: rAF callbacks on vsync (±0.25 ms jitter), a frame's CPU work and GPU time delaying the next callback.
import test from 'node:test';
import assert from 'node:assert/strict';

let now = 0, cb = null;
globalThis.window = globalThis.window || { devicePixelRatio: 2, innerWidth: 844, innerHeight: 390 };
globalThis.requestAnimationFrame = f => { cb = f; return 1; };
globalThis.cancelAnimationFrame = () => { cb = null; };
const perf = globalThis.performance; const realNow = perf.now.bind(perf);
Object.defineProperty(perf, 'now', { value: () => now, configurable: true, writable: true });

const { createLoop } = await import('../../src/core/loop.js');
const { createQuality } = await import('../../src/core/quality.js');

/** one simulated session. hz(t) = display rate at sim time t (ms); cpu(scale) / gpu(scale) = ms per drawn frame */
function session({ hz, seconds, cpu = () => 1, gpu = () => 4, fps = 60, force = 0, seed = 7, ios = false }) {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: ios ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' : 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5 }, configurable: true, writable: true });
  let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const G = { time: { now: 0, dt: 0, frame: 0, scale: 1 }, input: { sample() {} }, save: { settings: { fps } }, events: { emit() {} },
    stage: { w: 844, h: 390 }, rootScope: { update() {} }, renderer: { pr: 1, setPixelRatio(v) { this.pr = v; }, render() {} } };
  G.levelScope = G.scope = G.rootScope;
  G.quality = createQuality(G); G.quality.set('medium');
  G.loop = createLoop(G);
  let scale = 1, gpuEnd = 0;
  G.renderer.render = () => { now += cpu(G.quality.scale); scale = G.quality.scale; gpuEnd = now + gpu(scale); };
  const ticks = [], scales = []; const origTick = G.loop.tick;
  now = 1000; G.loop.start(); if (force) G.loop.setCap(force);
  let vs = 1000;                                   // the display's own vsync grid
  while (now < 1000 + seconds * 1000) {
    const P = 1000 / hz(now - 1000);
    vs += P; while (vs < Math.max(now, gpuEnd)) vs += P;      // a callback can only come on a vsync after the CPU and GPU are done
    now = vs + (rnd() - 0.5) * 0.5;
    const t = G.time.frame, f = cb; cb = null; f(now);
    if (G.time.frame !== t) { ticks.push([now, G.time.dt]); scales.push(G.quality.scale); }
  }
  void origTick;
  const iv = []; for (let i = 1; i < ticks.length; i++) iv.push(ticks[i][0] - ticks[i - 1][0]);
  return { G, iv, ticks, scales, fps: ticks.length / seconds };
}
/** share of intervals within ±1.5 ms of `ms` */
const share = (iv, ms, from = 0) => { const a = iv.slice(from); return a.filter(v => Math.abs(v - ms) < 1.5).length / a.length; };

test('T27 cap: one even interval at 60 / 90 / 120 / 144 Hz', () => {
  const c60 = session({ hz: () => 60, seconds: 20 }); assert.ok(share(c60.iv, 16.67, 60) >= 0.99, '60 Hz → 60'); assert.ok(Math.abs(c60.fps - 60) < 1);
  const c120 = session({ hz: () => 120, seconds: 20 }); assert.ok(share(c120.iv, 16.67, 60) >= 0.99, `120 Hz → even 60 (${share(c120.iv, 16.67, 60)})`); assert.ok(Math.abs(c120.fps - 60) < 1.5, `120 Hz fps ${c120.fps}`);
  const c144 = session({ hz: () => 144, seconds: 20 }); assert.ok(share(c144.iv, 13.89, 60) >= 0.99, '144 Hz → even 72'); assert.ok(Math.abs(c144.fps - 72) < 1.5);
  const c90 = session({ hz: () => 90, seconds: 20 }); assert.ok(share(c90.iv, 11.11, 60) >= 0.99, '90 Hz keeps up → uncapped 90'); assert.equal(c90.G.loop.cap, 0);
});

test('T27 cap: a 90 Hz phone that cannot keep 90 settles at an even 45', () => {
  let k = 0;
  const r = session({ hz: () => 90, seconds: 30, gpu: () => (k++ % 3 === 0 ? 14 : 9) });   // 9–14 ms of GPU: 90 Hz missed every third frame (judder)
  assert.equal(r.G.loop.cap, 45);
  assert.ok(share(r.iv, 22.22, r.iv.length - 300) >= 0.99, `then 45 even (${share(r.iv, 22.22, r.iv.length - 300)})`);
});

test('T27 cap: the display rate changes mid-session (120 → 60 → 120) without judder', () => {
  const r = session({ hz: t => (t < 10000 || t > 20000 ? 120 : 60), seconds: 30 });
  const t = r.ticks, iv = []; for (let i = 1; i < t.length; i++) if ((t[i][0] - 1000) % 10000 > 1000) iv.push(t[i][0] - t[i - 1][0]);   // 1 s after each switch
  assert.ok(share(iv, 16.67) >= 0.99, `60 fps even through both changes (${share(iv, 16.67)})`);
});

test('T27 battery mode: 30 fps even at 60 and 120 Hz, dt = the drawn interval', () => {
  for (const hz of [60, 120]) {
    const r = session({ hz: () => hz, seconds: 20, fps: 30 });
    assert.ok(share(r.iv, 33.33, 30) >= 0.99, `${hz} Hz → 30`); assert.ok(Math.abs(r.fps - 30) < 1);
    const dts = r.ticks.slice(30).map(x => x[1]); assert.ok(dts.every(d => Math.abs(d - 1 / 30) < 0.002), 'simulation dt follows the drawn frames');
  }
});

test('T27 dynamic resolution: stays at 1.0 for 120 s of a steady 30 Hz cadence (iOS Low Power), a 30 fps cap and a CPU-bound frame', () => {
  assert.ok(session({ hz: () => 30, seconds: 120, ios: true }).scales.every(v => v === 1), 'iOS Low Power Mode: rAF at 30 Hz');
  assert.ok(session({ hz: () => 60, seconds: 120, fps: 30 }).scales.every(v => v === 1), 'battery mode');
  assert.ok(session({ hz: () => 60, seconds: 120, cpu: () => 26 }).scales.every(v => v === 1), 'CPU-bound (26 ms of main-thread work)');
});

test('T27 dynamic resolution: elsewhere a 30 Hz cadence that fewer pixels do not speed up keeps 1.0 nearly all the time', () => {
  const r = session({ hz: () => 30, seconds: 120 });                               // e.g. an OS frame-rate limit on Android
  const low = r.scales.filter(v => v < 1).length / r.scales.length;
  assert.ok(r.scales[r.scales.length - 1] === 1 && Math.min(...r.scales) >= 0.7 && low < 0.15, `tries lower briefly, undoes it (${(low * 100).toFixed(0)} % below 1.0, min ${Math.min(...r.scales)})`);
});

test('T27 dynamic resolution: drops when fill-bound, undoes a step that does not help (vertex-bound)', () => {
  const fill = session({ hz: () => 60, seconds: 60, gpu: s => 26 * s * s });     // GPU time ∝ pixels
  const end = fill.scales[fill.scales.length - 1];
  if (process.env.DBG) console.log('fill', [...new Set(fill.scales)], end, fill.fps);
  assert.ok(end < 1 && end >= 0.7, `fill-bound settles lower (${end})`);
  const vert = session({ hz: () => 60, seconds: 120, gpu: () => 26 });            // pixels do not matter
  const low = vert.scales.filter(v => v < 1).length / vert.scales.length;
  if (process.env.DBG) console.log('vert', [...new Set(vert.scales)], low, vert.fps);
  assert.ok(vert.scales[vert.scales.length - 1] === 1 && low < 0.15, `vertex-bound keeps 1.0 (time below 1.0: ${(low * 100).toFixed(0)} %, min ${Math.min(...vert.scales)})`);
});

test.after(() => { Object.defineProperty(perf, 'now', { value: realNow, configurable: true, writable: true }); });
