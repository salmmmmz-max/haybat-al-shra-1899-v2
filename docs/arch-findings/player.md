# Reviewer findings touching `player` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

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

## [high] ARCHITECTURE §5 player.js / humanoid.js, §4 props.js (hand-held items: brand, rifle, staff)

**Problem.** Four beats depend on a hand-held object and none is expressible: take a brand from the fire, carry and swing it (c3_wolves); carry a brand up the ridge (c5_signal); leave the rifle on the saddle (c5_scout); the Sheikh hands over the staff (c5_staff). `props.spawn` always grounds the object and adds a collider; `props.fire(x, z)` is ground-anchored, so a torch has no flame or light; player.js owns the hero's animation but has no item state; humanoid has no upper-body layer, so `torch` / `swing` / `drink` / `talk` / `aim` freeze the legs while walking or riding. The clip plan in docs/STATE.md gives Dhari no `lie`, so by the contract's fallback (`lie → idle with a lowered root`) knockdown and thirst collapse show a standing man sunk into the sand.

**Proposed change.** props.make(id: 'torch'|'rifle'|'staff'|'waterskin'|'bucket') → Object3D    // unplaced, no collider; GLB or procedural stand-in; attach with actor.socket(name).add(obj)
props.flame(parent: Object3D, { size=0.35 }) → { setLit(b), lit, light }   // flame + embers that follow `parent`; counts in the 2-light budget
player.equip(item: 'torch'|'rifle'|'staff'|null, { lit=true }) ; player.item   // props.make(item) on socket 'handR' ('back' for the rifle); level-scoped, re-applied by `enter`
actor.overlay(clip | null, { mask: 'upper'|'armR', fade=0.2, once=false }) → Promise   // humanoid: the clip drives every bone except Hips and *UpLeg / *Leg / *Foot / *ToeBase ('armR': RightShoulder…RightHand only); legs keep locomotion or sit. Used for torch, swing, drink, steady, talk, aim.
actor.fall({ down=0.35 }) → { rise(up=0.6) → Promise }   // procedural knockdown / collapse (root pitched to the ground) used when the model has no `lie`; player.knockdown and player.collapse use it.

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

## [medium] ARCHITECTURE §4 props.js / §6 firasa.addClue (c4_search signs: sandgrouse, cairns)

**Problem.** c4_search's exam is 'اتبع القطا': sandgrouse flights whose line الفراسة shows, and cairns that 'each point to the next'. Nobody owns birds: `props.scatter` kinds are ground clutter, weather is dust/rain, only `sfx_qata` exists. A clue is a point (`at`, whose type is not even stated, radius 45 m, looked-at test), so a flight line 20 m overhead or a direction cannot be a clue. `props.cairn(x, z, { h })` has no orientation, so it cannot point.

**Proposed change.** props.flock({ from: {x,z}, to: {x,z}, count=16, height=24, speed=15, every=[14, 22] }) → { dir /* unit {x,z} */, remove() }
//   ONE InstancedMesh of flapping two-triangle birds. Every G.rng.range(every) s a pass crosses within 60 m of the player along from→to, plays 'sfx_qata' positionally and emits 'flock:pass' { x, z, dirX, dirZ } (add to §6 Events). While firasa.amount > 0 a gold streak along the flight line remains for 8 s after each pass.
props.cairn(x, z, { h=1.2, pointTo?: {x,z} })      // top slab laid toward pointTo; under الفراسة a short gold arrow on the ground
firasa.addClue({ id, at: Object3D | {x, z, y?}, to?: {x,z}, type: 'track'|'sign'|'creature'|'star'|'line', radius=45, onSeen? })   // 'line': glow drawn from `at` toward `to`; onSeen tests the nearest point of the segment

---

