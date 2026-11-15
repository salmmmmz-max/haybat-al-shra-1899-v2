# Reviewer findings touching `kernel` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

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

## [blocker] ARCHITECTURE §6 survival.js + director, §3 save.js, §7 ctx (checkpoint contents, collapse, retry)

**Problem.** DESIGN §4/§8: thirst 0 → collapse → fade → resume at the last checkpoint with the Sheikh's line. In the contract survival only 'emits survival:collapse'; no module is named to handle it, the checkpoint (`G.save.data {chapter, beat, flags…}`) holds no thirst/sips, and survival has no thirst setter, so after `restartBeat()` thirst is still 0 and the player collapses again forever (a dead end), or each engineer invents a refill. Sips are per chapter (ch2 = 2, ch4 = 1) but the only setup hook is the per-beat idempotent `enter`, which would refill them every beat. Flags changed during a beat (c5_words `haybah` increments, c2_ration) are not said to roll back on restart → double counting. `director.restartBeat()` called from inside the running beat has no defined control flow, and `ctx` carries no reason/attempt, so a beat cannot skip its intro on retry or relax after repeated failures (c5_walk on a touch stick becomes a practical dead end).

**Proposed change.** Checkpoint (binding): at every beat start, after `enter` returns, the director stores S = { chapter, beat, flags: clone(G.state.flags), thirst, sips, effort } in G.save.data.checkpoint and commits. d.flag() writes G.state.flags only; saved flags change only through a snapshot. Delete d.checkpoint().
Chapter object gains `survival: { sips, drain, thirst? }` (ch1 { sips: Infinity, drain: true }, ch2 { sips: 2, drain: true }, ch3 { sips: 0, drain: false }, ch4 { sips: 1, drain: true }, ch5 { sips: 0, drain: false }); applied once by startChapter(n) at the first beat, or on a jump that has no snapshot. Never set by `enter`.
survival.set({ thirst?, sips? })                 // new; called only by the director
director.restartBeat({ reason='retry' })
d.retry(lineKey?) → Promise<never>               // optional bark, fade to black 0.6 s, restartBeat; rejects the caller with BeatAbort. Write: return d.retry('c5_walk.jeer')
Restart / resume order: cancel root scope → restore flags, survival.set, caravan.effort from S → enter(G, L, ctx) → fade in → run.
ctx = { resumed: boolean, reason: 'advance'|'load'|'retry'|'collapse'|'jump', attempt: number }   // attempt = restarts of this beat in this session, 0 the first time
player.collapse() → Promise                      // falls and stays down until the next spawn/teleport
Collapse is handled ONLY by the director: survival emits 'survival:collapse' once, only in mode 'play' → input.lock('collapse'), player.collapse(), fade to black 1.2 s, restartBeat({ reason: 'collapse' }) with thirst = max(S.thirst, 40), then d.bark('sys.collapse') (the Sheikh's line, in STORY.text). Record the 40 in DESIGN §4.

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

## [blocker] §4 terrain.js — terrain.size (=1024) / behaviour outside the field; DESIGN §4 Level (1024 m terrain, playable radius ~420 m); LevelDef

**Problem.** The baked field is 1024 × 1024 m (±512) but the player may stand 420 m from the origin: the terrain then ends 92 m in front of the camera, and ≈ 190 m ahead at the end of the 650 m ch4 ride or the 480 m ch2 march. ch1/ch2/ch4 are daylight chapters whose look and play (dunes to the horizon, the storm wall rising in the west, cairn-to-cairn sighting, the ridge reveal over the basin) need ≥ 1 km of ground; hiding the edge with fog would cap daytime visibility below 100 m. heightAt outside ±512 is undefined although the cine camera 'glides over dunes' and any LOD mesh extends past the field; clamp-to-edge sampling extrudes the border row into straight ramps.

**Proposed change.** Add to terrain.js: 'Two height fields from the same generator and seed: NEAR 513 × 513 @ 2 m (±512 m) and FAR 257 × 257 @ 32 m (±4096 m, +66k samples inside the same 600 ms bake budget). Both include flats and ridges; only NEAR carries soft/gravel masks. The surface is S = mix(NEAR, FAR, smoothstep(448, 512, max(|x|, |z|))) sampled on the 2 m lattice; every LOD ring and heightAt/normalAt/slopeAt evaluate S, which is defined everywhere (clamped beyond ±4096). softAt = 0 and surfaceAt = 'sand' outside ±512. terrain.size = 1024 keeps meaning the gameplay field.' Add to LevelDef: 'bounds.r ≤ 420; every flat, ridge, POI, prop and scatter disc lies within 440 m of the origin.' Add to sky.js: 'every preset reaches fog factor ≥ 0.98 at 2500 m (camera far = 2600 m).'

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

## [high] ARCHITECTURE §3 input.js, §5 player.js, §6 steady.js (c5_walk pace measurement)

**Problem.** c5_walk ('steady slow pace (stick 0.3–0.7), no running, no stopping … don't let go, don't turn') has no API: nothing exposes stick magnitude and nothing measures pace or heading. `player.speed` is unusable (slope and الفراسة scaling). Keyboard `move` has length 1 ('length ≤ 1'), which is > 0.85: keyboard players are permanently in auto-run (this also breaks c1_calm, where running makes الوضحا bolt) and can never be inside 0.3–0.7. It is undefined whether walking speed is analog below 0.85 (otherwise the band is invisible on screen) and whether 'don't let go' means the stick or the الثبات button. The warning shot's 'kicks sand at your feet' has no particle API.

**Proposed change.** // input.js
G.input.moveMag     // |move| after dead-zone, 0..1. Digital sources are normalised: keyboard / d-pad = 0.6 with a direction held, 1.0 while 'run' is also held; touch and gamepad are analog. Running = held('run') || moveMag > 0.85; player.js uses only this.
// player.js: on foot v = 2.0 · min(1, moveMag / 0.6) m/s up to 0.85 (analog walk), 5.0 m/s when running.
// steady.js
steady.walk({ to: {x,z}, radius=3, band=[0.3, 0.7], heading=30*DEG, grace=0.6, hold=true, labelKey }) → Promise<boolean>
//   true when the player is within `radius` of `to`. Look input is ignored while open (camera stays behind the player). After a 1 s lead-in the player is 'out' when moveMag is outside `band` (0 = stopped, > 0.7 = hurrying), or |angleDelta(player.yaw, yawOf(to − pos))| > heading, or (hold) the context button is released. Ring = 1 − outTime/grace (outTime recovers at half rate); ring 0 → false. Emits steady:start / progress / end.
steady.shock(seconds=1.2, grace=0.15)      // warning shot: for `seconds` the grace shrinks to `grace` (the flinch test)
props.puff(x, z, { kind: 'sand', size=1 })  // pooled one-shot burst (one shared Points): shot impact, knockdown dust
c5_walk = steady.walk + at each shot { audio.sfx('sfx_shot'), cam.shake, props.puff, steady.shock() }; false → return d.retry('c5_walk.jeer'); the beat may widen band/grace from ctx.attempt (fail-soft). DESIGN §5 c5_walk must state whether the button is held (`hold`).

---

## [high] ARCHITECTURE §8 ui.touch (hold buttons vs look on touch)

**Problem.** On touch, look is 'drag on the rest of the screen' and the hold buttons are separate targets, so the thumb that holds a button cannot look, while the other thumb sits on the stick at the far side. But الفراسة needs hold + aim: `stars.find` ('hold the view centre on it with الفراسة active', 6° for 1.2 s) and clue `onSeen` ('looked at < 12° for 0.4 s'); and الثبات needs hold + 'keep facing the target'. With the default hold setting c3_polaris and c3_suhail are effectively not completable on the primary platform, c1_trail's clue nodes only by walking straight at them, and a stare breaks as soon as the target shifts.

**Proposed change.** ui.touch: a pointer that goes down on a hold button (firasa, context) is captured by that button AND keeps feeding input.feed({ look }) with its movement while held (hold-and-drag). The first 12 px are a dead zone; sensitivity 0.6× in this mode. Other pointers in the look zone still work.
Default settings.firasaToggle = true when G.input.device === 'touch' (hold stays selectable in settings).
stars.js / firasa.js / steady.js read only cam (cam.aimError), never the touch layer.

---

## [high] ARCHITECTURE §7 Chapters (beat scope teardown, cold start in a synchronous enter)

**Problem.** §7 requires every beat to start cold and `enter` to 're-add interactables', and §8 retries restart beats, but nothing says who removes what the previous beat or attempt registered. With only try/finally in chapter code, an aborted beat leaks interactables, clues, tracks, compass marks, `G.input.lock` tags, `cam.skyMode`, `player.setScripted`, `weather.scheduleGusts`, the HUD ripple and open steady/stars requests: duplicates and stuck input after the first retry. `enter` is synchronous, yet the only ways to reach a beat's start state are animated Promises (`player.mount` 1.2 s, `caravan.kneelAll`, `scatterTo`, `npc.ride`). `npcs.spawn(id…)` / `wolves.spawnPack()` do not say what happens when the id/pack already exists (continuous play vs cold start) → duplicate actors, or `get() || spawn()` boilerplate in every beat.

**Proposed change.** Beat scope (binding). Released by the director when a beat ends or aborts, BEFORE the next `enter`: interact entries, firasa clues, tracks, objectives.set and objectives.mark (unless { scope: 'level' }, e.g. the سهيل mark), steady / stars requests, everything owned by d.*, HUD prompts, weather.scheduleGusts(false), every G.input.lock tag, player.limit tags not starting with 'sys:', player.setScripted(false), player.setLeash(null), cam.skyMode(false) + cam.release({ duration: 0 }), firasa.setAllowed(true), decals.setLife(null). Systems implement it as an optional lifecycle `onBeatEnd()` (add to §1 Module shape). Level-scoped (survive beats, cleared by level.unload): npcs, camels, caravan, wolves, props/fires, sky/weather levels, player.equip, survival values.
Idempotent spawns: npcs.spawn / camels.spawn / wolves.spawnPack with an existing id (or pack) re-place and return the existing actor(s); `enter` always calls spawn.
Instant variants for `enter` (synchronous, no animation): player.mount(camel, { instant: true }), player.dismount({ instant: true }), camel.kneel / rise({ instant: true }), caravan.form({ …, instant: true }), caravan.kneelAll / riseAll / scatterTo(…, { instant: true }), npc.ride(camel, { instant=true }), npc.unride({ instant=false }) → Promise. sky.setPreset / weather.storm | setDust | rain with duration 0 apply in the same tick.

---

## [high] ARCHITECTURE §5 player.js / humanoid.js, §4 props.js (hand-held items: brand, rifle, staff)

**Problem.** Four beats depend on a hand-held object and none is expressible: take a brand from the fire, carry and swing it (c3_wolves); carry a brand up the ridge (c5_signal); leave the rifle on the saddle (c5_scout); the Sheikh hands over the staff (c5_staff). `props.spawn` always grounds the object and adds a collider; `props.fire(x, z)` is ground-anchored, so a torch has no flame or light; player.js owns the hero's animation but has no item state; humanoid has no upper-body layer, so `torch` / `swing` / `drink` / `talk` / `aim` freeze the legs while walking or riding. The clip plan in docs/STATE.md gives Dhari no `lie`, so by the contract's fallback (`lie → idle with a lowered root`) knockdown and thirst collapse show a standing man sunk into the sand.

**Proposed change.** props.make(id: 'torch'|'rifle'|'staff'|'waterskin'|'bucket') → Object3D    // unplaced, no collider; GLB or procedural stand-in; attach with actor.socket(name).add(obj)
props.flame(parent: Object3D, { size=0.35 }) → { setLit(b), lit, light }   // flame + embers that follow `parent`; counts in the 2-light budget
player.equip(item: 'torch'|'rifle'|'staff'|null, { lit=true }) ; player.item   // props.make(item) on socket 'handR' ('back' for the rifle); level-scoped, re-applied by `enter`
actor.overlay(clip | null, { mask: 'upper'|'armR', fade=0.2, once=false }) → Promise   // humanoid: the clip drives every bone except Hips and *UpLeg / *Leg / *Foot / *ToeBase ('armR': RightShoulder…RightHand only); legs keep locomotion or sit. Used for torch, swing, drink, steady, talk, aim.
actor.fall({ down=0.35 }) → { rise(up=0.6) → Promise }   // procedural knockdown / collapse (root pitched to the ground) used when the model has no `lie`; player.knockdown and player.collapse use it.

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

## [high] §3 quality.js / §1 Quality tiers ('Mobile default is medium') / DESIGN §9 'DPR ≤ 2 with dynamic resolution (0.6–1.0)'

**Problem.** The dynamic-resolution contract is one line, and the kernel behind it (/home/user/haybat-alsahra-1899/game/src/core/quality.js) misbehaves on the target devices: (a) scale is raised only when the frame-time EMA is < 13.5 ms; under 60 Hz vsync the EMA cannot drop below 16.7 ms, so resolution is a one-way ratchet — any slow spell (background chapter streaming, a shader compile) leaves the game at 0.6 for the rest of the session; (b) iOS Low Power Mode and battery savers cap rAF at 30 fps → EMA 33 ms > 22 ms → pinned at 0.6 with an idle GPU; (c) auto tier is 'low' when hardwareConcurrency ≤ 4: WebKit clamps that value on iOS and exposes no deviceMemory, so every iPhone/iPad gets low (DPR cap 1.25 on a 3× screen, 0.75 after the ratchet), contradicting 'Mobile default is medium'; (d) there is only a DPR cap, no pixel cap: tablets and Retina laptops push 2.7–7.7 MP through the sand shader; (e) a scale step emits nothing, so every gl_PointSize-based sprite (stars, rain, embers) changes apparent size at each step.

**Proposed change.** Replace the quality.js contract with:
G.quality.tier ; G.quality.scale (one of 0.6 0.7 0.8 0.9 1) ; G.quality.pixelRatio ; G.quality.set(tier | 'auto') ; G.quality.hold(tag) / release(tag)
pixelRatio = min(devicePixelRatio, CAP[tier], sqrt(MAXPX[tier] / (cssW × cssH))) × scale     CAP {low 1.25, medium 1.75, high 2}   MAXPX {low 0.9e6, medium 1.6e6, high 3.2e6}
'Auto tier: iOS/iPadOS → medium; Android → low if deviceMemory ≤ 3 else medium; desktop → high. hardwareConcurrency is never used.
refresh = smallest 1 s median rAF interval seen since boot, snapped to 1/30, 1/60, 1/90 or 1/120 s; target = max(refresh, 1/60 s).
Step down 0.1 when the median interval > 1.3 × target for 2 s. Step up 0.1 when ≥ 97 % of frames are ≤ 1.15 × target for 5 s and the last change is ≥ 10 s old; a step up followed by a step down within 3 s locks that level for 60 s.
Frames > 100 ms are ignored. DRS is held in modes boot/title, during level.load and assets.loadGroup, for 2 s after level:loaded, and in ?test=1.
Only quality.js calls renderer.setPixelRatio / setSize. Context attributes (antialias etc.) are fixed at boot; a tier change never recreates the renderer.
Emits quality:scale {scale, pixelRatio, width, height}. The kernel keeps sky.uniforms.uViewport = (bufferW, bufferH, pixelRatio, bufferH / (2·tan(fovY/2))) current on resize, DRS step and fov change; every gl_PointSize is derived from it (world-sized: size_m × uViewport.w / depth; screen-sized: css_px × uViewport.z).'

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

## [high] §5 quadruped.js — runtime procedural skinning of the camel / wolf

**Problem.** 'Build the skeleton + skin weights procedurally at load … convert to a SkinnedMesh' leaves the space, cost and failure mode undefined. The shipped camel/wolf GLBs are KHR_mesh_quantization meshes (POSITION and NORMAL are Int16 normalised; the mesh node carries scale 0.5 as de-quantisation) and G.assets.instance() adds scale/offset/yaw groups on top: a 'bbox-fraction' rig built from attributes.position.array or in the wrong node space gives a collapsed or tens-of-thousands-times mis-scaled mesh. Building per actor repeats the weight solve and duplicates 8k-vertex geometry for each of ~10 camels. In r170 a Uint32Array attribute is bound with vertexAttribIPointer while the skinning shader declares 'attribute vec4 skinIndex' → garbage indices. 'Fallback if skinning fails' has no criterion (a bad rig does not throw), and no bounding volume is defined for the new SkinnedMesh.

**Proposed change.** Replace the first paragraph of quadruped.js with: 'Rig build — once per modelId, cached at module level, inside level.load (≤ 30 ms per model): take the template mesh from G.assets.model(id).scene; create a new BufferGeometry whose position/normal are Float32 with the whole chain baked in (de-normalised via getX/getY/getZ, the mesh matrixWorld, then manifest scale → offset → yaw), i.e. metres, feet on y = 0, facing +Z; uv and index are shared with the template. Bones (≤ 24) are placed from spec as fractions of meta.size in that same frame; call updateMatrixWorld(true) on the bone root before new THREE.Skeleton(bones). skinIndex = Uint16BufferAttribute(n × 4), skinWeight = Float32BufferAttribute(n × 4) with at most 2 non-zero weights summing to 1 (never Uint32/Int32 arrays). Each actor = new SkinnedMesh(sharedGeometry, sharedMaterial) + its own bone tree + new Skeleton, identity local transform under actor.root, so actor.saddle and actor.head have world scale 1; boundingSphere per the Bounds rule; dispose() calls skeleton.dispose() only. The rigid fallback is chosen at build time when meta.spec or the model is missing or validation fails (any leg bone owns < 1.5 % or > 20 % of the vertices, or > 2 % of the vertices lie farther than 0.25 × height from their nearest bone segment).'

---

## [medium] ARCHITECTURE §2 G.state.mode / §6 director / §3 input.js (mode behaviour, cinematic skip, UI navigation)

**Problem.** `mode` has seven values but no writer and no behaviour table. Undefined: whether thirst drains (and the player can collapse) during a dialogue or cinematic; whether hint clocks, gust scheduling and wolves run during `d.talk`; who locks input for dialogue. 'skip' is said to skip `cam.cine`, but the beats' cinematics are sequences (c1_intro: card + glide + VO; c3_suhail time-lapse; c5_signal: fire from afar + time-lapse + caravan descent): skipping one camera move leaves VO lines, `d.wait`s, sky transitions and walking actors running over gameplay, and the same action also has to advance dialogue lines. With input locked and no UI actions, the three Choose beats cannot be answered on a gamepad.

**Proposed change.** Mode (binding): only the director writes G.state.mode (emits state:mode). play: everything runs. dialogue (d.talk / d.choice) and cine (d.scene): G.input.lock('director'), player frozen, survival drain off and no collapse, objective / hint clocks frozen, gust scheduling and wolf decision timers frozen; animation, sky and weather visuals keep running. paused: G.time.scale = 0.
G.input.ui { x, y, ok, back }    // edge-triggered UI navigation (arrows / Enter / Esc, d-pad / A / B); readable while locked, together with 'pause' and 'skip'. ui.dialogue and ui.menus navigate with it; `ok` (or a tap) advances a dialogue line.
d.scene(async (d) => { … }, { skippable=true }) → Promise   // mode 'cine', child scope. 'skip' (touch: a skip button shown during scenes) sets d.skipping: every awaitable of the scope completes at once IN ITS END STATE (d.wait / talk / bark / card / fade resolve, cam.cine cuts to its last shot, goTo / moveTo / followPath teleport to their target, playOnce jumps to its last frame, sky / weather / stars transitions snap) and the function then runs to its end. Scene code must be correct with zero-length waits. cam.cine no longer handles 'skip'; outside a scene 'skip' ends the current d.talk block.

---

## [medium] ARCHITECTURE §6 director flags / §8 ui.menus / §10 test API (branch flags → ending, chapter advance)

**Problem.** The ending varies with `ration`, `gaveWater`, `haybah`, and c5_end shows 'summary of choices, credits, play again / chapters', but `ui.menus` has no callable API at all, and nothing says what happens when a chapter's last beat returns (who loads chapter N+1, marks `done`, sets mode 'end'). Flags have no defaults: a cold start (`__hs.chapter(5, 'c5_verdict')`, chapter select on a partial save) reads `undefined`, so `flags.ration === 'self'`-style checks silently take a third path. `G.state.flags`, `G.save.data.flags` and `d.flags` are three names with no stated relation. The test API can neither pick a dialogue option nor seed flags, so the bot cannot reach both branches of c5_verdict.

**Proposed change.** // director.js
export const FLAG_DEFAULTS = { ration: 'self', gaveWater: false, leftRifle: false, haybah: 0 };
// d.flags === G.state.flags (always fully populated); d.flag(name, v) throws in dev on an unknown name; persistence only through the checkpoint snapshot.
// When the last beat's run returns: emit chapter:end, save.data.done[n] = true, commit; n < 5 → ui.loading until G.assets.groupLoaded('ch' + (n + 1)), level.unload(), startChapter(n + 1); n === 5 → mode 'end'.
d.ending() → Promise<'again'|'chapters'>     // c5_end: ui.menus.ending({ flags, stats }); 'again' → G.save.reset() + startChapter(1); 'chapters' → chapter select
// ui.menus
ui.menus.title() ; ui.menus.pause(on) ; ui.menus.chapters() → Promise<n> ; ui.menus.ending({ flags, stats }) → Promise<'again'|'chapters'>
// test API
__hs.chapter(n, beatId, { flags? }) ; __hs.choose(index) ; bot.run(chapterIndex, { flags?, choices?: { [promptKey]: value } })   // in test mode d.choice takes the bot's choice, else index 0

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

## [low] §1 Conventions — missing GLSL portability rules for the custom shaders (terrain sparkle/ripples/speckle, sky twinkle, weather, decals)

**Problem.** Six authors will write GLSL that is only ever run on desktop Chrome and headless SwiftShader. Typical mobile breakages for exactly the effects listed: fract(sin(dot(p, k)) * 43758.5453) hashes band, stripe or freeze on Mali/Adreno/Apple because sin() precision and range reduction differ for large arguments (world coordinates × sparkle frequency); a pasted 'precision mediump float' is 16-bit on Mali/PowerVR and cannot hold world coordinates of ±512 m (step ≈ 0.5 m) → swimming ripples and blocky fog; RawShaderMaterial silently loses three's precision header, output transform and fog chunks.

**Proposed change.** Add §1 'GLSL rules (binding)': 'ShaderMaterial only — three injects precision highp for float, int and samplers; never write a precision statement. Hashes are integer-based (uint PCG / xxhash on ivec coordinates or floatBitsToUint) or come from one shared 64² noise texture — no sin-hash. Fragment-shader world-space detail (ripples, sparkle, speckle) uses camera-relative xz plus a lattice-snapped offset. Loops have constant bounds. fwidth is used only for ripple fade, never on values that jump. Each custom shader is checked on one real iPhone and one Mali Android device before it is merged.'

---

## [low] §2 'exactly one renderer.render per tick' + §10 ?test=1 step() / bot.run()

**Problem.** The kernel's loop.tick always renders, and step(n, dt) calls it n times. The autoplay bot runs tens of thousands of ticks per playthrough in headless Chromium on software GL (the sandbox has 1 CPU), where a frame with the VTF terrain and skinned characters costs tens to hundreds of milliseconds: a full run takes tens of minutes to hours, so the bot — the only end-to-end check 15 parallel engineers have — will not be run.

**Proposed change.** §3 loop.js: G.loop.tick(dt, { render = true }). §10: 'step(n = 1, dt = 1/60, { render = 'last' }) renders only the final tick ('all' | 'last' | 'none'); bot.run() steps with 'none' and renders one frame per second of sim time for snapshot() and budget sampling. preRender runs on every tick regardless, so logic that depends on G.view is identical with and without rendering. The test canvas is fixed at 480 × 270, pixelRatio 1, DRS held.'

---

