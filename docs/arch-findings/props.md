# Reviewer findings touching `props` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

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

## [high] ARCHITECTURE §5 player.js / humanoid.js, §4 props.js (hand-held items: brand, rifle, staff)

**Problem.** Four beats depend on a hand-held object and none is expressible: take a brand from the fire, carry and swing it (c3_wolves); carry a brand up the ridge (c5_signal); leave the rifle on the saddle (c5_scout); the Sheikh hands over the staff (c5_staff). `props.spawn` always grounds the object and adds a collider; `props.fire(x, z)` is ground-anchored, so a torch has no flame or light; player.js owns the hero's animation but has no item state; humanoid has no upper-body layer, so `torch` / `swing` / `drink` / `talk` / `aim` freeze the legs while walking or riding. The clip plan in docs/STATE.md gives Dhari no `lie`, so by the contract's fallback (`lie → idle with a lowered root`) knockdown and thirst collapse show a standing man sunk into the sand.

**Proposed change.** props.make(id: 'torch'|'rifle'|'staff'|'waterskin'|'bucket') → Object3D    // unplaced, no collider; GLB or procedural stand-in; attach with actor.socket(name).add(obj)
props.flame(parent: Object3D, { size=0.35 }) → { setLit(b), lit, light }   // flame + embers that follow `parent`; counts in the 2-light budget
player.equip(item: 'torch'|'rifle'|'staff'|null, { lit=true }) ; player.item   // props.make(item) on socket 'handR' ('back' for the rifle); level-scoped, re-applied by `enter`
actor.overlay(clip | null, { mask: 'upper'|'armR', fade=0.2, once=false }) → Promise   // humanoid: the clip drives every bone except Hips and *UpLeg / *Leg / *Foot / *ToeBase ('armR': RightShoulder…RightHand only); legs keep locomotion or sit. Used for torch, swing, drink, steady, talk, aim.
actor.fall({ down=0.35 }) → { rise(up=0.6) → Promise }   // procedural knockdown / collapse (root pitched to the ground) used when the model has no `lie`; player.knockdown and player.collapse use it.

---

## [high] §4 props.fire (flicker PointLight, 'max 2 lit lights') / §11 '≤ 2 dynamic lights' / §1 'No real-time shadow maps below high'

**Problem.** (a) In r170 the visible-light counts are part of every lit program's cache key: adding or removing a PointLight, or toggling light.visible, bumps lights.state.version and synchronously compiles a new program for every Lambert variant (static, skinned, instanced) — a 0.2–2 s freeze on a phone exactly when the player takes the brand (c3_wolves), a fire is setLit, or the signal pile is lit (c5_signal). (b) Nobody owns the 2-light budget: ch5 has the camp fire, the carried brand and the signal pile at once, and the brand/torch has no API (props.fire(x, z) is static). (c) The custom terrain shader does not receive three's PointLights: at night people are lit orange while the sand under them stays dark, so 'wolves circle outside the firelight' has no firelight on the ground. (d) 'No real-time shadow maps below high' implies shadow maps on high, but the kernel disables them and the terrain shader has no receive path.

**Proposed change.** Add 'Lights (binding)': 'The scene holds exactly four lights for its whole life: sky.sunLight, sky.hemi and props.lights[0..1] (PointLight, decay 2, distance 14 m, created at boot, always visible = true, intensity 0 when unused). Lights are never added, removed or hidden; night = sun intensity 0. No shadow maps on any tier (renderer.shadowMap.enabled stays false; delete "below high").'
props.fire(x, z, { size = 1 }) → { setLit(b), lit, position }                  // no .light
props.torch(parent /* Object3D, e.g. actor.socket('handR') */, { size = 0.5 }) → { setLit(b), lit, remove() }
'Each tick props.js gives the two pool lights to the two lit emitters nearest the camera (0.3 s intensity cross-fade on reassignment; other fires keep flame/glow sprites only) and mirrors them into sky.uniforms: uPointPos[2] (vec3 world), uPointColor[2] (= color × intensity / π), uPointRange[2]. Custom lit shaders (terrain, decals, scatter) add Σ uPointColor[i] · max(dot(N, L_i), 0) · att(d_i), att(d) = 1 / max(d², 0.01) · pow2(saturate(1 − pow4(d / range))) (three's getDistanceAttenuation, decay 2). Light positions stay ≥ 0.6 m above the ground and ≥ 0.4 m from the carrier's mesh because NoToneMapping clips.'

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

## [medium] ARCHITECTURE §4 props.js / §6 firasa.addClue (c4_search signs: sandgrouse, cairns)

**Problem.** c4_search's exam is 'اتبع القطا': sandgrouse flights whose line الفراسة shows, and cairns that 'each point to the next'. Nobody owns birds: `props.scatter` kinds are ground clutter, weather is dust/rain, only `sfx_qata` exists. A clue is a point (`at`, whose type is not even stated, radius 45 m, looked-at test), so a flight line 20 m overhead or a direction cannot be a clue. `props.cairn(x, z, { h })` has no orientation, so it cannot point.

**Proposed change.** props.flock({ from: {x,z}, to: {x,z}, count=16, height=24, speed=15, every=[14, 22] }) → { dir /* unit {x,z} */, remove() }
//   ONE InstancedMesh of flapping two-triangle birds. Every G.rng.range(every) s a pass crosses within 60 m of the player along from→to, plays 'sfx_qata' positionally and emits 'flock:pass' { x, z, dirX, dirZ } (add to §6 Events). While firasa.amount > 0 a gold streak along the flight line remains for 8 s after each pass.
props.cairn(x, z, { h=1.2, pointTo?: {x,z} })      // top slab laid toward pointTo; under الفراسة a short gold arrow on the ground
firasa.addClue({ id, at: Object3D | {x, z, y?}, to?: {x,z}, type: 'track'|'sign'|'creature'|'star'|'line', radius=45, onSeen? })   // 'line': glow drawn from `at` toward `to`; onSeen tests the nearest point of the segment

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

## [medium] §5 humanoid.js ('Shares geometry/skeleton via SkeletonUtils.clone', setTint, dispose) / props.clear / level.unload / terrain.build — GPU resource ownership

**Problem.** dispose(), props.clear(), level.unload() and setTint() exist but ownership is undefined. Clones made by SkeletonUtils.clone / Object3D.clone share geometry, material and textures with the template (only bones and Skeleton are per actor — 'shares geometry/skeleton' is wrong). So setTint on one rifleman tints all eight clones of the jaber model including Hadhal; a well-meaning dispose() that disposes geometry/material/map forces a re-upload hitch for every other user; and per-level procedural meshes, scatter InstancedMeshes, trail decals, terrain textures and per-actor bone textures that nobody disposes leak on every chapter change, retry or replay until iOS reloads the tab.

**Proposed change.** Add 'GPU ownership (binding)':
- G.assets owns template geometries, materials and textures for the whole session; no module ever calls .dispose() on anything reachable from G.assets.model() / instance() / texture() / lod().
- humanoid / quadruped share geometry + material with the template and own their bones, Skeleton and mixer. setTint(hex) swaps to a material.clone() cached per (modelId, hex) in the module (tint = material.color multiply over the whole atlas; per-garment tint is not available); setTint(null) restores the shared material. dispose() removes the actor from the scene and calls skeleton.dispose(), mixer.stopAllAction(), mixer.uncacheRoot(root); tint clones are disposed in onLevelUnload().
- Whoever creates a BufferGeometry / Material / Texture / InstancedMesh at level scope disposes it in onLevelUnload() (procedural props, scatter, trails, tracks). Module-scope resources (terrain mesh and textures, sky, weather layers, decal ring) are created once and reused across levels.
- ?test=1: after level.unload(), renderer.info.memory.geometries and .textures must equal the values recorded after the first unload; running chapter(n) twice must not grow them.

---

