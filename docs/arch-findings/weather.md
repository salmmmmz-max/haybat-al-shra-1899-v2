# Reviewer findings touching `weather` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

## [high] ARCHITECTURE §6 steady.js (+ weather gust / wind glue)

**Problem.** `steady.hold → false = broken` is never defined, and DESIGN's rule only drains the ring (2×) on release, so the Promise can never resolve false and three of the four uses cannot be scripted. c2: 'hold in the 1.5 s warning window or get knocked down': with `seconds: 1.5` the ring needs the whole window (zero reaction time); with less it completes early and the player may let go before the gust lands; there is nothing to face, yet `target` is mandatory. c3: 'flinch → he lunges' needs an immediate fail on release/look-away during a feint. c5: Hadhal's stare needs a fail condition. Nothing says whether the player can move during a hold (must for gusts, must not for stares), how a request is cancelled, who applies the wind push every tick (chapters have no tick) or who calls `player.knockdown`.

**Proposed change.** steady.hold({ target: Object3D | {x,y,z} | dirFn | null,   // null = no facing requirement
              seconds, tolerance=25*DEG, labelKey,
              window=Infinity,    // sim-seconds the request stays open; elapsed without success → false
              resolve='full',     // 'full': true as soon as the ring is full | 'windowEnd': decided when `window` elapses, true iff the ring is full at that instant (gust brace)
              breakOn='never',    // 'never': the ring only drains (ch1) | 'empty': false when the ring returns to 0 after exceeding 0.2 | 'flinch': 'empty' + false at once on release / look-away / stick > 0.3 while steady.tense is on
              freezeMove=true })  // player movement input ignored while open (false for gusts)
  → Promise<boolean>
steady.tense(on)     // flinch window: set by wolves.alphaFeint() for its duration and by ch5 for the dagger step
steady.cancel()      // close the open request silently
One request at a time (a second hold while one is open throws in dev). Fill 1/seconds, drain 2/seconds.
Binding parameters: c1_calm { seconds: 3 } · c2 gust { target: null, seconds: 0.5, window: 1.5, resolve: 'windowEnd', freezeMove: false } · c3_alpha { seconds: 6, breakOn: 'flinch' } · c5_words { seconds: 8, breakOn: 'flinch' }.
Storm glue: weather.update() itself calls player.push(wind · 1.2 · storm) every tick for an on-foot player (×2.5 during a gust, ×0 while a brace ring is full). The chapter opens the brace on 'weather:gustWarn' and calls player.knockdown(3) when it resolves false. Gust scheduling is frozen outside mode 'play' and while the player is knocked down.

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

## [high] §4 sky.js (scene.fog, uFogColor / uFogDensity) + terrain.js 'distance + height fog' + weather.js visibility; §2 update order

**Problem.** Two fog models and two writers. sky 'owns scene.fog' (type unspecified) for built-in materials, terrain implements its own 'distance + height fog', and weather must deliver 'visibility ≈ 12 m' with no API to the fog; the update order is weather → sky, so whoever writes uFogDensity last wins (storm fog silently overwritten by the preset, or the two fight every tick). In r170 fog is mixed AFTER sRGB encoding, with an sRGB-converted fog colour and factor 1 − exp(−(density × depth)²), depth being planar view depth: a custom fog mixed in linear space, with radial distance or a height term, gives a different amount at the same distance, so camels and people look pasted onto the dune they stand on (worst in the storm and at dusk). Planar depth also means that with an 85–97° horizontal FOV the 12 m storm visibility becomes ≈ 17 m at the screen edges: Fuhaid and props appear and vanish as the camera turns.

**Proposed change.** Add 'Fog (binding)': 'scene.fog = new THREE.FogExp2() is created once by sky.js and never replaced or set to null. It is the only fog function in the game: factor = 1 − exp(−(density × d)²) with d = RADIAL distance — before any material exists the kernel replaces THREE.ShaderChunk.fog_vertex by the same chunk with vFogDepth = length( mvPosition.xyz ). Every material except the sky dome, stars and sun uses three's chunks (<fog_pars_vertex>, <fog_vertex> after mvPosition, <fog_pars_fragment>, <fog_fragment>; ShaderMaterial: fog: true + THREE.UniformsLib.fog). No height-fog term (remove it from the terrain requirements). scene.fog.color equals uFogColor, and the sky dome outputs exactly uFogColor at elevation ≤ 0°.'
sky.setVisibility(metres | null, { duration = 0, color = null })   // overrides the preset's fog; null returns to the preset; density = 1.73 / metres (95 % fogged at that distance)
sky.visibility → metres
'weather.js never writes scene.fog or uFog*: weather.storm() / setDust() call sky.setVisibility(); weather.visibility returns sky.visibility.'

---

## [high] §4 level.load / §3 assets.loadGroup — shader compilation, texture upload and program-variant stability

**Problem.** Nothing in the contract compiles programs or uploads textures before play. three compiles a program the first time a (material, mesh type, light count, fog) combination is drawn and uploads a texture the first time it is sampled; on iOS 16 GLTFLoader decodes through <img> (ImageBitmap only from Safari 17), so each 1024² WebP adds a main-thread decode plus mip generation at first sight. With ~12 custom shaders plus Lambert static/skinned/instanced variants that is seconds of hitches spread through gameplay: the first wolf, the first gust streamers, the first footprint, the first raindrop of the finale (c5_staff). 'Chapters stream in the background' makes it worse if uploads happen while playing.

**Proposed change.** Add to level.js: 'await level.load(def) resolves only after: (1) every GPU object the chapter can show exists in the scene graph — weather layers, rain, fire/torch/ember systems, decal and blob meshes, firasa glows, stars are created at module construction or inside level.load with count or alpha 0, never lazily on first use; (2) await G.renderer.compileAsync(G.scene, G.camera); (3) G.renderer.initTexture(t) for every texture of the chapter group and every DataTexture, at most 4 per frame while the loading card is shown. Background assets.loadGroup() of the next chapter only fetches and parses; GPU upload and compile happen in level.load.'
Add to §1: 'After level:loaded no code may introduce a new program variant: no material.needsUpdate, no change of defines / fog / transparent / side / vertexColors, no switching map between null and a texture, no first use of a material on a new mesh type (skinned, instanced), no light added/removed/hidden, no replacement of scene.fog. A settings-menu tier change is the only exception and re-runs steps 2–3 behind the pause screen.'
§10: 'the dev overlay shows renderer.info.programs.length; ?test=1 fails a chapter when it grows after level:loaded.'

---

## [high] §1 Conventions — missing frustum-culling / bounding-volume rules (decals.js, weather.js, sky.js, terrain.js, humanoid.js, quadruped.js)

**Problem.** three r170 culls SkinnedMesh and InstancedMesh with object.boundingSphere (geometry.boundingSphere otherwise), computed lazily once and never refreshed. (a) Ring-buffered decals, blob shadows, camera-relative weather volumes, embers: an InstancedMesh first tested with count 0 gets an EMPTY sphere at the world origin; Points with dynamic positions keep their first sphere — prints and particles disappear whenever the level origin or their spawn point leaves the view (passes in a harness scene at the origin, fails in the level). (b) Terrain (displaced in the vertex shader), sky dome and stars have wrong CPU bounds. (c) Skinned: the lazy computeBoundingSphere() skins every vertex on the CPU (32k for dhari) at first render and is stale for lie/kneel/lunge; the kernel therefore sets frustumCulled = false on every SkinnedMesh with the comment 'bounds are owned by the actor wrapper', but §5 gives the wrapper no such duty — every actor in the level is skinned and drawn every frame, on screen or not.

**Proposed change.** Add §1 'Bounds (binding)':
- frustumCulled = false on: terrain, sky dome, stars, sun, every weather layer, fire/ember systems, the decal ring buffer, blob shadows, firasa glows.
- Static InstancedMesh (scatter cells, authored trails): computeBoundingSphere() once after the last setMatrixAt; never mutated afterwards.
- Skinned meshes are culled by three: frustumCulled = true with an explicit boundingSphere assigned ONCE on the template (kernel assets.js for humanoids — replacing its frustumCulled = false — and quadruped.js for procedural rigs): centre (0, 0.5 h, 0), radius 1.25 h for humanoids, 0.75 × max(size) + 0.5 m for quadrupeds, expressed in the mesh's local space (Meshy meshes sit under Armature scale 0.01: divide by the mesh's world scale). SkeletonUtils.clone copies it. Never call computeBoundingSphere/Box, Box3.setFromObject or raycast on a skinned mesh; use actor.height and meta.size.
- An actor whose mesh was not drawn in the previous frame (frame stamp set in mesh.onAfterRender) skips its mixer/gait update. Therefore playOnce / pose / goTo / moveTo promises are timed by sim-time counters (clip duration ÷ speed), never by mixer 'finished' events; the pose is set from the accumulated time when the actor becomes visible again; gameplay code never reads bone or socket world transforms. Scripts must not stall when the player looks away.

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

## [medium] ARCHITECTURE §2 G.state.mode / §6 director / §3 input.js (mode behaviour, cinematic skip, UI navigation)

**Problem.** `mode` has seven values but no writer and no behaviour table. Undefined: whether thirst drains (and the player can collapse) during a dialogue or cinematic; whether hint clocks, gust scheduling and wolves run during `d.talk`; who locks input for dialogue. 'skip' is said to skip `cam.cine`, but the beats' cinematics are sequences (c1_intro: card + glide + VO; c3_suhail time-lapse; c5_signal: fire from afar + time-lapse + caravan descent): skipping one camera move leaves VO lines, `d.wait`s, sky transitions and walking actors running over gameplay, and the same action also has to advance dialogue lines. With input locked and no UI actions, the three Choose beats cannot be answered on a gamepad.

**Proposed change.** Mode (binding): only the director writes G.state.mode (emits state:mode). play: everything runs. dialogue (d.talk / d.choice) and cine (d.scene): G.input.lock('director'), player frozen, survival drain off and no collapse, objective / hint clocks frozen, gust scheduling and wolf decision timers frozen; animation, sky and weather visuals keep running. paused: G.time.scale = 0.
G.input.ui { x, y, ok, back }    // edge-triggered UI navigation (arrows / Enter / Esc, d-pad / A / B); readable while locked, together with 'pause' and 'skip'. ui.dialogue and ui.menus navigate with it; `ok` (or a tap) advances a dialogue line.
d.scene(async (d) => { … }, { skippable=true }) → Promise   // mode 'cine', child scope. 'skip' (touch: a skip button shown during scenes) sets d.skipping: every awaitable of the scope completes at once IN ITS END STATE (d.wait / talk / bark / card / fade resolve, cam.cine cuts to its last shot, goTo / moveTo / followPath teleport to their target, playOnce jumps to its last frame, sky / weather / stars transitions snap) and the function then runs to its end. Scene code must be correct with zero-length waits. cam.cine no longer handles 'skip'; outside a scene 'skip' ends the current d.talk block.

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

