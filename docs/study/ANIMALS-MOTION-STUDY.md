# Camel and wolf motion: engineering study and critique (2026-11-28)

Decision (lead): Route C as revised by the critique: a fixed hero list per level (الوضحا, the player mount, the full wolves, the ch3 calf) with skinned bodies rigged in Blender by script; locomotion, turns and kneel/rise stay on the runtime solver (rig B, with a knee pin added first); authored clips for the one-shots and idles; wolf gait clips with stride-matched speed; a rider response layer on Dhari; every other animal stays on rig B. Phases 0, 1, 2 as in the critique, with an on-phone check after phase 1.

---

# P6 animals: how the camel and the wolf get professional motion

Engineering study, 2026-11-28. The repo was only read: `/home/user/haybat-alsahra-1899`, with `docs/briefs/ANIMALS-ANIMATION-SPEC.md` read from `/home/user/haybat-al-shra-1899-v2`, the only copy that has it. No repo file was edited, nothing was built, and no browser job ran. All probes ran outside the repo, under `/home/user/lw/p6_animals/` and in the throwaway venv `/home/user/lw/venv-bpy`.

---

## 0. The decision in one paragraph

**Recommendation: Route C (hybrid).**
- Rig and skin our own camel and wolf meshes in Blender with scripted `bpy`.
- Author all 26 spec clips there as keyframes, generated from the gait tables and from hand-set key poses, with secondary motion baked in. Export one GLB per animal.
- At runtime:
  - Up to **4 "hero" animals** play the clips as `SkinnedMesh` + `AnimationMixer`: the ridden camel, the duel / lunging / alpha wolves, and any camel acting in a beat near the camera.
  - The legs of every moving animal stay on the planted-pad solver we already have (rig B), whichever body it has.
  - Every other camel keeps today's rig B shader body (0 skinned meshes). Still camels are frozen into baked poses.

**Measured numbers behind it:**

*Toolchain*
- `bpy` 5.3.0 installs in 35 s and imports in 0.6 s. Its glTF exporter works.
- One scripted run rigs, skins and authors 3 clips on our real camel mesh in **6.7 s**:
  - 35 bones; 0 of 2,292 leg vertices carry another leg's bones; ≤ 4 influences per vertex.
  - The pace shows same-side couplets.
  - The kneel puts the front knees down at 0.73 s and the hind at 1.9 s.
  - A planted pad drifts **≤ 3.5 mm** inside stance in three r170, sampled 256 times per stride.

*CPU per frame* (node + three r170 on this VM)
- A skinned animal (mixer with 2 blended loops + `skeleton.update`) costs **0.015–0.034 ms**.
- A rig B camel costs 0.005–0.022 ms.
- At the project's ×2.2 mid-phone calibration, 4 heroes add **≈ 0.15–0.35 ms**.

*Skinned meshes*
- Hero slots = min(4, 12 − humans in view), so the count can never pass 12.
- Making every animal skinned (Route B) reaches **13–15 at five moments**: raid wave 3, raid duel, raid return, ch4, ch5 signal.

*Download*
- The camel GLB grows from 172 KB to ≈ 355 KB with clips packed, and the wolf from 120 KB to ≈ 230 KB.
- `camelsit.glb` (166 KB, a different camel) can be dropped for a baked kneel of our own camel. Net growth ≈ +125 KB over both models.

*Effort:* ≈ 21–24 lead-engineer days. Phase 1 (≈ 9 d) delivers the ridden الوضحا and the duel wolf.

---

## 1. Facts

### 1.1 What was run (reproducible, outside the repo)

| Probe | File | Result |
|---|---|---|
| bpy install + import | `/home/user/lw/venv-bpy-install.log` | **PASS** (details in §4) |
| Mesh topology | `p6_animals/probe_import.py` | Camel: 8,110 verts, 11,422 tris, 200 UV-seam islands. Wolf: 5,859 verts, 8,536 tris, 154 islands. Weights must be position-based (seam-safe) or computed on a welded copy. |
| Camel landmarks | `p6_animals/probe_slices.py` | Neck rises from (y −0.5, z 1.35) to (y −0.83, z 2.0) in Blender axes, forward = −Y. Head 2.1–2.5 m. Tail z 0.73–1.66 m. |
| Wolf landmarks | `p6_animals/probe_wolf.py` | Front and hind legs separate up to 0.45 m and merge into the trunk by 0.50 m. The tail hangs to 0.17 m, right behind the hind legs, so weights must split tail from hind legs. |
| Mouths | `p6_animals/probe_mouth.py` | A vertical ray through either muzzle crosses the surface 2 times. **Both mouths are closed solids with no interior.** |
| Rig + skin + clips POC | `p6_animals/poc_camel.py` → `p6_animals/out/` | §1.5 |
| Pipeline compression | `p6_animals/compress.mjs` | The repo's own gltf-transform 4.5.1 + meshopt v0 steps. Sizes in §1.5. |
| three r170 decode, drift, CPU | `p6_animals/bench.mjs` | §1.5 |

### 1.2 Animals on screen, per chapter and beat

Distances are from the player or camera, as the scripts place them. "Humans skinned" is the gate's measured maximum (`game/.cache/gate/scenes.json`) where the gate has that moment.

| Chapter / beat | Camels: who, doing what, how far | Wolves | Ridden | Humans skinned |
|---|---|---|---|---|
| Cold open (`ch0.js:106`, `:220`) | الوضحا kneeling and frozen, ≈ 3 m behind the start. 2 static `camelsit` props at the L3 well (`levels.js:94`). | – | – | 8 (cine) |
| ch1 `c1_scream` | الوضحا (standing, then bolts); the calf in the pen (`ch1.js:236`); 3 `camelsit` props (`levels.js:33-34`) | – | – | ≈ 5 |
| ch1 `c1_chase` | الوضحا at 6.6–6.8 m/s (`ch1.js:365`, `:371`), kept 24–32 m ahead (`ch1.js:362`). Far, moving fast. | – | – | 1 |
| ch1 `c1_ridge` | الوضحا on the ledge, 3–5 m | 1 full wolf (×1.22, `ch1.js:873`): circles her at 3.1 m (`ch1.js:533`), then the duel at 4.4 m (`wolves.js:446`) | – | 5 |
| ch1 `c1_calm` / `c1_ride` | الوضحا near: panic (`ch1.js:603`), head down (`:640`), kneel 1.2 s (`:658`), mount; then pace 7 / gallop 10 m/s. The calf follows (`ch1.js:721`). | – | الوضحا (player) | ≈ 3–5 |
| ch2 `c2_march` | 4 pack camels at 4.5 m spacing (`caravan.js:142`) behind الوضحا, so at 4.5 / 9 / 13.5 / 18 m. Two carry riders (`ch2-lib.js:72-75`). The calf follows at 5 m (`ch2-lib.js:139`). Moving 1.7–2.9 m/s (`caravan.js:276`). **6 camels.** | – | الوضحا, caravan0 (mani), caravan2 (moudi) | ≈ 5 (not a gate moment) |
| ch2 `c2_ration` / `c2_wall` / `c2_storm` | Kneel ring r = 5.5 m. `kneelAll` 0.7 s apart (`caravan.js:224`), `riseAll` 0.5 s apart (`:239`), shake / raiseHead (`ch2.js:321`). The calf flees 70 m (`ch2.js:348`). 6 camels, near. | – | – | 4 |
| ch3 night camp | 4 camels kneeling on a 9 m ring (`ch3.js:57`, `:233-238`). The calf stands as the wolves' target (`ch3.js:240-242`). | 5–6 rim silhouettes: 1 instanced mesh, 0 skinned, on a 12 m arc around a point 4 m north of the fire (`ch3.js:66`, `:70`; `wolves.js:372`). 1 lent full wolf for each telegraph / lunge. The alpha (×1.3) walks in to 6 m (`wolves.js:509-526`). **≤ 2 full wolves at once.** | – | 4 |
| Raid `r_pursuit` | camelA (player) at a gallop; camelB with مسفر follows at up to 11 m/s (`raid.js:405`) | – | camelA, camelB | – |
| Raid `r_rifle` | The herd of 5 walks with two drivers (`raid.js:251`), ≈ 12–20 m off. camelA/B kneel near. **7 camels.** | – | – | – |
| Raid `r_wadi` / `r_duel` | Herd of 5 standing at the hold (`raid.js:261`) + camelA/B kneeling + the leader's camel (`raid.js:268`). **8 camels.** | – | – | 7 (wave 3) / 5 (duel) |
| Raid `r_return` | Caravan of 5–6 (`raid.js:659`, `:670`) behind the ridden الوضحا + camelB with مسفر at 7 m (`raid.js:662`). Moving at 2.6 m/s. + the calf kneeling at the camp. **8–9 camels.** | – | الوضحا, camelB | up to 5 (not a gate moment) |
| ch4 | Caravan of 5, four with riders, behind the ridden الوضحا + the calf (`ch4.js:136-140`). All kneel at the collapse (`ch4.js:413-415`). **7 camels.** | – | الوضحا + 4 | 6 |
| ch5 | الوضحا kneeling on the crest (`ch5.js:220-221`). At dawn: the calf + 3 pack camels at the well (`ch5.js:189-192`). جابر rides in on jcamel at 4 m/s and it kneels (`:526-533`). `c5_signal` cine: 4 camels at the halted caravan (`:578-579`), who then walk in (`:604`). | – | jcamel (جابر) | 8 |

**Worst moments**
- Camels: **8–9** (raid wadi / duel / return), 7 (ch4, raid rifle), 6 (ch2).
- Full wolves: **2**, plus 5–6 silhouettes. Wolves are never more than 2 full bodies.
- The two camel peaks that move as a string (`r_return`, `c2_march`) are **not** among the gate's 8 moments (`tools/gate_budget.cjs:37-45`).

**Budgets today** (gate maximum over the 8 moments):
- calls 65 / 120
- tris 224k / 250k (`c4_collapse`)
- **skinned 8 / 12** (cold open, c5_signal)
- textures 29.4 / 64 MiB

Animals currently add 0 skinned meshes and 1 draw call each (`quadruped.js:2-3`).

**If every animal in the scene were skinned** (upper bound: humans + camels + wolves that can be in view):

| Moment | Humans + animals | Total |
|---|---|---|
| raid wave 3 | 7 + 8 | **15** |
| raid duel | 5 + 8 | **13** |
| raid return | 5 + 9 | **14** |
| ch4 | 6 + 7 | **13** |
| c5_signal | 8 + 4–5 | **12–13** |
| ch2 march | 5 + 6 | 11 |
| ch3 | 4 + 5 + 2 | 11 |

The budget is ≤ 12 (`docs/briefs/quadruped.md:14`, `tools/gate_budget.cjs:34`).

### 1.3 Current camel rig ("rig B") against the 14 camel clips

Rig B lives in `quadruped.js:11-31` (header), `:99-122` (shader), `:130-176` (landmarks) and `:297-448` (solver).
- Mechanism: 4 joints per leg, about rest pivots measured on the mesh. Pads are planted in world space by IK. There are 3 gaits on one phase, with a spring-mass trunk.
- Above the legs it has: one neck pivot (pitch + yaw + stretch), a sine tail (`quadruped.js:87-98`) and a **rigid trunk**.
- It has no jaw, ears, spine, or hump.

| Spec clip | Now | How (file:line) | Missing for "professional" |
|---|---|---|---|
| `idle` | partial | Head sway ±0.015 rad (`quadruped.js:447`). Feet step back under her (`:302-318`). Random raiseHead / lowerHead / shake / turn (`camels.js:12`, `:94-101`). | Breathing, ear flicks, tail swish (the tail sine follows the stride phase, which does not advance when idle: `:393`, `:96-97`), chewing |
| `walk` | **good** | 4-beat lateral sequence, offsets [.15, .65, 0, .5] (`:43`), planted pads (`:297-344`), nod twice per stride (`:446`) | Neck sway, spine, tail lag |
| `pace` | **good** | Same-side couplets [.04, .54, 0, .5] (`:43`), roll ±3.9° (`:402`), spring-mass bob (`:397`), saddle counter-roll (`:435`) | Neck counter-swing (head yaw comes only from turning and look-at, `:443-445`) |
| `gallop` | partial | Transverse [.38, .48, 0, .10] (`:43`), pitch ±5° (`:405`), neck pump (`:446`) | Spine flex, stretched neck pose |
| `turn_left` / `turn_right` | partial | Standing turn: feet step back one front and one hind at a time (`:306-316`). Walking turns: predicted landing spots (`:333-337`). | A neck lead into the turn beyond the yaw-rate term (`:444`) |
| `kneel` | partial, order **right** | Front folds first, then hind (`:486`); fold angles (`:252-259`). **Defect (POC port of this exact maths):** the front carpus joint rises from 0.19 m to 0.44 m off the sand while the hind folds (t 1.0–2.0 s). The fold is a fixed angle blend while the trunk pitch changes. | Knees that stay planted; the chest settling |
| `kneel_idle` | ✗ | Kneeling camels are frozen (`ch0.js:220`). Resting herds are the static `camelsit` prop (`levels.js:33-34`, `:94`), a different camel model. | Chewing, head moves |
| `rise` | partial, order **right** | Hind first, nose tips down (`:487`, `:413`) | Weight shift, the push |
| `bellow` | ✗ | Only `raiseHead` + sound. No jaw, and the mouth mesh is closed (§1.1). | Jaw, mouth interior, throat |
| `head_down` / `head_up` | partial | `lowerHead` / `raiseHead` = target neck pitch 0.95 / −0.28 rad, damped 4/s (`:499-500`, `:441`). The neck bends about one pivot; the head never rotates on the neck. | Neck chain, head-on-neck rotation, graze / chew |
| `shake` | weak | Whole-trunk roll `sin(38k)·(1−k)·0.07` for 0.9 s (`:496`) | Neck and head shake, skin |
| `panic` | ✗ | Scripts alternate raiseHead / shake (`ch1.js:603`). Flee is a straight run at 5.2 m/s (`camels.js:52`). | Head toss, side-steps, a loop |

### 1.4 Current wolf rig against the 12 wolf clips

The wolf uses the old shader rig:
- One hip swing + one knee flex from a single phase. The phase speed comes from pendulum geometry (`quadruped.js:513-531`). The shader is `QUAD_VERT` (`:66-86`).
- **No planted feet.**
- Poses are squash / stretch / hop / head-pitch tweens (`:494-498`). Hits and flights are whole-body rolls and lifts in `wolves.js`.

| Spec clip | Now | How (file:line) | Missing |
|---|---|---|---|
| `idle` | weak | Bob ±6 mm (`quadruped.js:523`), head sway | Breathing, ears, tail |
| `walk` | weak | Diagonal pairs [0, .5, .5, 0] (`:46`), so the walk is a trot pattern. Feet slide (no IK). | 4-beat walk, planted feet |
| `trot` | partial | Same diagonal at 4 m/s (runK ≈ 0.12) | Planted feet, flight phase |
| `run` | weak | Offsets [0, .12, .5, .62] (`:46`), a transverse pattern with a rigid trunk | Rotary gallop, **spine flexion** (the canine gallop's defining motion) |
| `stalk` | weak | `crouch` = vertical squash of the legs to 22 % (`:82`, `:494`). **Defect:** `speedCur` is forced to 0 while squash > 0.3 (`:511`), so a crouched wolf glides without stepping. This hits the ridge wolf circling (`ch1.js:539` + `:529-537`) and the lent wolf closing in during its telegraph (`wolves.js:178`, `:295`). | Bent joints, creeping steps |
| `snarl` | weak | Head pitch 0.3 + a 2 cm shake (`:497`) | Lips, jaw (closed mouth mesh) |
| `lunge` | partial | Legs splay ±0.85 rad, hop (`:495`); the arc comes from `wolves.js:320` | Jaw open, reach |
| `bite` | ✗ | The lunge pose + the snarl shake (`wolves.js:337`) | Bite and head shake |
| `hit` | weak | Whole body rolled ±1.0–1.2 rad and lifted 0.4 m (`wolves.js:348`, `:487`) | Flinch, head turn, buckled hind leg |
| `yelp_flee` | weak | Position tween + roll. After a repel the pose is `cower` (squash 0.75, `wolves.js:329`), so **the legs are frozen while it flees** (same `:511` rule). | Low run with the tail down |
| `howl` | partial | Neck pitch −0.95 (`:498`) | Sit, head-on-neck, jaw |
| `cower` | weak | Squash 0.75 + head down (`:494`). After a repel in the duel the squash stays (`wolves.js:485-487`) and the wolf circles without stepping (`wolves.js:460`, `:445-457`). | Ears flat, backing steps |

Rim silhouettes:
- The "trot" is a z-offset plus lift of the vertices below 0.42 m (`wolves.js:102-104`). The lower legs slide; nothing rotates.
- That is enough for black shapes at 12 m at night (`ch3.js:70`).

*The `:511` defects come from reading the code; I did not check them on screen.*

### 1.5 Proof of concept: rig, skin, clips, export, decode (our camel, scripted bpy)

`p6_animals/poc_camel.py`:
1. Imports the raw source `game/.cache/raw/camel.glb` (read-only) and normalises it as the pipeline does: 2.55 m, on the ground, centred, facing +Z.
2. Builds **35 bones (33 deform)**:
   - root, hips, spine_01–03, neck_01–03, head, jaw, tail_01–04, saddle;
   - per leg: upper, lower, cannon, foot, foot_end.
   - Each leg joint sits exactly on rig B's measured pivots.
3. Weights:
   - Legs use rig B's joint masks × rig B's `aLegW`, so they deform the way p4_move already reviewed.
   - The body uses inverse-distance weights.
   - The saddle region is rigid on spine_02.
4. Authors `walk` (2.4 m/s), `pace` (7 m/s) and `kneel` from a Python port of rig B's own solver: `solve`, the gait tables, the trunk and the fold.
5. Measures, writes silhouettes and exports the GLB.

**Results** (`p6_animals/out/poc_report.json`):

*Weights*
- 0 cross-leg vertices out of 2,292 leg vertices; max 4 influences.

*Locomotion*
- `walk`: stride 2.0 m, 1.2 Hz, duty 0.47.
- `pace`: stride 3.73 m, 1.875 Hz, duty 0.33.
- At the keys, a planted pad drifts **8.6 mm (walk) and 5.5 mm (pace)**, with pad height error ≤ 2.4 mm.
- The pace has 2 frames where the IK clamps at full reach.

*Kneel*
- Front carpi reach their final height at **0.73 s**, hind stifles at **1.9 s**; the saddle drops 2.13 → 1.14 m.
- Curve: `out/kneel_curve.txt`.
- The same curve exposes rig B's knee lift during the hind stage (§1.3).

*Silhouettes*
- `out/pace_side.png`: 6 phases; the near-side legs move together.
- `out/kneel_side.png`: 6 stages, front first.
- The tail needs a gravity / ground constraint in the kneel. That is an authoring detail.

*three r170 decode* (`bench.mjs`)
- The meshopt-v0 GLB with int16 rotations loads in `GLTFLoader` with `MeshoptDecoder`: 3 clips, 34 tracks each, 33 bones.

*Drift at runtime*
- Inside stance: **≤ 1.7 mm** at 64 samples per stride, **≤ 3.5 mm** at 256.
- Worst sample: 51–63 mm, at the touchdown instant of `l_front`. Its touchdown offset (0.04) falls between a swing key and a stance key (keys are 1/16 of the stride apart).
- **Rule:** contact events must sit on key frames. Even then, the runtime foot lock is needed for blends, turns and slopes.
- 60 fps keys halve the worst case (63 → 32 mm). That is not needed once the rule above holds.

*Pipeline gotchas found*
- Blender exports the first key at frame 1 (t0 = 1/30 s). Without a time shift, every loop holds its first pose for one frame: the pace clip is 0.567 s long for a 0.533 s stride.
- The scene fps must be set explicitly (Blender's default is 24).
- The bpy wheel lacks the Draco and meshopt bridges. Not needed: the repo's gltf-transform does the compression.

*Sizes* (repo steps: dedup, prune, quantize 14/10/12, meshopt v0; textures excluded because the shipped texture is reused)

| Part | Bytes |
|---|---|
| Static geometry | 128,664 B |
| + skin (JOINTS / WEIGHTS) | **+35,672 B** |
| + 3.87 s of clips, int16 rotations, no resample | **+65,160 B** |

- Clip binary is ≈ **4.3 KB per clip-second**. Each clip's JSON is ≈ **15.6 KB** (34 channels, accessors with min / max).
- dhari's 22 clips carry 281 KB of JSON for the same reason.
- `resample(0.001)` does not help procedural curves: every key is non-linear.

*CPU per frame* (node 22, three r170, this VM, two runs)

| Animals | Skinned (mixer, walk + pace blended, `skeleton.update`) | Rig B (`quadruped.js` imported read-only, stub G, 7 m/s) |
|---|---|---|
| 1 | 0.018–0.026 ms | 0.024–0.063 ms |
| 4 | 0.060–0.091 ms | 0.035–0.090 ms |
| 8 | **0.122–0.200 ms** | **0.040–0.096 ms** |
| 12 | 0.195–0.413 ms | 0.061–0.076 ms |

- Per animal: skinned 0.015–0.034 ms; rig B 0.005–0.022 ms. The single-animal row is dominated by JIT warm-up.
- Heap growth is 1–4 KB per frame in both. The game makes 45–87 KB of garbage per frame today (`docs/study/A1-current-performance.md`, top allocators table), so this is noise.
- The node numbers exclude GPU skinning, bone-texture uploads and draw. On the GPU, skinning an 8.1k-vertex camel replaces rig B's own per-vertex leg maths, so the expected net GPU change is ≈ 0 (not measured on a phone).

---

## 2. Routes

### Route A: upgrade the shader rigs

**What**
- Port rig B's planted-pad solver to the wolf: new landmarks (shoulder, elbow, carpus, paw / hip, stifle, hock, paw), a 4-beat walk, the diagonal trot, a rotary gallop.
- Fix the `:511` freeze.
- Add shader regions for a 3-pivot neck with the head on the neck, jaw, ears, a tail chain and a hump wobble.
- Write every one-shot as a procedural tween: bellow, shake, panic, head_down / head_up, chew, snarl, bite, hit, yelp, howl, cower, plus a knee-planting kneel.

**Cost:** ≈ 11–13 days.
- Wolf solver: 2 d.
- Shader regions and masks for both animals: 2.5 d.
- 24 procedural actions: 5–6 d.
- Mouth geometry: 1 d (a jaw on a closed mesh only stretches the muzzle).
- Checks: 1.5 d.

**Quality ceiling: good procedural.**
- Locomotion stays excellent; rig B is already the strongest part of the animal work.
- The trunk stays one rigid block: no spine flex, which a galloping wolf needs.
- Every expressive action is hand-tuned numbers in JS, with no curve editor and harness screenshots as the only preview.
- Nothing is reusable by a future animator.

**Mid phone:** unchanged. 0 skinned, ≈ 0.01–0.02 ms per animal.
**Size:** 0.
**Risk:** low technical risk. High risk that the one-shots never read "professional": they are the moments the owner watches up close (calming, kneeling, the wolf fights).

### Route B: real skeletons for every animal, clips everywhere

**What**
- Scripted Blender rig, skin and keyframed clips (proved in §1.5), one GLB per animal.
- Every camel and wolf body is a `SkinnedMesh` with an `AnimationMixer`.
- Gaits blend by speed on one shared phase. Foot planting is a runtime IK layer, needed because one walk clip must cover 0.6–3.0 m/s (`camels.js:81`, `caravan.js:276`).
- Still bodies freeze their mixer.

**Cost:** ≈ 19–21 days. It is C without the slot manager and the swap, but with budget work.

**Quality ceiling:** the highest.

**Skinned count:** **13–15** at raid wave 3, raid duel, raid return, ch4 and c5_signal (§1.2). It breaks ≤ 12 unless the rule is changed.
- Freezing still camels into baked meshes (the `npc.js:108-140` precedent) brings raid wadi to ≈ 7 + 6 = 13: still over.
- Making it pass also needs a far LOD, which is Route C.

**CPU:** +0.12–0.20 ms for 8 skinned camels (VM), ≈ +0.3–0.45 ms on a mid phone, plus the foot-lock IK.
**Spawn spikes:** `SkeletonUtils.clone` + mixer for up to 8 camels at once in a beat (A1 found the same class of spike for humanoids). Needs pools / prewarm.
**Size:** +290–665 KB (packed / unpacked clips).
**Risk:** budget and performance at the raid and ch4; size.

### Route C (hybrid): skeletal clips for the hero set, rig B for the crowd

**What**
- Author once as in B.
- At runtime one animal has two bodies behind the existing API: `place`, `face`, `setSpeed`, `pose`, `saddle`, `head`, `lookAt`, `feet`, `kneeling` (`quadruped.js:4-8`).
  - **Hero body:** `SkinnedMesh` + mixer. Clips drive trunk, neck, head, jaw, ears, tail and every one-shot.
  - **Crowd body:** today's rig B shader mesh.
- **Both share one gait clock and one leg solver.** Rig B's `padFoot` / `padReach` / `solve` (`quadruped.js:297-372`) write bone rotations on the hero and uniforms on the crowd body.
  - The POC shows these are the same numbers: same pivots, same maths.
  - So a swap is phase-continuous for the legs and the trunk.
- A slot manager gives up to `min(4, 12 − humans skinned in view)` hero slots, in this order:
  1. the ridden camel;
  2. an animal in a scripted one-shot, promoted by script with `body.hero(true)`;
  3. the nearest acting animal within ≈ 15 m.
- Swaps happen off-screen or beyond 15 m, with hysteresis.
- Still camels (kneeling rings, the herd at the hold) are baked once into static meshes: 0 skinned, 0 CPU.
- The baked kneel pose of our own camel replaces `camelsit.glb`.
- Rim wolves stay instanced silhouettes. They could later get a baked bone-texture trot (§2-E).

**Cost:** ≈ 21–24 days (§3.7).

**Quality ceiling:** that of B wherever the camera can tell. At 15 m and beyond, the crowd body shows rig B, the best part of today's camel.

**Mid phone:** ≤ 4 hero animals ≈ +0.15–0.35 ms per frame. The crowd costs what it costs today.

**Skinned:** ≤ 12 by construction.
- Worst case: raid wave 3 = 7 humans + 4 heroes = 11.
- c5_signal = 8 + 1–4. The slot formula caps it at 12.

**Size:** camel ≈ 355 KB and wolf ≈ 230 KB with packed clips; −166 KB from dropping `camelsit.glb`. Net ≈ +125 KB across groups. The camel is in the `coldopen` group: first play grows by ≈ +183 KB on 5.5 MB (+3 %).

**Risk:** the complexity of two bodies and the swap; authoring quality with no animator; mouth geometry.

### Route D: CC0 animal animations retargeted

**Status: UNVERIFIED.**
- A web search shows OpenGameArt listings of Quaternius animated animals (wolf, dog and others) tagged CC0.
- quaternius.com does not resolve from this session (it must be allowed in the network settings), so the licence text and clip list were not read.
- No CC0 animated camel was found.

**Assessment (from general knowledge, unverified):**
- Such packs are stylised low-poly loops (idle, walk, run, attack, death…).
- They would cover at most 4–5 of the 12 wolf clips and none of: stalk, snarl, howl, cower, yelp_flee.
- Retargeting across different proportions needs the same rest-correction work as `tools/assets.mjs` `mergeClip`.

**Use:** timing reference only. Not a route.

### Route E: crowd techniques (vertex-animation textures, baked bone textures)

**VAT (vertex-animation textures).**
- Full camel: 8,110 verts × 30 fps × 30 s × 6 B ≈ 44 MB.
- LOD1 only: ≈ 9 MB.
- **Rejected.**

**Baked bone-matrix texture + InstancedMesh.**
- Size: 33 bones × 3 texels × frames ≈ 25 KB per loop.
- One draw for a whole herd. It fits the rim wolves or a far herd.
- No per-instance foot planting.
- Worth it only if a later scene needs ≥ 10 animated animals. **Not now.**

### Comparison

| | A shader upgrade | B all skinned | **C hybrid** |
|---|---|---|---|
| Effort | 11–13 d | 19–21 d | **21–24 d** |
| Locomotion | excellent | excellent (with foot lock) | **excellent** |
| One-shots, secondary motion | procedural, limited | authored | **authored (heroes)** |
| Skinned at worst moment | 8 | **15** ✗ | **≤ 12** ✓ |
| CPU, mid phone, worst | ≈ today | +0.3–0.45 ms | **+0.15–0.35 ms** |
| Download | 0 | +290–665 KB | **≈ +125 KB net** |
| Reusable by an animator | no | yes (.blend) | **yes (.blend)** |
| Main risk | never "professional" | budget, raid / ch4 perf | **swap complexity, authoring** |

---

## 3. Recommendation: Route C

### 3.1 Why

- **Professional where it is seen.** Every animal the camera holds gets authored clips with a real skeleton: الوضحا under the rider and in the calm and kneel scenes, the duel, lunging and alpha wolves. That means spine, neck chain, head on neck, jaw, ears, a tail chain, and a kneel with planted knees. Route A cannot reach this.
- **No regression in what already works.** Rig B's planted-pad legs stay, driving both bodies. The far herd at 15 m and beyond looks exactly as it does today.
- **It fits the rules.** Skinned stays ≤ 12 by construction (B breaks it at 5 moments). The CPU cost is ≈ +0.15–0.35 ms on a mid phone. Download grows ≈ +125 KB net.
- **The work becomes an asset.** The output is exactly the spec's animator deliverable: one GLB per animal with the spec clip names, plus the .blend. A hired animator could later polish clips with no code change.
- **The toolchain is proved here.** bpy runs headless in this environment. One script turned our real camel into a skinned GLB with 3 clips in 6.7 s, and three r170 plays it.

### 3.2 Every spec clip and how it will be produced

Common to every clip:
- Generated by `game/tools/blender/*.py` at 30 fps, in place.
- Contact events (touchdown / lift-off) on key frames.
- Loops with the first key = the last key, shifted to t = 0.
- Secondary motion (tail, ears, jaw, neck lag, hump) baked by a damped-spring pass over the trunk motion.
- Legs come from the rig B solver port: offline in the clip, and at runtime on heroes.

**Camel (14 clips)**

| Clip | Production |
|---|---|
| `idle` 7 s loop | Hand-set key poses: breathing (spine_01–03 scale-free chest lift), 2 ear flicks, tail swish, chew cycle on the jaw, one slow head turn. Legs planted (IK targets fixed). |
| `walk` loop | Rig B `WALK` table at the game speed 2.4 m/s: offsets [.15, .65, 0, .5], duty, lift, curl. Trunk vault, nod twice per stride, lateral neck sway and tail lag added by the spring pass. Contact offsets rounded to key frames (e.g. 25 frames per stride). |
| `pace` loop | Rig B `PACE` table at 7 m/s: same-side couplets [.0625, .5625, 0, .5] (front lag rounded to a key), roll ±3.9° about 1.1 m, spring-mass bob, neck lowered, counter-swing yaw on neck_02 / neck_03, tail lifted. 16 frames per stride. Check: same-side pad phase difference ≤ 0.07. |
| `gallop` loop | Rig B `GALLOP` table at 10 m/s, transverse [.38, .48, 0, .10] rounded to keys. Spine flexion ±6° on spine_01–03 (new), neck stretched forward, pump. |
| `turn_left` / `turn_right` loops | Standing turn at ≈ 35°/s (`player.js:475`): the rig B step order (one front, one hind), neck leading. |
| `kneel` 2.5–3 s | Rig B timeline (front 0–0.375, hind 0.375–0.75, settle 0.75–1). **New:** a knee IK target pins each front carpus to the sand from first contact. Chest settles last. |
| `kneel_idle` loop | Couched pose with the rider-seat counter-pitch. Chew cycle, slow head moves, ear flicks, breathing. Also baked once as the static kneel mesh that replaces `camelsit.glb`. |
| `rise` 2.5–3 s | Hind first, body tips forward, then the front: the rig B timeline mirrored. Front knees pinned until they lift. |
| `bellow` 2 s | Head up via the neck chain, jaw open to ≈ 25°, throat bulge (neck_01 / neck_02 side scale wobble or a throat bone). Needs the mouth interior (§3.6). |
| `head_down` / `head_up` 1 s | Neck chain arc (45 / 35 / 20 % split), head-on-neck pitch, lip nibble on the jaw at the bottom. |
| `shake` 1.5 s | A wave down the neck chain, then a trunk roll, damped by the spring pass. Ears and tail follow. |
| `panic` loop | Head tosses on the neck chain, two side-steps (lateral pad targets), tail up, ears back. |

**Wolf (12 spec clips; the yelp is split into 2 internal clips)**

| Clip | Production |
|---|---|
| `idle` 4 s loop | Breathing, ear swivels, tail sway, weight shift |
| `walk` loop (1.5 m/s) | 4-beat lateral sequence (a ported rig B solver with wolf landmarks) |
| `trot` loop (4 m/s) | Diagonal pairs, offsets [0, .5, .5, 0] on keys, a short flight phase, head level |
| `run` loop (9 m/s) | **Rotary** gallop with spine flexion / extension, ears back, tail out |
| `stalk` loop | Joints bent (not squashed), head below the withers, slow creep with planted feet. Plays while moving: **fixes the `:511` glide.** |
| `snarl` loop | Crouched, head low, jaw ajar, lip-curl bones (2 per side), ears forward. Needs the mouth interior (§3.6). |
| `lunge` 0.6 s | Hind extension, front reach, jaw open. The game moves the body as today (`wolves.js:320`). |
| `bite` 0.5 s | Jaw snap + head shake ±20° |
| `hit` 0.5 s | Flinch away, head turn, one hind leg buckles. Replaces the ±1.2 rad roll (`wolves.js:348`, `:487`). |
| `yelp_flee` | One-shot (spin, low) into a `flee` loop: the `run` legs with tail tucked and head low. One spec name, 2 internal clips. |
| `howl` 3 s | Sit (hind fold), head raised via the neck chain, jaw open in 2 pulses |
| `cower` 1 s | Back off 2 steps, ears flat, tail tucked, body low with bent joints |

### 3.3 Integration changes (files)

**New**
- `game/tools/blender/`:
  - `common.py`: landmarks, rig B solver port, spring bake, export.
  - `rig_camel.py`, `rig_wolf.py`, `clips_camel.py`, `clips_wolf.py`.
  - Run with an external venv (`pip install bpy==5.3.0`, Python 3.13). Not a repo dependency, no npm package.
- `game/assets-src/animals/{camel,wolf}_rigged.glb` + `.blend`: ≈ 0.6 MB + 2 MB each. Committed intermediates, so the asset pipeline stays reproducible without Blender.
- `game/src/actors/animal.js`: the skinned hero body with the same API as `quadruped.js`.
  - Mixer layers: base locomotion with legs from the shared solver; upper-body overrides; one-shots with a leg-IK weight curve.
  - The saddle bone becomes `body.saddle` (the rider follows it as today: `npc.js:66-68`, `player.js:265`).
  - The head bone serves `body.head` and `lookAt`.
- `game/src/actors/animals.js`: hero-slot manager (counts skinned humans in view), swap with hysteresis, freeze-bake of still bodies (the `npc.js:108-140` precedent), a pool and prewarm (PF-02 precedent).
- `game/tools/check_quadclips.cjs`: §3.4.

**Changed**
- `game/tools/assets.mjs`: new kind `rigged-quadruped`.
  - Drop scale tracks and every translation except `hips`.
  - Shift keys to t = 0.
  - Int16 normalised rotations.
  - Pack all clips into one glTF animation, with a frame-range table in the manifest. The loader splits it with `AnimationUtils.subclip`. This saves ≈ 15.6 KB of JSON per clip.
  - meshopt v0; LOD1 shares the skinned vertex buffers.
  - Bake the static `camelkneel` mesh.
- `game/assets.sources.json`: camel and wolf → `rigged-quadruped` with the clip table; bump `pipe`; replace `camelsit` in every group.
- `game/src/actors/quadruped.js`:
  - Export the gait clock and solver state (phase, gait weights, kneelF / kneelH, pads) so a swap hands them over.
  - Fix `:511` for the crowd body: a crouched animal still steps.
  - Optional: the knee-pin for the kneel.
- `game/src/actors/camels.js`:
  - Spawn through `animals.js`.
  - `IDLE_POSES` → `head_down` / `head_up` / `shake` / chew variants.
  - New `panic(on)` mode.
  - Pose names: `raiseHead` → `head_up`, `lowerHead` → `head_down`. Keep the old names as aliases.
- `game/src/actors/caravan.js`: `kneelAll` / `riseAll` durations follow the clips (§3.6 decision); members are eligible for hero slots.
- `game/src/actors/wolves.js`: duel / skin / alpha bodies use clips.
  - telegraph → `stalk` then `snarl`; lunge → `lunge`; impact → `bite`; repelled → `hit` + `cower`; driven → `yelp_flee`.
  - `alphaEnter` → `walk` / `stalk`; `flee` → `yelp_flee`; the ch3 howl beat → the alpha `howl`.
  - Rim silhouettes unchanged.
- `game/src/actors/player.js` (mount / dismount: `pose('kneel'|'rise', 1.0–1.1 s)`, `:253`, `:266`, `:280`, `:290`) and `game/src/actors/npc.js` (ride): clip time scales.
- Chapters, where pose names and durations are passed:
  - `ch1.js:603`, `:640`, `:658` (calm → `panic`, then `head_down`, then `kneel`);
  - `ch2.js:228`, `:315`, `:321`, `:328`, `:434`;
  - `ch4.js:365`, `:413-415`, `:472`;
  - `ch5.js:221`, `:533`;
  - `ch0.js:107`;
  - ch3: the kneeling ring raises heads and bellows when the pack arrives.
- `game/src/chapters/levels.js:33-34`, `:94`: `camelsit` → `camelkneel`.
- `game/tools/gate_budget.cjs`: add moments `r_return` (raid return string) and `c2_march`.
- `game/harness/quadruped.js`: `clip=<name>`, `phases=1` sheets for clips; `hero=0|1` to compare the two bodies.
- Docs: `docs/LEAN.md` (animals count in the 12; the ≤ 4 hero rule), ARCHITECTURE §5, `docs/ASSETS.md` (Blender step).

### 3.4 Checks that prove quality

**`tools/check_quadclips.cjs`** (node + three r170, no browser, like `bench.mjs`) fails the build on any of:
1. **Names:** every spec clip is present; bones ≤ 60; influences ≤ 4; **0 cross-leg weights**.
2. **Loops:** seamless (first = last key per channel, ≤ 1e-4); first key at t = 0 (catches Blender's frame-1 offset).
3. **Contacts:** contact events on key frames.
4. **Foot sliding:** planted-pad drift ≤ **10 mm** inside stance, sampled at 240 Hz, for `walk`, `pace`, `gallop`, `trot`, `run`, `stalk`. POC: 3.5 mm.
5. **Gait phase correctness**, with footfall phases read from pad heights:

   | Clip | Required pattern |
   |---|---|
   | camel `walk` | LH → LF → RH → RF; front lags hind by 0.12–0.20 |
   | camel `pace` | same-side lag ≤ 0.07; left and right 0.5 ± 0.03 apart |
   | camel `gallop` | transverse |
   | wolf `trot` | diagonal pairs within 0.07 |
   | wolf `run` | rotary order |

6. **Kneel / rise order:**
   - `kneel`: front carpi reach final height + 5 cm before the hind stifles leave standing height (POC: 0.73 s vs 1.9 s), and front carpi stay within 3 cm of the sand during the hind stage (rig B today: +25 cm);
   - `rise`: hind first, front last.
7. **Saddle smoothness:** saddle-bone acceleration has no step at loop seams, and stays ≤ 15 m/s² at the pace.
8. **Size:** camel GLB ≤ 380 KB, wolf ≤ 260 KB.

**Runtime checks** (in the existing tools, one heavy job at a time)
- `gate_budget.cjs` with the 2 new moments: skinned ≤ 12, calls ≤ 120, tris ≤ 250k.
- `gate_hitch.cjs`: no new spawn spike > 8 ms (T26).
- `gate_fps.cjs` unchanged.
- `accept_move.cjs`: the ridden gaits and thresholds.
- `accept_combat.cjs` / `accept_raid.cjs` and the ch3 wolf checks: the lunge / swing windows are unchanged, because the code still moves the body.

**Look**
- Harness contact sheets (844×390, ≤ 16 views):
  - camel walk, pace and gallop, side and front, 6 phases each;
  - kneel and rise, 6 stages;
  - bellow, shake, panic key frames;
  - wolf trot and run, 6 phases;
  - stalk, snarl, lunge, bite, hit, cower, howl key frames.
- Plus one hero ↔ crowd swap pair at 15 m: no visible pop.

**On device:** an owner iPhone reading at `c2_march` and raid `r_return`.

### 3.5 Size and performance budgets

**Size**
- Camel GLB ≤ 380 KB.
- Wolf GLB ≤ 260 KB.
- `camelsit.glb` removed (−166 KB, −1 texture).
- First-play (`coldopen`) growth ≤ +200 KB.

**Performance**
- Hero animals ≤ 4 and skinned total ≤ 12.
- Animal CPU ≤ 0.4 ms per frame on the mid-phone calibration at the worst moment.
- No per-frame allocation in the new code (heap growth per frame within the measurement noise).
- No program link or texture upload after the loading cover (T26).
- Draw calls and triangles unchanged: 1 draw per animal, same meshes.

### 3.6 Risks and decisions for the owner / lead

1. **Mouths (all routes).** Both meshes have closed muzzles (§1.1). Without a mouth interior, `bellow`, `snarl`, `bite`, `howl` and `lunge` can only move the head.
   - Option a: scripted mouth surgery in Blender. Cut the lip line, add a dark inner mouth, add simple wolf teeth. ≈ 1 d per animal, within the spec's +15 % triangles. Review on screen.
   - Option b: no mouth opening. The camel bellow becomes head-up + throat; the wolf snarl becomes head and ears only.
   - **Recommend a for the wolf, which is seen open-mouthed in every fight, and decide after a look for the camel.**
2. **Real kneel speed.** The spec's real kneel and rise take 2.5–3 s each. Today the mount uses 1.1 s each way (`player.js:253`, `:266`), the chapters 1.2–1.6 s.
   - Real time makes a mount ≈ 6 s.
   - **Recommend clips authored at real speed, played ×1.6–2.0 for the player's own mounts and at 1× in scripted beats.**
3. **Swap pops.** The legs and trunk come from one solver state, so only neck, head and tail differ. Swap off-screen or beyond 15 m, with hysteresis. The harness swap pair is a check.
4. **Authoring with no animator.** The clips are scripted keyframes, so quality depends on the engineer's eye.
   - Mitigation: the contact sheets and the order / drift checks are objective.
   - The .blend matches the spec deliverable, so a hired animator can polish the hero clips later.
5. **Spawn spikes.** Cloning skeletons in a beat can cost tens of ms. Mitigation: pool and prewarm hero bodies per level (PF-02 precedent).
6. **`:511` freeze.** It exists today in the wolf duel and the ridge. Fix it in phase 1 regardless of route: crouched bodies still step.

### 3.7 Effort and phases (lead-engineer days)

**Phase 1 (≈ 9 d): the animals the player watches most**
- Blender camel rig and skin to production quality, with ears, jaw and hump; wolf rig and skin with tail separation: 2.5 d.
- Pipeline kind, packing, t = 0 shift, int16, `check_quadclips` core: 1.5 d.
- `animal.js` with the shared leg solver; saddle, head, lookAt: 2.5 d.
- Camel `walk`, `pace`, `gallop`, `kneel`, `kneel_idle`, `rise`, `head_down`, `head_up`: 1.5 d.
- Wolf `stalk`, `snarl`, `lunge`, `bite`, `hit`, `cower` for the duel: 1 d.
- Result: الوضحا as hero and the ch1 ridge duel.

**Phase 2 (≈ 9 d): the rest of the clips and every chapter**
- The remaining camel clips (`idle`, turns, `bellow`, `shake`, `panic`) and wolf clips (`idle`, `walk`, `trot`, `run`, `yelp_flee`, `howl`): 3.5 d.
- Mouth geometry: 1–2 d.
- `animals.js` slot manager, swap, freeze-bake, `camelkneel`, pools: 1.5 d.
- `wolves.js`, `camels.js`, `caravan.js`, `player.js` and chapter mapping, plus a timing review: 2 d.

**Phase 3 (≈ 3–5 d): checks and polish**
- New gate moments, harness sheets, regression set, one round of polish from the sheets, device reading.

**Total ≈ 21–24 days.**

If the lead wants the cheapest real improvement first, Route A's two cheapest pieces fit inside phase 1 regardless:
- the `:511` fix (0.5 d);
- the wolf leg solver port (2 d).

---

## 4. bpy verification (throwaway venv)

- **Command:** `python3.13 -m venv /home/user/lw/venv-bpy && /home/user/lw/venv-bpy/bin/pip install bpy==5.3.0`. Log: `/home/user/lw/venv-bpy-install.log`.
- **Install: PASS** in 34.6 s.
  - Wheel: `bpy-5.3.0-cp313-cp313-manylinux_2_28_x86_64.whl`, 427.5 MB.
  - Dependencies pulled: numpy 2.5.5, zstandard, cython, requests, cattrs, attrs.
  - Python 3.13.18. The venv takes 1.1 GB.
- **Import: PASS.** `import bpy` takes 0.62 s; `bpy.app.version_string` = 5.3.0.
- `bpy.ops.export_scene.gltf` exists, and the `io_scene_gltf2` add-on is present.
- **Real use: PASS.** glTF import of the raw camel and wolf, armature edit, vertex groups, keyframes, NLA, GLB export and .blend save all work headless. The full camel POC runs in 6.6–7.0 s with `nice`.
- **Caveat:** the wheel lacks `libbf_intern_draco_bridge.so` and `libbf_intern_meshopt_bridge.so`, so it logs errors at export. Export is unaffected. The repo's gltf-transform + meshopt v0 does the compression, and the result decodes in three r170.
- Nothing was installed into the repo. The only link from the probe folder to the repo is a symlink, `/home/user/lw/p6_animals/node_modules → game/node_modules`, used read-only to run the repo's gltf-transform and three.

---

## Appendix: reproduce (from `/home/user/lw/p6_animals`)

```bash
/home/user/lw/venv-bpy/bin/python -I poc_camel.py                      # rig + skin + 3 clips → out/ (≈ 7 s)
Q16=1 NORESAMPLE=1 node compress.mjs out/camel_rigged.glb out/camel_rigged.q16nr.glb   # repo pipeline steps → sizes
node --expose-gc --max-semi-space-size=128 bench.mjs out/camel_rigged.q16nr.glb       # decode, runtime drift, CPU
FPS=60 OUTDIR=$PWD/out60 /home/user/lw/venv-bpy/bin/python -I poc_camel_fps.py        # 60 fps variant
```

**Outputs**
- `out/poc_report.json`
- `out/kneel_curve.txt`
- `out/pace_side.png`
- `out/kneel_side.png`
- `out/camel_rigged.glb`, `out/camel_rigged.blend`
- `out/camel_rigged.q16nr.glb`

**Sources** for the CC0 note (search results only; the pages were not opened):
- [OpenGameArt: animated animales low poly](https://opengameart.org/content/animated-animales-low-poly)
- [OpenGameArt: animated wolf](https://opengameart.org/content/animated-wolf)
- [OpenGameArt node 78596](https://opengameart.org/node/78596)


---

# Critique

## Verdict: accept with changes

The core of the study holds up. Rigging and skinning our own meshes with scripted bpy is right, keeping rig B's planted-pad legs is right, and putting skeletal bodies only on the animals the camera holds is right. I checked the evidence: `/home/user/lw/p6_animals/out/camel_rigged.glb` was written by "Khronos glTF Blender I/O v5.3.43" (3 clips, 33 joints), and bpy 5.3.0 / Python 3.13.18 sit in `/home/user/lw/venv-bpy`. I did not re-run the import because I am read-only.

The runtime design around it is over-built. It has a dynamic hero-slot manager, live swaps between two bodies with state handed over, a Python copy of the solver making locomotion clips that the runtime then overwrites, and a clip-packing path. Some requirements are also missing: how the rider reacts in the saddle, what drives the wolf's legs at runtime, and version/support records.

No Blocker findings. I found no text in the files I read that tries to steer automated analysis, and no secrets.

---

## Findings

### High

**H1. The dynamic hero slots and the swap are over-engineering. A fixed hero list per level does the same job.**
- **What:** study §2-C / §3.3 `animals.js` uses `min(4, 12 − humans in view)`, picks the nearest acting animal within 15 m, swaps with hysteresis and hands over solver state.
- **Why:**
  - It goes against `docs/LEAN.md:3` ("No over-engineering") and `:33` (nothing created lazily).
  - "Humans in view" changes whenever the camera turns. The hard cap can then force a hero to be demoted on-screen, inside 15 m, which is the pop the study promises to avoid.
  - In the moving caravan the camera rides above and behind the string (`camera.js:480-488`, `stringFloor`), so pack camels are rarely what the camera is looking at.
- **Change:** each level declares its hero bodies at load: الوضحا, the player's current mount (camelA in the raid), the full wolves (ridge/duel, the lent "skin", the alpha), and the calf in ch3. Every other animal stays on rig B for the whole level. No swap and no slot manager.
- **Skinned counts with this list** (gate numbers + heroes):

  | Moment | Humans + heroes | Total |
  |---|---|---|
  | c0 | 8 + 1 | 9 |
  | c1_ridge | 5 + 2 | 7 |
  | c3 | 4 + 4 | 8 |
  | r_wave3 | 7 + 2 | 9 |
  | c4 | 6 + 1 | 7 |
  | c5_signal | 8 + ≤ 1 | ≤ 9 |

  All are ≤ 12. The gate proves it, as it does today.

**H2. The study contradicts itself on what drives the trunk, and that decides whether the feet stay planted.**
- **What:** §2-C says "Clips drive trunk, neck, head…" and also "one leg solver… phase-continuous for the legs **and the trunk**".
- **Why:** rig B solves each leg against its own trunk pose. It caps the trunk height so every planted pad stays in reach (`quadruped.js:345-360`, `:427-428`). If a clip moves the hips differently, the planted pads slide or sink.
- **Change:** write down the per-frame order:
  1. Mixer (upper body / one-shots).
  2. Trunk from the solver; during a one-shot, from the clip, blended in with a weight.
  3. Leg IK against that final trunk.
  4. Saddle counter-roll (`quadruped.js:435`) applied after the mixer.
  5. Skeleton update.

**H3. The wolf's runtime legs are neither specified nor costed.**
- **What:** "The legs of every moving animal stay on the planted-pad solver we already have (rig B)". The wolf has no rig B: `quadruped.js:30` and `:512-531` are the legacy rig, and `updateB` hard-codes `SPEC.camel.gaits` at `:391`.
- **Why:** the hero wolf moves at speeds that change all the time:
  - circling at ~2 m/s (`wolves.js:445-457`);
  - closing at ≤ 3.5 m/s;
  - creeping 0.8 m during the telegraph (`:468`);
  - the alpha walking in at 1.1 m/s (`:509`).

  Clips played at one fixed rate will slide. Route A prices the wolf solver at 2 d; Route C leaves it out.
- **Change:** play the wolf's walk/trot/run/stalk/flee legs from clips with a stride-matched timeScale on one shared phase. This is the precedent in `humanoid.js:545-547`, and it needs no runtime wolf IK. Port the solver only if the duel shows skating on screen.

**H4. Missing requirement: how the rider moves on the camel.**
- **What:** the rider holds a static `ride` pose (`humanoid.js:24` `POSES.ride`, `:251`) and is glued to `saddle` (`player.js:265`). The study covers saddle smoothness and kneel playback speed only.
- **Why:** at the pace the saddle rolls ±3.9° at 1.875 Hz. A rigid rider who takes the whole roll is the most-watched animal-related motion that still looks amateur.
- **Change:** add ~1 d to Phase 1 for a rider response layer on Dhari:
  - spine counter-rolls 50–70 % of the saddle roll;
  - head stays level with the horizon;
  - hips take the bob.

  Also keep the saddle bone rigid relative to the solver's trunk (no authored spine flex under it), so the tuned M1 ride and camera feel do not change.

**H5. No version, support-end or source record for the new toolchain.**
- **What:** the study names bpy 5.3.0, Python 3.13.18, numpy 2.5.5, gltf-transform 4.5.1 and node 22, but none has a support end date or a source.
- **Why:** it makes Blender a committed project tool (`game/tools/blender/*.py`, committed `.blend` files). A `.blend` saved by 5.3 ties any future animator to Blender ≥ 5.3.
- **Change:** record version, support end date and source for each, or mark it `unverified` for the lead to confirm. Pin the wheel by hash (`--require-hashes`).

### Medium

**M1. The camel's locomotion and turn clips are authored and then thrown away.**
- **What:** under C the runtime solver overwrites walk, pace, gallop and turn_left/right on heroes. The Python solver port is a second implementation that will drift from the JS one. `check_quadclips` checks 4–5 (foot slide, footfall order) test clip tracks that never play.
- **Change:**
  - Satisfy those five spec clips with the runtime solver on both bodies, plus a runtime damped-spring chain for neck counter-swing (which the pace spec requires), tail lag, ears and a small gallop spine term.
  - Do kneel and rise on the solver too, with a knee pin (see M2). Call sites pass 0.6–2.4 s (`ch4.js:472` 0.6, `ch5.js:533` 1.0, `player.js:253`/`:266` 1.1, `player.js:280`/`:290` 1.0, `quadruped.js:484` 2.4), so one tweened timeline handles every duration. A real-speed clip played ×4 does not.
  - Author camel clips only for idle, kneel_idle, bellow, head_down, head_up, shake and panic.
  - Test runtime foot planting through `body.feet()` on the hero body in node, like `bench.mjs`.

**M2. The kneel quality claim is not proven.**
- **What:** the POC kneel is the rig B maths, defect included. In `out/kneel_curve.txt` the carpus goes 0.192 m at 0.9 s → 0.437 m at 1.8 s → 0.218 m at 2.4 s. That fails the study's own check 6 (within 3 cm of the sand during the hind stage).
- **Change:** build the knee pin in rig B first (Phase 0). Every kneel benefits: the ch2 ring, ch3, the 7 camels at the ch4 collapse, and mounts.

**M3. Size accounting is inconsistent.**
- §3.3 bakes `camelkneel` in `assets.mjs`, which would be a new shipped asset, but the "+125 KB net" counts only the −166 KB of `camelsit`.
- "First play +183 KB" ignores that `camelsit` is also in the `coldopen` group (`manifest.json` groups.coldopen).
- **Change:** bake the kneel at runtime from the hero (`npc.js:108-140` precedent, 0 bytes), or add its bytes to the total.

**M4. "Draw calls and triangles unchanged" is wrong.**
- Mouth surgery is allowed +15 % triangles.
- `camelkneel` (11,422 tris) replaces `camelsit` (8,848 tris; `manifest.json`): +2.6k per prop, 5 props (`levels.js:33-34`, `:94`).
- c4_collapse is at 224,142 tris (`.cache/gate/scenes.json`). Adding ~1.7k per camel × 7 passes the 230k warning.
- Inner mouth and teeth need a second material unless they are UV'd onto the existing atlas, which would mean +1 draw per animal.
- **Change:** wolf mouth only, atlas-only (1 draw). The camel bellow uses head and throat without a mouth opening (option b) unless the owner asks for more.

**M5. "Hump wobble" breaks the rigid-saddle rule.**
- `docs/briefs/quadruped.md:7`/`:9`: the model wears a sadu blanket and a wooden saddle frame, and "no rubbery saddle". Drop the hump term.

**M6. "An animator could polish with no code change" is false for locomotion.**
- The legs and trunk come from the runtime solver, so polished walk/pace/gallop clips would be ignored without Route B's clip-plus-foot-lock runtime. Drop the claim, or limit it to one-shots and the upper body.

**M7. Clip packing should not start inside this project.**
- dhari already ships 280,956 B of JSON in a 1,295,364 B file (22 clips). If packing is worth doing, it is a pipeline task for every animated model.
- A first step is cheaper: key only the bones each clip moves. The POC keys every bone every frame (`poc_camel.py:300`).
- Measure first, since GLBs are served without compression (`PERF-BASELINE.md:96`).

**M8. Shader programs and prewarm.**
- Programs are already 31–34 per moment against the warning at 32 (`gate_budget.cjs:35`). The skinned quadruped variant adds at least one.
- **Change:** prewarm it in `prewarm.js` (T26). Create hero bodies at level load; static heroes give this for free.

**M9. The effort is optimistic in the wrong places.**
- 26 scripted clips in ≈ 6 d, with no viewport or curve editor, is optimistic. Route C has no curve editor either, so the study's "hand-tuned numbers, no curve editor" argument against Route A applies to C as well.
- **Change:** put an owner go/no-go on his iPhone after Phase 1, at c1_calm and c1_ridge, not only a reading at the end of Phase 3.

**M10. Ears are assumed but never probed.**
- Ears appear in idle, panic, cower and run. Probe them the way `probe_mouth.py` probed the mouths before planning ear bones.

**M11. Committing `.blend` files duplicates the scripts.**
- Each `.blend` is ~2 MB per save and is fully generated by the scripts. Commit the scripts and the rigged GLB; export the `.blend` on demand.

### Nit

- **Clip start time:** the first key at frame 1 is self-inflicted (`poc_camel.py:300` keys `fr + 1`). Blender 5.3's exporter has `export_anim_slide_to_zero` (`io_scene_gltf2/__init__.py:891`), so drop the "shift keys to t = 0" step from `assets.mjs` and keep only the check.
- **The §0 headline "≤ 3.5 mm drift"** leaves out the 51–63 mm touchdown spike. `poc_report.json` also has `max_ik_error_mm` 105.35 (walk) and 189.48 (pace), which is not reported; probably the swing curl, but say so.
- **`howl` has no caller.** Nothing calls `pose('howl')`. At c3_howl the alpha is hidden (`wolves.js:379`) and the howl is a sound 40 m away (`ch3.js:416-417`). Defer the clip until a beat shows it.
- **The spec is wrong about `camelsit`.** `ANIMALS-ANIMATION-SPEC.md:14` says it is "the same camel lying down". The study is right: it is a separate Higgsfield source (manifest stamp `…a4193113` vs `…15f3d2dc`), as `docs/briefs/quadruped.md:13` also says. Fix the spec.

---

## Revised plan (≈ 16–20 d, my estimate)

**Phase 0 (≈ 2 d, all routes, no new assets; ship it):**
- `:511` fix: crouched or cowering bodies keep stepping.
- Idle tail clock.
- Rig B knee pin during the hind stage.

**Phase 1 (≈ 9 d):**
- Rig and skin both animals.
- New asset kind reusing the humanoid animated path, with slide-to-zero.
- `animal.js`: the solver drives the leg and trunk bones; runtime spring chain; saddle counter-roll after the mixer. A node-only check that hero foot FK matches `body.feet()`.
- Wolf duel clips plus stride-matched gait loops.
- Rider response layer for Dhari.
- Static hero lists per level.
- Owner go/no-go on his iPhone.

**Phase 2 (≈ 6–8 d):**
- Camel idle, kneel_idle, bellow, head_down, head_up, shake, panic.
- Wolf idle, yelp_flee.
- Wolf mouth on the existing atlas.
- Chapter mapping.
- Gate moments `c2_march` and `r_return`.

**Deferred:** howl, camel mouth, packing, `.blend` export.

---

## Wrong facts (with evidence)

1. `caravan.js:224`, `:239`, `:276` do not exist; the file has 175 lines. The facts are at `caravan.js:92` (`i * 0.7`), `:107` (`i * 0.5`) and `:144` (1.7 / 2.9 m/s). The 4.5 m spacing is `GAP` at `:10`; `:142` only uses it.
2. "solve (`quadruped.js:297-372`)": `solve` is at `:270-291`. Lines 297–372 are `padFoot`, `padReach` and `legPose`.
3. "Rig B legs for every moving animal" is wrong for the wolf (`quadruped.js:30`, `:391`).
4. "Draw calls and triangles unchanged" is wrong (M4: mouth +15 %, `camelkneel` +2.6k tris per prop).
5. "Net ≈ +125 KB" and "first play +183 KB" do not count `camelkneel`'s bytes or `camelsit` leaving `coldopen` (M3).
6. The two cheap Route A pieces "fit inside phase 1": phase 1 already adds up to 9 d, so they make it ≈ 11.5 d.
7. "Chapters use 1.2–1.6 s kneels": there are also 0.6 s (`ch4.js:472`) and 1.0 s (`ch5.js:533`, `player.js:280`/`:290`).
8. "ch4: four with riders": `ch4.js:163` forms the caravan with 5 riders (jaber added); `:149` has 4.
9. "Animator polish needs no code change" is wrong for locomotion (M6).

**Checked and correct:**
- The gate maxima: calls 65, tris 224,142, skinned 8, textures 29.4 MiB.
- `gate_budget.cjs:34`, `:37-46`.
- The `:511` glide in `ch1.js:529-539`, `wolves.js:178`/`:295`, and the repel → cower → circle loop at `wolves.js:485`/`:460`.
- The rig B gait offsets, roll and pitch numbers.
- `player.js:475` (35°/s).
- The animal counts per beat that I sampled (ch1, ch2, ch3, raid, ch5).
- dhari's 281 KB of JSON.

If I could only change one thing, it would be to replace the dynamic hero-slot manager and live body swap with a fixed hero list per level (الوضحا, the player's mount, the full wolves, the ch3 calf). That keeps skinned meshes at ≤ 9 everywhere with no rule change, removes the state hand-over and on-screen pop risks, and leaves the effort for what the owner will actually see: the knee-pinned kneel, the duel wolf and the rider moving with the saddle.