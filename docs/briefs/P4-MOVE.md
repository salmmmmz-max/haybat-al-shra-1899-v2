# Build brief — phase 4, group `p4_move`: movement, run and the camel (roadmap phase 1, track A — the owner's complaints)

The owner said: the camel's walk is not realistic, it gets worse when ridden, running is slow with no real difference, and the
camel should be clearly faster than running. The study diagnosed all of it (`docs/study/D-motion-diagnosis.json`, faults W1–W17,
speed findings S1–S10) and the owner approved decision ق١ (all items below; the A/B items ship with both variants switchable).

Workspace: `/home/user/lw/p4_move` (run from `<ws>/game`), from main after phase 0 (`p4_base`: budget gate, frame-rate gate,
`?perf=1` panel — use them). Shared read-only: node_modules, .cache/raw, app/public/assets.

## Read
1. `docs/LEAN.md`; `docs/DESIGN.md` §3–§4; `docs/STUDY-2026-11.ar.md` §4.1 (all of it), §8.1(ب), the §8 rows of the ids below,
   §10 tests T1–T14 (and others the rows cite); `docs/study/D-motion-diagnosis.json` (anim + speed parts); `docs/study/A2-*.md`
   (controls numbers), `docs/study/R1-movement-controls-camera.md` + `V-research_move.md` (corrections apply).
2. Code: `src/core/touch.js` (stick), `src/actors/player.js`, `camera.js`, `humanoid.js`, `quadruped.js`, `camels.js`,
   `caravan.js`, `wolves.js` (shares quadruped.js), `src/systems/survival.js`, chapters that limit speed (grep `limit(`).

## Build, in this order (ids from the study)
1. **The five movement tests first** (study §4.1/§10): circle drift, run gate flips, foot slide, camel pop/float, ridden turn
   skate — failing today, as `harness/accept_move.js` + `tools/accept_move.cjs` (items T1–T14 that apply).
2. **M1-01** stop the circle drift (movement basis latched while the stick is held; auto-recenter only near forward).
3. **M1-02** run gate: enter at 0.80, exit below 0.62 or on lift, gold halo; same hysteresis for gamepad.
4. **M1-03** humanoid cadence (`humanoid.js` stride per cycle, shared phase, cap ≈ 2.7 Hz): run feet no longer skate (< 10 %),
   run cadence above walk cadence. Prerequisite for any speed change.
5. **M1-09** camera follow policy (on foot `min(45°/s, 1.2·err)`; riding returns after 1 s still or turning in place, 120°/s at
   gallop; 0.2 s calm after a big direction change; a setting «الكاميرا تتبع الحركة»).
6. **M1-04** the camel rig, option B (four joints per leg with correct flexion directions — front carpus flexes backward, hind
   hock brings the cannon forward —, pads planted by IK, separate walk / pace / gallop gaits with hysteresis, roll around the belly,
   spring-mass vertical motion at speed, no single-tick pops, legs step when turning, slope pitch while ridden, kneel/rise that folds
   the legs front-first/hind-first like a real camel). Keep it a plain Mesh + vertex shader (0 skinned, 1 draw call per camel).
   Wolves use quadruped.js too: no regression for wolves (accept_combat passes); improve them only if cheap. Fallback "D" patch
   allowed only if B overruns badly (say so).
7. **M1-05** camel control map (gait by stick magnitude inside ±75°, tank-style steering 75/60/45°/s with damping and ≤ 6° lean,
   pull back = brake). A/B: ship the current camera-relative steering as a switch too.
8. **DESIGN §4 update, then M1-06** speeds: hero walk 2.0 / run 6.0; camel walk 2.4 / pace 7.0 / gallop 10.0 with the study's
   accelerations; hero walk→run acceleration stays as today until A/B decides (ship the alternative behind a switch). Gallop
   drains water (study value) so thirst budgets cannot be skipped; review interaction radii at 10 m/s and every speed dependency
   the study lists (35 items in D-motion-diagnosis.json speed.dependencies): chapters, deadtime ≤ 90 s, thirst budgets, checks.
9. **M1-07** speed camera and cues (study values: arm/FOV per gait, lag, dust at run/pace/gallop, wind rush); «تقليل الحركة»
   setting. A/B: switchable.
10. **M1-08** run/ride lock (release over a mark at ≈ 1.35 R keeps the gait; holding escalates to gallop; touching steers;
    pulling back cancels); 0 false locks in a 10-minute driver run.
- The A/B switches: one dev/settings flag per item (`?ab=` or a hidden settings row), default = the study's recommendation,
  documented in `docs/AB-TESTS.md` with what to compare on the phone.
- Frame strips for the owner: the camel walk / pace / gallop free and ridden, side and 3/4 views, before vs after, in
  `<ws>/shots/p4_move/` (+ one contact sheet). Look at them yourself (≤ 14 image views) and iterate until it reads as a camel.

## Rules
- You own: touch.js (stick logic), player.js, camera.js, humanoid.js (cadence), quadruped.js, camels.js, caravan.js,
  `harness/accept_move.js`, `tools/accept_move.cjs`, `docs/AB-TESTS.md`; DESIGN §4 numbers. Surgical, listed: survival.js
  (gallop drain), chapters' speed limits/interaction radii, strings.ui.ar.js (block `// --- p4_move ---`), settings UI rows.
  Do NOT touch combat.js/juice.js/raiders.js (group p4_combat) or audio/loop/quality/main/assets (group p4_stable). Camera shake is
  p4_combat's (a separate module hooked into camera.js by one additive line) — leave that hook alone.
- LEAN conventions; no new npm packages; no Higgsfield generation; no deploy.
- Before you finish: the phase-0 gates (budget, frame-rate at 20/30/60/120 Hz) pass; `node tools/build.mjs --dev --harness`
  clean; scene `api` → `missing: []`; `bot.runAll` both choice sets → `mode: 'end'`, `errors: []`; deadtime per chapter (player +
  impatient) ≤ 90 s; `tools/verify_checks.sh` and every `accept_*`; production build. One heavy browser check at a time.
- Keep `<ws>/NOTES.md` current; if it has more than the lead's header you are RESUMING.
