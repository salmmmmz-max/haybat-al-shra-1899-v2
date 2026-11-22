# A1 — Current build: technical state and performance audit (هيبة الصحراء ١٨٩٩)

Role: mobile 3D graphics and performance engineer. Date: 2026-11-21. Build audited: the local working copy, which is the deployed source per ENV-FACTS (sandbox HEAD 0ceecd1 "Phase 2b"), copied to `/home/user/lw/study_perf` with `mkws.sh study_perf`. I changed nothing in the game. My copy has one extra dev-harness file (`game/harness/zz_perfprobe.js`), which only exposes the bundled `THREE` namespace to the probes. It is not part of the production bundle.

Every number below is tagged:
- **[M]**: measured by me. The command and the raw files are given.
- **[S]**: reported by a source. The link is in the Sources section.
- **[J]**: my engineering judgement.

**Read this first: what these numbers can and cannot say.** No phone was available. All runtime numbers come from headless Chromium (Playwright 1.63, chromium-headless-shell build 1243) on a shared 4-core Xeon 2.1 GHz VM. The browser drew through **SwiftShader**, a CPU software renderer: one full-resolution frame of a combat scene took about 0.6–2 s of wall time. Four consequences follow:

- Wall-clock frame intervals are **meaningless for a phone GPU**. I do not report them as phone frame times.
- The machine was shared with other agents. Load average reached 15–17, and another study's Chromium used about 3 cores. So I measured per-frame **thread CPU time** (`tdur` in the Chrome trace). It excludes time spent waiting for the GPU and time taken by other processes.
- CDP CPU throttling pauses the main thread rather than consuming CPU. So I report the unthrottled thread-CPU numbers ×4 and ×6, which is the DevTools model of mid-tier and low-tier phones. It is an approximation, not a phone measurement.
- GPU cost on a phone (fill rate, vertex throughput, bandwidth) cannot be measured here. I measured its *drivers* instead: resolution, overdraw layers per pixel, vertex counts, texture bytes, and draw calls. I estimate the GPU cost as judgement only.

Probe scripts (all in `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/perf/`). Raw results are in `perf/runs/`.

| Script | What it measures |
|---|---|
| `sizes.cjs`, `meta.mjs` | Production bundle closure and composition |
| `load.cjs` | Production build, brotli static server, CDP network and CPU throttling, first frame, title, tap → story |
| `cpu.cjs` | Dev harness. Loads a chapter the normal way (RAF loop + `compileAsync` warm-up), then ticks at fixed dt = 1/60 s, one tick per macrotask, drawing every tick. Records per-tick thread CPU, `renderer.info`, GC events (trace) and program links / texture uploads during play. |
| `od.cjs` | One full-resolution frame with every material forced to add 1/32 → shaded and blended layers per pixel. WebGL context-loss / restore test. |
| `heap.cjs` | Whole story in one session (bot), JS heap after forced GC at each chapter, decoded-audio PCM bytes, GPU texture bytes |
| `profsum.cjs`, `heapsum.cjs` | Summarisers for the CPU and heap profiles |

Emulation for every run: viewport 844×390 landscape, DPR 2 (DPR 3 checked), `hasTouch`, `isMobile`, Android Chrome user agent. Quality tier is `medium`, the tier `quality.js` gives iOS and most Android phones; `low` and `high` were checked for CPU.

---

## 1. Executive summary

**Verdict.** The rendering core of this build is lean and well disciplined for a phone web game:
- one pass, no shadow maps, a fixed set of 4 lights;
- 27–65 draw calls and 74k–222k triangles at the worst moments, inside the budget;
- about 2 shaded layers of overdraw per pixel even in the storm;
- 1.0 MP internal resolution on medium for both DPR 2 and DPR 3;
- 274 KiB brotli of boot JavaScript.

The risks to a player on a real phone are **not** in steady-state frame cost. They are in four places:
1. **Download before the first scene**: about 7.3 MB needed, 10.5 MB actually fetched.
2. **Memory that only grows**, mainly about 108–118 MB of decoded music PCM.
3. **One-off hitches at the most visible moments**: actor spawns, first-use shaders and texture uploads at fight starts, the first rifle aim and the ch5 beacon.
4. **Missing safety nets**: no frame cap on 120 Hz phones, no context-loss UX, no telemetry from real devices.

All numbers are emulation (headless Chromium + SwiftShader, CPU ×4/×6). No phone was used.

| # | Finding | Kind | Number |
|---|---|---|---|
| 1 | Main-thread CPU per frame at all 8 worst moments is small | M (emulation) | p95 1.45–2.4 ms on this Xeon → **6–10 ms at ×4, 9–15 ms at ×6**. Game update and render submission are each about 0.5–0.7 ms. |
| 2 | Synchronous actor spawning in beat scripts gives the biggest single-frame spikes | M | **83 ms** (ch5 caravan cast at the cine cut), **26–45 ms** (raid wave start), 15–21 ms (duel start), on the Xeon. That is about 330 / 180 / 80 ms at ×4. |
| 3 | First-use GPU work during play | M | 1–2 program links (first sword hit, first rifle aim, beacon); 2.7–10.7 MB of texture uploads after the loading screen (ridge, raid, duel) |
| 4 | Story start on a fresh visit | M (emulation) | Title visible at **4.3 s** (Fast 4G) / **6.7 s** (Slow 4G). **Tap → story: 10.9 s / 58.5 s.** 27 % of the bytes fetched first (2.85 MB) are ch1 files, because the title screen prefetches `ch1` while the first chapter is the cold open. |
| 5 | Decoded audio is never released | M | PCM grows to **108 MB** by the end of the story (7 music tracks × 13.5 MB at 44.1 kHz; about 118 MB at 48 kHz) |
| 6 | GPU textures are uncompressed RGBA and never released | M | 17–40 MB per chapter at load; **50.7 MB** cumulative by the raid |
| 7 | Humanoid meshes have about 1.8× the needed vertices (split normals) | M | dhari 32,366 vertices vs 17,960 unique pos+uv; humanoids 1.4–2.0 vertices per triangle vs props 0.7–0.9 |
| 8 | Per-frame garbage breaks the "zero allocation" rule | M | 2.3–4.5 MB/s, about 45–85 KB per frame; major GC 2–16 ms CPU (×4–6 on phones) |
| 9 | No frame cap; dynamic resolution only scales pixels | code + simulation | 120 Hz Android renders up to 120 fps; a CPU- or vertex-bound phone drops to scale 0.6 in 8 s with no gain |
| 10 | Context loss: the engine restores, the game says nothing | M + code | WEBGL_lose_context round-trip works; no listener for `gl:lost` / `gl:restored` |

The four cheapest high-value moves are P1 (prefetch the right group), P2 (stream music), P3 (pre-warm and pool what beats spawn) and P4 (60 fps cap and 30 fps mode). P5 (device telemetry) is how we stop guessing about phone GPUs.

---

## 2. Download size and boot

### 2.1 JavaScript [M]
Command: `node tools/build.mjs` (production, in my copy), then `node perf/sizes.cjs /home/user/lw/study_perf/app/public` and `node perf/meta.mjs`.

| Part | Raw | gzip-9 | brotli-11 |
|---|---|---|---|
| **Boot closure**: `game.js` + 4 static chunks | 1155.4 KiB | **326.0 KiB** | **273.5 KiB** |
| `game.css` | 25.9 KiB | 6.1 KiB | 5.5 KiB |
| ch0 cold open (lazy, beyond boot) | 11.0 KiB | 5.3 KiB | 4.9 KiB |
| ch1 | 30.0 KiB | 11.7 KiB | 10.5 KiB |
| ch2 | 27.2 KiB | 10.4 KiB | 9.4 KiB |
| ch3 | 16.9 KiB | 7.0 KiB | 6.4 KiB |
| raid | 28.3 KiB | 11.4 KiB | 10.4 KiB |
| ch4 | 23.1 KiB | 9.4 KiB | 8.5 KiB |
| ch5 | 24.0 KiB | 9.7 KiB | 8.8 KiB |

The boot is under the 350 KB budget. Composition of the minified boot:

| Part | Size | Share of boot |
|---|---|---|
| three.js core | 545.5 KiB | 47 % |
| `content/story.ar.js` (all chapters' Arabic text) | 172.3 KiB, about 20 KiB brotli | 15 % |
| actors | 112.5 KiB | |
| three addons (GLTFLoader, meshopt decoder, SkeletonUtils) | 70.2 KiB | |
| world | 66.5 KiB | |
| systems | 66.5 KiB | |
| ui | 61.4 KiB | |
| core | 23.9 KiB | |
| audio | 15.7 KiB | |

[J] JavaScript is not the load problem. Splitting the story text per chapter would save only about 15 KiB brotli. Do not spend effort here before assets.

### 2.2 Assets per chapter [M]
Asset groups from `assets/manifest.json` with real file sizes; groups overlap. Total `assets/` is 15 MB: 9.5 MB models, 5.3 MB audio.

| Group (when it loads) | MB | Content |
|---|---|---|
| `common` (before any chapter) | 1.88 | dhari (hero) + 13 sfx |
| `coldopen` (**first chapter played**) | 5.19 | mani, misfer, jaber, thamer, camel, props; music_coldopen |
| `ch1` | 5.73 | 4 NPCs, camel, wolf, props; music_march, music_chase |
| `ch2` | 5.06 | |
| `ch3` | 4.70 | |
| `combat` (raid) | 8.22 | + raider, leader, sword, rifle; music_battle, music_victory, music_chase |
| `ch4` | 6.25 | |
| `ch5` | 7.02 | |

**Music is 4.4 MB of the 15 MB** [M]: 7 tracks, each 40.1 s of 128 kbps stereo MP3 (627 KB). They are fetched whole before the chapter can start, because the music track is part of the chapter group.

Humanoid GLBs are 0.56–1.27 MB each. Most of the bytes are **geometry**, not animation: in dhari, animation is 283 KB (22 %), texture 105 KB, geometry about 880 KB.

### 2.3 Load timing (Fast 4G / Slow 4G, CPU 4×) [M, emulation]
Commands: `node perf/load.cjs --net fast4g --cpu 4 --out perf/runs/load2_fast4g.json` (and `--net slow4g`), then `python3 perf/loadsum.py perf/runs/load2_<net>.json`.

Setup:
- Production build, served locally with brotli for text and binaries as-is (what a CDN does), HTTP/1.1, cache disabled.
- DevTools presets [S: NetworkManager.ts]:
  - Fast 4G: 9 Mbps × 0.9 down, 165 ms RTT, about 1.01 MB/s.
  - Slow 4G: 1.6 Mbps × 0.9 down, 562.5 ms RTT, about 0.18 MB/s.
- CPU 4×. The script taps «ابدأ الرحلة» 2 s after the title appears, like a fresh player.

Times are ms from navigation, from the page's own clock.

| Mark | Fast 4G | Slow 4G |
|---|---|---|
| Boot JS fully received (275 KB transferred) | 2,922 | 4,577 |
| DOMContentLoaded | 3,425 | 5,082 |
| **First WebGL frame** (title backdrop) | **4,012** | **6,310** |
| **Title menu visible** (interactive) | 4,339 | 6,690 |
| Tap «ابدأ الرحلة» | 7,376 | 8,816 |
| Last cold-open asset received | 15,655 (+8.3 s after tap) | 65,568 (**+56.8 s**) |
| **Story starts** (chapter loading screen gone) | 18,296 (**tap + 10.9 s**) | 67,278 (**tap + 58.5 s**) |
| Bytes transferred by story start | 10.5 MB | 10.5 MB |
| …of which `common` + `coldopen` (needed) | 7.25 MB | 7.25 MB |
| …of which **ch1-only files, not used by the cold open** | **2.85 MB (27 %)** | **2.85 MB (27 %)** |

Readings:
- **Title fast, story slow.** The title appears in 4–7 s. Story start is **network-bound**: 1.7–2.6 s of the wait is level build plus `compileAsync` in SwiftShader on a loaded machine; the rest is download.
- **Wasted prefetch.** The ch1-only files are fuhaid and moudi (GLB + LODs, 1.24 MB), wolf, waterskins, five ch1 sfx, and `music_march` + `music_chase` (1.25 MB). They are the title-screen prefetch of `ch1` (`main.js:79`). At Slow 4G speed, 2.85 MB is about **16 s of the 57 s wait**; at Fast 4G about 2.8 s.
- **Music gates the start.** In both runs the last cold-open file to arrive was `music_coldopen.mp3` (627 KB), which is only needed for background music.
- **A floor of about 40 s.** Even with a perfect prefetch, the cold open needs 7.25 MB. That is about 40 s at Slow 4G before the first scene [J from M]. The asset diet (P2 music streaming, P6 weld, P7 texture size) and a smaller cold-open group are what move this floor.
- My first unthrottled and throttled runs (`load_fast4g.json`, `load_slow4g.json`, before resource timing was added) agree: tap → story 22.6 s and 68.4 s, with more machine contention.

---

## 3. Frame cost at the worst moments

### 3.1 Scenario list (how each moment was reached)
`node perf/cpu.cjs --ch <n> --beat <id> [--wave 3] --sec 25..30 --out perf/runs/<name>.json`

The human-like driver is copied from `.cache/playtest/driver.cjs` (style "player", taps through dialogue). The beat's own bot handles fights, rifle aim and the wolf duel. The raid bot style is `fencer`. Each run plays 25–30 s of game time from the start of the beat, about 1,500–1,800 frames. In-run game events (combat:start/hit, wolf:telegraph/lunge, pace) confirm that each run contains the action.

### 3.2 Main-thread CPU per frame [M, scaled ×4/×6 = emulation]
Thread CPU per tick is update, plus `renderer.render` submission, plus microtasks the tick queued. Ticks where the software GPU stalled the thread for more than 200 ms of wall time (21–58 per 1,500–1,800-tick run; 89 in the 4,800-tick cold-open run) are excluded. They add a few ms of CPU at most and are an artefact of SwiftShader.

| Moment | frames (game s) | CPU p50 / p95 / p99 / max ms (Xeon) | ×4: p50 / p95 / p99 | ×4 frames >16.7 / >33 / >50 | ×6: p95 / p99 | ×6 frames >16.7 / >33 / >50 | calls p50/max | tris p50/max |
|---|---|---|---|---|---|---|---|---|
| Cold open (walk → rifles) | 4709 (74.8) | 1.05 / 1.79 / 2.49 / 5.7 | 4.2 / 7.2 / 10.0 | 5 / 0 / 0 | 10.7 / 14.9 | 25 / 2 / 0 | 37/61 | 101k/135k |
| ch1 ridge wolf | 1757 (30.9) | 0.79 / 1.45 / 2.11 / 6.0 | 3.2 / 5.8 / 8.5 | 2 / 0 / 0 | 8.7 / 12.7 | 5 / 2 / 0 | 27/48 | 74k/122k |
| ch2 storm | 1764 (30.6) | 0.98 / 1.68 / 2.29 / 5.6 | 3.9 / 6.7 / 9.2 | 3 / 0 / 0 | 10.1 / 13.8 | 10 / 1 / 0 | 29/39 | 80k/115k |
| ch3 wolf night | 1752 (31) | 1.15 / 2.06 / 2.89 / 6.5 | 4.6 / 8.2 / 11.6 | 2 / 0 / 0 | 12.4 / 17.4 | 22 / 1 / 0 | 39/43 | 167k/188k |
| Raid wave 3 | 1767 (30.9) | 1.06 / 1.72 / 2.28 / 26.3 | 4.2 / 6.9 / 9.1 | 3 / 2 / 2 | 10.3 / 13.7 | 7 / 2 / 2 | 39/46 | 146k/175k |
| Raid duel | 1772 (30.8) | 0.97 / 1.94 / 3.55 / 15.4 | 3.9 / 7.8 / 14.2 | 8 / 2 / 2 | 11.6 / 21.3 | 36 / 3 / 2 | 38/42 | 113k/140k |
| ch4 collapse | 1471 (25.7) | 1.17 / 2.05 / 2.81 / 3.7 | 4.7 / 8.2 / 11.2 | 0 / 0 / 0 | 12.3 / 16.9 | 16 / 0 / 0 | 40/53 | 199k/222k |
| ch5 c5_signal | 1477 (25.8) | 1.07 / 1.79 / 2.46 / 83.3 | 4.3 / 7.2 / 9.8 | 2 / 1 / 1 | 10.7 / 14.7 | 5 / 1 / 1 | 41/65 | 88k/131k |
| Raid wave 3, tier low | 1179 (21) | 1.45 / 2.41 / 3.26 / 45.0 | 5.8 / 9.6 / 13.0 | 1 / 1 / 1 | 14.5 / 19.5 | 26 / 1 / 1 | 43/46 | 148k/167k |
| Raid wave 3, tier high | 1178 (20.9) | 1.23 / 2.32 / 2.88 / 34.3 | 4.9 / 9.3 / 11.5 | 2 / 1 / 1 | 13.9 / 17.3 | 17 / 2 / 1 | 43/46 | 162k/199k |

The ×4 and ×6 columns are this machine's thread CPU × 4 or × 6 (DevTools model, see the box at the top). Over-budget counts are per run. The ch1 and ch2 runs used the first probe version (no per-GC CPU column).


How to read the table:
- **Steady state** [M]:
  - On this Xeon core, the frame CPU is p50 0.8–1.5 ms, p95 1.45–2.4 ms, p99 2.1–3.5 ms in every worst moment.
  - Scaled ×4, p95 is 6–10 ms. Scaled ×6, p95 is 9–15 ms and p99 13–21 ms.
  - Frames over 16.7 ms at ×6: 5–36 per 25–30 s (0.3–2 % of frames). Frames over 33 ms: 0–3. Frames over 50 ms: 0–2. The over-33 and over-50 frames are the spikes below, not the steady load.
- **What the multiplier means** [S + J]. DevTools throttling suspends the main thread: "at 4x … suspended approximately 75% of the time". It does not touch the GPU process. Chrome's calibrated "mid-tier mobile" preset came out at 3.7× on Chrome's example development machine [S: Chrome throttling docs and blog]. This 2.1 GHz shared Xeon core is slower than a typical development laptop, so ×4 here is probably **pessimistic** for a mid-tier phone and ×6 is a reasonable low-end stand-in [J].
- **Conclusion** [J].
  - The **main thread is not the bottleneck** on mid-tier phones at 60 fps.
  - On low-end phones (×6), the p95 of 9–15 ms leaves little headroom inside a 16.7 ms frame once the browser's GPU-process work and compositing are added. 30 fps would be safe there.
  - Tier `low` does **not** reduce the CPU or triangle load of the raid: 148k triangles on low vs 146k on medium vs 162k on high, and CPU within noise. Low tier only lowers pixel ratio and particle counts.
- **Spikes (single frames)** [M]. All the big ones have the same cause: a **beat script spawns actors synchronously**. The work runs in the microtasks after the tick: `cast` / `npcs.spawn` → `SkeletonUtils.clone`, mixer and clip setup.

  | Moment | Tick | CPU (Xeon) | Change | ×4 | ×6 |
  |---|---|---|---|---|---|
  | ch5 `c5_signal` cine start: caravan cast (5 humanoids + 4 camels) | 1247 | **83.3 ms** | draw calls 42→65, +26k triangles | ≈ 330 ms | ≈ 500 ms |
  | Raid wave 3 start: the wave's raiders spawn (low / medium in 3 runs / high) | 45–52 | **45 / 26–44 / 34 ms** (also 26.6 ms with drawing off) | | 105–180 ms | 155–270 ms |
  | Duel start (leader) | 1350–1357 | 14.6–21.5 ms (16.4 ms with drawing off) | | | |
  | Duel arena first frame (9.3 MB of textures uploaded) | 56 | 13.3 ms | | | |

  The ×4/×6 freezes land on a camera cut or a fight start, the most visible moments of the game.

### 3.3 renderer.info at those moments [M]
| Moment | programs (load→end) | textures | geometries | GPU tex MB uploaded by load end | links in play (tick) | tex MB uploaded in play (ticks) | minor GC n / p95 CPU ms | major GC n / CPU ms | MB freed by GC per game-s |
|---|---|---|---|---|---|---|---|---|---|
| Cold open (walk → rifles) | 29→31 | 17 | 64 | 32 | 10 [415, 2624] | 9.33 [2624, 2625] | 182 / 0.86 | 4 / [12.02, 2.06, 7.05, 5.58] | 2.9 |
| ch1 ridge wolf | 31→31 | 18 | 58 | 30.7 | 0 [] | 10.67 [] | 52 / - | 2 / - | 2.3 |
| ch2 storm | 30→30 | 14 | 53 | 21.3 | 0 [] | 2.67 [] | 70 / - | 2 / - | 3.2 |
| ch3 wolf night | 28→29 | 13 | 58 | 22.7 | 1 [599] | 1.33 [810] | 106 / 0.52 | 3 / [3.88, 4.35, 1.91] | 3.6 |
| Raid wave 3 | 30→31 | 20 | 60 | 17.3 | 1 [446] | 4.02 [446, 708, 713, 1351] | 65 / 0.64 | 2 / [2.67, 4.92] | 3.8 |
| Raid duel | 29→31 | 14 | 57 | 9.3 | 2 [950] | 9.36 [57, 950] | 54 / 0.61 | 3 / [2.79, 8.15, 4.73] | 3.4 |
| ch4 collapse | 31→31 | 18 | 67 | 40 | 0 [] | 0 [] | 54 / 0.72 | 3 / [2.46, 9.43, 2.21] | 3.7 |
| ch5 c5_signal | 30→31 | 17 | 59 | 32 | 1 [1103] | 0 [] | 44 / 0.96 | 2 / [5.01, 2.77] | 3.2 |
| Raid wave 3, tier low | 30→31 | 18 | 58 | 17.3 | 1 [450] | 2.69 [450, 712, 717] | 42 / 0.61 | 2 / [2.78, 6.91] | 4.5 |
| Raid wave 3, tier high | 30→31 | 18 | 61 | 17.3 | 1 [451] | 2.69 [451, 713, 718] | 50 / 0.75 | 1 / [2.41] | 4.5 |

Notes:
- **Programs** = WebGL programs compiled at load → at the end of the run. **Textures / geometries** = `renderer.info.memory` at the end.
- **GPU tex MB** = `texStorage2D` bytes uploaded from page start to the end of loading. It is per page, so it is per chapter here.
- **Links / tex in play** = what happened after the loading screen, with the tick index. For the cold open, 1 link is at tick 415 (the first rifle aim). The other 9 links and the 9.3 MB at ticks 2624/2625 are the chapter hand-over behind the loading screen. The ch1 and ch2 runs (first probe version) did not record tick indices.
- Every moment stays **inside the draw-call budget** (max 65 of 120) and the **triangle budget**, but ch4 collapse peaks at **222k of 250k** and high tier pushes the raid to 199k.
- Measured `renderer.info.programs`: 28–31. Live textures: 13–20. Geometries: 53–67.


### 3.4 What the CPU time is spent on [M]
Method: the same scenario was re-run with drawing switched off (`cpu.cjs --norender`, `G.loop.render = false`). The difference between the two runs is the cost of `renderer.render`: three.js scene traversal, culling, sorting, uniform uploads and WebGL API calls in the renderer process.

| Moment | Full frame mean / p50 | Update only (no render) mean / p50 | → Render submission | GC garbage per game-s: full / update only |
|---|---|---|---|---|
| Raid wave 3 (`r_wave3b` vs `r_wave3_norender`) | 1.15 / 1.06 ms | 0.68 / 0.58 ms | ≈ 0.47 ms (≈ 41 %) | 3.8 / 2.7 MB |
| ch3 wolf night | 1.31 / 1.16 ms | 0.66 / 0.61 ms | ≈ 0.65 ms (≈ 50 %) | 3.6 / 2.5 MB |

Readings:
- Game logic (all actors, combat, director, UI polling, audio) and three.js render submission cost **about the same**, each 0.5–0.7 ms on this core.
- **About 70 % of the per-frame garbage comes from game update code**, not from three.js.
- The spawn spikes (§3.2) appear in the no-render run too (26.6 ms at tick 50, 16.4 ms at 1355). They are JavaScript work (cloning and setting up actors), not GPU upload.
- A V8 CPU profile (`perf/runs/r_wave3.cpuprofile`, `perf/profsum.cjs`) was not usable for a function-level split. In software GL, 96 % of samples land in WebGL calls that are blocked waiting on the GPU process, and the sampler itself inflated thread time during those waits. I therefore used the on/off comparison above.

### 3.5 GPU side: drivers I could measure, and an estimate [M + J]
**Overdraw** [M]. Command: `node perf/od.cjs --ch <n> --beat <id> --sim <s>`. One frame at medium resolution (1477×682). Every material writes 1/32 additively; depth test, depth writes, draw order and `discard`s are unchanged. The "blended" pass is the same with opaque colour writes off.

| Moment | Shaded layers / pixel (mean) | Pixels ≥ 3 layers | Pixels ≥ 5 layers | Max | Blended layers (mean) | Blended ≥ 3 |
|---|---|---|---|---|---|---|
| ch2 storm (visibility 12 m, sheet on) | **2.05** | 4.5 % | 0.2 % | 12 | **1.02** (the storm sheet: one full-screen layer) | 0.1 % |
| Raid wave 3 (fight) | 1.71 | 7.7 % | 0.3 % | 10 | 0.06 | 0 % |
| ch3 wolf night (fires, glows, eyes) | 2.00 | 22.9 % | 1.7 % | 16 | 0.17 | 0.5 % |

Overdraw is **low and within the "≤ 2 blended full-screen layers" budget**, even in the storm. The rendering rules in ARCHITECTURE.md work as intended: the sky is drawn after opaque geometry, weather is one sheet plus thin streaks, and there are no `discard`s in opaque materials. This number counts fragments that pass the depth test in submission order. Tile-based GPUs with hidden-surface removal (Apple, PowerVR, and Arm FPK) will shade fewer opaque fragments than this [S: Arm guide].

**Vertex load** [M]:
- Triangles on screen: 74k–222k. ch4 collapse reaches **222k**, close to the 250k budget, at 40–53 draw calls.
- Humanoids carry 20–32k vertices each because of split normals (§7.5). They are skinned on the GPU every frame.

**Estimate** [J, low confidence].
- Per frame the GPU shades about 1.0 MP × about 2 layers, i.e. about 2 M fragments of a Lambert + 4-light + fog shader (plus the custom terrain shader), and transforms about 150–250k vertices, a large share of them skinned. Bandwidth: one colour + depth target at 1477×682, no post-processing.
- 2021-or-newer mid-range phones (Adreno 6xx / Mali-G57-G68 class, Apple A13+) should hold 60 fps at medium.
- 2018–2020 low-end Android (Mali-G52 / Adreno 5xx class) is likely in the 30–45 fps range at the heavy moments; there the skinned vertex count and the fragment ALU matter more than overdraw.
- This is exactly what P5 (telemetry) and P6 (weld) should confirm or refute. I cannot measure it here.

---

## 4. Hitches: shader compiles, texture uploads, GC, audio decode

### 4.1 Shader programs [M]
- **At load**: each chapter compiles 28–31 WebGL programs at load (`linkProgram` count during `director.startChapter`). They are behind the loading screen via `compileAsync`.
- **During play**, recorded per tick:
  - **Raid wave 3**: 1 new program at the **first sword hit** (tick ≈ 450–454 in all four raid runs; an unnamed `ShaderMaterial`).
  - **Duel**: 2 new programs at its first hit (tick 950).
  - **ch5**: 1 new program when the **beacon** is lit (tick 1103).
  - **ch3** (wolf night): 1.
  - **Cold open**: see §4.6.
- **Cost** [S + J]. In SwiftShader a link costs about 1 ms, which tells us nothing about phones. On phone drivers, compile/link of a three.js material is known to block. KHR_parallel_shader_compile exists because status queries are "potentially blocking". Without that extension, `compileAsync` reports every program ready at once [S: KHR spec; three PR #19752]. MDN lists the extension as not Baseline, i.e. it is missing in some major browsers. My expectation [J]: a visible stall of tens of ms, possibly more, exactly on the first sword hit and the beacon. On browsers without the extension, the load-time warm-up may also leave some compile work for the first frames after the fade-in.

### 4.2 Texture uploads during play [M]
three uploads a texture on its first draw. Uploads seen after the loading screen:

| Moment | MB uploaded during play | When |
|---|---|---|
| ch1 ridge → calm | 10.7 | |
| Raid duel | 9.3 | at the duel start (tick 56–57); that tick cost 13.3 ms CPU on the Xeon |
| Raid wave 3 | 2.7 | ticks ≈ 712–720 |
| ch2 storm | 2.7 | |
| ch3 | 1.3 | |
| ch4 / ch5 | 0 | |

Each 1024² RGBA texture is about 5.3 MB with mips. On a phone the copy plus mip generation takes several ms per texture [J]. P3 (pre-warm) or P7 (compressed textures) removes this.

### 4.3 Garbage collection and allocation [M]
From the CDP trace of each run (thread CPU of `MinorGC` / `MajorGC` events):

| Measure | Value |
|---|---|
| Garbage freed per game-second | **2.3–4.5 MB** (45–75 KB per frame at 60 fps) |
| Minor GCs | 44–106 per 25–30 s; p95 CPU 0.5–1.7 ms |
| Major GCs | 2–3 per 25–30 s; **2–16 ms CPU each** (max 15.8 ms in raid wave 3, 9.4 ms in ch4) |

Scaled ×4–6, a major GC is 10–95 ms on a phone: one or two visible hitches per half minute if it falls inside a frame [J]. V8 tries to schedule this work in idle time, but a game that renders every frame has little idle time.

**Top allocating call sites** [M]. Commands: `node perf/cpu.cjs --ch 7 --beat r_wadi --wave 3 --sec 15 --heapprof …` and the same for `c2_storm`, then `node perf/heapsum.cjs`. The sampling heap profiler includes objects already collected by minor and major GC (CDP `includeObjectsCollectedBy*`). Estimated totals: **87 KB per frame in raid wave 3, 61 KB in the storm**. They agree with the GC-freed bytes of the same runs: 81.5 MB in 15.9 game-s and 58.8 MB in 15.7 game-s. The profiler run itself may add some allocation, so the earlier runs' 45–65 KB is the better steady-state figure.

| Share (raid / storm) | Site (source file → function) |
|---|---|
| 16.8 % / 6.4 % | `actors/camera.js` `lateUpdate` (follow rig, blocker tests) |
| ≈ 20 % / ≈ 15 % | `actors/humanoid.js` `update` + `footIK` (incl. three `AnimationMixer` evaluate / slerp / accumulate) |
| ≈ 12 % / ≈ 11 % | three uniform upload (`setValueV3f / M4 / M3`, `copyArray`) during `renderer.render` |
| 3.7 % / 3.1 % | `world/decals.js` `updateBlobs` |
| 0 % / 3.5 % | `world/decals.js` `refresh` |
| 5.2 % / 6.2 % | `world/terrain.js` `heightAt` + `normalAt` |
| 1.7 % / **6.4 %** | `world/weather.js` `updateRibbons` (storm) |
| 4.5 % (storm only) | `chapters/ch2.js` `fuhaidPath` |
| 1.9 % (raid) | `actors/camera.js` `lineCost` |

Several of these functions contain no `new`, `[]` or `{}` in their hot path (`heightAt`, `lineCost`). The likely cause is V8 boxing floating-point values (HeapNumbers) stored into generic object fields [J]. This is fixable by keeping hot numeric state in typed arrays or consistently-double fields. The ARCHITECTURE "zero allocations per frame" rule is therefore broken mostly by **implicit** allocation, which code review does not catch. An allocation check in CI (this probe) would.

### 4.4 Audio decode [M]
Source: `perf/heap.cjs` (whole story, hooked `decodeAudioData`).

- 34 files were decoded.
- Wall time from call to callback: **127–433 ms per 40 s music track** and 51–82 ms per sfx.
- In Chromium the decode runs off the main thread, so no frame was blocked here.
- `audio.js` starts **every** loaded file's decode at once at the first tap (`unlock → decodeAll`). At that moment that is common + coldopen + the ch1 prefetch: about 25 files including 3 music tracks. It repeats on every `level:loaded`.
- On a phone this is a burst of background CPU (and up to about 40 MB of new PCM) exactly when the story starts [J].
- iOS Safari decode speed was not measured.

### 4.5 WebGL context loss / restore [M]
Command: `node perf/od.cjs --ch 2 --beat c2_storm --sim 25 --ctxloss`. The test runs on the dev harness with the RAF loop: `WEBGL_lose_context.loseContext()`, wait 1.5 s, `restoreContext()`, wait 6 s.

Result:
- `gl:lost` and `gl:restored` were both emitted.
- The loop stopped while the context was lost (1 frame after the loss) and restarted afterwards: 32 frames were drawn in 6 s (SwiftShader speed).
- three re-created its programs (32) and drew 26 calls per frame. No console errors.
- So the **technical restore path works in Chromium**.
- What is missing is the player-facing part (§7.7): no message, audio continues, and the restore re-compiles every program and re-uploads every texture in one go. That will be a multi-second freeze on a phone [J].
- iOS Safari was not tested; no device was available.

### 4.6 Cold open, full run (80 game-seconds incl. the rifle moments) [M]
Command: `node perf/cpu.cjs --ch 6 --sec 80`. The run covers 4,799 ticks: the walk, the 6 rifle aims (`pace c0_aim0…5` at ticks 415–561), both shots (ticks 1140, 1500), the stop (2064), the hand-over to ch1 (2623–2625, behind the loading screen) and the start of ch1 (scream, chase).

- **CPU** (stall ticks excluded): p50 1.05, p95 1.79, p99 2.49, max 5.7 ms. Draw calls 37 (max 61); triangles 101k (max 135k).
- **First rifle aim** (tick 415): **1 program link**, for the rifle's `tripo_material_…`. The rifle is not in the scene at warm-up. In SwiftShader that frame waited **207 ms** of wall time for the GPU process while using only 3.1 ms of main-thread CPU. On a phone this is the driver compiling the rifle shader at the first aim, the opening's first "danger" beat [J].
- **Chapter hand-over** (behind the loading screen): 9 links + 9.3 MB of textures. That is acceptable where it is, but ch1's first frame right after it cost 15.7 ms CPU.
- **GC**: 182 minor and 4 major collections (max 12.0 ms CPU); 223 MB freed in 75 game-s (3.0 MB/s).

---

## 5. Memory over a long run (heap, audio PCM, GPU textures) and iOS risk

### 5.1 Whole story in one session [M]
Command: `node perf/heap.cjs perf/runs/heap.json`. The autoplay bot (`bot.runAll`, fastText) played the cold open, ch1, ch2, ch3, raid, ch4 and ch5 to the end. That is 25,169 fixed ticks, 7 game-minutes with warps, ending at mode `end` with 0 errors. Audio was unlocked so files decode as in the game. A forced GC (CDP `HeapProfiler.collectGarbage` ×2) ran before each heap reading at a chapter change.

| Point in the story | JS heap after GC | Decoded audio PCM (float32) | GPU texture bytes uploaded (cumulative) | GPU buffer bytes (bufferData) | Live textures / geometries / programs |
|---|---|---|---|---|---|
| ch2 start (after cold open + ch1) | 43.0 MB | **66.3 MB** (26 buffers) | 38.7 MB | 6.6 MB | 13 / 56 / 20 |
| Raid duel | 48.9 MB | **94.7 MB** (33) | 50.7 MB | 11.5 MB | 32 / 88 / 24 |
| End of ch5 | 50.0 MB | **108.1 MB** (34) | 50.7 MB | 11.8 MB | 34 / 88 / 29 |

Readings:
- **JS heap**: grows only about 7 MB over the whole story. That is retained assets, not a leak signature.
- **Decoded audio is the largest memory item in the game**, and it only grows. The 7 music tracks are 13.5 MB each at the 44.1 kHz context rate of this run, 94.5 MB together. On a 48 kHz phone context the total becomes about 118 MB [M × 48/44.1].
- **Encoded copies**: `assets.js` keeps the encoded MP3s too (+4.9 MB).
- **Decode times** [M, Chromium, off the main thread, measured from call to callback]: 127–433 ms per 40 s music file, 51–82 ms per sfx. iOS Safari decode speed was not measured.
- **GPU textures** reach 50.7 MB by the raid and are never released. The per-chapter figure at load is 17–40 MB (§3.3). This is below the 64 MB budget in ARCHITECTURE §11 for the current 20 models. Any asset growth (phase 3 adds sand textures, plants, rocks, clouds and a well) will cross it unless textures are compressed or released per chapter.

### 5.2 What this means on iOS [S + J]
- Apple publishes no per-tab WebGL memory figure. WebKit bug reports describe WebGL pages being killed by jetsam and auto-reloaded. A WebKit engineer is reported to have mentioned a soft limit of about 1.5 GB for the WebContent process. Developer reports put practical limits as low as about 500 MB on older or 3–4 GB iPhones. WebKit charges a tab's GPU-process memory to the tab [S: WebKit bugs 253172, 291677; Unity forum; Unity memory manual]. I could not read the WebKit pages directly; the figures come from search summaries.
- My estimate of what this game alone holds at the end of the story [J], before the browser's own baseline:

| Item | Size |
|---|---|
| JS heap | ≈ 50 MB |
| Audio PCM (48 kHz) | ≈ 118 MB |
| Encoded audio | ≈ 5 MB |
| GPU textures | ≥ 51 MB |
| GPU vertex/index buffers | ≈ 12 MB |
| Drawing buffers | ≈ 10–15 MB |
| **Total** | **≈ 250 MB** |

- Removing the PCM growth (P2) is the single biggest and cheapest memory reduction: about −90 to −100 MB.
- The symptom on an iPhone would be a **silent reload in the middle of a chapter**. The save restarts the player at the last checkpoint, so it looks like a crash. There is no telemetry today to know whether this already happens.

---

## 6. Dynamic resolution and quality tiers

**Code** (`core/quality.js`):
- Pixel ratio = `min(devicePixelRatio, CAP[tier], sqrt(MAXPX[tier] / (cssW·cssH))) × scale`.
- `CAP` is low 1.25 / medium 1.75 / high 2. `MAXPX` is 0.9 / 1.6 / 3.2 MP.
- `scale` moves between 0.6 and 1.0 in 0.1 steps, based on 1-second medians of the RAF interval:
  - It steps **down** after 2 consecutive seconds with median > 1.3 × target (21.7 ms at 60 Hz).
  - It steps **up** after 5 good seconds (median < 18.7 ms).
  - Back-off for a level that proved too heavy: 30 s, doubling up to 240 s.
- `G.lod` scales LOD distances by tier (0.5 / 0.7 / 1). Particle counts are tier-scaled (`weather.js`).
- The tier itself never changes at runtime. Only `scale` does.

**Measured internal resolution** [M] (canvas size reported by the page):

| Emulated device | Tier | Canvas | Megapixels |
|---|---|---|---|
| 844×390 @ DPR 2 | medium | 1477×682 | 1.01 |
| 844×390 @ DPR 3 | medium | 1477×682 (identical to DPR 2) | 1.01 |
| 844×390 @ DPR 2 | high | 1688×780 | 1.32 |
| 844×390 @ DPR 2 | low (computed: 1.25 × 844×390) | 1055×488 | 0.51 |

So DPR 3 and DPR 2 phones render the same pixels on medium (the 1.75 cap binds), about 34 % of a 2532×1170 native iPhone panel. This is a sensible fill-rate choice [J].

**Measured controller behaviour** [M, emulation]: **In-browser attempt failed** (`perf/frames.cjs --mode raf --dyn`). SwiftShader frames took about 300 ms, and `loop.js:59` treats any interval over 250 ms as 16.7 ms ("tab was hidden"). So the controller never reacted: scale stayed 1.0 for 40 s. This is correct behaviour for a hidden tab. Side effect: real hitches over 250 ms are invisible to the controller.

**Deterministic simulation instead** (`node perf/sim/dynsim.mjs`). It runs `core/quality.js` copied verbatim, a 915×412 @ DPR 2.625 Android phone on `medium`, and a frame-time model. It is not a browser and it ignores vsync quantisation.

| Frame-time model | What the controller does |
|---|---|
| Fill-bound (28 ms at full resolution, ∝ pixels) | Drops to scale 0.8 within **4 s** (frames ≈ 18 ms). It retries 0.9 after 30 s and again after 60 s (back-off); each retry gives about 2 s of 22.7 ms frames before stepping back. **Works as intended.** |
| CPU- or vertex-bound (26 ms flat) | Drops to the **0.6 floor within 8 s** and stays: canvas about 961×433 with no speed gain. **Blur for nothing.** |
| Borderline (20 ms at full resolution) | No reaction (20 < 21.7 ms threshold). On a real 60 Hz display, vsync would turn 20 ms into 33 ms intervals and trigger the step-down. |

[J] Two weaknesses:
1. The controller only knows "slow". It cannot tell fill-bound from vertex- or CPU-bound, so on a skinning-heavy or CPU-heavy phone it will blur the image without helping.
2. There is no lever below the floor: no 30 fps mode, no particle or LOD change, no half-rate animation for NPCs closer than 40 m. Tier detection also ignores the GPU and real performance (§7 item 10).

---

## 7. Structural risks found in the code (render / world / core)

This section is a code read of `core/`, `world/`, `actors/`, `audio/` and `systems/`. File and line numbers refer to `/home/user/lw/study_perf/game/src`. Ordered by risk to a phone player.

1. **Audio stays decoded forever** [code + M]. `audio/audio.js:116-128`: `decode()` stores every decoded `AudioBuffer` in the `buffers` Map and never deletes one. `decodeAll()` is called on unlock (`:336`), on every `level:loaded` (`:390`) and **every 128 frames** (`:371`), so every music file that was ever downloaded gets decoded. `core/assets.js` also keeps the encoded `ArrayBuffer` (`audio` Map; `audio.js` decodes a `slice(0)` copy). Each 40 s stereo track becomes about 14.7 MB of float32 PCM at 48 kHz. The Web Audio spec itself says that AudioBuffers are "memory-resident" and that for "longer sounds, such as music soundtracks, streaming should be used" [S: Web Audio spec]. Measured totals are in §5.
2. **No frame cap and no "battery" mode** [code + S]. `core/loop.js:57-63`: one `tick` and one `render` per `requestAnimationFrame` callback. Chrome and Firefox run RAF at the display's refresh rate (90/120 Hz Android phones); Safari defaults to about 60 Hz behind the "Prefer page rendering updates near 60fps" flag [S: WebKit bug 173434; MacRumors]. `quality.js` treats 60 fps as the target (`target = max(refresh, 16.7)`) but never skips frames. A 120 Hz Android phone therefore renders this story game at up to 120 fps, about twice the GPU, CPU and battery cost for no gameplay benefit, and heats up sooner [J].
3. **The cold open is not the group the title screen prefetches** [code + M]. `main.js:79`: `titleScene` prefetches `common` then **`ch1`**. The first chapter played is the cold open (`chapters/index.js`: `FIRST_CHAPTER = 6`, assets group `coldopen`). Measured cost is in §2.3.
4. **First-use work during play** [code + M]. `director.js:349` warms up with one tick plus `renderer.compileAsync(scene, camera)`. three r170 `compile()` prepares every material in the scene graph (visible or not) [S: three r170 source]. But anything **added later** costs its program link and texture upload on its first frame: actors spawned by a beat script (`kit.cast/camel` → `npcs.spawn` → `SkeletonUtils.clone` + `AnimationMixer` + per-clip upper/lower `AnimationClip`s, `actors/humanoid.js:132-141`), FX and props. Textures upload only on first draw. Measured cases are in §4.
5. **Humanoid meshes carry about 1.8× the vertices they need** [M]. Vertices per triangle: humanoids 1.43–1.99, props and quadrupeds 0.69–0.92. The cause is split normals. dhari has 32,366 vertices, but only 17,960 unique (position, uv) pairs and 11,303 unique positions (`perf/weld.mjs`, which uses the project's own gltf-transform and meshopt decoder). Every one of those vertices is skinned in the vertex shader every frame. Up to 6–10 humanoids are on screen in camp, raid and ch5 scenes.
6. **Texture memory is uncompressed and never released** [code + M]. GLB textures are WebP (`EXT_texture_webp`). The GPU stores them as RGBA8 plus mipmaps: a 1024² texture is about 5.3 MB, a 512² about 1.3 MB. `assets.js` never disposes anything (by contract). All 20 models together hold 50.7 MB of texture if all are resident; per-chapter figures are in §5. KTX2/Basis would store the same textures at roughly one-fifth of the GPU memory and upload faster [S: Khronos KTX guide].
7. **WebGL context loss is half handled** [code + M]. `core/game.js:102-103` calls `preventDefault()`, stops the loop, commits the save and emits `gl:lost` / `gl:restored`. **No module listens to either event**: there is no "restoring…" message, audio keeps playing, and time is not paused. three r170 re-creates its GL state on restore and re-uploads lazily (`onContextRestore → initGLContext`) [S: three r170 source]. My restore test is in §4.
8. **Allocation in the frame loop** [M]. `ARCHITECTURE.md` requires "zero allocations per frame". Measured: 2.7–4.0 MB/s is freed by the GC, about 45–65 KB per frame at 60 fps (§4.3). Top allocators are in §4.3.
9. **Dynamic resolution can only fix fill rate** [code]. `quality.js` changes only `renderer.setPixelRatio` (scale 0.6–1.0 × the tier cap). It cannot tell a CPU-bound or vertex-bound frame from a fill-bound one. On a phone that is slow because of skinning or the main thread, it lowers resolution to the 0.6 floor (blurrier picture, no gain) and stays there with growing back-off (§6) [J].
10. **Tier detection is coarse** [code]. iOS always gets `medium`: Safari exposes no `navigator.deviceMemory`, so a 2–3 GB iPhone 8/X and a 2025 Pro get the same tier. Android gets `low` only when `deviceMemory ≤ 3`. No GPU name (`WEBGL_debug_renderer_info`) and no load-time micro-benchmark is used.
11. **Points that are fine** [code]:
    - No shadow maps.
    - Antialias is off on mobile user agents (`game.js:72`).
    - `preserveDrawingBuffer` is false outside tests.
    - The light set is fixed, so there are no recompiles from light changes.
    - One render pass, no post-processing.
    - Terrain is 161² near + 49² far, about 51k + 4.6k triangles, built once per level.
    - Opaque materials have **no `discard`**. All `discard`s are in blended, depth-write-off materials (weather, decals, juice, stars, plume), so early-Z / Forward Pixel Kill / HSR stay effective for the opaque pass. Blending disables those optimisations only for its own fragments [S: Arm best practices; Arm forum].
    - The sky dome is drawn after opaque geometry (renderOrder 20, depthWrite off), so its hidden fragments are depth-rejected.
    - No `backdrop-filter` in the UI CSS (a blur over a WebGL canvas would be costly).
    - Measured HUD/DOM layout + paint + commit is about 2.5 ms per second of play (r_duel trace), which is negligible.
12. **Smaller items** [code]:
    - The blob-shadow and footprint `InstancedMesh`es re-upload their whole instance buffer every frame without `DynamicDrawUsage` (`world/decals.js:266-270`). This is small at 32 blobs.
    - Two pooled `PointLight`s are always evaluated in every Lambert fragment, even at intensity 0. This is the price of "never recompile", and acceptable.
    - `quality.median()` allocates once per second. Negligible.

---

## 8. Recommendations (ranked)

Classes:
- **apply_directly**: small, safe, fits the current architecture.
- **needs_adaptation**: right idea, needs design work for this game.
- **needs_experiment**: decide with a measurement first.
- **not_suitable**: tempting, but wrong for this game now.

Effort: S ≤ 1 day · M 2–4 days · L ≈ 1–2 weeks · XL more.

| # | What | Class | Impact | Effort | Why (evidence) | How to measure success |
|---|---|---|---|---|---|---|
| P1 | **Prefetch the group of the chapter that will actually be played.** On the title screen, prefetch `CHAPTERS[FIRST_CHAPTER-1].assets` (`coldopen`), or for a returning player the saved chapter's group, instead of the hard-coded `ch1`. Keep `ch1` as the second prefetch. | apply_directly | high | S | §2.3: 2.85 MB (27 %) of the bytes fetched before the first scene are ch1-only files. That is about 16 s of the 58.5 s Slow 4G wait and about 2.8 s on Fast 4G. | `perf/load.cjs --net slow4g`: tap → story start (expect about −15 s on Slow 4G) and ch1-only bytes before story start = 0. |
| P2 | **Stop holding all music as decoded PCM.** Stream music with an `<audio>` element per track (`MediaElementAudioSourceNode` into the existing music bus), or at minimum decode only the current and next track and `buffers.delete()` the rest. Do not make the chapter wait for its music file. Keep sfx as AudioBuffers. | needs_adaptation | high | M | §5: decoded PCM grows to the measured total in the whole-story run. The Web Audio spec says to stream music. Music is 4.4 MB of downloads that gate chapter start. | `perf/heap.cjs`: decoded PCM MB (target < 25 MB), tap → story start. Check the iOS ring-switch behaviour with the existing `<audio playsinline>` unlock. |
| P3 | **Pre-warm everything a beat will show, during the loading screen or a fade.** Pre-spawn and pool the actors that beat scripts `cast`/`spawn` (raiders per wave, the ch5 caravan, the duel leader) at level load, hidden. Render them once off-screen. Call `renderer.initTexture()` on every texture of the chapter group before fading in. | apply_directly | high | M | §3.2 / §4: 83 ms, 45 ms and 15 ms main-thread spikes from spawns; 2.7–10.7 MB texture uploads and 1–2 program links during play. | `perf/cpu.cjs`: max tick CPU < 8 ms on this Xeon, `texDuringMB` = 0, `linksDuringPlay` = 0 in every scenario. |
| P4 | **60 fps cap, plus a 30 fps mode.** Skip a RAF callback when less than about 15 ms has passed since the last drawn frame. Add an automatic 30 fps step (and a settings toggle) when `scale` sits at its floor for N seconds or the device is `low`. | apply_directly | medium | S | §7.2: no cap; Chrome on 90/120 Hz Android runs RAF at the display rate. Thermal and battery matter for a 25–30 min story session [J]. | On a 120 Hz Android phone: frames per second and battery drain over 20 min; GPU time per second via timer queries. |
| P5 | **On-device performance telemetry.** A tiny in-game beacon per chapter: p50/p95/p99 frame interval, long-frame count, tier, scale, canvas size, `WEBGL_debug_renderer_info` GPU string, `deviceMemory`, context-loss count, crash/reload marker. Send it to the existing Worker / Durable Object (or D1 when enabled). Where `EXT_disjoint_timer_query_webgl2` exists (many Android GPUs), add GPU frame time. | needs_adaptation | high | M | §3.5: phone GPU cost cannot be known from emulation. Real data decides P6–P10. | First week: per-GPU-family p95 frame time and the share of sessions under 30 fps. |
| P6 | **Weld humanoid meshes.** Recompute smooth normals, then `weld` in `tools/assets.mjs` (gltf-transform), and re-check the look. Expect about 32k → about 18k vertices per hero (−44 %) and smaller GLBs. | needs_experiment | medium | S–M | §7.5: 1.4–2.0 vertices per triangle on humanoids vs 0.7–0.9 on props; split normals measured. | Vertex counts per model, GLB bytes, side-by-side screenshots, GPU time on a device (P5). |
| P7 | **Compressed textures (KTX2 / Basis).** ETC1S for props and NPCs, UASTC for the hero's face texture if needed. Use `KTX2Loader` with the transcoder loaded lazily in the boot loading screen. Alternative with no new loader: cut the 1024² textures of camel, camelsit, tent and well to 512² (they cover few pixels on a 1477×682 canvas). | needs_experiment | medium | M | §5: 17–40 MB of RGBA8 texture per chapter, 50.7 MB if all resident, never released; first-visibility uploads cause 13 ms+ ticks (§4). Khronos: KTX2 uses about one-fifth of the GPU memory and uploads faster. | GPU texture MB per chapter (`perf/heap.cjs`), upload-tick CPU, visual diff. Remember the transcoder download (about 200–500 KB) [J]. |
| P8 | **Cut per-frame allocation** at the top allocators listed in §4.3. Target < 10 KB per frame. | needs_adaptation | medium | M | §4.3: about 45–85 KB per frame freed by GC (≈ 70 % from game update code); major GCs of 2–16 ms CPU on this Xeon (×4–6 on phones). | GC MB freed per game-second and major GCs per minute in `perf/cpu.cjs`. |
| P9 | **Context-loss UX.** Listen to `gl:lost`: pause time, duck audio, show «جاري استعادة الرسوم…». On `gl:restored`: resume. Add the WEBGL_lose_context round-trip from `perf/od.cjs --ctxloss` to the acceptance checks. | apply_directly | medium | S | §4.5 / §7.7: no listener today. iOS reclaims GPU memory from background tabs. | The test passes; on iPhone, background 10 min, return, and the game resumes. |
| P10 | **Make dynamic quality know what is slow.** Compare main-thread tick time with the frame interval: lower resolution only when GPU-bound; when CPU- or vertex-bound, reduce NPC animation rate, particle counts and LOD distances. Add a 1–2 s micro-benchmark during the first loading screen to pick the starting tier, plus GPU-string hints. | needs_experiment | medium | M | §6: the controller can only shrink resolution; `low` does not reduce raid triangles. | P5 telemetry: share of sessions stuck at scale 0.6; p95 frame time by tier. |
| P13 | **Production renderer settings for first-use stalls.** Set `renderer.debug.checkShaderErrors = __DEV__`. In production three would no longer issue the synchronous `LINK_STATUS` / info-log queries on a program's first use. Keep `compileAsync`, and check per browser whether `KHR_parallel_shader_compile` exists. | apply_directly | low–medium | S | §4.1: first-use links at the first sword hit, first rifle aim and beacon. three r170 `WebGLProgram.onFirstUse` checks link status only when `checkShaderErrors` is on [S: three source]. | Device test (P5 / remote debugging): long-frame count at the first aim and first hit before and after. |
| P11 | Split `story.ar.js` per chapter | not_suitable (now) | low | S | §2.1: only about 15 KiB brotli saved; boot JS is already within budget. | — |
| P12 | Switch to WebGPU / three `WebGPURenderer`, add post-processing or shadow maps | not_suitable | — | XL | The measured bottlenecks are download, memory and hitches, not API overhead. WebGPU on iOS Safari is recent; the move would add risk without fixing any measured problem [J]. | — |

---

## 9. What I could not do / limits

**Could not do or verify:**
- **No real phone.** All runtime numbers are emulation on a shared 4-core Xeon VM with SwiftShader. Specifically:
  - Phone **GPU** frame time, thermals, battery, and iOS Safari behaviour (memory kills, KHR_parallel_shader_compile support, decode speed, RAF rate) are **not measured**; §3.5 and §5.2 are judgement.
  - **Wall-clock** frame times were dominated by software rasterisation (about 0.1–2 s per frame), so they are not reported as phone numbers. CPU numbers are main-thread **thread time**, scaled ×4/×6 by the DevTools model. This was not calibrated, because Chrome 134's calibration UI is not available headless. ×4 on this Xeon is probably pessimistic for a mid-tier phone.
  - The GPU process's own CPU cost (command decoding) is not in the per-tick numbers. On a phone it runs on another core [J].
- **The machine was shared.** Other study agents' Chromium processes pushed the load average to 15–17. Thread time and network emulation are robust to that; wall-clock load marks (first frame, title, story start) are not, and level build plus `compileAsync` in SwiftShader inflate "tap → story start" by several seconds. I separated network time from it using resource timing (§2.3).
- **Delivery stack.** The live site answers 401 to anonymous requests, so I could not check its compression, cache headers or HTTP version. My load tests use a local HTTP/1.1 server with brotli for text and DevTools throttling presets.
- **Some sources were unreachable.** WebFetch could not reach `bugs.webkit.org`, `developer.mozilla.org` or `www.khronos.org`. Those citations come from search results and are marked in the Sources list.
- **Instrumentation side effects.** The first CPU-profile run (r_wave3 with the V8 sampler) inflated thread time during GPU waits, so it was re-run without the profiler (`r_wave3b`). The first heap-sampling run recorded only live objects; it was re-run with collected objects included (`alloc_*`).
- **Driver coverage.** The driver plays like a "player" with the beat bots' hands (fencer style in fights). A masher or an explorer may hit other paths, such as more raiders alive at once.

---

## Sources
Primary sources and specifications. Where my fetch tool reached the page, I quote what I read. Hosts marked "not reachable" were blocked from this environment and are cited from search results.

1. Chrome DevTools network-throttling presets (Slow 4G = 1.6 Mbps × 0.9 down, 562.5 ms RTT; Fast 4G = 9 Mbps × 0.9 down, 165 ms RTT). Source code read: https://github.com/ChromeDevTools/devtools-frontend/blob/main/front_end/core/sdk/NetworkManager.ts
2. Chrome DevTools throttling docs, and "More accurate DevTools performance debugging using real-world data". Calibrated "mid-tier mobile" preset was 3.7× on Chrome's example machine; "at 4x … suspended approximately 75% of the time"; CPU throttling does not touch the GPU process. https://developer.chrome.com/docs/devtools/settings/throttling · https://developer.chrome.com/blog/devtools-grounded-real-world
3. CDP `Emulation.setCPUThrottlingRate`, `Tracing`, `HeapProfiler.startSampling`: https://chromedevtools.github.io/devtools-protocol/
4. Web Audio API specification: AudioBuffer is "a memory-resident audio asset"; each sample is a 32-bit float; "for longer sounds, such as music soundtracks, streaming should be used"; `decodeAudioData` resamples to the context rate. Read at https://github.com/WebAudio/web-audio-api/blob/main/index.bs (published at https://webaudio.github.io/web-audio-api/)
5. three.js r170 source: `WebGLRenderer.compile` / `compileAsync` (prepares all scene materials; resolves after programs report ready) and `onContextRestore → initGLContext`. Read locally in `game/node_modules/three/src/renderers/WebGLRenderer.js`; upstream https://github.com/mrdoob/three.js/blob/r170/src/renderers/WebGLRenderer.js
6. three.js PR #19752 (compileAsync; without KHR_parallel_shader_compile every program reports ready at once): https://github.com/mrdoob/three.js/pull/19752
7. KHR_parallel_shader_compile (compile/link status otherwise "potentially blocking"): https://github.com/KhronosGroup/WebGL/blob/main/extensions/KHR_parallel_shader_compile/extension.xml · MDN, not Baseline (not reachable here): https://developer.mozilla.org/docs/Web/API/KHR_parallel_shader_compile
8. Khronos KTX artist guide (Basis/KTX2 means less GPU memory and faster upload than PNG/JPEG/WebP; examples: 82 % GPU memory saved; 96 MB → 21 MB): https://github.com/KhronosGroup/3D-Formats-Guidelines/blob/main/KTXArtistGuide.md
9. Arm GPU Best Practices developer guide and posts (early-ZS/FPK disabled by discard and blending; draw transparent back-to-front with depth test on, depth write off): https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/new-developer-guide-arm-mali-application-developer-best-practices · https://community.arm.com/support-forums/f/mobile-graphics-and-gaming-forum/51302/if-early-z-is-disabled-fpk-is-also-disabled · https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/hidden-surface-graphics-removal-methods-in-mali-gpus
10. Safari 60 fps default for RAF ("Prefer Page Rendering Updates near 60fps"); Chrome and Firefox uncapped: WebKit bug 173434 (not reachable here, from search): https://bugs.webkit.org/show_bug.cgi?id=173434 · https://www.macrumors.com/how-to/enable-smoother-120hz-browsing-in-safari/
11. iOS WebContent memory and jetsam reports for WebGL pages (no official figure; a WebKit engineer's comment of about 1.5 GB soft limit; community reports of about 500 MB practical limits on older iPhones). From search, not directly verified: https://bugs.webkit.org/show_bug.cgi?id=253172 · https://bugs.webkit.org/show_bug.cgi?id=291677 · https://discussions.unity.com/t/webgl-builds-crash-issue-on-ios-browsers-unity3d/692261 · https://docs.unity3d.com/2023.2/Documentation/Manual/webgl-memory.html
12. EXT_disjoint_timer_query_webgl2 (GPU timing): https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/
13. gltf-transform `weld` / `normals`: https://gltf-transform.dev/modules/functions/functions/weld · meshoptimizer: https://github.com/zeux/meshoptimizer
14. Cloudflare content compression (brotli/gzip for text types): https://developers.cloudflare.com/speed/optimization/content/compression/
15. Khronos WebGL wiki "Handling Context Lost" (not reachable here): https://www.khronos.org/webgl/wiki/HandlingContextLost

Project files (local, read-only): `docs/ARCHITECTURE.md` §1 rendering rules and §11 budgets; `docs/STATE.md`; `game/src/core/{game,loop,quality,assets,stage,lod}.js`; `game/src/audio/audio.js`; `game/src/systems/director.js`; `game/src/world/*`; `game/src/actors/humanoid.js`; `app/public/assets/manifest.json`.
