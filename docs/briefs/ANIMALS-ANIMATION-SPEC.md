# ورقة مواصفات: تحريك الجمل والذيب — Animation spec: camel and wolf

**بالعربي (للمالك):** هذي الورقة ترسلها كما هي لمصمم الحركة. فيها نموذجينا، وكل حركة نحتاجها، وطريقة التسليم. بعد التسليم أركّب
الحركات في اللعبة وأفحصها بنفسي. نفضّل مصمم واحد يسوي الاثنين، عشان يطلعون بنفس الأسلوب.

---

## Project
«هيبة الصحراء ١٨٩٩» — a third-person Bedouin adventure game for mobile browsers (three.js, WebGL2). The art style is stylized painterly
realism (hand-painted matte textures). We need our own camel and wolf models rigged and animated by hand, delivered as glTF binary
(GLB) with animation clips. The game blends clips by speed and adjusts feet to the ground in code.

## What we send you
- `camel.glb` (standing, 11,422 triangles, ≈ 2.55 m tall, ≈ 2.54 m long) and `camelsit.glb` — a different camel (its own Higgsfield
  source, not ours lying down), for reference only.
- `wolf.glb` (8,536 triangles, ≈ 1.0 m tall at the head, ≈ 1.2 m long).

## Technical requirements (both animals)
- One skinned mesh per animal, one skeleton, ≤ 60 bones, ≤ 4 bone weights per vertex. Keep the mesh, UVs and texture we send
  (small topology fixes for clean deformation are fine; stay within +15 % triangles).
- Bone names: clear and stable (e.g. `hips`, `spine_01..03`, `neck_01..03`, `head`, `jaw`, `tail_01..`, `l_front_upper`, …). Include
  one end bone per foot (`l_front_foot_end`, …) so the game can plant feet, and for the camel a `saddle` bone (or empty) on the hump
  where the rider sits.
- Facing +Z, Y up, metres, origin on the ground between the feet. Apply all transforms; no scale on bones.
- Locomotion clips **in place** (no forward root motion), seamless loops, 30 fps. One-shots start and end in a neutral pose that blends.
- Deliver: one GLB per animal with every clip inside, clip names exactly as listed below, plus the source file (.blend).
- Test in any glTF viewer (e.g. the three.js editor) before delivery: every clip plays, loops have no pop.

## Camel clips (name — loop? — notes)
1. `idle` — loop, 6–8 s — breathing, ear flicks, tail swish, slow chew, small head turn.
2. `walk` — loop — the game speed is 2.4 m/s. Lateral sequence walk, long relaxed neck sway.
3. `pace` — loop — **the camel's lateral pace («الرحرحة»): both legs on the same side move together**, game speed ≈ 7 m/s. The
   body rolls side to side, neck counter-swings. This is the main riding gait: it must read clearly.
4. `gallop` — loop — game speed 10 m/s, the full run with the neck stretched forward.
5. `turn_left`, `turn_right` — loop — turning in place at a walk.
6. `kneel` — one-shot ≈ 2.5–3 s — the real camel sequence: front legs fold to the knees first, then the hind legs, then the chest
   settles. Ends in `kneel_idle`.
7. `kneel_idle` — loop — lying down, chewing, head moves.
8. `rise` — one-shot ≈ 2.5–3 s — the real order: hind legs up first (the body tips forward), then the front legs.
9. `bellow` — one-shot ≈ 2 s — head up, mouth open, throat moves (the game plays the sound).
10. `head_down` / `head_up` — one-shots ≈ 1 s — graze or drink and back.
11. `shake` — one-shot ≈ 1.5 s — body and neck shake (after a sandstorm).
12. `panic` — loop — tossing head, side-stepping, used when wolves come near.
The rider sits on `saddle`. The saddle bone's motion must stay smooth at every gait (the rider's body follows it).

## Wolf clips
1. `idle` — loop — breathing, ears, tail.
2. `walk` — loop ≈ 1.5 m/s.
3. `trot` — loop ≈ 4 m/s.
4. `run` — loop (lope / gallop) ≈ 9 m/s.
5. `stalk` — loop — crouched, head low, slow creep.
6. `snarl` — loop — crouched, lips up, head low (the threat before an attack).
7. `lunge` — one-shot ≈ 0.6 s — leap forward with the jaws open (the game moves the body; the clip gives the pose and jaw).
8. `bite` — one-shot ≈ 0.5 s — bite and shake the head.
9. `hit` — one-shot ≈ 0.5 s — struck by a torch or a staff: flinch away, head turns, a hind leg buckles.
10. `yelp_flee` — one-shot into loop — turn and run away low with the tail down.
11. `howl` — one-shot ≈ 3 s — sit, head raised.
12. `cower` — one-shot ≈ 1 s — backs off, ears flat.
No death clip: the wolves are driven off, never killed.

## Acceptance
- Every clip listed, with these names, in one GLB per animal; loops seamless; feet do not slide in the walk, pace and trot loops.
- The pace clearly shows same-side legs moving together.
- The game team checks the delivery in the game and may ask for one round of fixes.

## In-house rig (P6-ANIMALS, phase 1) and toolchain record
Until an animator is hired, our own scripts rig, skin and key both animals: `game/tools/blender/rig_camel.py`, `rig_wolf.py` (shared
`common.py`) write `game/assets-src/animals/<id>_rigged.glb`; `game/tools/assets.mjs` (kind `animal`) ships them as `models/<id>.glb`.
No `.blend` is kept (the scripts regenerate everything). The camel's walk / pace / gallop / turns / kneel / rise are NOT clips in this
route: the game's runtime solver drives the legs and trunk (so a delivered locomotion clip would not be used without a code change);
an animator's work applies to the one-shots, idles and the upper body. The wolf's gait loops ARE clips (no wolf leg solver).

| Tool | Version used | Support end | Source |
|---|---|---|---|
| Blender as a Python module (`bpy`) | 5.3.0 (wheel `bpy-5.3.0-cp313-cp313-manylinux_2_28_x86_64.whl`, 427.5 MB) | unverified (5.3 is not an LTS line; the lead confirms) | PyPI `bpy` |
| glTF exporter in that wheel | Khronos glTF Blender I/O 5.3.43 | follows Blender | bundled |
| Python | 3.13.18 | 2029-10 (PEP 719) | python.org |
| numpy (pulled by bpy) | 2.5.5 | unverified | PyPI |
| gltf-transform (the repo's pipeline) | 4.5.1 | unverified | npm `@gltf-transform/*` |
| Node.js (the repo's tools) | 22 | 2027-04-30 (LTS) | nodejs.org |
| three.js (runtime) | r170, pinned | n/a (pinned) | npm `three` |

Install outside the repo: `python3.13 -m venv venv-bpy && venv-bpy/bin/pip install bpy==5.3.0` — the wheel's sha256 is unverified here
(the install cache is gone): record it at the next install and pin it with `--require-hashes`.
