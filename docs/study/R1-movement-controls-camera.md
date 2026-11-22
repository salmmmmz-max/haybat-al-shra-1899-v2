# R1 — Movement, touch controls and third-person camera: what the best mobile 3D games do, and what «هيبة الصحراء ١٨٩٩» should copy

Role: mobile 3D game engineer (movement, touch controls, third-person cameras). Study phase, read-only. Date 2026-11-21.
Nothing in the game was changed. My workspace copy: `/home/user/lw/r1_move` (read only). My scripts:
`/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/r1/` (`drift_model.mjs`, `stick_model.mjs`).

## Evidence labels (used everywhere)

| label | meaning |
|---|---|
| **[C]** | read by me in our code (file:line in `game/src`) |
| **[M]** | measured by me. Here that means a **kinematic model of our code**, not the game itself. Command and numbers in §6. Each model was checked against a real measurement of the game by a teammate before I used it. |
| **[M-A2] / [M-D]** | measured in the real game (headless Chromium, mobile emulation) by teammates: A2 = `study/A2-current-controls-combat-gameplay.md`, D = `study/D-motion-diagnosis.json`. I did not re-measure these. |
| **[S]** | from a primary or official source that I opened and read (link in §11) |
| **[S~]** | from a source I could only see as a **search-engine excerpt**, because the page's host is blocked from this machine (§1.2). Weaker: I could not read the page in full. |
| **[J]** | my engineering judgement (an inference, not a fact) |

No real phone was available. Nothing here is a feel test on a device. The owner's iPhone 15 Pro Max (A17 Pro) does **not** stand in for
mid-range phones, which remain the target. Where frame rate matters (input latency, damping), I say so.

---

## 0. Executive summary

**The 10 findings that matter most**

1. **The industry has settled on one touch scheme, and Apple now documents it as the platform default.** [S] Apple's HIG and WWDC 2024/2026
   say: the move stick appears **where the thumb lands** and hides when not touched. Its input area is the **whole left half**. **Walk and
   sprint share one control**: a small tilt walks, a large tilt sprints, with "no second finger required". The camera is **direct touch on the
   right half**, not a second stick ("moves exactly as far as their finger moves"). Our game already does this in concept [C touch.js].
   Where we fall short is in the details: the run threshold, the lock and the camera policy.
2. **Our run gate is placed later and is more fragile than the reference.** Apple's WWDC26 sample sprints at magnitude **> 0.8** [S]; we
   sprint at raw **> 0.9** [C touch.js:9, player.js:456]. We have no hysteresis and no latch. The teammate measurements show what that costs:
   the run zone is only the last ~1 mm of thumb travel, there is a 14 px "dead plateau" at 2.0 m/s, and a thumb wobbling ±5 px at the rim
   flips walk/run about 6 times in 3.5 s, for a mean of 3.3 m/s [M-A2][M-D]. My model of the proposed gate (enter ≥ 0.80, exit < 0.62) gives
   **0 flips and a steady run** for the same wobble [M].
3. **PUBG Mobile and CoD Mobile add a sprint LOCK, and we need one for riding.** [S~] Push the stick past its rim onto a "sprint" marker and let
   go: the character keeps sprinting with the thumb off the screen until the next movement input. Riding is about 28 % of our play time
   [M-A2] and the thumb must stay pinned at the rim the whole time. Assassin's Creed Origins solves the same problem on a camel with a
   hold-to-"follow road" mode [S~].
4. **The "runs in circles" bug has a known fix: latch the movement basis while the stick is held.** [S~] An indie devlog describes our exact
   bug, where auto-recentering bends a held direction, and fixes it by not updating the movement reference until the player changes the stick
   or the camera. My model reproduces A2's measured drift exactly (−40.2°/s, 7.1 m circle at 5 m/s and 45°). With the latch the drift is
   **0°/s at every speed and stick angle tested** [M]. This is small code with a large effect on feel.
5. **Good auto-follow cameras are slow, and they wait for the player.** [S] Cinemachine's default recentering is wait **1 s**, then **2 s** to
   reach centre. Daedalic's shipped third-person sample (Unreal Fest Europe 2018) turns the camera toward the walk direction at a **constant
   10°/s**, only while the player is giving movement input, and pauses it after any camera input. Our on-foot follow is exponential
   (λ 0.9/s), which at a 45° offset is 40°/s [C camera.js:665]. Wuthering Waves lets players switch "Moving Camera Correction" and "Combat
   Camera Correction" off. Kuro **disabled combat camera correction by default on PC** after player complaints [S~ official notice]. The
   lesson is to default to gentle and let the player turn it off.
6. **Our raw speeds are not out of line. What sells speed is the run animation, the camera and the gaps between tiers.** Genshin's community-
   measured run is ~5.3 m/s with a 6.8 m/s sprint [S~, unverified] and the UE4 template's max walk is 6 m/s [S~]. Our 5.0 m/s run sits in
   that range. The "slow" feel comes mostly from three things D measured: 42 % foot skate in the run clip, a riding camera that makes the
   trot read 19–35 % slower on screen than the run, and a camel only +10 % faster than the hero [M-D]. The references support D's tier
   ratios: Minecraft's sprint is 1.30× its walk, and its average horse is ~1.7× the player's sprint (range 0.9–2.6×) [S~]. Apple's sample
   sprint is 1.3× normal [S]. D's targets are run 6.0, camel pace 7.0, gallop 10.0, i.e. gallop 1.67× run. I endorse those numbers, **gated
   on the cadence fix**.
7. **Every studied action game puts dodge on a dedicated button. Ours is a flick that must start on empty screen.** [S~] Honkai Impact 3rd
   has an Evade button (~1 s cooldown), Wuthering Waves a dash button, Genshin a sprint/dash button. Our flick conflicts with the guard
   button, so guard → dodge means lift, re-touch and flick [M-A2]. A dedicated «تفادَ» button in fights, keeping the flick as an alternative,
   is the standard fix.
8. **Targeting on touch: tap for auto-target, drag to aim, with a priority setting.** [S~] Brawl Stars and Diablo Immortal: tap a skill =
   auto-aim at the nearest target, hold/drag = manual aim. Wuthering Waves 1.2 added a "Lock-on Priority" setting (Movement Direction /
   Camera Direction / Distance). A good target scorer weights stick direction over distance and adds a switch margin so the target does not
   flicker [S~]. Our soft-lock uses "attacker or nearest" [C], which is reasonable for a story game. It should start to prefer the target the
   held stick points at.
9. **HUD customisation is expected in competitive mobile games.** [S/S~] CoD Mobile, PUBG Mobile and Fortnite (HUD Layout Tool: position and
   size per button, separate schemes) all offer it; Sky offers one- or two-handed play and "Flip Sides"; Honkai offers a left-hand joystick.
   Ours is fixed, with no mirror, scale or opacity [M-A2]. A minimal editor (mirror, scale 80–130 %, opacity, drag 3–4 buttons, reset) is
   medium effort and stores in localStorage.
10. **The web platform limits what we can copy.** [S/S~] iOS Safari does not implement `navigator.vibrate`. The only iOS haptic route is a
    tap on a hidden `<input type="checkbox" switch>`, so we cannot give haptics on hit or landing on iPhone. Gyro aim (used by CoD Mobile,
    PUBG and Genshin) needs `DeviceOrientationEvent.requestPermission()` called inside a click or touchend. Both are opt-in extras, not
    pillars. Every feedback cue still needs an audio or visual twin; DESIGN §4 already requires this.

**Recommended numbers at a glance** (full table in §5; all **[J]** unless marked; each needs a device test)

| system | today [C] | recommend | why (sources) |
|---|---|---|---|
| run gate (raw stick) | > 0.90, no hysteresis | enter ≥ **0.80**, exit < **0.62**, latch until lift | Apple sample 0.8 [S]; D measurement [M-D]; wobble model [M] |
| sprint/ride lock | none | push to ≥ **1.35 R** (76 px) past centre **and** in a ±30° forward cone, hold **0.25 s** → lock; any new stick touch or pull-back cancels | PUBG/CoDM [S~], AC Origins follow-road [S~] |
| hero walk / run | 2.0 / 5.0 | 2.0 / **6.0** (after the run-cadence fix) | D [M-D]; Genshin run ~5.3, sprint ~6.8 [S~]; UE4 6 m/s [S~] |
| camel walk / pace / gallop | 2.4 / 5.5 / — | 2.4 / **7.0** / **10.0** | D [M-D]; Minecraft horse/sprint ~1.7× [S~] |
| camel gait selection | forward component y > 0.9 | stick **magnitude** (same gate as on foot) inside a ±75° forward cone; turn = x | removes the "steer = lose trot" trap [M-A2][M-D] |
| camel turn rate (tank) | 75°/s at any speed | 75 / 60 / 45°/s walk / pace / gallop → radius 1.8 / 6.7 / 12.7 m | D [M-D]; radii [M] |
| movement basis | camera yaw every tick | **latched** while the stick is held; re-read on new touch, on > 45° stick change, or on look input | devlog fix [S~]; model [M] |
| on-foot auto-follow | λ 0.9/s after 1.5 s | wait 1.5 s, then **min(45°/s, 1.2·err)**, only while moving; toggle in settings | Cinemachine 1 s / 2 s [S]; Daedalic 10°/s [S]; WuWa toggles [S~] |
| riding auto-follow | 90°/s after 1 s, only if speed > 0.3 | same, **plus** while turning in place (\|x\| > 0.2); 120°/s at gallop | P1-06 open [M-A2]; D [M-D] |
| speed FOV / arm | none (55°, 4.2 m / 7.5 m) | run > 3.5 m/s: 59°, 4.6 m; pace 58°, 6.2 m; gallop 63°, 5.8 m; respect "reduce motion" | Minecraft sprint FOV, also when mounted [S~]; racing-FOV study [S~]; D [M-D] |
| dodge | flick on empty screen | dedicated button in fights (+ flick kept) | HI3, WuWa, Genshin [S~] |
| HUD | fixed | mirror, scale 80–130 %, opacity 40–100 %, drag + reset | CoDM, PUBG, Fortnite, Sky, HI3 [S/S~] |

---

## 1. Method and limits

### 1.1 What I did
1. Read our code in my copy: `src/actors/player.js` (locomotion), `src/actors/camera.js` (follow rig), `src/ui/touch.js` (stick and look),
   `src/core/input.js`, `docs/DESIGN.md` §3–4 and §9. Verified the constants A2 and D report.
2. Read the teammates' measured audits (A2, D) so as not to duplicate them. I only re-checked their numbers against the code.
3. External research. I used primary sources first: Apple HIG and WWDC transcripts, official developer notices, and **engine source code on
   GitHub** (Unity Cinemachine, Unity Input System, Daedalic's Unreal camera sample). I read the code because the docs hosts were blocked.
   Then guides and reviews, labelled **[S~]**.
4. Ran two small kinematic models of our own code (§6) to compare policies. I checked each model against a real-game measurement by a
   teammate before using it.

### 1.2 Limits (honest)
- **Most web hosts are blocked from this machine** (DNS fails at the proxy). Blocked: blog.activision.com, library.keqingmains.com,
  genshin-impact.fandom.com, game8.co, www.gamedeveloper.com, docs.unity3d.com, www.unrealengine.com, www.oceanhorn.com, web.archive.org and
  matellion.blogspot.com. Reachable: developer.apple.com, github.com, raw.githubusercontent.com, and the search engine. So for CoD Mobile,
  Genshin, Wuthering Waves, Diablo Immortal, PUBG Mobile, Honkai and Oceanhorn 2, the evidence is **search-engine excerpts** of official
  notices, wikis and guides **[S~]**. These hosts need to be allowed in the session's network settings to read the pages in full.
- **No game was played, no stick was measured on a real device, and no frame-by-frame teardown was made.** No numbers for dead zones,
  stick radius or camera lag constants of the commercial games could be verified. Their developers do not publish them, and I found no
  reachable measured teardown. Where a cell says "not verified", that is the truth, not a gap I papered over.
- Community numbers (Genshin speeds, PUBG vehicle speeds) disagree between patches and sources. I quote them as ranges and mark them.
- Non-mobile references (Journey, Daedalic/UE4, Breath of the Wild, Red Dead Redemption 2, Assassin's Creed Origins) are used only for a
  specific pattern or number and are labelled as non-mobile.

---

## 2. Which games, and why (picks and drops)

| game | kept? | why |
|---|---|---|
| **Call of Duty: Mobile** | kept (required) | The reference for touch shooters: floating vs fixed stick, joystick sprint, simple vs advanced fire, custom layout. Relevant to our matchlock and to sprint. |
| **Genshin Impact** | kept (required) | The open-world, third-person, touch-and-gacha benchmark: walk/run by stick, a sprint/dash button with stamina, gliding. Closest in genre (exploration + combat). |
| **Wuthering Waves** | kept (required) | Mobile third-person action with the most **documented camera settings** (camera distance sliders, correction toggles, lock-on priority) and an official notice about camera complaints. |
| **Diablo Immortal** | kept (required) | The best example of touch-first **skill aiming**: tap = auto-target, hold/drag = aim, cancel by sliding out. Isometric, so camera lessons are limited. |
| **Sky: Children of the Light** | added | thatgamecompany (the studio of Journey, whose camera designer gave the GDC "50 Camera Mistakes" talk). Touch-first, **one-handed default**, a two-handed mode added after launch, "Flip Sides". The closest to our "one thumb rides" pillar. |
| **Oceanhorn 2** | added | A single-player sword-and-shield adventure on touch with a **context action button**. That is the closest structural match to our game. Its developer blog explains the touch scheme, and reviews show where its lock-on failed. |
| **PUBG Mobile** | added | The canonical **sprint lock** and auto-run, joystick size settings, and vehicles with very different speeds. |
| **Honkai Impact 3rd** | added | Melee action on touch: a **dedicated Evade** (~1 s cooldown), an auto-lock that can be switched off, a left-hand joystick option. |
| **Brawl Stars** | added | The cleanest one-thumb aim pattern (tap = auto-aim at the nearest, drag = manual) used at enormous scale. |
| **Fortnite (mobile)** | added as a HUD reference only | The **HUD Layout Tool** (per-button position and size, separate schemes) is the best-known editor. |
| Minecraft (Bedrock/mobile) | numbers only | Well-documented walk, sprint and horse speeds and a **sprint FOV that also applies on a mount**. Its touch scheme is not a quality reference. |
| Black Desert Mobile | numbers / vocabulary only | Mount stats split into **speed / acceleration / turning / braking**, plus a desert horse with no desert penalty. Useful design vocabulary for the camel. No reachable speed table. |
| Punishing: Gray Raven | **dropped** | No reachable primary source on its touch or camera settings. Its studio's newer game (Wuthering Waves, same studio, Kuro) covers the same combat-camera ground with better documentation. |
| Zenless Zone Zero | **dropped** | No reachable source on gameplay camera or lock-on settings (only photo mode and a PC lock-on key). Honkai and Wuthering Waves cover melee on touch. |
| Pascal's Wager | **dropped** | No source on its controls found. |

---

## 3. Per-game teardown (what is known, with the label on each cell)

### 3.1 Summary matrix

| | stick | walk / run / sprint | dash / dodge | camera drag & auto | lock-on / aim | mounts / vehicles | HUD custom |
|---|---|---|---|---|---|---|---|
| **CoD Mobile** | floating by default; "Fixed Joystick" option locks it to one spot [S~] | "Joystick (Auto-)Sprint": hold the stick forward to sprint; "Always Sprint" variant [S~] | slide/crouch buttons (not detailed) | right-side drag; camera/ADS sensitivity settings [S~]; gyroscope: not verified here | aim assist (exists, no mechanics published for Mobile [S~]); simple mode = auto-fire at targets in range; advanced mode = manual fire, per weapon [S~] | vehicles in battle royale (no numbers found) | custom layout in advanced mode; small joystick recommended by guides [S~] |
| **Genshin** | joystick bottom-left [S~] | light push = walk, more = run; separate walk/run toggle; sprint = button, uses stamina; community speeds walk ~1.2, run ~5.32, sprint ~6.8 m/s [S~, unverified] | sprint button doubles as the dash/evade (common knowledge; not verified here) | drag to look, sensitivity in settings [S~]; no auto-follow toggle found [S~] | auto-targets nearby enemies (not verified here) | **no mounts**: glider and sprint instead | old guide: no on-screen layout editing [S~, dated] |
| **Wuthering Waves** | joystick (not detailed) | hold the dash button = sprint; sources disagree on stamina cost on flat ground [S~] | dash button; wall-run parkour [S~] | **"Regular Camera Distance", "Combat Camera Distance", "Moving Camera Correction", "Combat Camera Correction"** in Controls [S~]. Kuro: players complained about auto-aim, auto lock-on and the combat camera, so Kuro disabled Combat Camera Correction on PC by default and changed the default ranges [S~ official notice] | auto lock-on tuned to prefer nearer enemies (1.1) [S~]; **"Lock-on Priority: Movement Direction / Camera Direction / Distance"** (1.2) [S~] | — | camera inversion etc.; "Controller Mode" planned for mobile [S~] |
| **Diablo Immortal** | left-thumb direct move; Blizzard added "icy" sliding ground because most players use direct control [S~] | — | dash skills | fixed isometric camera | basic attack auto-targets the closest enemy; skills auto-aim at the nearest, **hold/drag the skill button to aim**; adjustable "Skill Targeting sensitivity"; a "Primary Attack Aim" toggle; sliding out of range cancels more reliably than the cancel icon [S~] | horse mount (no speed number found) | sensitivity / toggles [S~] |
| **Sky** | one-handed default (slide one finger to move, flick to jump), two-handed mode added after launch for "a more console-like feel" [S]; "Flip Sides" swaps move and camera [S~] | walk/run by slide distance; "rings in each corner expand and contract to indicate range and speed control" [S] | — | second-finger drag; reviewers criticised lens motion in tight spaces [S~] | — | flight (no numbers) | one-handed / two-handed, flip sides, invert camera and flight [S~] |
| **Oceanhorn 2** | left thumb = move, right thumb = camera [S~ dev blog] | — | — | right-thumb camera; reviewers: the camera fights you in combat [S~] | lock-on only by raising the shield; attacking breaks the lock and the camera snaps back, the main complaint [S~] | boat | context **action button** aggregates slash / interact / throw [S~ dev blog] |
| **PUBG Mobile** | stick with a "Sprint" marker past the rim [S~] | push further = sprint; **drag onto the marker and release = auto-sprint** until another movement input; separate auto-run button [S~] | — | free look and gyroscope: not verified here | aim assist: not verified here | vehicles 100–152 km/h (Buggy ~100, UAZ 105–115, Dacia 131–139, motorcycle 151–152, Mirado 152–163) [S~, patch-dependent] | loadouts; joystick size up to 220 % and sprint sensitivity settings (2022 guide) [S~] |
| **Honkai Impact 3rd** | joystick; **left-hand joystick option** [S~] | — | **Evade button**, ~1 s cooldown; perfect evade triggers "Ultimate Evasion" [S~] | camera can confuse during lock-on because the stick is camera-relative [S~] | **auto-lock, can be switched off** (keeping it on helps QTEs) [S~] | — | left-hand option [S~] |
| **Brawl Stars** | left move stick | — | — | fixed top-down | **tap the attack stick = auto-aim at the nearest target; drag = manual aim, release to fire**; same for the Super [S~] | — | layout and sensitivity settings [S~] |
| **Fortnite (mobile)** | — | — | — | — | auto-shoot option in the layout tool [S~] | — | **HUD Layout Tool**: position and size per button, extra buttons, separate build and combat schemes [S~] |

### 3.2 What each teaches us (judgement on top of the cells)

- **CoD Mobile [J]:** two lessons. (1) The stick itself carries sprint: push forward far enough and you sprint. Our design is the same
  idea [C], so this is not a redesign, it is a threshold and latch fix. (2) Players get a choice between a floating and a fixed stick.
  Floating is the default, and Apple recommends it [S]. We are floating already. A fixed option is cheap, but I would add it only on
  request: a narrative game does not need it.
- **Genshin [J]:** three speed tiers (walk / run / sprint) with **stamina** on the top tier. We deliberately have **no stamina bar**;
  running costs water instead (DESIGN §4). That is a good fit for our theme and should stay. The useful number is the ratio: sprint ≈ 1.28×
  run, and run ≈ 4.4× walk [S~]. That means a slow walk is a deliberate *mode*, not a speed you drift through. Our walk is analog 0→2.0
  (0.6 of the stick), so the walk band is wide and the run is a cliff. Genshin has no mounts. Its "mount" is traversal (glide). Our camel is
  more special than anything Genshin offers, which is a reason to get it right.
- **Wuthering Waves [J]:** the strongest documented lesson about cameras on mobile. Players complained about an aggressive combat camera and
  aggressive auto lock-on. The studio's answer was (a) to switch the correction off by default on PC, (b) to expose **separate toggles**
  for moving and combat correction, (c) to expose **camera distance sliders** for exploration and combat, and (d) to add a **lock-on
  priority** choice. For our game the cheap subset is one toggle, "الكاميرا تتبع الحركة" (camera follows movement), default ON but gentle,
  plus the movement-direction target priority as the default.
- **Diablo Immortal / Brawl Stars [J]:** one button, two gestures. A tap trusts the game to pick the target; a drag hands the aim to the
  player; sliding out of range cancels. This maps well to our «اضرب» (strike): tap = auto-target as now; **drag from the button = choose
  the strike direction / target**, if playtests show players want it. Apple's guidance says the same: "Leverage gestures such as double
  tap and touch and hold to provide different variations of the same action" [S].
- **Sky [S][J]:** thatgamecompany designed for people "who would never put two hands on the screen at the same time" [S], and still added
  a two-handed mode after launch. Our "one-thumb riding" pillar (DESIGN §3) is the same idea. The sprint/ride **lock** is what makes one-thumb
  riding truly one-thumb.
- **Oceanhorn 2 [S~][J]:** the closest analog to our game, and its failure is instructive. **Lock-on tied to another action (the shield)
  and broken by attacking** made combat feel like fighting the camera. Our soft-lock is automatic and fight-scoped: it is set when the fight
  starts and cleared only when it ends, so strikes never break it [C combat.js:491, :515; target tracked at λ 7, :670]. Keep that property. Never make the lock depend on holding «صدّ».
- **PUBG Mobile [S~][J]:** the sprint lock is the pattern to copy for long rides and long on-foot transits. Its vehicle range (100–152 km/h)
  is irrelevant in absolute terms but shows one idea: vehicles live in their own speed band with their own camera.
- **Honkai Impact 3rd [S~][J]:** a dedicated Evade with a short cooldown (~1 s) and an auto-lock that can be turned off. For us: a dodge
  button and a "help: auto-lock" setting.

---

## 4. Cross-cutting best practices, with numbers

### 4.1 The virtual stick

| item | best practice | source | ours [C] | verdict [J] |
|---|---|---|---|---|
| type | **dynamic origin**: the stick appears where the thumb lands, starts un-actuated, tracks the press | Apple HIG [S]; Unity `ExactPositionWithDynamicOrigin` [S code] | floating, spawns where the thumb lands in the left 45 % (touch.js:33) | ✔ aligned |
| input area | as large as possible, Apple's sample uses the **whole left half** (`colliderShape = .leftSide`, "Don't set as .circle") | WWDC26 [S] | left 45 % | ✔ (fine; 50 % only if no buttons conflict) |
| visibility | hide the stick when not touched (`hidesWhenNotPressed`) | WWDC26 [S]; HIG [S] | rests at opacity .3 with a hint until first use | ✔ ok; hide after first use |
| radius | Unity default movement range **50 px** | Unity source [S] | **56 px** ≈ 9 mm | ✔ |
| dead zone | **scaled radial** (rescale magnitude after the dead zone) | Sutphin (Game Developer) [S~] | scaled radial, 0.12 | ✔ textbook |
| walk + sprint in one control | small tilt = walk, big tilt = sprint; "No second finger is required"; sample threshold **> 0.8**, sprint = **1.3×** | WWDC26 [S]; WWDC24 "a button … is very cumbersome" [S] | run at raw **> 0.9**, run = 2.5× walk, binary | ✘ move the threshold to 0.8 and add hysteresis |
| sprint lock | drag onto a marker past the rim → auto-sprint until the next movement input | PUBG Mobile, CoDM [S~] | none | ✘ add (for riding first) |
| press state / feedback | visible press state; glow outside the control; "a glowing halo on the thumbstick ring during sprint" | WWDC26, WWDC24, HIG [S] | knob turns gold above the run threshold | ✔ keep; make the gold halo the latch indicator too |
| reliability | "controls … work 100 % of the time, not 80 %"; proprioception matters on glass | Zach Gage GDC talk [S~] | the 50 px flip-flop fails this | ✘ the hysteresis fixes it |

### 4.2 Speed tiers, acceleration, turning

Reference speeds (all [S~] unless marked; community numbers vary by patch):

| reference | walk | run | sprint | mount / vehicle | ratios |
|---|---|---|---|---|---|
| Genshin (community post) | 1.2 | 5.32 | 6.8 | no mount | sprint/run 1.28, run/walk 4.4 |
| Minecraft (wiki mirror) | 4.317 (its base gait) | — | 5.612 | horse 4.86–14.57 (avg ≈ 9.7) | sprint/walk 1.30; average horse ≈ 1.7× sprint |
| Apple WWDC26 sample [S] | 1.0 (normal) | — | 1.3 | — | sprint 1.3× |
| UE4 default (forum report) | analog | 6.0 max | — | — | — |
| PUBG Mobile vehicles | — | — | — | 28–45 m/s | vehicle in its own band |
| Real world (D's sources) | human ≈ 1.4 | 5–6 | — | camel pace 4–6, gallop 9–11 | gallop ≈ 2× human run |
| **ours today** [C] | 2.0 | 5.0 | — | camel 2.4 / 5.5 | run/walk 2.5; trot/run **1.10** |
| **D proposal** [M-D] | 2.0 | 6.0 | — | camel 2.4 / 7.0 / 10.0 | pace/run 1.17; gallop/run 1.67 |

**Judgement:** our 5.0 m/s run already equals Genshin's run. The complaint "running feels slow" is not mainly the number. It is (a) the
binary cliff that keeps players at 2.0 m/s or flickering between tiers [M-A2], (b) the run clip playing at 1.17 Hz with 42 % skate [M-D], and
(c) no speed cues (FOV, dust, wind) [M-D]. Raising the run to 6.0 is reasonable and inside the reference band, **but only after the cadence
fix**; otherwise the skate grows to 52 % [M-D]. The camel's gap is the real number problem. A mount at 1.10× the hero's run cannot feel like
a mount. Every reference puts mounts at ≥ 1.5× the top on-foot speed (Minecraft average horse 1.7× sprint; real camel gallop ≈ 2× human
run). D's gallop at 1.67× run sits in that band.

Acceleration and turning:
- Turn rate: ours **540°/s**, identical to Unreal's UE4 third-person template, which sets `RotationRate = (0, 540, 0)` with
  `bOrientRotationToMovement` [S code, Daedalic repo copy of the template]. ✔ Keep. A2 notes that a 333 ms 180° flip with no plant/lean
  animation reads as robotic [M-A2]. That is an animation task, not a numbers task.
- Ground acceleration: ours 0→90 % run in 267 ms, stop in 400 ms [M-A2]. Unity's default input-axis accel/decel time is **0.2 s** (for camera
  axes) [S code]. Both are "snappy". ✔ Keep λ 9/14. For walk→run (2→6 m/s) D's λ 6 (t90 ≈ 0.4 s) gives a visible surge, which helps the
  speed feeling. I agree [J].
- Turn-speed penalty: ours ramps the speed down smoothly from 0 % at 57° to −50 % at 149° of heading error (smoothstep 1.0→2.6 rad)
  [C player.js:458] ✔ (keeps 180° flips tight).

### 4.3 Camera drag (look)

| item | best practice | source | ours | verdict [J] |
|---|---|---|---|---|
| input | direct touch "touchpad", relative values, whole right half; **not** a right stick, which "can cause over-rotation, and can feel sluggish" | WWDC26 [S], HIG [S] | direct drag, right 55 % | ✔ |
| mapping | 1:1, "exactly as far as their finger moves, with no latency or drift" | WWDC26 [S] | linear, no acceleration, 180° per screen width (0.213°/px) | ✔ |
| sensitivity | user setting (all studied games have one) [S~] | — | 0.5–2.0× | ✔; the **default** may be low: a 200–300 px swipe = 43–64° [M-A2]. Test 1.3–1.5× as default (needs experiment) |
| look while holding a button | — | — | after 12 px, at 0.6× (touch.js holdBtn) | ✔ good, uncommon |

### 4.4 Auto-recenter and follow

| reference | policy | numbers |
|---|---|---|
| Cinemachine 3 (Unity source) [S] | recenter an axis after no input for `Wait`, over `Time` | **Wait 1 s, Time 2 s** (`RecenteringSettings.Default`) |
| Daedalic sample, UE4 (Unreal Fest Europe 2018) [S] | rotate toward the **walk direction** at a **constant** rate; option "only while the player gives movement input"; a cooldown after player camera input; a direction-change cooldown to stop flip-flopping | **RotationSpeed 10°/s** (FocusWalkDirection.cpp:10) |
| Unreal tech blog, same talk [S~] | "The dynamic camera should not interfere with player input" | — |
| John Nesky (Journey), GDC 2014 [S~] | the camera must respond to what the player wants; "dynamic third-person cameras are the hardest to design" | — |
| Wuthering Waves [S~] | separate "Moving" / "Combat" camera-correction toggles; combat correction off by default on PC after complaints | — |
| **ours** [C] | on foot: exponential toward the hero's heading after 1.5 s idle if speed > 0.5 (camera.js:665); riding: min(90°/s, 4·err) after 1.0 s idle if speed > 0.3 (camera.js:664) | λ 0.9/s → 40°/s at a 45° offset |

**The circle-drift interaction [M].** With camera-relative movement and *any* recentering that reads the live camera yaw, a held diagonal
stick produces a circle of radius **v / ω**. My model (§6.1) at 5 m/s and a 45° stick gives ω = −40.2°/s, r = 7.1 m. That matches A2's
real measurement (−40.1°/s, 7.1 m). A slower constant 10°/s (Daedalic) only enlarges the circle (r = 28.6 m), it does not remove it.
**Latching the movement basis** while the stick is held removes it completely (straight line in all 45 cases tested). The devlog that
reports the same bug uses this fix [S~]. The latch keeps the camera free to drift back behind the hero for comfort: the camera's motion stops
being fed back into steering.

**Latch rules [J]:** read `cam.yaw` into the movement basis when (1) a new stick touch begins, (2) the stick direction changes by > 45°
from the latched direction, or (3) the player gives look input. While latched, the hero holds a world-space direction. Riding uses tank
steering, so no latch is needed there.

### 4.5 Follow lag, smoothing and collision

- Follow lag: ours focus damp λ 18/s horizontal (lag ≈ v/λ = 0.28 m at 5 m/s) and 10/s vertical; frame jitter p95 0.7 px [M-A2]. Unreal's
  spring arm exposes `CameraLagSpeed` ("low values are slower (more lag), … zero is instant") [S~ UE API]. Epic's own C++ camera tutorial
  sets 3.0 [S~]. Our 18 is very tight; D proposes dropping it to 9 while accelerating, which gives about 0.6 m of pull at 6 m/s as a speed
  cue [M-D]. **[J]** Agree, but return to 18 at steady speed so framing stays stable for combat.
- Damping must be framerate-independent. Ours uses `1 − exp(−λ·dt)` everywhere [C math.js:20], ✔ correct at 30, 60 and 120 Hz. (A2's
  hit-stop-in-frames finding is the exception; it belongs to combat.)
- Collision: ours shortens the arm at the first blocked sample (in λ 16, out λ 2.5), fades tents and canopies, swings off a used prop [C
  camera.js:697–729]. That is the standard spring-arm approach (Unreal's spring arm "keeps a set distance … unless an obstacle blocks the line
  of sight" [S~]). Daedalic adds a **pre-emptive line-of-sight swing**: look up to 90° either side in 0.1 rad steps and rotate away at 1 rad/s
  *before* an obstacle occludes the hero [S code]. **[J]** Nice-to-have for camp scenes; low priority.

### 4.6 Lock-on, soft target, aim assist

- Patterns found: automatic soft lock with a **priority** (WuWa: movement direction / camera direction / distance [S~]); tap = auto-target,
  drag = manual (Brawl Stars, Diablo Immortal [S~]); auto-lock that can be turned off (Honkai [S~]); lock through another action that breaks
  on attack (Oceanhorn 2, criticised [S~]).
- Target scoring [S~ ravenwhisp blog]: score = alignment with the stick direction (weighted higher) + normalised distance, with a **switch
  margin** so a near-equal enemy does not steal the target.
- Shooter aim assist (Call of Duty family): **slowdown** near a target, bullet **magnetism**, and **rotational** assist that tracks moving
  targets [S~ third-party, PC Gamer on Treyarch]. Warzone Mobile's assist is reportedly stronger with a controller than with touch [S~]. For
  our matchlock (a slow hold-then-fire shot), a soft **aim magnet** (pull the reticle toward the nearest raider inside an 8° cone at
  ~30 %/s) is the mobile-appropriate amount [J].
- Ours [C]: soft-lock on the attacker or the nearest foe, LOCK λ 7, a close target orbited off the hero's axis (pickOrbit), ±20° yaw / ±10°
  pitch thumb nudge. **[J]** Good base. Add: when the stick is held, prefer the foe within ±45° of the stick direction (WuWa's "movement
  direction" priority), with a 20 % switch margin.

### 4.7 Mounts and vehicles (relevant to the camel)

| reference | control pattern | speed / camera |
|---|---|---|
| Breath of the Wild (non-mobile) [S~] | spur to accelerate; the number of spurs = the horse's stamina; spurs regenerate; with full bond the horse follows roads at full gallop | horse has fixed speed and stamina stats |
| Red Dead Redemption 2 (non-mobile) [S~] | **tap** A/X = speed up; **hold** = match a companion's speed; a tap-and-hold speed-control option for mounts on keyboard | — |
| Assassin's Creed Origins (non-mobile, camels) [S~] | hold a button = **follow road** to the destination (auto-ride); camels avoid collisions better in follow-road mode because they are slower and turn tighter | camel ≈ 10 % slower than horse in one informal test (55 s vs 50 s) |
| Black Desert (Mobile/PC) [S~] | mounts have **speed, acceleration, turning, braking** stats by tier; the desert horse has no desert penalty | — |
| Minecraft [S~] | — | "sprinting" on a mount **widens the FOV like real sprinting** without changing speed; horse 4.9–14.6 m/s |
| PUBG Mobile [S~] | vehicles: own speed band, auto-run button | 100–152 km/h |
| **ours** [C][M-A2] | tank steering (x = 75°/s yaw rate); trot only if forward y > 0.9; stick back does nothing; no lock | 2.4 / 5.5 m/s; camera 7.5 m / 55°, follows heading only while moving |

**[J] Camel recommendation (fits one-thumb riding):**
1. Keep tank steering. It is stable with a following camera and needs no latch. But choose the **gait from stick magnitude** (the same
   gate and hysteresis as on foot) inside a ±75° forward cone. Turning then no longer drops the gait.
2. Gaits: walk 2.4 → pace 7.0 (run gate) → **gallop 10.0** after holding the run gate 1.2 s (D), or a **spur tap** on the context button
   during chase beats (BOTW/RDR2 pattern, one thumb each side). Turn 75 / 60 / 45°/s → radius 1.8 / 6.7 / 12.7 m [M].
3. Stick back (> 0.5 down) = **halt and turn in place** (today: nothing).
4. **Ride lock** (cruise): push past the rim into the lock zone, hold 0.25 s, the gait holds with the thumb off; the camel keeps its heading;
   touching the stick steers without cancelling; pulling back cancels. Story limits (lead pace, eye, thirst) still clamp.
5. Accelerations (D): up 2.2/s to walk/pace, 1.0/s pace→gallop (a felt surge, t90 ≈ 2.3 s), decel 3/s (≈ 3.3 m stop from 10 m/s). That
   gives the "weight" BDO exposes as acceleration/braking stats.

### 4.8 Customisable HUD (expected, cheap on the web)

[S/S~] CoD Mobile (custom layout, fixed stick/fire options), PUBG Mobile (layouts, joystick size), Fortnite (HUD Layout Tool, per-button
size and position, separate schemes), Sky (one-/two-handed, Flip Sides), Honkai (left-hand joystick), Apple's TouchController (nine anchors
per layout, offsets relative to the anchor, safe-area insets) [S]. **[J] Minimum for us:** (1) left-handed mirror; (2) button scale 80–130 %;
(3) opacity 40–100 %; (4) drag the context, guard/eye and waterskin buttons (and dodge, if added), anchored to the bottom-right corner with
safe-area insets; (5) reset. Store in localStorage (per device, which is acceptable for a layout).

### 4.9 Web-platform constraints (what we cannot copy as-is)

- **Haptics:** Apple asks for haptics on touch down/up [S]. iOS Safari does **not** implement the Vibration API (W3C implementation report
  "Not implemented"); the known workaround fires the system haptic of `<input type="checkbox" switch>` on a user tap (Safari 17.4+)
  [S~]. Android Chrome supports `navigator.vibrate`. → Design every haptic as optional; keep audio and visual twins (already a DESIGN rule).
- **Gyro aim:** iOS requires `DeviceOrientationEvent.requestPermission()` inside a click/touchend; a round trip through a worker can lose the
  gesture; supported from iOS 14.5 [S~ MDN, WebKit bugs]. → Possible as an opt-in for the matchlock only.
- **Frame rate:** a mid-range phone at 30 fps adds one 33 ms frame between touch and motion compared with 60 fps (input is sampled per tick
  [M-A2]). Our exp-damping is rate-independent; hit-stop is not [M-A2].

---

## 5. Our numbers vs references vs recommendation (one table)

| parameter | ours today (file:line) | references | recommend [J] | class |
|---|---|---|---|---|
| stick radius / dead zone | 56 px / 0.12 scaled radial (touch.js:9) | Unity 50 px [S]; scaled radial [S~] | keep | — |
| stick area | left 45 % (touch.js:33) | whole left half [S] | keep (50 % optional) | — |
| run gate | raw > 0.90, no hysteresis (touch.js:9,44; player.js:456) | > 0.8 [S] | enter ≥ 0.80, exit < 0.62, latch until lift | apply directly |
| walk band | 0→2.0 over eff. 0→0.6 (player.js:457) | Genshin walk is a slow mode [S~] | keep 0→2.0 over 0.12→0.6; nothing between 0.6 and the gate is fine once the gate moves to 0.8 | — |
| run speed | 5.0 (player.js:30) | 5.3 (Genshin run), 6.0 (UE4), sprint 6.8 [S~] | 6.0 after the cadence fix | needs adaptation |
| sprint lock | none | PUBG/CoDM [S~] | ≥ 1.35 R forward + 0.25 s hold → lock | needs adaptation |
| ground accel / decel | λ 9 / 14 (player.js:469) | Unity axis 0.2 s [S] | keep; walk→run λ 6 | — |
| turn rate | 540°/s (player.js:455) | UE4 template 540°/s [S] | keep | — |
| camel walk / trot | 2.4 / 5.5, trot if y > 0.9 (player.js:410) | horse ≈ 1.7× sprint [S~] | 2.4 / 7.0 / 10.0 by magnitude | apply (with D) |
| camel turn | 75°/s at all speeds (player.js:411) | BDO: turning is a stat [S~] | 75 / 60 / 45°/s | apply |
| camel accel / decel | λ 2.5 / 4 (player.js:419) | — | up 2.2, gallop 1.0, down 3 (D) | apply |
| movement basis | live cam.yaw (player.js:451–452) | latch [S~] | latch rules §4.4 | apply directly |
| foot auto-follow | λ 0.9 after 1.5 s, v > 0.5 (camera.js:665) | Cinemachine 1 s / 2 s; Daedalic 10°/s [S] | min(45°/s, 1.2·err) after 1.5 s while moving + toggle | apply directly |
| ride auto-follow | min(90°/s, 4·err) after 1 s, v > 0.3 (camera.js:664) | — | also while turning in place; 120°/s at gallop | apply directly |
| arm / FOV on foot | 4.2 m / 55° (camera.js:94,96) | UE4 template 3.0 m [S]; geometric FOV raises perceived speed [S~] | > 3.5 m/s: 4.6 m / 59° | needs experiment |
| arm / FOV riding | 7.5 m / 55° (camera.js:681) | Minecraft mount FOV [S~] | walk 7.5/55, pace 6.2/58, gallop 5.8/63 | needs experiment |
| focus lag | λ 18 xz / 10 y (camera.js:683) | UE tutorial lag 3.0 [S~] | 9 while accelerating, 18 steady | needs experiment |
| look sensitivity | 180° per width, 0.5–2.0× | user setting everywhere | test a 1.3–1.5× default | needs experiment |
| dodge | flick ≥ 40 px in ≤ 180 ms from empty screen (touch.js:10) | dedicated button (HI3, WuWa, Genshin) [S~] | add «تفادَ» in fights; keep the flick | needs adaptation |
| target priority | attacker / nearest | WuWa priority; stick-weighted scoring [S~] | stick direction ±45° first, 20 % switch margin | needs adaptation |
| HUD layout | fixed | CoDM/PUBG/Fortnite/Sky/HI3 [S/S~] | mirror, scale, opacity, drag, reset | needs adaptation |
| haptics | `ctx.vib()` (navigator.vibrate) | iOS no Vibration API [S~] | keep Android; optional iOS switch hack on taps only | not suitable as a pillar |

---

## 6. Models I ran (measured, but of a model, not of the game)

### 6.1 Circle drift under recenter policies
Command: `node /tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/r1/drift_model.mjs`
Model: hero turns toward the camera-relative stick direction at 540°/s (player.js:455); camera recenters after 1.5 s without look input
(camera.js:665); 60 Hz; 12 s; steady yaw rate measured over the last 4 s.
**Validation:** v = 5, stick 45°, current policy → **−40.2°/s, r = 7.1 m**. A2 measured −40.1°/s on a 7.1 m circle in the real game.

| v (m/s) | stick | current (λ 0.9) | λ 0.9 + latch | constant 10°/s | constant 20°/s | 10°/s + latch |
|---|---|---|---|---|---|---|
| 2 | 45° | −40.2°/s, r 2.9 m | 0, straight | −10°/s, r 11.5 m | −20°/s, r 5.7 m | 0, straight |
| 5 | 20° | −17.9°/s, r 16 m | 0 | −10, r 28.6 | −20, r 14.3 | 0 |
| 5 | 45° | −40.2°/s, r 7.1 m | 0 | −10, r 28.6 | −20, r 14.3 | 0 |
| 5 | 90° | −80.4°/s, r 3.6 m | 0 | −10, r 28.6 | −20, r 14.3 | 0 |
| 6 | 45° | −40.2°/s, r 8.6 m | 0 | −10, r 34.4 | −20, r 17.2 | 0 |

Reading: a walking player (2 m/s) with the stick at 45° walks a **2.9 m circle** today, i.e. effectively turns on the spot. Slowing the
recenter only enlarges the circle. The latch is the fix. The recenter rate is then purely a comfort choice.

### 6.2 Run-gate wobble
Command: `node /tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/r1/stick_model.mjs`
Model: R 56, scaled radial dead zone 0.12 (touch.js), thumb oscillating ±5 px (≈ ±0.8 mm) at 0.85 Hz around a centre distance; speed damped
λ 9/14; 6 s. **Validation:** centre 50 px, current gate → 11 tier flips in 6 s (≈ 6.4 per 3.5 s), mean 3.26 m/s. D measured 6 flips in
3.5 s, mean 3.31 m/s, in the real game.

| centre | current (> 0.90) | proposed (enter 0.80, exit 0.62, run 6.0) | Apple sample (> 0.8, ×1.3, no hysteresis) |
|---|---|---|---|
| 44 px | 0 flips, 2.00 m/s | 1 flip (enters run, stays), 6.00 | 0 flips, 2.24 |
| 47 px | 10 flips, 2.66 | 0, 6.00 | 0, 2.36 |
| 50 px | 11 flips, 3.26 | 0, 6.00 | 0, 2.60 |
| 53 px | 10 flips, 3.89 | 0, 6.00 | 0, 2.60 |

Reading: hysteresis plus an earlier gate turns a flickering 2.7–3.9 m/s average into a steady run. (Apple's sample has no hysteresis
either, but its 1.3× sprint makes a flip less visible; our 3× gap needs hysteresis.)

Camel turning radius, R = v/ω [M]: current trot with the most steering that keeps the trot (0.436 × 75°/s) = 9.6 m; walk at full steer
1.8 m; proposed pace 7.0 m/s at 60°/s = 6.7 m; gallop 10 m/s at 45°/s = 12.7 m.

---

## 7. Recommendations (ranked)

Each one fits a three.js web game on phones and the current architecture (`touch.js` → `G.input` → `player.js` / `camera.js`). None needs
new assets except where noted. Effort: S ≤ 1 day, M 2–4 days, L ~1–2 weeks.

| id | what | class | impact | effort | test (how we would know it worked) |
|---|---|---|---|---|---|
| R1-01 | **Latch the movement basis** while the stick is held (re-read on new touch, > 45° stick change, or look input) | apply directly | high | S | A2's circle test: yaw rate with the stick held at 45° for 12 s → |ω| < 1°/s (today 40°/s); 180° flip test: camera-induced bend < 3° |
| R1-02 | **Run gate** enter ≥ 0.80, exit < 0.62, latch until lift; gold halo at enter | apply directly | high | S | D's wobble test at 50 ± 5 px: 0 flips in 6 s, mean ≥ 95 % of run speed; % of free on-foot time spent running in the playtest driver ↑ |
| R1-03 | **Camel gait by stick magnitude** (±75° forward cone), turn = x, turn rate per gait, stick back = halt / turn in place | apply directly | high | S–M | at stick (0.54, 0.84) the camel holds pace (today drops to 2.4); turn radius at pace ≤ 7 m; P1-06 retest |
| R1-04 | **Ride lock / sprint lock** (≥ 1.35 R forward cone + 0.25 s → lock; pull back or new stick touch cancels; story limits still clamp) | needs adaptation | high | M | % of riding time with no thumb on the stick; mis-locks per 10 min of ride = 0 in the driver; P1/C4 riding notes |
| R1-05 | **Camera follow policy:** on foot min(45°/s, 1.2·err) after 1.5 s only while moving; riding also while turning in place, 120°/s at gallop; one setting «الكاميرا تتبع الحركة» (default on) | apply directly | medium | S | after turning the camel in place 180° and waiting 2 s, the camera is within 10° behind (today: never); no camera bend > 3° while the stick is held (with R1-01) |
| R1-06 | **Speed tiers 6.0 / 7.0 / 10.0** with D's accelerations; **only after** the run-cadence fix in humanoid.js | needs adaptation | high | M (with the animation fix) | D's skate metric < 10 % at 6 m/s; screen-flow: gallop ≥ 1.3× run px/s; owner feedback |
| R1-07 | **Speed cues:** FOV/arm per tier (§5), focus lag 9 while accelerating, dust at run/pace (pool exists in juice.js), all off under "reduce motion" | needs experiment | medium | S–M | A/B playtest: "how fast did it feel" (1–7) for run and gallop; motion-sickness reports = 0 |
| R1-08 | **Dodge button** «تفادَ» in fights (next to «صدّ»), flick kept as an alternative; dodge direction = stick or away from the attacker | needs adaptation | medium | S–M | guard→dodge time (today lift + re-touch + flick) ≤ 250 ms; combat accept checks still pass |
| R1-09 | **Target priority:** stick direction ±45° first, else attacker/nearest; 20 % switch margin | needs adaptation | medium | S | in 3-raider waves, strikes landing on the stick-pointed raider ≥ 90 % |
| R1-10 | **HUD options:** left-handed mirror, scale 80–130 %, opacity 40–100 %, drag + reset (localStorage) | needs adaptation | medium | M | layout survives reload; buttons stay ≥ 44 pt at 80 % scale (Apple minimum) — so the 56 px قربة cannot go below 80 % |
| R1-11 | **Look sensitivity default** 1.3–1.5× (keep 0.5–2.0 range) | needs experiment | low | S | time to look back 180° in a fight; over-rotation complaints |
| R1-12 | **Matchlock aim magnet** (8° cone, ~30 %/s pull), optional gyro aim (iOS permission in a tap) | needs experiment | low | S / M | hit rate on the first shot vs time-to-fire; gyro opt-in rate |
| R1-13 | **Pre-emptive camera swing** around tents/rocks (Daedalic pattern) | needs experiment | low | M | occlusion frames per minute in camp scenes |
| R1-14 | iOS haptics via the checkbox-switch hack | not suitable (as a pillar) | low | S | — (tap-only, cannot follow hits; keep audio/visual twins) |
| R1-15 | A **fixed-stick** option (CoDM) | not suitable now | low | S | add only if players ask; floating is Apple's recommendation |

**Order of work [J]:** R1-01 + R1-02 + R1-03 + R1-05 are one small, low-risk "controls feel" change that fixes four owner/playtest
complaints and needs no new assets. Do them first, then measure with A2's and D's existing scripts. R1-06 must wait for the animation
cadence fix (D, S1). R1-04 and R1-08 change the touch layer and need a short device playtest. HUD options (R1-10) are a polish item that
also serves accessibility.

**What not to copy [J]:**
- **Stamina bars** (Genshin, BOTW spurs as a resource bar): our water-as-cost is a stronger fit for the theme and is already in DESIGN.
- **An aggressive combat auto-camera** (Wuthering Waves' launch default, Oceanhorn 2): both drew complaints. Keep our lock gentle, with a
  thumb nudge.
- **Lock-on tied to another action** (Oceanhorn 2's shield lock): never make the lock depend on holding «صدّ».
- **Tap-to-move** (Apple suggests it only for overhead/isometric games [S]): wrong for a close third-person story camera.

---

## 8. Open questions (need a device or the owner)

1. Thumb size and reach on mid-range Android phones (6.1–6.7"): does the 1.35 R lock zone (≈ 12 mm from the stick centre) land inside the
   left 45 % area for a stick started near the edge? Needs a real-device test.
2. Does a 63° gallop FOV cause discomfort on small screens? Test with "reduce motion" off and on.
3. Should gallop be "hold the gate 1.2 s" (one thumb, no new button) or "spur tap" (more agency, two thumbs)? I suggest the first everywhere
   and the second only in chase beats. Needs a playtest.
4. The real commercial-game constants (dead zones, lag, recenter rates) remain unverified. With the blocked hosts allowed, a frame-by-frame
   teardown of public gameplay video could measure camera lag and FOV changes, labelled as measured from video.

---

## 9. Our code references used (read in `/home/user/lw/r1_move/game`)

- `src/actors/player.js:30` speeds; `:410–419` camel gait/turn/accel; `:449–458` on-foot stick, turn, run gate; `:469` foot accel.
- `src/ui/touch.js:9` R 56, DEAD 0.12, RUN 0.9; `:33` left 45 %; `:39–45` stick mapping and run flag; `:10` flick dodge.
- `src/actors/camera.js:94–96` arm 4.2, FOV 55; `:664–665` auto-follow; `:681` arm 7.5 mounted; `:683` focus damp 18/10; `:697–729` spring arm.
- `src/core/math.js:20–27` damp / dampAngle / turnToward.
- `docs/DESIGN.md` §3 (thumb budget), §4 (frozen agency metrics), §9 (technical constraints).

## 10. Teammate evidence used
- A2: `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/A2-current-controls-combat-gameplay.md` (§2–5).
- D: `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/D-motion-diagnosis.json` (result.speed: measured,
  why_it_feels_slow, perception, proposal).

---

## 11. Sources

**Primary, opened and read [S]**
- Apple Human Interface Guidelines — Game controls (touch controls; change log June 2024 / June 2025): https://developer.apple.com/design/human-interface-guidelines/game-controls
- Apple WWDC26 "Make your game great with touch" (session 358, transcript): https://developer.apple.com/videos/play/wwdc2026/358/
- Apple WWDC24 "Design advanced games for Apple platforms" (session 10085, transcript): https://developer.apple.com/videos/play/wwdc2024/10085/
- Apple Developer, "Behind the Design: Sky: Children of the Light": https://developer.apple.com/news/?id=zm47it7t
- Apple TouchController `TCThumbstickDescriptor` reference (properties only): https://developer.apple.com/documentation/touchcontroller/tcthumbstickdescriptor
- Unity Cinemachine source, `InputAxis.cs` (RecenteringSettings.Default Wait 1 / Time 2, line 129; DefaultInputAxisDriver 0.2 s, line 351), commit d4eb4f2: https://github.com/Unity-Technologies/com.unity.cinemachine/blob/main/com.unity.cinemachine/Runtime/Core/InputAxis.cs
- Unity Input System source, `OnScreenStick.cs` (Behaviour modes lines 485–495; movement range 50, dynamic origin range 100, lines 421/426), commit 6cb24c0: https://github.com/Unity-Technologies/InputSystem/blob/develop/Packages/com.unity.inputsystem/InputSystem/Runtime/Plugins/OnScreen/OnScreenStick.cs
- Daedalic Entertainment, sample code of "Six Ingredients for a Dynamic Third-Person Camera" (Unreal Fest Europe 2018), commit e77b7f4: https://github.com/DaedalicEntertainment/third-person-camera — `HoatCameraModifierFocusWalkDirection.cpp` (10°/s), `HoatCameraModifierKeepLineOfSightPreemptive.cpp` (π/2, 0.1 rad, 1 rad/s), `ThirdPersonCameraCharacter.cpp` (UE4 template RotationRate 540°/s, arm 300 cm)

**Search-engine excerpts only (host blocked) [S~]**
- Activision blog, "Getting a Grip on the Call of Duty: Mobile Controls" (2019): https://blog.activision.com/call-of-duty/2019-10/Getting-a-Grip-on-the-Call-of-Duty-Mobile-Controls
- CoD Mobile settings guides: https://www.gamesatlas.com/articles/the-best-settings-guide-you-need-for-call-of-duty-mobile , https://www.hardreset.info/devices/apps/apps-call-of-duty/enable-joystick-auto-sprint/ , https://support.pukgaming.com/hc/en-gb/articles/4738126652703-Game-Guide-Call-of-Duty-Mobile-PuK-Thumbstick
- Kuro Games official, "Announcement on Wuthering Waves 1.0 Version and Future Adjustment Directions": https://wutheringwaves.kurogames.com/en/main/news/detail/827
- Wuthering Waves 1.1 notes (Prydwen): https://blog.prydwen.gg/2024/06/18/wuthering-waves-1-1-developer-note ; Fandom 1.1: https://wutheringwaves.fandom.com/wiki/Version/1.1 ; lock-on priority 1.2: https://progameguides.com/?p=876531 ; camera options: https://progameguides.com/wuthering-waves/best-settings-for-wuthering-waves/
- Wuthering Waves sprint/stamina: https://game8.co/games/Wuthering-Waves/archives/457684 , https://www.sportskeeda.com/esports/how-increase-stamina-wuthering-waves , https://www.gameskinny.com/culture/wuthering-waves-quality-of-life-features-beat-most-gacha-games/ ; GDC 2024 hands-on: https://www.pcgamesn.com/wuthering-waves/gdc-interview , https://screenrant.com/wuthering-waves-hands-on-preview-gameplay-characters-design/
- Genshin speeds (community, unverified): https://www.hoyolab.com/article/43879665 ; controls: https://10scopes.com/?p=27088 , https://www.touchtapplay.com/genshin-impact-mobile-controls-and-settings/ ; settings mirror: https://destructoidmod.netlify.app/host-https-genshin-impact.fandom.com/wiki/Settings
- Diablo Immortal combat/controls: https://diabloimmortal.wiki.fextralife.com/Combat , https://diabloimmortal.wiki.fextralife.com/Controls ; interviews: https://www.techradar.com/news/why-diablo-immortal-had-to-be-a-mobile-game-first , https://www.diablofans.com/news/49075-diablo-immortal-interview-with-wyatt-cheng-and-joe , https://shacknews.com/article/123212/diablo-immortal-interview-blizzard-investigating-gamepad-support
- Sky help centre and guides: https://thatgamecompany.helpshift.com/hc/en/17-sky-children-of-the-light/section/116-controls-navigation , https://thatgamecompany.helpshift.com/hc/en/13-sky-beta/faq/401-how-do-i-access-the-utility-settings-menu-how-do-i-change-my-game-settings/ , https://www.gameinformer.com/index.php/preview/2019/06/14/following-in-the-footsteps-of-journey-and-flower , https://www.destructoid.com/review-sky-children-of-the-light/
- Oceanhorn 2 developer blog: https://www.oceanhorn.com/blog/2019/8/5/the-controls-of-oceanhorn-2-delivering-a-console-experience-on-touchscreen-devices ; FAQ: https://www.oceanhorn.com/faq-oh2 ; reviews: https://gamingtrend.com/reviews/driftwood-oceanhorn-2-knights-of-the-lost-realm-review/ , https://www.pocketgamer.com/oceanhorn-2/review/ , https://gamecritics.com/aj-small/oceanhorn-2-review/
- PUBG Mobile sprint lock: https://primagames.com/tips/pubg-mobile-how-sprint , https://www.pocketgamer.com/playerunknowns-battlegrounds/pubg-for-mobile-cheats-and-tips-essential-tips-to-master-touch-screen-controls , https://gurugamer.com/mobile-games/bgmi-best-sprint-sensitivity-18712/amp ; vehicle speeds: https://www.sportskeeda.com/esports/pubg-mobile-top-speed-vehicles-in-game , https://pubg.fandom.com/wiki/Vehicles , https://www.bluestacks.com/blog/game-guides/pubg-mobile/pm-transport-guide-en.html
- Honkai Impact 3rd: https://houkai3rd.fandom.com/wiki/Combat_system?oldid=8887 , https://www.hoyolab.com/HI3rd/article/559450
- Brawl Stars aiming: https://www.pocketgamer.com/brawl-stars/brawl-stars-tips-and-tricks-a-guide-for-the-beginner-brawler/ , https://lootbar.gg/blog/en/best-brawl-stars-control-settings-and-layout-guide.html
- Fortnite HUD Layout Tool: https://www.epicgames.com/help/c-202300000001636/c-202300000001721/how-do-i-customize-my-hud-in-fortnite-on-mobile-a202300000016543 , https://vip-develop.gamepur.com/?p=96975
- Minecraft speeds and mount FOV: https://wiki.ronlab.site/content/minecraftwiki_en_all_maxi_2025-11/Sprint , https://wiki.ronlab.site/content/minecraftwiki_en_all_maxi_2025-11/Movement , https://wiki.sportskeeda.com/minecraft/horse
- Black Desert mounts: https://www.naeu.playblackdesert.com/en-us/Wiki?wikiNo=41 , https://www.world.blackdesertm.com/Ocean/Wiki?wikiNo=59
- Breath of the Wild horse: https://www.zeldadungeon.net/wiki/Horse_(Breath_of_the_Wild) , https://zeldawiki.wiki/wiki/Horse
- Red Dead Redemption 2 horse controls: https://shacknews.com/article/108118/xbox-one-controls-red-dead-redemption-2 , https://primagames.com/tips/red-dead-redemption-2-controls
- Assassin's Creed Origins camel/horse and follow-road: https://steamcommunity.com/app/582160/discussions/0/1480982971161483035 , https://www.gosunoob.com/assassins-creed-origins/mount-sprint-make-horses-camels-gallop/
- John Nesky, "50 Game Camera Mistakes" (GDC 2014): https://gdcvault.com/play/1020460/50-Camera ; coverage: https://www.vice.com/en/article/lights-camera-distraction-the-problem-with-virtual-camera-systems , https://habr.com/en/articles/272825
- Unreal tech blog, "Six ingredients for a dynamic third person camera": https://www.unrealengine.com/en-US/tech-blog/six-ingredients-for-a-dynamic-third-person-camera
- Unreal `USpringArmComponent::CameraLagSpeed`: https://docs.unrealengine.com/4.26/en-US/API/Runtime/Engine/GameFramework/USpringArmComponent/CameraLagSpeed/index.html ; Epic camera tutorial (lag 3.0): https://dev.epicgames.com/documentation/en-us/unreal-engine/quick-start-guide-to-player-controlled-cameras-in-unreal-engine-cpp ; UE MaxWalkSpeed 600 (forum): https://forums.unrealengine.com/t/change-walking-speed-in-first-person-template-c/430763
- Josh Sutphin, "Doing Thumbstick Dead Zones Right": https://www.gamedeveloper.com/disciplines/doing-thumbstick-dead-zones-right
- Zach Gage, "Controls You Can Feel" (GDC): https://gdcvault.com/play/1015404/Controls-You-Can-Feel-Putting ; coverage: https://www.gamedeveloper.com/game-platforms/designing-better-controls-for-the-touchscreen-experience
- Circle-drift / input latch devlogs: https://sotsf.itch.io/mv/devlog/179622/camera-rotation-and-player-movement , https://gamedev.net/forums/topic/617496-camera-relative-character-movmentcircling/ , https://ryanbargholz.itch.io/project-coastal/devlog/51803/smooth-rotations-and-an-issue-solved
- Directional target selection: https://ravenwhisp.github.io/Ravenwhisp/blog/implementing-directional-target-selection-for-player-combat ; lock-on styles: https://critpoints.net/2015/05/24/what-is-your-ideal-form-of-lock-on-in-action-games/
- Aim assist (Call of Duty family): https://www.pcgamer.com/games/call-of-duty/controller-players-are-winning-slightly-more-in-close-range-engagements-treyarch-throws-a-live-grenade-into-controller-vs-mouse-debate-says-aim-assist-will-be-less-forgiving-in-black-ops-7 , https://www.ggrecon.com/articles/warzone-mobile-aim-assist-is-stronger-if-you-use-a-controller
- Perceived speed vs camera (racing study): https://rd.springer.com/chapter/10.1007/978-3-319-55834-9_14 ; Mass Effect sprint FOV: https://pcgamer.com/games/rpg/vile-treachery-when-you-ran-on-the-citadel-in-mass-effect-it-just-changed-the-fov-to-make-it-look-like-you-were-going-faster
- Web haptics: https://w3c.github.io/vibration/reports/implementation.html , https://caniuse.com/mdn-api_navigator_vibrate , https://swmansion.com/blog/haptic-feedback-on-the-web-why-the-web-deliberately-refuses-to-be-as-tactile-as-native-apps
- iOS motion permission: https://developer.mozilla.org/en-US/docs/Web/API/DeviceOrientationEvent/requestPermission_static , https://bugs.webkit.org/show_bug.cgi?id=269706 , https://caniuse.com/mdn-api_deviceorientationevent_requestpermission_static
