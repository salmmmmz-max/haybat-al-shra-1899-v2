# R5: Open-source due diligence for «هيبة الصحراء ١٨٩٩»

Which open-source code can actually help a three.js r170 mobile-web narrative action game, and which only looks like it can.

Author role: engineering lead (study phase, read-only). Date: 2026-11-21.

## Evidence labels (used everywhere)

- **[M]** = measured by me in this study. The command or script is named and the numbers are given. All measurements ran on this Linux box (node 22, esbuild 0.24.0, 4 cores). **None ran on a phone and none used browser emulation.**
- **[C]** = code I read. Given as a file path in my shallow clone (`study/repos/r5/<owner>_<repo>/…`), in `node_modules`, or in my workspace copy of our game (`/home/user/lw/r5_oss/game/…`).
- **[S]** = reported by a source. A link is given in the Sources section.
- **[J]** = my engineering judgement.

Licences were read from the LICENSE file of a `git clone --depth 1`. The exceptions are Eruda and three-perf: their licence comes from npm registry metadata only. Last activity is `git log -1 --format=%ci`. Package sizes are min+gzip of a typical import, bundled by esbuild with `three` external. No package code was executed.

---

## 0. Executive summary

**The main finding [J, backed by M/C].** The study expected libraries to supply our missing systems. They do not. For most systems on the list, our hand-written code already goes further than the open-source JavaScript projects do:
- third-person camera: `actors/camera.js`, 790 lines, with a spring arm, shot solver, soft-lock and cine shots;
- floating touch stick, look drag and dodge flick, aware of the rotated stage: `ui/touch.js`, 148 lines;
- per-foe fight state machine with an attack token: `actors/raiders.js`;
- two-bone foot and arm IK: `actors/humanoid.js`;
- quadruped vertex-shader rig: `actors/quadruped.js`.

The useful open source falls into three groups:
- **Build-time tools**: texture and mesh compression.
- **Small maths we can port**: springs, inertialization and foot-lock.
- **Dev/QA tools that never ship to boot**: profilers and an on-device console.

Physics engines, behaviour-tree libraries and joystick libraries are either far too heavy or a worse fit than what we have.

**The number that decides everything [M].** I built our game in production mode, in memory, with the same options as `tools/build.mjs`.
- The boot set (`game.js` plus 4 static chunks) is **333,810 B gzip-9**, or 280,293 B with brotli-11.
- That leaves **16,190 B of headroom** under the 350 KB boot budget.
- Measured costs of candidate libraries:
  - three-mesh-bvh core: 16.2 KB gzip. It alone would eat the whole headroom.
  - Rapier, compat build: **1,643 KB** gzip. That is 4.9× our entire boot.
  - Jolt: 881–955 KB.
  - recast-navigation: 191–229 KB.
- Anything above roughly 5 KB must go in a lazy chunk or stay out of the game.

**Top 6 open-source moves, ranked by value for this game:**

| # | Move | Projects (licence) | Cost to boot JS | Why |
|---|---|---|---|---|
| 1 | **Ship the licence notices we already owe.** The production build strips every licence header: **0** licence/copyright markers in the shipped JS [M]. three.js's MIT licence requires its notice in copies | three.js (MIT), meshoptimizer decoder (MIT), Tajawal/Aref Ruqaa fonts (OFL-1.1) | 0 B (`legalComments:'external'` or a NOTICES file) | Legal hygiene for a commercial product; effort S |
| 2 | **Port orangeduck's spring/damper set into `core/math.js`** (~60 lines, zero allocations) | Spring-It-On (MIT), Motion-Matching `spring.h` (MIT code) | ≈1 KB | The owner's #1 complaint is movement feel. Model [M]: a spring with half-life 0.15 s reaches 90 % of a 2→6 m/s change in 0.43 s, with peak acceleration 13.6 m/s². The shipped first-order `damp(λ=9)` jumps to 31–35 m/s² at the first frame, and that peak varies with frame rate |
| 3 | **KTX2/Basis textures through the toolchain we already half-own** | KTX-Software (Apache-2.0), basis_universal (Apache-2.0), three r170 `KTX2Loader` (MIT) | 0 B in boot. A lazy 23.5 KB loader, plus a one-time 15 KB JS + 245 KB WASM transcoder [M] | R3 measured 50.7 → 12.7 MB of GPU texture memory. Pin to ETC1S/UASTC LDR: r170's transcoder does not know the new XUASTC modes [C] |
| 4 | **Pin the mesh pipeline to what r170 can decode** | meshoptimizer (MIT), glTF-Transform (MIT): both already in devDeps | 0 B | r170's GLTFLoader knows only `EXT_meshopt_compression`, not `KHR_meshopt_compression` (grep: 2 vs 0 hits) [C]. Our encode path writes codec v0 (`encodeGltfBuffer` defaults to version 0) [C]. One careless upgrade or gltfpack flag would break loading silently |
| 5 | **A real-device performance panel and console behind URL flags, lazy-loaded** | gl-bench (MIT, 2.8 KB), stats-gl (MIT\*, 9.0 KB), Eruda (MIT, 160 KB, flag only), Spector.js (MIT, as a browser extension), Perfetto (Apache-2.0, Android traces) | 0 B in boot | Today's dev overlay is compiled out of production (`__DEV__`) [C]. Nobody can measure the target mid-range phones. GPU timer queries need a feature flag on Safari [S], so plan on CPU frame time and percentiles |
| 6 | **When levels get real meshes (ledges, wells, walls): three's own Octree + Capsule first, three-mesh-bvh second** | three r170 `math/Octree.js` + `Capsule.js` (MIT); three-mesh-bvh (MIT, very active) | 2.1 KB vs 16.2 KB (lazy) [M] | Our collision is an analytic heightfield plus circles, and it is cheap: 0.19 µs per call at 50 colliders, 2.8 µs at 1,000 (desktop) [M]. Add mesh collision only where a level needs it |

\* stats-gl declares MIT in `package.json`, but neither the repo nor the npm package contains a LICENSE file [C]. That is a small attribution risk.

**What not to adopt [J, with M numbers]:**
- Rapier: 1.64 MB gzip.
- Jolt: 0.88–0.96 MB. It is the best open character controller and ragdoll, but too big for us.
- cannon-es: 27.6 KB, with no kinematic character controller.
- nipplejs: it reads `pageX` and `getBoundingClientRect`, so it breaks under our CSS-rotated portrait stage [C].
- ecctrl and BVHEcctrl: React/R3F only, and they need three ≥ 0.184 or ≥ 0.177 [C].
- Behaviour-tree libraries: mistreevous is 10.5 KB; behavior3js has been dead since 2018.
- Motion matching and neural animation: orangeduck's LaFAN1 data is CC BY-NC-ND; AI4Animation is "not freely available for commercial use" [C].
- Any GDQuest art: CC-BY-NC-SA [C].

---

## 1. Method and limits

1. I read `ENV-FACTS.md`, `docs/LEAN.md` and `docs/ARCHITECTURE.md`, and our relevant code in my workspace copy. I also read the R1, R2 and R3 summaries and the camel diagnosis `D-motion-diagnosis.json`, to avoid duplicating them.
2. I shallow-cloned **35 repositories** into `study/repos/r5/`. Big ones used a blob filter or `--no-checkout`, keeping only the LICENSE and key scripts. Then I read the LICENSE, `git log -1`, and the key source files of each.
3. I downloaded 21 npm tarballs from `registry.npmjs.org` into `study/r5/pkgs/node_modules`, extracted with `tar` (no `npm install`, no lifecycle scripts). I bundled a typical import of each with esbuild (`study/r5/scripts/bundle_sizes.mjs`, results in `study/r5/out/bundle_sizes.txt`). esbuild parses the code and does not run it.
4. I built our own game in memory (`study/r5/scripts/boot_size.mjs`) and checked whether licence headers survive minification (`study/r5/scripts/license_check.mjs`).
5. I ran two small models of my own code: circle-collider cost (`collide_bench.mjs`) and damp vs spring (`spring_model.mjs`). They are models, not the game, and ran on a desktop.

**Limits (honest):**
- **The web-search budget for this session ran out** before I could search widely, for example for open-source procedural quadruped gait projects and attack-token implementations. I relied on clones of projects I could name, on npm metadata, and on raw files from the three.js r170 tag. A wider search could surface a quadruped-gait reference I missed.
- No real phone. No browser was run for this report. Every size and timing number is from desktop tooling.
- GitHub stars and issue counts were not collected, because `api.github.com` is blocked. Activity is judged only from the last commit date and the changelogs.
- I did not run any encoder (`ktx`, `basisu`, `gltfpack`), so I give no new KTX2 file-size numbers. KTX2 GPU-memory numbers come from R3.

---

## 2. Our baseline: what decides "fit"

| Constraint | Value | Evidence |
|---|---|---|
| Boot JS (game.js + static chunks) | **333,810 B gzip-9** (280,293 B brotli-11) | [M] `boot_size.txt`. It matches STATE.md's "≈333 KB" |
| Headroom under 350 KB | **16,190 B** | [M] |
| three.js core in boot | 144,198 B gzip (shared chunk; 558.5 of its 565 KB minified is `three/build`) | [M] `chunk_inputs.mjs` |
| three addons already in boot | GLTFLoader, meshopt decoder, SkeletonUtils, BufferGeometryUtils: 71.9 KB minified | [M] metafile |
| Licence notices in shipped JS | **0** with `legalComments:'none'` (as shipped); 3 with `'eof'` | [M] `license_check.txt`; `tools/build.mjs:51` [C] |
| Collision model | Heightfield `terrain.heightAt` + `props.colliders` circles `{x,z,r}` + camera blocker boxes + actor capsules. No triangle meshes | [C] `actors/player.js:86-110`, `actors/camera.js:135-176` |
| Cost of that model | 0.19 / 0.46 / 2.83 µs per push-out call for 50 / 200 / 1,000 circles (desktop node) | [M] `collide_bench.txt` |
| Movement smoothing | First-order `damp(cur,target,λ,dt)`; hero accel λ 9 / decel λ 14; camel 2.5 / 4 | [C] `core/math.js:20`, `actors/player.js:419,469` |
| Stage | CSS-rotated landscape stage in portrait. All UI uses `G.stage.toLocal()` | [C] ARCHITECTURE §1 |
| Rules | Zero allocations per frame; no new npm runtime deps; three r170 only; sim-time only | [C] LEAN.md |
| Mesh pipeline | gltf-transform 4.5.1 + meshoptimizer 1.3.0 (`dedup`, `prune`, `resample`, `weld`, `quantize`, WebP via sharp, `meshopt` medium, `simplifyWithAttributes` LODs) | [C] `tools/assets.mjs:28-31,464-468,501-531` |

---

## 3. Master table: every project checked, ranked by value to us

"Cost" is min+gzip of a typical import [M], with `three` external. Where a project is not shipped, the cost is marked n/a.

| Rank | Project (URL) | Lang / engine | Licence (from LICENSE) | Last commit | Cost (gzip) | Fit with our stack | Verdict |
|---|---|---|---|---|---|---|---|
| 1 | meshoptimizer (zeux/meshoptimizer) | C++, JS/WASM | MIT | 2026-10-14 | decoder 6.0 KB (already in boot via three) | Already used | **Keep; pin EXT + codec v0** |
| 2 | glTF-Transform (donmccurdy/glTF-Transform) | TS (node) | MIT | 2026-10-16 | build-time | Already used (4.5.1) | **Keep; add a `toktx` step** |
| 3 | KTX-Software (KhronosGroup/KTX-Software) | C/C++ CLI | Apache-2.0 plus REUSE mix (BSD, MIT, Zlib, CC0…). Special case: the ETC decoder is not OSS but is only used by libktx GL upload, which we never ship | 2026-11-18 (v5.0.0-rc2) | build-time | `ktx create` called from `assets.mjs` (we already use `execFileSync`) | **Adopt as a build tool** |
| 4 | basis_universal (BinomialLLC/basis_universal) | C++/WASM | Apache-2.0 | 2026-10-30 (v2.5) | runtime transcoder shipped by three: 15.1 KB JS + 245.4 KB WASM, fetched once | Use three r170's bundled copy; ETC1S/UASTC LDR only | **Adopt via KTX2Loader** |
| 5 | three.js r170 addons (mrdoob/three.js) | JS | MIT | pinned r170 | KTX2Loader 23.5; Octree+Capsule 2.1; CCDIKSolver 1.6 | Native | **Use as needed** |
| 6 | Spring-It-On (orangeduck/Spring-It-On) | C (raylib) | MIT | 2026-03-23 | port ≈ 1 KB | Scalar maths, zero-alloc | **Port** |
| 7 | gl-bench (munrocket/gl-bench) | JS | MIT | 2025-06-03 | 2.8 KB | Lazy, flag-gated | **Adopt (QA)** |
| 8 | stats-gl (RenaudRohlinger/stats-gl) | TS | MIT per package.json; **no LICENSE file** | 2026-07-10 | 9.0 KB | Patches `renderer.render` | **Adopt (QA), alternative to 7** |
| 9 | Eruda (liriliri/eruda; not cloned) | JS | MIT (npm metadata) | npm 2025-06-15 | 160.2 KB | Only behind `?debug=1` | **Adopt (QA, flag only)** |
| 10 | Spector.js (BabylonJS/Spector.js) | TS | MIT | 2026-11-13 | 325.8 KB as an import | Use the browser extension | **Tool only** |
| 11 | Perfetto (google/perfetto) | C++/TS tool | Apache-2.0 | 2026-11-20 | n/a | Android system traces (thermal, GPU frequency) on real devices | **Tool only** |
| 12 | Motion-Matching (orangeduck/Motion-Matching) | C++ | MIT code; **LaFAN1 data CC BY-NC-ND 4.0** | 2025-02-05 | n/a | Ideas: inertialization, contact foot-lock, spring trajectory | **Port ideas, never the data** |
| 13 | three-mesh-bvh (gkjohnson/three-mesh-bvh) | JS | MIT | 2026-11-19 | core 16.2 / all 30.3 KB | Peer three ≥ 0.159 → OK on r170; pooled internals | **Later, lazy chunk** |
| 14 | Godot demo projects (godotengine/godot-demo-projects) | GDScript | MIT | 2026-10-08 | n/a | Ideas: whisker auto-turn camera, physics interpolation | **Ideas** |
| 15 | camera-controls (yomotsu/camera-controls) | TS | MIT | 2026-02-02 | 10.6 KB | Orbit/viewer controller, not a game follow camera | **Ideas (smoothDamp, near-plane test)** |
| 16 | yuka (Mugen87/yuka) | JS | MIT | **2023-01-16** (inactive) | subset 21.2 / all 31.9 KB | Own math types; zero-alloc steering | **Ideas (Regulator, OffsetPursuit, Wander)** |
| 17 | Godot TPS demo (godotengine/tps-demo) | GDScript | Code MIT; **assets and music CC-BY 3.0** | 2026-08-31 | n/a | Aim-prepare telegraph FSM | **Ideas** |
| 18 | three-pathfinding (donmccurdy/three-pathfinding) | JS | MIT | 2026-10-05 | 3.4 KB | Needs a hand-authored navmesh | **Later, if a camp/village needs paths** |
| 19 | recast-navigation-js (isaac-mason/recast-navigation-js) | TS + WASM | MIT | 2026-10-30 | 228.6 KB (compat) or 60.2 JS + 131.3 WASM | Small allocations in getters | **Later, only for crowds/mazes** |
| 20 | GDQuest 3D controller (gdquest-demos/godot-4-3d-third-person-controller) | GDScript | Code MIT; **art CC-BY-NC-SA 4.0** | 2026-08-15 | n/a | Simple and readable | **Ideas only; never the art** |
| 21 | Sketchbook (swift502/Sketchbook) | TS, three 0.113, cannon.js | MIT | 2024-10-10 (README: archived Feb 2023) | n/a | Old three; per-frame allocations | **Ideas only** |
| 22 | ecctrl (pmndrs/ecctrl) | TSX (R3F + Rapier) | MIT | 2026-09-06 | n/a | Peer three ≥ 0.184, React ≥ 19.2.7 | **Not usable; ideas** |
| 23 | BVHEcctrl (pmndrs/BVHEcctrl) | TSX (R3F + three-mesh-bvh) | MIT | 2025-08-14 | n/a | Peer three ≥ 0.177, React ≥ 19.1 | **Not usable; ideas** |
| 24 | mistreevous (nikkorn/mistreevous) | TS | MIT | 2026-08-07 | 10.5 KB | A behaviour tree is overkill next to our FSM + async scopes | **Not needed** |
| 25 | LimboAI (limbonaut/limboai) | C++ (Godot) | MIT | 2026-10-30 | n/a | BT + HSM design | **Reference** |
| 26 | beehave (bitbrain/beehave) | GDScript | MIT | 2026-09-20 | n/a | BT design | **Reference** |
| 27 | Unity Open Project 1 "Chop Chop" (UnityTechnologies/open-project-1) | C# (Unity) | Apache-2.0 | 2022-06-26 (inactive) | n/a | ScriptableObject FSM, event channels | **Low** |
| 28 | Quick_3D_RPG (simondevyoutube/Quick_3D_RPG) | JS, three 0.118 (CDN) | MIT | 2020-12-21 | n/a | Tutorial; per-frame allocations | **Toy** |
| 29 | ThreeJS_Tutorial_ThirdPersonCamera (simondevyoutube) | JS | MIT | 2020-11-16 | n/a | `new Vector3` every frame; no collision | **Toy** |
| 30 | THREE.IK (jsantell/THREE.IK) | JS (FABRIK) | MIT | 2021-10-27 | n/a | We already have analytic two-bone IK | **Not needed** |
| 31 | nipplejs (yoannmoinet/nipplejs) | TS | MIT | 2026-05-26 | 6.2 KB | Breaks under the rotated stage | **Not suitable** |
| 32 | cannon-es (pmndrs/cannon-es) | TS | MIT | 2024-01-06 | 27.6 KB | No kinematic character controller | **Not needed** |
| 33 | Rapier.js (dimforge/rapier.js) | Rust→WASM | Apache-2.0 | 2026-07-12 | **1,643 KB** (compat); WASM 1,169 KB | Excellent kinematic character controller, but size kills it | **Not suitable** |
| 34 | JoltPhysics.js (jrouwe/JoltPhysics.js) | C++→WASM | MIT | 2026-11-21 | **955 KB** (compat); 134 JS + 747 WASM | Best open character controller (CharacterVirtual) and ragdolls | **Not suitable now** |
| 35 | behavior3js (behavior3/behavior3js) | JS | MIT | **2018-10-21** | n/a | Dead | **No** |
| 36 | JLPM22/MotionMatching | C# (Unity) | MIT | 2026-04-24 | n/a | Needs a mocap database; Unity only | **Not suitable** |
| 37 | AI4Animation (sebastianstarke/AI4Animation) | C#/Python | README: "only for research or education purposes, and not freely available for commercial use"; data CC BY-NC 4.0 (no root LICENSE file) | 2026-04-17 | n/a | Quadruped MANN is research | **Not suitable (licence)** |
| 38 | three-perf (TheoTheDev/three-perf; not cloned) | TS | MIT (npm) | — | pulls troika-three-text + tweakpane | Too heavy for a phone overlay | **No** |

---

## 4. Domain by domain

### 4.1 Collision and physics

**What we have [C].** The ground comes from `terrain.heightAt`. Solids are circles pushed out in plan (`player.js:86-110`), and camels are two circles. The camera tests a segment against the heightfield (stepped at 0.45 m), against camera-blocker boxes, against colliders (as vertical cylinders with a height per type) and against actor capsules (`camera.js:135-176`). This is right for an open desert and almost free: **0.19 µs per call for 50 circles and 2.8 µs for 1,000** on desktop node [M]. Even at 10× slower on a mid-range phone [J], 1,000 colliders would cost under 30 µs of a 16.7 ms frame.

**When we would need more [J].** We need mesh collision when a chapter has walkable or blocking shapes that are not "a circle on a heightfield": rock ledges in the wadi, a well rim, mud-brick walls, tent ropes, stairs on a fort. Two candidates:

| | three r170 `Octree` + `Capsule` | three-mesh-bvh 0.9.18 |
|---|---|---|
| Cost | **2.1 KB gzip** [M]; already in our `three` dependency | 16.2 KB core / 30.3 KB all [M]; a new runtime dep |
| How | `octree.fromGraphNode(group)`, then `capsuleIntersect(capsule)` → `{normal, depth}` and push out. This is the pattern of the r170 `games_fps` example [C][S] | `MeshBVH` per geometry plus `shapecast` with your own triangle–capsule test (example `characterMovement.js:317-412`) [C] |
| Allocation | Allocates on contact: `return {normal: …clone(), …}` (`Octree.js:244,293,312,400,434`) [C]. Fork it into `src/` (546 lines, MIT) and write into scratch objects | Internals are pooled (`PrimitivePool`, `ExtendedTrianglePool`; `shapecast.js:10-25`) [C]. The example's arrow-function callbacks allocate per call; hoist them |
| Memory | One `Triangle` object per triangle (`Octree.js:502-510`): fine for ≤ ~20k collider triangles [J] | Packed typed-array BVH: fine for 100k+ ("500 rays against an 80,000 polygon model at 60fps") [S] |
| Maintenance | Moves with three | Very active (last commit 2026-11-19), MIT, high code quality [C] |
| Verdict [J] | **First choice.** Zero new dependencies, tiny | Only if collider meshes grow large, or camera occlusion against meshes is needed. Load it in that chapter's lazy chunk |

**Physics engines [M/C/J].**
- **Rapier 0.21**: Apache-2.0. Its `KinematicCharacterController` has slide, autostep, slope limits and snap-to-ground (`src.ts/control/character_controller.ts:181-316`) [C]. But it costs **1,643 KB gzip** (compat build) or 1,169 KB of WASM [M]. Each `computeColliderMovement` also allocates a raw WASM vector and frees it (`intoRaw … free()`) [C].
- **Jolt (JoltPhysics.js)**: MIT and very active. It has `CharacterVirtual`, heightfields and ragdolls (Examples: `character_virtual.html`, `heightfield.html`, `rig/`) [C]. It costs **881–955 KB gzip** [M].
- **cannon-es**: 27.6 KB, MIT, last commit 2024-01. It has no character controller [C]. Sketchbook shows the usual workaround: a floating capsule plus a feet raycast (`Character.ts:790-892`) [C].

Verdict: none of the three earns its bytes in a single-player story game with scripted set pieces. Revisit Jolt only if ragdoll deaths or physical vehicles become design pillars, and then only in a lazy chunk [J].

**Character-controller ideas worth copying (rewrite, not import) [C/J]:**
- **Floating capsule with a spring to the ground** (ecctrl/BVHEcctrl: `floatHeight`, `floatSpringK`, `collisionCheckIteration = 3`; `BVHEcctrl.tsx:94-100,1026-1036`). It is relevant once we have uneven mesh ground, such as ledges. On a pure heightfield, our direct `heightAt` snap is already right.
- **Iterated push-out (3 passes)**. It avoids corner jitter when two colliders overlap. Ours does one pass over all circles (`player.js:88-92`). Two passes cost under 1 µs [M-scale] and remove the case where pushing out of one circle pushes you into another [J].

### 4.2 Movement feel: springs, acceleration, inertialization

**The owner's complaint** is that running feels slow and the camel is not clearly faster. The camel diagnosis traced most of it to speeds and animation cadence. It proposes run 6.0 m/s and walk→run t90 ≈ 0.4 s (`D-motion-diagnosis.json` → `speed.proposal`).

**The open-source piece that helps:** Daniel Holden's spring set, MIT, about 200 lines of C/C++, in two repos:
- `Spring-It-On/common.h` and `controller.c`: `spring_character_update` [C];
- `Motion-Matching/spring.h`: `damper_exact`, `simple_spring_damper_exact`, `decay_spring_damper_exact`, `inertialize_transition`/`_update`, and `damp_adjustment_exact` [C].

Both are scalar or vec3 closed-form maths: exact for any `dt`, with no allocation once ported to JS with module-level state [J].

**Model I ran** (`spring_model.mjs`, walk 2 → run 6 m/s; a model, not the game) [M]:

| Smoother | t90 (s) at dt 1/30 / 1/60 / 1/120 | Peak acceleration (m/s²) | Frame-rate independent? |
|---|---|---|---|
| Shipped first-order `damp(λ=9)` | 0.267 / 0.267 / 0.258 | 31.1 / 33.4 / 34.7, all at the first frame | t90 roughly; the peak and the jerk depend on dt |
| Ported velocity spring, half-life 0.20 s | 0.567 / 0.567 / 0.567 | 10.2 / 10.2 / 10.2 | Yes |
| Ported velocity spring, half-life 0.15 s | 0.433 / 0.433 / 0.425 | 13.5 / 13.6 / 13.6 | Yes |

**Reading [J].** A first-order damp gives an instant kick of acceleration. Players read that as "snappy then sluggish", because the curve front-loads and then crawls to the target. A critically damped velocity spring starts with zero jerk and reaches the diagnosis's 0.4 s target with 2.5× lower peak acceleration. The same function can drive:
- the camel speed (half-life ≈ 0.35–0.5 s gives weight);
- the camera focus (today `damp` 18/s on xz);
- head-look.

**Inertialization** (`inertialize_transition/update`) is the trick that replaces cross-fades with an offset that decays to zero. Pros: no blend cost, no foot-sliding during the blend, and it works with the clips we have. It is the right tool for clip switches that currently pop or slide (walk ↔ run, the stance overlay on and off) [J]. It is per-bone quaternion maths, so it needs a careful port into `humanoid.js` (effort M).

**Other projects for movement [C]:**
- **Sketchbook**: `VectorSpringSimulator.ts` (fixed-rate spring frames, but it clones vectors every frame), start/stop-walk states (`StartWalkForward.ts`, `EndWalk.ts`), idle rotate-in-place states. These are good ideas for a turn-in-place animation, but the code is not reusable: three 0.113 and archived.
- **GDQuest controller** (`player/player.gd`): `move_speed 8.0`, `acceleration 6` via `velocity.lerp(target, acceleration*delta)`, which is frame-rate dependent, and `rotation_speed 12`. Useful as a sanity point that stylised action heroes run ≥ 6 m/s. Note that our 5.0 is below it.
- **Godot `3d/physics_interpolation`**: fixed-timestep simulation plus render interpolation [S]. This is the clean answer to R3's frame-pacing issue if we ever move gameplay to a fixed tick. It is not needed for the frame-cap fix itself [J].

### 4.3 Third-person camera

Our `camera.js` (790 lines) already has a spring arm that never goes under the terrain, line-of-sight costs against boxes, cylinders and capsules, a shot solver for dialogue, soft-lock, sky mode and cine shots [C]. No open-source JS camera comes close for a game. `camera-controls` is an orbit/viewer controller [C], and the SimonDev tutorial is a toy (`new THREE.Vector3` every frame, no collision) [C].

Three ideas worth lifting (rewrite, about 50 lines total) [C/J]:
1. **Whisker auto-turn** (Godot `3d/platformer/player/follow_camera.gd`). It casts the centre ray plus two rays at ±25°. If only one side ray is blocked, the camera rotates away at 50°/s before the centre ray is occluded. That prevents the "pop-in" when a tent or rock slides between the camera and Dhari. We can reuse our existing `lineCost()` for the rays.
2. **Near-plane four-corner test** (camera-controls: "The collision test uses 4 raycasters from the camera since the near plane has 4 corners", `CameraControls.ts:301`). It catches clipping through thin geometry that a single centre segment misses.
3. **Unity-style `smoothDamp` with a max speed** (camera-controls `utils/math-utils.ts:51-90`, from Game Programming Gems 4). It is a critically damped follow that is also speed-capped. That stops the camera whipping after a teleport or a cine release, which a plain damp does not cap.

Cinemachine was cloned by R1 (`repos/r1/cm`). It is under the Unity Companion License: ideas only, never code, outside Unity.

### 4.4 Enemy AI: steering, FSM/BT, attack tokens, navigation

**What we have [C].** `raiders.js` has a per-foe state machine:
- states `idle | approach | circle | windup | strike | recover | guard | stagger | feint | down | yielded | flee`;
- circling with tangential drift, radial correction and separation (`raiders.js:313-330`);
- a token owned by `combat.js`.

R2 already measured relay tokens (E2) and recommends them.

**What open source adds [C/J]:**
- **yuka** (MIT, inactive since 2023-01). Its value is design patterns, not the package:
  - `Regulator`: think at N Hz. Far wolves and raiders could think at 10 Hz and save CPU on low-tier phones.
  - `OffsetPursuitBehavior`: formation slots, for camel caravan strings and a wolf pack holding flanks.
  - `InterposeBehavior`: a guardian NPC stepping between Dhari and a threat.
  - `WanderBehavior`: idle animals.
  - `Vision` and `MemorySystem`: perception that forgets, for stealth-ish raid beats.

  The code is clean and zero-alloc (module-level scratch vectors, e.g. `SeparationBehavior.js`), but it uses its own `Vector3`/`Matrix4` types, so importing means syncing transforms. The import also costs 21 KB for just 8 classes [M], more than our headroom. **Rewrite the 3–4 behaviours we want (~150 lines).**
- **Behaviour trees** (mistreevous MIT 10.5 KB; LimboAI and beehave for Godot; behavior3js dead). A BT pays off with many enemy types and designers editing trees. We have one fight model plus scripted beats run by async scopes, and that is the better tool for narrative [J]. **Not needed.**
- **Godot TPS demo** `red_robot.gd`: approach → aim (`AIM_PREPARE_TIME 0.5 s`, then `AIM_TIME 1.0 s`) → shoot, plus a hit reaction. It confirms the telegraph-then-commit structure R2 recommends for the rifle-armed raider variant [C].
- **Chop Chop** (Apache-2.0, inactive 2022): data-driven state machines with conditions and actions as ScriptableObjects, health with a hit flash. Simpler than ours; low value [C].
- **No open-source attack-token implementation was found** within the clones I could make. The web search that would have looked for one was blocked by the budget limit. Our token plus R2's relay rule is already more developed than the Godot and Unity demos I read, none of which has tokens [C].

**Navigation [C/J].** Open desert needs no navmesh. If a chapter adds a camp maze or a village:
- **three-pathfinding** (3.4 KB, MIT, active) does A* plus funnel on a navmesh you author in Blender. It does not build navmeshes (README) [S]. Cheap, and enough for NPCs walking around tents.
- **recast-navigation-js** (MIT, active) builds navmeshes at runtime and has `DetourCrowd` (local avoidance for many agents). It costs 191 KB (WASM split) or 229 KB (compat) [M]. Its getters allocate (`position()` returns a new `{x,y,z}`, `crowd.ts:257-262`); call `raw.get_npos(i)` directly. Only worth it for a large crowd scene in a lazy chunk.

### 4.5 Animation: blending, IK, quadruped gaits, motion matching

- **three r170 built-ins** [C]:
  - `AnimationUtils.makeClipAdditive` / `AdditiveAnimationBlendMode` (6 hits in `three.module.js`; example `webgl_animation_skinning_additive_blending.html`). This is the zero-dependency way to do R2-02b "armoured hit flinch" if we author a short flinch clip. Otherwise do it procedurally, as R2 proposes.
  - `CCDIKSolver`: 1.6 KB [M], zero-alloc (module-level scratch, `CCDIKSolver.js:16-25`). It is a fallback only: our analytic two-bone IK (`humanoid.js:272+`) is cheaper and more stable for legs and arms [J].
- **orangeduck Motion-Matching** (MIT code). The motion-matching search itself needs a large mocap database, and the bundled database derives from **LaFAN1 (CC BY-NC-ND 4.0)** per the README [S]. **Not suitable.** But `contact_update()` (`controller.cpp:796-880`) is a clean **foot-lock with inertialized unlock**: lock the foot at contact, release when it drifts past `unlock_radius`, and blend the release with an inertializer. It is a drop-in idea for our existing foot IK, to kill residual foot slide. Port the idea, not the data [J].
- **JLPM22/MotionMatching** (Unity, MIT) and **AI4Animation** (research/education only, data CC BY-NC 4.0): **not suitable** (engine plus licence). AI4Animation's Mode-Adaptive Neural Networks are the state of the art for quadruped (dog) locomotion [S], but they are unusable for a commercial web game.
- **Camel gait.** I found no open-source procedural quadruped gait for three.js/WebGL that would beat the in-house **Option B** in the camel diagnosis: a better vertex-shader rig with a CPU gait solver, 0 skinned meshes, about 2–3 days. With my search budget gone, this is "not found", not "does not exist". The OSS contribution here is maths:
  - orangeduck springs and inertialization for pad lock and gait blends;
  - the dynamic-similarity (Froude) gait transitions the diagnosis already cites.

  I also do not recommend CCDIKSolver for the camel: the diagnosis's planar two-bone IK per leg is the better fit.

### 4.6 Mobile performance tooling

**Texture compression (build plus runtime) [C/S/M]:**
- **KTX-Software v5.0.0-rc2** (`RELEASE_NOTES.md`). It removed the legacy `toktx` and provides `ktx create`. glTF-Transform's `toktx()` transform shells out to `ktx` and requires KTX-Software ≥ 4.4.0 (`packages/cli/src/transforms/toktx.ts:40,279`). It is exported from `@gltf-transform/cli` (`cli.ts:1838`). Alternatively, call `ktx create` directly from `assets.mjs`, which already uses `execFileSync`.
- **basis_universal v2.5** has eight codecs, including the new XUASTC LDR and XUBC7 (README) [S]. **But the r170 `KTX2Loader` handles only ETC1S, UASTC and UASTC_HDR** (grep: `ETC1S` 21 hits, `UASTC_HDR` 6, XUASTC 0) [C]. **Encode only ETC1S (albedo, scatter, props) or UASTC LDR 4×4 (hero/terrain detail, normal-like data).** Do not use XUASTC until three is upgraded and its transcoder is replaced.
- **Runtime cost [M]:**
  - `KTX2Loader` bundle: 23.5 KB gzip. Put it in the asset-loading lazy chunk, not boot.
  - Transcoder: `basis_transcoder.js` 15.1 KB + `.wasm` 245.4 KB gzip, fetched once and cacheable. It runs in a worker.
  - GPU memory: R3's measurement (50.7 → 12.7 MB) is the payoff.
- **Licence:** we would redistribute the basis transcoder WASM/JS. Apache-2.0 §4 requires shipping the licence (and any NOTICE). Add it to the notices file (§5).

**Mesh optimisation [C].** We already use meshoptimizer and glTF-Transform well:
- attribute-aware simplification with seam handling;
- `Permissive` LOD2;
- quantisation and meshopt compression.

Gaps and traps:
- **r170 decodes only `EXT_meshopt_compression`** (`GLTFLoader.js`: `EXT_meshopt_compression` 2 hits, `KHR_meshopt_compression` 0). gltfpack's docs now recommend `KHR_meshopt_compression` with `-cz` for maximum compression (`gltf/README.md:23`) [S]. **Do not switch until three is upgraded.**
- meshoptimizer 1.3's JS encoder sets vertex codec v1 as its global default (`meshopt_encoder.js:25`), but `encodeGltfBuffer` passes version 0 when none is given (`:189`). glTF-Transform calls it without a version (`extensions/dist/index.js:944`). **We write v0 today, which r170's 2022-era decoder reads** (`meshopt_decoder.module.js` header "2016-2022") [C]. Anyone who passes `version: 1`, or uses a future glTF-Transform default, could break loading on r170 [J]. Add a load test.
- Unused but useful glTF-Transform functions: `instance()` (EXT_mesh_gpu_instancing for repeated props), `join()`, `palette()`, `reorder()` (`packages/functions/src/*`) [C]. They are marginal for us at 30–59 draw calls (R3) [J].

**Profiling and diagnostics [C/S/M].** Today's dev overlay (fps, ms, calls, triangles, textures) exists only when `__DEV__` is set (`main.js:26`) [C]. The production build on a real phone has no instrumentation, so the team is blind on mid-range devices.

| Tool | What it gives on a phone | Size | Caveat |
|---|---|---|---|
| gl-bench (MIT) | CPU/GPU load %, fps, logger callback | 2.8 KB [M] | GPU% uses a `gl.getError()` sync. Its author notes `EXT_disjoint_timer_query` is unsupported on many devices [S]. The sync can perturb the frame [J] |
| stats-gl (MIT\*) | fps, CPU ms, GPU ms via `EXT_disjoint_timer_query_webgl2` (`core.ts:287`) | 9.0 KB [M] | Safari needs "WebGL Timer Queries" enabled under WebKit feature flags (README) [S]. It patches `renderer.render` (`core.ts:565-587`) |
| Eruda (MIT) | Full on-device console, network and storage panels, no desktop needed | 160.2 KB [M] | Only behind `?debug=1`, dynamically imported |
| Spector.js (MIT) | Frame capture: every GL call, state, shaders | 325.8 KB as a library [M] | Use the browser extension on desktop, or the CDN bundle on a debug URL |
| Perfetto (Apache-2.0) | Android system traces: CPU/GPU frequency, thermal throttling, jank | n/a (tool) | Needs a USB-connected Android device |

### 4.7 Virtual joystick and touch

**nipplejs 1.0.4** (MIT, active, 6.2 KB [M]) computes positions from `pageX`/`pageY`, `window.scrollX` and `zone.getBoundingClientRect()` (`packages/nipplejs/src/utils.ts:164,217`, `Collection.ts:136`) [C]. Under our portrait mode the stage is rotated 90° with CSS, so its vectors and nipple placement would be rotated and wrong unless we patch it [J]. Ours (`touch.js`) already does the following, in 148 lines:
- maps through `G.stage.toLocal`;
- a floating origin, dead zone 0.12 and run gate 0.9;
- per-pointer ids;
- a look drag with a dodge flick;
- hold buttons that steer the camera after 12 px.

**Keep ours.** One idea from nipplejs worth a playtest: the `follow` option (`Collection.ts:528-545`), where the base drags along when the thumb leaves the radius. It avoids the thumb drifting off the stick during long runs [J]. R1 covers stick ergonomics in depth.

---

## 5. Licence compliance (a real gap found in the shipped build)

**Measured [M].** `tools/build.mjs:51` sets `legalComments: 'none'`. An in-memory build with those options contains **0** licence/copyright markers in all shipped JS. The same build with `'eof'` keeps 3. three.js ships `@license … SPDX-License-Identifier: MIT` at the top of `three.module.js` [C]. The MIT licence requires "the above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software" [C, `node_modules/three/LICENSE`].

What we ship today, and what each licence needs:

| Component (shipped) | Licence | Obligation | Status |
|---|---|---|---|
| three.js r170 core and addons (GLTFLoader, SkeletonUtils, BufferGeometryUtils) | MIT | Include the copyright and licence text | **Missing** |
| meshopt decoder (inside three addons) | MIT (Arseny Kapoulkine) | Same | **Missing** |
| Tajawal, Aref Ruqaa WOFF2 (`@fontsource/*`) | OFL-1.1 | The copyright notice and licence must accompany redistributed copies (stand-alone text is fine) | **Missing** (no notices file in `app/public`) |
| basis transcoder (if KTX2 is adopted) | Apache-2.0 | Include the licence and the NOTICE if present | Future |
| three-mesh-bvh, gl-bench, stats-gl, Eruda (if adopted) | MIT | Notice. stats-gl has no LICENSE file, so attribute "stats-gl authors / Renaud Rohlinger, MIT (package.json)" | Future |

**Never copy (reference only):**

| Source | Licence | Why we cannot use it |
|---|---|---|
| GDQuest art | CC-BY-NC-SA 4.0 | Non-commercial and share-alike |
| LaFAN1-derived data in orangeduck/Motion-Matching | CC BY-NC-ND 4.0 | Non-commercial, no derivatives |
| AI4Animation code and data | Research/education only; data CC BY-NC 4.0 | Not for commercial use |
| Godot TPS demo assets | CC-BY 3.0 | Attribution is required if ever used |
| Cinemachine | Unity Companion License | Code can be used only with Unity |

**Fix (S, 0 boot bytes):** set `legalComments: 'external'`, so esbuild writes `*.LEGAL.txt` next to the bundle. Alternatively, generate `app/public/THIRD_PARTY_NOTICES.txt` from `node_modules/*/LICENSE*` of the shipped packages plus the font licences. Then add one line to the end-credits panel: «مكتبات مفتوحة المصدر وتراخيصها» linking to it. Today the panel shows only `ui.credits = 'صُنعت بـ Higgsfield'` [C].

Asset licensing for the Meshy/Higgsfield-generated models, audio and textures is outside open source and was not assessed here. The owner should confirm those platforms' commercial terms [J].

---

## 6. r170 compatibility traps (pin these)

| Trap | Evidence | Rule |
|---|---|---|
| `KHR_meshopt_compression` is not decoded by r170 | GLTFLoader r170: 0 hits for KHR, 2 for EXT [C] | Keep `EXT_meshopt_compression`; never use gltfpack `-cz` |
| meshopt vertex codec v1 | Encoder default v1, glTF path v0 (`meshopt_encoder.js:25,189`) [C] | Never pass `version: 1`; add a GLB load test |
| Basis XUASTC/XUBC7 are not in r170's transcoder | `KTX2Loader.js`: ETC1S and UASTC_HDR only [C] | ETC1S / UASTC LDR only |
| ecctrl needs three ≥ 0.184 and React ≥ 19.2.7; BVHEcctrl ≥ 0.177 | npm `peerDependencies` [S] | Read only |
| three-mesh-bvh 0.9.18 peer three ≥ 0.159 | npm [S] | OK on r170 |
| three-perf needs three ≥ 0.170 but pulls troika + tweakpane | npm [S] | Do not use |

---

## 7. Recommendations

Class: `apply_directly` = safe and clear; `needs_adaptation` = right idea, our numbers need tuning; `needs_experiment` = decide by a measured A/B or playtest; `not_suitable` = do not do (now).

| id | What (concrete) | Class | Impact | Effort | Why (evidence) | How we measure success |
|---|---|---|---|---|---|---|
| R5-01 | **Ship third-party notices.** `legalComments:'external'` (or a generated `THIRD_PARTY_NOTICES.txt`) covering three.js, the meshopt decoder and the OFL fonts. Add one credits line in Arabic linking to it. Add a build check that fails when a bundled package has no notice | apply_directly | high (legal) | S | 0 notices in the shipped JS [M]; MIT/OFL require them [C] | Built `app/public` contains the notices file; the check lists every package in the metafile inputs; boot gzip unchanged (333,810 B ± 100 B) |
| R5-02 | **Port the spring set** (`springVel` = `spring_character_update`, `damperExact`, `inertialize*`, `dampAdjustment`) into `core/math.js`, scalar and zero-alloc. Use it for hero speed (half-life ≈ 0.15 s), camel speed (≈ 0.35–0.5 s) and camera focus. Keep `damp` for the rest | needs_adaptation | high | S | Model: t90 0.43 s with peak accel 13.6 vs 31–35 m/s², identical across dt [M]; MIT [C] | The speed probe from the diagnosis gives walk→run t90 0.35–0.45 s; trajectories at dt 1/30, 1/60 and 1/120 agree within 1 cm; owner playtest says "responsive, not floaty" |
| R5-03 | **KTX2 pipeline**: `ktx create` (KTX-Software ≥ 4.4) from `assets.mjs`; ETC1S for albedo, UASTC LDR for detail; WebP fallback; r170 `KTX2Loader` in the asset chunk; transcoder files served with the assets | needs_experiment | high | M | R3: 50.7 → 12.7 MB GPU textures; loader 23.5 KB, transcoder 15 + 245 KB [M]; r170 modes [C] | GPU texture memory ↓ ≥ 60 %; no boot JS growth; total download Δ measured; SSIM ≥ 0.95 on the 5 largest textures; no transcoder errors on iOS 16+ and Android Chrome |
| R5-04 | **Pin the mesh pipeline**: keep EXT_meshopt + codec v0; add a node test that loads every GLB with r170 GLTFLoader + MeshoptDecoder; document "no gltfpack -cz, no KHR_meshopt" in ASSETS.md | apply_directly | medium | S | §6 [C] | The test runs in `npm test` and fails if any GLB fails to decode |
| R5-05 | **Real-device perf panel**: `?perf=1` lazily loads gl-bench (or stats-gl) plus a `renderer.info` readout and frame-time p50/p95/p99; `?debug=1` lazily loads Eruda. Both in production builds, 0 bytes in boot | apply_directly | high (enables every perf decision on mid-range phones) | S | The overlay is `__DEV__`-only [C]; sizes [M]; Safari timer-query flag [S] | Boot gzip unchanged; the panel appears only with the flag; the first mid-range Android session produces a p95 frame-time number |
| R5-06 | **Mesh collision only where a level needs it**: fork r170 `Octree`/`Capsule` into `src/world/` with scratch outputs (zero-alloc). Escalate to three-mesh-bvh (lazy chunk) only past ~20k collider triangles or for mesh camera occlusion | needs_experiment | medium | M | 2.1 KB vs 16.2 KB [M]; allocations at `Octree.js:244-434` [C]; current model 0.2–2.8 µs [M] | Collision ≤ 0.2 ms per frame in the heaviest scene (throttled emulation, labelled); heap snapshot shows 0 allocations per frame; no stuck-in-wall cases in the playtest driver |
| R5-07 | **Two-pass circle push-out** (iterate `collide()` twice) to remove corner pinballing between overlapping colliders | needs_experiment | low | S | Iterated resolution in ecctrl/BVHEcctrl (`collisionCheckIteration = 3`) [C]; cost < 1 µs [M-scale] | Count of "pushed into another collider" frames in the raid wadi = 0 |
| R5-08 | **Camera ideas**: whisker auto-turn (±25° side rays, 50°/s), near-plane four-corner test, speed-capped smoothDamp after cine release/teleport, all rewritten inside `camera.js` | needs_experiment | medium | S | Godot `follow_camera.gd`, camera-controls [C] | Occlusion pops and clip-throughs per 10 min in the playtest driver ↓ ≥ 50 % |
| R5-09 | **AI patterns from yuka, rewritten**: a Regulator (far foes and animals think at 10 Hz on low tier), OffsetPursuit slots for caravans and wolf flanks, Wander for idle animals. Do not import yuka | needs_adaptation | low-medium | S-M | yuka is clean but inactive since 2023, uses its own math types, and costs 21 KB [C/M] | AI CPU time on low tier ↓ (perf panel); the wolf pack never stacks on one side (R2 rule) |
| R5-10 | **Foot-lock with inertialized unlock** in `humanoid.js` (idea from orangeduck `contact_update`); inertialized clip switches instead of cross-fades where pops or slides show | needs_experiment | medium | M | `controller.cpp:796-880` (MIT code) [C]; diagnosis S1 foot-skate [S-team] | Foot slide during the stance phase < 2 cm in frame strips; no visible pop on walk↔run |
| R5-11 | **Navigation only on demand**: three-pathfinding (3.4 KB) with a Blender navmesh for a camp or village chapter; recast-navigation-js only for a crowd scene, lazy | not_suitable (now) / needs_experiment (later) | low | M | Sizes [M]; README [S] | — |
| R5-12 | **No WASM physics engine** (Rapier 1.64 MB, Jolt 0.88–0.96 MB, cannon-es without a character controller). Revisit Jolt only if ragdolls or vehicles become core | not_suitable | — | — | [M]/[C] | — |
| R5-13 | **Keep `touch.js`; do not adopt nipplejs.** Optionally playtest a "follow" base | not_suitable (lib) / needs_experiment (idea) | low | S | Rotated-stage incompatibility [C] | Thumb-off-stick events per minute in long runs |
| R5-14 | **No BT library, no motion matching, no neural animation**; camel gait stays in-house (diagnosis Option B) with ported springs | not_suitable | — | — | Licences and size [C/M] | — |

**Order of work [J].**
1. R5-01 and R5-04 (an hour each, risk removal).
2. R5-05 (the measurement tool every other decision needs).
3. R5-02 (feel), together with the diagnosis's speed changes.
4. R5-03 (KTX2, with R3).
5. R5-08 and R5-10 as polish.
6. R5-06 only when a chapter brings meshes.

---

## 8. What NOT to take from open source, and why [J]

- **A physics engine "to be safe".** It roughly quadruples the download (Rapier compat 1.64 MB gzip vs a 333.8 KB boot), adds a WASM init on the critical path, and replaces deterministic hand-tuned movement with solver behaviour you then fight. Our game has no physics-driven gameplay.
- **React-based controllers** (ecctrl, BVHEcctrl). They are good code for a different stack. Porting means rewriting, so copy the ideas instead.
- **Tutorial repos as foundations** (SimonDev, Sketchbook). Old three (0.113–0.118), CDN imports and per-frame allocations. Fine to learn from, wrong to build on.
- **Anything non-commercial**, for code or data (GDQuest art, LaFAN1, AI4Animation), even "just for prototyping": it leaks into shipped assets.
- **A joystick library.** Our touch layer is tied to the forced-landscape stage, and the replacement would be bigger and wrong.

---

## 9. Limits (summary)

- No phone and no browser run. All numbers are desktop node/esbuild, plus models of our own code.
- The web-search budget was exhausted mid-study, so the quadruped-gait and attack-token searches were not completed. The results are "not found among the projects I could name and clone".
- GitHub stars and issue activity were not collected (API blocked).
- Eruda and three-perf licences come from npm metadata, not a LICENSE file.
- KTX2 file sizes were not measured (no encoder run). GPU-memory savings come from R3.
- Licence analysis is an engineer's reading, not legal advice.

---

## Sources

**Repositories (cloned; LICENSE and last commit read):**
- three-mesh-bvh: https://github.com/gkjohnson/three-mesh-bvh (characterMovement example: https://github.com/gkjohnson/three-mesh-bvh/blob/master/example/characterMovement.js)
- Rapier.js: https://github.com/dimforge/rapier.js (character controller: https://github.com/dimforge/rapier.js/blob/master/src.ts/control/character_controller.ts)
- JoltPhysics.js: https://github.com/jrouwe/JoltPhysics.js
- cannon-es: https://github.com/pmndrs/cannon-es
- yuka: https://github.com/Mugen87/yuka
- three-pathfinding: https://github.com/donmccurdy/three-pathfinding
- recast-navigation-js: https://github.com/isaac-mason/recast-navigation-js
- nipplejs: https://github.com/yoannmoinet/nipplejs
- camera-controls: https://github.com/yomotsu/camera-controls
- ecctrl: https://github.com/pmndrs/ecctrl
- BVHEcctrl: https://github.com/pmndrs/BVHEcctrl
- Sketchbook: https://github.com/swift502/Sketchbook
- basis_universal: https://github.com/BinomialLLC/basis_universal
- KTX-Software: https://github.com/KhronosGroup/KTX-Software (release notes: https://github.com/KhronosGroup/KTX-Software/blob/main/RELEASE_NOTES.md)
- meshoptimizer / gltfpack: https://github.com/zeux/meshoptimizer (gltfpack docs: https://github.com/zeux/meshoptimizer/blob/master/gltf/README.md)
- glTF-Transform: https://github.com/donmccurdy/glTF-Transform (toktx: https://github.com/donmccurdy/glTF-Transform/blob/main/packages/cli/src/transforms/toktx.ts)
- stats-gl: https://github.com/RenaudRohlinger/stats-gl
- Spector.js: https://github.com/BabylonJS/Spector.js
- gl-bench: https://github.com/munrocket/gl-bench
- Perfetto: https://github.com/google/perfetto
- Motion-Matching: https://github.com/orangeduck/Motion-Matching (article: https://theorangeduck.com/page/code-vs-data-driven-displacement)
- Spring-It-On: https://github.com/orangeduck/Spring-It-On (article: http://theorangeduck.com/page/spring-roll-call)
- LaFAN1 dataset (licence cited by Motion-Matching README): https://github.com/ubisoft/ubisoft-laforge-animation-dataset
- mistreevous: https://github.com/nikkorn/mistreevous
- behavior3js: https://github.com/behavior3/behavior3js
- LimboAI: https://github.com/limbonaut/limboai
- beehave: https://github.com/bitbrain/beehave
- Godot demo projects: https://github.com/godotengine/godot-demo-projects (follow camera: https://github.com/godotengine/godot-demo-projects/blob/master/3d/platformer/player/follow_camera.gd; physics interpolation: https://github.com/godotengine/godot-demo-projects/tree/master/3d/physics_interpolation)
- Godot TPS demo: https://github.com/godotengine/tps-demo
- GDQuest 3D TPS controller: https://github.com/gdquest-demos/godot-4-3d-third-person-controller
- Unity Open Project 1: https://github.com/UnityTechnologies/open-project-1
- Quick_3D_RPG: https://github.com/simondevyoutube/Quick_3D_RPG
- ThreeJS_Tutorial_ThirdPersonCamera: https://github.com/simondevyoutube/ThreeJS_Tutorial_ThirdPersonCamera
- THREE.IK: https://github.com/jsantell/THREE.IK
- JLPM22 MotionMatching: https://github.com/JLPM22/MotionMatching
- AI4Animation: https://github.com/sebastianstarke/AI4Animation

**three.js r170 (tag) files read:**
- https://github.com/mrdoob/three.js/blob/r170/examples/games_fps.html (Octree + Capsule)
- https://github.com/mrdoob/three.js/blob/r170/examples/jsm/math/Octree.js
- https://github.com/mrdoob/three.js/blob/r170/examples/webgl_animation_skinning_ik.html (CCDIKSolver)
- https://github.com/mrdoob/three.js/blob/r170/examples/webgl_animation_skinning_additive_blending.html
- https://github.com/mrdoob/three.js/blob/r170/examples/jsm/loaders/KTX2Loader.js
- https://github.com/mrdoob/three.js/blob/r170/LICENSE

**npm registry metadata (version, licence, unpacked size, peer deps):**
- https://registry.npmjs.org/three-mesh-bvh/latest
- https://registry.npmjs.org/@dimforge/rapier3d-compat/latest
- https://registry.npmjs.org/jolt-physics/latest
- https://registry.npmjs.org/cannon-es/latest
- https://registry.npmjs.org/yuka/latest
- https://registry.npmjs.org/three-pathfinding/latest
- https://registry.npmjs.org/@recast-navigation/core/latest
- https://registry.npmjs.org/nipplejs/latest
- https://registry.npmjs.org/camera-controls/latest
- https://registry.npmjs.org/ecctrl/latest
- https://registry.npmjs.org/stats-gl/latest
- https://registry.npmjs.org/spectorjs/latest
- https://registry.npmjs.org/mistreevous/latest
- https://registry.npmjs.org/gl-bench/latest
- https://registry.npmjs.org/eruda/latest
- https://registry.npmjs.org/three-perf/latest
- https://registry.npmjs.org/gltfpack/latest
- https://registry.npmjs.org/@gltf-transform/cli/latest
- https://registry.npmjs.org/ktx2-encoder/latest

**Licence texts:**
- MIT: https://opensource.org/license/mit
- Apache-2.0: https://www.apache.org/licenses/LICENSE-2.0
- SIL OFL-1.1: https://openfontlicense.org/open-font-license-official-text/
- CC BY-NC-SA 4.0: https://creativecommons.org/licenses/by-nc-sa/4.0/
- CC BY-NC-ND 4.0: https://creativecommons.org/licenses/by-nc-nd/4.0/
- CC BY-NC 4.0: https://creativecommons.org/licenses/by-nc/4.0/legalcode

**Team evidence used:**
- `study/R3-performance.md` (KTX2 GPU memory 50.7 → 12.7 MB; frame pacing)
- `study/R2-combat.md` (relay tokens, flinch)
- `study/R1-movement-controls-camera.md`
- `study/D-motion-diagnosis.json` (speeds, t90 target, camel Options A–D)

**My measurement scripts and outputs** (all under `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/r5/`):

| Script (`scripts/`) | What it does | Output (`out/`) |
|---|---|---|
| `bundle_sizes.mjs` + `entries/*.js` | Measures each package's min+gzip | `bundle_sizes.txt` |
| `boot_size.mjs` | In-memory production build of our game | `boot_size.txt` |
| `license_check.mjs` | Checks whether licence headers survive the build | `license_check.txt` |
| `collide_bench.mjs` | Circle-collider cost model | `collide_bench.txt` |
| `spring_model.mjs` | First-order damp vs spring model | `spring_model.txt` |
