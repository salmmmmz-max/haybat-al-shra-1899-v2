# Motion and sound audit (2026-11-28, read-only)

The owner asked for every movement and every non-dialogue sound to come from Higgsfield, because the sound feels unnaturally inconsistent. Three read-only audits, nothing generated, nothing changed in the game. Scratch measurements stayed in the session scratchpad.

---

ANIMATION INVENTORY: «هيبة الصحراء ١٨٩٩» (repo /home/user/haybat-al-shra-1899-v2 @ 07792b0, read-only; nothing was edited)
Scratch files: /tmp/claude-0/-home-user-haybat-al-shra-1899-v2/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/msaudit/clip-measure.txt (raw measurements), plus glbclips.py and tools/*.mjs (GLB parser, hand-speed, bone-range and hips-yaw probes; node_modules taken from /home/user/haybat-alsahra-1899/game, which is at commit 3baf481, not the same commit).

Bottom line: of the moving things in the game, only the humanoids use any Higgsfield/Meshy motion. Camel, wolf, mounting, the torch/staff swing, knockdowns outside combat, get-ups, wolf hits, props and the camera are code. The combat clips that do exist are generic Meshy library clips, and several are reused for actions they were not made for.

## 1. Skinned GLBs and their clips (from parsing the glTF JSON; duration = largest sampler input)
All humanoids share one Meshy 24-bone skeleton with the same bone names: Hips, Spine02, Spine01, Spine, neck, Head, head_end, headfront, Left/Right Shoulder, Arm, ForeArm, Hand, UpLeg, Leg, Foot, ToeBase. Every clip has 22 rotation tracks and 1 Hips translation track.
- dhari (22 clips): walk 4.20, idle 14.0, run 0.73, kneel 2.57*, drink 8.90, torch 9.37, swing 2.83, call 7.53, steady 4.03, pull 7.20, stance 1.70, slash 1.53, slash2 3.20, thrust 3.03, parry 1.87, dodge 1.43, hit 1.67, down 2.53, aim 1.83, reload 3.33, sit 14.0*, ride 14.0*
- raider (12): walk, idle, stance 1.70, slash 1.53, slash2 2.23, parry 1.87, hit 1.67, down 2.53, aim 1.83, run 0.73, sit*, ride*. It has no thrust.
- leader (12): walk, idle, stance, slash, slash2 2.23, thrust 3.03, parry, hit, down, run, sit*, ride*. It has no aim.
- thamer (7): walkold 2.87 (unused), walk, idle, talk* 4.67, standup 6.20, sit*, ride*
- mani (7): walk, idle, talk* 4.67, lie 1.73, drink 8.90, sit*, ride*
- jaber (7): walk, idle, talk* 4.67, aim 1.83, lie 3.73, sit*, ride*
- misfer (6): walk, idle, talk 5.20, run, sit*, ride*
- fuhaid (6): walk, idle, run, wave 5.07, sit*, ride*
- moudi (4): walk, idle, sit*, ride*
- Not skinned, no clips: camel, camelsit, wolf, sword, rifle, jambiya, tent, well, campfire, acacia, waterskins.

\* = rebuilt or created in code at build time (see section 5); manifest.json `synth` lists them.

Where the clips came from (Meshy action ids; docs/STATE.md:124-129, docs/EXCITEMENT.md:98-100, docs/assets-p2-jobs.json):
- walk 613 Casual_Walk_inplace for every character; thamer's unused walkold is 626.
- idle 244; run 14.
- stance 89, slash 219 Right_Hand_Sword_Slash, parry 147 Sword_Parry, hit 178 Hit_Reaction and down 187 Knock_Down: shared by dhari, raider and leader.
- slash2 is a different clip under the same name: dhari's is 97 Left_Slash, raider's and leader's is 242 Charged_Slash.
- thrust 240 (dhari, leader); dodge 156 Stand_Dodge and reload 170 (dhari only); aim 585 Rifle_Aim_Turn_Right (dhari, raider, jaber).
- dhari also has kneel 365, drink 342, torch 337, swing 4 "Attack", call 29, steady 2, pull 276.
- Others: mani lie 267, jaber lie 266, fuhaid wave 291, talk 310/56, thamer standup 53.
- Each clip comes from its own 3d_rigging job on that character's own rig. Clips are copied between rigs at runtime in only one case: ch1.js:879 gives mani dhari's `pull`.

## 2. Motion → source
CLIP = played as generated · CLIP+CODE = blended, retimed, layered, bone-overridden or rebuilt · PROCEDURAL = code only, no clip

| Motion | Source | How (file:line) |
|---|---|---|
| idle | CLIP+CODE | 244; foot IK on slopes (humanoid.js:293), head look-at (≤60° yaw, ≤30° pitch) |
| walk / run | CLIP+CODE | 613 and 14 blended by speed on one shared gait phase; cadence capped at 2.7 Hz (humanoid.js:440, 550); foot IK. Models without run (mani, jaber, moudi, thamer) speed up walk ×1.6 instead (humanoid.js:22, 425) |
| sprint | none | no sprint clip (644 is listed in ASSETS but was never generated); RUN 6 m/s uses the run clip |
| crouch | none | no crouch clip for humanoids |
| kneel (dhari) | CLIP+CODE | 365 Kneel_and_Stand re-cut by `kneelDownAndHold` (tools/assets.mjs:316): the stand-up played backwards ×1.4, then held (HOLD, humanoid.js:25) |
| kneel (any other character) | borrowed | FALLBACK kneel→sit (humanoid.js:22), so they get the code-made cross-legged sit (fuhaid ch2.js:301/369, mani ch4.js:368, child ch2-lib.js:205) |
| ground sit | CODE-made clip | `synthSeated` (tools/assets.mjs:181-253): fixed legs, upper body keyed from the character's own idle, hands placed by IK; it replaced Meshy 33 Chair_Sit; tilted to the slope at runtime (humanoid.js:269) |
| riding: mount / dismount | PROCEDURAL | `hop()` 0.4 s world-space arc (player.js:197, 263, 286) while camel kneel/rise is procedural |
| riding: seated at walk / pace / gallop | CODE-made clip | one `ride` clip for every gait (static legs, idle upper body); the rider moves only with the saddle, which rolls back half the trunk roll (quadruped.js:435). No rider gait motion; Meshy has no riding clip (query "ride" → 0 results) |
| talking gesture | CLIP+CODE or PROCEDURAL | with a talk clip (jaber, mani, misfer, thamer): upper-body overlay, head nod capped at 30° at build (limitHeadTilt). dhari, fuhaid, moudi, raider, leader have none: sine head yaw/pitch plus right-forearm rotation.x (humanoid.js:594) |
| cutscene poses | CLIP / CLIP+CODE | ch0 men `aim` frozen at speed 0 (ch0.js:218) with barrels aimed by code (ch0.js:62); ch5 thamer `standup` (ch5.js:459); `lie` (ch4.js:96, 152); far crowds baked to a single static frame (npc.js:108-140) |
| torch hold / torch-staff-jambiya swing (wolf fights) | PROCEDURAL | right-arm two-bone IK, 4 keyframes in 0.45 s (humanoid.js:47, 354; player.js:178). dhari's `torch` (337) and `swing` (4 "Attack") clips are loaded but not used |
| drinking (player) | none | survival.js plays nothing; dhari's and mani's `drink` 342 are unused |
| call, steady | unused | dhari `call` 29 and `steady` 2 are never requested |
| pull (well) | CLIP | dhari `pull` 276 (ch5.js:656); mani borrows it (ch1.js:879) |
| knockdown outside combat (wolf bite, grapple, storm) | PROCEDURAL over a held frame | last frame of `kneel`, then the whole root tilted back by −1.35·tilt rad and lifted 0.12 m (player.js:317, 431). The Knock_Down clip is not used here |
| camel walk / pace / gallop / turn | PROCEDURAL | vertex-shader "rig B": four joints per leg, IK-planted pads, spring-mass trunk (quadruped.js:9-33, 143+) |
| camel kneel / rise / shake / raise head / lower head | PROCEDURAL | tweens of fold uniforms (quadruped.js:478-501; camels.js:12, 98); resting camels use the static `camelsit` mesh |
| wolf trot / lope (duel body) | PROCEDURAL | older shader rig (quadruped.js:53-80) |
| rim wolves | PROCEDURAL | instanced black silhouettes with a shader trot and instanced eyes (wolves.js:94-110, 216-240) |
| wolf crouch / lunge / snarl / cower / howl | PROCEDURAL | squash / stretch / hop / head-pitch tweens (quadruped.js:494-498) |
| wolf hit / repelled / driven | PROCEDURAL | whole body rolled ±1.0–1.2 rad and lifted 0.4–0.45 m by a tween (wolves.js:348, 487) |
| wolf bite | PROCEDURAL | lunge pose plus snarl shake; no bite motion |
| wolf death | none | the design is non-lethal (driven off) |
| horses | none | no horse model or code |
| fire, embers, smoke, torch flame | PROCEDURAL | shaders (props.js:408-444, 620) |
| grass and shrub sway | PROCEDURAL | shader with wind (props.js:238-277) |
| birds | PROCEDURAL | instanced flock shader (props.js:526+) |
| well rope and bucket | PROCEDURAL | segments follow the Sheikh's hands (ch1.js:156+) |
| tent cloth | static | no motion |
| camera shake | PROCEDURAL | trauma² noise (shake.js; camera.js:872); FOV widens with speed (camera.js:125) |
| hit-stop, flash, flinch | PROCEDURAL | combat clock freeze (juice.js:132); victim jitter ±1.5 cm (juice.js:139); emissive flash; additive spine flinch (raiders.js:241, 514) |

## 3. Combat: every move and how it is animated now
Hit frames are hard-coded in clip seconds, with no glTF events. I checked them against the measured peak right-hand speed (`handspeed.mjs`), and they agree within 1–2 frames.
- Right_Hand_Sword_Slash peaks at 0.53–0.57 s.
- dhari's Left_Slash peaks at 0.80 s.
- Thrust_Slash peaks at 0.77 s against a coded 0.86.
- Charged_Slash peaks at 1.20 s against a coded 1.18.

### PLAYER (dhari, combat.js)
- **Ready**: `stance` 89 looped. Its largest bone motion is 9°, so it is a breathing loop.
- **Moving while locked on**: walk 613 legs plus `stance` upper-body overlay. Retreat plays the walk cycle backwards (humanoid.js:550). Circling is a forward walk with the body turned up to 60° (combat.js:466-482). There is no strafe or back-step clip.
- **Combo step 1**: `slash` 219, from 0.30 to hit 0.53, speed ×1.3 (combat.js:85-86, 368).
- **Combo step 2**: `slash2` 97 Left_Slash, from 0.56 to hit 0.80, ×1.3.
- **Combo step 3**: `thrust` 240, from 0.62 to hit 0.86, ×1.2. A 0.35 m lunge is added by code.
- **Counter** (after a parry or perfect dodge): the same `slash` as step 1 (startStrike(1), combat.js:498). Only the damage differs.
- **Heavy attack**: none exists.
- **Guard (block hold)**: `parry` 147 played LOOPING. play() loops by default and HOLD only covers kneel and down (humanoid.js:420; combat.js:480-482).
- **Block impact**: no animation. Only sparks, a push and hit-stop (combat.js:317-325).
- **Parry and perfect parry**: `parry` restarted from frame 0 (combat.js:307). This is the same clip as the guard, and it barely moves: right-hand speed peaks at 0.2 m/s and no bone moves more than 22°. Slow-mo and sparks do all the work.
- **Dodge «تنحَّ»**: `dodge` 156 Stand_Dodge from 0.12 s at ×2.4, one fixed sideways lean (hips roll up to 21°, drop 0.15 m), whatever direction the stick picks. The 1.5 m move is code (combat.js:452, 506-509).
- **Perfect dodge («التنحّي»)**: no animation of its own; only slow-mo and dust (combat.js:262).
- **Hit taken**: `hit` 178 from 0.05 at ×1.5, plus a code push of 2.2. The clip's own 1.14 m sideways travel is stripped.
- **Deflected strike (recoil)**: `hit` from 0.10 at ×1.6. This is the hit clip reused.
- **Knockdown and defeat**: `down` 187 held on its last frame, plus a 0.85 m slide in code (combat.js:347, 513-518, 591).
- **Get up**: crossfade to `kneel`, which is a kneel-DOWN clip that starts standing, then at 0.35 s to `stance` (combat.js:519-524). There is no get-up clip.
- **Rifle aim**: `aim` 585 Rifle_Aim_Turn_Right played once and held. It is a turn-in-place clip: the hips turn from −40° to −140° while the head ends forward. The gun is placed between the hands by code (combat.js:612-623).
- **Rifle fire / recoil**: no body animation. Only the gun object kicks (−0.35 rad) plus flash, smoke and camera shake.
- **Reload**: `reload` 170 (combat.js:684).
- **Wolf QTE kick / jambiya stab**: no player animation. He lies in the procedural knockdown pose; the wolf tumbles off by tween (wolves.js:265-283, 346).

### RAIDERS (basic and feinter) and LEADER (raiders.js)
- **Circling / approach**: walk plus `stance` overlay, body turned up to 50°, retreat walks backwards. Charge and flee use the run clip.
- **Wind-up (telegraph)**: the raise part of `slash` (or `thrust`) slowed so it fills the telegraph, then sped back to ×1 (raiders.js:362-366, 399).
- **Strike**: the rest of `slash` 219 at full speed; recovery is the clip's own tail, then `stance` (raiders.js:427).
- **Double**: `slash` then `slash2` from 1.03 s, i.e. only the last swing of Charged_Slash 242 (raiders.js:421).
- **Thrust (leader only)**: `thrust` 240. Basic raiders have no thrust clip, and pickPattern skips it (combat.js:223).
- **Charge (leader)**: the "crouch" wind-up is just `stance`; the run is the run clip at 6 m/s. There is no charge or shoulder-hit clip.
- **Feint**: `slash` at ×0.9, frozen with retime(0) at 0.32 s, then `stance` (raiders.js:200, 381).
- **Hitch (feinter)**: the wind-up clip frozen with retime(0) for 0.22 s (raiders.js:397).
- **Guard**: `parry` looped. **Deflect**: `parry` restarted.
- **Stagger**: `hit` from 0.05, plus a 0.9 m/s push-back by code.
- **Heavy reaction to a counter**: `hit` from 0 at ×0.85, a 0.6 m shove and a 12° spine flinch.
- **Armored flinch**: additive spine bend only, 7°, no clip (raiders.js:241, 514).
- **Knockdown**: `down` 187 held, 0.85 m slide in code, root lifted out of the sand (raiders.js:282).
- **Yield / sit up**: a 1.1 s crossfade from lying to the code-made sit (raiders.js:293). There is no sit-up clip.
- **Rifle aim**: `aim` 585 held, gun placed by code (raiders.js:526). **Fire**: no body animation, only flash and smoke.

### WOLVES (wolves.js, quadruped.js)
- Everything is procedural shader or tween motion: crouch, lunge, feint hop-back with cower, repelled roll and lift, driven-off run, snarl, howl, trot.
- There are no clips, no bite, no hit reaction and no death.

### Weak or borrowed motions (most serious first)
1. **Guard and parry share one near-static loop.** The same Sword_Parry 147 serves as the held guard, the parry and the perfect parry. Parried blows have no blade-catch motion, and blocked hits have no reaction at all.
2. **Getting up uses a kneel-down clip.** The player gets up by crossfading into `kneel`, a kneel-down clip.
3. **Knockdowns outside combat tilt a held frame.** Wolf bites, grapples and the storm knock the player down by tilting a held kneel frame about 77°.
4. **Raiders' yield is a crossfade.** They go from lying to the code-made sit with no sit-up motion.
5. **The dodge has one direction.** One Stand_Dodge lean is used for every dodge direction, and the perfect dodge has no animation of its own.
6. **The counter is the opening slash.** There is no heavy or finisher attack; step 3 (thrust) acts as the finisher.
7. **The deflect recoil is the hit clip.** It is `hit` from 0.10 at ×1.6.
8. **Raider slash2 is clipped.** It is only the last 0.15 s of Charged_Slash before impact.
9. **Feints and hitches freeze clips.** Both use retime(0) on the wind-up.
10. **The leader's charge has no clip of its own.** It is `stance` and run, with no crouch or impact motion.
11. **Locked-on movement has no combat clips.** Circling and retreat use the walk clip turned or played backwards.
12. **The aim clip is a turn-in-place clip.** Rifle_Aim_Turn_Right is held as a static aim. Firing has no recoil body motion, raiders included.
13. **The kick and stab QTE wins have no player animation.**
14. **Other characters fall back on the sit.** Every non-dhari "kneel" plays the cross-legged sit; walk stands in for run on mani, jaber, moudi and thamer (UNVERIFIED whether those four ever exceed walk speed).

**Not borrowed:** the generic "Attack" clip (4) is NOT reused for sword strikes. The combo uses three distinct clips (219, 97, 240).

## 4. What a replacement clip must satisfy
**Rig and naming**
- Same Meshy 24-bone names. tools/assets.mjs `mergeClip` copies tracks by node name with a rest-orientation correction (assets.mjs:84-128).
- Generate each clip with 3d_rigging on that character's own rigged GLB (`model_url`, `enable_animation`, `animation_action_id`), one GLB per clip. Add it as `models.<id>.clips.<name>` in game/assets.sources.json and bump `pipe`.

**Root motion**
- `sanitizeClips` (assets.mjs:417) removes scale tracks and all non-Hips translations, and pins Hips X/Z (vertical bob is kept). Root motion is thrown away.
- Code supplies every displacement: dodge 1.5 m, lunge 0.35 m, hit push, stagger, 0.85 m knockdown slide. The manifest `travel` record is not read by game code.
- The `fall` list (only `down`) caps hip height by body tilt; a new fall clip must be added to it.

**Clip names the code looks up**
- idle, walk, run, stance, slash, slash2, thrust, parry, dodge, hit, down, aim, reload, kneel, sit, ride, lie, talk, wave, pull, standup.
- FALLBACK chain (humanoid.js:22). HOLD = kneel and down only; everything else loops when played with play() (humanoid.js:420).

**Clips rebuilt in code**
- `sit` and `ride` are deleted and rebuilt from `idle` (assets.mjs:204). A generated sit or ride is discarded, and changing idle changes the seated upper body.
- `kneel` must be a kneel-and-stand clip (≥0.15 m hip drop with a plateau) or the re-cut is skipped.
- `talk` gets the 30° head cap.

**Timing constants to re-measure for any new clip**
- combat.js:86 steps: slash from 0.3, hit 0.53, ×1.3 · slash2 from 0.56, hit 0.8, ×1.3 · thrust from 0.62, hit 0.86, ×1.2.
- dodge from 0.12 at ×2.4; hit from 0.05/0.10 at ×1.5/1.6.
- raiders.js:35 CLIP: slash {from 0.1, raised 0.42, hit 0.53} · slash2 {from 1.03, hit 1.18} · thrust {from 0.18, raised 0.62, hit 0.86}.
- ch5.js:28 THAMER_RISE 2.8 s.

**Layering and pose sampling**
- Clips are split into lower (Hips and legs, regex humanoid.js:28) and upper parts. `stance` and `parry` play as upper-body overlays over walking legs, so their upper body must work on top of the walk.
- `humanoidMeasure` reads walk and run in-place foot cycles to get stride and cycle count; sit, kneel, lie and ride are sampled at 98% of their duration for ground and saddle offsets (humanoid.js:62-120). Locomotion clips must be `_inplace` with clean foot cycles, and pose clips must end in their final pose.

**Weapon grip**
- Weapons hang on socket `gripR`, built from the RightArm/ForeArm/Hand bind pose (humanoid.js:205-219). The rifle is fitted from gripR to `handL`, so an aim clip must put the left hand forward along the barrel line.

**Camel and wolf**
- Neither has a skeleton. The animation library is biped only: preview paths are under /biped/, there are 5 human groups, and a "ride" search returns nothing. ASSETS.md:56: "Auto-rig is humanoid-only."
- Clip-driven camels or wolves would need a rigged quadruped GLB from another source plus a rewrite of quadruped.js (shader rig, planted-pad IK) and wolves.js. UNVERIFIED whether any Higgsfield tool can rig a quadruped.

**Library candidates** (read-only `animation_actions`, no jobs started, nothing paid)
- Blocks: Block1–10 (138–146).
- Parries: Sword_Parry_Backward and _1–5 (148, 151–155), Two_Handed_Parry 149.
- Dodges: Stand_Dodge_1/2/3 (157, 162, 164), Roll_Dodge 158–163.
- Strikes: Charged_Upward_Slash 221, Sword_Judgment 102, Weapon_Combo 199/202/241, Triple_Combo_Attack 105, Double_Combo_Attack 92.
- Hits and falls: Hit_Reaction_1 179, Knock_Down_1 190.
- Get-up and sit-to-stand: Stand_Up1–10 (344–353), Sit_to_Stand 53.
- Movement and kicks: Walk_Backward_with_Sword_inplace 687, Simple_Kick 103, Spartan_Kick 206, Side_Shot 104.
- No strafe or side-step clip exists, and there are no riding or quadruped clips.

## 5. UNVERIFIED
- How any of this looks on screen: nothing was rendered. In particular the twisted 585 aim pose and Stand_Dodge with a non-sideways dodge.
- What weather.js animates; it was not read in detail.
- Whether the visual direction of Meshy's Stand_Dodge is left or right.
---

# SOUND AUDIT — هيبة الصحراء ١٨٩٩ (read-only; nothing in the repo was changed)

Scripts and raw numbers are in /tmp/claude-0/-home-user-haybat-al-shra-1899-v2/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/msaudit/:
- measure.tsv: ffprobe, ebur128 and silencedetect results.
- analyze.tsv: noise floor, how each file ends, spectrum.
- onset.tsv and env.py: envelopes.
- render.tsv: each game sound rendered in headless Chrome's OfflineAudioContext through the game's own master chain (gain 0.9, then the compressor), with the gains taken from audio.js.

## 0. Basic facts
- **Audio files:** there are 34, all in app/public/assets/audio. manifest.json "audio" lists the same 34 and nothing else loads audio. No two files are identical (md5 checked).
- **No voice files exist.** The game has no voiced dialogue: `vol.voice` is never used, and a dialogue line plays only a synthesized blip (audio.js:546).
- **How files are processed** (game/tools/assets.mjs:631-636):
  - one ffmpeg `loudnorm` pass, targeting -20 LUFS for SFX and -24 for music, true peak -3, LRA 11;
  - conversion to 44.1 kHz mp3: 96k mono for SFX, 128k stereo for music;
  - there is no trim and no fade. None of the 34 entries in game/assets.sources.json sets `trim` or `fade`.
- **Which models made the files:**
  - SFX: `mirelo` (mirelo_text_to_audio, ASSETS.md:7).
    - Batch 1 is named in docs/STATE.md:172-181.
    - The 14 SFX from phase 2 are covered by the note in docs/assets-p2-jobs.json.
    - For batch 2 (howl, water, calf, drum, gust, rain; STATE.md:192) no model is written down. I inferred mirelo from ASSETS.md.
  - Music: `sonilo_music`, 40 s per track.
  - **The prompts are not recorded anywhere in the repo (UNVERIFIED).** I grepped docs and game. I did not call any Higgsfield tool; the history tool is meant for user-requested browsing only.
- **Every file is exactly the length that was generated.** SFX decode in Chrome to 1.0, 1.5, 2.0, 3.0, 4.0, 5.0 or 8.0 s. All music decodes to 40.03 s. Raw ffprobe durations are about 0.04 s longer (mp3 padding).

## 1. Per-file table
Columns:
- I = integrated LUFS of the file.
- TP = true peak (dBTP).
- End = level of the last 50 ms, in dB relative to the file's peak. Higher than about -20 means the sound is cut off mid-sound.
- Mmax = momentary max LUFS as heard in game: file × call volume × bus × master 0.9 × compressor.
- Silencedetect at -50 dB found no leading or trailing silence in any SFX. Music starts with 0.05-0.14 s of silence.

LRA shows 20.0 for every 3 s file. That is a measurement artifact (the window is too short), so I left LRA out for files under 4 s.

| file | job (date) | model | I | TP | dur s | ch | End | Mmax | notes |
|---|---|---|---|---|---|---|---|---|---|
| music_march | 3508015c (11-15) | sonilo | -24.2 | -9.8 | 40 | 2 | -88 | -25.5 | LRA 7.1; content tops out near 10 kHz; fades out over the last ~5 s |
| music_night | da597c72 (11-15) | sonilo | -24.5 | -13.2 | 40 | 2 | -59 | -27.7 | LRA 13.5; only to 5.3 kHz (dull); fades out at the end |
| music_haya | 106c11e0 (11-15) | sonilo | -23.8 | -6.8 | 40 | 2 | -89 | -23.0 | to 11.5 kHz; fades out over ~6 s |
| music_battle | e1f672a8 (11-20) | sonilo | -22.6 | -8.7 | 40 | 2 | -74 | -25.4 | to 15.7 kHz; fades out over ~4 s |
| music_chase | ac361f62 (11-20) | sonilo | -23.3 | -4.1 | 40 | 2 | -73 | -23.9 | to 15.9 kHz; fades out over ~5 s |
| music_coldopen | 3c1fca20 (11-20) | sonilo | -22.7 | -10.1 | 40 | 2 | -88 | -26.4 | LRA 13.2; only to 6.3 kHz; fades out over ~7 s |
| music_victory | 969eef0d (11-20) | sonilo | -24.0 | -8.2 | 40 | 2 | -60 | -20.6 | one-shot; routed through the SFX bus |
| sfx_musket | 2b0c1548 (11-20) "musket_shot" | mirelo | -20.2 | -3.4 | 3.0 | 1 | -28 | -17.4 | **1.1 s of pre-roll at -20 dB, then the bang at 1.12 s, then a 2nd loud burst at 1.84 s** |
| sfx_shot | c4c0cbfb (11-15) | mirelo | -19.8 | -3.4 | 3.0 | 1 | -50 | -16.5 | clean bang at 0.13 s; small 2nd event at 2.1 s |
| sfx_clash | 88554426 | mirelo | -20.4 | -5.5 | 1.5 | 1 | -25 | -16.6 | **two clangs, at 0.00 and 0.45 s**; rings at -5..-12 dB until the cut |
| sfx_scrape | d84f0727 "parry_scrape" | mirelo | -23.6 | -3.8 | 1.5 | 1 | -66 | -21.0 | two hits, at 0.0 and 0.3 s |
| sfx_staff | db16abd0 "sword_on_staff" | mirelo | -23.8 | -3.7 | 1.0 | 1 | -57 | -20.7 | two hits; **never played** |
| sfx_whoosh | 608b22cf | mirelo | -23.3 | -3.3 | 1.0 | 1 | -28 | -17.6 | tail at -15 dB |
| sfx_whoosh2 | 1239b281 "whoosh_heavy" | mirelo | -20.4 | -7.4 | 1.5 | 1 | **-10** | -17.8 | **swishes at 0.11 and 1.26 s; cut at -3 dB** |
| sfx_grunt | 5702bd38 | mirelo | -20.4 | -3.9 | 1.0 | 1 | -20 | -19.5 | **noisy pre-roll at -11 dB; the voice comes at 0.5 s** |
| sfx_bodyfall | c1d4c4c7 | mirelo | -22.0 | -3.2 | 1.5 | 1 | -15 | -17.5 | impact at 0.1 s, then -4..-13 dB rumble to the cut; noise floor -25.7 dBFS |
| sfx_reload | e9539d94 | mirelo | -17.4 | **-1.1** | 3.0 | 1 | -44 | -18.3 | clicks at 0 and 0.1 s, then a hiss bed at -33 dB for 2.9 s; TP above the -3 target |
| sfx_whiz | 6f5bfcad "ball_whiz" | mirelo | **-29.0** | -3.8 | 1.0 | 1 | -50 | -29.1 | a 50 ms transient, then hiss at -30 dB; loudnorm missed its target by 9 LU |
| sfx_heartbeat | b7c6735f | mirelo | -22.0 | -3.4 | 3.0 | 1 | -57 | -22.4 | heartbeats every 0.80 s (75 bpm) in a 3.0 s loop: **a 0.58 s gap at every loop point**; content only to 1.1 kHz |
| sfx_drum | 5c9fdc22 | mirelo | -22.6 | -3.4 | 2.0 | 1 | -27 | -19.5 | **three hits, at 0, 0.58 and 1.2 s**; only to 2.2 kHz |
| sfx_bell | 5899f2c6 "bell_running" | mirelo | -20.4 | -3.3 | 3.0 | 1 | -24 | -16.7 | strikes at 1.0, 1.36, 2.53 and 2.82 s |
| sfx_camels_panic | d2b73dd0 | mirelo | -20.6 | -3.3 | 3.0 | 1 | -37 | -15.2 | |
| sfx_wolf_close | 458c0edf "wolf_snarl" | mirelo | -20.6 | -3.5 | 2.0 | 1 | -15 | -16.0 | cut off |
| sfx_camel | b376d5ec (11-15) | mirelo | -22.6 | -3.2 | 3.0 | 1 | -28 | -17.0 | bellow at 1.1 s; floor -21 dB after it |
| sfx_snarl | cad14df3 | mirelo | -20.4 | -3.6 | 2.0 | 1 | -17 | -18.4 | cut off |
| sfx_torch | 8891806f | mirelo | -20.4 | -4.6 | 2.0 | 1 | -19 | -17.8 | |
| sfx_qata | ce74e8e2 | mirelo | -19.7 | -8.8 | 4.0 | **2** | -14 | -17.9 | cut at -2 dB |
| sfx_thunder | a9e58987 | mirelo | -19.2 | -6.8 | 5.0 | **2** | **-10** | -17.2 | **gets louder to the end and is cut at its loudest point**; only to 0.74 kHz |
| sfx_pulley | 9b70a64b | mirelo | -21.6 | -3.2 | 3.0 | 1 | -41 | -16.6 | first creak at 1.18 s |
| sfx_howl | f539c0fe (11-15 b2) | mirelo* | -20.0 | -11.3 | 5.0 | 1 | -36 | -15.6 | **content only to 1.46 kHz (muffled)** |
| sfx_water | e9bea3d1 (b2) | mirelo* | -18.1 | -3.2 | 3.0 | 1 | -42 | -15.1 | |
| sfx_calf | 62fee302 (b2) | mirelo* | -21.3 | -3.4 | 2.0 | 1 | -20 | -19.2 | cry at 0.46 s; floor -22 dB |
| sfx_gust | 6edbd57b (b2) | mirelo* | -21.4 | -4.4 | 4.0 | 1 | -18 | -15.6 | only to 1.8 kHz |
| sfx_rain | 8e434054 (b2) | mirelo* | -19.6 | -3.6 | 8.0 | 1 | -15 | -14.9 | **never played**; marked as a loop, but it starts at -37 dB and ends at -15 dB, so the loop point would dip |

\* model inferred, see section 0.

## 2. Every sound event in the game
Event wiring is in game/src/audio/audio.js:506-581 and ui/combat-hud.js:89-92. Mmax figures are the Chrome renders.

**Movement**
- Player footsteps on sand, soft sand or gravel → **SYNTH**: one or two filtered noise bursts (audio.js:327-333, 510-513).
  - Mmax: walk -50, run -47, gravel -46.
- Camel footsteps while riding → **SYNTH**: a 430 Hz lowpass noise burst. Mmax: walk -47, run -45.
- Companion, raider, free-camel and wolf footsteps → **SILENT**. Only player.js:184 emits a step event.
- Mount / dismount → SAMPLE sfx_camel at 0.7, and at 0.5 with rate 0.92.
- Knockdown → **SYNTH**: a 70→38 Hz sine thump plus a noise burst (Mmax -27).
- Wind rush while riding fast → **SYNTH** band-pass noise. Mmax -27 at the pace gait, **-20 at the gallop**.

**Sword fight**
- Dhari's swing → SAMPLE sfx_whoosh / sfx_whoosh2, alternating, rate 1.05 + 0.06 × combo.
- Enemy strike → SAMPLE whoosh / whoosh2 with a rate of 0.94-1.06.
- Enemy telegraph → SAMPLE sfx_grunt (rate 0.78 for a charge).
- Leader's charge → SAMPLE grunt three times, at rates 0.78 (telegraph), 0.7 (audio.js:560) and 0.55 (combat-hud.js:92), plus drum at rate 0.62. All fire within one frame (raiders.js:328 then 389).
- Feint → SAMPLE grunt at 0.4 volume, rate 1.1.
- Hit on a body → **SYNTH** thump plus noise (Mmax -31) and SAMPLE grunt. A counter adds clash at rate 0.8.
- Block → SAMPLE sfx_scrape plus clash at rate 1.2.
- Parry → SAMPLE sfx_clash (which holds two clangs) plus a **SYNTH** 1800→1200 Hz sine "ting" (Mmax -42).
- There is no separate "perfect parry" sound.
- Dodge → SAMPLE whoosh2 at rate 1.35 plus a **SYNTH** footstep.
- Evade → SAMPLE sfx_scrape at rate 1.6, a metal scrape standing in for "sand hiss".
- Perfect dodge → the evade sound plus whoosh2 again, at rate 0.8.
- Whiff → SAMPLE whoosh at rate 0.66.
- Body fall → SAMPLE sfx_bodyfall.
- Knockdown in a fight → SYNTH thump plus SAMPLE grunt.
- Low poise → SAMPLE sfx_heartbeat loop at 0.75, on the ambience bus.
- Enemy down, yield, flee, the counter window (riposte), the close-quarters prompt (QTE) and drawing or sheathing a sword or the jambiya → **SILENT**.
- Fight start → music_battle. Fight won → music_victory sting.

**Rifle**
- Dhari's shot → SAMPLE sfx_musket. The bang comes 1.12 s after the trigger.
- Aiming → **SILENT**.
- Reload → SAMPLE sfx_reload.
- Raider shot → SAMPLE musket (positioned in space) plus sfx_whiz.
- Cold-open shots → sfx_musket plus whiz (ch0.js:197).
- **ch5 shots → a different file, sfx_shot** (walk-lib.js:64), even though ch5 deliberately echoes the cold open.

**Wolves**
- Telegraph → SAMPLE sfx_snarl at rate 0.9.
- Lunge → **SILENT**.
- Feint → snarl at rate 1.25.
- Whiff → whoosh at rate 0.62 plus a SYNTH burst.
- Repelled → snarl at rate 1.5 plus sfx_torch.
- Bite → snarl plus a SYNTH thump; plus calf if the bite is not on Dhari.
- Grapple → sfx_wolf_close plus a SYNTH thump.
- Driven off → snarl at **rate 1.7** used as a "yelp".
- Howl → SAMPLE sfx_howl (scripted in ch1, ch3 and ch4).
- Torch swing → sfx_torch.

**Animals**
- Camel bellow (rates 0.78-1.3), camels panicking, calf cry, sandgrouse, and the bell on الوضحا (repeating in ch1, looped in the raid) are all samples.

**Environment**
- Wind bed → **SYNTH** noise. About -38.5 at typical strength 0.3, -26 at full.
- Storm whistle and storm bed → **SYNTH** (-28).
- Gust warning / gust → SAMPLE sfx_gust.
- Campfire and crackles → **SYNTH** noise with random pops (-30.5 close up). sfx_torch is not used for the fire.
- Night insects → **SYNTH** 4300 Hz sine chirps.
- **Rain in the ch5 finale → SILENT.**
  - The rain is visual only (ch5.js:207, 676).
  - sfx_rain is downloaded with the "common" group but never played.
  - The storm bed only turns on below 400 m visibility (audio.js:373), and rain only brings it down to about 420 m (weather.js:198).
- Thunder → SAMPLE, cut off.
- Well → pulley and water samples. Drinking → sfx_water.

**Story cues and survival**
- Firasa focus pad → SYNTH 110 + 164.6 Hz sines.
- Firasa ping → SYNTH sine.
- Seen / star found / objective / ch3 clues → **SYNTH** plucked triangle notes on a Hijaz scale.
- Holding steady starts:
  - music and ambience duck by 9 dB;
  - a **SYNTH** heartbeat runs from 60 to 96 bpm;
  - each stage plays a SYNTH low tone.
- Holding steady succeeds → SAMPLE drum (which has **three** hits; the design says one) plus a SYNTH exhale. A failure → SYNTH thump.
- Thirst at 40, 30 and 15 → SYNTH exhale, SYNTH dry breath, and a SYNTH heartbeat at 72 bpm.
- Collapse → SYNTH thump plus drum at rate 0.7.
- A failed beat → drum at rate 0.7. A chapter card → drum at rate 0.85.
- The cold-open and ch5 "echo" thumps → SYNTH.

**UI**
- Menu buttons → **SILENT** (menus.js:22 only unlocks audio and vibrates).
- Choosing an option → SYNTH confirm (-31.5).
- Hint → SYNTH tick (-54).
- Dialogue line → SYNTH 700 Hz blip (-58).
- A "back" sound is defined but never used.

**Music**
- Six looping sonilo tracks (march, night, haya, chase, coldopen, battle) and one victory sting.

## 3. Causes of the inconsistency, ranked by how audible they are likely to be
**1. Two different sound worlds sit side by side.**
- Generated samples land at Mmax -15 to -22 LUFS.
- The code-made sounds are far quieter, perfectly dry, and plainly synthetic:
  - footsteps -45 to -50, which is **28-35 LU below a sword whoosh (-17.6)** and about 15-19 LU under the music (integrated -31 to -32);
  - the body-hit layer -31, which is 12-15 LU under the grunt (-19.5) and clash (-16.6) it plays with;
  - UI -31 to -58.
- The game has two different heartbeats:
  - a sample (-22.4, fixed 75 bpm, a hiccup every 3 s);
  - a synth made of 62/50 Hz sine thumps (-27.7 per beat).
- The riding rush jumps to -20 at the gallop, louder than the music.

**2. Timing inside the samples: the sound comes late, or twice.**
- Musket: the bang comes **1.12 s after the muzzle flash**, followed by a second report at 1.84 s. This affects Dhari's rifle, the raiders, and the cold open.
- Grunt: the voice comes 0.5 s late, after noisy pre-roll.
- Clash: two clangs per parry or block (0 and 0.45 s).
- Scrape and staff: two hits each.
- Drum: three hits where the design wants one.
- whoosh2: two swishes, 1.15 s apart.
- Camel bellow lands at +1.1 s, bell at +1.0 s, pulley at +1.18 s.

**3. Sounds stop abruptly.**
- 11 of 27 SFX end within 21 dB of their own peak, and neither the pipeline nor `sfx()` (audio.js:236-248) fades them.
- The worst: thunder -9.8 dB (cut at its loudest), whoosh2 -10.3, qata -13.9, bodyfall / wolf_close / rain -14.9, snarl -17, gust -17.5, torch -19.4, calf -20.2, grunt -20.4.

**4. The music audibly ends and restarts about every 38 s.**
- All six looping tracks are 40 s pieces that fade out over their last 3-7 s.
- The loop crossfade (audio.js:195-203, 2 s) begins at 38 s. By then the track is already 15-26 dB down, so you hear a fade-out and then the intro again.
- The tracks also differ in brightness: night and coldopen stop at 5-6 kHz, battle, chase and victory reach about 16 kHz. You hear it when tracks change, e.g. night→battll→night in ch3 (ch3.js:463, 495).

**5. Heavy pitch-shifting fakes variety, and copies of one sample get stacked.**
- One grunt serves Dhari and every raider, at rates 0.55-1.25 (about -10 to +4 semitones).
- The wolf "yelp" is the snarl at ×1.7 (+9 semitones). The evade "sand hiss" is the metal scrape at ×1.6 (+8). The whiff is the whoosh at ×0.62 (-8).
- The leader's charge stacks the same grunt three times (0.78 / 0.7 / 0.55).
- A perfect dodge plays whoosh2 twice (1.35 / 0.8).
- Stacked copies at nearby pitches sound phasey.

**6. Each sample brings its own noise and room; the synth sounds have none.**
- There is no reverb anywhere (no ConvolverNode in src).
- Background noise floors vary widely between files:
  - noisy: bodyfall -25.7 dBFS, qata -24.5, grunt -29.4, snarl -29.9, clash -31;
  - clean: scrape -70.8, heartbeat -66.6, staff -60.4.
- Hiss tails switch on with the sound: reload -33 dB below peak for 2.9 s, whiz -30 dB, camel -21 dB, calf -22 dB.
- Some files have little high-frequency content: howl ≤1.46 kHz, thunder ≤0.74 kHz, heartbeat ≤1.1 kHz, drum ≤2.2 kHz, gust ≤1.8 kHz. Most others reach 22 kHz.

**7. Repeated sounds never vary.**
- These always play the same buffer at the same rate and volume: musket, reload, bodyfall, wolf_close, water, the card drum, and the mount bellow.
- There is only one variant of the grunt, clash and scrape, and two whooshes.

**8. Level spread and buses.**
- Files measure -17.4 to -29.0 LUFS integrated. One-pass loudnorm misses its target on clips under 5 s.
- At the volumes the game uses, SFX peak (Mmax) between -14.9 and -22.4, about 7.5 LU apart, plus whiz at -29.1.
- The victory sting goes through the SFX bus (audio.js:211). It is about 4 LU louder than the music it follows (-27 vs -31 integrated) and ignores the music volume slider.

**9. The master "limiter" pumps.**
- It is a DynamicsCompressor (threshold -9, ratio 6, knee 8; audio.js:87-88).
- Measured in Chrome, it adds +2.84 dB of automatic makeup gain to everything below about -12 dBFS.
- Peaks between -6 and 0 dBFS are squeezed into -3.8 to -1.7 dBFS.
- So each loud hit pulls the music and ambience down by about 2-4.5 dB for roughly 0.2 s.

**10. Missing or never-used sounds.**
- The ch5 rain makes no sound.
- sfx_rain and sfx_staff ship but are never played.
- Section 2 lists the silent events: footsteps of everyone but the player, wolf lunge, riposte, the close-quarters prompt, enemy down / yield / flee, aiming the rifle, menu taps.

**11. Smaller issues.**
- The SFX bus is never ducked (audio.js:94).
- In ch3, the 9 dB duck "so the fire crackles alone" (ch3.js:291) also ducks the fire, because the fire bed is on the same ambience bus (audio.js:109, 93).
- MAX_VOICES is 14 (audio.js:37). Long samples such as the 3 s musket hold a voice for their whole length, and new sounds are silently dropped once the limit is hit (audio.js:240, 308). Whether this happens in real fights is UNVERIFIED.
- Stereo: the music is stereo, and so are qata and thunder (not spatialized). Every other SFX is mono, and is only panned when a position is passed.

## 4. Sounds to generate so every non-dialogue sound is a Higgsfield sample
Credit figures use the prices in ASSETS.md:7 (0.75 cr per SFX, 2.5 cr per 40 s of music). Current prices are UNVERIFIED.

**A. Replace the synthesized sounds (about 45 sounds, including variants).**
- Footsteps on sand: walk ×4, run ×4. Soft sand ×3. Gravel ×3.
- Camel pads: walk ×3, pace / gallop ×3.
- Blade on body / cloth ×3.
- Heavy fall on sand ×2.
- One clean heartbeat (a single beat, to replace both the synth and the loop).
- One exhale and two dry breaths.
- Seamless loops (7): calm wind, strong wind, sandstorm, storm whistle, campfire crackle, desert night insects, riding wind rush.
- One cinematic low thump.
- Oud plucks on the Hijaz scale (one pitched sample, or eight separate notes).
- Firasa pad loop, firasa ping, steady-stage hit, and a parry ring (optional).
- UI ×5: tap, confirm, back, hint, dialogue advance.

**B. Give the silent events a sound (about 10).**
- A rain loop. The existing sfx_rain can be used if its loop point is fixed.
- Wolf paws / panting, and a wolf lunge bark.
- Raider: groan when down or yielding, footsteps when fleeing.
- A counter-window cue and a close-quarters glint cue.
- Rifle: aiming / blowing on the match.
- Sword draw and sheathe, jambiya draw.
- NPC footsteps can reuse the footsteps from A.

**C. Regenerate the flawed files (about 17).**
- Musket with the bang at t=0 and a single report.
- Clash with one hit.
- Scrape with one hit, plus a separate sand hiss for the evade.
- Drum with one hit.
- whoosh2 as one swish, plus 2 more whoosh variants.
- Voices: Dhari grunts ×3, raider grunts ×3, and a war cry for the leader.
- A wolf yelp.
- Thunder with its full tail.
- Howl with full high-frequency content.
- A clean bodyfall.
- A heartbeat loop that loops cleanly, if the loop is kept.
- Reload and whiz without the hiss tails.

**D. Music (6).**
- Loopable versions of march, night, haya, chase, coldopen and battle, with no fade-out ending. Alternatively, trim the current tracks and add loop points.

**Total: roughly 70 SFX generations and 6 music tracks, about 52 + 15 credits.**

**Generating alone will not fix it.** Causes 3-5 and 8-11 are in the pipeline and in audio.js:
- fades;
- loudness normalization applied per event;
- milder pitch rates;
- variant pools;
- a shared reverb;
- the victory sting's bus;
- the compressor settings.
---

HIGGSFIELD CAPABILITY AND COST AUDIT: motion and sound (read-only, 2026-11-28)

I made only free or read-only calls: models_explore, animation_actions, estimate_audio_cost, search_sound_effects, get_preset_instructions, apps_search, balance and transactions. transactions failed with a server schema error, so I could not confirm costs from the spend history.
I did NOT call any generate_*, preview_sound_effect, download_sound_effect or gpu_* tool, and I started no job.
I did not quote 3D costs today. The only quote path is generate_3d with get_cost, which is a generate_* tool and against the rules.
Scratch file: /tmp/claude-0/-home-user-haybat-al-shra-1899-v2/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/msaudit/loudness.txt

## 4. Credit balance
balance → {"credits":454.48,"subscription_plan_type":"pro"}

## 1. Character animation

**Tools that exist (models_explore type:3d):**
- These models take `enable_rigging` + `enable_animation` + `animation_action_id` (an integer from 0 to 696), one clip per job:
  - image_to_3d
  - meshy_image_to_3d
  - multi_image_to_3d
  - meshy_multi_image_to_3d
  - meshy_v7_image_to_3d
  - meshy_v6_text_to_3d
- `3d_rigging` (also listed as `meshy_rigging`, provider Meshy):
  - Inputs: a public GLB `model_url`, `height_meters`, `enable_animation`, `animation_action_id`.
  - It has no prompt or motion input of any kind.
- The animation library is a fixed catalogue of 678 actions:
  - WalkAndRun 176, BodyMovements 158, DailyActions 157, Fighting 154, Dancing 33.
  - Every preview URL sits under `.../preview/biped/`.
- Higgsfield's game reference /website-builder-flow/references/game-meshy-api says: "All presets are biped mocap — they only fit humanoid rigs."

**Can a NEW move be made from a text prompt or a reference video? NO.**
- No 3D model takes a motion prompt. The animation input on every 3D model is only the integer `animation_action_id`.
- The motion-transfer models output video (`output_type: video`), not a skeleton or GLB:
  - hf_mult_motion_control (Genjutsu)
  - hf_mult_motion_control_flash (Genjutsu Lite)
  - kling3_0_motion_control
  - the motion_control tool
- sam_3_3d_body turns one image into one static body GLB. It is a single pose, not a clip.
- apps_search for "anim", "rig" and "motion" found no mocap or rigging app. The only hit was a video match-cut app.
- Conclusion: we can only pick from the library, applied to our existing rigged characters.
- The project already does this: docs/ASSETS.md:54 runs glb_merge_anims.py, and docs/assets-p2-jobs.json records the Dhari, raiderA and leader clips.

**Cost per clip:**
- Extra clip on a rigged GLB: 8 credits. Source: docs/ASSETS.md:6 and docs/assets-p2-jobs.json:2. The game-3d-animation reference also says "~8 credits each".
- New character (image_to_3d + rig + first clip): 38 credits. meshy_v7: 47.5 credits. Source: docs/ASSETS.md:5.
- These prices were NOT re-quoted today (UNVERIFIED as current).

**Combat coverage in the library: good for melee and rifle, nothing for riding.** Candidates as id and name (ids marked * are already used per assets-p2-jobs.json):

| Need | Candidates |
|---|---|
| Sword slashes | 219* Right_Hand_Sword_Slash, 97* Left_Slash, 4 Attack, 242* Charged_Slash, 221 Charged_Upward_Slash, 240* Thrust_Slash, 102 Sword_Judgment, 99 Reaping_Swing |
| Combos | 92 Double_Combo_Attack, 105 Triple_Combo_Attack, 199 Weapon_Combo, 202 Weapon_Combo_1, 241 Weapon_Combo_2, 91 Double_Blade_Spin, 93 Dodge_and_Counter |
| Stance and footwork | 89* Combat_Stance, 85 Axe_Stance, 630/631 ForwardLeft/Right_Run_Fight_inplace, 687 Walk_Backward_with_Sword_inplace, 580/590 Sword_and_Shield_Alert_Turn_Left/Right, 88 Chest_Pound_Taunt, 101 Sword_Shout |
| Block | 138–146 Block1–Block10 (there is no Block7) |
| Parry | 147* Sword_Parry, 148 Sword_Parry_Backward, 151–155 Sword_Parry_Backward_1–5, 149 Two_Handed_Parry |
| Dodge / roll | 156*, 157, 162, 164 Stand_Dodge (base and _1–_3); 158–161, 163 Roll_Dodge (base and _1–_4) |
| Hit reactions | 178* Hit_Reaction, 179 Hit_Reaction_1, 171 Hit_Reaction_to_Waist, 174–176 Face_Punch_Reaction (base, _1, _2), 173 Slap_Reaction, 177 Gunshot_Reaction, 7/608 BeHit_FlyUp (608 is in place) |
| Knockdown | 187* Knock_Down, 190 Knock_Down_1, 366 falling_down, 180 Shot_in_the_Back_and_Fall |
| Death | 8 Dead, 189 dying_backwards, 188 Fall_Dead_from_Abdominal_Injury, 183 Shot_and_Fall_Backward, 184 Shot_and_Fall_Forward, 185 Shot_and_Slow_Fall_Backward, 182 Shot_and_Blown_Back, 186 Strangled_and_Fall_Forward |
| Get up | 344–353 Stand_Up1–Stand_Up10, 53* Sit_to_Stand_Transition_M, 365 Kneel_on_One_Knee_and_Stand. UNVERIFIED that the Stand_Up clips start lying down; I judged by name only and did not view the GIFs. |
| Rifle aim / turn | 585* Rifle_Aim_Turn_Right, 573 Rifle_Turn_Left, 95 Gun_Hold_Left_Turn |
| Rifle fire | 104 Side_Shot, 98 Run_and_Shoot, 234/690 Walk_Forward_While_Shooting, 233/680 Walk_Backward_While_Shooting, 235 Forward_Roll_and_Fire, 236 Draw_and_Shoot_Left. 232 Cowboy_Quick_Draw_Shooting is likely a pistol. Whether the "Gun" clips use a rifle or a pistol is UNVERIFIED. |
| Rifle reload | 170* Standing_Reload, 165 Kneeling_Reload, 168 Prone_Reload, 166/666 Running_Reload, 167/670 Slow_Walk_Reload, 169 Forward_Reload_Subtle |
| Rifle carry | 511/654 Rifle_Charge, 425 Vault_with_Rifle, 528/694 Walk_Left_with_Gun, 529/685 Walk_Backward_with_Gun, 527/623 Crouch_Walk_Left_with_Gun |
| Unarmed and throws | 103 Simple_Kick, 206 Spartan_Kick, 212 Elbow_Strike, 213 Leg_Sweep, 220 Shield_Push_Left, 90 Counterstrike, 239 Crouch_Pull_and_Throw, 421 Over_Shoulder_Throw |
| Mounting / riding | **NONE.** Searches for "ride" and "horse" found no riding clip. "mount" returned only 436 Ladder_Mount_Start and 458 Unicycle_Jump_Dismount. The closest sitting stand-ins are 33/32 Chair_Sit_Idle_M/F, 362/363 Sit_Cross_Legged(_on_Floor), 57 Stand_to_Sit_Transition_M, 60 Walk_to_Sit. A dagger "stab" search returned 0. |

Clips without the `_inplace` suffix carry root motion (docs/ASSETS.md:48). The library can bake a scale into the root bone, which glb_merge_anims.py fixes (game-3d-animation reference, Step 5).

Example budget: 10 new clips × 8 credits = 80 credits per character. Doing that for 3 fighters is about 240 credits of the 454.48 balance (arithmetic on the recorded price).

## 2. Quadrupeds (camel, wolf): CANNOT
- The image_to_3d `enable_rigging` parameter says: "Auto-rig ... with a humanoid skeleton ... non-bipeds (animals, objects) may rig poorly."
- The game-3d-animation reference says: "The auto-rig is humanoid-only."
- The game-meshy-api reference says: "Humanoid only ... a quadruped returns 422 — Pose estimation failed." It adds that Meshy's own web app has a 4-legs rig, but the API, which is what Higgsfield's 3d_rigging uses, does not.
- The animation library is biped only: a "dog" search returned 0.
- The Tripo models in the catalogue (tripo_3d, tripo_h3_1_*, tripo_p2_image_to_3d) expose no rig or animation parameters.
- **Alternative inside Higgsfield: none that generates motion.**
  - The only route is procedural: bundled headless-Blender scripts (proc_rig_dragon.py, proc_weights.py, proc_anim_dragon.py) running in the Higgsfield sandbox.
  - That is the same kind of code-made rig the game already uses (docs/ASSETS.md:56), not AI motion.
  - Video models can render a walking camel as a video, but not as a GLB clip.

## 3. Sound

**Audio models (models_explore type:audio), with prices from estimate_audio_cost:**
- **mirelo_text_to_audio** (FAL, "SFX ... Game pipeline only"):
  - Required `duration`; prompt only; no media input.
  - Price is 0.25 credits per second, linear: 0.5 s = 0.13, 1 s = 0.25, 3 s = 0.75, 10 s = 2.5, 30 s = 7.5, 120 s = 30.
  - Maximum duration is not stated, and a quote does not validate it (UNVERIFIED).
  - The game-audio reference forbids passing `seed`, so a sound cannot be seed-locked.
- **seed_audio** (ByteDance Seed Audio 1.0):
  - The video-sound-design workflow uses it for generated SFX ("isolated, no music, no voice, about N seconds").
  - 0.8 credits per request, with no duration parameter.
  - Accepts up to 3 audio_references; whether they steer the sound of an effect is UNVERIFIED.
- **sonilo_music** (FAL, "Game pipeline only"): about 0.0625 credits per second (40 s = 2.5, 180 s = 11.25). Required duration; the game-audio reference recommends 30–40 s, looped.
- **elevenlabs_music_v2**: 3–600 s, `force_instrumental`, up to 4 variants. 60 s = 3.84 credits.
- **elevenlabs_music_v2_5**: same limits. 60 s = 8.72 credits.
- Suno is not in the catalogue.
- The video models with native audio (Kling, Wan, Cinema Studio) only make sound attached to a video, not standalone SFX.
- Speech models (elevenlabs_v4, seed_audio, qwen_audio_tts, text2speech_v2, inworld) are out of scope.

**Sound-effect library:**
- search_sound_effects searches the Epidemic Sound catalogue. Searching is free (no credits).
- The video-sound-design workflow calls the library "no credits", but previews and downloads use up an allowance or quota whose size is not given.
- Licence terms the tools state:
  - "One download covers one track in one video."
  - "Never reuse a previous video's link, downloaded file or imported audio asset."
- The tools say nothing about games or interactive use. Shipping these files in a game is UNVERIFIED and looks outside the stated per-video terms. I would not use the library for the game without confirming the licence.
- What the searches found:
  - Good: sword clashes, antique musket shots, cocks and scrapes, footsteps on sand (barefoot, boots, sandals), wolf howls.
  - No real camel vocalisations: "camel" returned "Birds, Tropical, Camel, Blater" and donkeys.

**Consistent family of sounds:**
- Partly. One model with a fixed prompt template gives a shared style, but there is no seed and no reference input on mirelo, and output loudness varies.
- Higgsfield's own game-audio reference says the models "output clips at different formats and loudness". It tells you to normalise each layer:
  - voice about −6 dBFS
  - SFX −10 to −12 dBFS
  - music −18 to −20 dBFS
  - final true peak ≤ −3 dBFS
- Measured on the shipped files (app/public/assets/audio, 27 SFX + 7 music; full numbers in loudness.txt):
  - SFX peaks cluster around −3.2 to −5.7 dB, so they look peak-normalised.
  - SFX average levels range from −16.4 dB (sfx_torch) to −32.8 dB (sfx_whiz), a 16 dB spread.
  - Most SFX are mono at 96 kbps; sfx_qata and sfx_thunder are stereo. Music is stereo at 128 kbps, averaging −25 to −27 dB.
- The game also synthesises several sounds in code rather than using files (game/src/audio/audio.js):
  - footsteps `step` (:327), `thump` (:334), `exhale`/`breath` (:335–337), `ui` (:344)
  - an oscillator heartbeat (:350)
  - noise wind beds (:106) and an oscillator drone (:123)
- So the game mixes generated samples with synthesised sounds, and nothing loudness-matches them.

**Example budget (arithmetic on the quoted rates):**
- 40 SFX × about 2 s = about 20 credits.
- 6 ambience loops × 30 s = 45 credits.
- 7 music tracks × 40 s on sonilo = 17.5 credits.

## CAN / CANNOT summary

**CAN:**
- Give every humanoid move a Higgsfield clip from the fixed 678-clip biped library, at about 8 credits per clip. That covers slashes, combos, block, parry, stand and roll dodges, hit reactions, knockdown, many deaths, get-up variants, and rifle aim, fire, reload and carry.
- Generate every non-dialogue sound effect and ambience with mirelo (0.25 credits per second) or seed_audio (0.8 credits per request).
- Generate all music with sonilo (about 0.06 credits per second) or ElevenLabs Music (3.84 or 8.72 credits per 60 s).
- Search Epidemic Sound for free.

**CANNOT:**
- Make a custom move from a text prompt.
- Turn a reference video into a GLB clip (motion transfer outputs video only).
- Rig or animate a camel or wolf with Higgsfield AI (humanoid only; the only route is procedural code in the sandbox, which the game already does in its engine).
- Use a riding, mounting or dismounting clip (none exist in the library).
- Seed-lock mirelo sounds.
- Count on Epidemic downloads being licensed for shipping inside a game (stated terms are per video; UNVERIFIED).
- Get matched loudness straight from the models: we must normalise the files ourselves after generating them.

**UNVERIFIED:**
- Today's price for a 3D clip (8 credits is from the repo docs; no quote was allowed).
- mirelo's maximum duration.
- Whether the Stand_Up clips start lying down.
- Whether the "Gun" clips use a rifle or a pistol.
- The Epidemic allowance size and licence for games.