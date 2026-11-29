# Brief: animals round, phases 0 and 1 (P6-ANIMALS) — real skeletons for the camel and the wolf the player watches

The owner wants professional motion for the camel and the wolf and has no animator: this is the engineer's job. Higgsfield cannot
rig quadrupeds, so the bodies are rigged, skinned and keyed by us with scripted Blender (`bpy`). No paid generation in this round
(0 credits). The route is decided: **Route C as revised by the critique** in `docs/study/ANIMALS-MOTION-STUDY.md` (read §0, §1.3–1.5,
§3.2–3.6 and the whole "Critique" part; where they disagree, the critique wins). This round is the critique's **Phase 0 and Phase 1**.
Phase 2 (the remaining one-shots, the wolf mouth, chapter mapping for every beat) is a later round.

Base: commit `e7d6251` (the motion round). Work in main: `/home/user/haybat-alsahra-1899`. Run tools from `game/`.
Proof of concept and probes: `/home/user/lw/p6_animals/` (`poc_camel.py`, `probe_*.py`, `bench.mjs`, `out/`). bpy 5.3.0 is installed
in `/home/user/lw/venv-bpy` (Python 3.13). The clip spec is `docs/briefs/ANIMALS-ANIMATION-SPEC.md`; the existing camel rig notes are
`docs/briefs/quadruped.md`.

## Phase 0 (no new assets; every camel and wolf benefits)
1. The `:511` freeze (study §3.6 item 6, critique "checked and correct"): crouched, cowering or circling wolves keep stepping instead of
   gliding (`wolves.js`, ch1 ridge, ch3).
2. Idle tail clock: tails move on their own clock when the body stands still.
3. Rig B knee pin during the hind stage of kneel and rise (critique M2): the carpus stays within 3 cm of the sand from front-knees-down
   until the hind legs are folded. Prove it with a sampled curve (the POC curve 0.192 → 0.437 → 0.218 m fails today).

## Phase 1
1. **Rig and skin** our own `camel.glb` and `wolf.glb` with a committed script (`game/tools/blender/*.py`), to the spec's technical
   requirements: one skinned mesh, ≤ 60 bones, ≤ 4 weights per vertex, no leg vertex weighted to another leg, named bones, a
   `*_foot_end` per foot, the camel's `saddle` bone kept rigid relative to the trunk (no hump wobble: critique M5), wolf tail separated.
   Probe the ears first (critique M10) and give them bones only if the mesh allows. Commit the scripts and the rigged GLBs, not `.blend`
   files (M11). Export with `export_anim_slide_to_zero` (Nit 1). Key only the bones each clip moves (M7).
2. **Asset kind:** reuse the humanoid animated path in `tools/assets.mjs` (skinned clone with `userData.animations`); bump `pipe`.
3. **`animal.js` (hero body)** with the per-frame order from critique H2: mixer (upper body, one-shots) → trunk from the solver (a
   one-shot may blend the trunk in by weight) → leg IK against the final trunk → saddle counter-roll after the mixer → skeleton
   update. The camel's legs, trunk, walk / pace / gallop / turns and kneel / rise come from the runtime solver on the hero body too
   (M1), plus a damped-spring chain for neck counter-swing, tail lag and ears. One tweened kneel timeline serves every duration the
   call sites pass (0.6–2.4 s).
4. **Camel clips authored in Blender** (phase 1 set): `idle`, `kneel_idle`, `head_down`, `head_up`. Rider-facing quality first.
5. **Wolf:** stride-matched gait clips (`walk`, `trot`, `run`, `stalk`) on one shared phase with timeScale from ground speed (H3, the
   `humanoid.js` precedent), and the duel clips `snarl`, `lunge`, `bite`, `hit`, `cower`. No death clip. Jaw and head only (the mouth
   interior is phase 2). Port a wolf leg solver only if the duel shows skating on screen.
6. **Rider response layer on Dhari** (H4): spine counter-rolls 50–70 % of the saddle roll, head stays level with the horizon, hips take
   the bob. The tuned ride and camera feel (M1 numbers) must not change.
7. **Static hero lists per level** (H1): each level declares its hero bodies at load — الوضحا, the player's current mount, the full
   wolves (ridge / duel, the alpha), the ch3 calf. Every other animal stays on rig B for the whole level. No slot manager, no swaps.
   Create hero bodies at level load and prewarm the skinned quadruped program (M8).
8. **Kneel speed** (§3.6 item 2): the solver timeline plays the player's own mounts at today's length; scripted beats keep theirs.
9. `docs/briefs/ANIMALS-ANIMATION-SPEC.md`: fix the `camelsit` line (it is a separate camel, Nit 4). Record the toolchain versions,
   support-end dates and sources, or mark them `unverified` (H5).

## What "done" means
- On screen at 844×390: الوضحا under the rider at walk, pace (same-side legs together, body roll, neck counter-swing) and gallop; the
  kneel (front knees first, then hind, chest settles) and the rise (hind first); the ch1 ridge wolf and the duel wolf stalking,
  snarling, lunging, biting, hit and cowering. No foot sliding beyond today's rig B, no pops at blends, the rider moves with the camel.
- Phase 0 items proven by numbers (knee pin curve, wolf steps while crouched).
- Skinned count ≤ 12 at every gate moment (the critique's table expects ≤ 9). LEAN holds: draw calls ≤ 120, triangles ≤ 250k,
  textures ≤ 64 MiB, boot ≤ 350,000 B gzip-9 and not above the motion round's 331,097 B by more than 1 KB. Report each animal GLB before
  and after and the first-play download growth.
- Simulation timing unchanged (`tools/gate_fps.cjs`); no per-frame allocations in the new code.

## Checks
- New `tools/check_quad.cjs` (node only, no browser): bone count and weights, no cross-leg weights, every requested clip exists, planted
  pads drift ≤ 1 cm inside stance on the hero body through `body.feet()` at walk / pace / gallop, pace footfall order same-side,
  kneel order front-then-hind and rise order hind-then-front, knee pin within 3 cm, wolf gait stride matches ground speed ±10 %.
- Harness contact sheets for the camel and wolf clips (`m=motion` precedent) and in-game looks at c1_calm, c1_ridge and the raid mount
  (≤ 16 image views in total).
- Owner go/no-go on the iPhone after this round (the lead asks; you prepare the shots).

## Rules
- Follow `docs/LEAN.md`. No over-engineering: no slot manager, no clip packing, no Python copy of the solver.
- Do not touch `docs/STUDY-*.md`, `docs/study/*`, `docs/GDD-1.1.ar.md`, audio, human clips, or any Higgsfield website or project. No paid
  generation. No deploy, no commit, no push: the lead commits.
- The machine has 4 CPUs: one heavy browser job at a time.
- Before you finish, restore the build outputs: `git checkout -- app/public/index.html app/public/game.js app/public/game.css`.
- Keep notes in `/home/user/lw/p6_animals_NOTES.md`. If the file already has content, you are RESUMING: continue from it.
- Do not report style.

## Regression set (the fix stage runs it once, on the final code)
The same set as `docs/briefs/P6-MOTION.md`, plus `check_quad` and `check_anim`.

## Report
- Phase 0 items before → after with numbers. Phase 1 items done, with the files.
- Bones, weights and clip list per animal; GLB sizes before and after; first-play growth; skinned count per gate moment.
- Per-frame cost of a hero body measured in the browser.
- Defects found or fixed, every regression with pass or fail, what is still open, and the shots for the owner's phone check.
