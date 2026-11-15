# Reviewer findings touching `decals` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

## [blocker] §4 terrain.js — heightAt / LOD requirements; §1 Ground rule (consumers: actors, decals.js, props.js, camera.js)

**Problem.** heightAt is specified as 'bilinear on the baked field; EXACTLY what is rendered (≤ 5 cm error near the camera)' over a 2 m field and an unspecified camera-following LOD mesh. The GPU draws two flat triangles per quad, not a bilinear patch: on a 2 m cell crossed diagonally by a crest (10° windward / 30° slip face) the two surfaces differ by ≈ 0.27 m at the cell centre, so with a bilinear heightAt the promise only holds where mesh cells are ≤ 0.5 m — about a 20 m radius at the 60k-triangle budget. Feet, blob shadows and footprints ('hugs the terrain', needed out to the 45 m Firasa range) float or sink along every crest. Beyond the finest ring a crest is drawn up to ≈ 0.19 × cell lower (0.8 m at 4 m cells, 1.5 m at 8 m, 3 m at 16 m): cairns 'on ridges' (h = 1.2 m, each must be sighted from the previous one), the signal pile and distant NPCs placed with heightAt hover or are buried. Ring sizes, snapping and morphing are not stated, so no consumer can compensate.

**Proposed change.** Replace the heightAt line and the LOD sentence of the requirements with:
terrain.heightAt(x, z) → y              // piecewise-LINEAR on the 2 m lattice: the two triangles of each cell, split along the (i,j)→(i+1,j+1) diagonal — the same triangles LOD0 draws. Not bilinear.
terrain.exactRadius (= 64)               // Chebyshev distance from the camera inside which the rendered surface equals heightAt
terrain.visualOffsetAt(x, z) → metres   // rendered height − heightAt for this frame's camera (valid from preRender); 0 inside exactRadius
'LOD mesh: one draw call, 5 nested square rings of 80 × 80 cells, cell size 2/4/8/16/32 m (half-extent 80/160/320/640/1280 m, ≈ 51k triangles). Each ring is snapped to world multiples of twice its cell size; its vertices sit on lattice points and take the surface value there (coarser rings point-sample); the diagonal direction is fixed in world space; the outer 20 % of each ring morphs to the next ring's lattice (no skirts, no T-junctions). Result: no swimming, no cracks, exact inside 64 m.'
Consumers: 'Inside exactRadius everything uses heightAt only. props.js and the humanoid/quadruped wrappers add terrain.visualOffsetAt(x, z) to the VISUAL root y (never to actor.pos or any gameplay value) when farther than exactRadius from the camera. Footprints/trails fade out between 48 m and 64 m. Scatter accepts the residual error. The camera always samples heightAt.' Reword §1 Ground to match.

---

## [high] ARCHITECTURE §4 sky.js / weather.js / terrain.js (storm visibility, fog ownership, storm wall)

**Problem.** ~12 m visibility is the storm's core mechanic, but the contract has unconnected knobs: sky 'owns and updates' `uFogColor/uFogDensity` and `scene.fog`; weather exposes a 'derived' `visibility`; terrain has its own 'distance + height fog blended into the sky's horizon colour'. Nothing says who converts `weather.visibility` into fog, with which formula or colour, or whether `sky.setPreset('storm')` or `weather.storm(1)` produces the 12 m. Result: sky.update overwrites weather's change (or nobody applies it); terrain (custom shader, horizon colour, height term) and actors/props (three's scene.fog, uFogColor) fade at different distances and colours: dunes visible at 60 m while a camel vanishes at 12 m, under a clear sky dome. c2_wall's 'storm wall rises in the west' has no owner (weather effects are camera-relative volumes).

**Proposed change.** Fog (binding, one model everywhere): f = 1 − exp(−(uFogDensity · d)²), colour uFogColor. sky is the ONLY writer of uFogDensity / uFogColor and keeps scene.fog (THREE.FogExp2) mirrored to them every tick, so built-in materials match. Custom shaders (terrain, decals, particles, sky-dome horizon) include the shared chunk world/fog.glsl.js → applyFog(rgb, viewDist); no private fog maths. Terrain's extra height-fog term is multiplied by (1 − storm).
weather never touches fog. It exposes weather.visibility (m = distance where f = 0.98; Infinity when clear, 12 at storm(1)) and weather.murk { r, g, b, amount }. Each tick (weather updates before sky): uFogDensity = max(preset.fogDensity, 1.98 / weather.visibility); uFogColor, uHorizonColor, uSkyColor lerp to murk by amount (at 1 the dome is uniformly uFogColor); sunLight / hemi × (1 − 0.6 · amount). sky.setPreset('storm') sets colours and sun only; the 12 m comes from weather.storm(1).
Actors, props and decals beyond 1.3 × weather.visibility may skip update and draw.
weather.front({ fromDeg=270, eta=20 }) → Promise    // c2_wall: a dust wall on the horizon that advances; resolves on arrival, then the chapter calls weather.storm(1, { duration: 2 }). One curved strip, fog-exempt.

---

## [high] ARCHITECTURE §7 Chapters (beat scope teardown, cold start in a synchronous enter)

**Problem.** §7 requires every beat to start cold and `enter` to 're-add interactables', and §8 retries restart beats, but nothing says who removes what the previous beat or attempt registered. With only try/finally in chapter code, an aborted beat leaks interactables, clues, tracks, compass marks, `G.input.lock` tags, `cam.skyMode`, `player.setScripted`, `weather.scheduleGusts`, the HUD ripple and open steady/stars requests: duplicates and stuck input after the first retry. `enter` is synchronous, yet the only ways to reach a beat's start state are animated Promises (`player.mount` 1.2 s, `caravan.kneelAll`, `scatterTo`, `npc.ride`). `npcs.spawn(id…)` / `wolves.spawnPack()` do not say what happens when the id/pack already exists (continuous play vs cold start) → duplicate actors, or `get() || spawn()` boilerplate in every beat.

**Proposed change.** Beat scope (binding). Released by the director when a beat ends or aborts, BEFORE the next `enter`: interact entries, firasa clues, tracks, objectives.set and objectives.mark (unless { scope: 'level' }, e.g. the سهيل mark), steady / stars requests, everything owned by d.*, HUD prompts, weather.scheduleGusts(false), every G.input.lock tag, player.limit tags not starting with 'sys:', player.setScripted(false), player.setLeash(null), cam.skyMode(false) + cam.release({ duration: 0 }), firasa.setAllowed(true), decals.setLife(null). Systems implement it as an optional lifecycle `onBeatEnd()` (add to §1 Module shape). Level-scoped (survive beats, cleared by level.unload): npcs, camels, caravan, wolves, props/fires, sky/weather levels, player.equip, survival values.
Idempotent spawns: npcs.spawn / camels.spawn / wolves.spawnPack with an existing id (or pack) re-place and return the existing actor(s); `enter` always calls spawn.
Instant variants for `enter` (synchronous, no animation): player.mount(camel, { instant: true }), player.dismount({ instant: true }), camel.kneel / rise({ instant: true }), caravan.form({ …, instant: true }), caravan.kneelAll / riseAll / scatterTo(…, { instant: true }), npc.ride(camel, { instant=true }), npc.unride({ instant=false }) → Promise. sky.setPreset / weather.storm | setDust | rain with duration 0 apply in the same tick.

---

## [high] §1 Conventions — missing frustum-culling / bounding-volume rules (decals.js, weather.js, sky.js, terrain.js, humanoid.js, quadruped.js)

**Problem.** three r170 culls SkinnedMesh and InstancedMesh with object.boundingSphere (geometry.boundingSphere otherwise), computed lazily once and never refreshed. (a) Ring-buffered decals, blob shadows, camera-relative weather volumes, embers: an InstancedMesh first tested with count 0 gets an EMPTY sphere at the world origin; Points with dynamic positions keep their first sphere — prints and particles disappear whenever the level origin or their spawn point leaves the view (passes in a harness scene at the origin, fails in the level). (b) Terrain (displaced in the vertex shader), sky dome and stars have wrong CPU bounds. (c) Skinned: the lazy computeBoundingSphere() skins every vertex on the CPU (32k for dhari) at first render and is stale for lie/kneel/lunge; the kernel therefore sets frustumCulled = false on every SkinnedMesh with the comment 'bounds are owned by the actor wrapper', but §5 gives the wrapper no such duty — every actor in the level is skinned and drawn every frame, on screen or not.

**Proposed change.** Add §1 'Bounds (binding)':
- frustumCulled = false on: terrain, sky dome, stars, sun, every weather layer, fire/ember systems, the decal ring buffer, blob shadows, firasa glows.
- Static InstancedMesh (scatter cells, authored trails): computeBoundingSphere() once after the last setMatrixAt; never mutated afterwards.
- Skinned meshes are culled by three: frustumCulled = true with an explicit boundingSphere assigned ONCE on the template (kernel assets.js for humanoids — replacing its frustumCulled = false — and quadruped.js for procedural rigs): centre (0, 0.5 h, 0), radius 1.25 h for humanoids, 0.75 × max(size) + 0.5 m for quadrupeds, expressed in the mesh's local space (Meshy meshes sit under Armature scale 0.01: divide by the mesh's world scale). SkeletonUtils.clone copies it. Never call computeBoundingSphere/Box, Box3.setFromObject or raycast on a skinned mesh; use actor.height and meta.size.
- An actor whose mesh was not drawn in the previous frame (frame stamp set in mesh.onAfterRender) skips its mixer/gait update. Therefore playOnce / pose / goTo / moveTo promises are timed by sim-time counters (clip duration ÷ speed), never by mixer 'finished' events; the pose is set from the accumulated time when the actor becomes visible again; gameplay code never reads bone or socket world transforms. Scripts must not stall when the player looks away.

---

## [medium] ARCHITECTURE §6 tracks.js / §4 decals.js (trail gaps, storm fading, footprints)

**Problem.** c1_trail: 'the trail breaks on a gravel flat; two clue nodes restore it'; c2_storm: 'الفراسة shows فهيد's fading prints'. `tracks.add({ gaps, hidden }) → { reveal() }`: reveal() takes no argument, so whether it un-hides the track or fills a gap is undefined, as is `progressOf` across an open gap; tracks have no fading and no 'visible only with الفراسة' (decals.trail has an unexplained `setFade(sec)` that tracks does not expose). `decals.trail()` and `firasa.addClue({ type: 'track' })` overlap with tracks with no stated relationship. `player:step` has no `kind`, so decals cannot print camel prints while mounted (1.1 m rule), and nothing sets the 18 s storm life (default `life=40`).

**Proposed change.** tracks.js is the only API chapters use for authored trails; it renders through decals.trail and drives its own الفراسة glow (chapters never call decals.trail or addClue({ type: 'track' })).
tracks.add({ id, points, kind, fresh=1, spacing?, gaps?: [[i0,i1]], hidden=false,
             firasaOnly=false,          // prints drawn only while firasa.amount > 0 (storm)
             fade?: { life } })         // each 10 m stretch fades `life` s after the player first comes within 15 m of it (storm: 18)
  → { reveal(gapIndex?),                // no argument: un-hide a hidden track; with an index: fill that gap (0.8 s fade-in)
      gapsOpen, progressOf(pos) → 0..1, // arc-length fraction of the closest point, clamped at the first open gap
      distanceTo(pos) → m, end, remove() }
c1_trail = one track with gaps: [[i0, i1]] + two 'sign' clues; when both onSeen have fired → track.reveal(0).
'player:step' { x, z, yaw, foot, surface, kind: 'hero'|'camel' }     // mounted: the camel's footfalls, 1.1 m apart
decals.setLife(seconds | null)          // life of player:step prints; null = default 40; storm beats call decals.setLife(18) in `enter`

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

## [medium] §4 weather.js / props.fire / decals.print / props.scatter and §11 — no particle, decal or scatter budgets

**Problem.** 'All instanced/points, camera-relative volumes, tier-scaled' carries no numbers. On phones the limit is blended fill, not particle count: storm sheets + airborne dust + streamers at 12 m visibility easily stack 5–8 screen-sized layers (≈ 1.2 MP of blending each). gl_PointSize is clamped by ALIASED_POINT_SIZE_RANGE and points are clipped by their centre, so large point sprites pop at the screen edges. decals.print has no capacity (a caravan of 8 camels + 4 walkers emits ≈ 30 prints/s → ≈ 1,200 alive at life = 40 s). props.scatter says neither how instances are grouped (one InstancedMesh per kind cannot be distance-culled and is fully vertex-processed every frame) nor how many are allowed.

**Proposed change.** Add to §11 'Blended & instanced budgets (low / medium / high)':
- Storm visibility comes from fog (sky.setVisibility); storm sheets ≤ 4 / 8 / 12 quads; total blended coverage ≤ 1.0 / 2.0 / 3.5 screens (checked in the weather harness with an additive overdraw view).
- Weather particles: streamers 150 / 300 / 600, dust 150 / 300 / 600, rain 300 / 600 / 1200, splashes 50 / 100 / 200. Fire: ≤ 24 flame + 40 ember sprites per lit fire, full particles on the 2 nearest fires only.
- gl.POINTS only for sprites ≤ 32 device px (stars, rain, embers); anything larger is an instanced quad.
- decals.print ring capacity 512 / 1024 / 2048 (oldest evicted); authored trails are separate static InstancedMeshes outside the ring.
- props.scatter: one static InstancedMesh per kind per 128 m grid cell, bounding sphere computed once; ≤ 2,500 instances and ≤ 40k triangles per level; per-instance geometry ≤ 12 (grass, pebble) / 60 (rock) / 120 (shrub, greenpatch) triangles; draw distance 90 / 140 / 220 m with scale-to-zero over the last 20 m in the vertex shader.

---

## [low] §1 Conventions — missing GLSL portability rules for the custom shaders (terrain sparkle/ripples/speckle, sky twinkle, weather, decals)

**Problem.** Six authors will write GLSL that is only ever run on desktop Chrome and headless SwiftShader. Typical mobile breakages for exactly the effects listed: fract(sin(dot(p, k)) * 43758.5453) hashes band, stripe or freeze on Mali/Adreno/Apple because sin() precision and range reduction differ for large arguments (world coordinates × sparkle frequency); a pasted 'precision mediump float' is 16-bit on Mali/PowerVR and cannot hold world coordinates of ±512 m (step ≈ 0.5 m) → swimming ripples and blocky fog; RawShaderMaterial silently loses three's precision header, output transform and fog chunks.

**Proposed change.** Add §1 'GLSL rules (binding)': 'ShaderMaterial only — three injects precision highp for float, int and samplers; never write a precision statement. Hashes are integer-based (uint PCG / xxhash on ivec coordinates or floatBitsToUint) or come from one shared 64² noise texture — no sin-hash. Fragment-shader world-space detail (ripples, sparkle, speckle) uses camera-relative xz plus a lattice-snapped offset. Loops have constant bounds. fwidth is used only for ripple fade, never on values that jump. Each custom shader is checked on one real iPhone and one Mali Android device before it is merged.'

---

