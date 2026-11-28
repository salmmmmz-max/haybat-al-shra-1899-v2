# Brief: motion round (P6-MOTION) — every human movement from a fitting Higgsfield clip

The owner wants every movement in the game generated with Higgsfield, to a professional standard, and approved spending credits for
it. Higgsfield can only animate humans: the camel and the wolf stay code-driven in this round (an animator spec for them is in
`docs/briefs/ANIMALS-ANIMATION-SPEC.md`; out of scope here). Riding has no clip in the library, so the code-made `ride` and `sit`
stay.

Read first: the animation part of `docs/study/MOTION-SOUND-AUDIT.md`. It lists every motion's source, the 14 weak or borrowed
motions, the library candidates, and what a replacement clip must satisfy (rig, names, root motion, timing constants, layering,
weapon grip). The audit's probes (GLB clip parser, hand-speed and hips-yaw tools, raw measurements) are in
`/home/user/lw/p6_motion_tools/` (run with node from `game/` so `three` resolves).

Base: the commit that lands the sound round (the lead names it in the task). Work in main: `/home/user/haybat-alsahra-1899`. Run
tools from `game/`.

## What "done" means
1. Each of the audit's 14 weak or borrowed motions uses a clip made for that action, or is shown on screen to read correctly with
   a reason why no clip fits.
2. No clip is reused for a different action (the guard is not the parry, the get-up is not a kneel-down, the counter is not the
   opening slash, the deflect recoil is not the hit reaction).
3. Combat timing feels the same or better: hit frames match the new clips' measured contact frames, telegraphs keep their lengths,
   and the difficulty settings still hold (the existing combat and raid acceptance checks pass).
4. A look check on screen for every new clip (screenshots at key frames), with nothing broken: no foot sliding beyond today's,
   weapons stay in the hands, the rifle sits between the hands along the barrel line.

## Generation (paid — keep it tight)
- Tool: `3d_rigging` with each character's rigged GLB as `model_url`, `enable_animation: true`, `animation_action_id` from the
  library (`animation_actions`, read-only). One job per clip. The rigged GLB URLs and earlier clip jobs are in
  `docs/assets-p2-jobs.json` and `game/assets.sources.json`.
- Quote first: get the current price for one clip before the first batch (the repo's 8 credits dates from 2026-11-15).
- **Pick by looking, before paying.** Each library entry has a preview GIF reachable only from the Higgsfield sandbox
  (`sandbox_exec`: download, extract 3–4 frames with ffmpeg, return them with `image_paths`). Compare candidates for each need and
  write the choice and the reason in the notes.
- Retargeting: the humanoids share one Meshy 24-bone skeleton, and `tools/assets.mjs` `mergeClip` copies tracks by name with a
  rest-orientation correction (ch1 already gives mani dhari's `pull`). Where a clip retargeted from another character looks right
  on screen, reuse it instead of paying again. Generate on the character's own rig where hands must meet a weapon or proportions
  differ.
- **Budget cap: 230 credits for the whole round.** Read `balance` before you start and after each batch. A retry is a new job.
  Log every job in `docs/assets-p6-motion-jobs.json`: id, character, action id and name, credits, result URL, chosen/rejected and why.

## Starting clip list (you own the final list)
- Player (dhari): block impact (Block1–10), parry and perfect parry (Sword_Parry_Backward and _1–5, Two_Handed_Parry), get-up from
  the ground (Stand_Up1–10, check they start lying), dodges by direction (Stand_Dodge base/_1–_3, Roll_Dodge — pick by the stick's
  direction), a counter / finisher (Charged_Upward_Slash 221, Sword_Judgment 102, Dodge_and_Counter 93), rifle fire with body recoil
  (Side_Shot 104 if it is a long gun), a proper knockdown for the non-combat falls (Knock_Down_1 190 or falling_down 366), sword
  footwork backwards (Walk_Backward_with_Sword_inplace 687), a kick for the wolf close-quarters win (Simple_Kick 103). Use the
  already-shipped but unused `drink`, `torch`, `call` and `steady` clips where they fit (they are free).
- Raiders and leader: block impact, parry, stagger (Hit_Reaction_1 179), a sit-up / yield from lying, a proper second strike
  instead of the clipped Charged_Slash tail, `thrust` for basic raiders if the pattern table wants it, rifle fire with recoil, sword
  footwork backwards, and for the leader a war cry (Sword_Shout 101) and a charge impact.
- Other characters: a real kneel for those who now fall back to the sit (mani, fuhaid, the child, others in the audit), `run` for
  those who speed up the walk (mani, jaber, moudi, thamer) if they ever exceed walk speed, talk gestures for the speaking characters
  that have none (dhari, fuhaid, moudi, raider, leader).

## Integration
- Add clips through `game/assets.sources.json` (`models.<id>.clips.<name>`) and the asset pipeline; bump `pipe`.
- Update the code that picks and times clips: `game/src/systems/combat.js`, `game/src/actors/raiders.js`,
  `game/src/actors/humanoid.js` (FALLBACK, HOLD, `fall`, layering), `game/src/actors/player.js` (non-combat knockdowns, QTE wins),
  `game/src/actors/wolves.js` only where the player's animation is played, chapter files where a pose is chosen.
- Re-measure every timing constant the audit lists for any replaced clip (contact frame by hand speed, ±2 frames).
- Keep root motion stripped and displacements in code, as today.
- Model size: report each character GLB before and after. Keep the first-play download growth small (the player model loads in the
  `common` group).

## Checks
- New `tools/check_anim.cjs`: every clip name the code requests exists on each character that can request it; a table of action →
  clip that fails if one clip serves two different actions listed in "done" point 2; each attack's coded hit time equals the clip's
  measured hand-speed peak ±2 frames.
- Screenshots: key frames of each new clip at 844×390 (≤ 16 image views in total), and a short look at a fight, the raid's duel and a
  wolf fight.

## Rules
- Follow LEAN (`docs/LEAN.md`): draw calls ≤ 120, triangles ≤ 250k, skinned ≤ 12, textures ≤ 64 MiB, boot ≤ 350,000 B gzip-9
  (keep it at or under the sound round's boot).
- Simulation timing must not change (`tools/gate_fps.cjs`).
- Do not touch `docs/STUDY-*.md`, `docs/study/*`, `docs/GDD-1.1.ar.md`, audio, textures, or any Higgsfield website or project.
  No deploy, no commit, no push: the lead commits.
- The machine has 4 CPUs: one heavy browser job at a time.
- Before you finish, restore the build outputs: `git checkout -- app/public/index.html app/public/game.js app/public/game.css`.
- Keep notes in `/home/user/lw/p6_motion_NOTES.md`. If the file already has content, you are RESUMING: continue from it, and read
  `docs/assets-p6-motion-jobs.json` before generating anything.
- Do not report style.

## Regression set (the fix stage runs it once, on the final code)
The same set as `docs/briefs/P6-SOUND.md` (build, api, kernel, runAll ×2, verify_checks, all acceptance checks, gate_fps,
gate_budget full, gate_hitch, check_ctxloss, check_perfpanel, check_story, check_audio, unit tests, production build), plus
`check_anim`.

## Report
- Credits: balance before and after, per batch, and the jobs file.
- Each of the 14 weak motions: before (clip or code) → after (clip id and name, generated or retargeted), with the reason.
- Timing constants changed, old → new, with the measured contact frames.
- GLB sizes per character, before and after.
- Defects found or fixed, every regression with pass or fail, files changed, what is still open.
