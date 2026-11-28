# PERF-BASELINE — the «before» line (roadmap phase 0, group p4_base, 2026-11-22)

Every number below is **emulation**: headless Chromium (Playwright chromium-headless-shell 1243) drawing through **SwiftShader**
(software GL) on a shared 4-core Xeon 2.1 GHz VM; phone emulation 844×390 landscape, DPR 2, touch, Android Chrome UA, quality tier
`medium`. Wall-clock frame times here mean nothing for a phone GPU. CPU numbers are main-thread **thread time per tick** from the
Chrome trace; the study calibrated this machine with DevTools' BenchmarkIndex (≈ 2,200): **mid-tier phone ≈ ×2.2, low-tier ≈ ×7.5
(±15 %)** — an approximation that excludes GPU and compositor time. Real phone numbers come from the `?perf=1` panel (§7).

Source: workspace from main `e8226db` (the build the study measured, `game.js` 601,717 B), plus p4_base's own changes (credits
notice link, `?perf=1` hook). Raw probe outputs: `game/.cache/perf/runs/`, gate outputs: `game/.cache/gate/`.

## 1. Boot bundle (gate, static) [measured]

`node tools/gate_budget.cjs --static` on the production build (`node tools/build.mjs`), limit 350,000 B gzip-9:

| | Boot closure (`game.js` + 4 static chunks) | of which `game.js` | three.js core chunk |
|---|---|---|---|
| **before p4_base** (main e8226db, same `game.js` as live: 601,717 B) | **333,823 B** gzip-9 · 1155.4 KiB raw · 273.7 KiB brotli | 181,757 B | 144,198 B |
| after p4_base, review round (R5) | **333,916 B** gzip-9 (+93 B) · 1155.6 KiB raw · 273.8 KiB brotli | 181,851 B | 144,198 B |
| (after p4_base, first round) | 333,978 B (+155 B) | 181,912 B | 144,198 B |

The +93 B are the end-credits licence link «الرخص» (≈ 46 B, OSS-01) and the `?perf=1` hook (≈ 48 B: one `import()`). Trimmed in the
review round from +155 B: the link has no inline style (it is a flex item of the panel body: block and tappable already), a short
string key and label; the hook calls the panel's default export without a rejection handler. T51 / the phase-0 exit ask 333,810
± 100 B, i.e. ≤ 333,910 B: today's 333,916 B is 6 B above that edge. Two notes on that edge: main itself, built with the same tools,
is 333,822 B (12 B above the study's number), and the boot size moves by up to ±17 B when only chunk content hashes change (the
chunk file names are in `game.js`; measured: main with one CSS rule changed → 333,839 B). Measured against main (333,822 B) the two
nets cost +94 B, inside ±100 B.
The panel itself is a lazy chunk, `chunks/perfpanel-*.js` 4.5 KB raw / 2.2 KB gzip, fetched only with `?perf=1`. `game.css` 6.1 KiB
gzip. Lazy chapter chunks unchanged: ch0 5.3, ch1 11.7, ch2 10.4, ch3 7.0, raid 11.4, ch4 9.4, ch5 9.7 KiB gzip. Licence notices:
`app/public/THIRD_PARTY_NOTICES.txt` (0 B of boot; `legalComments: 'none'` kept). Release check: no inline source map, minified,
`index.html` stamped like the newest build, `game.js` carrying that same stamp (review R1: a `game.js` from another build fails), every
static chunk present, no `eval(` / `new Function`. A production build that the notices check refuses writes nothing (review R1), so
`app/public` keeps the previous, consistent build. The dev bundle that the study
found in the main tree (`game.js` 6,981,087 B) fails it: boot 1,646,232 B gzip-9 + "inline source map" + "not minified".

## 2. Worst moment of each chapter (budget gate scenes) [measured, emulation]

`node tools/gate_budget.cjs` (fresh run 2026-11-22 ≈ 05:00 UTC, ≈ 9 min). Each moment: a fresh page, the chapter loaded like the game
(real RAF + `compileAsync` warm-up), then played 25–30 s at a fixed 1/60 s by the human-like driver and the beat's bot, every tick
drawn. Maximum over the run, with where it happened (beat/mode@tick):

| Moment (study name) | Beats played | Draw calls | Triangles | Skinned drawn | GPU textures live, MiB (load → max) | Programs (load → max) |
|---|---|---|---|---|---|---|
| cold open rifles (`c0_full`) | c0_walk, 30.7 s | 61 (play@1147) | 103,643 | 8 | 32 → 32 | 29 → 30 |
| ch1 ridge wolf | c1_ridge → c1_calm | 48 | 121,812 | 5 | 30.7 → **41.3** (c1_calm) | 31 |
| ch2 storm | c2_storm | 39 | 115,211 | 4 | 9.3 → 24 | 29 → 30 |
| ch3 wolf night | c3_wolves | 43 | 187,918 | 4 | 9.3 → 24 | 27 → 29 |
| raid wave 3 | r_wadi → r_duel | 46 | 174,570 | 7 | 17.3 → 21.4 | 30 → 31 |
| raid duel | r_duel | 42 | 139,652 | 4 | 17.3 → 18.7 | 30 → 31 |
| ch4 collapse | c4_collapse | 53 | **222,362** | 6 | 40 → 40 | 31 |
| ch5 c5_signal | c5_signal | **65** (cine@1250, caravan cast) | 131,373 | **8** | 32 → 32 | 30 → 31 |
| **limit** (ARCHITECTURE §11, fails the gate) | | 120 | 250,000 | 12 | 64 | — |
| study PF-06 target (warning only) | | 100 | 230,000 | — | 48 | 32 |

All eight pass; worst margins: triangles 89 % of the limit (ch4 collapse — the study's "tight in ch4"), textures 65 % (ch1, after
the calm), skinned 67 %, draw calls 54 %. These equal the study's measurements (§2.5; A1 §3.2–3.3). Texture MiB is live GPU memory
(uploads minus deletes, mips included); the study's per-page cumulative numbers were 17–40 MB at load + uploads in play.
T30 (`--selftest`): one real moment (ch2 storm) with each deliberate overload fails exactly its limit — 162 calls, 355,737 triangles,
15 skinned, 101.3 MiB — and a +90 KB `game.js` fails the boot limit (424,545 B).

## 3. Main-thread CPU per frame at the same moments (tools/perf/cpu.cjs) [measured × calibration]

`bash tools/perf/batch.sh` (cpu.cjs part). Each moment: the chapter loaded the normal way, then 25–80 game-seconds at a fixed 1/60 s,
one tick per macrotask, drawn every tick at pixel ratio 0.1; per-tick main-thread **thread CPU** from the Chrome trace (stall ticks
where the software GPU blocked > 200 ms of wall time are excluded). Phone columns = this VM × the study's calibration.

| Moment | frames (game s) | CPU p50 / p95 / p99 / max ms (Xeon) | mid ×2.2: p50 / p95 / p99 | low ×7.5: p95 / p99 | low frames >16.7 / >33 / >50 | calls p50/max | tris p50/max |
|---|---|---|---|---|---|---|---|
| Cold open (walk → rifles → hand-over to ch1) | 4709 (74.7) | 1.08 / 1.77 / 2.53 / 52.6 | 2.4 / 3.9 / 5.6 | 13.3 / 19.0 | 76 / 5 / 4 | 37/61 | 101k/135k |
| ch1 ridge wolf | 1764 (30.9) | 0.97 / 1.68 / 2.75 / 6.0 | 2.1 / 3.7 / 6.1 | 12.6 / 20.6 | 32 / 1 / 0 | 27/48 | 74k/122k |
| ch2 storm | 1767 (30.8) | 1.10 / 1.93 / 2.55 / 6.2 | 2.4 / 4.2 / 5.6 | 14.5 / 19.1 | 35 / 3 / 0 | 29/39 | 80k/115k |
| ch3 wolf night | 1774 (30.7) | 1.32 / 1.99 / 2.69 / 6.1 | 2.9 / 4.4 / 5.9 | 14.9 / 20.1 | 39 / 4 / 0 | 39/43 | 167k/188k |
| Raid wave 3 | 1772 (30.9) | 1.30 / 2.12 / 2.80 / 23.3 | 2.9 / 4.7 / 6.2 | 15.9 / 21.0 | 67 / 3 / 2 | 39/46 | 146k/175k |
| Raid duel | 1774 (31) | 1.17 / 2.32 / 3.21 / 12.1 | 2.6 / 5.1 / 7.1 | 17.4 / 24.0 | 105 / 3 / 1 | 38/42 | 113k/140k |
| ch4 collapse | 1472 (25.9) | 1.34 / 2.38 / 3.42 / 6.7 | 2.9 / 5.2 / 7.5 | 17.9 / 25.6 | 103 / 2 / 0 | 40/53 | 199k/222k |
| ch5 c5_signal | 1478 (25.8) | 1.25 / 2.12 / 3.10 / 45.5 | 2.8 / 4.7 / 6.8 | 15.9 / 23.3 | 55 / 2 / 2 | 41/65 | 88k/131k |

Single-frame spikes (Xeon CPU; all are synchronous actor spawning in beat scripts, study K2 / PF-02):

| Moment | Tick | CPU ms | ≈ mid ×2.2 | ≈ low ×7.5 |
|---|---|---|---|---|
| cold open → ch1 hand-over (behind the loading screen) | 2624 | 52.6 | 116 | 395 |
| ch5 `c5_signal` caravan cast at the cine cut | 1248 | **45.5** | 100 | 341 |
| raid wave 3 start (the wave's raiders spawn) | 50 | 23.3 | 51 | 175 |
| raid duel start (the leader) | 52 | 12.1 | 27 | 91 |

First-use work during play (GPU, not in the CPU column): program links at the first rifle aim (cold open tick 416), the first
sword hit (wave 3 tick 451, duel tick 946), the ch3 wolves (601) and the ch5 beacon (1104); textures uploaded after the loading
screen: ch1 10.7 MB, cold open hand-over 9.3 MB, raid 4.0 / 1.4 MB, storm 2.7 MB, ch3 1.3 MB. GC: 2.2–3.7 MB freed per game-second
(≈ 37–62 KB per frame), major collections 1.7–10.6 ms CPU. Programs per chapter 29–31, textures 13–20, geometries 53–67.
Steady state matches the study (p95 1.45–2.4 ms there, 1.68–2.38 ms here; the machine was quieter).

## 4. Loading (tools/perf/load.cjs) [measured, emulation, DevTools network presets, CPU ×4]

`tools/perf/load.cjs` on the production build (static server with brotli for text, binaries as-is, HTTP/1.1, no cache; 844×390
DPR 2 phone; CDP CPU ×4; DevTools presets: Fast 4G ≈ 1.01 MB/s 165 ms RTT, "Slow 4G" = the old "Fast 3G" ≈ 0.18 MB/s 562 ms RTT, a
tail case). The probe taps «ابدأ الرحلة» 2 s after the title appears. Times from navigation:

| Mark | Fast 4G | Slow 4G |
|---|---|---|
| boot JS received (151 KB transferred) | 2.6 s | 4.5 s |
| first WebGL frame (title backdrop) | 3.8 s | 6.3 s |
| **title menu visible** | **4.1 s** | **6.4 s** |
| tap → **story starts** (chapter loading screen gone) | **11.2 s** | **61.8 s** |
| tap → last cold-open asset | 8.2 s | 59.7 s |
| bytes by story start | 10,475 KB | 10,475 KB |
| … of which `common` + `coldopen` (needed) | 7,248 KB | 7,248 KB |
| … of which **ch1-only files the cold open does not use** | **2,854 KB (27 %)** | **2,854 KB (27 %)** |
| story start → first player control | 29.7 s | 31.4 s |

Same as the study (title 4.3 / 6.4–6.7 s; tap → story 10.4–10.9 / 58.5–60.4 s; 2,854 KB of ch1 prefetch: `main.js` prefetches
`ch1` while the first chapter is the cold open — study PF-01).

## 5. Memory over the whole story (tools/perf/heap.cjs) [measured]

`tools/perf/heap.cjs`: the autoplay bot plays the whole story in one session (`bot.runAll`, fastText; 25,169 fixed ticks, 7
game-minutes with warps, ends at mode `end`, 0 errors), audio unlocked so files decode as in the game; forced GC before each reading.

| Point in the story | JS heap after GC | Decoded audio PCM (float32, 44.1 kHz) | GPU textures uploaded (cumulative) | GPU buffers | Live textures / geometries / programs |
|---|---|---|---|---|---|
| ch2 start (after cold open + ch1) | 43.3 MB | **66.3 MB** (26 buffers) | 38.7 MB | 6.6 MB | 13 / 56 / 20 |
| raid duel | 49.3 MB | **94.7 MB** (33) | 50.7 MB | 11.5 MB | 32 / 88 / 24 |
| end of ch5 | 50.1 MB | **108.1 MB** (34) | 50.7 MB | 11.8 MB | 34 / 88 / 29 |

Identical to the study (§4.3 (2)): decoded music is never released (7 tracks × 13.5 MB; ≈ 118 MB on a 48 kHz phone context) —
the largest memory item, study PF-04. Texture budget per chapter (gate, §2): 18.7–41.3 MiB live.

## 6. Frame-rate independence (tools/gate_fps.cjs) [measured, simulation stepped at 20/30/60/120 Hz]

`node tools/gate_fps.cjs` (≈ 1.5 min). The checks' 1/60 s steps become whole ticks of 1/hz (accumulator); "rAF" = the real RAF
loop with drawing off (headless Chromium paces it at 60 Hz, so it equals the 60 Hz column here — on a 120 Hz phone it would not).

Movement (flat sand; the study's T10 metrics; gated at 30/60/120 Hz at the study's ±5 %; crossing times interpolated between
samples, so no "± one tick" allowance — review R6):

| Metric | 20 Hz | 30 Hz | **60 Hz** | 120 Hz | rAF |
|---|---|---|---|---|---|
| run top speed m/s | 5 | 5 | **5** | 5 | 5 |
| 0 → 50 / 90 / 99 % run, s | 0.080 / 0.257 / 0.514 | 0.078 / 0.257 / 0.513 | **0.077 / 0.256 / 0.512** | 0.077 / 0.256 / 0.512 | same as 60 |
| stop: < 10 % s · to 0 (snap) s · slide m | 0.168 · 0.40 · 0.245 | 0.165 · 0.40 · 0.279 | **0.165 · 0.40 · 0.316** | 0.165 · 0.40 · 0.335 | same |
| walk top m/s · 0 → 90 % s | 2 · 0.257 | 2 · 0.257 | **2 · 0.256** | 2 · 0.256 | same |
| 90° turn s · slowest m/s | 0.172 · 4.63 | 0.157 · 4.73 | **0.157 · 4.79** | 0.157 · 4.82 | same |
| 180° flip s · carry-on m · slowest m/s · overshoot | 0.336 · 0.282 · 3.00 · 0° | 0.324 · 0.315 · 3.04 · 0° | **0.324 · 0.358 · 3.10 · 0°** | 0.324 · 0.380 · 3.13 · 0° | same |
| recentre drift, diagonal stick °/s | −39.6 | −39.9 | **−40.2** | −40.3 | −40.2 |
| camera lag at a steady run, m | 0.171 | 0.203 | **0.238** | 0.257 | 0.238 |
| camel trot m/s · 0 → 90 % s · steer °/s | 5.5 · 0.922 · 53.0 | 5.5 · 0.921 · 53.0 | **5.5 · 0.921 · 53.0** | 5.5 · 0.921 · 53.0 | same |
| camel stop < 10 % s · slide m | 0.370 · 0.542 | 0.369 · 0.561 | **0.368 · 0.580** | 0.368 · 0.590 | same |

The 60 Hz column reproduces the study (A2 §3); its times are the interpolated crossings — read on the 1/60 s ticks as the study did
they are 83/267/517 ms, stop 167/400 ms, flip 333 ms with no overshoot, drift −40.1°/s. Every time agrees within ±0.4 % at 30 and
120 Hz now that crossings are interpolated (before: "± one tick", up to +20 %).

**Known today — three distances depend on dt (KNOWN entries in `tools/gate_fps.cjs`, owned by phase 1, whose exit test is T10):**

| Metric | 30 Hz | 120 Hz | Bound | Cause and fix |
|---|---|---|---|---|
| stop slide | −11.7 % | +6.0 % | 15 % | `player.js`: `speed = damp(speed, target, 14, dt)` then `pos += speed·dt` with the END-of-step speed (semi-implicit Euler): an exponential stop slides `v·dt·a/(1 − a)`, `a = e^(−λdt)`, instead of `v/λ` (computed 0.280 / 0.317 / 0.337 m at 30/60/120 Hz; measured 0.279 / 0.316 / 0.335). Exact: `pos += target·dt + (v₀ − target)(1 − a)/λ`. |
| flip carry-on | −12.0 % | +6.1 % | 15 % | the same integration while braking through the 180° flip |
| camera lag | −14.7 % | +8.0 % | 18 % | `camera.js:683` `focus = damp(focus, hero, 18, dt)` after the hero moved: lag `v·dt·a/(1 − a)` (0.203 / 0.238 / 0.258 m computed) instead of `v/λ` = 0.278 m (study M1-07 owns the camera lag) |

The gate reports them on every run and passes only up to the bound (a change that makes one worse fails); the first round passed
them inside a wider tolerance (±5 % + 0.6·v·|1/hz − 1/60|, i.e. ±22 % for the stop at 30 Hz). Delete an entry when phase 1 fixes it:
the gate then holds it to ±5 %. The camel stop (−3.3 % / +1.7 %) is inside ±5 % (slower, so a smaller v·dt).

Combat (`harness/accept_combat.js`, every K item but K-10 and K-12; gated at 20/30/60/120 Hz):

| Item | 20 Hz | 30 Hz | 60 Hz | 120 Hz | Rate-stable? |
|---|---|---|---|---|---|
| K-01 combo, knockdown, yield | pass | pass | pass | pass | yes (down after the 4th strike 0.25/0.23/0.20/0.19 s) |
| K-02 telegraphs · K-05 one attacker · K-06 help · K-08 wolves · K-13 restart/quit | pass | pass | pass | pass | yes |
| K-03 parry / block / counter, slow-mo 0.25 s ×0.3 | pass | pass | pass | pass | yes, **but the clash hit-stop lasts 18/12/6/3 steps = 300/200/100/50 ms** |
| K-04 dodge (evaded, i-frames, flick) | pass | pass | pass | pass | yes (moved 1.71/1.65/1.57/1.54 m) |
| K-07 rifle | fail* | fail* | pass | pass | the shots are equal (hit; off-target miss at 10°, fired within a tick); *the check reads the miss 30 steps after the release and the reload pause is 0.45 s |
| K-09 bot fights | pass | pass | pass | fail | not comparable: the masher vs 3 is knocked down 1/2/1/0 times; at 60 Hz with another random state also 0 |
| K-11 hit-stop | fail | fail | pass | fail | **no: 3 ticks = 150/100/50/25 ms (study C2-01)** |

Fight pacing (review R7; compared at every gated rate — K-02 strikes ±max(1, 5 %), K-05 strike windows ±max(2, 10 %) and fights ±1,
and the harness's `pace` in combat-clock seconds: mean wait strike → next wind-up ±15 %, mean wind-up ±8 %, counts ±max(2, 15 %)):

| | 20 Hz | 30 Hz | **60 Hz** | 120 Hz |
|---|---|---|---|---|
| K-02 strikes in 75 s · K-05 strike windows / fights in 90 s | 33 · 25 / 9 | 34 · 26 / 10 | **34 · 27 / 10** | 34 · 29 / 10 |
| k02 wait strike → next wind-up s (n) · wind-up s | 1.241 (32) · 0.714 | 1.208 (33) · 0.698 | **1.281 (33) · 0.662** | 1.263 (33) · 0.672 |
| k05 wait s (n) · wind-up s | 1.416 (17) · 0.798 | 1.527 (17) · 0.800 | **1.555 (18) · 0.811** | 1.428 (20) · 0.786 |

Known today (reported by the gate, owned by phase 1): **C2-01 — hit-stop counted in loop ticks** (`juice.hitStop(frames)`).
T10 proof (`--selftest`): frame-locked movement (player updated with 1/60 whatever the tick) fails at 30 and 120 Hz (0→90 % 0.512 /
0.128 s vs 0.256 s); a frame-counted fight clock (`juice.dt` fixed at 1/60) fails at 120 Hz beyond the known items (K-01 yield 0.95 s
vs 1.9 s, K-05 48 vs 28 strike windows in 90 s); an attack gap counted in ticks (`fight.nextAttack` waits × 60·dt, the reviewer's
mutation) fails at 120 Hz (k02 wait 0.891 vs 1.161 s, K-02 40 vs 35 strikes) and at 30 Hz (k02 wait 1.894 s, K-02 25 strikes) — in the
first round only 20 Hz caught it. The same mutation written into `combat.js:184` fails at 20, 30 and 120 Hz (K-02 20 / 26 / 40 vs 34).

## 7. On-device numbers (OSS-03 panel) — to be filled from real phones

Open the live game with `?perf=1` (for example `https://haybat-alsahra-1899.higgsfield.app/?perf=1`), play normally through at
least the cold open and one fight, then tap «نسخ» on the small panel (left edge, under the pause button; «—» folds it to one line;
taps on its text go through to the game) and send the one-line JSON. It holds, per chapter,
frame-interval p50/p95/p99, frames over 33 ms and over 50 ms per minute, peak draw calls and triangles, plus tier, dynamic-resolution
scale, canvas size, GPU string (Safari says "Apple GPU" for every iPhone), deviceMemory (Chromium only), cores and the user agent.

| Device | Chapter | p50 / p95 / p99 ms | >33 ms /min | >50 ms /min | tier · scale · canvas | Date |
|---|---|---|---|---|---|---|
| iPhone 15 Pro Max (owner), Safari 26.6.1, build 0.0.0-mwzjxrnn | ch1 (to `c1_trail`, 8,284 drawn frames ≈ 2.4 min) | 17.13 / 19.13 / 32.13 (min 2.35) | 23.9 | 4.3 | high · 1 · 1864×640 (css 932×320, dpr 3; Safari bars take 110 px) · calls 63 · tris 154k | 2026-11-27 |
| iPhone 15 Pro Max (owner), Safari 26.6.1, build 0.0.0-mwzxsvzz (P5-SMOOTH, Cloudflare), **portrait: stage rotated 90° by CSS** | ch1 (`c1_scream` → `c1_trail`, 2,453 drawn frames ≈ 42 s) | 17.13 / 23.13 / 44.13 (min 0.71) | 91.6 | 1.4 | medium · 1 · 1356×752 (css 430×775, dpr 3) · calls 36 · tris 128k · work p50/p95/p99 1.05/3.05/3.05 ms · lf ours 0 / mid 0 / out 65 / ev 0 · top beats scream 38, chase 22, trail 5 | 2026-11-28 |
| mid-range Android (Adreno 618–650 / Mali-G57–G68) | — | — | — | — | — | — |

Targets (study §4.3): medium-tier mid phone p95 ≤ 18 ms at 60; low tier p95 ≤ 36 ms in a 30 fps mode; ≥ 97 % of frames one interval
at the cap. The owner's iPhone is the performance ceiling, not the target.

First owner reading (2026-11-27): median at the cap and p95 within 2.5 ms of it, but ≈ 4–5 % of frames between 19 and 33 ms and
≈ 0.7 % over 33 ms (24/min; 4/min over 50 ms) — below the ≥ 97 % one-interval target even on the ceiling device. Emulation does not
show it (ch1 max tick 5.9–6.3 ms): the suspects are Safari-side — garbage collection (2.2–4.2 MB of garbage per game-second, P8
open), GPU/compositor pacing, resize from the toolbar — to be separated with a longer on-device reading after a garbage cut.

Second owner reading (2026-11-28, after P5-SMOOTH): every one of the 65 long frames is `out` — the game's own work on those frames
and the frame before was 1–2 ms, and work p99 over the whole run is 3.05 ms. So the remaining long frames are not our tick (nor GC
inside it); they happen outside it (GPU, compositor, Safari, GC between frames). Not comparable with the first reading: the phone was
held in portrait with rotation lock, so `#stage.rot` turned the WebGL canvas 90° with a CSS transform (first reading: true landscape),
the run is the first 42 s of ch1 (scream and chase) rather than 2.4 min, and the tier was medium. Long frames clustered in `c1_scream`
(38) and `c1_chase` (22); most are one missed vsync (33–50 ms: 91.6/min vs 1.4/min over 50 ms). Leading suspects: the rotated canvas
(a CSS-rotated WebGL layer may cost Safari an extra composite each frame — unverified) and GPU load in those two beats. Next: the same beats held
sideways with rotation lock off; if long frames fall, render the rotated case without a CSS transform.

## 8. Reproduce (run from `game/`, one heavy browser job at a time)

```bash
# build
node tools/build.mjs                          # production → app/public (prints "notices: …"; fails on a missing licence notice)
node tools/build.mjs --dev --harness          # dev harness for the in-page checks (also rewrites app/public/game.js as DEV)
# gates
node tools/gate_budget.cjs --static           # boot gzip-9 + release-build checks on app/public (run after the production build)
node tools/gate_budget.cjs                    # + the 8 worst moments (≈ 9 min fresh; cached by input hash; --fresh to force)
node tools/gate_budget.cjs --selftest         # T30: dev bundle, oversize boot, mixed build, each scene overload must fail (exit 0 = they do)
node tools/gate_fps.cjs                       # C2-10 + M1-11: move + combat at 20/30/60/120 Hz (+ move at real-time rAF)
node tools/gate_fps.cjs --selftest            # T10 proof: frame-locked movement, frame-counted fight clock, tick-counted gap must fail
node tools/check_perfpanel.cjs                # T51: ?perf=1 panel on the production build, not in boot, never covers a control (P-5)
node --test tests/unit/*.test.js              # T49 notices, T50 glb_meshopt, gate_static (the glob: `node --test tests/unit/` fails on Node 22)
# probes (study tools, paths fixed: workspace from their own location, --ws <root>, --tag <private harness build>)
node tools/build.mjs --dev --tag perf
node tools/perf/cpu.cjs --tag perf --ch 6 --sec 80 --out .cache/perf/runs/c0_full.json
node tools/perf/cpu.cjs --tag perf --ch 1 --beat c1_ridge --sec 30 --out .cache/perf/runs/c1_ridge.json
node tools/perf/cpu.cjs --tag perf --ch 2 --beat c2_storm --sec 30 --out .cache/perf/runs/c2_storm.json
node tools/perf/cpu.cjs --tag perf --ch 3 --beat c3_wolves --sec 30 --out .cache/perf/runs/c3_wolves.json
node tools/perf/cpu.cjs --tag perf --ch 7 --beat r_wadi --wave 3 --sec 30 --out .cache/perf/runs/r_wave3b.json
node tools/perf/cpu.cjs --tag perf --ch 7 --beat r_duel --sec 30 --out .cache/perf/runs/r_duel.json
node tools/perf/cpu.cjs --tag perf --ch 4 --beat c4_collapse --sec 25 --out .cache/perf/runs/c4_collapse.json
node tools/perf/cpu.cjs --tag perf --ch 5 --beat c5_signal --sec 25 --out .cache/perf/runs/c5_signal.json
python3 tools/perf/table.py                   # the CPU tables of §3 from .cache/perf/runs/
node tools/perf/load.cjs --net fast4g --cpu 4 --out .cache/perf/runs/load_fast4g.json && python3 tools/perf/loadsum.py .cache/perf/runs/load_fast4g.json
node tools/perf/load.cjs --net slow4g --cpu 4 --out .cache/perf/runs/load_slow4g.json && python3 tools/perf/loadsum.py .cache/perf/runs/load_slow4g.json
node tools/perf/heap.cjs .cache/perf/runs/heap.json --tag perf
node tools/perf/sizes.cjs ../app/public       # boot closure raw / gzip / brotli + every lazy chunk
node tools/perf/meta.mjs                      # boot composition by source group
node tools/perf/weld.mjs dhari mani raider camel
```
The whole probe batch used for this file is `game/tools/perf/batch.sh` (≈ 17 min: 05:11:50 → 05:28:53 in `game/.cache/perf/batch.log`;
sequential; outputs in `game/.cache/perf/runs/`).

## 9. After p4_stable (roadmap phase 1 track B, 2026-11-27) [measured, same machine, same probes]

Workspace `p4_stable` (PF-01/02/03/04/05/09أ/17/18, P8 — see `NOTES.md` of the workspace). Same emulation and calibration as above.

**Boot (§1):** 338,032 B gzip-9 (+4,116 B over the phase-0 line: prewarm module, streamed music, frame cap, context-loss notice,
meshopt worker wrapper); static gate PASS.

**Budget scenes (§2, `gate_budget.cjs`, all 8 PASS):** draw calls / triangles / skinned unchanged (same content). Live GPU textures
now reach their maximum at load (every texture is uploaded behind the cover): cold open 16.1, ch1 **25.4** (was 30.7 → 41.3), ch2
21.4, ch3 24.1, raid 29.4, ch4 25.4, ch5 26.7 MiB (PF-09أ: camel/camelsit/tent/well at 512², −16 MiB). Programs 31–33 at load
(prewarm compiles what the beats show); 33 > the study's 32 target is a warning only (ch1 ridge, ch4).

**CPU at the beats (§3, `tools/gate_hitch.cjs`: T26 + P8, 8 moments, sequential):**

| Moment | max tick in play, ms (was) | links / MB uploaded after the cover (was) | p95 ms | garbage MB per game-second (study) |
|---|---|---|---|---|
| cold open (hand-over behind the cover) | 7.41 in play; hand-over 39.9 (52.6) | 0 / 0 (rifle link) | 1.66 | 3.07 (2.9) |
| ch1 ridge | 5.87 | 0 / 0 (10.7 MB) | 1.37 | 2.23 (2.3) |
| ch2 storm | 5.55 | 0 / 0 (2.7 MB) | 1.73 | 3.03 (3.2) |
| ch3 wolves | 4.70 | 0 / 0 (wolf link, 1.3 MB) | 1.88 | 3.56 (3.6) |
| raid wave 3 | 7.96 (23.3; study 24.9) | 0 / 0 (sword link, 4.0 MB) | 2.18 | 3.67 (3.8) |
| raid duel | 6.10 (12.1) | 0 / 0 (1.4 MB) | 1.90 | 2.90 (3.4) |
| ch4 collapse | 4.44 alone (9.46 in the batch under load) | 0 / 0 | 2.05 | 4.15 (3.7) |
| ch5 `c5_signal` caravan cut | 5.56 (45.5) | 0 / 0 (beacon link) | 1.97 | 2.81 (3.2) |

T26 (max < 8 ms, 0 links, 0 uploads after the loading cover) passes at every moment. **P8 does not:** garbage per game-second is
within ±15 % of the study's numbers, not halved. Sampling heap profile at raid wave 3 (`alloc_wave3.heapprofile`): camera
`lateUpdate` 17 % (it stays in Maglev for the whole window: polymorphic/boxed doubles), three's AnimationMixer ≈ 15 %, three's
uniform setters ≈ 10 %, blob shadows 5 %, humanoid update/footIK 5 %, weather ribbons 3 %. The terrain/humanoid sites in our files
were fixed (normalAt 144 → 48 B/call); the rest is camera.js (p4_move's file — splitting its spring-arm loops would let TurboFan
take it) and three internals.

**Loading (§4, `load.cjs`, production build):**

| Mark | Fast 4G (was) | Slow 4G (was) |
|---|---|---|
| title menu visible | 4.5 s (4.1) | 6.6 s (6.4) |
| tap → **story starts** | **5.7 s (11.2)** | **28.6 s (61.8)** |
| bytes by story start | 5,521 KB (10,475) | 4,894 KB (10,475) |
| … ch1-only files the cold open does not use | **0 KB (2,854)** | **0 KB (2,854)** |
| story start → first player control (wall clock) | 48.8 s (29.7) | 49.3 s (31.4) |

The last row is longer in emulation, not in content: under CPU ×4 + SwiftShader many frames exceed 50 ms, and the simulation clamps
dt at 1/20 s (unchanged), so the cold open runs slower than the wall clock; dynamic resolution no longer sinks to 0.6 when the frame
is CPU-bound (PF-03, by design) and ch1 now streams during the cold open instead of before it. To be read on a phone with `?perf=1`.

**Memory (§5, `heap.cjs`, whole story, 0 errors):**

| Point | JS heap after GC (was) | Decoded audio PCM held (was) | GPU textures uploaded, cumulative (was) | Live tex / geo / programs |
|---|---|---|---|---|
| ch2 start | 42.5 MB (43.3) | **12.4 MB (66.3)** | 28.1 MB (38.7) | 20 / 56 / 20 |
| raid duel | 48.4 MB (49.3) | **13.8 MB (94.7)** | 34.7 MB (50.7) | 34 / 88 / 24 |
| end of ch5 | 49.5 MB (50.1) | **27.3 MB (108.1)** | 34.7 MB (50.7) | 36 / 88 / 29 |

Music streams through `<audio>` voices (PF-04); what is left is the sound effects (28 buffers, decoded once and kept). T28 (≤ 30 MB)
holds, but on a 48 kHz phone context the 27.3 MB is ≈ 29.7 MB — the next sound effects should be added with that margin in mind.

**Frame-rate independence (§6):** `gate_fps.cjs` PASS (frame cap on: dt stays the elapsed time of the drawn frames).

Reproduce: §8 commands, plus `node tools/gate_hitch.cjs` (≈ 15 min; `--only <ids>`, `--reuse`), `node tools/check_ctxloss.cjs`
(PF-17). Raw outputs: `game/.cache/perf/runs/hitch_*.json`, `load_*_after.json`, `heap_after.json`.
