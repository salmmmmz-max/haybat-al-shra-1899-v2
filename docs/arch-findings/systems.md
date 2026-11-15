# Reviewer findings touching `systems` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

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

## [high] ARCHITECTURE §8 ui.touch (hold buttons vs look on touch)

**Problem.** On touch, look is 'drag on the rest of the screen' and the hold buttons are separate targets, so the thumb that holds a button cannot look, while the other thumb sits on the stick at the far side. But الفراسة needs hold + aim: `stars.find` ('hold the view centre on it with الفراسة active', 6° for 1.2 s) and clue `onSeen` ('looked at < 12° for 0.4 s'); and الثبات needs hold + 'keep facing the target'. With the default hold setting c3_polaris and c3_suhail are effectively not completable on the primary platform, c1_trail's clue nodes only by walking straight at them, and a stare breaks as soon as the target shifts.

**Proposed change.** ui.touch: a pointer that goes down on a hold button (firasa, context) is captured by that button AND keeps feeding input.feed({ look }) with its movement while held (hold-and-drag). The first 12 px are a dead zone; sensitivity 0.6× in this mode. Other pointers in the look zone still work.
Default settings.firasaToggle = true when G.input.device === 'touch' (hold stays selectable in settings).
stars.js / firasa.js / steady.js read only cam (cam.aimError), never the touch layer.

---

## [high] ARCHITECTURE §6 objectives.js + hints (DESIGN §8 escalation, tutorial prompts)

**Problem.** §8: every objective escalates after 45 s / 90 s of 'no progress' (Sheikh's line → compass mark). `objectives.set(key, { at, hints })` defines neither progress (meaningless for 'hold the eye', 'find the star', 'hold the wave', trails) nor whether the clock runs during dialogue, nor (critically) whether `at` is drawn on the compass immediately. If the objectives/HUD engineers show `at` from the start, the الفراسة exams (c1_trail, c2_storm, c4_search 'find the well alone') are solved by the compass; if chapter authors omit `at` to hide the goal, stage 2 has nothing to point at. There are no vars for counters (c5_scout 'six riflemen'), no persistent 'shown until performed' tutorial prompt (c1_wake, c1_ride; toasts auto-hide), and the bot cannot read the current goal.

**Proposed change.** objectives.set(key, {
  vars?,                                    // G.t(key, vars), e.g. { n: 3, of: 6 }
  at?: Object3D | {x,z} | null, bearingFn?, // where the goal is (bearingFn for stars). NOT displayed by itself.
  mark='hint',                              // 'always' (plain go-to beats: c1_wake, c1_ride, c2_march) | 'hint' (compass mark only at stage 2) | 'never'
  hints?: [lineKey45, lineKey90],           // stage 1 → 'hint:show' { key, stage: 1 } ; stage 2 → 'hint:show' { key, stage: 2 } + compass mark (icon 'goal') at at / bearingFn
  progress?: () => number })                // higher = closer; default −distance(player, at); neither given → only poke() counts
objectives.poke()                           // 'progress happened' (clue seen, wave held, right star)
objectives.update(vars) ; objectives.current → { key, at, stage } | null     // HUD and test bot
Clock: counts sim time only in mode 'play'; resets when progress() beats its best by ≥ 3 (m) or on poke(); a shown stage-2 mark stays until objectives.done().
d.prompt(key, { until: fn }) → Promise     // persistent HUD prompt: text = G.t(key + '.' + G.input.device), falling back to key; hidden when until() is true; emits 'prompt:show' { key } / 'prompt:hide'

---

## [high] ARCHITECTURE §7 Chapters (beat scope teardown, cold start in a synchronous enter)

**Problem.** §7 requires every beat to start cold and `enter` to 're-add interactables', and §8 retries restart beats, but nothing says who removes what the previous beat or attempt registered. With only try/finally in chapter code, an aborted beat leaks interactables, clues, tracks, compass marks, `G.input.lock` tags, `cam.skyMode`, `player.setScripted`, `weather.scheduleGusts`, the HUD ripple and open steady/stars requests: duplicates and stuck input after the first retry. `enter` is synchronous, yet the only ways to reach a beat's start state are animated Promises (`player.mount` 1.2 s, `caravan.kneelAll`, `scatterTo`, `npc.ride`). `npcs.spawn(id…)` / `wolves.spawnPack()` do not say what happens when the id/pack already exists (continuous play vs cold start) → duplicate actors, or `get() || spawn()` boilerplate in every beat.

**Proposed change.** Beat scope (binding). Released by the director when a beat ends or aborts, BEFORE the next `enter`: interact entries, firasa clues, tracks, objectives.set and objectives.mark (unless { scope: 'level' }, e.g. the سهيل mark), steady / stars requests, everything owned by d.*, HUD prompts, weather.scheduleGusts(false), every G.input.lock tag, player.limit tags not starting with 'sys:', player.setScripted(false), player.setLeash(null), cam.skyMode(false) + cam.release({ duration: 0 }), firasa.setAllowed(true), decals.setLife(null). Systems implement it as an optional lifecycle `onBeatEnd()` (add to §1 Module shape). Level-scoped (survive beats, cleared by level.unload): npcs, camels, caravan, wolves, props/fires, sky/weather levels, player.equip, survival values.
Idempotent spawns: npcs.spawn / camels.spawn / wolves.spawnPack with an existing id (or pack) re-place and return the existing actor(s); `enter` always calls spawn.
Instant variants for `enter` (synchronous, no animation): player.mount(camel, { instant: true }), player.dismount({ instant: true }), camel.kneel / rise({ instant: true }), caravan.form({ …, instant: true }), caravan.kneelAll / riseAll / scatterTo(…, { instant: true }), npc.ride(camel, { instant=true }), npc.unride({ instant=false }) → Promise. sky.setPreset / weather.storm | setDust | rain with duration 0 apply in the same tick.

---

## [high] ARCHITECTURE §5 wolves.js (lunge rule, swing window, per-wave retry)

**Problem.** `wolves.siege(target, { waves }) → 'held'|'lost'` hides every rule that player.js, the HUD, the chapter and the bot depend on: which wolf lunges and when; what the '0.6 s window' is measured from; what makes a swing count (facing? distance? 'stand between them and الحوار'); how many bites lose. `player:swing` has no payload. §8 says 'wolves take الحوار → retry the wave', but siege reports only the whole 3-wave result, so a loss replays ~90 s. 'الفراسة brightens the one about to lunge' needs the lunger chosen before its telegraph.

**Proposed change.** wolves.siege(target, { waves=3, fromWave=0, lunges=[3,4,5], bitesToLose=2 }) → Promise<{ result: 'held'|'lost', wave }>
wolves.next → wolf | null      // chosen lunger, set ≥ 2.5 s before its telegraph; its eye glint scales with firasa.amount
wolves.threat (bool)           // true while a siege runs (context button = swing)
Rules (binding; all randomness from G.rng): the pack circles 12–16 m from `target`. Every G.rng.range(4, 7) s one wolf (never the previous one) becomes wolves.next, charges to 4.5 m from the target, emits 'wolf:telegraph' { wolf, x, z, in: 0.6 } (crouch + snarl) and 0.6 s later 'wolf:lunge' { wolf, x, z }. The lunge is repelled iff a 'player:swing' { x, z, yaw } arrives in [telegraph, lunge + 0.15 s] while the player is on the wolf's side of the target (dot(player − target, wolf − target) > 0) and ≤ 2.5 m from the segment wolf→target. No facing test. Repelled → 'wolf:repelled' { wolf }, else 'wolf:bite' { wolf }. `bitesToLose` bites in one wave (DESIGN gives no number) → resolves { result: 'lost', wave }; the chapter fades and calls siege(target, { fromWave: wave }) (§8 'retry the wave').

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

## [medium] ARCHITECTURE §4 props.js / §6 firasa.addClue (c4_search signs: sandgrouse, cairns)

**Problem.** c4_search's exam is 'اتبع القطا': sandgrouse flights whose line الفراسة shows, and cairns that 'each point to the next'. Nobody owns birds: `props.scatter` kinds are ground clutter, weather is dust/rain, only `sfx_qata` exists. A clue is a point (`at`, whose type is not even stated, radius 45 m, looked-at test), so a flight line 20 m overhead or a direction cannot be a clue. `props.cairn(x, z, { h })` has no orientation, so it cannot point.

**Proposed change.** props.flock({ from: {x,z}, to: {x,z}, count=16, height=24, speed=15, every=[14, 22] }) → { dir /* unit {x,z} */, remove() }
//   ONE InstancedMesh of flapping two-triangle birds. Every G.rng.range(every) s a pass crosses within 60 m of the player along from→to, plays 'sfx_qata' positionally and emits 'flock:pass' { x, z, dirX, dirZ } (add to §6 Events). While firasa.amount > 0 a gold streak along the flight line remains for 8 s after each pass.
props.cairn(x, z, { h=1.2, pointTo?: {x,z} })      // top slab laid toward pointTo; under الفراسة a short gold arrow on the ground
firasa.addClue({ id, at: Object3D | {x, z, y?}, to?: {x,z}, type: 'track'|'sign'|'creature'|'star'|'line', radius=45, onSeen? })   // 'line': glow drawn from `at` toward `to`; onSeen tests the nearest point of the segment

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

