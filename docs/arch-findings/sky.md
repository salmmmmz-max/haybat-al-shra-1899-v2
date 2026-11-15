# Reviewer findings touching `sky` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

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

## [blocker] §1 Conventions + §4 sky.uniforms / sky.sunLight / sky.hemi — colour space, output transform and light units for custom shaders

**Problem.** Terrain, sky, stars, decals, weather and fire are custom shaders; characters and props are three MeshLambertMaterial (kernel /home/user/haybat-alsahra-1899/game/src/core/assets.js converts every GLB material) lit by sky.sunLight / sky.hemi. The contract never states (a) whether the colours in sky.uniforms are linear or display values, (b) which way uSunDir points, (c) what uSunColor means, (d) how a custom fragment shader must end. Facts for r170 with this kernel (outputColorSpace sRGB, NoToneMapping): a ShaderMaterial gets no output transform unless it includes <colorspace_fragment>; Lambert returns albedo × light.color × intensity / π (r170 has no legacy-light mode), so 'albedo * uSunColor * NdotL' with uSunColor = color × intensity renders the sand 3.14× brighter than the people standing on it; uSkyColor (zenith) / uGroundColor are sky-gradient colours, not the hemisphere ambient the terrain needs for its 'cool shadow side'. Six shader authors will each guess: sand/character brightness mismatch, flipped lit and shadow sides, a horizon seam, banding in the two night chapters.

**Proposed change.** Add §1 'Colour & light (binding)':
- Working space is linear-sRGB. Every THREE.Color / vec3 colour uniform is linear; nobody pre-encodes. Colour textures are SRGBColorSpace, data textures NoColorSpace.
- Custom shaders are THREE.ShaderMaterial (never RawShaderMaterial); fragment main() ends with exactly: #include <tonemapping_fragment>  #include <colorspace_fragment>  #include <fog_fragment>  #include <dithering_fragment> (sky and terrain set dithering: true).
- renderer.toneMapping stays NoToneMapping; sky guarantees uSunColor + uAmbSky ≤ 1 per channel in every preset.
- sky.uniforms are shared BY REFERENCE (material.uniforms.uSunDir = G.world.sky.uniforms.uSunDir; never UniformsUtils.clone/merge them, never material.clone() a material that holds them; sky is constructed first and these objects are never replaced):
  uSunDir     vec3  unit, world, pointing FROM the ground TOWARD the sun (N·L = dot(N, uSunDir)); equals sky.sunDir
  uSunColor   vec3  radiance a white Lambert surface facing the sun reflects (= sunLight.color × sunLight.intensity / π); 0 at night
  uAmbSky, uAmbGround  vec3  hemisphere ambient (= hemi.color × intensity / π, hemi.groundColor × intensity / π)
  uSkyColor, uHorizonColor, uGroundColor  vec3  sky-dome gradient only, never used for lighting
  uTime float = G.time.now (pauses with the game) ; uNight 0..1
- sky keeps the lights in lock-step every tick: sunLight.color = uSunColor, intensity = Math.PI, position = uSunDir × 100 (target at origin); hemi.color = uAmbSky, hemi.groundColor = uAmbGround, hemi.intensity = Math.PI.
- Reference diffuse for every custom lit surface: rgb = albedo * (uSunColor * max(dot(N, uSunDir), 0.0) + mix(uAmbGround, uAmbSky, 0.5 + 0.5 * N.y) + pointLights) — identical to MeshLambertMaterial under the same lights; stylisation (rim, soft terminator, sparkle) is added on top, not instead.

---

## [high] ARCHITECTURE §4 sky.js / weather.js / terrain.js (storm visibility, fog ownership, storm wall)

**Problem.** ~12 m visibility is the storm's core mechanic, but the contract has unconnected knobs: sky 'owns and updates' `uFogColor/uFogDensity` and `scene.fog`; weather exposes a 'derived' `visibility`; terrain has its own 'distance + height fog blended into the sky's horizon colour'. Nothing says who converts `weather.visibility` into fog, with which formula or colour, or whether `sky.setPreset('storm')` or `weather.storm(1)` produces the 12 m. Result: sky.update overwrites weather's change (or nobody applies it); terrain (custom shader, horizon colour, height term) and actors/props (three's scene.fog, uFogColor) fade at different distances and colours: dunes visible at 60 m while a camel vanishes at 12 m, under a clear sky dome. c2_wall's 'storm wall rises in the west' has no owner (weather effects are camera-relative volumes).

**Proposed change.** Fog (binding, one model everywhere): f = 1 − exp(−(uFogDensity · d)²), colour uFogColor. sky is the ONLY writer of uFogDensity / uFogColor and keeps scene.fog (THREE.FogExp2) mirrored to them every tick, so built-in materials match. Custom shaders (terrain, decals, particles, sky-dome horizon) include the shared chunk world/fog.glsl.js → applyFog(rgb, viewDist); no private fog maths. Terrain's extra height-fog term is multiplied by (1 − storm).
weather never touches fog. It exposes weather.visibility (m = distance where f = 0.98; Infinity when clear, 12 at storm(1)) and weather.murk { r, g, b, amount }. Each tick (weather updates before sky): uFogDensity = max(preset.fogDensity, 1.98 / weather.visibility); uFogColor, uHorizonColor, uSkyColor lerp to murk by amount (at 1 the dome is uniformly uFogColor); sunLight / hemi × (1 − 0.6 · amount). sky.setPreset('storm') sets colours and sun only; the 12 m comes from weather.storm(1).
Actors, props and decals beyond 1.3 × weather.visibility may skip update and draw.
weather.front({ fromDeg=270, eta=20 }) → Promise    // c2_wall: a dust wall on the horizon that advances; resolves on arrival, then the chapter calls weather.storm(1, { duration: 2 }). One curved strip, fog-exempt.

---

## [high] §4 sky.js (scene.fog, uFogColor / uFogDensity) + terrain.js 'distance + height fog' + weather.js visibility; §2 update order

**Problem.** Two fog models and two writers. sky 'owns scene.fog' (type unspecified) for built-in materials, terrain implements its own 'distance + height fog', and weather must deliver 'visibility ≈ 12 m' with no API to the fog; the update order is weather → sky, so whoever writes uFogDensity last wins (storm fog silently overwritten by the preset, or the two fight every tick). In r170 fog is mixed AFTER sRGB encoding, with an sRGB-converted fog colour and factor 1 − exp(−(density × depth)²), depth being planar view depth: a custom fog mixed in linear space, with radial distance or a height term, gives a different amount at the same distance, so camels and people look pasted onto the dune they stand on (worst in the storm and at dusk). Planar depth also means that with an 85–97° horizontal FOV the 12 m storm visibility becomes ≈ 17 m at the screen edges: Fuhaid and props appear and vanish as the camera turns.

**Proposed change.** Add 'Fog (binding)': 'scene.fog = new THREE.FogExp2() is created once by sky.js and never replaced or set to null. It is the only fog function in the game: factor = 1 − exp(−(density × d)²) with d = RADIAL distance — before any material exists the kernel replaces THREE.ShaderChunk.fog_vertex by the same chunk with vFogDepth = length( mvPosition.xyz ). Every material except the sky dome, stars and sun uses three's chunks (<fog_pars_vertex>, <fog_vertex> after mvPosition, <fog_pars_fragment>, <fog_fragment>; ShaderMaterial: fog: true + THREE.UniformsLib.fog). No height-fog term (remove it from the terrain requirements). scene.fog.color equals uFogColor, and the sky dome outputs exactly uFogColor at elevation ≤ 0°.'
sky.setVisibility(metres | null, { duration = 0, color = null })   // overrides the preset's fog; null returns to the preset; density = 1.73 / metres (95 % fogged at that distance)
sky.visibility → metres
'weather.js never writes scene.fog or uFog*: weather.storm() / setDust() call sky.setVisibility(); weather.visibility returns sky.visibility.'

---

## [high] §4 props.fire (flicker PointLight, 'max 2 lit lights') / §11 '≤ 2 dynamic lights' / §1 'No real-time shadow maps below high'

**Problem.** (a) In r170 the visible-light counts are part of every lit program's cache key: adding or removing a PointLight, or toggling light.visible, bumps lights.state.version and synchronously compiles a new program for every Lambert variant (static, skinned, instanced) — a 0.2–2 s freeze on a phone exactly when the player takes the brand (c3_wolves), a fire is setLit, or the signal pile is lit (c5_signal). (b) Nobody owns the 2-light budget: ch5 has the camp fire, the carried brand and the signal pile at once, and the brand/torch has no API (props.fire(x, z) is static). (c) The custom terrain shader does not receive three's PointLights: at night people are lit orange while the sand under them stays dark, so 'wolves circle outside the firelight' has no firelight on the ground. (d) 'No real-time shadow maps below high' implies shadow maps on high, but the kernel disables them and the terrain shader has no receive path.

**Proposed change.** Add 'Lights (binding)': 'The scene holds exactly four lights for its whole life: sky.sunLight, sky.hemi and props.lights[0..1] (PointLight, decay 2, distance 14 m, created at boot, always visible = true, intensity 0 when unused). Lights are never added, removed or hidden; night = sun intensity 0. No shadow maps on any tier (renderer.shadowMap.enabled stays false; delete "below high").'
props.fire(x, z, { size = 1 }) → { setLit(b), lit, position }                  // no .light
props.torch(parent /* Object3D, e.g. actor.socket('handR') */, { size = 0.5 }) → { setLit(b), lit, remove() }
'Each tick props.js gives the two pool lights to the two lit emitters nearest the camera (0.3 s intensity cross-fade on reassignment; other fires keep flame/glow sprites only) and mirrors them into sky.uniforms: uPointPos[2] (vec3 world), uPointColor[2] (= color × intensity / π), uPointRange[2]. Custom lit shaders (terrain, decals, scatter) add Σ uPointColor[i] · max(dot(N, L_i), 0) · att(d_i), att(d) = 1 / max(d², 0.01) · pow2(saturate(1 − pow4(d / range))) (three's getDistanceAttenuation, decay 2). Light positions stay ≥ 0.6 m above the ground and ≥ 0.4 m from the carrier's mesh because NoToneMapping clips.'

---

## [high] §4 terrain.js — GPU height sampling (vertex texture fetch format on iOS / Mali)

**Problem.** A camera-following mesh over a baked field implies vertex texture fetch, but no format or filter is specified. The natural choice — DataTexture(Float32Array, RedFormat, FloatType) with LinearFilter — needs OES_texture_float_linear, which most iPhone GPUs and many Mali devices do not expose; three r170 only logs 'Unable to use linear filtering with floating point textures' and the incomplete texture samples as 0: a perfectly flat desert on the primary target while desktop and headless Chromium look right. Hardware bilinear filtering would also not reproduce the triangle rule heightAt needs.

**Proposed change.** Add to the terrain requirements: 'GPU heights: one R32F DataTexture per field (RedFormat, FloatType, NearestFilter, generateMipmaps = false), read only with texelFetch at lattice points in the vertex shader (core WebGL2) — or heights written on the CPU into a dynamic position.y attribute when a ring snaps. Never LinearFilter on FloatType; never depend on OES_texture_float_linear, EXT_color_buffer_float or render-to-texture. Normals and masks: one RGBA8 texture per field (nx, nz, soft, gravel) built at bake, LinearMipmapLinearFilter, anisotropy 4; softAt/surfaceAt read the same arrays. terrain.build(def) rewrites the existing textures in place (needsUpdate = true) and keeps the LOD geometry; nothing is re-created per level.'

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

## [medium] ARCHITECTURE §2 G.state.mode / §6 director / §3 input.js (mode behaviour, cinematic skip, UI navigation)

**Problem.** `mode` has seven values but no writer and no behaviour table. Undefined: whether thirst drains (and the player can collapse) during a dialogue or cinematic; whether hint clocks, gust scheduling and wolves run during `d.talk`; who locks input for dialogue. 'skip' is said to skip `cam.cine`, but the beats' cinematics are sequences (c1_intro: card + glide + VO; c3_suhail time-lapse; c5_signal: fire from afar + time-lapse + caravan descent): skipping one camera move leaves VO lines, `d.wait`s, sky transitions and walking actors running over gameplay, and the same action also has to advance dialogue lines. With input locked and no UI actions, the three Choose beats cannot be answered on a gamepad.

**Proposed change.** Mode (binding): only the director writes G.state.mode (emits state:mode). play: everything runs. dialogue (d.talk / d.choice) and cine (d.scene): G.input.lock('director'), player frozen, survival drain off and no collapse, objective / hint clocks frozen, gust scheduling and wolf decision timers frozen; animation, sky and weather visuals keep running. paused: G.time.scale = 0.
G.input.ui { x, y, ok, back }    // edge-triggered UI navigation (arrows / Enter / Esc, d-pad / A / B); readable while locked, together with 'pause' and 'skip'. ui.dialogue and ui.menus navigate with it; `ok` (or a tap) advances a dialogue line.
d.scene(async (d) => { … }, { skippable=true }) → Promise   // mode 'cine', child scope. 'skip' (touch: a skip button shown during scenes) sets d.skipping: every awaitable of the scope completes at once IN ITS END STATE (d.wait / talk / bark / card / fade resolve, cam.cine cuts to its last shot, goTo / moveTo / followPath teleport to their target, playOnce jumps to its last frame, sky / weather / stars transitions snap) and the function then runs to its end. Scene code must be correct with zero-length waits. cam.cine no longer handles 'skip'; outside a scene 'skip' ends the current d.talk block.

---

## [medium] ARCHITECTURE §4 sky.js (stars.setLST, setPreset) / §6 stars.js (c3_polaris, c3_suhail, time-lapses)

**Problem.** The star field is real (lat 20°N), so the beats only work at specific sidereal times with a clear horizon, and none of that is in the contract. At 20°N the Big Dipper is not circumpolar: all of بنات نعش is above ~9° in the north-west only near LST 18 h (at LST 20.5 h Dubhe is already below the horizon); سهيل (Canopus, culminating at only 17°) is 'just risen, low in the south' near LST 3.3 h (alt ≈ 7°, az ≈ 154°). A dune crest 12 m high at 100 m hides anything below 7° → `stars.find` can never resolve (a dead end, against §8). `setLST(hours, { duration })` does not say which way it interpolates: 18 → 3.3 lerped numerically wheels the sky backwards. `setPreset(…, { duration })` does not define the sun's path, so a night → dawn time-lapse (c3_suhail, c5_signal) may slide the sun sideways across the sky. The hint mark and the bot cannot read the current star target.

**Proposed change.** sky.stars.setLST(hours, { duration=0 }) → Promise   // always advances FORWARD (a target below the current value means +24 h); linear in sim time
sky.setPreset(name, { duration=0 }) → Promise        // uniforms lerp, uSunDir slerps; presets night / predawn keep the sun below the EAST horizon (az 90°, elevation −25° / −8°) so time-lapses raise it in the east
Reference values (binding for level defs and tests): c3_polaris LST 18.0 (Dubhe alt 11°, Merak 9°, Alkaid 32°, az 316–332°; Polaris alt 20°, az 0°) · c3_suhail time-lapse 18.0 → 27.3 (Canopus alt 7°, az 154°) · c4_search after dark LST 6.4 (Canopus due south, alt 17°).
stars.visible(id) → boolean       // altitude ≥ terrain horizon + 1.5° (terrain sampled every 20 m out to 400 m along the star's azimuth from the camera)
stars.current → { id, dir } | null
stars.find(): if stars.visible(id) is false it logs an error and accepts a gaze at the star's azimuth just above the terrain horizon (never a dead end).
ch3 LevelDef: the campfire sits on a flat (r ≥ 60) with terrain horizon ≤ 4° over azimuths 140–190° and 300–345°, asserted by a unit test on the baked height field.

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

## [medium] §3 assets.js — G.assets.texture / manifest texture entries; §11 'textures ≤ 64 MB'

**Problem.** Texture rules are absent from the contract while kernel and pipeline hard-code undocumented behaviour: G.assets.texture() returns ONE shared THREE.Texture, forced to sRGB unless the manifest entry has linear: true, RepeatWrapping unless repeat: false, anisotropy 4; tools/assets.mjs writes lossy WebP (4:2:0 chroma, quality 85) unless lossless is set. A normal, noise or mask texture added by a shader author is therefore sRGB-decoded and chroma-smeared (wrong ripple normals, mask channels bleeding into each other), and a module that changes repeat/wrap/colorSpace on the shared object changes it for everyone. Memory: WebP is RGBA8 on the GPU — 5.6 MB per 1024² with mips; the 14 shipped models already hold 6 × 1024² + 8 × 512² ≈ 45 MB once every chapter has loaded (nothing is ever unloaded), leaving ≈ 19 MB for terrain, sky, decals and particles with no accounting rule.

**Proposed change.** Add to §3: 'Manifest texture entry: { url, linear: bool (true for normal/noise/mask/LUT data), repeat: bool, mips: bool = true, aniso: 1 | 4, size: [w, h] }. Source rules (assets.sources.json): data textures set meta.linear: true and lossless: true; colour textures lossy q ≥ 82; all sizes power of two; ≤ 1024² (hero, sheikh, camel, tent, well, terrain detail), everything else ≤ 512²; particle/decal atlases ≤ 512² with premultiplied alpha. G.assets.texture(id) is shared and immutable — clone() it to change sampler state. GPU cost is counted as w × h × 4 × 1.33 bytes: models ≤ 46 MB, terrain (heights, normal/mask, far field, detail) ≤ 6 MB, sky + stars ≤ 2 MB, decals + particles ≤ 4 MB, reserve 6 MB. Everything stays resident for the session (there is no unload API); a new texture needs a line in this table. Anisotropy 4 only for textures sampled on the ground plane (terrain detail, decals); 1 elsewhere on tier low.'

---

## [low] §1 Conventions — missing GLSL portability rules for the custom shaders (terrain sparkle/ripples/speckle, sky twinkle, weather, decals)

**Problem.** Six authors will write GLSL that is only ever run on desktop Chrome and headless SwiftShader. Typical mobile breakages for exactly the effects listed: fract(sin(dot(p, k)) * 43758.5453) hashes band, stripe or freeze on Mali/Adreno/Apple because sin() precision and range reduction differ for large arguments (world coordinates × sparkle frequency); a pasted 'precision mediump float' is 16-bit on Mali/PowerVR and cannot hold world coordinates of ±512 m (step ≈ 0.5 m) → swimming ripples and blocky fog; RawShaderMaterial silently loses three's precision header, output transform and fog chunks.

**Proposed change.** Add §1 'GLSL rules (binding)': 'ShaderMaterial only — three injects precision highp for float, int and samplers; never write a precision statement. Hashes are integer-based (uint PCG / xxhash on ivec coordinates or floatBitsToUint) or come from one shared 64² noise texture — no sin-hash. Fragment-shader world-space detail (ripples, sparkle, speckle) uses camera-relative xz plus a lattice-snapped offset. Loops have constant bounds. fwidth is used only for ripple fade, never on values that jump. Each custom shader is checked on one real iPhone and one Mali Android device before it is merged.'

---

