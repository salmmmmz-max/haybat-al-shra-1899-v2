# Reviewer findings touching `terrain` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

## [blocker] §4 terrain.js — heightAt / LOD requirements; §1 Ground rule (consumers: actors, decals.js, props.js, camera.js)

**Problem.** heightAt is specified as 'bilinear on the baked field; EXACTLY what is rendered (≤ 5 cm error near the camera)' over a 2 m field and an unspecified camera-following LOD mesh. The GPU draws two flat triangles per quad, not a bilinear patch: on a 2 m cell crossed diagonally by a crest (10° windward / 30° slip face) the two surfaces differ by ≈ 0.27 m at the cell centre, so with a bilinear heightAt the promise only holds where mesh cells are ≤ 0.5 m — about a 20 m radius at the 60k-triangle budget. Feet, blob shadows and footprints ('hugs the terrain', needed out to the 45 m Firasa range) float or sink along every crest. Beyond the finest ring a crest is drawn up to ≈ 0.19 × cell lower (0.8 m at 4 m cells, 1.5 m at 8 m, 3 m at 16 m): cairns 'on ridges' (h = 1.2 m, each must be sighted from the previous one), the signal pile and distant NPCs placed with heightAt hover or are buried. Ring sizes, snapping and morphing are not stated, so no consumer can compensate.

**Proposed change.** Replace the heightAt line and the LOD sentence of the requirements with:
terrain.heightAt(x, z) → y              // piecewise-LINEAR on the 2 m lattice: the two triangles of each cell, split along the (i,j)→(i+1,j+1) diagonal — the same triangles LOD0 draws. Not bilinear.
terrain.exactRadius (= 64)               // Chebyshev distance from the camera inside which the rendered surface equals heightAt
terrain.visualOffsetAt(x, z) → metres   // rendered height − heightAt for this frame's camera (valid from preRender); 0 inside exactRadius
'LOD mesh: one draw call, 5 nested square rings of 80 × 80 cells, cell size 2/4/8/16/32 m (half-extent 80/160/320/640/1280 m, ≈ 51k triangles). Each ring is snapped to world multiples of twice its cell size; its vertices sit on lattice points and take the surface value there (coarser rings point-sample); the diagonal direction is fixed in world space; the outer 20 % of each ring morphs to the next ring's lattice (no skirts, no T-junctions). Result: no swimming, no cracks, exact inside 64 m.'
Consumers: 'Inside exactRadius everything uses heightAt only. props.js and the humanoid/quadruped wrappers add terrain.visualOffsetAt(x, z) to the VISUAL root y (never to actor.pos or any gameplay value) when farther than exactRadius from the camera. Footprints/trails fade out between 48 m and 64 m. Scatter accepts the residual error. The camera always samples heightAt.' Reword §1 Ground to match.

---

## [blocker] §4 terrain.js — terrain.size (=1024) / behaviour outside the field; DESIGN §4 Level (1024 m terrain, playable radius ~420 m); LevelDef

**Problem.** The baked field is 1024 × 1024 m (±512) but the player may stand 420 m from the origin: the terrain then ends 92 m in front of the camera, and ≈ 190 m ahead at the end of the 650 m ch4 ride or the 480 m ch2 march. ch1/ch2/ch4 are daylight chapters whose look and play (dunes to the horizon, the storm wall rising in the west, cairn-to-cairn sighting, the ridge reveal over the basin) need ≥ 1 km of ground; hiding the edge with fog would cap daytime visibility below 100 m. heightAt outside ±512 is undefined although the cine camera 'glides over dunes' and any LOD mesh extends past the field; clamp-to-edge sampling extrudes the border row into straight ramps.

**Proposed change.** Add to terrain.js: 'Two height fields from the same generator and seed: NEAR 513 × 513 @ 2 m (±512 m) and FAR 257 × 257 @ 32 m (±4096 m, +66k samples inside the same 600 ms bake budget). Both include flats and ridges; only NEAR carries soft/gravel masks. The surface is S = mix(NEAR, FAR, smoothstep(448, 512, max(|x|, |z|))) sampled on the 2 m lattice; every LOD ring and heightAt/normalAt/slopeAt evaluate S, which is defined everywhere (clamped beyond ±4096). softAt = 0 and surfaceAt = 'sand' outside ±512. terrain.size = 1024 keeps meaning the gameplay field.' Add to LevelDef: 'bounds.r ≤ 420; every flat, ridge, POI, prop and scatter disc lies within 440 m of the origin.' Add to sky.js: 'every preset reaches fog factor ≥ 0.98 at 2500 m (camera far = 2600 m).'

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

## [medium] §5 humanoid.js ('Shares geometry/skeleton via SkeletonUtils.clone', setTint, dispose) / props.clear / level.unload / terrain.build — GPU resource ownership

**Problem.** dispose(), props.clear(), level.unload() and setTint() exist but ownership is undefined. Clones made by SkeletonUtils.clone / Object3D.clone share geometry, material and textures with the template (only bones and Skeleton are per actor — 'shares geometry/skeleton' is wrong). So setTint on one rifleman tints all eight clones of the jaber model including Hadhal; a well-meaning dispose() that disposes geometry/material/map forces a re-upload hitch for every other user; and per-level procedural meshes, scatter InstancedMeshes, trail decals, terrain textures and per-actor bone textures that nobody disposes leak on every chapter change, retry or replay until iOS reloads the tab.

**Proposed change.** Add 'GPU ownership (binding)':
- G.assets owns template geometries, materials and textures for the whole session; no module ever calls .dispose() on anything reachable from G.assets.model() / instance() / texture() / lod().
- humanoid / quadruped share geometry + material with the template and own their bones, Skeleton and mixer. setTint(hex) swaps to a material.clone() cached per (modelId, hex) in the module (tint = material.color multiply over the whole atlas; per-garment tint is not available); setTint(null) restores the shared material. dispose() removes the actor from the scene and calls skeleton.dispose(), mixer.stopAllAction(), mixer.uncacheRoot(root); tint clones are disposed in onLevelUnload().
- Whoever creates a BufferGeometry / Material / Texture / InstancedMesh at level scope disposes it in onLevelUnload() (procedural props, scatter, trails, tracks). Module-scope resources (terrain mesh and textures, sky, weather layers, decal ring) are created once and reused across levels.
- ?test=1: after level.unload(), renderer.info.memory.geometries and .textures must equal the values recorded after the first unload; running chapter(n) twice must not grow them.

---

## [low] §1 Conventions — missing GLSL portability rules for the custom shaders (terrain sparkle/ripples/speckle, sky twinkle, weather, decals)

**Problem.** Six authors will write GLSL that is only ever run on desktop Chrome and headless SwiftShader. Typical mobile breakages for exactly the effects listed: fract(sin(dot(p, k)) * 43758.5453) hashes band, stripe or freeze on Mali/Adreno/Apple because sin() precision and range reduction differ for large arguments (world coordinates × sparkle frequency); a pasted 'precision mediump float' is 16-bit on Mali/PowerVR and cannot hold world coordinates of ±512 m (step ≈ 0.5 m) → swimming ripples and blocky fog; RawShaderMaterial silently loses three's precision header, output transform and fog chunks.

**Proposed change.** Add §1 'GLSL rules (binding)': 'ShaderMaterial only — three injects precision highp for float, int and samplers; never write a precision statement. Hashes are integer-based (uint PCG / xxhash on ivec coordinates or floatBitsToUint) or come from one shared 64² noise texture — no sin-hash. Fragment-shader world-space detail (ripples, sparkle, speckle) uses camera-relative xz plus a lattice-snapped offset. Loops have constant bounds. fwidth is used only for ripple fade, never on values that jump. Each custom shader is checked on one real iPhone and one Mali Android device before it is merged.'

---

