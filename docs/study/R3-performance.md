# R3: Mobile 3D performance practices for هيبة الصحراء ١٨٩٩ (three.js r170 / WebGL2)

Role: software and graphics performance engineer for mobile. Date: 2026-11-21.
Code read in my own copy, `/home/user/lw/study_perf_r` (made with `mkws.sh study_perf_r`). I did not edit, build for, or deploy the game. My probes live in `/home/user/lw/study_perf_r/game/.cache/r3/` and `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/r3perf/`.

**Labels used throughout**
- **[M]**: measured by me. The command and the numbers are given.
- **[A1-M]**: measured by the teammate audit `A1-current-performance.md` (same build). I reuse those numbers and did not re-run them.
- **[S]**: reported by a source. Numbered links are in §11.
- **[J]**: my engineering judgement.
- **NATIVE-ONLY**: a practice that cannot be done from a web page.

**Emulation warning.** No phone was available. Every runtime number here comes from headless Chromium with SwiftShader, a CPU software rasteriser, on a shared Xeon VM, with mobile emulation (844×390, DPR 2, Android user agent). SwiftShader numbers are useful only as **relative** comparisons inside one run. They are not phone frame times. The owner's iPhone 15 Pro Max (A17 Pro, 8 GB) is a flagship, so "it runs fine for me" says nothing about mid-range Android or 2019–2021 iPhones. Those remain the performance target.

---

## 1. Executive summary

**Where we stand [M + A1-M + J].** The renderer already follows most of the rules that top mobile games use:
- one pass, no post-processing, no shadow maps;
- a fixed set of 4 lights;
- no `discard` in opaque materials;
- the sky drawn after opaque geometry;
- instanced swarms, meshopt geometry, LOD1/LOD2 for humanoids;
- about 1.0 MP internal resolution on medium, plus dynamic resolution.

Draw calls are 30–59 and triangles 79k–189k at the heaviest moments [M]. That is inside the 120-call and 250k-triangle budgets. The architecture is sound. **Do not migrate to WebGPU and do not rewrite.**

**Two new facts this study measured:**
1. **Pixels are dominated by the terrain shader. Triangles are dominated by skinned characters.**
   - In SwiftShader, the terrain accounts for **56–72 %** of the frame's raster time [M, relative].
   - The custom terrain shader costs **4.5–5.0×** a plain Lambert on the same geometry.
   - Dropping its ripple-normal and sparkle terms cuts the terrain's shading cost by about **68 %** in all three scenes tested.
   - Skinned humanoids are **39–58 %** of all triangles in the combat and crowd scenes. In raid wave 3 that is 94k of 162k.
2. **The frame loop is not ready for real phone displays.**
   - There is no frame cap, so a 120 Hz Android phone renders up to 120 fps.
   - The naive fix, "skip if less than 16.7 ms has passed", would make pacing **worse**. A simulation gives 38–46 fps with alternating 16.7/25 ms or 16.7/33 ms frames [M, simulation].
   - Hit-stop is counted in **loop ticks** (`systems/juice.js:122`). The same 3-tick hit-stop lasts 25 ms on a 120 Hz phone, 50 ms at 60 fps and 100 ms in iOS Low Power Mode, where Safari forces 30 fps [S31].

**Top recommendations (details in §6)**

| # | Change | Why | Effort |
|---|---|---|---|
| F1 | Frame cap with refresh detection (render every k-th vsync), a 30 fps "battery" mode, and hit-stop in seconds, not ticks | Pacing, battery and heat on 90/120 Hz Android; correct combat feel at 30 fps | S |
| T1 | Terrain shader LOD: distance-branch the sparkle; a per-tier ripple radius; one shared noise texture instead of about 11 hash-noise evaluations | Biggest per-pixel cost in the game. It lets dynamic resolution stay high on fill-bound phones | S–M |
| G1 | A 50 % LOD for non-hero humanoids at close combat range, plus welding the split normals (A1 P6) | Skinned vertices dominate geometry in fights | M |
| X1 | KTX2/Basis textures. Measured: 50.7 MB → 12.7 MB of GPU texture memory (ASTC 4×4 target) | iOS per-tab memory kills, upload hitches | M |
| C1 | Per-file content-hash URLs, long-lived `Cache-Control: immutable` via `_headers`, and a small Service Worker | Today every asset is re-validated on each visit and all 15 MB are re-downloaded after any asset build | S–M |
| D1 | Real device tiering (GPU string, memory, 1–2 s micro-benchmark) and on-device telemetry (A1 P5) | PUBG Mobile reports more than 22,000 device models, over 55 % low-end [S20]. We are blind without data | M |

Also apply directly: A1's P1 (prefetch the right group), P2 (stream music), P3 (pre-warm spawns), P9 (context-loss UX).

**What not to do now [J].** These would add risk without fixing a measured bottleneck:
- WebGPU / `WebGPURenderer` (§7);
- OffscreenCanvas plus moving the renderer to a worker;
- BatchedMesh or geometry merging (we are at 30–59 calls);
- cascaded or any shadow maps;
- post-processing.

---

## 2. What top mobile games and GPU vendors do (sourced), and whether it transfers to the web

### 2.1 Device scaling and tiering
- **PUBG Mobile** (Lightspeed/Tencent, GDC 2023, Fan Zhang) [S20]:
  - a "multi-level performance optimization strategy" across more than 22,000 phone models, over 55 % of them low-end;
  - supports phones "from ten years ago" to current.
  - Note: I could read only the session listing and a press summary; GDC Vault and pocketgamer.biz were not reachable from here.
- **Sky** (thatgamecompany) [S24]:
  - Apple's story: assets "automatically scale in resolution, with graphical detail adapting on the fly to maximise performance on whatever hardware you have";
  - built on a custom Metal engine with care for battery life.
  - A 2026 GDC talk recap describes environment lighting computed on the **CPU** into a player-centred cube map, to keep that load off the busy GPU (secondary source).
- **Unity Adaptive Performance / Android ADPF** [S5, S6, S46]: change quality *proactively* from thermal and frame-time feedback, stepping down before throttling hits.
- **Transfer to web:**
  - Tiering itself transfers fully.
  - The inputs are weaker on the web:
    - Safari reports "Apple GPU" for every device [S43].
    - `navigator.deviceMemory` is Chromium-only and bucketed [S44].
    - There is no thermal API (§2.3).
  - So a web game must lean more on **measured frame time** and a short **in-game benchmark** [J].

### 2.2 Frame rate targets and pacing
- **Android Frame Pacing (Swappy)** [S7]: uneven frame times (for example 33/16/49 ms) read as stutter. At 30 fps on a 60 Hz panel, each frame should stay exactly two refreshes. Swappy uses presentation timestamps and fences to do this. **NATIVE-ONLY.** The web has no presentation-time API, only `requestAnimationFrame`.
- **Unity guidance** [S19]:
  - Unity defaults to 30 fps on mobile.
  - "Instead of pushing the limits of your device at 60 fps, consider running at 30 fps as a compromise."
  - Use only about **65 % of the frame budget** so the chip can cool: about 11 ms at 60 fps, about 22 ms at 30 fps.
- **Browsers:**
  - Chrome runs rAF at the panel rate (90/120 Hz on many Android phones).
  - Safari caps page rendering at about 60 fps by default ("Prefer page rendering updates near 60fps" flag) [S30].
  - **Safari throttles rAF to 30 fps in iOS Low Power Mode** on purpose [S31].
- **Transfer:** the goal transfers; the mechanism does not. On the web we can only *choose which rAF callbacks to render*. §4.4 shows that the choice of rule decides whether pacing is perfect or juddery [M].

### 2.3 Thermal throttling and battery
- **ADPF Thermal API** (Android 11+) [S5]:
  - `getThermalHeadroom()` gives 0..1, where 1 is severe throttling;
  - do not call it more than once per 10 s;
  - suggested reactions: "reduce the frame rate, lower fidelity".
  - **NATIVE-ONLY.** It could reach JS only through a native wrapper (TWA/Capacitor plugin) [J].
- **Compute Pressure API** (Chrome 125+) [S32]: CPU only, and **not exposed on Android**. Useless for phones.
- **iOS:** no web thermal or battery signal. Low Power Mode shows up indirectly as a 30 fps rAF [S31].
- **Transfer [J]:**
  - Cap the frame rate (F1).
  - Keep the GPU frame inside about 65 % of the budget on mid-tier phones.
  - Use the long-term frame-time trend as a thermal proxy: if p95 rises over minutes at fixed content, step down.

### 2.4 Lighting and shadows on tile-based GPUs
- **Genshin Impact** (Unite 2020, Zhenzhong Yi) [S21]:
  - separate console and mobile pipelines;
  - on console, cascaded shadows cost draw calls and passes;
  - they cache cascades: the near 4 every frame, the far 4 spread over frames, each refreshed at least once every 8 frames.
  - **Effectively NATIVE-ONLY** at that scale.
- **Diablo Immortal** (GDC 2023, Hao Wu, NetEase) [S22]: "There is always a restriction on the use of lights and shadows in mobile games, due to limited computing ability". The talk is about getting multiple dynamic lights and shadows within mobile memory and performance limits.
- **Transfer to us [J]:**
  - Our choice (4 fixed lights, **blob shadows only**, no shadow maps) is exactly what a web game on mid-range phones should do.
  - A shadow map would re-draw every skinned character into a depth pass. That is the geometry we already have most of (§4.2).
  - Keep it. Revisit only for a `high`-tier "hero-only" contact shadow, if telemetry ever shows headroom.

### 2.5 Overdraw, discard, alpha test and blending on TBDR GPUs
- **Apple:**
  - TBDR "shading only the visible primitives" [S1].
  - WWDC20 [S2]: draw "first, opaque. Second, alpha test, discard or depth feedback", then translucent.
  - A11+ improved discard performance [S1].
- **Arm Mali:**
  - `discard`, alpha-to-coverage and shader-written depth force late Z, which also disables Forward Pixel Kill [S8, S9, S10].
  - Blending disables early-ZS and FPK for those fragments.
- **Qualcomm Adreno** [S17]: `discard` gets no LRZ benefit and falls back to full-resolution Z. On A5x and newer, sorting matters less thanks to LRZ.
- **Imagination PowerVR** [S18]: "Do not use discard"; order opaque → alpha-tested → blended.
- **Google** [S3]: "a `discard` instruction within a shader automatically disables Early-Z. If the `discard` instruction is not essential, remove it."
- **Transfer:** fully applicable to WebGL; the browser does not change this.
- **Our status [A1-M]:**
  - about 1.7–2.05 shaded layers per pixel;
  - every `discard` sits in blended, depth-write-off materials;
  - opaque materials have none.
  - Done. The risk is **phase 3** (task #58: plants, clouds, a well). Alpha-tested foliage cards are the classic way to lose this.

### 2.6 Anti-aliasing on tile memory
- **Arm** [S13]: with the multisampled buffer kept on-tile, "4x MSAA practically 'free' (typically 1-2 % speed hit)" on Mali.
- **Apple** [S1]: "Apple GPUs have an efficient MSAA implementation".
- **Arm forum caveat** [S13 search notes]: MSAA raises raster cost. 1.2× resolution can sometimes beat 4× MSAA.
- **Web caveat [J]:** in WebGL the browser decides how the default framebuffer's MSAA is resolved. Whether Chrome-Android or Safari keep it on-tile is not documented in anything I could reach. **Needs a device experiment.**

### 2.7 Textures
- **Google** [S3]: ASTC cuts texture memory "by a factor of up to 8x compared to uncompressed formats".
- **Khronos KTX2 / Basis Universal** [S41]:
  - ETC1S gives "significantly smaller transmission and memory sizes than JPEG and PNG";
  - the data is transcoded at load time to the device's native format.
- **three r170 `KTX2Loader`** [S26, source read]: ETC1S is transcoded to **ASTC 4×4 first** when supported (priority 1), then BC7, then ETC2/ETC1. So on most phones an opaque ETC1S texture costs 8 bits per pixel, not 4.
- **Filtering** [S14]:
  - "Bilinear + 2x Anisotropic most of the time will look and perform better than Trilinear + 1x Anisotropic";
  - anisotropic filtering "can be very expensive in terms of both filtering cycles and memory bandwidth".
- **Transfer:** fully applicable through KTX2 (§4.1).

### 2.8 Meshes, LOD and impostors
- **Google/Arm geometry guide** [S4]:
  - "Keep triangles above 10 pixels in area";
  - avoid long, thin triangles;
  - LOD steps of about **50 % per level**;
  - 16-bit indices (at most 65,535 vertices per mesh) for compatibility;
  - "Vertices are very expensive on mobile platforms."
- **Arm Mali (IDVS)** [S15]: keep position data in its own tightly packed buffer region. three/glTF already store attributes separately.
- **meshoptimizer** [S42]: the JS decoder runs at "1-3 GB/s on modern desktop computers" with SIMD. It reduces download size, not runtime cost.
- **Impostors** (octahedral or billboard captures of many view angles) [S45]: the standard far-LOD for crowds and props. It needs a baker and atlas; it is not built into three.js.

### 2.9 Shader compilation hitches
- **KHR_parallel_shader_compile** [S25]:
  - lets the page poll `COMPLETION_STATUS` without blocking;
  - supported in Chrome and in iOS Safari since 14.5; Firefox does not support it;
  - WebKit bug 251514 says Safari exposes it but compiles can still block.
- **three r170** [S26, source read]: `compileAsync` builds every program in the scene graph and, with the extension, waits until each reports ready. Without it, "It may cause a stall when it's first used" (`WebGLProgram.js:1041`).
- **Chrome** caches program binaries (memory and disk) through the GPU process [S39]. Repeat visits relink much faster. Mozilla measured 60–200 ms per program without a binary cache vs under 1 ms with it (analogous data, Firefox).
- **Transfer [J]:**
  - Pre-warm every material that can appear (we do this at level load).
  - Make sure actors spawned later are also warmed (A1 measured links at the first sword hit, the first rifle aim and the beacon).
  - Keep the program count low (we use 18–24 per chapter [M]).

### 2.10 Memory and context loss on iOS
- **WebKit bug 300782** (Oct 2025) [S33]: texture-heavy WebGL pages are killed under memory pressure and reloaded, sometimes in a loop.
  - iOS caps memory per tab, not by physical RAM.
  - Other reports: backgrounded game tabs are evicted and cold-reload on return; "WebGL: context lost" after backgrounding (bugs 262628, 261331, 289601).
- **There is no JS signal** for "you were killed for memory" [S33]. The only defence is a smaller footprint (A1 estimates about 250 MB at the end of the story; P2 alone removes about 90–100 MB).

### 2.11 Loading and caching
- **Cloudflare Workers static assets** [S35]:
  - default `Cache-Control: public, max-age=0, must-revalidate` plus an `ETag`;
  - can be overridden with a `_headers` file in the asset directory.
- **web.dev** [S36]:
  - the Service Worker Cache is separate from the HTTP cache;
  - cache-first suits versioned or immutable assets;
  - immutable URLs skip freshness checks.
- **Safari** [S37]: script-writable storage, which reports say includes service-worker caches, can be cleared after 7 days without interaction unless the site is added to the Home Screen. Home Screen web apps get the same quota as the browser (Safari 17+).

### 2.12 Workers and OffscreenCanvas
- WebGL in OffscreenCanvas works on iOS Safari 17+ and Chrome [S34]. three.js documents the setup [S34].
- The UI (Arabic DOM HUD, menus) and input would stay on the main thread with message passing [J].

### 2.13 Draw-call overhead on the web vs native
- In Chrome, WebGL calls go through a command buffer to the GPU process, where the real driver calls happen [S40].
- Firefox once measured its index validation as a main bottleneck: 15 fps with validation, 17 without, 21 with native GL [S40].
- Rough community targets for mobile web are 100–200 draw calls (PlayCanvas guidance, via search).
- `BatchedMesh` falls back to a slower loop without `WEBGL_multi_draw`, and forum reports show regressions [S27].
- **Transfer [J]:** at 30–59 calls, our submission is about 0.5 ms on the Xeon [A1-M, §3.4 there]. Draw calls are not our problem.

### 2.14 What does not transfer (NATIVE-ONLY, or unavailable on the web)
- Explicit tile load/store actions and render-pass control (Vulkan/Metal) [S3, S12]. WebGL decides this per framebuffer; for us one pass with a clear is already the ideal case.
- Thermal headroom (ADPF), sustained-performance mode, and CPU core affinity [S5].
- Frame pacing through presentation timestamps (Swappy) [S7].
- Vulkan-specific savings such as resource aliasing (CoD Warzone Mobile) [S23].
- Hardware ray tracing and visibility buffers (Diablo Immortal on Android) [S22].
- Offline shader pipeline caches and precompiled shader variants (WebGL compiles GLSL at runtime; only the browser's own binary cache helps) [S39].
- Real GPU names on iOS [S43].

---

## 3. Our architecture against those practices (code read, file:line in my copy)

Paths are relative to `/home/user/lw/study_perf_r/game/src`.

| Area | What the code does | Evidence |
|---|---|---|
| Frame loop | One tick and one render per rAF. No cap. dt clamped to 1/240…1/20. Intervals over 250 ms are treated as 16.7 ms | `core/loop.js:50-56` |
| Dynamic resolution | 1 s medians. Step down 0.1 after 2 slow s, up after 5 good s, with back-off. Floor 0.6. Pixel ratio only | `core/quality.js:38-60` |
| Tiers | iOS → medium. Android → low if `deviceMemory ≤ 3`, else medium. Desktop → high. No GPU string, no benchmark | `core/quality.js:18` |
| Renderer | `antialias: !mobileUA`, `stencil: false`, `powerPreference: 'high-performance'`, NoToneMapping, no shadow map | `core/game.js:76-84` |
| Context loss | `preventDefault`, stop loop, save, emit `gl:lost`. No listener shows UX | `core/game.js:102-103` (A1 §4.5) |
| Warm-up | `G.loop.tick` plus `renderer.compileAsync(scene, camera)` before fade-in. Next chapter prefetched in background | `systems/director.js:349-353` |
| Textures | GLB WebP → RGBA8 + mips. `anisotropy = min(4, max)`. Never released | `core/assets.js:58,123` |
| Mesh pipeline | meshopt, quantize (humanoids), weld (static only), LOD1 about 20 %, LOD2 about 15 % (far crowds), WebP at 82 quality | `tools/assets.mjs:462-531` |
| Humanoid LOD | LOD1 beyond 18 m × tier scale (0.5/0.7/1), LOD2 beyond 50 m × scale, half-rate animation beyond 40 m | `actors/humanoid.js:149-158, 505-510` |
| Terrain | 16 near chunks (frustum-culled) + far skirt. Lambert + `onBeforeCompile` with hash-noise colour, ripple normals within 36 m, sparkle and glint on every fragment | `world/terrain.js:94-163` |
| Scatter | One InstancedMesh per kind, `frustumCulled = false`, vertex sway | `world/props.js:236-292` |
| Combat feel | `juice.hitStop(frames)` counts **loop ticks** | `systems/juice.js:4,121-124` |
| Caching | Assets fetched with `?v=<manifest.generated>`: one global version for all files. Manifest `no-cache`. No `_headers`, no Service Worker in `app/public` | `core/assets.js:38-46`; `ls app/public` |
| Stage | `renderer.setSize` on every `resize` and `visualViewport` resize | `core/stage.js:21-37` |
| Loading off-thread | GLTFLoader uses `ImageBitmapLoader` (off-thread image decode) except Safari < 17. MeshoptDecoder runs on the main thread (r170 has `useWorkers`, not used) | three `GLTFLoader.js:2591`; `meshopt_decoder.module.js` |

---

## 4. New measurements (this study)

### 4.1 Texture memory by GPU format [M]
Command: `node .cache/r3/texdims.mjs app/public/assets/models` (gltf-transform + sharp, read-only on the GLBs).

- 20 textures. All are **opaque** (no alpha):
  - 1024²: camel, camelsit, dhari, mani, tent, well;
  - 512²: the other 14.
- Embedded WebP total ≈ **1.29 MB** (sum of the image sizes printed).

| GPU storage (with mips, ×4/3) | Total if all resident |
|---|---|
| RGBA8 (today) | **50.7 MB** (matches A1's 50.7 MB) |
| 8 bpp: ASTC 4×4, which three r170's KTX2Loader picks first for ETC1S, or BC7 | **12.7 MB** (−75 %) |
| 4 bpp: ETC2 RGB / BC1, if the transcode target were forced | 6.3 MB (−88 %) |

- Transcoder cost [M]: `basis_transcoder.wasm` is 527 KB raw / **245 KB gzip-9**, and the JS is 15 KB gzip. It downloads once and is then cached.
- Download trade-off [J, not measured; no Basis encoder is installed here]: ETC1S files are often somewhat larger than WebP at equal quality (Basis README: about 0.3–3 bits per pixel [S41]). Expect +0–0.6 MB on the 1.29 MB of textures, plus about 0.26 MB of transcoder. In return: −38 MB of GPU memory, no main-thread WebP decode, and no runtime mip generation.

### 4.2 Scene census at the heavy beats [M, emulation]
Command: `node .cache/r3/census.cjs`, which writes `.cache/r3/census.json`.

Setup:
- private dev harness build (`node tools/build.mjs --dev --tag r3`), `?m=play&test=1&q=medium`;
- each chapter beat started through the director, then 120–600 fixed ticks.

What it records:
- triangles per category for objects that pass a frustum test (same test as three);
- `renderer.info` after one render;
- the CPU cost of `scene.updateMatrixWorld()`.

Check: category sums match `renderer.info` within 0.3 % (raid: 162,697 vs 162,299).

| Beat | Draw calls | Triangles | Skinned visible | Skinned tris (share) | Terrain tris (share) | Scatter tris | Objects / bones | Programs | `updateMatrixWorld` ms (Xeon) |
|---|---|---|---|---|---|---|---|---|---|
| cold open `c0_walk` | 59 | 102,876 | 8 | 39,918 (39 %) | 23,808 (23 %) | 8,585 | 395 / 192 | 24 | 0.06 |
| ch1 `c1_ridge` | 30 | 78,886 | 1 | 22,657 (29 %) | 27,008 (34 %) | 9,427 | 309 / 120 | 21 | 0.05 |
| ch2 `c2_storm` | 31 | 112,011 | 2 | 24,515 (22 %) | 30,208 (27 %) | 6,313 | 301 / 120 | 18 | 0.04 |
| ch3 `c3_wolves` | 39 | 184,632 | 4 | 71,803 (39 %) | 30,208 (16 %) | 6,313 | 262 / 96 | 22 | 0.03 |
| raid `r_wadi` (wave 3) | 45 | 162,299 | 6 | **94,058 (58 %)** | 20,608 (13 %) | 7,797 | 459 / 192 | 21 | 0.07 |
| raid `r_duel` | 38 | 111,079 | 3 | 49,402 (44 %) | 20,608 (19 %) | 7,797 | 496 / 216 | 19 | 0.07 |
| ch4 `c4_collapse` | 41 | 189,301 | 6 | 82,213 (43 %) | 43,008 (23 %) | 8,585 | 362 / 144 | 23 | 0.05 |
| ch5 `c5_signal` | 41 | 115,448 | 4 | 62,592 (54 %) | 23,808 (21 %) | 8,585 | 387 / 192 | 24 | 0.05 |

Readings:
- **Skinned humanoids are the main vertex workload in every fight and crowd scene.**
  - In raid wave 3, 6 visible fighters carry 94k triangles, about 15.7k each. At close combat range they are all at LOD0, because LOD1 starts at 12.6 m on medium.
  - Their vertex counts are 1.4–2.0× the triangle count because of split normals [A1-M].
  - On a phone, every one of those vertices is skinned per frame.
- **Scatter is negligible today**: about 300–400 instances, 6–9k triangles. So `frustumCulled = false` on scatter costs nothing now.
- **The scene graph is small.** 262–496 objects; `updateMatrixWorld` takes 0.03–0.07 ms per frame on this core (×6 ≈ 0.4 ms on a low-end phone [J]). It is not worth optimising.
- **Draw calls (30–59) and programs (18–24) are low.** Nothing to batch.

### 4.3 Terrain shader cost relative to the frame [M, SwiftShader, relative only]
Command: `node .cache/r3/terrcost.cjs`.

Method:
- the same beats;
- one frame at medium resolution (1477×682);
- wall time of `render` plus a 1-pixel `readPixels` to force completion, median of 7.

Variants:
- (a) as shipped;
- (b) terrain drawn with a plain `MeshLambertMaterial`;
- (c) terrain hidden;
- (d) ripple branch removed;
- (e) ripple branch and sparkle/glint removed.

Second run (a first run gave the same picture: terrain share 58–72 %, custom/plain 3.0–5.0×):

| Beat | (a) shipped ms | (b) plain terrain | (c) no terrain | Terrain share of frame | Terrain custom / plain | (d) no ripples | (e) no ripples, no sparkle | Terrain cost cut by (e) |
|---|---|---|---|---|---|---|---|---|
| ch1 `c1_ridge` | 294.9 | 136.7 | 97.2 | **67 %** | **5.0×** | 220.3 | 161.0 | −68 % |
| raid `r_wadi` | 337.3 | 189.6 | 147.0 | **56 %** | **4.5×** | 292.5 | 208.0 | −68 % |
| ch4 `c4_collapse` | 357.3 | 183.4 | 135.7 | **62 %** | **4.7×** | 282.7 | 206.9 | −68 % |

How to read this:
- SwiftShader runs shaders on CPU SIMD. A phone GPU has far more ALU throughput and, on Apple, PowerVR and Mali FPK, removes hidden opaque fragments [S1, S8]. The **absolute** milliseconds mean nothing for phones.
- The **ratio** is a strong hint that the terrain fragment shader is the most expensive thing per pixel in this game [J, medium confidence]. It covers most of the screen in a desert game.

Code facts (`world/terrain.js:100-143`):
- Per near fragment, the shader evaluates about 11 value-noise calls of 4 hashes each (colour 2, gravel 1, cloud shadow 1, ripples 7), plus 3 `cos`, 2–3 `pow`, `fwidth`, and a `pow(…, 24.0)` glint.
- The sparkle/glint block runs for **every** terrain fragment, although it fades to zero beyond 26 m. There is no early-out.
- The hashes operate on world coordinates ×24 and ×70, so they need highp. That is slower on Mali, where mediump is fp16 [S16].

Caveat [J]: in variant (e) the multiply by 0.0 may not let every compiler remove the glint's hash work. The cut is the same in all three scenes, which suggests it was removed here.

### 4.4 Frame-cap strategies on real refresh rates [M, simulation, not a browser]
Command: `node r3perf/capsim.mjs`.

Model:
- rAF timestamps at the panel's vsync with ±0.25 ms jitter;
- reports which vsyncs get a new frame;
- ms × share = frame-interval histogram.

| Panel / target | No cap | "naive" `elapsed ≥ 1000/target` | "tolerant" `elapsed ≥ 1000/target − vsync/2` | "every k-th vsync", k = round(Hz/target) |
|---|---|---|---|---|
| 60 Hz / 60 | 60 fps, 16.7 ms ×100 % | **38 fps**, 33.3 ms ×57 % / 16.7 ×43 % | 60, 16.7 ×100 % | 60, 16.7 ×100 % |
| 60 Hz / 30 | 60 | **23 fps**, 50 ×59 % / 33.3 ×41 % | 30, 33.3 ×100 % | 30, 33.3 ×100 % |
| 90 Hz / 60 | 90 | 45, 22.2 ×100 % | **57 fps, 22.2 ×57 % / 11.1 ×43 % (judder)** | 45, 22.2 ×100 % |
| 90 Hz / 30 | 90 | 25 (judder) | 30, 33.3 ×100 % | 30, 33.3 ×100 % |
| 120 Hz / 60 | 120 | **46 fps**, 25 ×59 % / 16.7 ×41 % | 60, 16.7 ×100 % | 60, 16.7 ×100 % |
| 120 Hz / 30 | 120 | 26 (judder) | 30, 33.3 ×100 % | 30, 33.3 ×100 % |
| 144 Hz / 60 | 144 | 48, 20.8 ×100 % | 72, 13.9 ×100 % | 72, 13.9 ×100 % |

Conclusions:
- The obvious cap ("skip if less than 16.7 ms passed") **halves smoothness** on every panel, because rAF timestamps jitter around the threshold.
- The robust rule is **"render every k-th vsync, k = round(refreshHz / targetFps)"**, with the refresh measured from median rAF intervals.
- On 90 Hz panels, 60 fps cannot be paced evenly. The real choices are 45 (even) or 90 (uncapped).
- A1's P4 ("skip when less than about 15 ms has passed") behaves like the every-k-th rule at 60/90/120 Hz. Write it as k-th vsync anyway: it is explicit, and it also covers 30 fps mode and 144 Hz.

### 4.5 Frame-rate-dependent combat timing [M, code]
- `juice.hitStop(frames)` freezes the combat clock for N **loop ticks** (`systems/juice.js:121-124`).
- Values: hit 3, counter 4, taken 3, parry 2 (`systems/combat.js:100`).

| Tick rate | 3-tick hit-stop | 2-tick parry stop |
|---|---|---|
| 120 fps (Android 120 Hz, uncapped today) | 25 ms | 17 ms |
| 60 fps (design) | 50 ms | 33 ms |
| 30 fps (iOS Low Power Mode [S31] / a future battery mode) | 100 ms | 67 ms |

- The parry window is 0.18 s (`combat.js:84`). That is 10.8 frames at 60 fps and 5.4 at 30: still playable at 30, but input is sampled up to 33 ms late [J].

---

## 5. Practice → our code: done / missing / not applicable

Status key:
- ✅ done
- 🟡 partly done
- ❌ missing
- ➖ not applicable or not worth it now

Each gain is labelled [J] unless a measurement is cited.

| # | Practice (source) | Status | Our evidence | Concrete change | Expected gain |
|---|---|---|---|---|---|
| 1 | 30/60 caps, even pacing (Swappy, Unity) [S7, S19] | ❌ | `loop.js:50-56` renders every rAF | F1: k-th-vsync cap, 60 default, 30 "battery" mode, 45 on 90 Hz | About half the frames on 120 Hz phones; even pacing on phones that cannot hold 90/120 [M sim]. Battery and heat effect: measure on device |
| 2 | Frame-rate-independent game feel | ❌ | `juice.js:122` ticks | Hit-stop in seconds (ticks × 1/60 s), so tests stay deterministic | Same feel at 30/60/120 [M code] |
| 3 | Budget about 65 % of the frame for thermal headroom [S19] | ❌ | target is 16.7 ms, step-down at 1.3× (21.7 ms) | With F1, aim the dynamic quality at ≤ 11 ms GPU on medium; add a slow trend detector | Fewer late-session slowdowns [J] |
| 4 | Thermal API (ADPF) [S5] | ➖ NATIVE-ONLY | — | Only via a wrapper plugin (see the distribution study); use frame-time trend instead | — |
| 5 | Device tiering with real signals (PUBG, Sky) [S20, S24] | 🟡 | `quality.js:18` (UA + `deviceMemory`) | D1: GPU string (Android), memory, cores, 1–2 s benchmark in the first loading screen, override table fed by telemetry | Right tier from frame 1. Today iOS 2019 and 2024 phones get the same tier |
| 6 | Dynamic resolution [S24] | 🟡 | fill-only lever, floor 0.6 | Levers by cause: GPU-bound → resolution, then terrain detail; CPU or vertex-bound → animation rate, LOD distances, particles; last resort → 30 fps (A1 P10) | Stops "blur for nothing" on vertex/CPU-bound phones [A1 sim] |
| 7 | Few lights, no shadow maps, blob shadows (Diablo Immortal, Genshin cost) [S21, S22] | ✅ | ARCH §1, `sky.js:93-94`, `props.js:484` | Keep. Two always-on point lights cost every Lambert fragment; acceptable | — |
| 8 | Opaque-first, no `discard` in opaque (Apple, Arm, Qualcomm, PowerVR, Google) [S1–S3, S8–S10, S17, S18] | ✅ | A1-M overdraw 1.7–2.05; render orders in ARCH §1 | Add a CI check: no `discard`/`alphaTest` in opaque materials (phase-3 foliage) | Protects HSR/FPK/LRZ |
| 9 | Front-to-back-ish opaque order | ✅ | actors 0 → terrain 10 → sky 20 | — | Early-Z rejects terrain under actors on IMR-like paths |
| 10 | Blended layer budget ≤ 2 (VFX budget) | ✅ | ARCH §11, A1-M 1.02 blended layers in storm | Add a cap on point-sprite size on low tier; budget per effect in screen % | Protects fill on low-end |
| 11 | Cheap fragment shaders, precision (Google, Arm) [S3, S16] | ❌ for terrain | §4.3: terrain 56–72 % of raster, 4.5–5× plain | T1: distance-branch sparkle (< 26 m); per-tier ripple radius (low 0, medium 20 m, high 36 m); one shared 256² RGBA noise texture (4 noises per fetch) replacing the hash noise; cheaper variant for the far skirt | Terrain shading −30 to −68 % [M relative] → higher sustained resolution on fill-bound phones |
| 12 | MSAA on tile, cheap on TBDR [S1, S13] | ➖/❓ | `antialias: !mobileUA` (off on phones) | E1: A/B on devices, MSAA at DPR cap 1.25 (0.51 MP) vs no-AA at 1.75 (1.01 MP) | Possibly better edges at about half the fragment work. Browser resolve path unknown |
| 13 | Compressed textures (Google, Khronos) [S3, S41] | ❌ | WebP → RGBA8 | X1: KTX2 ETC1S (opaque) via gltf-transform `toktx`/`etc1s`; `KTX2Loader` with the transcoder fetched during boot loading | GPU textures 50.7 → 12.7 MB [M]; faster uploads |
| 14 | Mipmaps | ✅ | three generates mips for the 512/1024 power-of-two textures | With KTX2, ship mips in the file (no runtime generation) | Shorter upload stalls |
| 15 | Bilinear + low anisotropy (Arm) [S14] | ❌ | `assets.js:58,123` anisotropy 4 everywhere | X2: anisotropy by tier (low 1, medium 2, high 4) | Less texture bandwidth on characters/props seen face-on [J] |
| 16 | Texture atlases | ➖ | one texture per model already; 13–20 live textures | — | — |
| 17 | Mesh compression (meshopt) [S42] | ✅ | `tools/assets.mjs:468` | Optional: `MeshoptDecoder.useWorkers(2)` so background chapter prefetch decodes off the main thread | Fewer main-thread stalls during play while the next chapter streams [J, not measured] |
| 18 | LOD with about 50 % steps, no micro-triangles [S4] | 🟡 | LOD1 = 20 % (big jump, so it switches late: 12.6 m on medium), LOD2 = 15 % | G1: add a 50 % LOD for non-hero humanoids, used beyond about 5 m on low/medium; keep 20 %/15 % for far | Raid skinned triangles about 94k → about 55k [J from M] |
| 19 | Weld split normals [S4, A1-M] | ❌ | humanoids not welded (`assets.mjs:465`) | A1 P6 (recompute smooth normals, weld) | About −44 % hero vertices [A1-M] |
| 20 | Impostors for far crowds [S45] | ➖ now | LOD2 about 2.4k tris covers it | Only if ch5-style wide shots grow | — |
| 21 | Instancing for swarms | ✅ | scatter, eyes, prints, blobs | Phase 3: one InstancedMesh per kind in spatial cells (frustum-culled) if counts reach thousands | Keeps vertex cost bounded |
| 22 | BatchedMesh / merging [S27] | ➖ | 30–59 calls | — | No measured need; regressions reported on some devices |
| 23 | Zero per-frame allocation | ❌ | A1-M 45–85 KB/frame, major GC 2–16 ms CPU | A1 P8 (typed-array hot state, scratch objects) | Fewer 10–95 ms GC hitches on phones [A1 J] |
| 24 | Workers / OffscreenCanvas [S34] | ➖ | main thread p95 6–10 ms at ×4 [A1-M] | Not now: DOM UI, input and audio make the split costly | — |
| 25 | Shader warm-up, parallel compile [S25, S26] | 🟡 | `director.js:349` warms the level, but later spawns link during play [A1-M] | A1 P3 (pre-spawn hidden actors, render once, `initTexture`); `renderer.debug.checkShaderErrors = __DEV__` (A1 P13) | Removes first-hit and first-aim stalls |
| 26 | Context-loss handling [S33] | 🟡 | `game.js:102` has no UX | A1 P9 | No silent "dead" game after backgrounding |
| 27 | Memory diet for iOS [S33] | ❌ | about 250 MB est. [A1-J]; PCM 108 MB [A1-M] | A1 P2 (stream music) + X1 + release the previous chapter's textures | Lower reload-loop risk |
| 28 | Asset streaming / lazy chunks | ✅ | chapter chunks, group prefetch | A1 P1 (prefetch the group actually played next) | −2.85 MB before the first scene [A1-M] |
| 29 | HTTP caching of immutable assets [S35, S36] | ❌ | default `max-age=0, must-revalidate`; global `?v=` | C1: per-file hash in URL; `_headers` with `Cache-Control: public, max-age=31536000, immutable` for `/assets/*` and `/chunks/*`; keep `index.html` and `manifest.json` revalidated | Repeat visits: no 304 round trips; after an update only changed files download |
| 30 | Service Worker cache / offline [S36, S37] | ❌ | none | C1b: a small SW, cache-first for hashed assets, network-first for `index.html`/manifest; precache the next chapter when idle | Instant second start, resilient to flaky 4G. Safari may evict after 7 days unless added to Home Screen |
| 31 | Resize churn | 🟡 | `stage.js:35-37` calls `setSize` on every viewport resize | Debounce (about 150 ms) and skip if the size is unchanged | Avoids framebuffer reallocations when the iOS toolbar animates [J] |
| 32 | GPU timing telemetry [S48] | ❌ | — | A1 P5, plus `EXT_disjoint_timer_query_webgl2` where present (Android, not Safari) | Real data for every decision above |
| 33 | WebGPU [S28, S29] | ➖ now | — | §7 | — |

---

## 6. Recommendations (ranked)

Effort: S ≤ 1 day · M 2–4 days · L about 1–2 weeks · XL more.

**F1. Frame cap + 30 fps mode + time-based hit-stop.** apply_directly · impact high · effort S
- **Where:** `core/loop.js`, `core/quality.js`, `systems/juice.js`.
- **Frame cap:**
  - Measure the refresh period as the median rAF delta over about 30 frames, and again after each `visibilitychange`.
  - Set `k = max(1, round(refreshHz / targetFps))` and render on every k-th callback.
  - Pass dt as the real elapsed time since the last *rendered* frame.
- **Targets:**
  - 60 by default;
  - 45 on 90 Hz panels;
  - 30 in "battery" mode: a settings toggle, low tier, or dynamic resolution stuck at its floor for 20 s.
- **Hit-stop:** `stopTicks` becomes `stopTime = frames / 60`.
- **Why:** §4.4 and §4.5 [M]; Unity/Android guidance [S7, S19]; Safari Low Power Mode [S31].
- **Test:**
  - The simulation script plus a harness check that pacing is 100 % one interval at 60/120/30.
  - On a 120 Hz Android phone: frames per second, and battery % drop over 20 min (before vs after).
  - Hit-stop duration identical at dt 1/30, 1/60 and 1/120 (unit test).

**T1. Terrain shader LOD.** needs_experiment (on device) · impact high · effort S–M
- **Steps:**
  1. Wrap the sparkle/glint in `if (tDist < 26.0)`, where it is already zero beyond.
  2. Ripple radius per tier, through a uniform rather than a define so nothing recompiles: low 0 m, medium 20 m, high 36 m.
  3. Replace the hash value-noise with one 256² RGBA8 tiling noise texture (`NearestFilter` off, `RepeatWrapping`), one channel per octave family. ARCHITECTURE §1 already allows "one shared noise texture".
  4. The far skirt (`terrain-far`) gets a variant without ripples, sparkle or gravel noise.
- **Why:** §4.3 [M relative]. Google and Arm on shader cost and precision [S3, S16].
- **Test:**
  - Screenshot A/B at three distances (the look must hold).
  - SwiftShader relative cost (`terrcost.cjs`).
  - On device: frame time at fixed resolution with dynamic resolution frozen, and the GPU timer query on Android.
  - Dynamic-resolution scale distribution from telemetry.

**G1. Combat-range humanoid LOD + weld.** needs_experiment · impact medium–high · effort M
- **Assets:** add a 50 % LOD with `MeshoptSimplifier.simplifyWithAttributes` in `tools/assets.mjs` (same seam-safe path as LOD1).
- **Runtime:** `humanoid.js` gets three levels for non-pinned actors, roughly 50 % beyond 5 m, 20 % beyond 18 m × scale, 15 % beyond 50 m × scale.
- **Combine with A1 P6** (weld after recomputing normals).
- **Why:** §4.2: skinned triangles are 39–58 % of the triangles in heavy scenes. Google/Arm: 50 % LOD steps and micro-triangles [S4].
- **Test:**
  - `census.cjs` skinned triangles at `r_wadi` (target ≤ 60k).
  - Visual A/B of fighters at 5–10 m in the 844×390 view.
  - On device: frame time in raid wave 3.

**X1. KTX2 textures (+ X2 anisotropy by tier).** needs_experiment · impact medium–high (iOS memory) · effort M
- **Pipeline:** `textureCompress` → KTX2 ETC1S for all 20 opaque textures; UASTC only for the hero's face texture if ETC1S looks blotchy.
- **Runtime:**
  - `GLTFLoader.setKTX2Loader(new KTX2Loader().setTranscoderPath(…).detectSupport(renderer))`;
  - the transcoder (≈ 260 KB gzip [M]) loads during the boot loading screen.
- **X2:** anisotropy `pick(1, 2, 4)` (S, apply_directly).
- **Why:** §4.1 [M]; Google and Khronos [S3, S41]; Arm on anisotropy [S14].
- **Test:**
  - GPU texture MB per chapter (A1 `heap.cjs`): expect −75 %.
  - Upload-tick CPU at the duel start (A1 measured 9.3 MB uploads).
  - GLB bytes before and after.
  - Visual diff.

**C1. Caching: content-hashed URLs + `_headers` + Service Worker.** needs_adaptation · impact medium · effort S (headers + hashes) / M (SW)
- **Hashed URLs:**
  - `tools/assets.mjs` writes a short content hash per manifest entry.
  - `assets.js` uses `?v=<entry hash>` instead of the global `manifest.generated`.
- **Headers:** add `app/public/_headers` with long-lived immutable caching for `/assets/*` and `/chunks/*`. Leave `index.html`, `manifest.json` and `game.js?v=…` revalidating.
- **Service Worker:** small, hand-written, no new npm dependency.
- **Platform caveat:** whether Higgsfield's deploy honours `_headers`, and how the sign-in gate (401 for anonymous users) interacts with SW fetches, must be checked on the platform. If not, this is a reason for the "own hosting/CDN" option the owner accepted.
- **Why:** Cloudflare defaults [S35]; web.dev [S36].
- **Test:**
  - Repeat-visit load on Slow 4G (A1 `load.cjs` with cache enabled): number of requests and time to title.
  - After a one-model change, bytes downloaded (expect about 1 GLB, not 15 MB).

**D1. Device tiering + telemetry.** needs_adaptation · impact high · effort M
- **Tier score:**
  - Android: `WEBGL_debug_renderer_info` GPU family and number;
  - `deviceMemory` (Chromium) and `hardwareConcurrency`;
  - screen pixels;
  - a 1–2 s micro-benchmark in the first loading screen: draw the terrain at a fixed 0.5 MP for N frames, timed with a `readPixels` fence or a timer query.
  - Cache the result in `localStorage`; re-test when the app version changes.
- **Telemetry** (A1 P5): p50/p95/p99 frame interval, tier, scale, GPU string, context losses, reload markers, and GPU ms where the timer query exists.
- **Why:** PUBG fragmentation [S20]; Sky auto-scaling [S24]; Safari masks the GPU name [S43].
- **Test:** first week of data: share of sessions with p95 > 33 ms per tier, and how many sessions the benchmark moved to another tier.

**E1. MSAA vs resolution A/B.** needs_experiment · impact medium (look + fill) · effort S to try
- Compare `antialias: true` with CAP medium 1.25, against today's no-AA at 1.75.
- Run on 3 devices: an iPhone 11–13 class, a mid Android (Adreno 6xx), a low Android (Mali-G52).
- **Why:** Arm/Apple say MSAA is cheap on tile memory [S1, S13]. Whether the browser's resolve stays on-tile is unknown [J].
- **Test:** GPU frame time and edge quality (screenshots) per device.

**S1. Hitch removal** (A1 P3 + P13 + meshopt workers). apply_directly · impact high · effort M
- Pre-spawn and render once, hidden, every actor or prop a beat can show: raid waves, duel leader, ch5 caravan, rifle.
- `renderer.initTexture` for each texture of the group.
- `checkShaderErrors = __DEV__`.
- `MeshoptDecoder.useWorkers(2)`.
- **Why:** A1-M spikes of 83/45/15 ms (Xeon); links at first hit/aim; three r170 source [S26].
- **Test:** A1 `cpu.cjs`: max tick < 8 ms on the Xeon, 0 links and 0 texture MB during play.

**Already proposed by A1 and endorsed here:** P1 prefetch, P2 music streaming, P8 allocations, P9 context-loss UX, P10 cause-aware dynamic quality.

**Not suitable now** (with the condition that would change the verdict):
- **WebGPU / WebGPURenderer**: see §7.
- **OffscreenCanvas worker renderer**: only if telemetry shows the main thread as the bottleneck on mid-tier phones.
- **BatchedMesh/merging**: only if phase 3 pushes draw calls above about 100.
- **Shadow maps**: only as a `high`-tier hero contact shadow, after telemetry shows GPU headroom.
- **Global `precision: 'mediump'`**: it breaks world-space positions at hundreds of metres (fp16 is 16-bit on Mali [S16]). Use per-material mediump only after an experiment.

---

## 7. WebGPU on phones in 2026: is it worth it for us?

**Availability [S29]:**
- Chrome Android since 121, on Android 12+ with Qualcomm or Arm GPUs. web.dev (Nov 2025) still lists broader Android support as in progress.
- Safari 26 (iOS 26, September 2025), on by default. iOS 26 needs an iPhone 11 or newer; XS/XR are dropped.
- Firefox Android: not shipped (web.dev lists no Firefox Android).
- Inside WKWebView wrappers: reports vary [S29 search notes].

**three.js [S28]:**
- `WebGPURenderer` falls back to WebGL 2 automatically. Shaders must be written in TSL, which compiles to WGSL or GLSL. Compute is not available in the WebGL 2 fallback.
- A 2025 third-party test found `WebGLRenderer` sometimes faster than `WebGPURenderer` (r176).

**What it would buy us [J]:**
- Lower per-draw CPU cost. We do not need it: 30–59 calls, about 0.5 ms submission on the Xeon [A1-M].
- Async pipeline creation, which helps compile hitches. We can fix ours with pre-warming.
- GPU compute (skinning, particles). Our particle budgets are small.

**What it would cost:**
- Porting every `onBeforeCompile` shader (terrain, scatter sway, shade/الفراسة chunk, quadruped leg rig) and every custom `ShaderMaterial` (sky, stars, weather, decals, juice, plume, crescents) to TSL node materials. L/XL effort [J].
- A second code path for WebGL 2 devices.
- Renderer maturity risk on mobile drivers.

**Verdict:** not_suitable through 2026–27. Revisit when all three hold:
1. telemetry shows CPU-bound submission or compile stalls we cannot fix otherwise;
2. at least 85 % of our real sessions report `navigator.gpu`;
3. three's WebGPURenderer is at parity on our scenes in a device A/B.

---

## 8. Platform checklists

**iOS Safari**
- rAF runs at about 60 Hz by default, even on ProMotion [S30], and at 30 fps in Low Power Mode [S31]. Hence F1's time-based hit-stop and a 30-fps-safe design.
- No GPU name, no `deviceMemory` [S43, S44]: use the benchmark (D1).
- The per-tab memory cap leads to silent reload loops [S33]: P2 + X1 + releasing old chapter assets. Test a full story run on a 4 GB iPhone (11/12/13).
- Context loss after backgrounding [S33]: P9 UX. Test: background 10 min, return.
- WebGPU only on iOS 26+ [S29]. KHR_parallel_shader_compile is exposed but may still block [S25].
- Service-worker storage can be evicted after 7 days of no use unless the site is added to the Home Screen [S37].
- The owner's iPhone 15 Pro Max is not a valid performance sample for this list.

**Android Chrome**
- rAF at 90/120/144 Hz: needs F1, or the game renders up to 2× the needed frames.
- `deviceMemory` (bucketed) and an unmasked GPU string are available: use them in D1 [S43, S44].
- `EXT_disjoint_timer_query_webgl2` is available on many devices: use it for GPU-ms telemetry [S48].
- No thermal or compute-pressure signal on the web [S32]. ADPF only through a native wrapper [S5].
- WebGPU on Android 12+ (Qualcomm/Arm) [S29]: not needed now.

**Minimum real-device matrix [J]** (cloud device farms are covered by the distribution study):

| Class | Example | Why |
|---|---|---|
| Low Android | Mali-G52 / Adreno 610, 3–4 GB | fill rate and vertex cost |
| Mid Android, 90/120 Hz | Adreno 6xx/7xx | frame cap, thermals |
| Old supported iPhone | iPhone 11 / SE 2, 3–4 GB | memory kills, Low Power Mode |
| Current iPhone | owner's 15 Pro Max | ceiling check only |

---

## 9. How to verify each change (measurement plan)

Probes already in place:
- `census.cjs`: triangles by category.
- `terrcost.cjs`: relative fragment cost.
- `capsim.mjs`: pacing.
- A1's `cpu.cjs` (spikes, GC), `heap.cjs` (memory), `load.cjs` (network), `od.cjs` (overdraw).

On device:
- frame-interval histogram;
- GPU ms (Android timer query);
- 20-minute battery and temperature drift;
- a whole-story run on a 4 GB iPhone without a reload.

Acceptance targets [J]:

| Measure | Target |
|---|---|
| Frame interval, medium tier on mid devices | p95 ≤ 18 ms at 60 |
| Frame interval, low tier | p95 ≤ 36 ms in 30 fps mode |
| Single-frame spikes on the Xeon | 0 over 33 ms (×4: 0 over 133 ms) |
| GPU textures per chapter | ≤ 16 MB |
| Decoded audio | ≤ 25 MB |

---

## 10. Limits of this study

- **No phone.** All runtime numbers are headless Chromium with SwiftShader:
  - §4.3 numbers are *relative* CPU-rasteriser costs;
  - §4.4 is a simulation;
  - phone GPU time, thermals, battery, iOS Safari behaviour and browser MSAA resolve paths are **not measured**.
- **Sources I could not open directly.** WebFetch could not resolve developer.qualcomm.com, docs.qualcomm.com, gdcvault.com and pocketgamer.biz. Those citations ([S17], [S20], [S22] GDC page) rest on search-result summaries. Most WebKit bugs and Arm pages were also read through search summaries.
  - Pages I read in full: Apple's TBDR article [S1], Android's optimization tips [S3], geometry guide [S4], ADPF thermal page [S5], Apple's Sky story [S24], and the three.js r170 source in `node_modules`.
- **No public deep technical talks on performance were found** for CoD Mobile or Sky. I cite what exists: a TiMi/Delta Force GDC 2026 listing, a CoD Warzone Mobile Vulkan story, Sky's Apple story and a GDC 2026 lighting-talk recap. I did not invent their content.
- **KTX2 download sizes** are not measured (no Basis encoder installed). Only GPU memory is measured.
- **Background prefetch hitches** during play (GLB parse and meshopt decode on the main thread) are a judgement, not a measurement.
- **Platform questions are open:** `_headers` support and Service Worker behaviour behind Higgsfield's sign-in gate.

---

## 11. Sources

GPU vendors, Google and platforms:
1. Apple, *Tailor your apps for Apple GPUs and tile-based deferred rendering* (read in full): https://developer.apple.com/documentation/metal/tailor-your-apps-for-apple-gpus-and-tile-based-deferred-rendering
2. Apple WWDC20 10602, *Harness Apple GPUs with Metal* (draw order opaque → alpha test → translucent): https://developer.apple.com/videos/play/wwdc2020/10602/
3. Android Developers, *CPU and GPU optimization tips* (discard and Early-Z, ASTC up to 8×, precision; read in full): https://developer.android.com/games/optimize/optimization-tips
4. Android Developers, *Geometry* (Arm-contributed: micro-triangles above 10 px, 50 % LOD steps, 65,535 vertices; read in full): https://developer.android.com/games/optimize/geometry
5. Android Developers, *ADPF Thermal API* (read in full): https://developer.android.com/games/optimize/adpf/thermal
6. Android Developers, *Best practices for ADPF*: https://developer.android.com/games/optimize/adpf/best-practices-adpf
7. Android Developers, *Frame pacing (Swappy)*: https://developer.android.com/games/sdk/frame-pacing
8. Arm, *Hidden surface removal methods in Mali GPUs*: https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/hidden-surface-graphics-removal-methods-in-mali-gpus
9. Arm, *Killing pixels: a new optimization for shading on Arm Mali GPUs* (FPK): https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/killing-pixels---a-new-optimization-for-shading-on-arm-mali-gpus
10. Arm forum, *If early-Z is disabled, FPK is also disabled*: https://community.arm.com/support-forums/f/mobile-graphics-and-gaming-forum/51302/if-early-z-is-disabled-fpk-is-also-disabled
11. Arm GPU Best Practices Developer Guide (Issue 10): https://documentation-service.arm.com/static/67a62b17091bfc3e0a947695
12. Arm, Vulkanised 2025 *Mobile best practices* (Pete Harris): https://www.vulkan.org/user/pages/09.events/vulkanised-2025/T18-Pete-Harris-Arm-MobileBestPractices.pdf
13. Arm Vulkan SDK, *Multisampling* (4× MSAA "typically 1-2 %" on Mali): https://arm-software.github.io/vulkan-sdk/multisampling.html
14. Arm mobile graphics optimization slides (bilinear + 2× aniso vs trilinear): https://www.slideshare.net/OwenWu/mobile-graphics-optimization-guides · *Texture sampling tips*: https://solidpixel.github.io/2022/03/27/texture_sampling_tips.html
15. Arm, *Mali-G710 developer overview* (IDVS, position buffers): https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/mali-g710-developer-overview
16. Arm forum, lowp and mediump are both 16-bit on Mali: https://community.arm.com/support-forums/f/mobile-graphics-and-gaming-forum/49370/performance-implications-of-using-lowp-precision-qualifiers-on-varyings
17. Qualcomm Adreno FAQ (discard → full-resolution Z, LRZ; not reachable, from search): https://developer.qualcomm.com/sites/default/files/docs/adreno-gpu/snapdragon-game-toolkit/gdg/gpu/faq.html · *Adreno GPU on Mobile: Best Practices*: https://docs.qualcomm.com/bundle/publicresource/80-78185-2/topics/mobile_best_practices.md
18. Imagination, *PowerVR: Do not use discard*: https://docs.imgtec.com/starter-guides/powervr-architecture/html/topics/rules/do-not-use-discard.html
19. Unity, *Optimize your mobile game performance* (65 % frame budget, 30 fps default): https://unity.com/blog/games/optimize-your-mobile-game-performance-tips-on-profiling-memory-and-code-architecture-from · https://unity.com/blog/games/optimize-your-mobile-game-performance-expert-tips-on-graphics-and-assets

Game developer talks and stories:

20. PUBG Mobile, GDC 2023 (Fan Zhang): https://gdcvault.com/play/1029294/LIGHTSPEED-STUDIOS-Developer-Summit-PUBG · interview (22,000+ models, >55 % low-end): https://www.pocketgamer.biz/interview/81247/pubg-mobile-co-developer-discusses-optimising-unreal-for-thousands-of-phone-types/
21. Genshin Impact, Unite (Zhenzhong Yi, miHoYo) slides: https://www.docswell.com/s/UnityJapan/KWRPQ5-210617-unity-dojo20211mihoyozhenzhongyi
22. Diablo Immortal, GDC 2023 *Rendering Lights and Shadows on Mobile* (Hao Wu): https://gdcvault.com/play/1029299/Rendering-Lights-and-Shadows-on · Android story: https://developer.android.com/stories/games/diablo-raytracing
23. CoD Warzone Mobile, Vulkan story: https://developer.android.com/stories/games/codwzm-vulkan · TiMi, *Delta Force Mobile*, GDC 2026 (speakers from CoD Mobile): https://schedule.gdconf.com/session/mobile-development-best-practices-delta-force-mobile-presented-by-qualcomm-technologies-inc/917699
24. Sky: Apple *Behind the Design* (read): https://developer.apple.com/news/?id=zm47it7t · App Store story (auto-scaling resolution and detail): https://apps.apple.com/us/story/id1465180456 · GDC 2026 dynamic lighting recap (secondary): https://gamedev.net/news/994-dynamic-environment-lighting-in-sky-children-of-the-light-gdcrewind-gdc2026/

Web platform, three.js and browsers:

25. KHR_parallel_shader_compile: https://registry.khronos.org/webgl/extensions/KHR_parallel_shader_compile · support: https://caniuse.com/wf-khr-parallel-shader-compile · WebKit bug 251514: https://bugs.webkit.org/show_bug.cgi?id=251514
26. three.js r170 source (read locally in `node_modules/three`): `WebGLRenderer.compileAsync` https://github.com/mrdoob/three.js/blob/r170/src/renderers/WebGLRenderer.js · `WebGLProgram` (`isReady`, `onFirstUse`) https://github.com/mrdoob/three.js/blob/r170/src/renderers/webgl/WebGLProgram.js · `KTX2Loader` format priorities https://github.com/mrdoob/three.js/blob/r170/examples/jsm/loaders/KTX2Loader.js · `GLTFLoader` ImageBitmapLoader https://github.com/mrdoob/three.js/blob/r170/examples/jsm/loaders/GLTFLoader.js
27. three.js `BatchedMesh` docs: https://threejs.org/docs/#api/en/objects/BatchedMesh · forum regression report: https://discourse.threejs.org/t/significant-performance-drop-and-high-cpu-usage-with-batchedmesh/67324
28. three.js `WebGPURenderer` manual: https://threejs.org/manual/en/webgpurenderer · forum (no compute in WebGL fallback): https://discourse.threejs.org/t/tsl-and-webgl2-vs-webgpu/87974
29. WebGPU availability: Chrome 121 Android https://developer.chrome.com/blog/new-in-webgpu-121 · web.dev https://web.dev/blog/webgpu-supported-major-browsers · Safari 26 https://webkit.org/blog/17333/webkit-features-in-safari-26-0/#webgpu · iOS 26 device list https://www.macrumors.com/2025/06/09/ios-26-supports-iphone-11-and-newer/ · WKWebView forum thread https://developer.apple.com/forums/thread/770862
30. Safari 60 fps default ("Prefer page rendering updates near 60fps"): https://bugs.webkit.org/show_bug.cgi?id=173434 · https://bugs.webkit.org/show_bug.cgi?id=288402 · https://bugs.webkit.org/show_bug.cgi?id=280183
31. Safari rAF throttled to 30 fps in Low Power Mode (intentional): https://bugs.webkit.org/show_bug.cgi?id=215745
32. Compute Pressure API: https://developer.chrome.com/docs/web-platform/compute-pressure · not on Android (blink-dev): https://groups.google.com/a/chromium.org/g/blink-dev/c/7leKysvPZWk
33. iOS memory and context loss: WebKit bug 300782 https://bugs.webkit.org/show_bug.cgi?id=300782 · bug 262628 https://bugs.webkit.org/show_bug.cgi?id=262628 · Phaser forum https://phaser.discourse.group/t/ios-safari-evicts-reloads-our-phaser-game-tab-when-opened-via-window-open-mitigation-experiences/15641
34. OffscreenCanvas: https://web.dev/articles/offscreen-canvas · https://caniuse.com/mdn-api_offscreencanvas_getcontext_webgl_context · https://threejs.org/manual/en/offscreencanvas · WebKit bug 253431 https://bugs.webkit.org/show_bug.cgi?id=253431
35. Cloudflare Workers static-asset headers (defaults, `_headers`): https://developers.cloudflare.com/workers/static-assets/headers/
36. web.dev, *Service worker caching and HTTP caching*: https://web.dev/articles/service-worker-caching-and-http-caching · Workbox strategies: https://developer.chrome.com/docs/workbox/caching-strategies-overview
37. WebKit storage policy: https://webkit.org/blog/14403/updates-to-storage-policy/ · ITP 7-day cap: https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/
38. V8 Orinoco GC: https://v8.dev/blog/trash-talk · idle-time GC: https://v8.dev/blog/free-garbage-collection
39. Chromium GPU program cache: https://chromium.googlesource.com/chromium/src/+/main/gpu/command_buffer/service/memory_program_cache.cc · graphics-dev thread: https://groups.google.com/a/chromium.org/g/graphics-dev/c/X-NY0T_FsdY
40. Chromium GPU command buffer: https://chromium.googlesource.com/chromium/src.git/+/fafff21/docs/security/research/graphics/gpu_command_buffer.md · Firefox validation measurement: https://bugzilla.mozilla.org/show_bug.cgi?id=1358977

Assets, tools and device APIs:

41. Khronos KTX 2.0 press release: https://www.khronos.org/news/press/khronos-ktx-2-0-textures-enable-compact-visually-rich-gltf-3d-assets · Basis Universal: https://github.com/BinomialLLC/basis_universal · KTX artist guide: https://github.com/KhronosGroup/3D-Formats-Guidelines/blob/main/KTXArtistGuide.md
42. meshoptimizer.js README (decoder 1–3 GB/s): https://cdn.jsdelivr.net/npm/meshoptimizer@1.3.0/README.md · gltf-transform: https://gltf-transform.dev/
43. `WEBGL_debug_renderer_info`: https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_debug_renderer_info · Safari reports "Apple GPU": https://bugzilla.mozilla.org/show_bug.cgi?id=1722113
44. Device Memory API: https://developer.mozilla.org/docs/Web/API/Navigator/deviceMemory
45. Impostors (Impostor Baker, Ryan Brucks): https://80.lv/articles/impostor-baker-for-ue4/
46. Unity Adaptive Performance: https://docs.unity3d.com/Packages/com.unity.adaptiveperformance@3.0/manual/user-guide.html
47. Android AGI texture bandwidth guidance: https://developer.android.com/agi/sys-trace/texture-memory-bw
48. `EXT_disjoint_timer_query_webgl2`: https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/

Internal (study team):

49. A1 current-performance audit (teammate, same build): `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/A1-current-performance.md`

Probe files (mine):
- `/home/user/lw/study_perf_r/game/.cache/r3/texdims.mjs`
- `/home/user/lw/study_perf_r/game/.cache/r3/census.cjs` → `census.json`
- `/home/user/lw/study_perf_r/game/.cache/r3/terrcost.cjs`
- `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/r3perf/capsim.mjs`
