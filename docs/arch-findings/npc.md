# Reviewer findings touching `npc` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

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

## [high] ARCHITECTURE §5 player.js / humanoid.js, §4 props.js (hand-held items: brand, rifle, staff)

**Problem.** Four beats depend on a hand-held object and none is expressible: take a brand from the fire, carry and swing it (c3_wolves); carry a brand up the ridge (c5_signal); leave the rifle on the saddle (c5_scout); the Sheikh hands over the staff (c5_staff). `props.spawn` always grounds the object and adds a collider; `props.fire(x, z)` is ground-anchored, so a torch has no flame or light; player.js owns the hero's animation but has no item state; humanoid has no upper-body layer, so `torch` / `swing` / `drink` / `talk` / `aim` freeze the legs while walking or riding. The clip plan in docs/STATE.md gives Dhari no `lie`, so by the contract's fallback (`lie → idle with a lowered root`) knockdown and thirst collapse show a standing man sunk into the sand.

**Proposed change.** props.make(id: 'torch'|'rifle'|'staff'|'waterskin'|'bucket') → Object3D    // unplaced, no collider; GLB or procedural stand-in; attach with actor.socket(name).add(obj)
props.flame(parent: Object3D, { size=0.35 }) → { setLit(b), lit, light }   // flame + embers that follow `parent`; counts in the 2-light budget
player.equip(item: 'torch'|'rifle'|'staff'|null, { lit=true }) ; player.item   // props.make(item) on socket 'handR' ('back' for the rifle); level-scoped, re-applied by `enter`
actor.overlay(clip | null, { mask: 'upper'|'armR', fade=0.2, once=false }) → Promise   // humanoid: the clip drives every bone except Hips and *UpLeg / *Leg / *Foot / *ToeBase ('armR': RightShoulder…RightHand only); legs keep locomotion or sit. Used for torch, swing, drink, steady, talk, aim.
actor.fall({ down=0.35 }) → { rise(up=0.6) → Promise }   // procedural knockdown / collapse (root pitched to the ground) used when the model has no `lie`; player.knockdown and player.collapse use it.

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

