# Fix brief — «هيبة الصحراء ١٨٩٩», phase 1 (playtest round): fix what is broken

You fix a set of findings in a 3D third-person story game for mobile browsers (three.js r170, esbuild). Your copy = the deployed build
(git baseline commit `5dd6ff6` in the main repo). The findings come from a critical playtest (six human-like playtesters + verifiers),
the user's own reports from playing on an iPhone, an independent review, and an animation gallery. The full list (Arabic) is
`docs/PLAYTEST-NOTES.ar.md`; the detailed English evidence for ids like P1-xx / C2-xx / C3-xx / C4-xx / C5-xx / UX-xx (what the player
sees, evidence, repro, cause guess, fix idea, verifier verdict) is in
`/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/notes/{ch1,ch2,ch3,ch4,ch5,ux}.json` (read the entries of YOUR ids).

## Workspace
`/home/user/lw/<group>` — a private copy. Run everything from `<ws>/game`. Other engineers fix other items in parallel in their own copies;
the lead merges all groups with a 3-way merge against `5dd6ff6`. Shared read-only by symlink: `game/node_modules`, `game/.cache/raw`,
and (except for the anim group) `app/public/assets` — NEVER write into a symlinked folder.

## Read (only these)
1. `docs/LEAN.md` — conventions, kernel, glue, dev loop (build, `tools/shot.cjs`, harness scenes, `__hs` test API).
2. This file (your group's section) and the evidence entries of your ids.
3. The code your items name. `docs/DESIGN.md` §4 (frozen numbers) only when an item changes a gameplay rule.

## Tools you can use
- Human-like playtest driver: `node .cache/playtest/driver.cjs --tag <t> --chapter <n> [--beat <id>] --out <dir> [--style player|impatient|explorer] [--choices '{"c2_ration":"child"}'] [--maxSec 300] [--portrait]`
  after `node tools/build.mjs --dev --tag <t>` (builds `/harness-<t>/`). It plays with the stick (no warps), taps dialogue at reading pace,
  writes `log.json` (states, anomalies: stuck / camel-slide / no-goal, console errors, triangles, draw calls) and screenshots.
- Animation gallery: `node .cache/playtest/gallery.cjs <t> <outdir>` → every humanoid × clip × 3 times, front + side, daylight, with
  `metrics.json` (head tilt from vertical, lowest leg joint above the sand).
- View PNGs with the Read tool (≤ 10 image views; prefer probes). Choice keys: c2_ration child|elder|self, c4_stranger give|refuse,
  c5_words.r1 a|b|c, c5_words.r2 a|b|c.

## Method, per item
1. **Reproduce first** with a script and record the numbers (real time where it matters: `G.state.fastText = false`, or the driver).
2. **Fix the root cause**, as small and local as the problem allows. If you find a better root cause than the evidence suggests, fix that and say why.
3. **Prove it with an automated check left in the repo** so the lead can re-run it after merging:
   - in-page: `game/harness/accept_<group>.js` — `export const assets = […]; export async function run(G, params) { return { run: async () => ({ items: { 'C4-01': { pass: true, detail: '…' }, … } }) }; }`
     run by `node tools/shot.cjs "/harness/harness.html?m=accept_<group>&test=1" --quiet --until "window.__harness && (window.__harness.ready || window.__harness.error)" --print "await window.__harness.api.run()"`
   - and/or a Playwright script `game/tools/accept_<group>.cjs` printing one JSON line `{ items: {…} }`, exit 0 only if all pass.
   Deterministic, a few minutes at most. Visual items: the check measures something objective (positions, angles, what is on screen /
   in frustum, occlusion rays, durations) — and you ALSO look at before/after screenshots yourself.
4. Re-run the neighbours your change could affect, including the existing checks of the audit round (`tools/verify_checks.sh` needs a dev
   build; it runs accept_lead, accept_review, accept_fx_combat, accept_state, accept_camera and the tools/accept_*.cjs scripts).

## Before you finish
- `node tools/build.mjs --dev --harness` clean; scene `api` → `window.__harness.api.missing` is `[]`; scene `kernel` runs without errors.
- Fast whole story on scene `play`: `await __hs.bot.runAll({ choices: { c2_ration: 'child', c4_stranger: true } })` and with
  `{ c2_ration: 'self', c4_stranger: false, 'c5_words.r1': 'c', 'c5_words.r2': 'a' }` → `mode: 'end'`, `errors: []`;
  plus a real-time run (`bot.run(N, null, { until: 'end', realtime: true, maxSteps: 150000 })`) of every chapter you touched,
  plus at least one human-like driver run of each beat you changed.
- `node tools/build.mjs` (production) and confirm the bundle contains no `new Function` and no `eval(`. Rebuild dev afterwards if you keep testing.

## Rules
- You own the files listed for your group. You MAY patch another file minimally when the root cause lives there — list each such change
  exactly (file, function, what, why). Never reformat, rename or reorder code you do not change (the merge depends on small hunks).
  New UI strings go into `game/src/ui/strings.ui.ar.js` inside a block commented `// --- <group> ---`; story text changes go into
  `game/src/content/story.ar.js` (keep the Najdi register; quote exactly).
- LEAN.md conventions apply (sim time, scope-owned promises, no per-frame allocation, four lights only, Arabic text only in string files,
  mobile first, phone budget ≤ 250k triangles / ≤ 120 draw calls on the medium tier). No new npm packages.
- **No Higgsfield generation, no credits.** Everything in phase 1 is code (and re-processing existing source files). If an item cannot be
  done well without a new generated asset, do the best code version and report what a generation would add.
- Voice dialogue is out of scope (deferred by the user).
- Work may be interrupted: keep `<ws>/NOTES.md` current (per item: reproduced? cause, fix, check); if it exists when you start, you are RESUMING.

## Final answer (short, plain text)
Per item: fixed / partial / not reproduced / declined — evidence before → after (numbers), and the command that runs its check.
Files changed (owned; others with exact description). Anything the lead must know for the merge.

---

## Group `p1_anim` — characters' bodies and animation (owns: `game/tools/assets.mjs`, `game/src/actors/humanoid.js`, `game/assets.sources.json`, its OWN `app/public/assets`; minimal patches allowed in `game/src/actors/player.js` for the held item)
- **أ١/أ٢ rest-pose mismatch.** Every clip was generated by a separate auto-rigging run; `tools/assets.mjs` `mergeClip()` copies tracks by bone
  name onto the base skeleton assuming identical rest poses. They are not: فهيد's `Head` rest rotation differs 110–120° in idle/sit/wave
  (neck 30° in run) → his head drops onto his chest; مانع's head 50–54° in idle/talk/sit/lie; مسفر/جابر ~20° on hands/forearms/toes;
  ضاري and موضي ≤ 3° on the head. Fix at the root: retarget every merged clip from its source skeleton to the base skeleton
  (per-bone rest correction from the bind matrices; rotation tracks q_t = C_parent⁻¹ · q_s · C with C = R_bind_s⁻¹ · R_bind_t; keep the
  hips translation consistent), regenerate the six humanoids into YOUR assets copy (`node tools/assets.mjs <ids> --force`), and keep LOD files valid.
  Check: head direction per clip within a few degrees of the same clip played on its own source rig; standing clips' head tilt ≤ 35°.
- **أ٣/ج٤ sitting sinks into the sand.** All `sit` clips are `Chair_Sit_Idle_M` (thighs level, shins vertical) and the code sinks the hips to
  the sand on purpose (`M.ground.sit = M.seat.sit.y + 0.2`), so 23–55 cm of the legs are under the sand; some frames bow the head to the
  knees. Make ground sitting a cross-legged Bedouin sit (تربّع) in code: legs folded and crossed in front, hips ~0.12–0.18 m above the sand,
  upright back, the upper body free for idle/talk; no leg joint below the sand on the slopes around fires (sample the terrain under the knees
  and feet). Riding (astride on a saddle, V01) must keep working. Check: lowest leg joint ≥ −0.03 m relative to the sand for every sitter
  in every chapter's seats; head tilt ≤ 30°.
- **ج٣ kneel.** Dhari's `kneel` clip is `Kneel_on_One_Knee_and_Stand` (kneels then stands up); a held kneel ends standing while the game
  thinks he is kneeling (track inspection, wolf-bite knockdown). Hold the kneeling frame (or play kneel-down then hold), and stand up only when
  the game asks. Check: hips stay low (kneeling) for the whole hold.
- **أ٥/ج١/ج٢ Dhari with the torch.** The `torch` overlay (`Torch_Look_Around`) drives the whole upper body: the free left arm sticks out
  palm-up and the torso twists; the swing (`swing` = generic two-handed `Attack`) lunges and raises/crosses both arms; the torch pokes
  through the body at odd angles. Mask the torch overlay to the right arm (+ a little spine), fix the grip so the torch sits naturally in the
  right hand away from the face, and make the swing a one-handed sweep toward the wolf (procedural or masked), readable within the 0.45 s
  window, with the left arm relaxed. Check: left hand stays near the body (distance to hip ≤ ~0.35 m) during hold and swing; torch tip
  never inside the torso; swing apex direction within ~30° of the target wolf.
- **P1-10 riding hands.** While riding, both empty hands are held up at the face (reads like shading the eyes). Put the hands on the
  saddle front / one hand holding a rein toward the head. Check: hands below the chin and in front of the hips while astride.
- **ب٢ well/acacia far LOD.** Phase-0 changed the prop LOD fallback to Permissive for meshes that do not reach ≤ 32 % seam-safe; for the
  well and acacia that welds ~53 % of triangles across UV islands (texture smear), and they switch at 22 m × tier. Restore a seam-clean
  fallback (`simplify(indices, positions, 3, target, 0.05, [])`, no gate) and regenerate only `well acacia`. Check: 0 LOD triangles crossing
  UV islands for every prop/animal LOD.
- Leave `.cache/playtest/gallery.cjs` results (before/after) for the lead and add `game/tools/accept_p1_anim.cjs` that runs the gallery
  metrics + the checks above.

## Group `p1_camera` — the camera tells the story (owns: `game/src/actors/camera.js`, `game/src/systems/director.js` dialogue hooks; minimal camera-only edits in `game/src/chapters/*.js`)
- **P1-01 (+C2-03, C3-10, C4-04, C5-09, C5-23) dialogue never frames the speaker.** Every conversation is filmed from behind Dhari; the
  speaker is hidden by Dhari's body, off-screen or tiny; only the name plate says who talks. Build a general dialogue camera: on each line
  with an on-scene speaker, an over-the-shoulder or two-shot that shows the speaker's face (occlusion-tested, no cut per line when the
  speaker repeats, gentle moves, respect chapter cinematics/cuts already active, narrator lines keep the current shot), far speakers are
  brought into frame (wider two-shot), release smoothly to the follow camera when the dialogue closes. Slower, closer framing for the few
  emotional lines the evidence names. Check: for sampled lines in every chapter, the speaker's head is inside the frustum, not occluded
  (ray test) and at least N px tall on 844×390.
- **C2-01 / C4-05** the grandfather's camel blocks the view during the march / the lead ride. **C2-02** the elder ration shot puts the lens
  inside Dhari's body (occlusion test missing). **C3-01** every star payoff puts Dhari's head over the star being explained. **C3-07** the slow
  push onto the Sheikh is cancelled by the first dialogue tap. **C5-04** in the stare Dhari's head hides Thamer. **C5-13** the epilogue falls
  back to the gameplay camera and HUD (joystick visible). **P1-11** the ride-in/dismount at the Sheikh is filmed through the acacia canopy.
  **P1-16** at the الثبات moment الوضحا is hidden behind Dhari's head. **P1-17** pulling from the far side of the well puts the camera inside it.
  **و٤** when close to the well, the camera-blocker fade ghosts the well itself and Dhari's back fills the screen during the pull: never fade
  the object being interacted with; give the pull a framing that shows hands, rope and bucket.
- Add `game/harness/accept_p1_camera.js` (and/or a tools/ script) covering these.

## Group `p1_flow` — chapter logic, fairness and progress (owns: `game/src/chapters/*.js` logic, `game/src/systems/steady.js`, `game/src/systems/survival.js`, boundary/toast logic where it lives, `game/src/world/props.js` campfire, `game/src/actors/player.js` (mount/camel guards), `game/src/content/story.ar.js` for wording the fixes need)
- **أ٤ / C4-09 camel slide in c4_collapse.** The beat kneels all camels while Dhari is still in the saddle and waits for the others to walk to
  their spots before dismounting him; if the dialogue is skipped fast, control returns on a kneeling camel and the stick drags her (22 m in
  10 s); then a 16 s play-mode gap with no objective and an unasked auto-walk. Rules: a kneeling camel never moves (player-level guard,
  everywhere); in c4_collapse dismount together with the kneel and hand control back only after the dismount; no dead gap.
- **C4-01** the crest reveal is a 5 m point trigger; riding at the glow misses it and lands in an empty Thamer camp, standing in the fire,
  objective still «اصعد الكثيب». **C4-02** following the qata reaches the real well during c4_search and the game ignores it (sends you
  440 m back): handle early arrival sensibly. **C5-01** following the scout marker walks into the camp and skips the walk under fire.
  **C5-03** Dhari can walk into the Sheikh's fire and wander off mid-conversation. **C5-05** after «الثانية ما تخطيك» the second shot lands
  behind Dhari. **C5-06/C5-07** the walk fails on a one-frame thumb slip and never says why; looking at a shooter turns Dhari and fails it
  (keep the rule, make it fair and explained). **C3-02** the Banat Nash lines disappear exactly when told to follow the pointers.
  **C3-11** you can walk during «اثبُت» into the alpha. **C3-12** alpha stare mixed signals («لوّح» label right after «نزّل الشهاب», brand stays
  raised, fail text blames a strike). **C3-06** Dhari can stand inside the campfire (no logs/stones/collider) — fix for every campfire.
  **UX-05** pausing (or a call/app switch) during a الثبات window fails the stare on resume. **C4-06 / P1-15 / C5-17** the boundary toast
  shows twice, stacked, every 6 s. **P1-02** c1_decision: in a straight play-through مسفر stays at the well and موضي at her tent (19–34 m
  away, off-screen) — gather the family. **C2-04** walking into a collider drains thirst at the running rate (use the reached speed).
  **C2-06** c2_return's first gust fires the moment control returns.
- Add `game/harness/accept_p1_flow.js` and/or `game/tools/accept_p1_flow.cjs` covering these (driver-style real-time probes are welcome).

## Group `p1_ui` — what the player reads and touches (owns: `game/src/ui/*.js`, `game/src/ui/styles.css`, `game/src/ui/strings.ui.ar.js`, `app/public/index.html` (minimal); minimal patches elsewhere only for event hooks)
- **UX-01 / P1-04** the intro voice-over and the «تجاوز» label never appear during the cinematic; both VO lines pop onto the first gameplay
  screen. Cinematic subtitles during cine, skip label visible, nothing stale after.
- **P1-05 / UX-07** the first objective's target sits behind the tutorial pill; the HUD top gets crowded on small phones.
- **UX-03** pause and ending menus cut off their last buttons on short landscape screens (568×320; a browser with its address bar ≈ 800×340).
- **UX-04** settings: half the options below the fold; a swipe that starts on a slider changes it instead of scrolling (re-check with the
  rotated stage too).
- **C2-09 / C4-11 / UX-08** choices need a 0.5 s hold but nothing says so.
- **C5-08 / UX-06** the circle's reaction to an answer disappears after ~1.7 s; failure explanations after 2.6 s and cannot be held.
- **ب١** the «أدِر الجوال» hint covers «ابدأ الرحلة» for returning players (4 title buttons wrap into two rows on upright phones; tapping the
  hint presses the button under it). Keep the title buttons on one row while the stage is rotated (or place the hint by measurement);
  check 4 buttons on 320×568, 375×667, 390×664 (Safari visible), 390×844, 412×915.
- **bark overlap** ambient NPC barks (e.g. موضي/فهيد in c1_wake) overlap the main dialogue box — no barks while a dialogue is open (queue or drop).
- **C2-18** the letterbox covers the first dialogue line after a cinematic. **C3-17** toasts freeze during dialogue and come back afterwards.
  **UX-09** chapter cards shown after a cinematic run in play mode (stick and HUD live, taps do not skip). **UX-13** the Android back gesture
  leaves the game without pausing or asking. **و٣** the top heading strip and its target triangle are hard to read at dusk (c4_search) and jitter
  while riding. **و٧** the light dialogue panel is large even for short lines (trim padding without shrinking the font).
- Add `game/tools/accept_p1_ui.cjs` (Playwright, phone contexts, trusted touch) and/or `game/harness/accept_p1_ui.js`.
