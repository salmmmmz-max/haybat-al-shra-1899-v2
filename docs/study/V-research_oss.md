# V-research_oss: adversarial verification of R5 (open-source due diligence)

Report under review: `study/R5-open-source.md`. Reviewer role: try to refute it. Date: 2026-11-21. Study-phase rules were followed:
- I worked only in my own workspace `/home/user/lw/verify_research_oss` and in `study/vro/`.
- No game file was edited and nothing was deployed.
- The only Higgsfield call was a read-only `sandbox_exec` (`ls`, `gzip`, `node` reading files) inside the existing checkout. No commits.

## Evidence labels

- **[M]** = measured by me. The script and its output are under `study/vro/`. Desktop node 22 and esbuild 0.24.0 on this Linux box. **No phone and no browser.**
- **[C]** = code or file I read myself, at the path given.
- **[S]** = an outside source, with its link.
- **[J]** = my engineering judgement.

## Verdict in one paragraph

**R5 is reliable on what it measured.** I re-ran every number that drives a recommendation and got the same result:
- package sizes;
- the boot set, which also matches the **deployed** build to 12 bytes;
- licences and last-commit dates;
- the r170 loader limits.

I also added a stronger measurement that confirms R5's most important technical trap (R5-04): three r170's own decoder decodes all 134 meshopt streams in our 20 shipped GLBs, and **rejects** a vertex stream written with meshoptimizer 1.3's v1 codec.

**Its weak points are in the recommendations, not the data:**
1. **R5-02 (springs) is oversold, and partly wrong:**
   - The shipped `damp` *is* frame-rate independent. It is an exact exponential, so the "peak changes with dt" claim is a sampling artifact.
   - The spring would make the first 100 ms of a walk→run change *slower*, which is the opposite of what the owner asked for.
   - R5's own output contradicts its own "within 1 cm" acceptance test.
2. **R5-01's main fix (`legalComments:'external'`) does not do what R5 says.** It writes 15 files, 14 of them empty. It drops the meshopt notice, and the font licence cannot be covered this way at all. Only an explicit notices file works.
3. **R5-03 (KTX2):**
   - R5 calls R3's 12.7 MB figure "measured". It is arithmetic, and R3's stated reason for it contradicts the r170 loader code.
   - The test "boot JS does not grow" hides a real time-to-first-gameplay cost.
   - Cheaper steps that need no new loader exist and should come first.

None of these change R5's "do not adopt" list. That list (physics engines, React controllers, BT libraries, joystick libraries, non-commercial data) survives every check.

**Counts:** 43 items checked. 30 confirmed as stated. 13 have a problem, and each one has a correction below.

---

## 1. Re-measurements: R5's numbers against mine

| Quantity | R5 | Mine | Status |
|---|---|---|---|
| Boot set (game.js + 4 static chunks), in-memory production build | 333,810 B gzip-9 / 280,293 B brotli-11 / headroom 16,190 | 333,810 / 280,293 / 16,190 [M] `out/boot_verify.txt` | **Confirmed (identical)** |
| Boot set of the **deployed** build (Higgsfield checkout 0ceecd1, read-only) | not measured | 333,822 gzip-9 / 280,155 brotli-11 / headroom 16,178. Files: game.js + chunk-QPX4B4BX, -4YZISWEH, -PERXCL2S, -O5ARADGV [M] `out/deployed_boot.txt` | **Confirms R5 on the live build** |
| three.js shared chunk | 144,198 B gzip, 558.5 of 565 KB minified is three/build | 144,198; three/build 558,544 B minified [M] | Confirmed |
| Licence markers in shipped JS | 0 with `'none'`, 3 with `'eof'` | 0 / 3. The 3 regex hits are **one** three.js header (`@license`, `Copyright`, `Three.js Authors`). Deployed game.js: 0 [M] | Confirmed (but see P1) |
| three-mesh-bvh core | 16.2 KB | 16,231 B, 41 B over the headroom [M] | Confirmed |
| Rapier compat / Rapier WASM | 1,643,049 / 1,168,722 | 1,643,049 / 1,168,722 (`@dimforge/rapier3d` 0.21.0 tarball, wasm gzip -9) [M] | Confirmed |
| Jolt compat / JS + WASM | 955,059 / 134 KB + 747 KB | 955,059 / 134,454 + 747,158 (gzip CLI; zlib gives 753,161) [M] | Confirmed |
| recast-navigation (compat) | 228,557 | 228,506 (my entry file differs slightly) [M] | Confirmed |
| cannon-es / yuka (8 classes) / mistreevous / nipplejs / camera-controls | 27.6 / 21.2 / 10.5 / 6.2 / 10.6 KB | 27,613 / 21,223 / 10,528 / 6,174 / 10,608 [M] | Confirmed |
| Octree+Capsule / CCDIKSolver / KTX2Loader | 2.1 / 1.6 / 23.5 KB | 2,062 / 1,611 / 23,533 [M] | Confirmed |
| Basis transcoder JS / WASM | 15.1 / 245.4 KB | 15,060 / 245,408 (gzip CLI) [M] | Confirmed |
| gl-bench / stats-gl / Eruda | 2.8 / 9.0 / 160 KB | 2,833 / 8,976 / 160,241 [M] | Confirmed |
| Circle push-out per call, 50 / 200 / 1,000 colliders | 0.19 / 0.46 / 2.83 µs | 0.22 / 0.75 / 2.59 µs, one pass. Two passes: 0.23 / 0.90 / 5.27 µs [M] `out/collide_verify.txt` (desktop node, noisy) | Confirmed in order of magnitude |
| Spring, half-life 0.15 s: t90 and peak acceleration | 0.433 s / 13.6 m/s² | analytic 0.421 s / 13.6 m/s² at t = 0.108 s; sampled 0.433 [M] `out/feel_check.txt` | Confirmed |
| Shipped `damp(λ=9)` "peak 31–35 m/s², varies with dt" | 31.1 / 33.4 / 34.7 | Same first-frame **averages**. The true peak is λ·Δv = **36.0 m/s² at t = 0⁺ for every dt** [M] | **Problem P3** |

---

## 2. Item-by-item table

| # | R5 claim | Check | Result |
|---|---|---|---|
| 1 | Boot 333,810 / 280,293 / 16,190 | Rebuilt in memory, and read the deployed files | **Confirmed** (§1) |
| 2 | three core 144,198 B gzip | metafile | **Confirmed** |
| 3 | `tools/build.mjs:51` sets `legalComments:'none'`, so 0 notices ship | [C] build.mjs:51; [M] build; [M] deployed game.js | **Confirmed** |
| 4 | Fix: `legalComments:'external'` *or* a NOTICES file covers three, meshopt and fonts | [M] build with `'external'` | **Problem P1** |
| 5 | OFL fonts: notice "Missing" | [M] WOFF2 name tables; [C] OFL text in `node_modules/@fontsource/tajawal/LICENSE` | **Problem P2 (overstated, minor)** |
| 6 | Shipped JS has only three (+ the meshopt decoder inside it); fonts are separate files | [M] `out/thirdparty_inputs.txt`: only `three/build`, GLTFLoader, meshopt_decoder, SkeletonUtils, BufferGeometryUtils | **Confirmed** (completeness check passes) |
| 7 | Rapier / Jolt / recast / cannon-es sizes | [M] | **Confirmed** |
| 8 | cannon-es has no character controller | [C] dist: no controller class (only KINEMATIC body type) | **Confirmed** |
| 9 | Circle collision 0.2–2.8 µs; a 2nd pass costs < 1 µs at our counts | [M] | **Confirmed**. Caveat: < 1 µs holds only up to about 200 colliders. Nobody measured the per-level collider count |
| 10 | Spring h = 0.15: t90 0.43 s, peak 13.6 m/s², the same at every dt | [M] analytic and sampled | **Confirmed** |
| 11 | Shipped damp kicks 31–35 m/s² and "that peak changes with dt"; damp is not frame-rate independent | [C] `core/math.js:19-20`; [M] | **Problem P3** |
| 12 | R5-02 "speaks directly to" running that feels slow or floaty; impact high | [C] D-motion-diagnosis; [M] v(0.1 s) | **Problem P4** |
| 13 | R5-02 test: trajectories at 3 dt agree within 1 cm | R5's own `spring_model.txt`; [M] | **Problem P5** |
| 14 | The diagnosis targets walk→run t90 ≈ 0.4 s | [C] D-motion-diagnosis `speed`: "Walk→run 6/s (t90 about 0.4 s from 2 to 6)" | **Confirmed**. Note that the diagnosis reaches it with the *existing* first-order damp |
| 15 | orangeduck code is MIT; `spring_character_update` exists; `contact_update` is at controller.cpp:796 | [C] clones | **Confirmed** |
| 16 | GLTFLoader r170: EXT_meshopt 2 hits, KHR_meshopt 0 | [C] grep | **Confirmed** |
| 17 | KTX2Loader r170: ETC1S / UASTC / UASTC_HDR; no XUASTC or XUBC7 | [C] grep 21 / 35 / 6 / 0 / 0 | **Confirmed** |
| 18 | We write meshopt codec v0; a v1 stream would break r170 | [C] encoder.js:25,189; glTF-Transform dist index.js:944; **[M] new test** | **Confirmed, and strengthened**. See the precision note P13 |
| 19 | gltfpack docs push KHR_meshopt and `-cz` | [C] meshoptimizer `gltf/README.md:23` | **Confirmed** |
| 20 | basis_universal v2.5 adds XUASTC LDR and XUBC7 | [C] README lines 4, 27-28 | **Confirmed** |
| 21 | KTX-Software v5.0.0-rc2 removed toktx (now `ktx create`); glTF-Transform needs ≥ 4.4.0 | [C] RELEASE_NOTES.md:5,14,55; toktx.ts:40 | **Confirmed**. See P12 (rc = pre-release) |
| 22 | KTX2 runtime: loader 23.5 KB + transcoder 15.1 KB + 245.4 KB | [M] | **Confirmed** |
| 23 | "R3 measured 50.7 → 12.7 MB" GPU textures | [C] R3 §X1; [C] KTX2Loader.js:652-708 | **Problem P6** |
| 24 | KTX2: "no boot JS growth", loader in a lazy asset chunk | [C] main.js:81, director.js:323, manifest groups | **Problem P7** |
| 25 | Shipping the transcoder brings an Apache-2.0 notice duty | [C] basis_universal has a `NOTICE` file | **Confirmed** |
| 26 | Dev overlay only under `__DEV__` (main.js:26); no production instrumentation | [C] main.js:26. `quality.js` measures frame time for dynamic resolution but never exposes it | **Confirmed** |
| 27 | stats-gl: Safari needs the WebKit flag for GPU timing; no LICENSE file, MIT only in package.json | [C] README:15; `find` in the repo and npm package; package.json:8 | **Confirmed** |
| 28 | gl-bench: author says the timer query is unsupported on "many devices"; the getError sync may perturb the frame | [C] README:30 | **Problem P9 (minor)** |
| 29 | Perf panel tool list (Spector, Perfetto, Eruda) | review | **Problem P11 (omission, minor)** |
| 30 | ecctrl needs three ≥ 0.184 and React ≥ 19.2.7; BVHEcctrl needs three ≥ 0.177 and React ≥ 19.1 | [C] package.json; npm registry | **Confirmed** |
| 31 | "ecctrl and BVHEcctrl use collisionCheckIteration = 3" | [C] grep | **Problem P8 (minor)** |
| 32 | Sketchbook archived (Final update 20 Feb 2023), three 0.113, cannon.js | [C] README:8-10; package.json:46 | **Confirmed** |
| 33 | nipplejs uses pageX and getBoundingClientRect, so it "breaks" under the rotated stage | [C] utils.ts:164-165; Collection.ts:136; index.html `#stage.rot { transform: rotate(90deg) … }` | **Confirmed**, with nuance: "needs patching" is more exact (mount the zone outside the stage and rotate the vector). The verdict stands: touch.js is 148 lines and stage-aware (4 `toLocal` calls) |
| 34 | camera-controls: "4 raycasters … near plane has 4 corners" | [C] CameraControls.ts:301 | **Confirmed** |
| 35 | Godot follow camera: whiskers at ±25°, auto-turn 50°/s | [C] follow_camera.gd:12-13, 52-80 | **Confirmed**. Adaptation note: the Godot camera has no manual look. Gate it on "no look input", the way our auto-follow (1.5 s) already does |
| 36 | GDQuest art is CC-BY-NC-SA 4.0 (code MIT) | [C] LICENSE | **Confirmed** |
| 37 | LaFAN1 is CC BY-NC-ND 4.0 | [C] Motion-Matching README:25 | **Confirmed** |
| 38 | AI4Animation: "only for research or education purposes, and not freely available for commercial use"; no root LICENSE | [C] README:400; no LICENSE file | **Confirmed** |
| 39 | Godot TPS demo: assets and music CC-BY 3.0, code MIT | [C] LICENSE.md | **Confirmed** |
| 40 | yuka: MIT, last commit 2023-01-16, module-level scratch vectors | [C] LICENSE; git log; SeparationBehavior.js:4 | **Confirmed** |
| 41 | three-pathfinding does not build navmeshes; recast `crowd.position()` allocates | [C] README:30; crowd.ts:257-262 | **Confirmed** |
| 42 | Octree allocates on contact; three-mesh-bvh handles "100k+" triangles | [C] Octree.js:244,267,293,312,397; three-mesh-bvh README:14 | Octree **confirmed**; bvh capacity is **Problem P10 (minor)** |
| 43 | Licence and last commit of the repos | I re-cloned 25 repos (`study/repos/vro/`) | **Confirmed**. meshoptimizer and JoltPhysics.js had newer commits today; no conclusion changes |

---

## 3. Problems and corrections

### P1. R5-01's main fix does not deliver the notices (category: other; matters because it is an `apply_directly` recommendation)

**Measured [M]** (`out/boot_verify.txt`): a build with `legalComments:'external'` writes **15** `*.LEGAL.txt` files.
- **14 are empty.**
- The one that is not empty holds only the 4-line three.js header ("Copyright 2010-2024 Three.js Authors, SPDX-License-Identifier: MIT"). That is not the MIT permission text.
- The meshopt decoder's notice is **dropped**. Its header uses `//` line comments, which esbuild does not treat as legal comments.
- The fonts are separate files, so esbuild cannot cover them.
- Nothing links to the LEGAL files.

**Correction:** generate one `app/public/THIRD_PARTY_NOTICES.txt` explicitly, containing:
- `node_modules/three/LICENSE`;
- the meshopt decoder line "Copyright (C) 2016-2022 Arseny Kapoulkine, MIT", plus the MIT text;
- the OFL-1.1 text with the Tajawal (Boutros International) and Aref Ruqaa copyright lines;
- later, the basis `LICENSE` and `NOTICE`.

Also correct the build check. It must work per file, not per package: the meshopt decoder lives inside the `three` package but has its own copyright holder.

On impact: "high (legal)" is a judgement. My judgement [J] is that the risk of anyone enforcing an MIT or OFL notice is low and the cost to fix is about an hour, so medium impact, effort S. The recommendation itself stands.

### P2. Fonts are "partly" missing, not fully missing (overstated, minor)

**[M]** (`out/woff2_name.txt`): all 5 shipped WOFF2 files carry their copyright string and the OFL URL in the `name` table (nameID 0 and 14). The licence-text field (nameID 13) is empty.

**[C]** OFL-1.1 condition 2 allows the notice and licence "in the appropriate machine-readable metadata fields … as long as those fields can be easily viewed by the user" (local copy of the OFL text: `node_modules/@fontsource/tajawal/LICENSE:56-61`).

So the copyright notice is already present. The licence text is not. The correction is still to add the OFL text to the notices file, but the gap is smaller than R5 says.

### P3. The shipped `damp` is frame-rate independent; the "peak varies with dt" is a sampling artifact (number wrong)

**[C]** `src/core/math.js:19-20`:
```js
/** Frame-rate independent exponential approach. … */
export const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));
```

**[M]** Velocity at t = 0.1 s is **4.3737 m/s at dt 1/30, 1/60 and 1/120**, identical to 4 decimals.
- The continuous peak acceleration is λ·Δv = 9 × 4 = **36 m/s² at t = 0⁺ for every dt**.
- R5's 31.1 / 33.4 / 34.7 are averages over the first frame, and they converge to 36 as dt shrinks.

**Correction:** the real difference between the two smoothers is the *shape*. Damp has an instant acceleration step. The spring has zero initial jerk. Frame-rate independence is not a difference: both have it.

### P4. R5-02 is oversold for the owner's complaint and may work against it (overstated)

- **The owner complaint is "running feels slow".** The diagnosis (`D-motion-diagnosis.json`, `speed`) traces it to:
  - the top speed of 5.0 m/s;
  - the cadence cap in humanoid.js;
  - the binary run gate at 0.9 with no hysteresis;
  - the absence of speed cues (constant FOV, no dust, camera lag only 0.27 m).

  It measured a hero run t90 of 0.65 s in-game. It already meets the 0.4 s target with the *existing* first-order damp: "Walk→run 6/s (t90 about 0.4 s from 2 to 6)".
- **[M] 100 ms after a walk→run press**, the h = 0.15 spring has delivered 0.95 m/s of the 4 m/s change (24 %). `damp(λ=9)` has delivered 2.37 m/s (59 %), and `damp(λ=6)` about 45 % (analytic). Players judge responsiveness in the first ~100 ms [J]. A critically damped spring is softer at the onset, so it risks feeling *more* floaty, not less.
- **Correction:**
  - Reclassify R5-02 as `needs_experiment`, impact low–medium.
  - Make the hero choice an A/B: diagnosis `damp(6)` against spring h ≈ 0.10–0.15, judged by playtest.
  - The spring (or inertialization) fits best where weight is the point: the camel's surge, camera focus, and clip transitions.
  - Porting the maths (MIT, about 60 lines) is still cheap and fine.

### P5. R5-02's acceptance test contradicts R5's own data (not reproducible)

R5's test says "trajectories at dt 1/30, 1/60, 1/120 agree within 1 cm". But R5's own `r5/out/spring_model.txt` gives the spring's distance in 2 s as **11.134 / 11.234 / 11.184 m**, a **10 cm** spread.

**[M]** With the game's Euler position step (`pos += v*dt`), position at 1 s is 5.201 / 5.168 / 5.151 m (5 cm spread). The closed-form position is 5.135 m.

**Correction:** either integrate position with the spring's closed-form `x` (which `spring_character_update` provides), or set the tolerance to about v·dt/2 (≈ 5–10 cm at 30 Hz).

### P6. The "R3 measured 12.7 MB" figure is computed, and its stated basis is wrong (source does not support)

- R3's 12.7 MB is 50.7 MB × 8/32 bpp, which is arithmetic, not a device measurement.
- R3 justifies 8 bpp by saying "ASTC 4×4, which three r170's KTX2Loader picks first for ETC1S".
- **[C]** `KTX2Loader.js:652-708` says otherwise:
  - The ASTC option has `priorityETC1S: Infinity`. It is used only for UASTC.
  - For ETC1S the first choice is the `etc2Supported` option (priority 1): ETC1 (4 bpp) for opaque, ETC2 (8 bpp) with alpha.
  - Then ETC1, BC7, BC1/BC3 and PVRTC.
- **Correction:** for opaque ETC1S on devices that expose ETC2, the bound is about **6.3 MiB**, not 12.7. 12.7 MB is the right figure for UASTC on ASTC devices, or ETC1S with alpha. Real numbers need an encode run and a device. Which formats each phone's browser exposes was not verified by anyone.

### P7. The cost of KTX2 is moved, not removed, and cheaper steps come first (overstated)

**[C]** The hero model `dhari` is in the `common` group.
- `main.js:81` loads `common` and then `ch1` right after boot.
- `director.js:323-324` awaits the chapter groups at chapter start.

Any KTX2 texture in those groups puts the following on the **time-to-first-gameplay** path:
- KTX2Loader: 23.5 KB;
- the transcoder: 15 KB JS + 245 KB WASM gzip;
- WASM compile and the transcode time on a mid-range phone, which is unmeasured.

So "boot JS does not grow" is technically true but misleading.

V-audit_perf (team evidence; I did not re-run it) found two cheaper steps:
- The decoded RGBA sources stay alive next to the GPU copies: up to about 38 MiB.
- Downsizing 4 oversized textures to 512² saves 16 MiB with no new loader.

It also cites Khronos: compressed files are "not guaranteed" to be smaller.

**Correction:**
1. Do those two steps first.
2. Then try ETC1S on the non-hero groups.
3. Add a test: time-to-first-gameplay and download delta under throttled emulation (labelled as emulation), not just boot JS size.

### P8. ecctrl does not iterate push-out (minor; source does not support)

`collisionCheckIteration = 3` exists only in BVHEcctrl (`src/BVHEcctrl.tsx:100,694`). ecctrl 2.x is Rapier-driven (readme:9) and has no such parameter [C]. R5-07 still stands on BVHEcctrl plus first principles.

### P9. gl-bench paraphrase, and the reach of timer queries on phones (minor; overstated)

The README says EXT_disjoint_timer_query is "not supported on some pc anymore". It does not say "many devices". The author also claims the `gl.getError()` method does "not stall rendering pipeline". R5's "may perturb the frame" is a fair [J], but it contradicts the author and should be labelled that way.

More important: public compatibility data indicates the WebGL timer-query extension is unavailable on Safari/iOS and removed from, or flag-only on, Chrome for Android [S: MDN, web-features, caniuse, Babylon forum; links below].

So on target phones the GPU-ms columns of stats-gl or gl-bench will usually be empty. R5 already advises planning on CPU frame time. Make that the primary metric (p50/p95/p99 from rAF deltas), and treat GPU ms as a desktop-only bonus.

### P10. three-mesh-bvh "fine for 100k+" rests on a desktop demo line (marketing claim, minor)

The evidence is the README headline "Casting 500 rays against an 80,000 polygon model at 60fps!" (README:14). That is an unspecified desktop demo, not phone data. The verdict (lazy chunk, only if needed) does not depend on it.

### P11. R5-05 leaves out the standard free real-device tools (omission, minor)

R5 lists Spector and Perfetto but not:
- **Safari Web Inspector** (iPhone over USB; needs a Mac);
- **Chrome remote debugging** (`chrome://inspect`, Android over USB).

Both are free. They give timelines, memory and console with zero code, and they should come before Eruda. R5-05's in-game panel is still needed for testers without a computer.

### P12. KTX-Software v5.0.0-rc2 is a pre-release (minor; other)

RELEASE_NOTES:18 says it is a pre-release, because KTX spec revision 5 is not yet published. For a reproducible build pipeline, pin a stable v4.4.x (the glTF-Transform minimum) until v5.0.0 is final.

### P13. "Codec v0" applies to vertex streams only (precision, minor)

**[M]** (`out/glb_codec.txt`): in the 20 shipped GLBs, all **114 vertex streams have header 0xa0 (v0)**. All **20 index streams have header 0xe1 (index codec v1)**. r170's decoder handles both: **134 of 134 decoded, 0 failed** (`out/glb_decode_r170.txt`).

**Negative control [M]:** a vertex stream encoded by meshoptimizer 1.3 with `version: 1` (header 0xa1) is **rejected** by r170's decoder: "Malformed buffer data: -1". The v0 stream round-trips.

**Correction:** write the R5-04 rule as "vertex codec v0 only" (index v1 is fine).

This also shows the R5-04 test can be about 30 lines of node, with no DOM or image decoding: parse the GLB JSON, assert the allowed `extensionsUsed`, and call `MeshoptDecoder.decodeGltfBuffer` on every bufferView. It does not need GLTFLoader, which would need image shims under node.

---

## 4. Does anything native-only or phone-hostile slip through?

- R5 rejects every WASM physics engine and every React stack, and keeps the zero-allocation rule. I found no native-only technique presented as a web fit.
- Motion matching and neural animation are correctly rejected on licence and size grounds.
- The only recommendation with a real phone-smoothness risk is **R5-03** (WASM transcode at chapter start; see P7).
- **R5-05** with stats-gl patches `renderer.render` and adds a GPU query when the extension exists. Keep it flag-only, as R5 says.
- **R5-02** is risky for *feel*, not for performance (P4).

## 5. Incidental finding (outside R5's scope; for the lead)

- **[M]** The main tree's `/home/user/haybat-alsahra-1899/app/public/game.js` (mtime 16:23 today) is a **dev build**: 6,981,087 B, unminified, with an inline source map; gzip-9 is 1,594,980 B.
- The deployed checkout's game.js is the 601,717 B release build.
- The chunk files next to the dev game.js are release files (`chunks/builds.json`: `"release": true`).
- If anyone copies `app/public` from the main tree to the platform as it is now, boot JS becomes about **1.6 MB gzip** instead of 334 KB.
- Rebuild in release mode before any future publish.

## 6. Limits of this verification

- No phone and no browser were used. All timings are desktop node; collision timings vary by about ±40 % between runs.
- WebFetch could not reach `openfontlicense.org` or `web3dsurvey.com` (host not allowed in this session). I read the OFL text from the local `@fontsource` LICENSE instead. Timer-query support comes from WebSearch result pages (MDN, caniuse, web-features), not from a device.
- I did not re-run R3's or V-audit_perf's texture measurements (P6 and P7 rely on their files plus my reading of KTX2Loader).
- I did not count the colliders per level.
- No encoder (`ktx`, `basisu`, `gltfpack`) was run.
- The only package code executed was the project's own devDependency meshoptimizer (encoder) and three's bundled decoder, for the codec test.

## Sources

**Outside sources [S]:**
- three.js r170 KTX2Loader (format priorities, lines 652-708): https://github.com/mrdoob/three.js/blob/r170/examples/jsm/loaders/KTX2Loader.js
- three.js r170 GLTFLoader: https://github.com/mrdoob/three.js/blob/r170/examples/jsm/loaders/GLTFLoader.js
- meshoptimizer JS encoder (default v1 at :25, glTF path v0 at :189): https://github.com/zeux/meshoptimizer/blob/master/js/meshopt_encoder.js
- gltfpack README (KHR_meshopt, `-cz`): https://github.com/zeux/meshoptimizer/blob/master/gltf/README.md
- basis_universal README v2.5 and NOTICE: https://github.com/BinomialLLC/basis_universal
- KTX-Software release notes (v5.0.0-rc2 pre-release, legacy tools removed): https://github.com/KhronosGroup/KTX-Software/blob/main/RELEASE_NOTES.md
- glTF-Transform toktx (KTX_SOFTWARE_VERSION_MIN 4.4.0): https://github.com/donmccurdy/glTF-Transform/blob/main/packages/cli/src/transforms/toktx.ts
- stats-gl README (Safari Timer Queries flag): https://github.com/RenaudRohlinger/stats-gl
- gl-bench README (getError method; timer query "not supported on some pc"): https://github.com/munrocket/gl-bench
- BVHEcctrl (collisionCheckIteration): https://github.com/pmndrs/BVHEcctrl/blob/main/src/BVHEcctrl.tsx
- ecctrl (Rapier-based): https://github.com/pmndrs/ecctrl
- nipplejs utils.ts / Collection.ts: https://github.com/yoannmoinet/nipplejs
- camera-controls CameraControls.ts:301: https://github.com/yomotsu/camera-controls/blob/main/src/CameraControls.ts
- Godot follow camera: https://github.com/godotengine/godot-demo-projects/blob/master/3d/platformer/player/follow_camera.gd
- Spring-It-On: https://github.com/orangeduck/Spring-It-On
- Motion-Matching (README:25 LaFAN1 licence; controller.cpp:796): https://github.com/orangeduck/Motion-Matching
- AI4Animation README:400: https://github.com/sebastianstarke/AI4Animation
- GDQuest controller LICENSE: https://github.com/gdquest-demos/godot-4-3d-third-person-controller
- Godot TPS demo LICENSE.md: https://github.com/godotengine/tps-demo
- Sketchbook README: https://github.com/swift502/Sketchbook
- three-mesh-bvh README: https://github.com/gkjohnson/three-mesh-bvh
- three-pathfinding README:30: https://github.com/donmccurdy/three-pathfinding
- recast-navigation-js crowd.ts: https://github.com/isaac-mason/recast-navigation-js
- yuka: https://github.com/Mugen87/yuka
- npm metadata (versions, licences, peer dependencies): https://registry.npmjs.org/ecctrl/latest , https://registry.npmjs.org/three-mesh-bvh/latest , https://registry.npmjs.org/@dimforge/rapier3d/latest , https://registry.npmjs.org/stats-gl/latest , https://registry.npmjs.org/jolt-physics/latest
- Timer-query availability on phones:
  - MDN: https://developer.mozilla.org/en-US/docs/Web/API/EXT_disjoint_timer_query
  - web-features explorer: https://web-platform-dx.github.io/web-features-explorer/features/ext-disjoint-timer-query
  - caniuse: https://caniuse.com/mdn-api_ext_disjoint_timer_query_webgl2_querycounterext
  - Babylon forum: https://forum.babylonjs.com/t/frame-time-counters-gpu-engine-intrumentation-dont-work-on-mobile/25375
- SIL OFL-1.1 condition 2 (read from the local copy `node_modules/@fontsource/tajawal/LICENSE`; official page https://openfontlicense.org/open-font-license-official-text/ was not reachable from this session)

**Team evidence:** `study/R3-performance.md` (§X1, line 252), `study/V-audit_perf.md` (lines 98, 182-190, 266), `study/D-motion-diagnosis.json` (`result.speed`).

**My scripts and outputs** (all under `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/vro/`):

| Script (`scripts/`) | What it does | Output (`out/`) |
|---|---|---|
| `boot_verify.mjs` | Rebuilds the boot set; tests `legalComments` none, eof and external | `boot_verify.txt` |
| (read-only Higgsfield `sandbox_exec`) | Measures the deployed boot set and counts notices | `deployed_boot.txt` |
| `sizes_verify.mjs` + `entries/*` | Package sizes, plus a gzip of the Rapier WASM | `sizes_verify.txt`, `npm_meta.txt` |
| `collide_verify.mjs` | Push-out with 1 and 2 passes | `collide_verify.txt` |
| `feel_check.mjs` | damp vs spring, analytic and sampled | `feel_check.txt` |
| `woff2_name.mjs` | Font name tables | `woff2_name.txt` |
| `thirdparty_inputs.mjs` | Third-party inputs in all outputs | `thirdparty_inputs.txt` |
| `glb_codec.mjs` | Extensions and codec header bytes of the shipped GLBs | `glb_codec.txt` |
| `glb_decode_r170.mjs` | r170 decoder against all GLB streams, plus the v0/v1 negative control | `glb_decode_r170.txt` |

Re-cloned repos are in `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/repos/vro/`.
