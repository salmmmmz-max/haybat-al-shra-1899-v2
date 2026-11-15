# Reviewer findings touching `camera` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

## [blocker] ARCHITECTURE §2 G.actors.camels / §5 Actors (camels.js missing), caravan.js, npc.follow

**Problem.** `G.actors.camels` is listed in G and in the update order, but no module, factory or API exists (the repo map has no camels.js). `createQuadruped` is only a body (`setSpeed` picks a gait animation), so nothing spawns, owns, updates, disposes or MOVES a camel that is not under the player, and chapter beats have no per-tick hook to do it by hand. `player.mount(camel)`, `npc.ride(camel)`, `caravan.form({lead})` and `wolves.siege(target)` have no source for their argument, and these beats cannot be written: c1_calm (الوضحا bolts 25 m), c2_wall / c2_return / c3 (الحوار runs off, follows, is the siege target), c5_verdict (جابر rides in leading camels: the lead is not 'the camel the player rides'), c5_signal (the caravan descends by itself; camels drink, no such pose). In c2_march a trotting lead (5.5 m/s) outruns the walkers, the HUD effort bar has no event, DESIGN never says what effort 0 does, and `npc.follow` does not say what a target is or how a chapter knows the boy fell behind.

**Proposed change.** Add actors/camels.js to §0 and §5:
// camels.js — createCamels(G) → G.actors.camels. Sole owner (spawn / update / dispose) of every camel: الوضحا, الحوار, the caravan string, NPC mounts.
camels.spawn(id, { x, z, yaw=0, scale=1, tint=null, saddle=true, kneeling=false, rig='skinned' }) → camel   // idempotent: an existing id is re-placed and returned
camels.get(id) → camel | null ; camels.all ; camels.clear()
// camel = quadruped actor + brain:
camel.goTo(x, z, { speed=2.4, stop=1 }) → Promise ; camel.followPath(points, { speed=2.4 }) → Promise
camel.follow(target /* anything with .pos */, { dist=3, speed=5.5 }) ; camel.stop()
camel.flee(from /* {x,z} */, dist=25, { speed=5.5 }) → Promise        // c1_calm bolt
camel.kneel({ instant=false }) → Promise ; camel.rise({ instant=false }) → Promise ; camel.kneeling
camel.driver   // 'brain' | 'player' | 'caravan': exactly one mover. player.mount() sets 'player', dismount() restores 'brain', caravan.form() sets 'caravan' on the string (never on the lead)
quadruped.pose: camel adds 'drink' (neck to the ground) for c5_signal.
caravan.form({ lead: camel /* ANY camel: player-ridden, or brain-driven via lead.followPath (c5_verdict, c5_signal) */, camels: n | ids[], walkers, riders, instant=true })
caravan.follow(on)   // while on and the lead is player-driven it holds player.limit('sys:caravan', { speed: 2.4, run: false })
caravan.effort       // read/write 0..100; emits 'caravan:effort' { value } per whole-point change and 'caravan:exhausted' at 0 (add both to §6 Events). What exhaustion does must be written in DESIGN §5 c2_march first.
npc.follow(target /* anything with .pos */, { dist=1.6, speed=3.5 /* max */ }) ; npc.lag → metres behind the target   // c2_return gates arrival on fuhaid.lag < 6

---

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

## [blocker] §4 terrain.js — heightAt / LOD requirements; §1 Ground rule (consumers: actors, decals.js, props.js, camera.js)

**Problem.** heightAt is specified as 'bilinear on the baked field; EXACTLY what is rendered (≤ 5 cm error near the camera)' over a 2 m field and an unspecified camera-following LOD mesh. The GPU draws two flat triangles per quad, not a bilinear patch: on a 2 m cell crossed diagonally by a crest (10° windward / 30° slip face) the two surfaces differ by ≈ 0.27 m at the cell centre, so with a bilinear heightAt the promise only holds where mesh cells are ≤ 0.5 m — about a 20 m radius at the 60k-triangle budget. Feet, blob shadows and footprints ('hugs the terrain', needed out to the 45 m Firasa range) float or sink along every crest. Beyond the finest ring a crest is drawn up to ≈ 0.19 × cell lower (0.8 m at 4 m cells, 1.5 m at 8 m, 3 m at 16 m): cairns 'on ridges' (h = 1.2 m, each must be sighted from the previous one), the signal pile and distant NPCs placed with heightAt hover or are buried. Ring sizes, snapping and morphing are not stated, so no consumer can compensate.

**Proposed change.** Replace the heightAt line and the LOD sentence of the requirements with:
terrain.heightAt(x, z) → y              // piecewise-LINEAR on the 2 m lattice: the two triangles of each cell, split along the (i,j)→(i+1,j+1) diagonal — the same triangles LOD0 draws. Not bilinear.
terrain.exactRadius (= 64)               // Chebyshev distance from the camera inside which the rendered surface equals heightAt
terrain.visualOffsetAt(x, z) → metres   // rendered height − heightAt for this frame's camera (valid from preRender); 0 inside exactRadius
'LOD mesh: one draw call, 5 nested square rings of 80 × 80 cells, cell size 2/4/8/16/32 m (half-extent 80/160/320/640/1280 m, ≈ 51k triangles). Each ring is snapped to world multiples of twice its cell size; its vertices sit on lattice points and take the surface value there (coarser rings point-sample); the diagonal direction is fixed in world space; the outer 20 % of each ring morphs to the next ring's lattice (no skirts, no T-junctions). Result: no swimming, no cracks, exact inside 64 m.'
Consumers: 'Inside exactRadius everything uses heightAt only. props.js and the humanoid/quadruped wrappers add terrain.visualOffsetAt(x, z) to the VISUAL root y (never to actor.pos or any gameplay value) when farther than exactRadius from the camera. Footprints/trails fade out between 48 m and 64 m. Scatter accepts the residual error. The camera always samples heightAt.' Reword §1 Ground to match.

---

## [high] §4 level.load / §3 assets.loadGroup — shader compilation, texture upload and program-variant stability

**Problem.** Nothing in the contract compiles programs or uploads textures before play. three compiles a program the first time a (material, mesh type, light count, fog) combination is drawn and uploads a texture the first time it is sampled; on iOS 16 GLTFLoader decodes through <img> (ImageBitmap only from Safari 17), so each 1024² WebP adds a main-thread decode plus mip generation at first sight. With ~12 custom shaders plus Lambert static/skinned/instanced variants that is seconds of hitches spread through gameplay: the first wolf, the first gust streamers, the first footprint, the first raindrop of the finale (c5_staff). 'Chapters stream in the background' makes it worse if uploads happen while playing.

**Proposed change.** Add to level.js: 'await level.load(def) resolves only after: (1) every GPU object the chapter can show exists in the scene graph — weather layers, rain, fire/torch/ember systems, decal and blob meshes, firasa glows, stars are created at module construction or inside level.load with count or alpha 0, never lazily on first use; (2) await G.renderer.compileAsync(G.scene, G.camera); (3) G.renderer.initTexture(t) for every texture of the chapter group and every DataTexture, at most 4 per frame while the loading card is shown. Background assets.loadGroup() of the next chapter only fetches and parses; GPU upload and compile happen in level.load.'
Add to §1: 'After level:loaded no code may introduce a new program variant: no material.needsUpdate, no change of defines / fog / transparent / side / vertexColors, no switching map between null and a texture, no first use of a material on a new mesh type (skinned, instanced), no light added/removed/hidden, no replacement of scene.fog. A settings-menu tier change is the only exception and re-runs steps 2–3 behind the pause screen.'
§10: 'the dev overlay shows renderer.info.programs.length; ?test=1 fails a chapter when it grows after level:loaded.'

---

## [high] §5 quadruped.js — runtime procedural skinning of the camel / wolf

**Problem.** 'Build the skeleton + skin weights procedurally at load … convert to a SkinnedMesh' leaves the space, cost and failure mode undefined. The shipped camel/wolf GLBs are KHR_mesh_quantization meshes (POSITION and NORMAL are Int16 normalised; the mesh node carries scale 0.5 as de-quantisation) and G.assets.instance() adds scale/offset/yaw groups on top: a 'bbox-fraction' rig built from attributes.position.array or in the wrong node space gives a collapsed or tens-of-thousands-times mis-scaled mesh. Building per actor repeats the weight solve and duplicates 8k-vertex geometry for each of ~10 camels. In r170 a Uint32Array attribute is bound with vertexAttribIPointer while the skinning shader declares 'attribute vec4 skinIndex' → garbage indices. 'Fallback if skinning fails' has no criterion (a bad rig does not throw), and no bounding volume is defined for the new SkinnedMesh.

**Proposed change.** Replace the first paragraph of quadruped.js with: 'Rig build — once per modelId, cached at module level, inside level.load (≤ 30 ms per model): take the template mesh from G.assets.model(id).scene; create a new BufferGeometry whose position/normal are Float32 with the whole chain baked in (de-normalised via getX/getY/getZ, the mesh matrixWorld, then manifest scale → offset → yaw), i.e. metres, feet on y = 0, facing +Z; uv and index are shared with the template. Bones (≤ 24) are placed from spec as fractions of meta.size in that same frame; call updateMatrixWorld(true) on the bone root before new THREE.Skeleton(bones). skinIndex = Uint16BufferAttribute(n × 4), skinWeight = Float32BufferAttribute(n × 4) with at most 2 non-zero weights summing to 1 (never Uint32/Int32 arrays). Each actor = new SkinnedMesh(sharedGeometry, sharedMaterial) + its own bone tree + new Skeleton, identity local transform under actor.root, so actor.saddle and actor.head have world scale 1; boundingSphere per the Bounds rule; dispose() calls skeleton.dispose() only. The rigid fallback is chosen at build time when meta.spec or the model is missing or validation fails (any leg bone owns < 1.5 % or > 20 % of the vertices, or > 2 % of the vertices lie farther than 0.25 × height from their nearest bone segment).'

---

## [medium] ARCHITECTURE §4 props.fire / props.signalPile, §8 ui.hud.ripple, §9 audio ids (storm and night guidance cues)

**Problem.** Three beats need a light that is visible through fog or from far away: c2_return ('a fire glow marks the camp' at 12 m visibility), §8 ('lost > 150 s → the Sheikh's call becomes a visible guiding glow') and c5_signal ('the fire seen from afar'). `props.fire` is particles + a PointLight, both gone beyond fog distance. `props.signalPile(x, z)` returns nothing, so it cannot be lit. With campfire + torch + signal pile the 'max 2 lit lights' rule has no tie-break. `ui.hud.ripple(bearingFn)` has no stop or pulse semantics, and the two calls that steer c2_storm / c2_return (فهيد's call, the Sheikh's rhythmic call) have no audio ids → silent no-ops.

**Proposed change.** props.fire(x, z, { size=1, lit=true, beacon=0 }) → { setLit(b), lit, light, position, setBeacon(range /* m; 0 = off */) }
props.signalPile(x, z, { size=2.5 }) → the same handle as props.fire, created unlit
props.glow(at: Object3D | {x,z}, { color=0xffc46a, size=6, range=300, pulse=0 }) → { remove() }
// beacon / glow = one additive camera-facing sprite, fog: false, depth-tested, alpha = smoothstep(range, 0.6 · range, dist): visible THROUGH storm fog and far away in cinematics.
// Light budget: PointLights go to the 2 lit fires / flames nearest the camera (re-evaluated every 0.5 s, 0.3 s cross-fade); the others keep flame + glow only.
ui.hud.ripple(bearing: number | fn, { pulses=1 })      // one-shot rings toward a bearing; chapters call it each time a call sfx plays; no persistent state
Audio manifest ids to add: 'sfx_call_boy', 'sfx_call_elder' (played with audio.sfx(id, { at })).
§8 lost-in-storm: d.spawn(async d => { await d.wait(150); d.own(props.glow(L.poi('camp'), { pulse: 1 })); }).

---

## [medium] ARCHITECTURE §5 player.js (speed limits, gait, mounted steering, soft boundary)

**Problem.** `player.speedLimit` and `player.canRun` are single values with several writers: الفراسة (×0.6, no run; and it is unspecified whether firasa.js writes them or player.js reads firasa), the caravan cap, c5_walk 'no running', the ration penalty, forced walk below stamina 10. The first writer to restore `null` / `true` clobbers the others (releasing الفراسة in c2_march removes the caravan cap). survival must know run / walk / ride to pick a drain rate but only `player.speed` exists. 'Stick steers the camel' does not say tank or camera-relative, so player.js and the bot will disagree. §8 'leaving the playable radius → turn-back prompt (Sheikh's call + heat haze)' has no event for HUD / audio / weather, and a beat cannot tighten the 420 m radius (a 12 m-visibility storm on an 840 m playfield; c3's siege).

**Proposed change.** player.limit(tag, { speed?: m/s, speedMul?, run?: false, maxStamina? }) → { remove() }   // stackable: min of speeds, product of muls, AND of run, min of maxStamina. speedLimit / canRun / maxStamina become read-only results.
//   firasa.js holds player.limit('sys:firasa', { speedMul: 0.6, run: false }) while active (applies to the ridden camel too); ration penalty = player.limit('ration', { maxStamina: 80 }).
player.gait → 'idle'|'walk'|'run'|'ride'|'trot'     // read by survival (shade = survival.setDrain(false) by the chapter)
Mounted steering is camera-relative like on foot: the camel turns toward the stick's world direction at ≤ 75°/s and walks / trots once within 60° of it; no reversing.
player.setLeash({ x, z, r } | null)                 // beat-scoped override of L.bounds (c2_storm: r 170 around camp; c3: r 45 around the fire)
'player:boundary' { amount /* 0..1 into the 15 m soft band */, backYaw }   // emitted on entering the band and with amount 0 on leaving: HUD shows 'sys.turnBack' + ripple, the director barks the Sheikh's call once per entry, weather adds haze ∝ amount.

---

## [medium] ARCHITECTURE §5 npc.js / quadruped.js vs §11 budget (background cast per beat)

**Problem.** 'Skinned meshes ≤ 12' is hard, but with the only spawn APIs available the beats' casts exceed it: c2_march = player + الوضحا + 8 string camels + الحوار + ≥ 4 named walkers = 15+ (every quadruped becomes a SkinnedMesh); ch5 = Dhari, Mani, Misfer, Moudi, Fuhaid, Jaber, Hadhal + six riflemen = 13 humanoids before any camel (Dhari and Mani are ~20k triangles each against a 250k budget); c3 = 6 wolves + calf + 4–5 people. There is no cheap representation for background people or animals, so each chapter author will either break the budget or cut DESIGN's cast ad hoc.

**Proposed change.** npcs.crowd(modelId, [{ x, z, yaw, tint?, clip='idle', t=0 }]) → { setVisible(b), at(i) → {x, z, y}, remove() }
//   each distinct (clip, t) pose is baked once into static geometry (SkinnedMesh.applyBoneTransform per vertex) and drawn as ONE InstancedMesh; 0 skinned meshes. For the six riflemen, camp folk, seated people. at(i) is a valid firasa clue / interact target.
createQuadruped(G, modelId, { rig: 'skinned' | 'rigid' })   // 'rigid' = the documented whole-mesh bob / pitch fallback, not a SkinnedMesh
Rules (binding): caravan string camels are 'rigid' except the lead and the two nearest the camera; kneeling camels of a halted caravan swap to the static 'camelsit' prop; wolves are 'rigid' + eye glints except wolves.next and the alpha. Each chapter file lists its cast per beat with its representation; the dev overlay shows the skinned count in red above 12 and bot.run fails the beat on it.

---

## [medium] §1 Conventions — missing render-order / depth-state table (sky, terrain, stars, decals, weather, fire, firasa); camera near / far

**Problem.** three sorts opaque objects by renderOrder, then material.id, then depth. With the kernel's construction order (sky, terrain, …) the full-screen sky shader and then the sand shader are drawn first and overdrawn by everything in front of them — wasted fill on Adreno and Mali, which unlike Apple GPUs do not fully remove hidden opaque fragments. Transparent objects are sorted by the depth of the OBJECT origin, which is meaningless for instanced decals, camera-relative particle volumes, stars and glows created by five different modules: footprints over dust, blob shadows over prints, fire glow behind smoke will flip with camera position. Camera near/far (kernel: 0.2 m / 2600 m) and decal depth bias are not in the contract, so sky radius, terrain extent and decal offsets are guesses.

**Proposed change.** Add §1 'Render order & depth (binding)' — nobody sets renderOrder outside this table:
 0  opaque actors, props, scatter (depthTest + depthWrite)
10  terrain
20  sky dome — opaque, depthWrite false, vertex shader ends with gl_Position.z = gl_Position.w so it only fills pixels nothing else covered; the mesh follows the camera
30  stars, sun disc/halo — additive, also z = w
40  blob shadows — premultiplied alpha, polygonOffset(−2, −2)
41  footprints / trails — premultiplied alpha, polygonOffset(−3, −3)
50  firasa glows and clue markers — additive
60  fire, embers, dust, streamers, rain, splashes — additive or premultiplied
70  storm sheets — premultiplied
'Every non-opaque material: transparent: true, depthWrite: false, depthTest: true. Camera near = 0.2 m, far = 2600 m, owned by the kernel (camera.js changes fov and transform only). logarithmicDepthBuffer and discard-based cut-outs on screen-covering layers are forbidden.'

---

## [medium] §2 Update order ('… weather, sky, props, decals, terrain → cam (lateUpdate) → audio → ui') and §1 Module shape lifecycle

**Problem.** The kernel loop (/home/user/haybat-alsahra-1899/game/src/core/loop.js) runs every update() and then every lateUpdate() in the same ascending order, so terrain (68), sky (62), weather (60) and decals (66) can never see this frame's camera: terrain ring origins, sky/star dome position, particle-volume origin, billboard axes, LOD switches and any culling are one frame behind. Harmless while following, but every cam.cut() or cine shot change (hundreds of metres) renders one frame with coarse terrain rings around the camera, no particles and the sky dome elsewhere — a visible flash on each cut of c1_intro and the ch5 cinematics.

**Proposed change.** §2 Update order becomes: '… → cam.lateUpdate → kernel: G.camera.updateMatrixWorld(); G.view.update() → preRender(dt) on every system that defines it (same order) → exactly one renderer.render'. §1 optional lifecycle gains preRender(dt). New: 'G.view { pos: Vector3, forward: Vector3, frustum: THREE.Frustum, viewProj: Matrix4 } — read-only, valid from preRender to the end of the frame. All camera-dependent render state (terrain ring origins and visualOffsetAt, sky/star dome position, weather volume origin, G.lod assignment, uViewport) is written in preRender (or in mesh.onBeforeRender), never in update(). The same phases run in ?test=1.'

---

## [medium] §3 assets.js — G.assets.texture / manifest texture entries; §11 'textures ≤ 64 MB'

**Problem.** Texture rules are absent from the contract while kernel and pipeline hard-code undocumented behaviour: G.assets.texture() returns ONE shared THREE.Texture, forced to sRGB unless the manifest entry has linear: true, RepeatWrapping unless repeat: false, anisotropy 4; tools/assets.mjs writes lossy WebP (4:2:0 chroma, quality 85) unless lossless is set. A normal, noise or mask texture added by a shader author is therefore sRGB-decoded and chroma-smeared (wrong ripple normals, mask channels bleeding into each other), and a module that changes repeat/wrap/colorSpace on the shared object changes it for everyone. Memory: WebP is RGBA8 on the GPU — 5.6 MB per 1024² with mips; the 14 shipped models already hold 6 × 1024² + 8 × 512² ≈ 45 MB once every chapter has loaded (nothing is ever unloaded), leaving ≈ 19 MB for terrain, sky, decals and particles with no accounting rule.

**Proposed change.** Add to §3: 'Manifest texture entry: { url, linear: bool (true for normal/noise/mask/LUT data), repeat: bool, mips: bool = true, aniso: 1 | 4, size: [w, h] }. Source rules (assets.sources.json): data textures set meta.linear: true and lossless: true; colour textures lossy q ≥ 82; all sizes power of two; ≤ 1024² (hero, sheikh, camel, tent, well, terrain detail), everything else ≤ 512²; particle/decal atlases ≤ 512² with premultiplied alpha. G.assets.texture(id) is shared and immutable — clone() it to change sampler state. GPU cost is counted as w × h × 4 × 1.33 bytes: models ≤ 46 MB, terrain (heights, normal/mask, far field, detail) ≤ 6 MB, sky + stars ≤ 2 MB, decals + particles ≤ 4 MB, reserve 6 MB. Everything stays resident for the session (there is no unload API); a new texture needs a line in this table. Anisotropy 4 only for textures sampled on the ground plane (terrain detail, decals); 1 elsewhere on tier low.'

---

## [low] §1 Conventions — missing GLSL portability rules for the custom shaders (terrain sparkle/ripples/speckle, sky twinkle, weather, decals)

**Problem.** Six authors will write GLSL that is only ever run on desktop Chrome and headless SwiftShader. Typical mobile breakages for exactly the effects listed: fract(sin(dot(p, k)) * 43758.5453) hashes band, stripe or freeze on Mali/Adreno/Apple because sin() precision and range reduction differ for large arguments (world coordinates × sparkle frequency); a pasted 'precision mediump float' is 16-bit on Mali/PowerVR and cannot hold world coordinates of ±512 m (step ≈ 0.5 m) → swimming ripples and blocky fog; RawShaderMaterial silently loses three's precision header, output transform and fog chunks.

**Proposed change.** Add §1 'GLSL rules (binding)': 'ShaderMaterial only — three injects precision highp for float, int and samplers; never write a precision statement. Hashes are integer-based (uint PCG / xxhash on ivec coordinates or floatBitsToUint) or come from one shared 64² noise texture — no sin-hash. Fragment-shader world-space detail (ripples, sparkle, speckle) uses camera-relative xz plus a lattice-snapped offset. Loops have constant bounds. fwidth is used only for ripple fade, never on values that jump. Each custom shader is checked on one real iPhone and one Mali Android device before it is merged.'

---

