# P4-INTEG notes (integration of phase 1, merge 1aadd95)
## Status
- [x] 1 review (diffs read: humanoid, camera+shake, touch, raiders, director, menus, main/game, assets, juice, combat, audio, quadruped mat, prewarm)
- [x] 2 fix (D1, D2, D3, perfpanel, R-07 probe pin)  - [ ] 3 regressions (script: scratchpad/p4integ/regress.sh [step], logs game/.cache/regress-integ)  - [ ] restore build outputs
## Review findings (candidates)
- D1 humanoid.js SPLIT cache keyed by anims array; ch1 setup pushes 'pull' into mani's array → stale split if mani was spawned
  earlier in the session (chapter select ch2→ch1). Fix: rebuild when split.length !== anims.length.
- D2 (hypothesis, verify gate_hitch c3_wolves/c1_ridge) quadruped: rig B camel key 'hs-quad-b' no longer shares wolf's 'hs-quad'
  program; prewarm disposes the throwaway wolf's material → program released → wolf body shown mid-beat links.
- D3 touch.js cruise (move M1-08) survives into a sword fight that starts in play (raid waves 2/3: only a toast) → hero runs
  forward, «تنحَّ» dodges forward (move = 0,1). Fix: cancel cruise when combat ui.guard is up.
- Open items: R-07 → pin scale in probe (accept_raid.cjs pacing); perfpanel drawn frames only (G.time.frame).
- windRush audio hook not wired (move "lead hook") → open, not in scope.
## Fixes
- D1 CONFIRMED: probe ch2 then ch1 → mani actor.has('pull') false before, true after. humanoid.js:147 rebuild split when length differs.
- D2 CONFIRMED: gate_hitch --only c3_wolves → 1 link in play, material tripo_material_5ede… = wolf.glb (c1_ridge 0 links).
  Fix: prewarm.js keeps the first throwaway material of each quadruped model (keptQuad); quadruped.js dispose(keepMaterial).
- D3: touch.js uncruise() (factored from reset) + cancel when combat ui.guard is up (not run in a browser: touch-only path).
- perfpanel.js counts drawn frames only (skips rAF callbacks where G.time.frame did not change).
- R-07: tools/accept_raid.cjs pacing() pins pixel ratio at scale 0.6 (freeze) before each sample; reports scale: 0.6.
## Regressions
## Open
- P8 garbage halving, hud.js forced layouts, desert (not in scope)
- regress part1 (steps 1-13) started 19:58:56; part2 = steps 14-24
- part1 done: build/api/kernel/runAll×2 ok; verify_checks all True except accept_input F13,F27 False; accept_move 11/11; p1_camera 11/11; p1_flow 19/19; combat exit0; raid all pass (R-07 ratio 1.00 p95 0.86 @0.6); p1_anim pass; p1_ui 17/17 incl UX-03/04/13
- D4 (from regressions): accept_input F13 + F27 FAIL deterministically: the merged settings list (7 new rows) splits into 3 tabs at
  844x390 / 390x844 (text 1 and 1.3); F13's fit test counted hidden-tab rows (zero rects), F27 read only tab 0's sliders.
  Decision: tabs are the lead's scheme (shown only when the list does not fit) → tools/accept_input.cjs F13/F27 made tab-aware
  (every tab fits + every row seen in one tab; a11y tree read in every tab), as UX-04 already is. Alone: F13 True (tabs 3), F27 True.
- part2 (steps 14-24) started
- part2 so far: accept_opening O-01..O-10 pass; accept_pacing T-01..T-10 + F3..F8 pass; check_ctxloss C-1..3 pass; unit 42/42;
  settings shots (scratchpad/p4integ/settings_932x430_ts1.png, settings_568x320_ts1.3.png): 3 tabs at both, tab 0 rows all read,
  scroll 0 («حجم الخط» label wraps to 2 lines at 568@1.3, readable). gate_fps running.
- gate_fps PASS (move 20/30/60/120/rt, combat 20/30/60/120; known {} everywhere; reported-only move@20 turn90.t +9.6%). gate_hitch running 21:45
- part2 done: gate_hitch full: links 0 / tex 0 MB in all 8 (c3_wolves fixed); T26 max tick ok 5/8 in the set; alone: c2_storm 5.79 ok,
  r_duel 5.18 ok (load noise), r_wave3 9.4 (tick 0 = first frame of the cold-started wave beat; 9.2 in the set; 4.6 in a profiled
  1 s run where the max was tick 52 at 8.3) → OPEN, borderline (stable saw 7.96–8.0 there). P8 NO 8/8 (known, out of scope).
  build-prod ok, no eval/new Function; accept_chunks pass; check_perfpanel P-1..5 pass; gate_budget PASS boot 348,846 B gzip-9,
  8 scenes pass (WARN programs 33–34 > 32, prewarm). Build outputs restored (git checkout); chunks = last prod build; .cache/harness-integ removed.
## Status: DONE (report sent)
