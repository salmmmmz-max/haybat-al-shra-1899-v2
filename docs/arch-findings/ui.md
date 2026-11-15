# Reviewer findings touching `ui` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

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

