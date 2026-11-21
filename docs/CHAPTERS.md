# Chapter author guide — «هيبة الصحراء ١٨٩٩»

You write ONE file: `game/src/chapters/chN.js` (it replaces a placeholder). You are the director of that chapter: staging, pacing, camera, dialogue, the teaching of each verb. The modules (terrain, sky, weather, props, decals, camels, wolves, systems, UI, audio) are real; `actors/player.js`, `camera.js`, `npc.js`, `humanoid.js` are being finished by another engineer — call them strictly through the contract (missing methods are auto-filled with no-ops, so your beats still run).

## Read (in this order, nothing else)
1. `docs/LEAN.md` — conventions, kernel, glue.
2. This guide.
3. `docs/DESIGN.md` §4 (frozen numbers), YOUR chapter's section in §5 (its beats; §5 opens with the running order: chapter numbers vs story order), §6 and §8 (flags, echoes, fail-soft).
4. `docs/SCRIPT.md` §1 (conventions, branch map) and, for ch2–ch5, YOUR chapter's screenplay in §3. The cold open, «الوضحا» and «الفزعة» have no screenplay (§3's Ch1 «الأثر» is the chapter «الوضحا» replaced — history). All text is in `game/src/content/story.ar.js` (`STORY.talk`, `STORY.text`, `STORY.cards`) — never write Arabic literals in code; use the keys.
5. `docs/ARCHITECTURE.md` §4–§7 (module APIs, the director `d` API, events, chapter shape); for fights the JSDoc headers of `systems/combat.js`, `actors/raiders.js`, `actors/wolves.js`.
6. `game/src/chapters/levels.js` (places), `kit.js` (helpers), `sandbox.js` (tiny example), `chapters/index.js` (numbers, story order), `game/src/dev/bot.js` (the autoplay bot).

## Shape
```js
import { LEVELS } from './levels.js';
import { at, yawTo, cast, camel, toast, prompt, hud, goal, reach, use, steadyLadder, music, pause } from './kit.js';
export default {
  id: 'ch1', index: 1, assets: 'ch1', level: LEVELS.camp, sky: 'dawn', lst: undefined,     // ch2 / ch3 / raid: LEVELS.jal · ch0 / ch4 / ch5: LEVELS.haya
  survival: { thirst: 100, sips: 0, drain: false },      // ch2 {55, 1, true} · ch4 {36, 1, true} · the others {100, 0, false}
  setup(G, L) { /* once per level load: nothing that a beat depends on — beats stage themselves */ },
  beats: [ { id: 'c1_scream', startBlack: true, enter(G, L, ctx) { … }, async run(G, L, d) { … }, bot(G, bot) { … optional … } }, … ],
};
```
- `index` is the chapter NUMBER, a fixed id (save, `startChapter(n)`, `bot.run(n)`); the story plays `chapters/index.js` `ORDER = [6, 1, 2, 3, 7, 4, 5]` and the cards show the live story number. A chapter marked `stub: true` is skipped everywhere. Optional beat fields: `startBlack` (the beat opens on black — a card first), `state` (an object the acceptance checks read through `director.current.beatDef.state`).
- Beat ids, order and content: DESIGN §5 for your chapter — implement EVERY beat. Numbers there are frozen.
- `enter(G, L, ctx)` runs at every beat start and must be a complete, idempotent, absolute staging of that moment: sky preset / LST / weather / fire lit states, every character and camel placed (use `cast`, `camel`), items equipped, the player mounted if the beat starts mounted, HUD visibility (`hud(G, { eye, water, strip })`), `G.sys.firasa.setAllowed(…)`, music. When `ctx.resumed` is true (chapter start, checkpoint load, retry, test jump) also teleport the player to the beat's start (`G.actors.player.teleport(x, z, yaw)`); when false the player keeps the position the previous beat ended at. Tip: write one `stage(G, L, beatId, resumed)` table-driven function and call it from every `enter`.
- `run(G, L, d)` is the sequence. Never assume an earlier beat's `run` happened in this session — read `d.flags`. Never catch `BeatAbort`; clean up through `d.own(handle)` / `d.onEnd(fn)` / `try…finally`.
- Two terrains are shared (L2: ch2, ch3 and «الفزعة»; L3: the cold open, ch4 and ch5): the level is NOT reloaded between chapters on the same terrain played in sequence, but a chapter can also start cold from chapter select — so stage everything in `enter`.

## Tools you direct with
- Text: `await d.talk('c1_scream.rope')` (blocking block) · `d.bark('c1_scream.bark.1')` (in-play line) · `toast(G, 'c1_trail.toast.fork', 4.2)` · `prompt(G, 'c1_scream.prompt.move')` / `prompt(G, null)` · `await d.card('c1')` · `await d.choice('c2_ration.ask', [{ key: 'c2_ration.choice.self', value: 'self', confirm: true }, …])` → then `d.flag('ration', value)`.
- Goals: `goal(d, 'c1_scream.obj', { at: rope })` (adds the two hints from the key) · `d.objectiveDone()` · `await reach(d, 'c1_trail.obj', point, 4)`. ALWAYS give the objective an `at` (Object3D or `{x, z}`): hints, the horizon mark and the test bot depend on it.
- Verbs: `await use(G, d, { id: 'rope', at: rope, label: 'c1_scream.label.rope', hold: 1.0, radius: 2.6, mountedOk: false })` · `G.sys.firasa.addClue({ id, at, type, onSeen })` · `const tr = G.sys.tracks.add({ id, points, kind, fresh, near, gold })` (`tr.erode({ rate, from, delay })`: the wind eats it from the far end) · `await G.sys.steady.hold({ target, seconds, labelKey, breakOn, stages })` / `steadyLadder(…)` / `steady.brace` / `steady.walk` · `await G.sys.stars.find({ star })` · `await G.actors.player.mount(camel)` / `dismount()` · `G.actors.player.limit(tag, { speed, run })` · `G.sys.survival.set(…)`.
- Fights (combat core): `await d.wrap(G.actors.wolves.duel({ wolf: body, swings: 2, feints: 0.4 }))` (ch1: keep the view on the wolf — `cam.softLock` — the swing auto-aims only within ±60° of it) · `const f = G.sys.combat.start({ id, foes, weapon: 'sword', arena, tutorial })`, `const res = await f.done` (`'defeat'` ⇒ `d.failAndRestart(key)`: the retry gets help by itself) · foes `G.actors.raiders.spawn(id, { model: 'raider' | 'leader', weapon, style, x, z })` · `await G.sys.combat.rifle({ target, tolerance: 4, steady: 1.2 })` → `'hit' | 'miss'` (aimed over his right shoulder, 6 s reload).
- World: `G.world.sky.setPreset(name, { duration })`, `G.world.sky.stars.setLST(h, { duration })`, `G.world.weather.storm(level, { duration })` / `gust(…)` / `setWind`, `L.fires.<id>.setLit(b)`, `G.world.props.cairn / bones / rockOutcrop / deadCamel / signalPile / flock / glow / spawn` (own the handles: `d.own` for beat lifetime, `L.own` for the level).
- Actors: `cast(G, 'mani', 'mani', point, yaw)` → npc (`goTo`, `follow`, `followTrail`, `play('sit')`, `lookAtPlayer(true)`, `ride(camel)`); `camel(G, 'wadha', point, yaw)`; `G.actors.caravan.form(…)`; `G.actors.wolves.spawnPack / wave / duel / alphaEnter / alphaFeint / flee`. Cast ids: `mani misfer moudi fuhaid jaber thamer` (thamer: model `thamer` in the cold open; ch5 still casts model `jaber` with `tint: 0x8a7a70`); camels `wadha` (white, the hero's), `hwar` (the calf: `scale: 0.55`), pack camels with tints `0xc9a877`, `0xb08a5a`, `0x9c7748`.
- Camera: `await d.cine([{ pos, look, dur, fov?, cut? }, …])` then `G.actors.cam.release({ duration: 1 })`; `G.actors.cam.frame(target)` at beat starts; `cam.shake`, `cam.setFov`.
- Sound: `music(G, 'music_march' | 'music_night' | 'music_haya' | 'music_chase' | 'music_coldopen' | 'music_battle')` (only ids in your chapter's asset group — see `assets.sources.json` groups); one-offs `G.audio.sfx('sfx_qata', { at })` (common: sfx_camel sfx_calf sfx_howl sfx_snarl sfx_shot sfx_water sfx_torch sfx_qata sfx_thunder sfx_pulley sfx_drum sfx_gust sfx_rain; per group e.g. sfx_bell sfx_wolf_close sfx_heartbeat sfx_musket sfx_whiz sfx_camels_panic). Most gameplay sounds are automatic from events (combat, wolves, the rifle).
- Waiting: `await d.wait(s)`, `await pause(G, d, s)` (shrinks in tests), `await d.until(fn, { timeout })`, `await d.near(target, r)`, `await d.first({ a: promise, b: promise })`, `d.spawn(async d2 => { … })` for watchers/loops.
- Fail-soft only (DESIGN §8): `d.failAndRestart('c5_walk.fail')` restarts the beat; thirst collapse is handled by the kernel.

## Rules
- Mobile thumbs: never require the eye and the context button at the same moment. Blocking dialogue only when safe, ≤ 6 lines; in-play lines are barks/toasts.
- Everything must still work if a module method is a no-op (guard results you depend on with timeouts, e.g. `await d.first({ done: p, t: d.wait(8) })`).
- With `G.state.fastText` (always true under `?test=1`) holds, dialogue, cards and cinematics resolve by themselves; use `pause()` for dramatic waits so the bot run stays fast.
- A `d.cine` / `d.card` / `d.talk` promise you start and await later (a shot running under a tween) gets a no-op catch first (`const free = p => { if (p && p.catch) p.catch(() => {}); return p; }`, as in ch1.js / ch5.js — awaiting it later still rejects): a restart or quit in between would otherwise reject it unhandled. Beat-level state a step turns on (a rig shown, a flag) is turned off in `d.onEnd` and reset in the beat's `enter`/stage, so an abort never leaks into the next try.
- Every beat must be finishable by the generic bot: it warps next to the objective's `at`, then alternates holding interact (1.8 s) and the eye (1.2 s). If a beat needs anything else (riding along a route, swinging at wolves, a steady walk, looking at a star), give the beat a `bot(G, bot)` function (called every tick; return `true` to replace the default behaviour; `bot.steer(target, mag)` walks the hero; you may teleport the player or feed input with `G.input.feed`).

## Test loop (from `WS/game`)
```
node tools/build.mjs --dev --harness
node tools/shot.cjs "/harness/harness.html?m=play&test=1" .cache/out/x.png --w 960 --h 540 --quiet --until "window.__hs" \
  --print "await __hs.bot.run(N, null, { until: 'end', choices: { c2_ration: 'child' } })" --print "__hs.errors"
```
`bot.run` returns `{ steps, log: ['step:beat', …], beat, flags, errors, timedOut }`; `await __hs.bot.runAll({ choices })` plays the whole story in one session from the cold open (natural hand-overs). A healthy chapter visits every beat in order, `timedOut` is false and `errors` is empty — for every branch of the flags your chapter reads or sets (pass earlier flags by setting `__hs.G.state.flags.x = …` in an `--eval` before the run; choices through `choices`, keyed by the choice id without `.choice.*`). For a screenshot at a moment: `--eval "await __hs.bot.run(N, null, { until: 'c1_trail' })" --eval "await __hs.step(40)"`. Look at 3–6 screenshots of key moments (≤ 8 image views): staging must read well on a phone (characters visible, the goal in frame, nothing buried in a dune).

## Final answer (short)
Beats implemented (ids) · simplifications you made · every module API you needed that was missing or behaved differently (exact names) · branches verified with the bot · open issues.
