# V-research_move — adversarial verification of R1 (movement, touch controls, camera)

Reviewer role: try to refute `study/R1-movement-controls-camera.md`. Study phase, read-only. Date 2026-11-21.
Nothing in the game was changed, nothing deployed, no Higgsfield calls, no assets generated.
My workspace: `/home/user/lw/verify_research_move` (created with `mkws.sh verify_research_move`, read only).
My scripts and raw output: `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/vrm_scripts/`
(`out.txt` holds every number below). My clones: `.../study/repos/vrm/` (dae, cm, is, vib, bcd, mdn, rw).

**Labels:** **[M-V]** measured by me (a kinematic model or arithmetic of our code, *not* the game; command given) ·
**[C]** read by me in our code · **[S]** primary source I opened (link) · **[S-git]** primary source I read by `git clone` ·
**[U]** not re-verifiable here · **[J]** my judgement.

**Limits of this check.** No real phone and no commercial game. The web-search budget for this turn was used up before my first
search (shared across agents), and these hosts fail DNS at the proxy: sotsf.itch.io, wutheringwaves.kurogames.com, progameguides.com,
primagames.com, www.hardreset.info (plus the hosts R1 lists). So most of R1's **[S~]** items (search-excerpt sources) could **not** be
re-checked. I say so per item. R1 had already labelled them [S~]; that labelling is honest. Everything on developer.apple.com, GitHub
and in our code I re-checked myself.

---

## 0. Verdict

**R1 is mostly sound in direction, but three of its recommendations would ship with defects if applied as written, and one primary
source is misquoted.** Code facts, the two reproduced model numbers and the Apple sources hold up. The problems are in how the
models were used and in two camera recommendations.

1. **R1-01 (movement-basis latch) is unsafe as written.** R1's "0°/s in all cases" is true by construction: the model latches once
   and never re-reads, and only 18 of the 45 runs use the latch at all. When I model R1's own re-read rules with the camera still
   following, a held stick leaves a **44° to 89° stick-versus-screen mismatch**. A re-read can also **invert the response**: the stick
   moves 60° left and the hero turns 28.5° right [M-V]. A2's original proposal (latch **plus** "camera follows only while the stick is
   roughly forward, |x| < 0.3") keeps the straight line and bounds the mismatch at ≈ 15° [M-V]. R1 dropped that half. R1 also never
   turns the latch off during the combat soft-lock, where the camera must keep orbiting with the foe.
2. **The Daedalic source is misquoted.** The shipped sample turns at **30°/s**, not 10°/s. 10 is only the C++ constructor default.
   The sample's Blueprint, which the sample's camera manager actually uses, overrides it to 30°/s with only-while-moving = true and a
   0.2 s direction-change cooldown [S-git, parsed]. The "pause after camera input" cooldown is 0 s in the sample (never set).
3. **"Good cameras are slow, ours is aggressive" is not supported.** For a 45° error, our on-foot follow removes 90 % in **2.56 s**.
   Cinemachine's default recentering (SmoothDamp, smoothTime = Time/2 = 1 s) takes **1.95 s**, and Daedalic's shipped 30°/s takes
   **1.35 s** [M-V]. Our camera is already the gentlest of the three. R1-05's "gentle" rule `min(45°/s, 1.2·err)` is **faster** than
   today for any error under 50° (t90 1.92 s). Only its cap slows large errors. The toggle and the camel turn-in-place follow are
   still good ideas.
4. **R1-07's camera numbers cancel R1-06's speed gain on screen.** I applied D's own ground-flow metric (approximation). A 6.0 m/s
   run with R1's 4.6 m arm at FOV 59° gives **191 px/s**, about the same as today's 5.0 m/s run (195 px/s in the same approximation).
   R1's camel **pace (7.0) reads 0.97× the run** on screen, so the most common riding gait still would not read as faster than
   running [M-V]. Only the gallop clears R1's own 1.3× test (1.36×).
5. The stick model is reproduced exactly, but it cannot carry the weight R1 puts on it. At a 50 px rest, the **threshold move alone**
   gives 0 flips. The hysteresis only matters near the new threshold (44.8 px: 11 to 24 flips without it, 1 with it). The 3.26 → 6.00
   m/s "gain" mixes in the run-speed change. The flip count scales with an arbitrary wobble frequency (11 → 24 flips from 0.85 to
   2 Hz). The "main mechanical reason the owner says running feels slow" is judgement, not measurement. The recommendation itself
   (gate 0.80 / exit 0.62) stands.

Smaller corrections: "run zone = last ~1 mm of thumb travel" omits D's "or beyond it". The thumb can travel past the rim, and R1's own
ride lock at 1.35 R depends on that. Mount ratio "every reference ≥ 1.5×" contradicts R1's own Minecraft range (0.9–2.6×). Water
cost does not penalise running per metre. Android vibration does not work in cross-origin iframes. The dodge button conflicts with
DESIGN §3's thumb budget. "Stick back does nothing" on the camel is not quite right.

No recommendation hurts frame rate on phones. All are per-frame scalar maths. The only GPU item is R1-07's dust, which reuses the
existing pool. R1-13's line-of-sight whiskers would add about 32 circle-segment probes per frame and should be throttled (every 2nd
or 3rd frame) [J].

---

## 1. Item-by-item results

### 1.1 Primary sources R1 marked [S] (opened by me)

| # | R1 claim | result | evidence / correction |
|---|---|---|---|
| 1 | Apple HIG: the stick appears where the thumb lands; hide the controls when unused | **confirmed** | HIG: "opt to show a virtual thumbstick wherever the player lands their thumb instead of a static thumbstick position"; "consider hiding movement controls until a player touches the screen" [S](https://developer.apple.com/design/human-interface-guidelines/game-controls) (read via the page's JSON, `/tutorials/data/design/human-interface-guidelines/game-controls.json`). |
| 2 | HIG: walk and sprint share one control; the camera uses direct touch | **confirmed** | "For multiple actions, such as walking or sprinting, consider combining the actions into a single control." "For camera control, opt to use direct touch to pan the camera instead of a virtual thumbstick." [S] |
| 3 | "Apple now documents … as the **platform default**" | **overstated** | The HIG is a recommendation ("opt to", "consider"), not a platform default. Wording only. |
| 4 | WWDC26 358 sample: `magnitude > 0.8 → runModifier = 1.3`, `hidesWhenNotPressed`, `.leftSide`, "No second finger is required", touchpad on the right half ("exactly as far as their finger moves"), halo during sprint, nine anchors + safe areas | **confirmed** | All verbatim in the transcript and code [S](https://developer.apple.com/videos/play/wwdc2026/358/). Caveat: 0.8 and 1.3 appear **only in the sample code**; the narration states no values. |
| 5 | R1-02 "Apple's **reference threshold** is 0.8" | **overstated** | It is an illustrative value in abbreviated sample code, not guidance. A fine starting point; it does not validate 0.8 for our 56 px floating stick. |
| 6 | WWDC24 10085: a separate sprint button is "very cumbersome"; haptics on touch down/up; tap-to-move for overhead/isometric games | **confirmed** | Verbatim [S](https://developer.apple.com/videos/play/wwdc2024/10085/). Apple says "consider letting a player tap to move" for overhead/isometric games. R1's "**only** for overhead/isometric" is a slight over-reading, but the conclusion (not for our close third-person camera) holds. The halo is WWDC26, not WWDC24. |
| 7 | HIG: frequently used controls ≥ 44×44 pt | **confirmed** | "a minimum size of 44x44 pt, and less important controls, such as menus, … 28x28 pt" [S]. |
| 8 | Cinemachine `RecenteringSettings.Default` Wait 1, Time 2 (InputAxis.cs:129); axis accel/decel 0.2 s (:351) | **confirmed (numbers)** | My clone, HEAD d4eb4f2, 2026-11-20 [S-git](https://github.com/Unity-Technologies/com.unity.cinemachine/blob/main/com.unity.cinemachine/Runtime/Core/InputAxis.cs). License: Unity Companion License (reference only, no code copied). |
| 9 | …therefore Cinemachine is "slow" compared with ours | **problem** | Recentering is `Mathf.SmoothDamp(v, c, …, Recentering.Time * 0.5f, …)`, a critically damped spring, and `Enabled` is false by default. For a 45° error: peak ≈ 33°/s, t90 **1.95 s**. Ours (exp λ 0.9): 40°/s at the start, t90 **2.56 s** [M-V `follow_rates.mjs`]. Ours converges **more slowly**. |
| 10 | Daedalic shipped sample: constant **10°/s**, only while moving, pauses after camera input | **wrong value** | `HoatCameraModifierFocusWalkDirection.cpp:10` sets 10 in the constructor, but `BP_CameraModifierFocusWalkDirection.uasset`, which `BP_CameraManager` uses, overrides it: **RotationSpeed 30.0**, RotateOnlyWhileCharacterIsMoving **true**, DirectionChangeCooldown **0.2 s**. I parsed the tagged properties with `vrm_scripts/uasset_props.py` [S-git](https://github.com/DaedalicEntertainment/third-person-camera). `CooldownAfterPlayerInput` is never set in C++ or in any BP, so it is 0 s: the modifier only skips frames that have look input. **Correction:** "Daedalic's shipped sample: constant 30°/s while moving, 0.2 s direction-change cooldown, no post-input pause." The drift-model row "constant 10°/s → r 28.6 m" becomes **30°/s → r 9.5 m at 5 m/s, 3.8 m at 2 m/s**. |
| 11 | Daedalic: UE4 template RotationRate 540°/s, arm 300 cm; pre-emptive line of sight π/2, 0.1 rad, 1 rad/s | **confirmed** | `ThirdPersonCameraCharacter.cpp:29,36`; `HoatCameraModifierKeepLineOfSightPreemptive.cpp:12-15,88` (rad/s, clamped per frame). The BP does not override these. MIT licence (UE EULA for the Mannequin and Geometry content). **Last activity 2018-04-27**: a frozen reference sample, fine as a pattern source. |
| 12 | Unity OnScreenStick movement range 50, dynamic origin range 100 | **confirmed, with a caveat** | `OnScreenStick.cs:421,426`, HEAD 6cb24c0, 2026-11-16 [S-git](https://github.com/Unity-Technologies/InputSystem). These are **canvas units** that depend on the CanvasScaler, not CSS px, so "56 px vs Unity's 50 px" is not a physical comparison. Harmless: the "keep the radius" verdict does not depend on it. |

### 1.2 Sources R1 marked [S~]

| # | R1 claim | result | note |
|---|---|---|---|
| 13 | Directional target scoring: stick alignment weighted above distance, plus a switch margin | **confirmed** (readable via git) | `Ravenwhisp/Ravenwhisp` blog post (June 12, 2026): `score = angleScore*angleWeight + distanceScore*distanceWeight`, aim direction weighted higher, a switch margin **and** a switch cooldown [S-git](https://github.com/Ravenwhisp/Ravenwhisp/blob/main/src/content/blog/implementing-directional-target-selection-for-player-combat.mdx). An indie blog, not an industry standard. R1's "20 %" margin is [J]. |
| 14 | iOS Safari has no Vibration API | **confirmed** | W3C report: WebKit "Not implemented … never shipped", formal position "Oppose" [S-git](https://github.com/w3c/vibration/blob/main/reports/implementation.html) (clone 11df75f, 2026-05-21); MDN BCD `safari: false`, iOS mirrors it [S-git](https://github.com/mdn/browser-compat-data/blob/main/api/Navigator.json). |
| 15 | R1-14 "keep the Android vibrate" | **confirmed, with a missing caveat** | BCD: Chrome Android needs a user gesture (Chrome 60+). Our `ui.js:21` already checks `navigator.userActivation.hasBeenActive` [C]. BCD also says vibration is **not supported in cross-origin iframes** (Chrome 55+), and Firefox Android has been a no-op since v79 (removed in 129 per W3C). If Higgsfield shows the game inside a cross-origin iframe, Android haptics are silently off too. How the game is embedded is unknown (ENV-FACTS). |
| 16 | `DeviceOrientationEvent.requestPermission()` needs a user gesture; iOS 14.5 | **confirmed** | MDN: "requires transient activation … triggered by a UI event such as a button click" [S-git](https://github.com/mdn/content/blob/main/files/en-us/web/api/deviceorientationevent/requestpermission_static/index.md); BCD `safari_ios 14.5`. |
| 17 | iOS haptics only through the `<input type=checkbox switch>` trick | **[U]** | Could not re-check. R1 advises against relying on it, so it has no effect on recommendations. |
| 18 | Circle-drift devlog uses a latch (sotsf.itch.io) | **[U]** | Host blocked. The latch idea itself was already A2's R2 (see #26). |
| 19 | Wuthering Waves: combat-camera correction off by default on PC; Moving/Combat correction toggles; distance sliders; Lock-on Priority (1.2) | **[U]** | Official notice and progameguides hosts are blocked. This is the only evidence behind R1-05's toggle rationale and R1-09's priority. Both are cheap and low risk, so the gap matters little, but the PC default change is unverified. |
| 20 | PUBG Mobile / CoD Mobile sprint lock (drag onto a marker, release, keep sprinting) | **[U]** | Hosts blocked. R1-04 rests only on [S~] plus [J]. Its numbers (1.35 R, 0.25 s, ±30°) are pure [J]. |
| 21 | HI3 Evade ~1 s cooldown; WuWa dash button; Genshin sprint/dash | **[U] / overstated** | Not re-checkable. "**Every** studied mobile action game gives dodge a dedicated button" is too broad: in R1's own matrix, Diablo Immortal uses dash *skills* and Brawl Stars has no dodge. It holds for the three melee games. |
| 22 | Genshin run ~5.32 / sprint ~6.8 m/s; Minecraft sprint 5.612, walk 4.317, horse 4.86–14.57 | **[U]** (arithmetic checks) | 5.612 / 4.317 = 1.30 ✓; 6.8 / 5.32 = 1.28 ✓. Community values, as R1 says. |
| 23 | "Every reference puts mounts at **≥ 1.5×** the top on-foot speed" | **overstated** | R1's own Minecraft range is 0.9–2.6× sprint (only the *average* is 1.7×). Genshin has no mounts, BDO gives no numbers, and PUBG vehicles are not mounts. What remains is Minecraft's average plus D's real-world camel figures (gallop 9–11 vs human run 5–6 m/s ≈ 1.8×). D's 1.67× is still sensible [J], but the evidence is thin. |
| 24 | Oceanhorn 2 lock-on via the shield, broken by attacking; AC Origins follow-road; BOTW/RDR2 spur; Fortnite/Sky/HI3 HUD options; racing-FOV study | **[U]** | Hosts blocked or search budget gone. They are used for patterns, not numbers. |

### 1.3 Our code (re-read in my copy)

| # | R1 claim | result |
|---|---|---|
| 25 | touch.js:9 R 56, DEAD 0.12, RUN 0.9; :33 left 45 %; scaled radial; floating origin; player.js:456 run = `mag > 0.9 \|\| held('run')`; :457 walk 2·min(1, mag/0.6); :30 speeds 2.0/5.0/2.4/5.5; :410-411 camel trot only if `my > 0.9`, yaw rate 75°/s × (0.55 under 0.3 m/s); camera.js:664-665 follow rules; :683 focus 18/10; math.js:20 exp damping; combat.js:491/515 soft-lock set at fight start and cleared at fight end | **confirmed** [C] |
| 26 | "Stick back = halt / turn in place (today: **nothing**)" | **imprecise** | Stick back already gives `target = 0`, so the camel decelerates (λ 4) to a halt exactly as on release. Sideways stick already turns it in place at 0.55 × 75 = **41°/s** when speed < 0.3 [C player.js:410-411]. What is missing: a real brake, and the camera following a camel that stands still (P1-06). |
| 27 | Run zone = "the last ~1 mm of thumb travel" | **overstated** | D wrote "the last 1 mm of the ring **or beyond it**". `mag = min(1, d/R)` with `d` unbounded, so any thumb past 50.4 px runs, including far past the 56 px rim [C touch.js:41]. R1-04's lock zone at 1.35 R relies on that same overshoot. The flicker risk applies only to a thumb that **rests** near 50 px. |
| 28 | HUD floor 80 % because the 56 px قربة must stay ≥ 44 pt | **confirmed** | `.tb.skin` is 56 px (styles.css:213). The stage is rotated, never scaled (stage.js:16). The viewport is `initial-scale=1`, so 1 CSS px = 1 pt in iOS Safari, and 56 × 0.8 = 44.8. The pause button (48 px → 38.4) falls under HIG's 28 pt menu floor. |

### 1.4 Numbers R1 measured: re-run in my copy

| # | R1 number | my re-run | result |
|---|---|---|---|
| 29 | Drift −40.2°/s, r 7.1 m (5 m/s, 45°); 2.9 m at 2 m/s; matches A2's −40.1°/s, 7.1 m | identical (`node drift_model.mjs`); A2 §3.1 line 156 says −40.1°/s, 7.1 m | **confirmed** |
| 30 | "Latch → 0°/s in **all 45 cases** tested" | 45 runs in total, **18** with the latch. All 18 give 0°/s, but trivially: the model latches once and never re-reads | **overstated** (see #33) |
| 31 | Stick wobble at 50 px: 11 flips in 6 s, mean 3.26; D: 6 flips in 3.5 s, mean 3.31; proposed gate 0 flips, 6.00 m/s | identical (`node stick_model.mjs`). D's probe uses the same synthetic sinusoid: `50 + 5·sin(i/4)` at 50 ms steps ≈ 0.8 Hz (`scratchpad/speed/probe.cjs:121`) | numbers **confirmed**; interpretation: see #34 |
| 32 | Camel trot cone ±26°, max trot radius 9.6 m; radii 1.8 / 6.7 / 12.7 m | `acos(0.9)` = 25.8°; D measured 25° → 5.47 m/s, 30° → 2.39 m/s; R = v/ω arithmetic is correct | **confirmed** |

---

## 2. Problems that change recommendations (details and corrections)

### 2.1 R1-01 latch: the side effects R1's model could not see [M-V]
`node vrm_scripts/latch_side_effects.mjs`. Same kinematics as R1's drift model, plus R1's re-read rules (re-read the basis when the
stick turns > 45°) and the camera following as R1-05 allows.

| scenario (5 m/s) | follow rule | stick-vs-screen mismatch while held (settled) | what happens at the change |
|---|---|---|---|
| hold 45°, then stick forward (a 45° change, no re-read) | today exp 0.9 / R1-05 | **44.2° / 44.8°** | the player pushes "up" and the hero runs 44° left of screen-up |
| hold 90°, then 30° (a 60° change → re-read) | today / R1-05 | **88.4° / 89.3°** | the stick moves 60° **left** and the hero turns **28.5° right** (inverted) |
| hold 90°, then 50° (no re-read) | today / R1-05 | 88.4° / 89.3° | 51° mismatch stays after the change |
| A2 variant: latch + camera follows only while \|x\| < 0.3 | — | **≤ 1.1° / 0° / 14.7°** in the three scenarios; yaw rate 0°/s | no inversion |

**Correction for R1-01 and R1-05:** ship the latch only **together with** A2's follow gate (the camera recenters only while
|x| < 0.3 and y > 0, A2 R2). Also **disable the latch while the camera is soft-locked**: combat (combat.js:491), الثبات, or `frame()`.
In a lock the camera yaw tracks the foe at λ 9 (camera.js:650-652), and players expect a held sideways stick to orbit the foe, not
leave the arena in a straight line. Class: **needs_adaptation** (still S effort, high impact). Extra tests: (a) hold 90° for 6 s,
then 30°: the hero turns toward the stick, never against it; (b) in a fight, holding left keeps the raider within ±20° of screen
centre for 3 s.

### 2.2 R1-05 follow policy: the rationale is inverted, the result is acceptable [M-V]
`node vrm_scripts/follow_rates.mjs`:

| error | today (0.9·err) | R1-05 min(45, 1.2·err) | Daedalic shipped | Cinemachine peak |
|---|---|---|---|---|
| 20° | 18°/s | 24°/s | 30°/s | 15°/s |
| 45° | 40.5°/s | 45°/s | 30°/s | 33°/s |
| 90° | 81°/s | 45°/s | 30°/s | 66°/s |
| t90 of 45° | **2.56 s** | 1.92 s | 1.35 s | 1.95 s |

R1-05 does not make the camera gentler at the errors that matter while walking (≤ 45°). It makes it about 30 % faster, and it
only caps big swings. That is defensible: it is close to both references. But the "why" should read "align with the references and
cap large swings", not "today is aggressive". Keep: the toggle «الكاميرا تتبع الحركة», the camel turn-in-place follow (P1-06, verified
missing at camera.js:664), and A2's |x| < 0.3 gate (§2.1).

### 2.3 R1-07 versus R1-06: wider and farther cancels faster [M-V]
`node vrm_scripts/screen_flow.mjs`. D's metric v·h/(d²+h²)·px/rad on a 390 px stage, with the camera modelled as the arm at a 12°
pitch over the focus (1.45 m on foot, 2.6 m mounted). My approximation reads 195 px/s for today's run against D's measured 176
(about 10 % high); relative values are what matter.

| case | px/s | × R1-07 run |
|---|---|---|
| today run 5.0 (4.2 m, 55°) | 195 | 1.02 |
| run 6.0, today's camera | **234** | 1.23 |
| R1-07 run 6.0 (4.6 m, 59°) | 191 | 1.00 |
| R1-07 pace 7.0 (6.2 m, 58°) | 185 | **0.97** |
| R1-07 gallop 10.0 (5.8 m, 63°) | 259 | 1.36 |

**Correction:** do not lengthen the on-foot arm for the run. A wider FOV may still add peripheral flow, which this metric does not
capture; that is an experiment. Bring the **pace** camera in to about 5.0–5.5 m, or keep FOV ≤ 56° at pace, so pace reads faster than
the run. Add the test "on-screen ground flow at pace ≥ 1.15× run", next to R1's gallop test. R1-07 is already marked
needs_experiment, which is right. Its numbers need the change above before any A/B test.

### 2.4 R1-02 run gate: right fix, wrong attribution [M-V]
`node vrm_scripts/gate_isolate.mjs` (run speed held at 5 so only the gate differs):
- Thumb resting at 50 px: a **0.80 threshold without hysteresis** already gives 0 flips (5.00 m/s). The 0.80 / 0.62 hysteresis also
  gives 0. Moving the threshold is what removes R1's 11 flips.
- Thumb resting at the new threshold (44.8 px): without hysteresis **11 flips (0.85 Hz) / 24 flips (2 Hz)**, mean 3.3 m/s; with
  exit 0.62, **1 flip**, 5.00 m/s. The hysteresis earns its place here.
- Keeping 0.90 and adding an exit at 0.80 also fixes a thumb resting at 50 px (1 flip).

The recommendation stands. The rationale should say: the threshold move gives reach, the hysteresis gives stability near the new
threshold. Real thumb tremor at the rim (amplitude and frequency) has not been measured by anyone on the team. Both R1 and D use a
chosen ±5 px, 0.8 Hz sinusoid. So "the main mechanical reason the owner says running feels slow" is [J]. Rival causes D measured
are equally live: 42 % skate, no speed cues, and a camel only 1.10× the run. The spec "exit below 0.62, **latched until the thumb
lifts**" is ambiguous: if it is latched until lift, the 0.62 exit never fires. State one rule.

### 2.5 Water is not a cost of running per metre [M-V arithmetic, from survival.js:30]
Drain per metre: walk 0.15 / 2.0 = **0.075**; run today 0.35 / 5.0 = **0.070**; run at R1-06's 6.0 = **0.058**; camel trot 0.029.
Running is already the cheapest way to cross ground on foot, and R1-06 makes it 23 % cheaper per metre than walking. R1-15's "water-
as-cost already fits the theme better than stamina" is therefore weak as stated: water only charges for *time*. Not a reason to add
stamina [J]. It is a reason to re-check thirst pressure in ch2 and ch4 after R1-02 and R1-06, because easier running and a faster run
shorten on-foot time and **lower** water use.

### 2.6 Other corrections to recommendations
- **R1-04 ride lock and the gallop trigger collide.** Pushing past the rim (the natural "go faster" gesture) reaches 1.35 R and locks
  after 0.25 s, long before "hold the gate 1.2 s → gallop". Specify whether a lock holds the gait it had (pace) or keeps escalating.
  Show a visible lock marker, which is how the PUBG pattern R1 cites works and what HIG's press-state rule expects.
- **R1-08 dodge button.** DESIGN §3 sets the thumb budget as "right thumb = look + ONE of {context, eye}". Fights already add «صدّ».
  A third right-thumb verb is a design-rule change and must be signed off as one, not filed as a control tweak.
- **R1-03 camel.** Keeping tank steering contradicts A2's R3 (camera-relative steering). Both are defensible; the synthesis should
  pick one. Faster turning gaits worsen the 0.25–0.44 m sideways stance skid D measured (W12), so R1-03 should land with or after
  D's gait fix.
- **R1-12 aim magnet.** camera.js already has a cone magnet (the sky mode, k = 2.6). Reuse it.

---

## 3. What R1 got right (and should be kept)
Code facts and file:line references are accurate. Both models reproduce the teammates' real-game numbers exactly. The Apple
material is quoted faithfully (beyond the two wording overstatements). The Cinemachine and Unity numbers are correct as numbers.
R1 is honest about blocked hosts, [S~] labels, model-vs-game and the iPhone 15 Pro Max caveat. R1-10's 44 pt arithmetic is right.
R1-14 and R1-15 (no iOS haptics pillar, no tap-to-move) hold. The overall priority order holds once the corrections above are made:
the controls-feel bundle first, speed tiers after the cadence fix.

## 4. Commands to reproduce
```
cd /tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/vrm_scripts
node drift_model.mjs; node stick_model.mjs        # R1's models, copied unchanged
node gate_isolate.mjs; node follow_rates.mjs; node latch_side_effects.mjs; node screen_flow.mjs
python3 -I uasset_props.py ../repos/vrm/dae/Content/ThirdPersonCPP/Camera/BP_CameraModifierFocusWalkDirection.uasset
```
