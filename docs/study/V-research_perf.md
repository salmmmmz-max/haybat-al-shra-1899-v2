# V-research_perf: adversarial verification of R3-performance.md

Reviewer role: adversarial verifier. Date: 2026-11-21.
Report under review: `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/R3-performance.md`.
Work copy: `/home/user/lw/verify_research_perf`, made with `mkws.sh verify_research_perf`. I did not edit the game, deploy anything, call any Higgsfield tool or generate assets. I built a private dev harness with tag `vr3` (`.cache/harness-vr3/`).

**Labels**
- **[M]**: measured by me. The command and numbers are given.
- **[M-sim]**: a simulation I ran, not a browser.
- **[S]**: read in a source. Link given.
- **[J]**: my engineering judgement.

**Emulation warning.** Every runtime number here, like R3's, comes from headless Chromium with SwiftShader (a CPU rasteriser) and mobile emulation (844×390, DPR 2, Android user agent). No phone was used.

---

## 0. Verdict

R3's **direction is sound**:
- no WebGPU and no rewrite;
- a frame cap with time-based hit-stop;
- compressed textures;
- telemetry and real device tiering;
- hitch removal;
- a guard against `discard` in phase-3 foliage.

R3's deterministic measurements **reproduce exactly**: scene census, texture memory and the frame-cap table.

But **several claims that drive the recommendations are wrong or overstated**. Before synthesis, correct these:

1. **T1 (terrain shader LOD) will not deliver "−30 to −68 %".**
   - The −68 % came from *deleting* the ripple and sparkle code, not from the distance branches T1 proposes.
   - SwiftShader cannot measure runtime branches. It runs a never-taken branch at full cost. I measured this [M].
   - On a GPU, the proposed branches would skip only **2–12 %** (sparkle beyond 26 m) and **0–10 %** (ripples beyond 20 m) of terrain pixels. In this camera almost all visible terrain is close [M].
   - Projected saving on medium: **≈3–4 % of terrain shading** [J from M].
   - Only turning ripples off on the low tier (≈31–37 %) or an unmeasured noise texture would matter.
   - So T1 is **low–medium impact, needs experiment**, not high.
2. **G1's premise is false.**
   - Humanoid LOD1 is **64–89 % of LOD0**, not "≈20 %" (asset manifest [M]).
   - `tools/assets.mjs` itself says the seam-safe simplifier floors at ≈55–70 %. So G1's "50 % LOD with the same seam-safe path" probably cannot be built as written.
   - Its target, ≤ 60k skinned triangles in raid wave 3, cannot be reached with a 50 % step alone. The best case is ≈ 69–78k.
3. **X1 understates its own gain.**
   - three r170's `KTX2Loader` never transcodes ETC1S to ASTC. The ASTC option is UASTC-only.
   - On phones ETC1S becomes **ETC2 RGB at 4 bpp**: 50.7 → **6.3 MB (−88 %)**, not 12.7 MB.
4. **C1's main rationale is false.**
   - The global `?v=` is `assets.sources.json` `version`. It has been **1 since the baseline commit** and does not change per asset build.
   - Changed files already download through ETag revalidation. Nothing re-downloads all 15 MB.
   - The real cost today is one revalidation round trip per file. C1 is still useful, but for that reason and for offline play.
   - Critical ordering: immutable headers **before** per-file hashes would serve stale assets.
5. **GPU-ms telemetry is not available on phones.** `EXT_disjoint_timer_query_webgl2` is unsupported in Chrome Android and Safari (MDN compat data [S]). R3's Android checklist, D1 and T1 test plans rely on it.
6. **F1 is not "apply directly".** Three problems:
   - **(a)** The shipped dynamic-resolution controller treats any steady 45 or 30 fps cadence as overload. It drops to the 0.6 floor within ≈10 s with an idle GPU [M-sim on the real `quality.js`]. F1's "30 fps when DR sits at its floor for 20 s" then latches. The same bug already hits iPhones in Low Power Mode or WebKit thermal mitigation today.
   - **(b)** "Every k-th rAF" with k fixed between `visibilitychange` events breaks when the rAF rate changes mid-session: 120→60 Hz gives 45 fps with judder; 60→120 Hz gives 120 fps uncapped. The "tolerant" rule handles both perfectly [M-sim].
   - **(c)** Making 45 fps the default on 90 Hz panels lowers smoothness for phones that hold 90 today.
7. **S1** keeps `checkShaderErrors = __DEV__` as a hitch fix. The A1 verifier already refuted that: it is harmless hygiene with no effect on first-use stalls.
8. **The shadow claim is overstated.** "Top mobile games avoid dynamic shadows; Diablo Immortal says lights and shadows are always restricted" misreads the source. That talk is about *shipping* multiple dynamic lights and shadows on mobile. Blob shadows remain right for *us*, but the reason is our WebGL budget.

**Confidence in R3 after this check: medium.**
- Its measurements are reliable.
- About a third of the claims that drive recommendations needed correction, including the expected gains of T1, G1 and X1 and the rationale of C1.

---

## 1. What I re-ran (commands and outputs)

| Probe | Command (my copy) | Output |
|---|---|---|
| Scene census (R3 `census.cjs`, paths only changed) | `node .cache/vr3/census.cjs` | `.cache/vr3/census.json`, `census_run.txt` |
| Skinned mesh distance and triangles (new) | `node .cache/vr3/dist.cjs` | `.cache/vr3/dist_run.txt` |
| Terrain cost: R3 variants + T1 variants as R3 wrote them (median of 11) | `node .cache/vr3/terrcost.cjs` ×3 | `terrcost_run{1,2,3}.txt` |
| Terrain cost: runtime-never-taken branch test (new) | `node .cache/vr3/terrcost2.cjs` ×3, the third on a quiet machine (load 0.0) | `terrcost2_run1.txt`, `terrcost2_run2.txt`, `terrcost2_run3_quiet.txt` |
| Terrain branch coverage (new) | `node .cache/vr3/terrcov.cjs` | `terrcov_run.txt`, `terrcov_run2.txt` |
| Texture memory (R3 `texdims.mjs`, unchanged) | `node .cache/vr3/texdims.mjs ../app/public/assets/models` | console |
| Frame-cap simulation (R3 `capsim.mjs`, unchanged) | `node study/vr3perf/capsim.mjs` | console (identical to R3) |
| Frame-cap robustness (new) | `node study/vr3perf/capsim2.mjs` | console |
| Dynamic resolution under a fixed cadence (new; imports the shipped `src/core/quality.js`) | `node study/vr3perf/dynres30.mjs <copy>/src/core/quality.js` | console |
| Basis transcoder size | `gzip -9 -c node_modules/three/examples/jsm/libs/basis/*` | 245,408 B + 15,060 B |

Paths:
- `.cache/vr3/` is `/home/user/lw/verify_research_perf/game/.cache/vr3/`.
- `study/` is `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/`.

---

## 2. Item-by-item check

Status key: ✅ confirmed · ⚠️ problem (correction given) · — not re-checked.

### 2.1 Measurements

| # | R3 claim | Status | My evidence |
|---|---|---|---|
| 1 | Terrain = 56–72 % of frame raster time (SwiftShader, relative) | ✅ | 6 runs × 3 beats [M]: c1_ridge 0.65–0.74, r_wadi 0.54–0.60, c4_collapse 0.57–0.63. Overall **54–74 %**. |
| 2 | Custom terrain shader = **4.5–5.0×** plain Lambert | ⚠️ overstated precision | Same runs [M]: **3.3–6.7×**; quiet run 3.96–4.15×. The ratio divides by a small difference (Lambert − none), so it is noisy. Write "≈4× (3–7× across runs)". Caveat [J]: SwiftShader emulates `pow`/`cos` on CPU SIMD, where transcendentals cost far more relative to hashes than on GPU special-function units. The CPU ratio may overweight the glint `pow(…,24)` and the ripple `cos`/`pow`. |
| 3 | Removing ripples and sparkle cut terrain cost by "≈68 % in all three scenes" | ⚠️ overstated | [M] **0.50–0.71**, median ≈0.63. It is not uniform: in the quiet run r_wadi gave 0.50 and c4 0.68. More importantly, this is the cost of *deleting two visual features*. It is not the gain of what T1 proposes (#4). |
| 4 | T1 (sparkle branch < 26 m, ripple radius per tier, noise texture) → "terrain shading −30 to −68 %", impact high | ⚠️ **overstated / not reproducible** | See §3.1. **(a)** SwiftShader does not skip a branch that is false at runtime. Ripples behind `if (tRk > 2.0)` (never true) cost the same as shipped: cut −0.16…+0.12 vs 0.18–0.38 when compiled out (3 runs) [M]. R3's proposed test (`terrcost.cjs`) therefore cannot measure T1. My direct runs of T1's medium variant gave cut **−0.38…+0.18**, i.e. no saving or a slowdown [M]. **(b)** On a GPU (which does skip coherent branches), only 2–12 % of terrain pixels lie beyond 26 m and only 0–10 % lie between 20 m and the ripple's natural cut-off [M, coverage]. Projected saving on medium: ≈3–4 % of terrain shading; low tier with ripples off: ≈31–37 % [J from M]. The noise texture (step 3) is the only "same look, cheaper" lever, and it is **unmeasured**. |
| 5 | ≈11 value-noise calls per near fragment; sparkle/glint on every fragment | ✅ | Code `world/terrain.js:107-139`: 4 colour/gravel/cloud + 7 ripple noises + 2 hashes. The glint block has no early-out. The ripples are *already* inside `if (tRk > 0.002)` (zero beyond 36 m, on gravel, or when `fwidth` is large). R3 says this, but its cost numbers charge all of them. |
| 6 | Skinned 39–58 % of triangles; terrain 13–34 %; scatter 6–9k; draw calls 30–59; programs 18–24; objects 262–496; `updateMatrixWorld` 0.03–0.07 ms | ✅ | Census reproduced **exactly** for all 8 beats (deterministic) [M]. r_wadi: 45 calls, 162,299 triangles, 6 visible skinned = 94,058 (58 %). `updateMatrixWorld` 0.034–0.064 ms. |
| 7 | "Category sums match `renderer.info` within 0.3 %" | ⚠️ minor | [M] r_wadi +0.36 %; c0 +1.8 %; c5 +1.5 %; **c2_storm −17.6 %** (92,297 vs 112,011). About 20k storm triangles are not in any category. Shares are computed against `renderer.info`, so the conclusions hold. |
| 8 | LOD1 starts at 18 m × 0.7 = 12.6 m on medium, so fighters stay at LOD0 | ✅ | `core/lod.js:12-16` (`pick(0.5, 0.7, 1)`), `humanoid.js:157` (`near: 18`). `dist.cjs` [M], r_wadi: hero 3.0 m (pinned); raiders at 4.8, 5.3, 6.7, 10.4 m all at 16,445 triangles (LOD0); raiders at 14.9/15.7 m at 11,033 (LOD1). The census six = 22,657 + 3×16,445 + 2×11,033 = **94,058**, exactly. |
| 9 | Humanoid "LOD1 ≈ 20 %, LOD2 ≈ 15 %" (§3 table, §5 row 18, G1) | ⚠️ **number wrong** | `app/public/assets/manifest.json` [M]: humanoid LOD1 = **64–89 %** of LOD0 (dhari 64 %, raider 67 %, jaber 72 %, moudi 73 %, mani 74 %, fuhaid 76 %, misfer 78 %, leader 89 %). LOD2 = 15 %. Only props and animals reach ≈20–32 %. `tools/assets.mjs:477, 479, 526` (comments and `HUMAN_LOD`): humanoids simplified seam-safe reach "≈ 60-70 % … UV seams set the floor"; LOD2 exists because "the seam-safe LOD1 cannot go below ≈ 55-70 %". R3 read the 0.2 *target* in `HUMAN_LOD`, not the result. |
| 10 | Mesh vertices 1.4–2.0× triangles (split normals) | ✅ | texdims [M]: dhari 1.43, raider 1.47, fuhaid 1.62, leader 1.99. |
| 11 | Texture memory 50.7 MB RGBA8+mips, 20 opaque textures, ≈1.29 MB WebP | ✅ | texdims re-run [M]: 20 textures, `alpha=false` on all, 50.7 / 12.7 / 6.3 MB, WebP sum 1,287 KB. The A1 verifier adds that decoded RGBA sources stay alive next to the GPU copies, up to ≈38 MiB more. |
| 12 | Basis transcoder ≈260 KB gzip | ✅ | [M] wasm 527,333 → 245,408 B gzip-9; JS 57,529 → 15,060 B. |
| 13 | Frame-cap table (naive 38/23/46 fps; every-k-th 100 % even) | ✅ | `capsim.mjs` re-run: identical numbers [M-sim]. |
| 14 | "Every k-th vsync is *the* robust rule" | ⚠️ overstated | `capsim2.mjs` [M-sim], with k measured at start (R3 re-measures only on `visibilitychange`): **120→60 Hz** mid-run → every-k-th **45 fps, 33.3 ms ×66 % / 16.7 ×34 % (judder)**; **60→120 Hz** → **120 fps uncapped**. The "tolerant" rule (`elapsed ≥ 1000/target − vsync/2`) gives **60 fps, 16.7 ms ×100 %** in both cases. With 5 % of rAF callbacks dropped: tolerant 97 % even vs every-k-th 92 % (120 Hz/60); at 60 Hz/30: 95 % vs 90 %. The common "modulo" snippet is also bad (44.8 fps at 60/60). Use the tolerant rule, or every-k-th with a *rolling* refresh estimate. |
| 15 | Hit-stop counted in loop ticks: 3 ticks = 25/50/100 ms at 120/60/30 fps | ✅ | `systems/juice.js:122-124,178` (`stopTicks--` per tick); `combat.js:100` (hit 3, counter 4, taken 3, parry 2); `loop.js:50-56` (one tick per rAF, dt clamped 1/240…1/20). |
| 16 | Shipped dynamic resolution vs a fixed cadence (not in R3) | ⚠️ **new issue** | `dynres30.mjs` drives the real `quality.js` [M-sim]. At a steady 22.2 ms (45 fps) or 33.3 ms (30 fps) with an idle GPU, scale goes 1 → 0.8 at 5 s → **0.6 at 10 s**, pixelRatio 1.75 → 1.05 (−64 % pixels). Cause: `target = Math.max(refresh, 16.7)` (`quality.js:48`), so a 33 ms median counts as "slow". |

### 2.2 Web platform and browser facts

| # | R3 claim | Status | My evidence |
|---|---|---|---|
| 17 | Safari forces 30 fps in iOS Low Power Mode, on purpose | ✅ (+ more) | WebKit source: `AnimationFrameRate.cpp:33` puts `LowPowerMode`, `NonInteractedCrossOriginFrame`, `VisuallyIdle` and **`AggressiveThermalMitigation`** in the half-speed set; `AnimationFrameRate.h:57`: half speed = 30 fps; `Page.cpp:571,3121` wires Low Power Mode [S]. Addition R3 missed: **heat alone** can also halve rAF to 30 fps on iOS. A 30 fps cadence is therefore an observable (but ambiguous) battery-or-thermal signal on iOS, contrary to "no web thermal signal". |
| 18 | Safari renders near 60 fps by default, even on ProMotion | ✅ | WebKit `UnifiedWebPreferences.yaml:5142-5150`: `PreferPageRenderingUpdatesNear60FPSEnabled` default **true** (false only on visionOS) [S]. |
| 19 | Compute Pressure is CPU-only and not on Android | ✅ | MDN compat data `api/PressureObserver.json`: chrome 125, **chrome_android false** [S]. Search summary: Chrome 125 docs list only source `"cpu"`. |
| 20 | WebGPU: Chrome Android 121+, Safari 26, not Firefox Android | ✅ | MDN compat data `api/GPU.json`: chrome_android 121, safari 26 (iOS mirrors), firefox_android false [S]. I could not re-open R3's "Android 12+, Qualcomm/Arm" detail (developer.chrome.com unreachable). |
| 21 | Not WebGPU now (L/XL port to TSL, no measured CPU-submission bottleneck) | ✅ [J] | Agree. Census: 30–59 calls, 18–24 programs. |
| 22 | `EXT_disjoint_timer_query_webgl2` "available on many devices" on Android; GPU ms in D1/T1 tests | ⚠️ **not applicable on phones** | MDN compat data `api/EXT_disjoint_timer_query_webgl2.json`: chrome 70+ desktop, **chrome_android false, safari false**, firefox false [S]. Same finding as the A1 verifier for A1's P5. Telemetry must use frame-interval percentiles, main-thread tick time, canvas size, tier and scale. |
| 23 | Safari masks the GPU name; `quality.js:18` gives every iPhone `medium` | ✅ | Code `quality.js:18` (`isIOS ? 'medium'`). WebKit returns "Apple GPU" (A1 verifier, WebKit source). |
| 24 | KHR_parallel_shader_compile; three r170 stalls on a program's first use without it | ✅ | three r170 `WebGLProgram.js:1042` ("It may cause a stall when it's first used"). MDN compat data (A1 verifier): Chrome 76+, Safari 14.1+ (R3 says 14.5, a trivial difference). So the load-time warm-up already waits for links on both target browsers. The live problem is materials added after warm-up. |
| 25 | Browser resolve path for WebGL MSAA is "undocumented" (E1) | ⚠️ partly wrong | Chromium source `drawing_buffer.cc:1027-1062` [S]. On Android, WebGL `antialias:true` uses **`kAntialiasingModeMSAAImplicitResolve`** through `GL_EXT_multisampled_render_to_texture` when the driver exposes it. That is the on-tile path. It is disabled when Skia Graphite is enabled and on Mac/iOS builds of Chromium. So on Chrome Android the cheap path is likely. Safari's path is still unknown. E1 stays an experiment, with better odds on Android. |
| 26 | Arm: 4× MSAA "practically free (1–2 %)" | ✅ (scope: Vulkan) | `ARM-software/vulkan-sdk` `doxygen/tutorials/multisampling.dox:32` [S]. Licence MIT. **Last commit 2023-02-25** (inactive repo). Applies to Vulkan resolve attachments, not WebGL. R3 says so. |

### 2.3 Hosting, caching and delivery

| # | R3 claim | Status | My evidence |
|---|---|---|---|
| 27 | Cloudflare static assets default to `public, max-age=0, must-revalidate` + ETag; `_headers` overrides | ✅ (+ caveat) | cloudflare-docs source `workers/static-assets/headers.mdx` lines 22, 26, 38 [S]. **Caveat (line 50):** `_headers` rules "are not applied to responses generated by your Worker code" (`run_worker_first` or a Worker script). If Higgsfield's sign-in gate (401 for anonymous users) is a Worker in front of the assets, `_headers` may be ignored. This adds to R3's open question. |
| 28 | One global `?v=<manifest.generated>`, so "any asset build re-downloads all ~15 MB" | ⚠️ **wrong** | `core/assets.js:38` `v = ?v=${manifest.generated}`. `tools/assets.mjs:630` `manifest.generated = SRC.version \|\| 1`. `assets.sources.json` `version` = **1**, and the shipped manifest says `"generated": 1`. The value has not changed since the baseline commit `65c0fc0` (git history of the file). With `max-age=0` + ETag, unchanged files answer 304 and changed files download. **Correct statement:** every asset use costs a revalidation round trip, and there is no offline cache. **Danger:** adding `immutable` before per-file hashes would pin stale assets for a year, because `?v=1` never changes. |
| 29 | No `_headers`, no Service Worker | ✅ | `ls app/public`: no `_headers`, no `sw.js`. |
| 30 | Safari may evict script-writable storage after 7 days unless added to the Home Screen | ✅ (hedged in R3) | WebKit "Updates to Storage Policy" via search summary: Home Screen apps keep their own day counter. Whether Cache Storage falls under the 7-day cap was not confirmed. R3 already hedged this. |

### 2.4 Sourced industry practice

| # | R3 claim | Status | My evidence |
|---|---|---|---|
| 31 | PUBG Mobile: more than 22,000 models, over 55 % low-end | ✅ (secondary) | Search summary of the PocketGamer interview and the GDC listing. Wording: "models available" on the market, not PUBG's supported list. The GDC Vault page is paywalled. |
| 32 | Sky auto-scales resolution and detail | ✅ but weak | Apple App Store editorial story (search confirms the wording). This is promotional copy with no technical detail. It is fine as colour, not as evidence. |
| 33 | "Top mobile games avoid dynamic shadows"; Diablo Immortal "always restricted" | ⚠️ **source does not support** | GDC Vault listing (search): the quoted sentence is the talk's *problem statement*. The talk is about rebuilding the pipeline so wilderness scenes get **multiple dynamic lights and shadows** on mobile within memory limits. Genshin and Diablo Immortal ship shadow maps on mobile (native). Blob shadows are right for this WebGL game because of our skinned vertex load and the extra depth pass, not because top games avoid shadows. |
| 34 | Unity: use ≈65 % of the frame budget; 30 fps default on mobile | ✅ | Unity profiling guide (search summary): "(1000 ms / 30) × 0.65 = 21.66 ms"; Unity defaults to 30 fps on mobile. |
| 35 | Android: "a discard instruction … automatically disables Early-Z" | ✅ | Android "CPU and GPU optimization tips" (search confirms the exact sentence). PowerVR and Qualcomm were not re-checked (Qualcomm unreachable, as R3 said). |
| 36 | Arm: "bilinear + 2× aniso beats trilinear + high aniso" (summary and X1 "why") | ⚠️ misquote | Arm 2018 slides and Android textures page: "Bilinear + 2x Anisotropic … better than **Trilinear + 1x** Anisotropic". R3's body quotes this correctly; the summary does not. X2 as written keeps three's default trilinear filter and only lowers anisotropy. To follow Arm, low/medium would use `LinearMipmapNearestFilter` + anisotropy 2. Device A/B needed. |
| — | Genshin cascade caching; ADPF thermal API details; Qualcomm FAQ | — | Not re-checked (developer.qualcomm.com unreachable; R3 already flagged it as search-summary only). |

### 2.5 Toolchain and repositories

| # | R3 claim | Status | My evidence |
|---|---|---|---|
| 37 | three r170 `KTX2Loader` transcodes ETC1S to **ASTC 4×4 first** (8 bpp) | ⚠️ **contradicted by the source** | `node_modules/three` 0.170.0, `KTX2Loader.js:650-760` [S]. The ASTC entry has `basisFormat: [ BasisFormat.UASTC ]` and `priorityETC1S: Infinity`. The ETC1S list is `FORMAT_OPTIONS.filter(opt => opt.basisFormat.includes(ETC1S)).sort(by priorityUASTC)`, giving BPTC → **ETC2** → ETC1 → DXT → PVRTC → RGBA32. On phones that expose `WEBGL_compressed_texture_etc`, opaque ETC1S becomes **ETC2 RGB, 4 bpp**: 50.7 → **6.3 MB**. Desktops with BPTC get BC7 at 8 bpp. UASTC (R3's "hero face" option) does go to ASTC 4×4. |
| 38 | X1 pipeline "`textureCompress` → KTX2 ETC1S" | ⚠️ minor | `@gltf-transform/functions` 4.5.1 `TEXTURE_COMPRESS_SUPPORTED_FORMATS = ["jpeg","png","webp","avif"]` [S, node_modules]. KTX2 needs the `@gltf-transform/cli` `etc1s`/`uastc` commands (not installed) plus the **KTX-Software `toktx`** binary. That is a new native build dependency. R3's table row 13 names `toktx/etc1s` correctly; §6 does not. |
| 39 | Libraries R3 relies on: licence and activity | ✅ | Shallow clones in `study/repos/vr3/`: Basis Universal **Apache-2.0**, last commit 2026-10-30; KTX-Software **Apache-2.0**, 2026-11-18; glTF-Transform **MIT**, 2026-10-16. From node_modules: three 0.170.0 MIT, meshoptimizer 1.3.0 MIT. All are active and compatible with a commercial web game (Apache-2.0 needs a NOTICE file). |

### 2.6 Recommendations

| # | R3 claim | Status | My evidence |
|---|---|---|---|
| 40 | G1 target "skinned triangles at r_wadi ≤ 60k" with a 50 % LOD beyond 5 m | ⚠️ overstated | From #8 [J from M]: a true 50 % LOD on the 2–3 LOD0 raiders beyond 5 m saves 16–25k → **69–78k**. The two LOD1 raiders stay at 11,033 each, because the real LOD1 is 67 %. Reaching ≤ 60k also needs LOD2 (15 %) from ≈13 m (−17k). And the 50 % level probably cannot be produced with the seam-safe settings (#9) unless A1 P6 welding comes first or the simplifier gets a looser error bound and unlocked borders (risk of texture tearing). |
| 41 | S1 includes `renderer.debug.checkShaderErrors = __DEV__` as hitch removal; A1 spikes 83/45/15 ms | ⚠️ inherited and refuted | V-audit_perf (A1 verifier) P13: `WebGLProgram.onFirstUse` waits for the link whatever the flag. The flag only gates the log and `LINK_STATUS` queries, so it has no effect on first-use stalls. Spike sizes were corrected there to 62–83 ms (ch5) and 23–27 ms (raid wave). The rest of S1 (pre-spawn, `initTexture`) stands. |
| 42 | D1: 1–2 s micro-benchmark in the first loading screen, cached | ⚠️ needs care [J] | A benchmark at load runs while GLB parsing, image decode and texture uploads compete for the same CPU and GPU. On Android, DVFS ramps clocks over seconds (Arm warns frame time is misleading under DVFS, via the Unity/Arm search summary). Use it only as a prior. Let runtime frame-interval percentiles (DR scale, p95) correct the tier within the first minute, and never time it with the unavailable timer query. |
| 43 | F1 class `apply_directly`, targets "60 default, 45 on 90 Hz, 30 battery when DR at floor 20 s" | ⚠️ | From #14 and #16 [M-sim] plus [J]. **(1)** Without changing `quality.js` so its target follows the cap (or the measured cadence), 45/30 fps floors the resolution in ≈10 s. The "DR at floor 20 s" trigger then latches the 30 fps mode with nothing able to release it. **(2)** Phones that hold 90 today would drop to 45. Default to uncapped 90 on 90 Hz panels while p95 ≤ 11.1 ms, and use 45 only as a fallback or battery option. **(3)** Use the tolerant rule or a rolling refresh estimate. Hit-stop in seconds is correct and is truly apply-directly (S). |

**Count:** 43 items checked, 25 confirmed, 18 with problems. Three items were not re-checked.

---

## 3. Details of the main refutations

### 3.1 Terrain: the measurement cannot see T1, and T1's branches cover few pixels

**Runtime-branch test.** `terrcost2.cjs` [M]: median of 11 frames at 1477×682, three runs. Values are cuts of terrain cost relative to the shipped shader; negative means slower.

| Beat | Ripples compiled out (`if(false)`) | Ripples behind a never-true runtime test (`tRk > 2.0`) | Ripples + sparkle compiled out |
|---|---|---|---|
| c1_ridge | 0.23 / 0.18 / 0.38 | 0.00 / 0.06 / 0.04 | 0.57 / 0.63 / 0.64 |
| r_wadi | 0.37 / 0.34 / 0.28 | −0.11 / 0.09 / 0.12 | 0.65 / 0.71 / 0.50 |
| c4_collapse | 0.37 / 0.36 / 0.32 | −0.16 / 0.00 / −0.11 | 0.61 / 0.71 / 0.68 |

So SwiftShader pays for code behind a false runtime condition. T1 as R3 wrote it, measured directly (`terrcost.cjs`, 3 runs [M]):
- sparkle branch: cut −0.30…+0.11;
- ripple radius 20 m: −0.25…+0.28;
- both (T1 medium): −0.38…+0.18.

That is no measurable saving: the tool cannot evaluate T1. R3's T1 test plan ("SwiftShader relative cost, `terrcost.cjs`") must be replaced by on-device frame time at fixed resolution.

**Which pixels would a GPU skip?** `terrcov.cjs` [M]: terrain drawn alone with a mask shader using the shipped conditions.

| Beat | Terrain share of screen | Terrain px with ripples active (`tRk > 0.002`) | … active and < 20 m | Terrain px < 26 m (sparkle region) |
|---|---|---|---|---|
| c1_ridge | 83.7 % | 75.1 % | 75.1 % | 88.1 % |
| r_wadi | 86.8 % | 82.2 % | 73.9 % | 97.7 % |
| c4_collapse | 100 % | 77.6 % | 75.4 % | 94.5 % |

Readings:
- In this third-person camera almost every visible terrain pixel is within 26 m.
- The `fwidth` term already kills ripples before 20 m in most places.
- So R3's "the sparkle runs on every fragment although it fades beyond 26 m" is true, but nearly all fragments are inside 26 m anyway.

**Projection [J from M].** Weights are SwiftShader's (mean of 3 terrcost2 runs): ripple block 26–35 % of terrain cost, sparkle/glint 29–35 %.

| T1 setting | Projected GPU saving (share of terrain shading) |
|---|---|
| Medium: ripples to 20 m + sparkle branch | c1 4 %, r_wadi 4 %, c4 3 % |
| Low: ripples off + sparkle branch | c1 31 %, r_wadi 34 %, c4 37 % (a visible feature loss) |

The SwiftShader-only overcharge (paying for skipped ripples on far pixels) is small, ≈1.2–1.3×, because 75–82 % of terrain pixels are inside the branch. So R3's broad reading ("terrain is probably the biggest per-pixel cost") survives as a hint. T1's promised gain does not.

**Corrected T1:**
- Low tier: ripples off (a uniform at 0).
- Medium: unchanged.
- Measure a noise-texture variant on device before claiming any gain.
- Impact: low–medium. Class: needs_experiment.

### 3.2 G1: the LOD ladder is 100 % → 64–89 % → 15 %, not 100 % → 20 % → 15 %
- The problem in fights is not that LOD1 starts late. LOD1 barely reduces anything (raider 67 %, leader 89 %).
- The pipeline comment explains why: with locked UV seams and a 0.5 % error bound, the simplifier stops at ≈60–70 %.
- Realistic route [J]:
  1. A1 P6 smooth-normal weld: −41–45 % vertices, confirmed by the A1 verifier.
  2. Regenerate LOD1/LOD2 on the welded mesh. With fewer seams, the simplifier can go lower.
  3. Consider LOD2 (15 %) from ≈13–20 m on medium after a visual check at 844×390. A 1.8 m figure at 20 m is ≈60 device pixels tall.
- Expected r_wadi result: ≈52–61k only with both steps; ≈69–78k with a 50 % step alone.

### 3.3 X1: better than R3 says
- Phones get ETC2 RGB at 4 bpp for ETC1S: −88 % GPU texture memory, not −75 %.
- A cheaper first step was suggested by the A1 verifier and missed by R3: camel, camelsit, tent and well at 512² save ≈16 MiB with no new loader.
- Download size of ETC1S is still unmeasured. Khronos says compressed files are "not guaranteed" to be smaller.

### 3.4 C1: rationale replaced, ordering made explicit
Do these in this order:
1. Per-file content hash in each manifest entry, used as `?v=`.
2. Only then `_headers` with `max-age=31536000, immutable` for `/assets/*` and `/chunks/*`, after confirming on Higgsfield that `_headers` applies behind the sign-in gate (Cloudflare line 50 caveat).
3. A Service Worker for offline play and for removing per-file 304 round trips.

Impact: medium for repeat starts on slow networks. The "15 MB re-download" claim is gone.

### 3.5 F1: the cap must be built together with the dynamic-resolution controller
`dynres30.mjs` output [M-sim]:
```
interval 16.7 ms (60 fps, GPU idle) tier medium: scale 5s:1 10s:1 20s:1 30s:1 60s:1 120s:1  pixelRatio 1.75
interval 22.2 ms (45 fps, GPU idle) tier medium: scale 5s:0.8 10s:0.6 20s:0.6 ...         pixelRatio 1.05
interval 33.3 ms (30 fps, GPU idle) tier medium: scale 5s:0.8 10s:0.6 20s:0.6 ...         pixelRatio 1.05
```

**This is a bug today, too.** An iPhone in Low Power Mode or under WebKit's aggressive thermal mitigation runs rAF at 30 fps (WebKit source). The game then shows ≈36 % of its pixels for no GPU benefit. That is a measurable quality loss for exactly the players who are already throttled.

**Fix:**
- `target = max(capInterval, measuredCadence)`;
- treat a cadence that is an exact multiple of the refresh with low tick time as "throttled, not slow";
- add a release path from battery mode.

---

## 4. Corrected recommendation table (for the synthesis)

| R3 id | R3 class / impact / effort | Verified class / impact | Change |
|---|---|---|---|
| F1 | apply_directly / high / S | **needs_adaptation / high / S–M** | Tolerant rule or rolling refresh estimate. `quality.js` target follows the cap (fixes iOS Low Power Mode today). 90 Hz: uncapped when it fits, 45 only as a fallback. Release path from 30 fps mode. Hit-stop in seconds: apply_directly, S. |
| T1 | needs_experiment / high / S | needs_experiment / **low–medium** | Ripples off on low (≈31–37 % of terrain shading [J from M]). Medium branches ≈3–4 %. Noise texture unmeasured. Test on device only; SwiftShader cannot evaluate it. |
| G1 | needs_experiment / medium / M | needs_experiment / medium / **M–L** | Premise corrected (LOD1 = 64–89 %). Weld first (A1 P6), regenerate LODs, then LOD2 earlier. The ≤ 60k target needs both. |
| X1 | needs_experiment / medium / M | needs_experiment / **medium–high** / M | ETC1S → ETC2 4 bpp on phones: 50.7 → 6.3 MB. Needs the `toktx` binary in the build. Do the 512² downsizing first. X2: follow Arm literally (bilinear + 2× aniso) as an A/B. |
| C1 | needs_adaptation / medium / M | needs_adaptation / medium / M | Rationale corrected (304 round trips, offline). Hashes **before** `immutable`. Check whether `_headers` applies behind the gate. |
| D1 | needs_adaptation / high / M | needs_adaptation / high / M | Drop GPU-ms telemetry (no timer query on phones). Benchmark only as a prior. A 30 fps cadence on iOS is a battery/thermal hint. |
| S1 | apply_directly / high / M | apply_directly / high / M | Remove `checkShaderErrors` from the "why". Pre-spawn and `initTexture` stand. `useWorkers` is minor and unmeasured. |
| E1 | needs_experiment / medium / S | needs_experiment / medium / S | Chrome Android uses the on-tile implicit resolve when the driver supports it (Chromium source). Safari unknown. |
| N1 | not_suitable | not_suitable (agree) | — |
| P3G | apply_directly / medium / S | apply_directly / medium / S (agree) | — |

---

## 5. Sources used in this verification

**Browser and engine source:**
- WebKit `AnimationFrameRate.cpp` / `.h`: https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/graphics/AnimationFrameRate.cpp · https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/graphics/AnimationFrameRate.h
- WebKit `Page.cpp`: https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/Page.cpp
- WebKit `UnifiedWebPreferences.yaml`: https://github.com/WebKit/WebKit/blob/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml
- Local copies of all of the above in `study/vr3src/`.
- Chromium `drawing_buffer.cc`: https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/platform/graphics/gpu/drawing_buffer.cc (local copy in `study/vr3src/`).
- three.js r170 `KTX2Loader.js` (local `node_modules/three` 0.170.0, lines 650–760): https://github.com/mrdoob/three.js/blob/r170/examples/jsm/loaders/KTX2Loader.js
- three.js r170 `WebGLProgram.js:1042`: https://github.com/mrdoob/three.js/blob/r170/src/renderers/webgl/WebGLProgram.js

**Compatibility data (MDN browser-compat-data):**
- https://github.com/mdn/browser-compat-data/blob/main/api/PressureObserver.json
- https://github.com/mdn/browser-compat-data/blob/main/api/GPU.json
- https://github.com/mdn/browser-compat-data/blob/main/api/EXT_disjoint_timer_query_webgl2.json

**Platform documentation:**
- Cloudflare docs source: https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/docs/workers/static-assets/headers.mdx (rendered: https://developers.cloudflare.com/workers/static-assets/headers/)
- Arm Vulkan SDK multisampling tutorial: https://github.com/ARM-software/vulkan-sdk (local clone `study/repos/vr3/vulkan-sdk`, `doxygen/tutorials/multisampling.dox:32`)
- glTF-Transform `textureCompress` formats (local 4.5.1 typings): https://gltf-transform.dev/modules/functions/functions/textureCompress

**Libraries (licence and activity checked by shallow clone):**
- https://github.com/BinomialLLC/basis_universal
- https://github.com/KhronosGroup/KTX-Software
- https://github.com/donmccurdy/glTF-Transform

**Read through search summaries only** (WebFetch could not resolve these hosts in this session):
- Android optimization tips: https://developer.android.com/games/optimize/optimization-tips
- Android textures: https://developer.android.com/games/optimize/textures
- Arm 2018 slides: https://www.slideshare.net/OwenWu/mobile-graphics-optimization-guides
- Unity profiling guide: https://unity.com/how-to/best-practices-for-profiling-game-performance
- PUBG Mobile: https://www.pocketgamer.biz/interview/81247/pubg-mobile-co-developer-discusses-optimising-unreal-for-thousands-of-phone-types/ · https://gdcvault.com/play/1029294/LIGHTSPEED-STUDIOS-Developer-Summit-PUBG
- Diablo Immortal: https://gdcvault.com/play/1029299/Rendering-Lights-and-Shadows-on
- Sky App Store story: https://apps.apple.com/us/story/id1465180456
- WebKit storage policy: https://webkit.org/blog/14403/updates-to-storage-policy/
- Chrome 125 / Compute Pressure: https://developer.chrome.com/release-notes/125

**Internal:**
- A1 verifier: `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/V-audit_perf.md` (P13 and P5 refutations, KTX2 cheap step, spike sizes).

---

## 6. Limits of this verification
- **No phone.** All runtime numbers are headless Chromium with SwiftShader:
  - the coverage shares (§3.1) are geometric facts of the camera and shader, so they transfer;
  - the cost weights used in the projection do not transfer exactly (SwiftShader's relative op costs differ from GPU), hence [J from M].
- **Simulations.** The frame-cap and dynamic-resolution results are simulations: capsim models rAF timing, and `dynres30.mjs` runs the real `quality.js` with synthetic frame times. Whether Android Chrome changes its rAF rate mid-session (battery saver, adaptive panels) is plausible but **not verified** on a device. The fix is cheap either way.
- **Unreachable hosts.** In this session WebFetch could not resolve developers.cloudflare.com, bugs.webkit.org or developer.chrome.com, so these hosts would have to be allowed in the session's network settings. I used the GitHub-hosted sources of the same documents (Cloudflare docs repo, WebKit and Chromium source, MDN compat data) and search summaries. I did not open WebKit bug 215745 itself; the WebKit source code establishes the behaviour.
- **Higgsfield.** I did not read Higgsfield's Worker, so whether `_headers` applies behind the sign-in gate remains open.
- **Not re-run.** I did not re-run A1's CPU, heap or load probes; I relied on V-audit_perf for those. I did not test a noise-texture terrain variant.
