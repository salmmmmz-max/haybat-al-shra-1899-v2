# Reviewer findings touching `humanoid` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

## [blocker] ARCHITECTURE §6 director d.* (concurrency, cancellation, awaitables) / §10 __hs.step

**Problem.** Beats need concurrent, cancellable logic: c1_calm (bolt watcher vs approach/hold), c2_storm (gust loop + 150 s lost timer + search), c3_alpha (feints during the hold), c5_walk (shots during the pace check). The contract offers only `d.all/d.race(...promises)`: native promises cannot be cancelled, so race losers keep running (the steady ring stays open, a `d.wait` fires later into the next step). Chapter code has no per-tick hook and no way to await an event; async event handlers, `interact.onUse` handlers and non-awaited calls (`misfer.goTo()` during a dialogue) reject with BeatAbort outside the run chain → unhandledrejection → `__hs.errors`. The BeatAbort list omits `player.mount/dismount/knockdown`, `quadruped.pose`, `caravan.kneelAll/riseAll`, `ui.dialogue/cards`: a beat aborted while awaiting one of them hangs (its `finally` never runs) or resumes later as a zombie inside the restarted beat. Continuations are microtasks, so a synchronous `step(n)` loop would never let chapter code run between ticks.

**Proposed change.** Replace `d.all(...promises) ; d.race(...promises)` and the awaitable paragraph with:
director.awaitable(setup) → CancellablePromise   // exported from director.js; setup(resolve) may return a cleanup fn. EVERY Promise returned by any module (d.*, humanoid, quadruped/camel, npc, player, caravan, wolves, cam, steady, stars, sky, ui.dialogue, ui.cards) is created with it: settles on sim time; .cancel() runs cleanup and rejects with ScopeCancel (extends BeatAbort); pre-marked handled, so a call that is not awaited never raises unhandledrejection; all pending ones are cancelled on BeatAbort.
d.race(...branches) → Promise<{ index, value }>  // branch = async (d) => … with its own CHILD SCOPE d. First to settle wins; the other scopes are cancelled.
d.all(...branches)  → Promise<values[]>          // one rejection cancels the rest
d.spawn(async (d) => …) → { cancel(), done }     // background branch of the current scope (gust loop, bolt watcher, lost timer)
d.do(promise) → promise                           // binds a module awaitable (steady.hold, npc.goTo, …) to this scope; unbound ones belong to the beat's root scope
d.every(fn /* (dt) */) → off                      // once per tick in the director slot: the ONLY per-frame hook for chapter code (no allocation)
d.on(event, fn) → off ; d.event(name, filter?) → Promise<payload> ; d.own(handle)   // handle = {remove|stop|clear|cancel}; all released when the scope ends
Scope end (finish, cancel or BeatAbort) cancels its d.* awaitables and d.do-bound promises and releases d.on / d.every / d.own; d.race / d.all / d.spawn swallow ScopeCancel.
interact.add({ onUse }): onUse may be async (d) => …; interact runs it through d.spawn and disables the entry until it settles.
Continuations run as microtasks after the tick: G.loop.tick is never called twice in one macrotask. __hs.step(n) yields a macrotask (MessageChannel) after every tick so tests sequence exactly like real frames.

---

## [blocker] §11 Performance budget vs DESIGN §5 scenes; humanoid.js / quadruped.js / props.js / tools/assets.mjs (no LOD, no stand-ins, no enforcement)

**Problem.** The hard budgets are broken by the game's own scenes and the contract has no mechanism to meet them. Measured on the shipped GLBs in /home/user/haybat-alsahra-1899/app/public/assets/models: dhari 22,657 tris / 32,366 verts, mani 20,274 / 32,459, jaber 16,489, misfer 16,464, moudi 14,259, fuhaid 12,408, camel 11,422, wolf 8,536, camelsit 8,848, tent 8,432, acacia 6,742. c2_march (5 people + 8 camels + calf) = 14 skinned meshes and 86k + 103k + 60k terrain = 249k triangles before any prop, scatter or particle; ch1 camp ≈ 290k / 14 skinned; ch3 camp (6 wolves, calf, 5 people, 8 kneeling camels, 4 tents) ≈ 320k; ch5 arrival (13 people incl. six riflemen + ~9 camels) ≈ 430k triangles, 22 skinned meshes, ≈ 420k skinned vertices at 16 bone-texture fetches each. There is no LOD in the pipeline or in the actor/prop APIs, no rule for static stand-ins, and nothing measures the numbers. gltf-transform simplify() alone cannot fix it: dhari has 11,303 unique positions under 32,366 UV-split vertices and stalls at ~12.2k triangles (tested).

**Proposed change.** 1) §3 pipeline rule: 'tools/assets.mjs writes, for every model above 3k triangles, a LOD1 primitive built with MeshoptSimplifier.simplify(indices, positions, 3, 0.2 × indexCount, 0.03, ['Permissive']) (already-installed meshoptimizer; verified on the raw files: dhari 22,657 → 4,529 tris / 5,220 verts, mani → 4,050, camel → 2,284, camelsit → 1,750, acacia → 1,344). Caps: hero ≤ 23k, other humanoids ≤ 17k, quadruped ≤ 12k, prop ≤ 9k triangles; LOD1 ≤ 25 % of LOD0. Manifest entries gain tris:[lod0, lod1].' New API: G.assets.lod(id, level) → BufferGeometry.
2) New kernel service: G.lod.add({ pos, setLod(level), pinned? }) → { remove() }. In preRender it gives LOD0 to pinned entries (player, his mount) and to the 3 nearest other actors inside 14 m (16 m to leave), LOD1 to all other actors; props: LOD0 inside 25 m. humanoid.js, quadruped.js and props.js register every instance and implement setLod by assigning mesh.geometry.
3) humanoid/quadruped: actor.setFrozen(b) — mixer/gait stopped, pose held (background crowd).
4) quadruped: 'A kneeling or resting camel is the static camelsit prop: pose('kneel') ends by swapping the skinned camel for a camelsit instance at the same place and yaw; pose('rise') swaps back first. caravan.kneelAll() leaves zero skinned camels.'
5) Replace §11 with: 'Per rendered frame, inside the frustum, tier medium: draw calls ≤ 120; triangles ≤ 250k (terrain ≤ 55k, scatter ≤ 40k); skinned meshes ≤ 24, of which ≤ 5 at LOD0 and ≤ 10 animating at full rate (the rest half-rate or frozen); lights = sun + hemisphere + 2 point lights, constant; textures ≤ 64 MB; one render pass; no per-frame allocation. Chapter authors compose every beat inside these numbers.'
6) §10: '__hs.state().gfx = { calls, tris, skinned, lod0, programs, geometries, textures, pixelRatio } from renderer.info; bot.run() returns the peaks and fails with reason 'budget' when calls, tris or skinned exceed §11 for more than 30 consecutive rendered frames.'

---

## [high] ARCHITECTURE §5 player.js / humanoid.js, §4 props.js (hand-held items: brand, rifle, staff)

**Problem.** Four beats depend on a hand-held object and none is expressible: take a brand from the fire, carry and swing it (c3_wolves); carry a brand up the ridge (c5_signal); leave the rifle on the saddle (c5_scout); the Sheikh hands over the staff (c5_staff). `props.spawn` always grounds the object and adds a collider; `props.fire(x, z)` is ground-anchored, so a torch has no flame or light; player.js owns the hero's animation but has no item state; humanoid has no upper-body layer, so `torch` / `swing` / `drink` / `talk` / `aim` freeze the legs while walking or riding. The clip plan in docs/STATE.md gives Dhari no `lie`, so by the contract's fallback (`lie → idle with a lowered root`) knockdown and thirst collapse show a standing man sunk into the sand.

**Proposed change.** props.make(id: 'torch'|'rifle'|'staff'|'waterskin'|'bucket') → Object3D    // unplaced, no collider; GLB or procedural stand-in; attach with actor.socket(name).add(obj)
props.flame(parent: Object3D, { size=0.35 }) → { setLit(b), lit, light }   // flame + embers that follow `parent`; counts in the 2-light budget
player.equip(item: 'torch'|'rifle'|'staff'|null, { lit=true }) ; player.item   // props.make(item) on socket 'handR' ('back' for the rifle); level-scoped, re-applied by `enter`
actor.overlay(clip | null, { mask: 'upper'|'armR', fade=0.2, once=false }) → Promise   // humanoid: the clip drives every bone except Hips and *UpLeg / *Leg / *Foot / *ToeBase ('armR': RightShoulder…RightHand only); legs keep locomotion or sit. Used for torch, swing, drink, steady, talk, aim.
actor.fall({ down=0.35 }) → { rise(up=0.6) → Promise }   // procedural knockdown / collapse (root pitched to the ground) used when the model has no `lie`; player.knockdown and player.collapse use it.

---

## [high] §1 Conventions — missing frustum-culling / bounding-volume rules (decals.js, weather.js, sky.js, terrain.js, humanoid.js, quadruped.js)

**Problem.** three r170 culls SkinnedMesh and InstancedMesh with object.boundingSphere (geometry.boundingSphere otherwise), computed lazily once and never refreshed. (a) Ring-buffered decals, blob shadows, camera-relative weather volumes, embers: an InstancedMesh first tested with count 0 gets an EMPTY sphere at the world origin; Points with dynamic positions keep their first sphere — prints and particles disappear whenever the level origin or their spawn point leaves the view (passes in a harness scene at the origin, fails in the level). (b) Terrain (displaced in the vertex shader), sky dome and stars have wrong CPU bounds. (c) Skinned: the lazy computeBoundingSphere() skins every vertex on the CPU (32k for dhari) at first render and is stale for lie/kneel/lunge; the kernel therefore sets frustumCulled = false on every SkinnedMesh with the comment 'bounds are owned by the actor wrapper', but §5 gives the wrapper no such duty — every actor in the level is skinned and drawn every frame, on screen or not.

**Proposed change.** Add §1 'Bounds (binding)':
- frustumCulled = false on: terrain, sky dome, stars, sun, every weather layer, fire/ember systems, the decal ring buffer, blob shadows, firasa glows.
- Static InstancedMesh (scatter cells, authored trails): computeBoundingSphere() once after the last setMatrixAt; never mutated afterwards.
- Skinned meshes are culled by three: frustumCulled = true with an explicit boundingSphere assigned ONCE on the template (kernel assets.js for humanoids — replacing its frustumCulled = false — and quadruped.js for procedural rigs): centre (0, 0.5 h, 0), radius 1.25 h for humanoids, 0.75 × max(size) + 0.5 m for quadrupeds, expressed in the mesh's local space (Meshy meshes sit under Armature scale 0.01: divide by the mesh's world scale). SkeletonUtils.clone copies it. Never call computeBoundingSphere/Box, Box3.setFromObject or raycast on a skinned mesh; use actor.height and meta.size.
- An actor whose mesh was not drawn in the previous frame (frame stamp set in mesh.onAfterRender) skips its mixer/gait update. Therefore playOnce / pose / goTo / moveTo promises are timed by sim-time counters (clip duration ÷ speed), never by mixer 'finished' events; the pose is set from the accumulated time when the actor becomes visible again; gameplay code never reads bone or socket world transforms. Scripts must not stall when the player looks away.

---

## [medium] §5 humanoid.js ('Shares geometry/skeleton via SkeletonUtils.clone', setTint, dispose) / props.clear / level.unload / terrain.build — GPU resource ownership

**Problem.** dispose(), props.clear(), level.unload() and setTint() exist but ownership is undefined. Clones made by SkeletonUtils.clone / Object3D.clone share geometry, material and textures with the template (only bones and Skeleton are per actor — 'shares geometry/skeleton' is wrong). So setTint on one rifleman tints all eight clones of the jaber model including Hadhal; a well-meaning dispose() that disposes geometry/material/map forces a re-upload hitch for every other user; and per-level procedural meshes, scatter InstancedMeshes, trail decals, terrain textures and per-actor bone textures that nobody disposes leak on every chapter change, retry or replay until iOS reloads the tab.

**Proposed change.** Add 'GPU ownership (binding)':
- G.assets owns template geometries, materials and textures for the whole session; no module ever calls .dispose() on anything reachable from G.assets.model() / instance() / texture() / lod().
- humanoid / quadruped share geometry + material with the template and own their bones, Skeleton and mixer. setTint(hex) swaps to a material.clone() cached per (modelId, hex) in the module (tint = material.color multiply over the whole atlas; per-garment tint is not available); setTint(null) restores the shared material. dispose() removes the actor from the scene and calls skeleton.dispose(), mixer.stopAllAction(), mixer.uncacheRoot(root); tint clones are disposed in onLevelUnload().
- Whoever creates a BufferGeometry / Material / Texture / InstancedMesh at level scope disposes it in onLevelUnload() (procedural props, scatter, trails, tracks). Module-scope resources (terrain mesh and textures, sky, weather layers, decal ring) are created once and reused across levels.
- ?test=1: after level.unload(), renderer.info.memory.geometries and .textures must equal the values recorded after the first unload; running chapter(n) twice must not grow them.

---

## [medium] §6 Events / kernel — WebGL context loss (iOS Safari) is not part of the contract

**Problem.** The contract has no context-loss story, yet the kernel (/home/user/haybat-alsahra-1899/game/src/core/game.js) already stops the loop on webglcontextlost and emits gl:lost / gl:restored, which are missing from the §6 event list. On iOS Safari the context is routinely lost when the tab is backgrounded or memory is tight. three re-creates programs, buffers and textures only from CPU-side data that is still alive, and if webglcontextrestored never arrives the game is a frozen black canvas with no message, because the UI system lives in the stopped loop.

**Proposed change.** Add events gl:lost and gl:restored to §6 and the rule: 'Context loss (kernel-owned): on webglcontextlost → preventDefault, G.save.commit(), loop stops, audio.suspend(), a DOM overlay that is not loop-driven shows a restoring message. On webglcontextrestored → emit gl:restored, run the level.load warm-up steps (compileAsync + initTexture), restart the loop paused. If no restore arrives within 4 s of the page being visible, or a second loss occurs within 60 s → location.reload() (the game resumes at the last beat checkpoint). Module rules: keep the CPU source of every GPU resource (never ImageBitmap.close(), never null a typed array after upload); no state may live only on the GPU (no render targets); a module that caches GL-derived values (max anisotropy, extensions) re-reads them on gl:restored.'

---

## [medium] §5 humanoid.js — actor.socket(name) frame under the Meshy rig; clip binding

**Problem.** The Meshy rigs ship as an Armature node with scale 0.01 and bones in centimetres (Hips local y = 102.45; every bone's world scale is 0.01 — measured on dhari.glb). actor.socket('handR') returning the bone, or a plain child of it, makes everything attached — the brand/torch and its flame offset, the rifle, the guide's staff, a waterskin — 100× too small, and the socket axes are unspecified, so each attaching module (props.torch, chapters, player) will hard-code its own correction against one character and break on the next.

**Proposed change.** Replace the socket line with: 'actor.socket(name) → Object3D — a wrapper-owned child of the bone, normalised so that its world scale is 1 (local scale = 1 / bone world scale) and, in the bind pose, its axes equal the actor root's axes (+Y up, +Z forward); origin at the grip centre of the palm (handR, handL), between the shoulder blades (back), top of the skull (head), pelvis centre (hips). Per-character corrections come from meta.sockets in the manifest when present. Attachments are authored in metres at identity; quadruped saddle/head follow the same rule.' Add: 'Every logical clip a character has is bound (mixer.clipAction) at creation; play/playOnce/locomotion never allocate or bind at runtime.'

---

