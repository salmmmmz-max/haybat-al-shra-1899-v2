# Brief — phase 1 integration: one review, one fix, one full regression run

Three groups built roadmap phase 1 in separate copies, all from main `9133e4b`:
- `p4_move`: movement and camel (brief `docs/briefs/P4-MOVE.md`, log `/home/user/lw/p4_move/NOTES.md`).
- `p4_stable`: stability and loading (`P4-STABLE.md`, `/home/user/lw/p4_stable/NOTES.md`).
- `p4_combat`: combat feel and difficulty (`P4-COMBAT.md`, `/home/user/lw/p4_combat/NOTES.md`).

The lead merged them into main as commit `1aadd95` (`git diff 9133e4b 1aadd95`). Each group passed its checks on its own copy.
Nobody has run anything on the merged code yet. You review the merged code once, fix what is broken, and run the full
regression set once. Work in main: `/home/user/haybat-alsahra-1899` (run tools from `game/`). The owner asked that usage stay
lean: no second review round, and one heavy browser check at a time (the machine has 4 CPUs).

## 1. Review the merged code (read the diff, not the whole tree)
Look first where two groups changed the same file, or where one group's change depends on another's:
- `humanoid.js`: stable's spawn caches (clip split, bounding sphere) and move's cadence.
- `camera.js`: move's follow policy and latched basis, and combat's one line at the top of `applyShake`.
- `touch.js`: move's run gate (0.80/0.62) and ride lock, and combat's «تنحَّ» button and swipe-off-«صدّ» dodge.
- `raiders.js`: stable's glint parked at construction, and combat's colours and victim shake.
- `director.js`: stable's `criticalFiles`/prefetch/prewarm order, and combat's «السالفة» card on `ui:start {continue}`. Check the
  continue path end to end: title prefetch of the saved chapter → loading cover → card → first beat. No black hang; no double start.
- `menus.js`: the lead resolved it by hand. Stable's «٣٠» toggle, move's two camera rows and combat's four rows are now in one
  list. One three-tab scheme shows only when the list does not fit.
- Prewarm and combat: combat clones body materials at spawn and swaps the telegraph ring geometry. Stable's `gate_hitch` (T26)
  requires 0 program links and 0 MB of texture uploads after the loading cover. Confirm this still holds with combat's code.
- The boot budget is tight: 348,800 B gzip of 350,000 (the lead set `charset: 'utf8'` in `tools/build.mjs` to get there). Any fix
  must keep `node tools/gate_budget.cjs --static` passing.

Report each real defect with the file and line, how to reproduce it, and the fix. Do not report style.

## 2. Fix
Fix every real defect from step 1 and every regression from step 3, keeping LEAN rules (`docs/LEAN.md`). Also decide these items
the groups left for the lead:
- R-07 real-time pacing ratio 1.25 (limit 1.1). After PF-03, the dynamic-resolution controller stays near full resolution in
  software GL, so the probe runs slower than before. Pin the scale in the probe (test-side), unless you find a real game defect.
- `src/dev/perfpanel.js` should count drawn frames only, now that frames are capped (p4_stable note).
- Keep: gate_fps K-05 'fights' band ±2 (combat's data is in the comment); combat's `accept_raid.cjs` driver condition.
- Not in scope: P8 garbage halving, hud.js forced layouts, the desert. Note them as open; do not start them.

## 3. Regressions (once, on the final code; re-run alone only what fails from load)
`node tools/build.mjs --dev --harness` clean · scene `api` → `missing: []` · `kernel` · `bot.runAll` with both choice sets →
`mode: 'end'`, `errors: []` · `bash tools/verify_checks.sh` · `accept_move` · `accept_combat` · `accept_raid` · `accept_opening` ·
`accept_pacing` · `accept_p1_camera` · `accept_p1_flow` · `accept_p1_anim` · `accept_p1_ui` (UX-03, UX-04 at 568×320 with large
text, UX-13) · `accept_input` · `accept_chunks` · `gate_fps` (20/30/60/120 Hz and rt, no KNOWN entries) · `gate_budget` full ·
`gate_hitch` · `check_ctxloss` · `check_perfpanel` · `node --test tests/unit/*.test.js` · `node tools/build.mjs` production, with no
`new Function` or `eval(` and boot gzip reported. Also take one screenshot of the settings screen at 932×430 (iPhone 15 Pro Max
landscape) and one at 568×320 with large text. Look at both and say whether the tabs show and every row reads.

## Rules
- You own all of main's `game/` for this task. Do not touch `docs/STUDY-2026-11.ar.md`, `docs/study/*`, `app/public/assets`, or any
  Higgsfield project. No deploy, no commit, no push (the lead commits).
- Before you finish, restore the build outputs: `git checkout -- app/public/index.html app/public/game.js app/public/game.css`.
  Leave `app/public/chunks` as the last production build leaves it.
- Keep notes in `/home/user/lw/p4_integ_NOTES.md` (what you checked, found, fixed, ran). If it already has content, you are
  RESUMING: continue from it.
- Final report: defects found (file:line, cause, fix), the open-item decisions, every regression with pass/fail and numbers
  (boot gzip, gate_hitch max tick, gate_fps), files changed, and anything still open.
