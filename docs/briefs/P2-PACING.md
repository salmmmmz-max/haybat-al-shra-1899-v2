# Build brief — phase 2, group `p2_pacing`: no dead stretch, stakes you feel («هيبة الصحراء ١٨٩٩»)

Players said the game is beautiful but **boring — no fighting, no excitement**. Other groups add the fights (combat core, the raid
chapter) and the opening (cold open + new chapter 1). You remove the boredom from the chapters that stay: «المسير» (ch2),
«ليلة سهيل» (ch3, the story side), «حقّ الملح» (ch4) and «الهيبة» (ch5). The lead's design is `docs/EXCITEMENT.md` — §0 (measured
goals), §1 rows 2/3/5/6 and §5 (pacing rules) are your spec.

Workspace: `/home/user/lw/p2_pacing` (run everything from `<ws>/game`), a copy of the main tree at the lead's merge base (in
`<ws>/NOTES.md`). Shared read-only by symlink: `game/node_modules`, `game/.cache/raw`, `app/public/assets` — never write there.

## Read (only these, in order)
1. `docs/LEAN.md`; `docs/CHAPTERS.md` (chapter author guide — binding).
2. `docs/EXCITEMENT.md`, this brief. `docs/PLAYTEST-NOTES.ar.md` entries of your ids (below) and their English evidence in
   `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/notes/{ch2,ch3,ch4,ch5}.json`.
3. `docs/DESIGN.md` §1–§5 for your chapters; `docs/SCRIPT.md` sections Ch2–Ch5 (keep the story and the Najdi register).
4. Code: `src/chapters/ch2.js`, `ch2-lib.js`, `ch3.js`, `ch4.js`, `ch4-fx.js`, `ch5.js`, `kit.js`, `levels.js`, `src/systems/survival.js`,
   `src/audio/audio.js`, `src/dev/bot.js`, `tools/deadtime.cjs` (if present; else write it: driver `log.json` → longest gap between events).

## The measured goals (your acceptance)
- **No stretch over 90 s without an event** (danger, choice, discovery, combat, chase, scripted surprise) in ch2, ch3, ch4, ch5 — with
  the playtest driver in `player` and `impatient` styles, measured by `tools/deadtime.cjs`. Report before/after per chapter.
- **Stakes you feel**: thirst bites (below 30: heavier breath, slower run; below 20: heat-haze mirages that the eye dispels); the
  ration choice in ch2 and the stranger choice in ch4 change what the next minutes feel like (C2-13, C4-07).
- **Talk while moving**: barks during rides and walks; no blocking dialogue over 4 lines without a camera move or an action;
  every chapter ends on a hook (a line or a sight that pulls into the next).

## What to build
- **ch2 «المسير»** — the locked 2-minute march (C2-14) becomes a ride with **road events**, one every 40–60 s: a mirage on the horizon
  (the eye dispels it — firasa stays useful), a horned viper on the path (الوضحا shies: brace/steer around — `steady.brace` or a
  steer prompt; a fail costs water, not the beat), a dead caravan's bones (inspect: a line, a seed of fear), the storm wall rising
  (existing). Real voices in the storm where the script has them (C2-21: the call is text without sound — use `sfx_camel`/existing
  sounds, no voice acting), the story acknowledges how you did in the storm (C2-20), the setup of the ration choice stops repeating
  itself (C2-16). Music variety: the march theme must not loop for minutes (P1-12) — alternate with silence/wind, use `music_chase`
  for the storm escape if it fits.
- **ch3 «ليلة سهيل»** — the story side only (the combat group upgrades the wolf fight itself): after the confession Mani gives Dhari
  his **jambiya** («صرت رجّال… هذي لك») — a short staged moment, `player.equip` at the belt (socket `hips`) and flag `jambiya: true`
  (the wolf close-quarters QTE reads it). Darkness that matters at the rim (C3-08: the moonless night is lit like a moonlit one).
- **ch4 «حقّ الملح»** — road events on the march to أم الحيا (the crest reveal, vultures over bones, a heat mirage), thirst that
  presses on the right path too (C4-07), music that changes with the dying man, the choice and the Sheikh's fall (C4-21), the
  16 s dead moment after the fall (C4-09 if still present after phase 1).
- **ch5 «الهيبة»** — ثامر gets his own model `thamer` (C5-10: he used جابر's model; clips `walk idle talk standup` + synth `sit ride`),
  tighten waits, the walk keeps its tension (the opening group adds the cold-open echo — do not duplicate it).
- **Performance**: the c5_signal moment peaked at 256,710 triangles on the medium tier in a driver run (budget 250k): find the
  cause (skinned characters at full detail in close shots — `char1` ≈ 143k in a fast run) and fix it (LOD switch rules for
  NPCs in cine/dialogue, or crowd-baking the riflemen who do not move), proving no visible quality loss at 844×390.

## Checks (deliverable) — `harness/accept_pacing.js` and/or `tools/accept_pacing.cjs` printing `{ items: {…} }`, exit 0 only if all pass
- `T-01..T-04` dead time ≤ 90 s for ch2, ch3, ch4, ch5 (driver `player` + `impatient`, `tools/deadtime.cjs`), with the before numbers.
- `T-05` thirst bites: below 30 the run speed drops and the breath sound plays; below 20 a mirage appears and the eye dispels it.
- `T-06` the road events fire in ch2 and ch4 at the intended spacing and each is finishable by the generic bot (or its `bot()`).
- `T-07` the jambiya gift sets the flag and equips at the belt; the flag survives a checkpoint reload.
- `T-08` ثامر uses the `thamer` model everywhere he appears; his clips play (no T-pose, head tilt ≤ 35° in the gallery metric).
- `T-09` c5_signal peak ≤ 250k triangles on medium (driver run) and ≤ 120 draw calls.
- `T-10` each playtest id you take is reproduced before and checked after (list: C2-13, C2-14, C2-16, C2-20, C2-21, C3-08, C4-07,
  C4-09, C4-21, C5-10, P1-12) — report fixed/partial with numbers.

## Before you finish
- `node tools/build.mjs --dev --harness` clean; scene `api` → `missing: []`; scene `kernel` runs.
- `bot.runAll` for both choice sets → `mode: 'end'`, `errors: []`; real-time runs of ch2–ch5; driver runs of each chapter you changed;
  `tools/verify_checks.sh` and every `accept_p1_*` check (update a check only when your change legitimately moved what it measures —
  keep what it verifies, list it).
- `node tools/build.mjs` (production): no `new Function`, no `eval(`.

## Also (last item, after the pacing work): boot size
The production bundle is ≈ 374 KB gzip (budget 350 KB). Split the chapters into lazy chunks (esbuild `splitting: true`, ESM dynamic
`import()` per chapter module, loaded by the director while the level loads — `chapters/index.js` keeps the static metadata the
registry needs: id, index, level, assets, stub, survival; tests and harness scenes that import chapter modules must keep working).
Measure boot gzip before/after; prove the whole story, chapter select, cold starts of every chapter and `?ch=n` still work, and the
production bundle still has no `new Function`/`eval(`. If splitting is not clean in this codebase, report why and the best alternative.

## State of main you start from
Phase 2 is merged and deployed: the cold open (ch0), new ch1, the combat core, «الفزعة» (raid.js), ch3's upgraded wolf fight. The
playtest driver with event logging is in `.cache/playtest/driver.cjs` (copied into your workspace); `tools/deadtime.cjs` measures its
logs. Measured dead time before your work (player driver): ch2 146 s (march → ration), ch4 175 s (after the stranger choice to the
end), ch5 156 s (after the stare to the end), ch3 82 s (fire + polaris before the first wolf). c5_walk's cold-open echo is done.

## Rules
- You own: `ch2.js`, `ch2-lib.js`, `ch4.js`, `ch4-fx.js`, the story side of `ch3.js` (not the wolf fight code), `ch5.js` (except
  `c5_walk`'s cold-open echo, owned by p2_opening), `survival.js` (thirst effects), `harness/accept_pacing.js`, `tools/accept_pacing.cjs`.
  You may change surgically: `levels.js`, `audio.js` (music rules), `story.ar.js` (your chapters' keys; Najdi register), `strings.ui.ar.js`
  (block `// --- p2_pacing ---`), `npc.js`/`humanoid.js` (LOD rules for the budget item), `assets.sources.json` groups (ids only — never
  run tools/assets.mjs, never generate). List every change outside your owned files exactly.
- LEAN.md conventions (sim time, scope-owned promises, four lights, Arabic only in string files, phone budget). No new npm packages.
  **No Higgsfield generation, no credits.** No voice dialogue.
- Work may be interrupted: keep `<ws>/NOTES.md` current; if it exists you are RESUMING.
