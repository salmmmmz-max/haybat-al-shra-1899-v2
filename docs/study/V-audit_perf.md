# V-audit_perf — adversarial verification of A1-current-performance.md

Reviewer role: adversarial verifier. Date: 2026-11-21. Report under review: `study/A1-current-performance.md`.

Tags used below:
- **[M]** measured by me, with the command and the numbers.
- **[S]** read by me in a primary source, with the link.
- **[J]** my engineering judgement.

All runtime numbers are **emulation**: headless Chromium (Playwright chromium-headless-shell) with SwiftShader software GL, on the same 4-core Xeon 2.1 GHz VM. No phone was used.

## 0. Verdict

**The measurements in A1 hold up.** I re-ran every important measurement in my own copy, on a much less loaded machine (load average 0–6 instead of 15–17). Every one reproduced:

| Measurement | Theirs → mine |
|---|---|
| Boot JS | 273.5 → 273.6 KiB brotli |
| Fast 4G title / tap → story | 4.34 / 10.9 s → 4.32 / 10.4 s |
| Slow 4G title / tap → story | 6.69 / 58.5 s → 6.41 / 60.4 s |
| ch1-only prefetch bytes | 2,854 KB → 2,854 KB (identical) |
| PCM at the end of the story | 108.1 → 108.1 MB |
| GPU texture bytes | 50.7 → 50.7 MB |
| Weld vertex counts | identical to the vertex |
| Storm overdraw | 2.05 → 2.06 |
| Context-loss round trip | same events, frame and draw counts |
| Spikes, links, uploads | same ticks |

The code claims are also correct. I read the code at each cited place: the prefetch bug, the audio retention, no frame cap, no `gl:lost` listener, and the tier rules.

**Some interpretations and four recommendations need correction before the synthesis uses them:**

1. **P13 does not do what it claims.** In three r170, the first use of a program always builds `WebGLUniforms` and reads attribute locations. Those calls wait for the link to finish, whatever `checkShaderErrors` is set to. So turning that flag off removes some log queries but **not the first-use stall**. The fix for those stalls is P3.
2. **P4 as written makes 90 Hz and 144 Hz phones worse.** "Skip RAF callbacks under ~15 ms" gives **45 fps on 90 Hz** and **48 fps on 144 Hz** (my simulation). Today those phones get 90 or 144. The cap must use whole-number divisors of the refresh rate.
3. **The ×4 / ×6 phone multipliers are not calibrated, and I could calibrate them.** DevTools calibrates against Lighthouse BenchmarkIndex, with Pixel 5 = 1000 (mid-tier) and Moto G4 Power 2022 = 264 (low-tier). This Xeon scores **≈ 2,200**. So mid-tier is about **×2.2**, not ×4, and low-tier is about **×7.5**, not ×6. The conclusions move:
   - Mid-tier phones have even more main-thread headroom: p95 ≈ 3–5 ms.
   - **Low-end phones are tighter than A1 says**: p95 ≈ 11–18 ms. A 30 fps mode is needed there, not optional.
4. **P5's GPU-timing plan does not work on the target browsers.** MDN compat data lists `EXT_disjoint_timer_query_webgl2` as **unsupported in Chrome Android and in Safari**. WebKit always returns **"Apple GPU"** as the renderer string. So GPU timing and GPU-family telemetry are not available on phones, and iPhones cannot be told apart by GPU string.
5. **Smaller corrections:**
   - KHR_parallel_shader_compile **is** available on Chrome Android and iOS Safari 14.1+. Only Firefox lacks it, so A1's "missing in some major browsers" worry does not apply to our phones.
   - Spike sizes depend on machine load: ch5 **62–83 ms**, not 83; raid wave start **23–27 ms** on clean runs, not 26–45.
   - Smooth-normal welding cuts vertices by 41–45 %, as A1 says, but GLB bytes by only **21–29 %**, not about 40 %. I measured this in scratch.
   - Context-loss UX is less broken than stated. The loop stops, so game time freezes, and `visibilitychange` already pauses the game and suspends audio when the tab is hidden. P9's impact is **low**.
   - The "≈ 40 s floor" on Slow 4G is not a floor. The player gets control 46–52 s after the story starts, so the cold-open group can be split.
   - P2's "< 25 MB PCM" target cannot be reached by decoding only the current and next track. That is ≈ 43 MiB at 48 kHz.
   - The memory estimate leaves out retained ImageBitmap texture sources, up to ≈ 38 MiB [J, code].

**Overall:**
- The measured core of A1 is **reliable**. P1, P2, P3, P6 and P7 point in the right direction. P1 and P3 are correctly rated high-value.
- P4 and P13 must be corrected before anyone implements them. P5 and P10 need their device-identification plan changed.
- A1's priority order still stands, except that P9 and P13 should move down.

---

## 1. What I did

- **Workspace.** I created my own copy with `bash game/tools/mkws.sh verify_audit_perf` (`/home/user/lw/verify_audit_perf`). I copied A1's dev-harness probe file `harness/zz_perfprobe.js` (it only exposes `THREE`). I built a private harness with `node tools/build.mjs --harness --tag vap` and a production build with `node tools/build.mjs`, both inside my copy.
- **Probes.** I copied A1's probes (`cpu.cjs`, `load.cjs`, `heap.cjs`, `od.cjs`, `weld.mjs`, `loadsum.py`, `sim/`) to `study/vap/` and changed only the paths to point at my copy. Batch script: `study/vap/batch.sh`. Raw outputs: `study/vap/runs/`.
- **My own new probes:**
  - `study/vap/capsim.mjs`: P4 cap simulation.
  - `study/vap/bench.cjs` + `bench_fn.js`: the DevTools calibration benchmark.
  - `study/vap/texsum.mjs`: texture memory and vertex ratios of all GLBs.
  - `study/vap/weldexp2.mjs` + `glbparts.py`: weld experiment and GLB byte breakdown, written only to scratch.
- **Sources.** I read the primary sources from GitHub raw: Web Audio spec, KHR extension XML, KTX guide, MDN browser-compat-data, MDN content, WebKit source, DevTools source. I fetched the three.js PR page with WebFetch.
- **Unreachable sources.** `developer.chrome.com` was not reachable. My web-search budget for this turn was used up, so the Chrome docs quotes, the Arm pages and the WebKit bug pages could not be re-checked (see §5).
- **Repositories.** For three.js, glTF-Transform, meshoptimizer and basis_universal I ran `git clone --depth 1 --filter=blob:none --no-checkout` into `study/repos/vap/`, then read the LICENSE file and the last commit date. I also read each package's license and version from the npm registry.

**Incident to disclose (rule breach, fixed).** One shell line started its `cd` inside a background subshell. As a result, `curl` wrote **5 downloaded spec files** into `/home/user/haybat-alsahra-1899/game/` at 18:22: `bcd_khr.json`, `bcd_timer.json`, `khr_psc.xml`, `ktx.md`, `webkit_prefs.yaml`. They were new files and overwrote nothing. I moved them to `study/vap/src/` about a minute later, then listed the directory and ran a `find -newer` check: nothing else changed. The only trace left is the mtime of the `game/` directory. Nothing was edited or deployed, and no Higgsfield tool was called.

---

## 2. Re-measurement: theirs vs mine [M, emulation]

| Item | A1 | Mine (this run) | Verdict |
|---|---|---|---|
| Boot closure (`node perf/sizes.cjs`) | 1155.4 / 326.0 / 273.5 KiB raw / gz / br | 1155.4 / 326.0 / 273.6 | **confirmed** |
| Fast 4G, CPU ×4 (`load.cjs`): title / tap → story | 4,339 ms / 10.9 s | 4,323 ms / 10.4 s (10.7 s by wall clock) | **confirmed** |
| Slow 4G, CPU ×4: title / tap → story | 6,690 ms / 58.5 s | 6,407 ms / 60.4 s | **confirmed** |
| Bytes by story start (resource timing) | 10.5 MB, ch1-only 2.85 MB | 10,475 KB, ch1-only **2,854 KB** (same files) | **confirmed** |
| Last cold-open file before start | `music_coldopen.mp3` | `music_coldopen.mp3`; ch1's `music_march` and `music_chase` arrive even later | **confirmed** |
| ch5 `c5_signal` steady CPU p50 / p95 / p99 (ms) | 1.07 / 1.79 / 2.46 | 1.13 / 2.02 / 2.70 | **confirmed** (±15 %) |
| ch5 caravan-cast spike | 83.3 ms, tick 1247 | **61.6 ms**, tick 1249, tick wall 1.1 ms | **confirmed**; size depends on load |
| ch5 beacon program link | tick 1103 | tick 1105 | **confirmed** |
| Raid wave 3 steady p50 / p95 / p99 | 1.06 / 1.72 / 2.28 | 1.20 / 2.01 / 3.16 | **confirmed** |
| Raid wave-start spike / duel-start spike | 26.3 / 21.5 ms | 27.1 / 14.7 ms | **confirmed** |
| Same with drawing off | 26.6 / 16.4 ms | 21.9 / 19.4 ms | **confirmed**: the spikes are JavaScript |
| Raid first-hit link; textures uploaded in play | tick 446; 4.02 MB | tick 454; 4.02 MB, same ticks | **confirmed** |
| Render share (render off vs on, raid) | ≈ 0.47 ms, 41 % | mean 0.62 vs 1.32 → ≈ 0.70 ms, 53 % | **confirmed** |
| Garbage per game-second, full / update only | 3.8 / 2.7 MB | 3.75 / 2.72 MB → 73 % from update code | **confirmed** |
| Cold open: first-aim link | tick 415, rifle `tripo_material`, 207 ms wall | tick 415, same material, **4,356 ms wall** (SwiftShader), 2.4 ms CPU | **confirmed**: the main thread blocks on the link |
| Cold-open steady p95; hand-over spike (behind the loading screen) | 1.79; 83.1 ms | 1.56; 50.4 ms | **confirmed** |
| Major GC CPU | 2–16 ms | 2.0–8.8 ms (3 clean runs) | **confirmed**; upper end inflated by load |
| Whole story (`heap.cjs`): JS heap / PCM / texture MB | 50.0 / 108.1 / 50.7 | 50.0 / 108.1 / 50.7 (identical) | **confirmed** |
| Storm overdraw, all / blended | 2.05 / 1.02 | 2.06 / 1.03 | **confirmed** |
| Context-loss round trip | events fired; 32 frames and 26 calls after restore; 0 errors | events fired; loop stopped; 33 frames, 26 calls; 0 errors | **confirmed** |
| Weld analysis, dhari | 32,366 / 11,303 / 17,960 / 30,397 | identical | **confirmed** |
| Dynamic-resolution simulation (`dynsim.mjs`, quality copy diffed identical to `src/core/quality.js`) | fill-bound settles at 0.8; CPU-bound falls to the 0.6 floor in 8 s | identical | **confirmed** |
| Texture memory if all 20 models are resident | 50.7 MB | 50.7 MiB, the exact sum of the GLB textures (`texsum.mjs`) | **confirmed** |

The ×4 / ×6 conversions are a separate matter; see K1.

---

## 3. Claim-by-claim findings

### K1. "Steady-state CPU is small; ×4 = mid-tier, ×6 = low-end" — measured part confirmed, multiplier corrected
- **Measured part** [M]: confirmed (table above).
- **Multipliers.** The ×4 / ×6 factors come from Chrome docs I could not reach. The DevTools source itself shows how calibration works:
  - It runs Lighthouse's BenchmarkIndex.
  - Mid-tier target is a **Pixel 5 = 1000**; low-tier target is a **Moto G4 Power 2022 = 264** [S: devtools-frontend `CalibrationController.ts`].
  - DevTools' nominal scores are LOW 264 / MID 1000 / HIGH 2350 / ULTRA 3000 [S: `CPUThrottlingManager.ts`].
- **My calibration run** [M] (`node study/vap/bench.cjs`, the same function DevTools uses, headless Chromium on this VM):

  | Throttle | BenchmarkIndex (median) |
  |---|---|
  | none | **2,200** (7 runs, range 1,926–2,337) |
  | ×4 | 522 |
  | ×6 | 324 |

  **Mid-tier ≈ ×2.2 and low-tier ≈ ×7.5 (±15 %)** on this machine.
- **Corrected steady state** [M × calibrated factor]:
  - Mid-tier (Pixel-5 class): p95 ≈ **3–5 ms**.
  - Low-tier (Moto-G4-Power class): p95 ≈ **11–18 ms**, p99 ≈ 16–27 ms.
- **What changes** [J]:
  - "Main thread not the bottleneck at 60 fps on mid-tier" gets **stronger**.
  - On low-end phones, 60 fps is **not** sustainable on the main thread alone. The 30 fps mode is needed, not merely safe.
- **Caveats** [J]:
  - BenchmarkIndex is a crude micro-benchmark (string building plus array copy).
  - Scaling a three.js frame by it is still an approximation.
  - It does not include GPU-process or compositor time.

### K2. "Spawn spikes from beat scripts" — cause and place confirmed, sizes corrected
- **Confirmed**: the spikes sit at the same ticks and persist with drawing off.
- The cost is in `actors/humanoid.js:132-141`: per humanoid, `SkeletonUtils.clone` plus **two new `AnimationClip`s and two `clipAction`s for each of ~22 clips**, so about 44 actions per humanoid [code].
- **Sizes**:
  - The 83 ms ch5 figure came from a loaded machine; my clean run gives 61.6 ms.
  - A1's "26–45 ms" for the raid wave start mixes in a low-tier run made under load (45 ms) and runs that used the V8 sampler. The profiled `r_wave3` run has p99 38.9 ms and a max of 251 ms, so it is inflated.
  - Clean medium runs give **23–27 ms**: r_wave3b 26.3, r_wave3_dpr3 23.5, mine 27.1.
- **On phones** with the calibrated factors [J from M]:
  - ch5 cast ≈ 135–185 ms mid-tier, ≈ 0.5–0.6 s low-tier.
  - Raid wave start ≈ 50–60 ms mid-tier, ≈ 170–200 ms low-tier.

  These are still visible freezes at a camera cut or a fight start, so **P3 stays high priority**.

### K3. "First-use GPU work during play" — measurements confirmed, browser-support claim wrong
- **Confirmed**: the links at the first sword hit (tick 454), the beacon (tick 1105) and the first rifle aim (tick 415, 4.4 s of software-GPU wall time on a 2.4 ms CPU tick), and 4.02 MB of uploads during the raid.
- **Correction on browser support**. A1 says MDN lists KHR_parallel_shader_compile as not Baseline, i.e. missing in some major browsers, and that iOS support was not measured. MDN's own compat data says [S: mdn/browser-compat-data `api/KHR_parallel_shader_compile.json`]:

  | Browser | Support |
  |---|---|
  | Chrome | 76+, Chrome Android mirrors |
  | Safari | 14.1+, iOS Safari mirrors |
  | Firefox | none |

  So on our two target browsers, `compileAsync` really waits for the links at load. The only real first-use problem is **materials added after the warm-up** (the rifle, raid FX, the beacon), which is P3's job. A1's "the load-time warm-up may also leave some compile work for the first frames" applies only to Firefox.

### K4. "Story start is network-bound; the title prefetches `ch1` instead of `coldopen`" — confirmed, with three caveats
- **Code** [S: code]:
  - `main.js:81` (A1 cites `:79`) runs `loadGroup('common').then(() => loadGroup('ch1'))`.
  - `chapters/index.js`: `ORDER = [6,1,2,3,7,4,5]`, `FIRST_CHAPTER = 6` (assets `coldopen`).
  - `main.js:50`: a new game starts `FIRST_CHAPTER`.
  - The loader (`core/assets.js:149`) runs 4 workers per group, so `ch1` and `coldopen` download in parallel and compete for bandwidth.
- **Numbers** [M]: confirmed. Slow 4G is 1.6 Mbps × 0.9 = 0.18 MB/s, so 2.85 MB ≈ 16 s.
- **Caveat 1.** The DevTools "Slow 4G" preset is the **old "Fast 3G"** preset under a new label. Its title string is still `UIStrings.fastG` [S: `NetworkManager.ts` L709-720]. It is a tail case, so do not present 58–60 s as typical.
- **Caveat 2: "a floor of about 40 s" is not a floor.**
  - It assumes the whole `coldopen` group (7.25 MB) must arrive before the story starts.
  - The load runs show the player gets control **46–52 s after story start** (`firstControl − storyStart`: 52.1 s on Fast 4G, 46.4 s on Slow 4G) [M].
  - So the group can be split: first-scene actors first, the rifle and later props streaming during the opening. Removing music from the gating set (P2) helps too.
- **Caveat 3.** The local server is HTTP/1.1. The live Cloudflare host most likely uses HTTP/2 or HTTP/3 [J, unverified: the live site returns 401]. With 8 concurrent fetches against a 6-connection limit and a 165–562 ms RTT, HTTP/1.1 adds some queueing. Absolute times may differ by a few seconds; the ch1 waste does not change.

### K5. "Decoded audio is never released; 108 MB PCM" — confirmed
- **Code** [S: code]: `audio/audio.js:116-128` `decode()` stores into `buffers` and never deletes. `decodeAll()` runs on unlock (`:336`), every 128 frames (`:371`, `(frame & 127) === 0`) and on `level:loaded` (`:390`).
- **Spec** [S: Web Audio `index.bs` L3057-3063]: "memory-resident audio asset … For longer sounds, such as music soundtracks, streaming should be used".
- **Arithmetic**:
  - 40.1 s × 44,100 × 2 channels × 4 bytes = 13.5 MiB per track (7 tracks, all 641,744 bytes).
  - At 48 kHz: 14.7 MiB per track; the total scales to ≈ 118 MB.
- **Interpretation** [J]:
  - "Largest memory item": confirmed.
  - "Main iOS memory risk" leading to a "silent jetsam reload" is a plausible **hypothesis**, not evidence. The iOS limit figures (≈ 1.5 GB, ≈ 500 MB) come only from search results that neither A1 nor I could open.
  - The fix is cheap and worth doing anyway: it also removes a decode CPU burst at the first tap.

### K6. "GPU textures uncompressed and never released, 50.7 MB" — confirmed, one caveat
- **Figure** [M]: the 50.7 MiB equals the exact sum of the 20 GLBs' textures:
  - 6 × 1024² × 5.33 MiB (camel, camelsit, dhari, mani, tent, well).
  - 14 × 512² × 1.33 MiB.
- **Method caveat.** The heap probe counts **cumulative uploads**, not resident bytes; it also recorded 26 `deleteTexture` calls. "Never released" therefore rests on the code (`assets.js` never disposes model templates), which I confirmed.
- **Missed item** [J, code-based, not measured]:
  - three r170 `GLTFLoader` decodes textures with `ImageBitmapLoader` on Chrome and Safari 17+ (`GLTFLoader.js:2591-2597`).
  - three r170 never calls `close()` on an ImageBitmap except when the texture is disposed.
  - So the decoded RGBA sources stay alive next to the GPU copies: up to ≈ 38 MiB (50.7 × 3/4) when all models are loaded.
  - A1's ≈ 250 MB total leaves this out.
  - Closing the bitmaps after `initTexture` would break re-upload after a context loss, which is a trade-off.

### K7. "Humanoids carry ≈ 1.8× the vertices (split normals)" — confirmed; byte saving overstated
- **Vertex counts** [M]:
  - Vertices per triangle: humanoids 1.43 (dhari) to 1.99 (leader); props and animals 0.69–0.92 (`texsum.mjs`).
  - `tools/assets.mjs:465` welds **only non-animated models**; humanoids are never welded.
- **Experiment in scratch only** [M, `weldexp2.mjs`]: drop split normals, weld, recompute smooth normals by position, int8 normals, same meshopt encoding.

  | Model | Vertices | GLB bytes |
  |---|---|---|
  | dhari | 32,366 → 17,960 (−45 %) | 1,295,364 → 1,018,028 (**−21 %**) |
  | raider | −42 % | −26 % |
  | leader | −41 % | −26 % |
  | mani | −42 % | −29 % |

- **Why the byte saving is smaller**: in dhari, the vertex attributes shrink from 578 to 285 KiB, but animation (283 KiB) and the image (106 KiB) do not change, and the index stream grows from 23 to 45 KiB (`glbparts.py`).
- **Correction**: "GLB bytes could drop about 40 %" should read **≈ 20–30 %**. The vertex-work saving of ≈ 40–45 % is right for close actors. Distant actors use index-only LOD1/LOD2 over the same buffers, which **must be regenerated** after a weld.
- **Visual check**: none was done in this verification.

### K8. "Overdraw ≈ 2 layers, discards only in blended materials" — confirmed
- [M] Storm 2.06 / 1.03.
- [S: code] All 12 `discard` sites are in alpha-output effect shaders: raider crescents, wolf eyes, decals, weather, stars, juice, raid plume. I checked the plume material: `transparent: true, depthWrite: false`.
- I did not re-fetch the Arm pages; this is standard tile-GPU guidance.

### K9. "Per-frame garbage 2.3–4.5 MB/s; major GC 2–16 ms; one or two visible hitches per 30 s" — measurement confirmed, conclusion overstated
- **Measurement** [M]: 3.75 MB/s in the raid; 73 % from update code; major GC 2.0–8.8 ms CPU on a quiet machine.
- **Method caveat** [J]:
  - The probe runs ticks back to back with `setTimeout(0)`, so the main thread is never idle.
  - V8 and Blink can schedule GC work in idle time between frames.
  - A real RAF loop on a phone that finishes its frame early has that idle time.
  - So this probe tends to **over-estimate** how often a major-GC pause lands inside a frame.
- **On phones** with calibrated factors [J from M]: major GC ≈ 4–20 ms on mid-tier (at most one dropped frame); ≈ 15–65 ms on low-end.
- **Correction**: the "one or two visible hitches per half minute" is judgement, true mainly for low-end phones. P8 stays useful as hygiene, at medium-to-low impact.

### K10. "No frame cap; Safari ≈ 60 Hz, Chrome uncapped" — confirmed via better sources
- [S: code] `core/loop.js:50-56`: one tick and one render per RAF callback. Intervals over 250 ms are treated as 16.7 ms.
- [S: WebKit source `UnifiedWebPreferences.yaml` L5142-5150] `PreferPageRenderingUpdatesNear60FPSEnabled`: default **true** (false only on visionOS). So **iOS Safari runs RAF near 60 Hz by default**. This also explains part of why the owner's iPhone feels fine.
- [S: MDN `requestAnimationFrame`] "The frequency of calls … will generally match the display refresh rate … 120hz, and 144hz are also widely used".
- **Correction** [J]: "about twice the GPU, CPU and battery cost" at 120 Hz is right for GPU and CPU work per second, but **overstated for battery**: display, radio and baseline SoC power do not double.

### K11. "Context loss: the engine restores, the game says nothing" — restore confirmed, UX gap smaller than stated
- **Confirmed** [M] (`od.cjs --ctxloss`): the restore works.
- **Corrections** [S: code]:
  - **Game time does freeze.** `core/game.js:102` stops the loop on loss, and all game logic is loop-driven: the only `setTimeout`s in `src/` are UI and dev code. So "time not paused" is wrong in effect.
  - **The background case is already covered.** `main.js:33-36` on `visibilitychange`: when hidden, it suspends audio, pauses play and shows the pause menu; when visible, it resumes audio.
- **What remains missing**:
  - Context loss while the page is visible (GPU reset or memory pressure).
  - A "restoring" message during the multi-second re-compile and re-upload.
  - Audio resumes before the restore has finished.
- **P9 impact: low**, still cheap.

### K12. "Boot JS 273.5 KiB brotli; assets are the load problem" — confirmed [M].

### K13. "Tier low does not reduce raid triangles; iOS is always medium" — confirmed by code
- [S: code] `quality.js` `auto()`: iOS → `medium`; Android → `low` only when `deviceMemory ≤ 3`.
- I did not re-run the low and high tier runs.
- A1's own low-tier run shows a *higher* CPU p50 (1.45 vs 1.06 ms). That is machine load, so the data cannot show a tier effect either way. "Within noise" is the honest reading.

### Extra observations (not in A1) [S: code, J]
- `core/game.js:76`: the `mobileUA` regex has no `Macintosh` test, but iPadOS Safari sends a desktop UA. So **iPads get MSAA on**, while `quality.js` does detect iPads as iOS. This is a small, separate tuning point.
- Chrome's `navigator.deviceMemory` is bucketed to powers of two. The `≤ 3` rule effectively means "≤ 2 GB" [J].

---

## 4. Recommendations: are they right for this game?

| # | A1 class / impact | My verdict | Correction or condition |
|---|---|---|---|
| P1 prefetch the played chapter | apply_directly / high | **Confirmed.** One-line fix; measured 2,854 KB of competing bytes. | Use `CHAPTERS[FIRST_CHAPTER-1].assets` for a new game and the saved chapter's group on Continue. Keep `ch1` second. |
| P2 stream music | needs_adaptation / high | **Confirmed in direction.** | (a) "Decode only current + next" leaves ≈ 2 × 14.7 + 13.6 ≈ **43 MiB** at 48 kHz, so the "< 25 MB" target needs real streaming, mono, or a lower-rate music context. (b) `audio.music()` does a **2 s self-crossfade at the seam** (`audio.js:7`). A single `<audio loop>` cannot do that, and MP3 media loops are often not gapless [J]. Streaming needs two elements per track, or the AudioBuffer path with on-demand decode plus `buffers.delete()`. (c) Drop the encoded copy after decoding. (d) Take music out of the gating group. (e) Test iOS `MediaElementAudioSourceNode` and the silent switch on a device. Cheapest first step [J]: release unused music buffers and stop music from gating chapter start. |
| P3 pre-spawn / pool / initTexture | apply_directly / high | **Confirmed, highest-value hitch fix.** | three skips `visible=false` objects and, by default, frustum-culled ones. "Render once hidden" therefore needs the pooled actors **inside the camera frustum behind the loading overlay** (or `frustumCulled=false` for that frame), plus `compileAsync` for programs and `initTexture` for textures. Also cache the split L/U `AnimationClip`s **per model** instead of per instance, so they are not rebuilt on every spawn. |
| P4 60 fps cap + 30 fps mode | apply_directly / medium | **Problem: hurts smoothness as written.** | `study/vap/capsim.mjs` [M, simulation]: "skip if < 15 ms since the last draw" gives 60 Hz → 60, **90 Hz → 45 fps**, 120 Hz → 60, **144 Hz → 48 fps**. Cap by a **whole-number divisor of the measured refresh rate**: 120 → every 2nd frame; 90 → leave at 90, or offer 45 as the battery choice; 144 → 72. In 30 fps mode, set the `quality.js` target to 33.3 ms, or the controller reads every frame as slow. iOS Safari is already ≈ 60 Hz. The "GPU time via timer query" test is not possible on phones (see P5). Keep the 30 fps mode for low-end phones; calibrated K1 makes it more important. |
| P5 device telemetry | needs_adaptation / high | **Confirmed need; plan needs changes.** | `EXT_disjoint_timer_query_webgl2` is **not supported in Chrome Android or Safari** [S: MDN BCD]. iOS returns **"Apple GPU"** for `UNMASKED_RENDERER_WEBGL` [S: WebKit `WebGLRenderingContextBase.cpp` L2270-2272]. So use frame-interval percentiles, main-thread tick time (to tell CPU-bound from GPU-bound), canvas size, tier and scale, screen size × DPR, reload and context-loss markers, plus a short load-time micro-benchmark. The Durable Object is a WebSocket room; a plain POST endpoint (D1/KV or outside Higgsfield) fits better [J]. |
| P6 smooth-normal weld | needs_experiment / medium | **Confirmed** (vertices −41..45 %). | GLB bytes −21..29 %, not ~40 % [M]. LOD1/LOD2 index bins must be regenerated. A visual check is required. |
| P7 KTX2 / halve textures | needs_experiment / medium | **Confirmed direction.** | Khronos says compressed textures are "not guaranteed" to be smaller files [S: KTX guide L34]. UASTC especially would add download bytes, against the #1 problem. Transcoder cost [M]: `basis_transcoder.wasm` 527 KB raw / 204 KB brotli + 14 KB JS. **Do the cheap step first**: camel, camelsit, tent and well at 512² save 16 MiB of GPU memory with no new loader. Then ETC1S where it looks acceptable. |
| P8 cut per-frame allocation | needs_adaptation / medium | **Confirmed**; impact medium-to-low. | The probe has no idle time; mid-tier GC pauses ≈ 4–20 ms (K9). An allocation CI check is still a good guard. |
| P9 context-loss UX | apply_directly / medium | **Downgrade to low.** | The loop already freezes game time, and the visibility handler already pauses and suspends audio when hidden (K11). Keep the CI round-trip check and a "restoring" notice. |
| P10 bottleneck-aware dynamic quality | needs_experiment / medium | **Confirmed.** | No GPU-string hint on iOS (see P5). Base the starting tier on a 1–2 s benchmark plus screen size, and refine with telemetry. |
| P13 `checkShaderErrors = __DEV__` | apply_directly / low | **Refuted as a stall fix.** | three r170 `WebGLProgram.onFirstUse` always runs `new WebGLUniforms(gl, program)` and `fetchAttributeLocations(gl, program)`, and these wait for the link. Only the log and `LINK_STATUS` queries are gated by `checkShaderErrors` (`WebGLProgram.js:916-1001`). The cold-open rifle tick blocked 4.4 s of wall time at 2.4 ms CPU [M], i.e. a wait on the link, not query overhead. Harmless hygiene with ≈ zero effect on first-use stalls. KHR availability is already answered (K3). |
| P11 split `story.ar.js` | not_suitable | **Agree.** | — |
| P12 WebGPU / post-processing / shadows now | not_suitable | **Agree.** | Nothing measured is API-bound. |

Ranking after correction [J]: **P1 → P3 → P2 → P4 (corrected) + 30 fps mode → P5 (corrected) → P6 / P7-cheap → P10 → P8 → P9 → P13.**

---

## 5. Source checks

| Source cited in A1 | Check | Result |
|---|---|---|
| DevTools `NetworkManager.ts` presets | Read raw from GitHub, L709-734 | **Confirmed**: Slow 4G 1.6 Mbps × 0.9, 150 × 3.75 ms; Fast 4G 9 Mbps × 0.9, 60 × 2.75 ms. Slow 4G carries the old "Fast 3G" title string. |
| Chrome throttling docs and blog ("3.7×", "at 4x … 75 %") | `developer.chrome.com` unreachable; search budget exhausted | **Not verified.** Replaced by the DevTools source plus my calibration run (K1). |
| Web Audio spec quotes | Read `index.bs` | **Confirmed** (L3057, L3063). |
| three r170 `compile` / `compileAsync` / `onContextRestore` | Read local r170 source | **Confirmed**: `compile` traverses all objects, visible or not; lights use `traverseVisible`. |
| three PR #19752 | WebFetch github.com | **Confirmed**: merged 2023-10-14 for r158; "may cause a stall when it's first used". |
| KHR_parallel_shader_compile spec | Read the extension XML | **Confirmed**: "without potentially incurring stalls / blocking". |
| MDN "not Baseline" | Read MDN BCD JSON | **Misleading for our targets**: Chrome 76+ and Safari 14.1+ support it; only Firefox lacks it (K3). |
| Khronos KTX artist guide | Read the markdown | **Confirmed but example-specific**: lamp 96 → 21 MB, Duck −82 %. File size "not guaranteed" smaller. |
| Arm GPU best practices | Not re-fetched | Not checked; standard guidance, low stakes. |
| WebKit bug 173434 / MacRumors (Safari 60 fps) | Checked in WebKit source instead | **Confirmed**: default true. |
| iOS jetsam / WebContent limits (WebKit bugs, Unity forum) | Unreachable; A1 marked them as from search | **Unverified.** Treat the iOS memory-kill risk as a hypothesis. |
| `EXT_disjoint_timer_query_webgl2` (A1 cites the registry for P5) | Read MDN BCD | **Contradicts A1's use**: chrome_android false, safari false. |
| gltf-transform `weld` / `normals` | Used locally | Note: gltf-transform `normals()` makes **flat** normals. A weld recipe must drop `NORMAL`, weld, and then compute smooth normals; `normals({overwrite:true})` + `weld()` nearly doubles the vertex count [M]. |
| Cloudflare compression docs | Not re-checked | Low stakes. |

**Repositories** [S: shallow clones and npm registry]:

| Repository | License | Last commit |
|---|---|---|
| three.js | MIT | 2026-11-21 (npm 0.187.0; the game uses 0.170.0) |
| glTF-Transform | MIT | 2026-10-16 (npm 4.5.1, the version the game uses) |
| meshoptimizer | MIT | 2026-10-14 (npm 1.3.0) |
| basis_universal | Apache-2.0 | 2026-10-30 |

All are permissive and active.

---

## 6. What the synthesis should carry forward (corrected statements)

1. **Main thread.** Steady-state p95 is ≈ 3–5 ms on a mid-tier (Pixel-5-class) phone and ≈ 11–18 ms on a low-end (Moto-G4-Power-class) phone. This uses DevTools calibration factors ×2.2 / ×7.5 measured on this VM, in emulation. Low-end phones need a 30 fps mode.
2. **Hitches.** Beat-script spawns cost 62–83 ms (ch5 cast) and 23–27 ms (raid wave) of CPU on the Xeon, ≈ 50–185 ms on mid-tier phones. Programs and textures added after the warm-up block on first use. **Fix with P3**, not with P13.
3. **Load.** Fix the title prefetch (P1). Stop music from gating the start, and split the cold-open group so the story can start before the rifle and later props arrive. Slow 4G is a tail case.
4. **Memory.** Retained decoded music (108–118 MB) is the largest item. Retained ImageBitmaps may add up to ≈ 38 MiB. The iOS kill threshold is unknown.
5. **Frame cap.** Cap by whole-number refresh divisors only, never by "< 15 ms". iOS Safari is already near 60 Hz by default.
6. **Telemetry.** No GPU timer queries and no GPU identity on iOS. Measure frame intervals and main-thread time, and infer GPU-boundness from the two.

## 7. Limits of this verification
- No real phone. Every runtime number is SwiftShader and headless-Chromium emulation, as in A1. My machine was quieter: load average 0–6 versus A1's 15–17. That explains why my spike values are 10–25 % lower on some runs and higher on others (±15 % run-to-run variation).
- I did not re-run the ch1, ch2, ch3, ch4, duel, low and high tier CPU runs, the raid and night overdraw runs, or the allocation profiler. I accepted them because every run I did repeat reproduced.
- The calibration factors rest on one micro-benchmark and DevTools' reference scores, not on phone measurements.
- No web search was available (budget exhausted for this turn) and `developer.chrome.com` was unreachable. The Chrome docs quotes, Arm pages, WebKit bug pages, iOS `MediaElementAudioSourceNode` behaviour and Chrome Android 120 Hz behaviour were not re-verified online. Where I state them, they are tagged [J].
- The weld experiment measured bytes and vertex counts only. No visual comparison was made, and LOD regeneration was not attempted.
