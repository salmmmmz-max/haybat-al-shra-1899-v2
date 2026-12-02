# Brief: wolf bite and hit round (P8-WOLF) — a wolf that moves like a wolf when it attacks and when it is struck

The owner looked at the animals round and said the wolf's **bite and hit reactions lack grace** (R0 page, 2026-11-29). The ridge wolf
is in the first 10 minutes of the world slice (docs/briefs/GDD-P1.md, round W0), so its attack and its reactions are part of the
owner's judgement at the slice gate. Lesson from the sound round: **no motion without a real reference**.

Base: commit `5ffe2f3`. Work in main: `/home/user/haybat-alsahra-1899`. Run tools from `game/`. Read first:
`docs/briefs/ANIMALS-ANIMATION-SPEC.md`, `docs/briefs/P6-ANIMALS.md`, the P6-ANIMALS and P7-TIMING sections of `docs/STATE.md`,
`game/tools/blender/rig_wolf.py` (the clips are authored procedurally: `snarl`, `bite`, `lunge`, `hit`, `cower`, gaits),
`game/src/actors/animal.js` (hero body; `lunge`/`hit`/`cower` split into lower + upper layers; `bite` upper; the crowd body's hop;
P7 contact markers `bark` and `bite`), `game/src/actors/wolves.js` (duel and waves, the swing rule, telegraph, repelled lunge → `hit`,
landed lunge → `bite`, grapple, kick win, jambiya yelp-and-run, flee).

## Work
0. **References first.** Find real footage and stills of wolves (or close canids) lunging, biting, being struck, falling and fleeing:
   documentaries, research and gait studies, public-domain plates (for example Muybridge's animal locomotion plates on Wikimedia
   Commons), motion-reference collections. They are for **viewing and measuring only**: never copy, trace, rotoscope or ship any of
   it. Per reference, write in the notes: source URL, licence or "viewing only", and measured timings (gather, push-off, flight,
   contact, head shake, landing, recovery) and key poses (spine arch, head–neck line, ears, tail, leg order). Report hosts the
   network blocks. Turn them into a reference sheet with target timings and ranges.
1. **Lunge and bite.**
   - Anticipation: weight back, hind legs coil, head low, 0.15–0.25 s or as the sheet says.
   - Push-off from the hind legs, front legs reach. In flight the head and jaws lead the body.
   - The jaw opens ahead of contact and closes **on** contact, with a short pull and a head shake of 2–3 decaying cycles.
   - Landing absorbs front then hind, and a recovery step back.
   - Keep the P7 markers aligned: the lunge's `bark` (jaw opening) and the bite's `bite` (jaw closing) stay on their sounds
     (check_sync rows D5, D6).
2. **Hit reaction.**
   - Directional: away from the blow's side. If `wolves.js` does not pass the side, add it from the swing direction.
   - A sharp head snap and a spine curl away (a C-shape); the near hind leg buckles; the weight drops; a quick recovery or a stagger
     of 1–2 steps. The yelp sits on the head snap (D8).
   - The driving (second) hit is heavier and leads into the flee.
3. **Driven off and flee:** turn on the haunches, tail tucked, ears back, into the gallop gait; no pose pop.
4. **Kick win and jambiya:** the shove off Dhari and the yelp-and-run read as a body thrown and recovering, not a slide.
5. **Secondary motion:** ears, tail, head stabilisation, overlap and follow-through; no paw slide on planted contacts.
6. **Open defects from P6-ANIMALS:** the hind thigh stretches 9–11 cm at full stride (target ≤ 2 cm: weights or bone lengths in
   `rig_wolf.py`); sideways paw slip on the ridge (0.95 m/s) and the duel orbit (1.08 m/s) (target: planted pads slip ≤ 3 cm).
7. **Keep:** clip names, the events and marker API, rim and crowd wolves (instanced) unchanged, and **gameplay timing unchanged**:
   telegraph time, impact time and the swing WINDOW (0.6 s) stay exactly as they are; only the poses inside those times change.

## Measure from ground truth (not from the clip's own model)
- Bones from the game in the headless harness: pad slip during planted phases, thigh stretch, jaw closure time against the bite
  sound's start + peak delay (≤ 20 ms), head speed peak at contact, root height through the leap.
- Each motion against the reference sheet: timings within ±20 %.
- Visual: contact sheets at 844×390.

## Owner page (the fix stage prepares it; the lead publishes)
Before/after MP4s at 844×390, normal speed and 0.5×, **A = 5ffe2f3, B = new**, audio muxed from the game's own sound schedule
(reuse `/home/user/lw/p7_timing/fix/ab_capture.cjs` and `ab_make.cjs`): ridge lunge and bite on Dhari, a repelled lunge (hit), the
second hit into the flee, the kick win shove, the jambiya yelp-and-run. Files under `/home/user/lw/p8_wolf/ab/` with `index.json`.

## What "done" means
- The reference sheet exists with sources and numbers; every motion matches it within ±20 %.
- check_quad, check_anim and check_sync pass (D5, D6, D8 within 20 ms); thigh stretch ≤ 2 cm; planted pad slip ≤ 3 cm.
- accept_* pass (incl. c1_ridge, c3_wolves, the raid), gate_fps, gate_budget; story boot ≤ 335,000 B and ≤ base + 1,024 B (clips live
  in the GLB and lazy chunks, not boot); report the wolf.glb size change (239,644 B today).
- No per-frame allocations in new code.

## Rules
- Follow `docs/LEAN.md`. 0 credits, no paid assets, no new audio. No commit, push or deploy: the lead commits after the owner approves.
- One heavy browser job at a time (4 CPUs).
- Before you finish, restore the build outputs: `git checkout -- app/public/index.html app/public/game.js app/public/game.css`.
- Notes in `/home/user/lw/p8_wolf_NOTES.md`. If the file already has content, you are RESUMING: continue from it.
- Never invent results; mark anything unverified. Never write an AI model name into a file.

## Regression set (the fix stage runs it once, on the final code)
The P7-TIMING set: the P6-MOTION set + check_quad + check_anim + check_audio + check_sync.

## Report
Per motion: before → after numbers against the reference. Defects fixed. Files changed. Every regression with pass or fail. What is
still open. The A/B files for the owner.

## Ridge reversal and W0 rig measurements, 2 December 2026

The wolf now keeps one shoulder toward Wadha as it paces, then backsteps along its existing arc. Previously the script requested a 103° turn at each change of direction, when ground speed was zero. The crowd fallback uses its existing turn. In the player’s shot the farthest heading change in any 100 ms around the first reversal fell from 35.56° to 1.83°. The wolf occupied the same world positions at all 46 paired samples through the cut to the duel. [Matched chapter capture](../reviews/story/wolf-ridge-turn.mp4)

The first 4.6 seconds of the video use the story camera. The next 4.6 seconds replay the same encounter from the side. The upper panel shows the previous turn and the lower panel shows the backstep. Both runs used seed 71, the standard pace and the same 640 × 360 touch viewport. The reversal occurs about 2.2 seconds into each view.

From `game/`, run `node tools/measure_wolf_gait.mjs`. The probe measures 2,137 triangle edges around the two thighs against their neutral, skinned lengths. It samples the mesh at 20 Hz and the toes at 60 Hz for 16 seconds after a two-second warm-up on level sand. Each planted distance is the farthest a toe travels horizontally from the start of its completed stance, using the dominant clip’s authored contact phases. The two ridge rows use chapter one’s 1.22 scale. The remaining rows use the unit-scale rig.

| Motion | Maximum added thigh edge length | Completed stances | Median / p95 / worst planted travel |
|---|---:|---:|---:|
| Ridge, previous turn | 8.39 cm | 94 | 0.68 / 33.43 / 43.04 cm |
| Ridge, backstep | 7.78 cm | 96 | 0.52 / 6.20 / 27.09 cm |
| Steady run at 8 m/s | 6.43 cm | 185 | 1.25 / 3.98 / 5.01 cm |
| Duel orbit at 4.4 m, clockwise | 4.37 cm | 145 | 0.61 / 1.53 / 1.63 cm |
| Same orbit, counterclockwise | 4.79 cm | 145 | 0.60 / 1.44 / 1.57 cm |

| Direction at the start of a ridge stance | Previous p95 / worst | Backstep p95 / worst |
|---|---:|---:|
| Outward along the arc | 27.03 / 34.89 cm | 6.20 / 6.92 cm |
| Returning along the arc | 34.58 / 43.04 cm | 5.74 / 27.09 cm |

`check_quad` passed all eight groups and `check_anim` passed clip naming, distinctness and timing. In the browser duel, 137 of 137 paw sounds matched their clip markers within 9 ms. The four lunge barks and one bite matched at 0 ms, and four hit yelps matched within 16 ms (`check_sync --only wolfduel`).

The 3 cm ridge paw and 2 cm thigh targets remain open. The hip-to-stifle joint distance varied by at most 0.0001 mm. The observed stretch comes from the weighted surface. On a disposable copy of the Blender rig, spreading the transition from inner thigh to pelvis reduced the maximum added edge length from 6.43 to 3.93 cm in the unit-scale run. The release still uses the original asset. The owner’s iPhone review remains open. The lateral gallop sequence in Muybridge’s plate 710 provided a reference for the thigh folding under the flank and extending behind the torso. [Wellcome Collection, *A dog running*, plate 710](https://wellcomecollection.org/works/dwhs639n)

At revision `297cca6` the worst returning right-hind stance stays on the same stalk clip for all 43 frames. Sixteen sole vertices travel 1.65 cm while the lowest remains within 1 cm of the sand. At the leg’s reach limit the sole lifts early, up to 5.09 cm above the sand. A trial adjustment shortened the total travel but increased the near-ground scrape to 8.35 cm. The next rig test is an earlier recovery lift, measuring both the grounded travel and the height with the same vertices and clock. [Stance measurements and trial](../reviews/story/wolf-ridge-stance.json)

### Ridge encounter from the story menu

The comparison starts from a chapter-one checkpoint and a tap on «أكمل الرحلة». In the previous release, the camera gave control back at 4.283 s. During the opening backstep, the gait clock ran backwards and the wolf generated no paw sounds. The first forward paw sounded at about 2.99 s. The isolated level-ground probe and the story cut also differed in the gait they played. The encounter had requested a crouch while the wolf was hidden. Showing the pooled actor cleared that request, and the on-screen wolf walked upright.

The reference for ground support was a trailing hind paw in Yellowstone National Park’s *Wolf b-roll footage*. In the 30 fps recording the paw stays in the same snow depression from frames 1090 through 1096 (36.340–36.540 s) as the pelvis advances. By frame 1100 (36.674 s) it is clear of the depression. Snow obscures the exact toe-off. This one stride provided a visual reference for support and release. The park marks the footage public domain. Only the game’s own images and sound are included in its comparison. [National Park Service recording](https://www.flickr.com/photos/yellowstonenps/49531659432/) · [Viewed copy](https://commons.wikimedia.org/wiki/File:Wolf_b-roll_footage.webm)

### Reproducing the hindquarter skin

The new paint distributes the existing mesh between the pelvis and the hind legs. The source GLB changes only the joint indices and weights. The project’s Blender authoring script reads the same paint on export. To apply it to the previous uncompressed rig while preserving its original animation bytes, run `python3 game/tools/blender/wolf_hind_weights.py input.glb output.glb` from the repository root. The helper checks all 960 neutral positions, including vertices duplicated at UV seams. The optimized hero asset grows from 298,596 to 299,244 bytes. Its distant mesh stays byte-identical. [Painted weights](../../game/assets-src/animals/wolf_hind_weights.csv) · [Blender entry](../../game/tools/blender/rig_wolf.py)

### Ground contact in the chapter-one camera

The wolf now takes its crouch after becoming visible and enters the arc at its actual speed. A forepaw keeps its ground contact as the stalking gait fades through the turn. A hind paw takes a 0.25 s recovery step when it trails far enough to lose support during the reversal. Which paw steps depends on the opening stride. The fixed review stride below completed the turn on its usual stalking footfalls.

Both pairs below start from «أكمل الرحلة» and follow the same 4.283 s camera path. The film uses the initial stride drawn during an ordinary title visit (0.06029834132641554). A second pair uses the repeatable review stride (0.346266642678529). Within each pair the starting stride is identical. The browser sampled 16 vertices on each sole and the sand beneath each at 60 Hz. Travel is horizontal displacement of the sole centre from the start of a continuous window.

| Story-camera measurement | Film before | Film after | Review stride before | Review stride after |
|---|---:|---:|---:|---:|
| Authored contact windows exceeding 3 cm | 6 of 20 | 3 of 28 | 8 of 19 | 5 of 27 |
| Worst travel during those windows | 13.28 cm | 7.03 cm | 9.47 cm | 4.98 cm |
| All 16 vertices at most 1 cm above sand, worst travel in the first 0.67 s | 37.22 cm | 3.90 cm | 24.86 cm | 4.98 cm |
| Same surface measurement over the entire cinematic | 37.22 cm | 17.25 cm | 24.86 cm | 11.71 cm |

An authored window requires three or more consecutive samples with the dominant gait weighted at 0.60 or more, the foot in its authored stance and the lowest sampled vertex at most 1 cm above sand. The all-vertex measure also includes swings and transitions between gaits. The residual in the updated film is at the right hind paw around the reversal. Its median surface sample was 0.06 cm below the sand. **The 3 cm paw target remains open.**

On the flat 16 s ridge stress path, the final rig’s worst authored toe travel was 6.50 cm and the largest thigh edge length increase was 3.64 cm. Both were sampled at 60 Hz on the chapter-scale rig. Across 2,137 thigh edges in all 256 frames of the owner film’s cinematic, the maximum extension was 7.41 cm before and 3.74 cm after. On the exact updated poses, replacing the old weights with the updated paint reduced it from 7.56 to 3.74 cm. **The 2 cm thigh target remains open.** [Ground-support reference from Yellowstone National Park](https://www.flickr.com/photos/yellowstonenps/49531659432/)

The owner film uses the 844 × 390 story view. The previous encounter has eight audible paw strikes before control returns, the first peaking at 2.775 s. The update has 18, the first at 0.274 s. Its nine backward contacts produce eight strikes under the existing 80 ms rule for close pairs. In the updated take, the left hind recovery lands at 2.567 s and the decoded paw sample peaks at 2.572 s. It plays the previous encounter for 4.60 s, then the updated encounter for 4.60 s, each with its own stereo game mix. The last 9.20 s show both side views together at half speed, with the audio muted. [Watch the comparison](../../app/public/reviews/wolf-ridge.mp4)

From `game/`, the following commands reproduce the film’s starting stride and compare the skinned geometry to the browser trace. For the second table pair, replace the capture’s `--phase` argument and value with `--reference-stride` and omit the phase from the measurement command.

```sh
node tools/build.mjs --dev
node tools/capture_wolf_ridge.cjs --phase 0.06029834132641554 --movie --soles --out .cache/ridge-review
node tools/capture_wolf_ridge.cjs --phase 0.06029834132641554 --movie --mix --out .cache/ridge-review
node tools/measure_wolf_gait.mjs --ridge-scene --phase 0.06029834132641554 --reference .cache/ridge-review/trace.json
node tools/measure_wolf_gait.mjs --check-ridge-contact --hz 60
```
