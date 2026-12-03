/**
 * The tester line's log (S1-WORLD item 6 · PRIVACY-REVIEW §15 «سطر المختبر») — what the owner's test play leaves on this device:
 * when each beat started, the hints shown, the help steps of the fights, the frame time. Nothing is sent: the line is built only when
 * the tester opens its panel (ui/tester-panel.js), and leaves the device only if he copies it himself.
 * The line carries NO identifier: no save id or counter, no device or browser name, no date or clock time — only sim seconds since
 * this page started, the entry ('world'), the build stamp and the in-game day.
 *   createTesterLog(G, clock?) → { update(dt), line(meta) } · testerLine(rec, { entry, build, day }) → the plain object the codec encodes
 *   line = { v: 1, e: entry, b: build, d: day, s: seconds, bt: [[beat, s]], h: [[hintKey, level, s]], hp: [[fight, help, s]],
 *            f: { p50, p95, n } }   (frame times in ms over the last ≤ 1024 drawn frames)
 * Frame time = the real interval between drawn frames, read from `clock` (ms; performance.now) — not the loop's dt, which stops at
 * 50 ms (core/loop.js). Count intervals while the player has control, including long frames. Break the interval on pause,
 * backgrounding and mode changes. In ?test=1 (no RAF: ticks are driven by the test) the frame time is the tick's dt.
 */
const KEEP = 64;                         // the last 64 entries of each list (a line stays short enough to paste)
const r1 = x => Math.round(x * 10) / 10;

const realClock = () => performance.now();

export function createTesterLog(G, clock = G.opts && G.opts.test || typeof performance === 'undefined' ? null : realClock) {
  const t0 = G.time.now, beats = [], hints = [], help = [];
  const ft = new Float32Array(1024); let fn = 0, fk = 0, prev = null;
  const fpsSetting = () => G.save?.settings?.fps === 30 ? 30 : 60;
  let fps = fpsSetting();
  const interrupt = () => { prev = null; };
  G.events.on('pause', interrupt);
  G.events.on('state:mode', interrupt);
  G.events.on('settings:changed', () => {
    if (fpsSetting() === fps) return;
    fps = fpsSetting(); fn = 0; fk = 0; interrupt();
  });
  let awaitingInput = false, firstInput = false;
  const actions = ['interact', 'firasa', 'drink', 'run', 'strike', 'guard', 'dodge', 'pause'];
  const at = () => r1(G.time.now - t0);
  const push = (list, row) => { list.push(row); if (list.length > KEEP) list.shift(); };
  G.events.on('beat:start', e => push(beats, [String(e && e.beat), at()]));
  G.events.on('world:milestone', e => {
    if (!e) return;
    if (e.id === 'firstControl') awaitingInput = !firstInput;
    if (['firstControl', 'danger', 'threeNights', 'strayDone'].includes(e.id)) push(beats, ['w_' + e.id, at()]);
  });
  G.events.on('hint:show', e => { if (e && e.key) push(hints, [String(e.key), e.level | 0, at()]); });
  G.events.on('combat:start', e => { if (e && e.help > 0) push(help, [String(e.id), e.help | 0, at()]); });
  return {
    interrupt,
    /** once per drawn frame (world.js) — no allocation */
    update(dt) {
      if (awaitingInput && G.state.mode === 'play' && G.time.scale !== 0) {
        const input = G.input;
        if (input.moveMag > 0 || actions.some(input.pressed)) {
          push(beats, ['w_firstInput', at()]);
          awaitingInput = false; firstInput = true;
        }
      }
      if (G.state.mode !== 'play' || G.time.scale === 0 || G.input.locked) { interrupt(); return; }
      let ms = dt * 1000;
      if (clock) {
        const t = clock(), start = prev; prev = t;
        if (start === null || t <= start) return;
        ms = t - start;
      }
      ft[fk] = ms; fk = (fk + 1) & 1023; if (fn < 1024) fn++;
    },
    line(meta) { return testerLine({ beats, hints, help, frames: ft.slice(0, fn), seconds: G.time.now - t0 }, meta); },
  };
}

/** percentile of an unsorted Float32Array (copied, sorted) */
export function pct(a, p) { if (!a.length) return 0; const s = Float32Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; }

export function testerLine({ beats = [], hints = [], help = [], frames = new Float32Array(0), seconds = 0 }, { entry = 'world', build = '', day = 0 } = {}) {
  return {
    v: 1, e: String(entry), b: String(build), d: day | 0, s: r1(seconds),
    bt: beats.map(r => [r[0], r[1]]), h: hints.map(r => [r[0], r[1], r[2]]), hp: help.map(r => [r[0], r[1], r[2]]),
    f: { p50: r1(pct(frames, 0.5)), p95: r1(pct(frames, 0.95)), n: frames.length },
  };
}
