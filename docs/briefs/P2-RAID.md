# Build brief — phase 2, group `p2_raid`: the chapter «الفزعة» («هيبة الصحراء ١٨٩٩»)

Players said the game is beautiful but **boring — no fighting, no excitement**. You write the new middle chapter where the game
finally fights: at first light after the wolf night, raiders drive off part of the herd — الوضحا among them — and Dhari leads the
فزعة. Pursuit at a gallop, a rifle warning shot, sword melee in a wadi in three waves, a duel with the raid leader who yields by
custom. The lead's design is `docs/EXCITEMENT.md` (§0, §3, §4, §5 are your spec). The combat core (melee, rifle, juice, HUD,
raiders) is already built and merged into your copy — read its API in `src/systems/combat.js`, `src/actors/raiders.js` (JSDoc
headers) and `docs/briefs/P2-COMBAT.md`; you use it, you do not rebuild it (report what is missing; small additive fixes are fine).

Workspace: `/home/user/lw/p2_raid` (run everything from `<ws>/game`), a copy of the main tree at the lead's merge base (in
`<ws>/NOTES.md`). Shared read-only by symlink: `game/node_modules`, `game/.cache/raw`, `app/public/assets` — never write there.

## Read (only these, in order)
1. `docs/LEAN.md`; `docs/CHAPTERS.md` (chapter author guide — binding); `docs/ARCHITECTURE.md` §7 (chapter numbers and story order).
2. `docs/EXCITEMENT.md`, this brief, the combat API (above), `harness/combat.js` (play it once by script to feel the numbers).
3. `docs/DESIGN.md` §1–§3; `docs/SCRIPT.md` Ch3 ending and Ch4 opening (what comes before and after you: the wolf night ends at
   first light at الجال; ch4 starts with the march to أم الحيا, thirst 36, one sip).
4. Code: `src/chapters/raid.js` (stub you replace — chapter number 7, story position 4, level L2 `jal`, asset group `combat`),
   `ch3.js` (how the camp at الجال is staged: fire, the ring of kneeling camels, cast positions — reuse, do not duplicate),
   `kit.js`, `levels.js` (L2), `camels.js`, `caravan.js`, `npc.js`, `src/dev/bot.js`.

`raid.js` is a scaffold stub marked `stub: true` (skipped everywhere: not played, not listed, not numbered — `chapters/index.js`).
Remove `stub: true` when your chapter works: it then plays between ch3 and ch4, is listed, and the title cards renumber themselves
(the card `raid` carries `chapter: 7`; `d.card` shows the live number).

## The chapter (target 7–9 min; beat ids `r_*`)
Story frame: a raiding party (غزو) from a far tribe takes camels at first light. Raiding had rules: camels are the prize, women and
guests are untouched, a man who yields «في وجهك» is spared. Mani is old and half-blind (the game's secret — he must not be shown
fighting); Dhari leads the فزعة with مسفر. Nobody is killed; no blood.
1. `r_alarm` (0:00–0:30) — shouts, camels bellowing (`sfx_camels_panic`), dust in the east, موضي and فهيد at the tent. Mani hands
   Dhari **his sword** — «سيفي ما خان يد صاحبه… لا تخونه» (take it: the context verb, `player.equip('sword')`). Mount (scripted).
2. `r_pursuit` (0:30–2:00) — gallop after the dust cloud (`music_chase`), fresh churned tracks glinting with the eye at speed; a
   raider on a ridge fires a warning shot over Dhari (`sfx_musket` + `sfx_whiz`: a duck/brace prompt via `steady.brace`) — danger
   you feel, never a fail. مسفر rides beside and barks short lines (talk while moving).
3. `r_rifle` (2:00–3:00) — from a ridge above the wadi, مسفر hands over the matchlock: `G.sys.combat.rifle({ target, … })` — the
   target is the rock face above the raiders' camel drivers; a hit scatters them (they run, the herd halts in the wadi). A miss: a
   second try after the 6 s reload (مسفر: «على مهلك… نفَس وبعدين»). Two misses → the drivers flee anyway, more slowly.
4. `r_wadi` (3:00–6:00) — on foot (dismount), sword in hand, the raiders block the gully where the herd is held. **Wave 1**: one raider
   (the tutorial fight, `tutorial: true`), **wave 2**: two, **wave 3**: three with one circling (style `feinter`). Between waves a
   breath: 5–8 s, a line, the herd moving in the background. Knocked-down raiders yield, sit, and stay out. `music_battle`.
5. `r_duel` (6:00–7:30) — the raid leader (عقيد الغزو, model `leader`) steps out; the others back off and watch. One-on-one, faster,
   feints, the charge. When his poise breaks he drops his blade: «أنا في وجهك يا ولد مانع». **Choice** (hold 0.5 s, sets flag `raid`):
   spare him and let him go (`spare`, `haybah` +1) / take his camel as the price of the raid (`ransom`, custom, neutral). No killing.
6. `r_return` (7:30–8:30) — drive the herd back, الوضحا first, her bell; Mani hears the bells before he sees them (his blindness, shown
   gently: he turns toward the sound, not the sight). A short reaction scene (Mani, مسفر, موضي, فهيد). `music_victory` sting. Card.
- Fail-soft only: `fight.done` → `defeat` ⇒ `d.failAndRestart('r_wadi.fail')` (the help level rises by itself). Checkpoints per beat.
- The defeat/retry loop must never trap a weak player: by the third retry of a wave the help level makes it winnable by the
  "masher" bot (prove it).
- Echo later (small, optional, list it): one line in ch5 or ch4 that remembers the فزعة (the spared leader's custom, or the sword).

## Notes from the combat engineer (read before tuning)
- `combat:telegraph.in` always means seconds until the blow lands. A guard can riposte; the leader catches ≈ half of the open blows
  aimed at him while he circles ready. The tutorial fight is `start({ tutorial: true })`. Call `wolves.prepare()` at level setup.
- Difficulty measured in the arena: the "fencer" bot is flawless; a "masher" still beats the leader alone on 5 of 6 seeds and 3
  raiders + the leader on 3 of 6. The duel must feel like the climax: tune the leader for YOUR duel (`raiders.spawn(…, { poise })`,
  `TIMING.catch` / `riposte` / his patterns, the charge) so a masher loses the duel at least once before help, and a reader of the
  telegraphs wins it — report the numbers (R-06).
- Knocked-down foes: the generated `down` clip keeps toes up to ≈ 0.34 m and a hand ≈ 0.14 m under the sand at its end pose (the
  pipeline's `fall` only fixes the hips). Look at a knocked-down raider and the sit-up (yield) on the wadi's slopes at 844×390; if it
  reads as buried, fix it in code (raise the held pose by the lowest bone, like humanoid.js grounds `lie`/`kneel` by the skinned mesh)
  and list it.
- Boot JS budget: the production bundle is ≈ 345 KiB gzip after the combat merge (budget 350 KB). Keep the raid chapter lean (no
  large data tables in code); if you must add a lot, say so — the lead may split chapters into lazy chunks.

## Staging requirements
- The wadi: a gully east of the camp, far from the paths of ch2 (south → camp) and ch3 (around the fire) — e.g. two rock ridges
  (`levels.js` L2 `ridges`, `props.rockOutcrop`) around x 160–230, z −150…−90. Changing L2 terrain affects ch2 and ch3 (shared level):
  prove they still play (bot runs + the phase-1 checks touching them) and nothing they show moved.
- Readability on a phone at 844×390: never more than 3 foes on screen, the attacker readable (telegraph), Dhari never hidden by
  rocks (camera collision), the herd visible behind the fight (it is what you fight for). Camels: reuse `camels.js` + `caravan.js`;
  the herd ≤ 8 camels, distant ones `rig: 'static'`.
- Budget (medium tier, worst moment of the chapter): ≤ 120 draw calls, ≤ 250k triangles, ≤ 12 skinned meshes — measure it.
- Text: all lines in `story.ar.js` (keys `r_*`, the card `raid` already exists — you may refine its sub-line), natural Najdi speech,
  short; the leader speaks with dignity (he is a raider, not a villain). Never Arabic literals in code.

## Checks (deliverable) — `harness/accept_raid.js` and/or `tools/accept_raid.cjs` printing `{ items: {…} }`, exit 0 only if all pass
- `R-01` flow: `bot.run(7, null, { until: 'end' })` visits every `r_*` beat in order, both choice branches, `errors: []`; `bot.runAll`
  passes through the raid between ch3 and ch4 (ch3's end hands over to `r_alarm`, `r_return` hands over to ch4's first beat).
- `R-02` dead time ≤ 90 s with the playtest driver (`player`, `impatient`) using `tools/deadtime.cjs` (if it is not in your copy yet,
  write a minimal one with the same interface: `node tools/deadtime.cjs <log.json>` → `{ longestGap, at }`).
- `R-03` the waves: 1 → 2 → 3 foes, never more than one strike window at a time, knocked-down foes never get up to fight again.
- `R-04` the rifle: a hit scatters the drivers; two misses still progress (no dead end).
- `R-05` the duel: the leader uses feints and the charge; poise break → the yield line → the choice → the flag is saved and read later.
- `R-06` difficulty: the "fencer" bot wins every fight without help; the "masher" bot loses wave 3 at least once and then wins with help.
- `R-07` budget at the worst moment (above), and real-time frame pacing not worse than ch3's wolf night by more than 10 %.
- `R-08` ch2/ch3 unchanged where they play (positions of their staged actors and paths, the phase-1 checks for c2/c3 pass).
- Look at screenshots of the key moments yourself (≤ 12 image views at 844×390): the dust cloud of the raid, the rifle moment,
  a wave of three, the leader's yield, the return with الوضحا.

## Before you finish
- `node tools/build.mjs --dev --harness` clean; scene `api` → `missing: []`; scene `kernel` runs.
- `bot.runAll` for both choice sets → `mode: 'end'`, `errors: []`; real-time runs of the raid, ch3 and ch4; driver runs of the raid
  (`player`, `impatient`, `explorer`); `tools/verify_checks.sh`, every `accept_p1_*`, `accept_combat` and `accept_opening` (if present) pass.
- `node tools/build.mjs` (production): no `new Function`, no `eval(`.

## Rules
- You own: `src/chapters/raid.js`, `harness/accept_raid.js`, `tools/accept_raid.cjs` (+ `tools/deadtime.cjs` only if absent). You may
  change surgically: `levels.js` (L2 wadi/pois), `story.ar.js` (`r_*`, card `raid`), `strings.ui.ar.js` (block `// --- p2_raid ---`),
  `combat.js`/`raiders.js` (small additive fixes only, listed), `assets.sources.json` group `combat` (ids only — never run
  tools/assets.mjs, never generate), ch3/ch4 only for the hand-over if needed. List every change outside your owned files exactly.
- LEAN.md conventions (sim time, scope-owned promises, four lights, Arabic only in string files, phone budget). No new npm packages.
  **No Higgsfield generation, no credits.** No voice dialogue.
- Work may be interrupted: keep `<ws>/NOTES.md` current; if it exists you are RESUMING.
