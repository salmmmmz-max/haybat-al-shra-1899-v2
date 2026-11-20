# Build brief — phase 2, group `p2_opening`: the cold open and the new chapter 1 «الوضحا» («هيبة الصحراء ١٨٩٩»)

Players said the game is beautiful but **boring — no fighting, no excitement**. The first minutes decide whether a player stays.
You write the first five to nine minutes of the game: a 60–90 s **cold open** (a flash-forward under six aimed rifles) and a
rewritten **chapter 1** that teaches the same verbs inside an incident (a runaway camel, a race against the wind, a wolf on the
ridge, a gallop home, the mud in the well). The lead's design is `docs/EXCITEMENT.md` — §0, §1 row 0–1, §2 and §5 are your spec.

Workspace: `/home/user/lw/p2_opening` (run everything from `<ws>/game`), a copy of the main tree at the lead's merge base (in
`<ws>/NOTES.md`). Shared read-only by symlink: `game/node_modules`, `game/.cache/raw`, `app/public/assets` — never write there.
In parallel, group `p2_combat` builds the combat core (`docs/briefs/P2-COMBAT.md`): you will call its `wolves.duel(...)` for the
ridge wolf; until it is merged into your copy the method does not exist — guard it (see "The wolf on the ridge").

## Read (only these, in order)
1. `docs/LEAN.md`; `docs/CHAPTERS.md` (the chapter author guide — binding: beat shape, `enter` staging, bot, test loop).
2. `docs/EXCITEMENT.md` and this brief; `docs/briefs/P2-COMBAT.md` §"Systems and API" (what you may call).
3. `docs/DESIGN.md` §1–§3 (pillars, cast, thumb budget) and §5 Ch1 (the lessons you must keep); `docs/SCRIPT.md` Ch1 section (the
   old screenplay — reuse lines that still fit; keep the Najdi register).
4. Code: `src/chapters/ch1.js` (you rewrite it), `ch0.js` (stub you replace), `ch5.js` (`c5_walk`, `MEN`, `fireShot`: the walk under
   fire you reuse for the cold open), `chapters/index.js` (story order), `kit.js`, `levels.js`, `src/systems/tracks.js`, `steady.js`,
   `src/actors/camels.js`, `wolves.js` (public API), `src/dev/bot.js`.

## Part A — the cold open `ch0.js` (chapter number 6, played first; L3 at night; asset group `coldopen`)
`ch0.js` is a scaffold stub marked `stub: true`: stubs are skipped everywhere (not played, not listed, not numbered — see
`chapters/index.js`). Remove `stub: true` when your cold open works: it then plays first and shows in the chapter select as «الافتتاحية».
Goal: a threat within the first 60 s, no teaching, cannot fail, ≤ 90 s, skippable after 3 s with the existing skip.
1. Black, wind, a heartbeat (`sfx_heartbeat`, loop). Fade in on a low camera behind Dhari at the crest above ربع ثامر's camp at night
   (the same place as `c5_walk`); fires below, six men rise with rifles aimed up the slope (reuse `MEN`, their poses and sounds).
2. One prompt: move (hold the stick forward). Dhari walks down at the c5 pace (`steady.walk` or a speed limit — no flinch fail here:
   stopping just waits; after 6 s still a gentle prompt). Two shots kick sand near him (reuse `fireShot`; `sfx_musket`, `sfx_whiz`),
   the camera pushes in slowly, `music_coldopen` swells.
3. At ≈ 30 m (or 35 s) a man shouts «وقّف!» (new line, the man nearest the fire): freeze frame (time scale 0 on the world, a slow
   desaturation through `G.shade.uFirasa`), then the title «هيبة الصحراء» over the frozen frame (reuse the title-card style), then a
   narration card «قبل ثلاث ليالٍ…» — chapter 1 loads behind that card (the director's normal hand-over).
- Move what you reuse from `ch5.js` into a shared module (e.g. `chapters/walk-lib.js`) instead of copying — ch5 keeps working
  unchanged (prove it: ch5 bot runs and the phase-1 checks that cover c5_walk still pass).
- Later, in ch5, the player reaches the frozen frame's spot and walks past it: add a one-line echo there (a bark or a beat of the
  camera — your choice, small, in `ch5.js` `c5_walk` only; list it).

## Part B — chapter 1 «الوضحا» (chapter number 1; L1; asset group `ch1`; target 6–8 min)
Rewrite `ch1.js` (keep the file, the chapter id `ch1`, the level L1 and `survival`). The lessons stay: move, look, the context button,
الفراسة on tracks, الثبات (calming), riding — but each is taught **inside the incident**, one new pattern at a time. Pacing rule: no
stretch over 90 s without an event (danger, choice, discovery, chase, a scripted surprise), no dialogue block over 4 lines without a
camera move or an action; talk while moving (barks).
1. **Dawn scream (0:00).** Fade in on فهيد running from the pen: «يا ضاري! الوضحا قطعت قيدها!». The snapped hobble rope in the pen
   (inspect = the first context verb), wolf prints beside it. Control at ≈ 0:08. Objective «الحق الوضحا».
2. **Chase (0:08–1:10).** Her silhouette and bell (`sfx_bell`) on the dune crest ahead; sprint (teach run: stick to the rim); dust and
   wind rising; she drops over the crest and is gone. `music_chase`.
3. **Track before the wind erases it (1:10–3:30).** Her prints fade from the far end as the wind rises — a visible timer: sand
   streaming over the trail (add an additive `erode` to `tracks.js` if needed: prints vanish progressively from the far end at a
   rate you set; document it). The eye (الفراسة) is taught here: it brightens the NEAR prints (≤ 6 m). A wolf's track crosses hers:
   the camel's prints are deep and paired, the wolf's in a line — picking the wolf's costs time (it leads to a dead end, the
   grandfather's remembered line corrects him), never a fail. If the wind wins, the trail is gone but a fresh dropping/broken twig
   (clue nodes) restores it — slower, not a fail.
4. **The wolf on the ridge (3:30–4:30).** She is cornered on a rocky ledge (props: rock outcrops), a lone wolf circling. Dhari has
   his staff (`player.equip('staff')`): the **first fight** — `await wolves.duel({ wolf, swings: 2, feints: 0.4 })` when it exists,
   else fall back to `wolves.wave({ target, lunges: 2, gap: 1.6 })` with the old swing (keep both paths; the lead removes the fallback
   after the combat merge). Then **calm her** (الثبات hold with real wobble — stages that make the camera breathe and the hold bar
   shake when she pulls) while she is still panicking.
5. **Ride home at a gallop (4:30–5:30).** Mount at her side (the Bedouin way, scripted); trot over the dunes — the camera low and
   fast, the music lifts; the crest reveal of the four tents (morning light); فهيد runs out to meet her.
6. **The mud (5:30–6:30).** The Sheikh pulls the bucket — staged with hands, rope and bucket in frame (the old `c1_well` was read by
   playtesters as a bucket floating up): black mud. A short council around the coffee, the family gathered (Mani, مسفر, موضي, فهيد):
   «شدّوا. نرحل الليلة». End card. Keep the seeds the later chapters rely on (القطا line for ch4, `sawWolfPrint` flag semantics).
- Beat ids: new ids are fine (`c1_scream`, `c1_chase`, `c1_trail`, `c1_ridge`, `c1_calm`, `c1_ride`, `c1_mud`, …). Search the repo for
  every reference to the old ch1 beat ids (harness checks, bot, driver, tests, `docs/`) and update or retire them; list each.
- Text: all new lines go into `story.ar.js` (keys `c1_*`, `c0_*`) in natural Najdi speech (short, dignified, proverbial); narration
  cards in فصحى. Never Arabic literals in code.

## Checks (deliverable) — `harness/accept_opening.js` and/or `tools/accept_opening.cjs` printing `{ items: {…} }`, exit 0 only if all pass
- `O-01` first threat ≤ 60 s from «ابدأ الرحلة»: real time, a human-like run (driver or a probe that holds the stick like a player):
  the first aimed-rifle frame and the first shot happen before 60 s; the cold open ends ≤ 90 s; skip after 3 s works.
- `O-02` the cold open cannot fail: standing still for 20 s never fails or soft-locks; walking finishes it.
- `O-03` ch1 dead time: with the playtest driver (`player` and `impatient` styles) the longest gap between events in ch1 is ≤ 90 s —
  write `tools/deadtime.cjs` (reads a driver `log.json`, prints the longest gap and where) — the pacing group reuses it.
- `O-04` the wind timer: prints vanish from the far end over time; the near-print brightening with the eye works within 6 m only.
- `O-05` the wolf duel: resolves with the staff by 2 good swings (or the fallback); a swing during a feint does not count.
- `O-06` the calm: the hold wobbles (the bar visibly moves back when she pulls) and still finishes for a steady player.
- `O-07` the bucket staging: Mani's hands, the rope and the bucket are on screen together during the pull (frustum/occlusion check)
  — no floating bucket.
- `O-08` story flow: `bot.runAll` from the start visits the cold open then every new ch1 beat in order; ch1 total 6–9 min with the
  `player` driver style (report the number).
- Look at screenshots of the key moments yourself (≤ 12 image views at 844×390): the rifles in the cold open read as aimed at the
  player; الوضحا on the crest reads as "running away"; the ridge wolf reads as a threat; the tents reveal is in frame.

## Before you finish
- `node tools/build.mjs --dev --harness` clean; scene `api` → `missing: []`; scene `kernel` runs.
- `await __hs.bot.runAll({ choices: { c2_ration: 'child', c4_stranger: true } })` and the second branch set → `mode: 'end'`,
  `errors: []`; real-time runs of the cold open, ch1 and ch5 (`bot.run(n, null, { until: 'end', realtime: true, maxSteps: 150000 })`);
  driver runs of the cold open and ch1 (`player`, `impatient`, `explorer`); `tools/verify_checks.sh` and every `accept_p1_*` check pass
  (update the ones that referenced old ch1 beat ids, keeping what they verified).
- `node tools/build.mjs` (production): no `new Function`, no `eval(`.

## Rules
- You own: `src/chapters/ch0.js`, `src/chapters/ch1.js`, a new shared lib for the walk (`chapters/walk-lib.js` or similar),
  `harness/accept_opening.js`, `tools/accept_opening.cjs`, `tools/deadtime.cjs`. You may change surgically: `ch5.js` (the moved helpers +
  the echo), `levels.js` (L1/L3 pois/props you need), `tracks.js` (an additive `erode`), `story.ar.js` (`c0_*`, `c1_*` keys),
  `strings.ui.ar.js` (block `// --- p2_opening ---`), `assets.sources.json` groups `coldopen`/`ch1` (ids only — never run
  tools/assets.mjs, never generate). List every change outside your owned files exactly.
- Assets you can use (built, in the manifest): everything in groups `ch1`, `ch5`, `coldopen`, plus `sfx_heartbeat sfx_musket sfx_whiz
  sfx_bell sfx_wolf_close sfx_camels_panic music_chase music_coldopen`. Ask nothing new; if something would be much better with a
  generated asset, write it in the report.
- LEAN.md conventions (sim time, scope-owned promises, four lights, Arabic only in string files, phone budget ≤ 250k tris / ≤ 120 draw
  calls on medium). No new npm packages. **No Higgsfield generation, no credits.** No voice dialogue.
- Work may be interrupted: keep `<ws>/NOTES.md` current; if it exists you are RESUMING.
