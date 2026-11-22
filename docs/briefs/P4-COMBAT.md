# Build brief — phase 4, group `p4_combat`: combat feel and dignified difficulty (roadmap phase 1, track C)

The study found the combat structurally sound (183 ms strike, readable telegraphs, one attack token, help ladder) but the feel
thin: hit-stop counted in frames (25–150 ms for the same blow depending on the device), no reaction on a normal hit, no flinch on
the charging foe, no sound for a perfect dodge, a single telegraph colour, and help that is hidden and forgotten after the session.
The owner approved decision ق٣ including a combat-only third button «تنحَّ» (it changes DESIGN §3 — update DESIGN accordingly).

Workspace: `/home/user/lw/p4_combat` (run from `<ws>/game`), from main after phase 0 (`p4_base`: frame-rate gate — combat must give
the same outcomes at 20/30/60/120 Hz).

## Read
1. `docs/LEAN.md`; `docs/DESIGN.md` §3; `docs/EXCITEMENT.md`; `docs/STUDY-2026-11.ar.md` §4.2 (all of it), §4.4 (difficulty),
   the §8 rows of the ids below, §10 tests T15–T24, T41–T43; `docs/study/R2-combat.md` + `V-research_combat.md` (corrections
   apply); `docs/study/A2-*.md` (combat numbers).
2. Code: `src/systems/combat.js`, `juice.js`, `src/actors/raiders.js`, `wolves.js` (fight logic), `src/ui/combat-hud.js`,
   `src/core/touch.js` (buttons only), `src/core/save.js`, `src/ui/menus.js`, `src/systems/director.js` (resume path).

## Build (ids from the study)
- **C2-01** hit-stop in milliseconds on unscaled time (hit 60, counter 110, taken 80, block 35, deflect 35, parry 70 then the
  existing slow-mo), remainder carried, victim shake alternating every rendered frame (±1.5 cm decaying); identical at 20–120 Hz.
- **C2-02** close the five feedback holes (dust/cloth puff + 70 ms emissive flash on a normal hit — material cloned at spawn, not
  at first hit —, additive 6–8° spine flinch on the charging foe, a heavy reaction for counters, hit-stop for block/deflect, sound
  and image for the perfect dodge and for a whiff). Zero extra draw calls.
- **C2-12** camera shake as a separate module (`src/systems/shake.js`, trauma², smooth ≈ 18 Hz noise, mostly rotational ≤ 0.6°,
  frame-rate independent) hooked into camera.js by ONE additive line (camera.js belongs to p4_move); «تقليل الاهتزاز» setting.
- **C2-07** two-colour telegraph language + shape + sound (amber = guard/parry; red full ring + rising glow + war cry = cannot be
  guarded, step aside); readable for colour-blind players; check amber over the coming desert palette (T53 later).
- **C2-08 + C2-05** the dodge button «تنحَّ» (combat only, ≈ 56 px above-left of «صدّ», direction from the stick, none = back;
  keep the flick; a fast swipe off «صدّ» also dodges) and the perfect-dodge reward (study C2-05/R2-03 values); K-12 layout check
  extended (no overlap at every phone size).
- **E4-02 + C2-14** dignified difficulty: help level saved per fight (reset on a new journey and in «تحدٍّ»); a «قصة / متوازن /
  تحدٍّ» setting wired to every help system (combat, steady holds, rifle tolerance, wolf window, thirst); offer «قصة» after the
  third defeat with the grandfather's line (new Najdi line in story.ar.js); visible help via the الفراسة tint (glint 0.2 s earlier).
  The masher still loses the duel at «متوازن» help 0 (keep the study's numbers).
- **E4-06** «السالفة» card on every continue (two lines: where you are, what is at stake — per chapter/beat text in story.ar.js,
  Najdi register), dialogue auto-advance and text speed settings.

## Rules
- You own: combat.js, juice.js, raiders.js and wolves.js fight logic, combat-hud.js, the new shake module, the settings rows for
  difficulty/shake/auto-advance/text speed, save.js fields for help/difficulty, the «السالفة» card, your checks; DESIGN §3.
  Surgical, listed: camera.js (the one shake hook line), touch.js (the dodge button only), story.ar.js / strings.ui.ar.js (blocks
  `// --- p4_combat ---`), director.js resume path (the card), menus.js.
- Do NOT touch movement/camel files (p4_move) or loading/audio/quality files (p4_stable).
- LEAN conventions; no new npm packages; no Higgsfield generation; no deploy; no Arabic literals in code.
- Before you finish: phase-0 gates (frame-rate gate included) pass; harness build clean; `api` missing []; `bot.runAll` both sets
  end with no errors; `accept_combat` (fencer wins without help, masher loses then wins with help), `accept_raid`, `accept_opening`,
  `verify_checks.sh` and every `accept_*`; production build. One heavy browser check at a time.
- Keep `<ws>/NOTES.md` current; RESUME if it has more than the lead's header.
