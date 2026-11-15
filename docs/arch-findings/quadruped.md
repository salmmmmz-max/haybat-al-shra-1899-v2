# Reviewer findings touching `quadruped` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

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

## [high] ARCHITECTURE §6 interact.js / §8 ui.touch / §5 player (context button arbitration, swing emitter)

**Problem.** One button ('interact') carries use (tap), الثبات (hold) and swing torch (tap), but each consumer reads it on its own: interact.js fires `onUse` on press, steady reads held, and `player:swing` (which `wolves.siege` is 'resolved by') has no emitter anywhere. Nothing arbitrates: in c1_calm the mount entry on الوضحا and the steady hold on the same camel react to the same press; in c3_wolves a swing tap beside the fire re-triggers 'take a brand'. The touch button label has unsynchronised sources (`interact:focus`, `steady:start`, nothing for swing). DESIGN's 3.5 m mounted radius cannot be expressed with one `radius` per entry, and whether the player can dismount by himself is unspecified (player.js, interact.js and the touch UI will each assume differently).

**Proposed change.** interact.js is the ONLY reader of the 'interact' action. Each tick it resolves one verb, by priority:
 1 steady: a steady request is open → interact.holding = held state; label = request.labelKey
 2 swing: player.item === 'torch' && wolves.threat → a press calls player.swing()
 3 use: interact.current = nearest enabled entry in range (on foot `radius`; mounted: only mountedOk entries, range = max(radius, 3.5)) → a press calls onUse
 4 none: button dimmed. There is no player-initiated dismount; chapters call player.dismount().
interact.verb → { kind: 'steady'|'swing'|'use'|null, labelKey } ; emits 'interact:verb' { kind, labelKey } on change   // the touch button, key hint and bot read only this
interact.holding (bool)       // steady.js reads this, never G.input.held('interact')
player.swing() → Promise      // 'swing' on the upper body; emits 'player:swing' { x, z, yaw } once, 0.15 s after the press; 0.9 s recovery (mashing must not cover every window)

---

## [high] ARCHITECTURE §5 wolves.js (lunge rule, swing window, per-wave retry)

**Problem.** `wolves.siege(target, { waves }) → 'held'|'lost'` hides every rule that player.js, the HUD, the chapter and the bot depend on: which wolf lunges and when; what the '0.6 s window' is measured from; what makes a swing count (facing? distance? 'stand between them and الحوار'); how many bites lose. `player:swing` has no payload. §8 says 'wolves take الحوار → retry the wave', but siege reports only the whole 3-wave result, so a loss replays ~90 s. 'الفراسة brightens the one about to lunge' needs the lunger chosen before its telegraph.

**Proposed change.** wolves.siege(target, { waves=3, fromWave=0, lunges=[3,4,5], bitesToLose=2 }) → Promise<{ result: 'held'|'lost', wave }>
wolves.next → wolf | null      // chosen lunger, set ≥ 2.5 s before its telegraph; its eye glint scales with firasa.amount
wolves.threat (bool)           // true while a siege runs (context button = swing)
Rules (binding; all randomness from G.rng): the pack circles 12–16 m from `target`. Every G.rng.range(4, 7) s one wolf (never the previous one) becomes wolves.next, charges to 4.5 m from the target, emits 'wolf:telegraph' { wolf, x, z, in: 0.6 } (crouch + snarl) and 0.6 s later 'wolf:lunge' { wolf, x, z }. The lunge is repelled iff a 'player:swing' { x, z, yaw } arrives in [telegraph, lunge + 0.15 s] while the player is on the wolf's side of the target (dot(player − target, wolf − target) > 0) and ≤ 2.5 m from the segment wolf→target. No facing test. Repelled → 'wolf:repelled' { wolf }, else 'wolf:bite' { wolf }. `bitesToLose` bites in one wave (DESIGN gives no number) → resolves { result: 'lost', wave }; the chapter fades and calls siege(target, { fromWave: wave }) (§8 'retry the wave').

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

## [medium] ARCHITECTURE §5 player.js (speed limits, gait, mounted steering, soft boundary)

**Problem.** `player.speedLimit` and `player.canRun` are single values with several writers: الفراسة (×0.6, no run; and it is unspecified whether firasa.js writes them or player.js reads firasa), the caravan cap, c5_walk 'no running', the ration penalty, forced walk below stamina 10. The first writer to restore `null` / `true` clobbers the others (releasing الفراسة in c2_march removes the caravan cap). survival must know run / walk / ride to pick a drain rate but only `player.speed` exists. 'Stick steers the camel' does not say tank or camera-relative, so player.js and the bot will disagree. §8 'leaving the playable radius → turn-back prompt (Sheikh's call + heat haze)' has no event for HUD / audio / weather, and a beat cannot tighten the 420 m radius (a 12 m-visibility storm on an 840 m playfield; c3's siege).

**Proposed change.** player.limit(tag, { speed?: m/s, speedMul?, run?: false, maxStamina? }) → { remove() }   // stackable: min of speeds, product of muls, AND of run, min of maxStamina. speedLimit / canRun / maxStamina become read-only results.
//   firasa.js holds player.limit('sys:firasa', { speedMul: 0.6, run: false }) while active (applies to the ridden camel too); ration penalty = player.limit('ration', { maxStamina: 80 }).
player.gait → 'idle'|'walk'|'run'|'ride'|'trot'     // read by survival (shade = survival.setDrain(false) by the chapter)
Mounted steering is camera-relative like on foot: the camel turns toward the stick's world direction at ≤ 75°/s and walks / trots once within 60° of it; no reversing.
player.setLeash({ x, z, r } | null)                 // beat-scoped override of L.bounds (c2_storm: r 170 around camp; c3: r 45 around the fire)
'player:boundary' { amount /* 0..1 into the 15 m soft band */, backYaw }   // emitted on entering the band and with amount 0 on leaving: HUD shows 'sys.turnBack' + ripple, the director barks the Sheikh's call once per entry, weather adds haze ∝ amount.

---

## [medium] ARCHITECTURE §2 G.state.mode / §6 director / §3 input.js (mode behaviour, cinematic skip, UI navigation)

**Problem.** `mode` has seven values but no writer and no behaviour table. Undefined: whether thirst drains (and the player can collapse) during a dialogue or cinematic; whether hint clocks, gust scheduling and wolves run during `d.talk`; who locks input for dialogue. 'skip' is said to skip `cam.cine`, but the beats' cinematics are sequences (c1_intro: card + glide + VO; c3_suhail time-lapse; c5_signal: fire from afar + time-lapse + caravan descent): skipping one camera move leaves VO lines, `d.wait`s, sky transitions and walking actors running over gameplay, and the same action also has to advance dialogue lines. With input locked and no UI actions, the three Choose beats cannot be answered on a gamepad.

**Proposed change.** Mode (binding): only the director writes G.state.mode (emits state:mode). play: everything runs. dialogue (d.talk / d.choice) and cine (d.scene): G.input.lock('director'), player frozen, survival drain off and no collapse, objective / hint clocks frozen, gust scheduling and wolf decision timers frozen; animation, sky and weather visuals keep running. paused: G.time.scale = 0.
G.input.ui { x, y, ok, back }    // edge-triggered UI navigation (arrows / Enter / Esc, d-pad / A / B); readable while locked, together with 'pause' and 'skip'. ui.dialogue and ui.menus navigate with it; `ok` (or a tap) advances a dialogue line.
d.scene(async (d) => { … }, { skippable=true }) → Promise   // mode 'cine', child scope. 'skip' (touch: a skip button shown during scenes) sets d.skipping: every awaitable of the scope completes at once IN ITS END STATE (d.wait / talk / bark / card / fade resolve, cam.cine cuts to its last shot, goTo / moveTo / followPath teleport to their target, playOnce jumps to its last frame, sky / weather / stars transitions snap) and the function then runs to its end. Scene code must be correct with zero-length waits. cam.cine no longer handles 'skip'; outside a scene 'skip' ends the current d.talk block.

---

## [medium] ARCHITECTURE §5 npc.js / quadruped.js vs §11 budget (background cast per beat)

**Problem.** 'Skinned meshes ≤ 12' is hard, but with the only spawn APIs available the beats' casts exceed it: c2_march = player + الوضحا + 8 string camels + الحوار + ≥ 4 named walkers = 15+ (every quadruped becomes a SkinnedMesh); ch5 = Dhari, Mani, Misfer, Moudi, Fuhaid, Jaber, Hadhal + six riflemen = 13 humanoids before any camel (Dhari and Mani are ~20k triangles each against a 250k budget); c3 = 6 wolves + calf + 4–5 people. There is no cheap representation for background people or animals, so each chapter author will either break the budget or cut DESIGN's cast ad hoc.

**Proposed change.** npcs.crowd(modelId, [{ x, z, yaw, tint?, clip='idle', t=0 }]) → { setVisible(b), at(i) → {x, z, y}, remove() }
//   each distinct (clip, t) pose is baked once into static geometry (SkinnedMesh.applyBoneTransform per vertex) and drawn as ONE InstancedMesh; 0 skinned meshes. For the six riflemen, camp folk, seated people. at(i) is a valid firasa clue / interact target.
createQuadruped(G, modelId, { rig: 'skinned' | 'rigid' })   // 'rigid' = the documented whole-mesh bob / pitch fallback, not a SkinnedMesh
Rules (binding): caravan string camels are 'rigid' except the lead and the two nearest the camera; kneeling camels of a halted caravan swap to the static 'camelsit' prop; wolves are 'rigid' + eye glints except wolves.next and the alpha. Each chapter file lists its cast per beat with its representation; the dev overlay shows the skinned count in red above 12 and bot.run fails the beat on it.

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

