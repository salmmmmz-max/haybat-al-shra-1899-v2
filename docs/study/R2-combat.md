# R2: Combat on touch. What the best mobile 3D games do, why it works, and what «هيبة الصحراء ١٨٩٩» should change

Role: combat designer for mobile action games. Study phase, read-only. I made no change to the game, ran no deploy and used no
Higgsfield write tool. Every experiment ran in my own copy, `/home/user/lw/r2_combat` (made with `tools/mkws.sh r2_combat`). Date: 2026-11-21.

**Labels used everywhere**

| label | meaning |
|---|---|
| **[M-R2]** | measured by me in my copy: command, script and numbers in §5 |
| **[M-A2]** | measured by teammate A2 (`study/A2-current-controls-combat-gameplay.md`); I did not re-measure it |
| **[C]** | read from our code (file:line or constant) |
| **[S]** | a primary or well-documented source that I read in full (official page, a source repository I cloned) |
| **[S~]** | a secondary source: a search summary of a fan wiki, guide, press article or talk listing. I could not open the page (see Limits), so the claim is only as strong as that summary |
| **[J]** | my engineering or design judgement |
| **[Model]** | arithmetic on stated assumptions, not a measurement |

**Environment caveat (binding):** no real phone was available. The experiments are deterministic game-logic runs: headless Chromium with SwiftShader, drawing off, ticks stepped by hand. They measure what the code *does* (timings, cadence, counts). They say nothing about phone frame rate, touch-to-photon latency or how the fight *feels* to a human. The owner plays on an iPhone 15 Pro Max. That is a flagship, and it does not validate mid-range phones. It does matter here for one reason: Safari caps rendering at 60 Hz by default even on ProMotion screens (§3.1).

---

## 0. Executive summary

1. **Our combat skeleton is right for a narrative touch game.** It has one strike button, one guard button and a dodge gesture. Telegraphed enemy blows, attack tokens, poise, help after defeats, input buffering and anti-mash rules complete it. The tempo sits in the same band as a fast Genshin sword user: our first blow lands 11 ticks (183 ms) after the tap [M-A2], and KQM's combo-string table times Keqing's N1 at 11 frames [S KQM]. Chained impacts land about 20 frames apart for us [C]; KQM's table puts Keqing's N1→N2 step at 22 frames [S]. (KQM's "Frames" column is cumulative string time used for DPS, not a hitbox frame, so this is a tempo comparison, not exact frame parity.) The problems are **feedback, legibility and tempo**, not the architecture.
2. **Hit-stop depends on the frame rate. Measured:** the same "3-frame" hit freezes the fighters for **25 ms at 120 Hz, 50 ms at 60 Hz and 100 ms at 30 Hz**. The counter's 4 frames give 33, 67 and 133 ms [M-R2 E1]. Slow-motion is already time-based: 250 ms at all rates [M-R2]. Sakurai treats hit-stop as a short freeze of both fighters, scaled by hit strength, with the victim vibrating [S~]. Our freeze has no victim vibration [C].
3. **There are feedback holes in exactly the moments that should feel best** [C]:
   - A normal landed blow shows no VFX on the foe (sparks appear only on counter, block and parry).
   - A blow on a *committed* attacker (half damage, "armor") shows **no reaction at all** on the foe.
   - The **counter**, our biggest reward (75 poise), lands on a foe who is already staggering, so **no new hit reaction plays**.
   - A **block** has no hit-stop.
   - A successful **i-frame evade** (`combat:evade`) and a whiff have **no listener at all**: no sound, no visual, no reward.
4. **Dodge is a defensive rung with no reward.** Infinity Blade's ladder is block (it wears out) < dodge < parry (the longest stun) [S~]. PGR (Matrix), ZZZ (Perfect Dodge + Dodge Counter), Wuthering Waves (Extreme Evasion + Dodge Counter) and Honkai (Ultimate Evasion / Time Fracture) all reward a well-timed dodge with slow time and/or a counter [S~]. Our perfect evade does nothing [C].
5. **Attack tokens: naive "2 attackers" is unfair. A relay rule is not. Measured over 45 s × 3 seeds against 3 raiders [M-R2 E2]:**
   - Shipped (1 token): **18.7 telegraphs/min** against a guard-only player, and guarding alone took **0 hits** in 45 s.
   - Two free tokens: 36.6/min, but **60 % of cross-foe impacts landed < 0.30 s apart** (minimum 0.008 s, i.e. simultaneous). The guard-only bot was defeated at 37–40 s. A human-limited "perfect parry" bot took 5 clean hits.
   - **Relay tokens** (a 2nd attacker may start only while the current attacker is *recovering*): **28/min** against a blocker, cross-foe impacts **never < 0.84 s apart**, never two foes winding up together. The perfect-parry bot sees exactly the shipped pace (22.7/min). Pressure rises for turtles and stays readable for good players.
6. **Telegraph language.** ZZZ uses a gold flash for "parry/assist possible" and red for "cannot be parried" [S~]. Wuthering Waves uses a yellow ring for parryable blows [S~]. Sekiro uses a red 危 kanji plus a sound for unblockable "perilous" attacks [S~]. Ours: every wind-up has the same red crescent and glint [C]. The leader's unblockable charge is told apart only by a crouch and a shout [C]. A two-colour code costs nothing and maps onto our verbs: amber means guard or parry, red means step aside.
7. **The parry cue is visual-only and slightly late.** The foe's whoosh plays on the first active tick, which is the moment of contact [C]. The contact itself lands 1–2 ticks after the announced time [M-A2], so the visible window is about 150 ms instead of 180 ms. A steel "shing" fired at impact − 0.18 s would turn the parry window into a sound. That matters on a phone, where the eyes are split between the foe and the thumbs [J].
8. **The duel against the leader is opaque.** He has 420 poise at help 0 and catches 70 % of open blows [C], which means roughly 17 open blows or 6 counters with no visible progress. Wuthering Waves (Vibration Strength) and ZZZ (Daze) show a break gauge on strong foes for exactly this reason [S~]. Infinity Blade turns parried chains into timed "breaks" [S~].
9. **Controls.** Every top mobile action game we studied puts dodge on a dedicated button (HI3, WuWa, Genshin, ZZZ, Grimvalor; see R1 for sources). Ours is a flick that must start on empty screen [C/M-A2]. Pascal's Wager is the warning example: reviewers said parry, dodge and stamina were too much for touch, and that commands "lock up" [S~]. Buffering, generous windows and few verbs are what make touch combat work.
10. **Hard platform limits for this web game.** iOS Safari does not support `navigator.vibrate` [S~ caniuse/MDN/W3C], so the owner's iPhone gets **no haptics**: audio and visuals must carry every hit. Safari caps `requestAnimationFrame` at 60 Hz by default [S~ WebKit bugs]. Native haptics would need an app wrapper (cross-reference to the distribution study).

**Top 5 changes, by value for effort:** (1) time-based juice plus the five missing feedback events, (2) the audio parry cue plus aligning the telegraph with contact, (3) relay attack tokens in waves 2–3, (4) a perfect-dodge reward «التنحّي» with a dedicated dodge button, (5) duel legibility with three visible break stages for the leader. Numbers, tests and effort are in §7.

---

## 1. Method

| step | what | output |
|---|---|---|
| read our code | `src/systems/combat.js` (684 lines), `juice.js` (190), `actors/raiders.js` (494), `actors/wolves.js` (607), `ui/combat-hud.js` (113), `audio/audio.js` (combat mapping), `actors/camera.js` (shake), `actors/humanoid.js` (clips, additive head look), `chapters/raid.js` (wave and duel overrides), `core/loop.js` (variable dt per rAF) | §4 anatomy tables |
| clip timings | parsed the GLB animation samplers of `dhari.glb`, `raider.glb`, `leader.glb` (python, read-only) | §4.1 |
| teammate data | A2's measured strike, parry and cadence numbers | cited [M-A2] |
| research | WebSearch (summaries plus links); `git clone` of the KQM theorycrafting library (Genshin frame data); raw GitHub of the Bevy screen-shake example (implements Eiserloh's GDC talk) | §2–§3, Sources |
| experiments | `tools/r2_cadence.cjs` in my copy: E1 hit-stop vs frame time; E2 attack cadence vs token rules × 2 bots × 3 seeds × 45 s | §5, `study/r2/cadence.json` |

**One code change, in my copy only, for E2:** two study switches in `/home/user/lw/r2_combat/game/src/systems/combat.js`. Both default to off, so with defaults the code behaves exactly as shipped (diff below). The deployed and local main trees are untouched.
```
+  tokenSpacing: 0,          // R2 STUDY: min seconds between two token grants (0 = shipped behaviour)
+  tokenAfterImpact: false,  // R2 STUDY: a 2nd token only while every current attacker is recovering
+    if (TIMING.tokenSpacing > 0 && f.attackers.length > 0 && ct - (f.lastGrant || -99) < TIMING.tokenSpacing) return;
+    if (TIMING.tokenAfterImpact && f.attackers.some(a => a.state !== 'recover')) return;
-    if (best.attack(pat)) { f.attackers.push(best); f.lastAttacker = best; }
+    if (best.attack(pat)) { f.attackers.push(best); f.lastAttacker = best; f.lastGrant = ct; }
```

---

## 2. Which games, and why

| game | why it is in the study | what we take from it | evidence quality |
|---|---|---|---|
| **Call of Duty: Mobile** (required) | the reference for *aim feel* on touch | Simple mode fires automatically when the crosshair is on a target; Advanced mode is manual with ADS; aim assist helps when aiming down sights [S~ Activision blog]. General techniques are friction/slowdown, magnetism, centering and bullet bending [S~ Insomniac GDC 2013 abstract; Halopedia]. Applies to our one matchlock beat. | official blog seen only as a snippet |
| **Genshin Impact** (required) | the genre benchmark (open world + touch melee) | normal attack = start → hitmark → recovery; dash can cancel a normal attack before it lands; only the next normal or charged attack can be buffered [S KQM]. Dash i-frames are about 3 frames of startup and ~20 frames active [S KQM, community-measured]. Hitlag freezes frames for "weight", depends on the target, and does not apply to ranged attacks [S KQM]. Keqing frame data [S KQM]. | strong (I read the KQM repo) |
| **Wuthering Waves** (required) | the clearest parry-by-attack design on mobile | parry = hitting a yellow-ringed attack; parries drain **Vibration Strength**, and a broken gauge immobilises the foe [S~]. Perfect dodge → bullet time and **Dodge Counter** [S~]. Kuro (also the PGR studio) says the combat comes from its PGR strengths [S~ Epic interview] | fan guides; numbers unreliable |
| **Diablo Immortal** (required) | ARPG skills on touch | basic attacks and skills auto-target the nearest enemy; hold or drag a skill to aim it by hand [S~ Wikipedia, TechRadar, Fextralife]. Designed touch-first [S~ TechRadar, Diablofans interview] | press + wiki |
| **Punishing: Gray Raven** (added) | perfect-dodge reward on mobile | EX Dodge triggers the **Matrix**: time slows around the player, at most once per 15 s [S~ grayravens.com glossary] | community wiki |
| **Zenless Zone Zero** (added) | the most legible telegraph colours on mobile | gold flash = Perfect Assist (parry by switching) possible; red = not parryable [S~]. Perfect Dodge slows time, and an attack after it is a Dodge Counter [S~]. Devs: they reworked the classic "dodge + bullet time" into an *offensive* move [S~ HoYoLAB Q&A]. Producer Li: the difference is "how heavy each hit feels", "easy to learn, hard to master" [S~] | guides + dev interviews (secondary) |
| **Honkai Impact 3rd** (added) | evade button + time-stop reward, mature mobile action | dedicated Evade button; a perfect evade triggers Ultimate Evasion / Time Fracture, e.g. 1.5 s with a 20 s cooldown for one Valkyrie [S~ HoYoLAB guides; R1 §] | community guides |
| **Shadow Fight 4: Arena** (added) | the simplest successful touch *duel* | tap = attack, hold = heavy, direction + attack = move variants; **block is passive** (standing or walking blocks unless you attack) [S~ PocketGamer guides] | guides |
| **Infinity Blade** (added) | one-on-one, dignified, telegraph-read-react duels on touch: the closest structural match to our duel | block (finite), dodge and parry until the foe "breaks", then a window of free strikes. Parry does not wear out and gives a longer stun [S~ IB wiki, Epic page]. Mustard: "pace is the reason scribbling wouldn't work", one-finger design [S~ TouchArcade interview, GDC 2011 post-mortem coverage] | fan wiki + interviews |
| **Grimvalor** (added) | praised touch action controls (2D) | attack, dodge and jump buttons, no stamina bar ("dodge frantically"), customizable touch layout, later a 120 Hz update [S~ PocketGamer, TouchArcade, App Store] | reviews |
| **Pascal's Wager** (added, *negative* example) | a 3D soulslike on touch | reviewers: touch commands "lock up"; parry + dodge (+ stamina) "too much for touch controls to handle" [S~ TouchArcade, Pocket Tactics] | reviews |
| principle sources (not mobile) | Sakurai/Smash (hit-stop), God of War 2018 (close-camera combat), DOOM 2016 (tokens), Kingdoms of Amalur (kung-fu circle), Sekiro (perilous kanji), Batman Arkham (counter indicator), Capcom SFV (frame data), Eiserloh GDC 2016 (camera shake) | used only for mechanisms that transfer to any engine | mixed, labelled |

Dropped: Monster Hunter Now and Arena of Valor (location or MOBA genre, different combat problem). Not dropped but lightly used: PGR and ZZZ. Their *mechanics* are well documented by communities, but I found no primary developer source on their *touch* layout. R1 reached the same conclusion for cameras.

---

## 3. Why their combat works with touch: principles with evidence

### 3.1 Hit response: hit-stop, shake, VFX and SFX timing

| mechanism | best-practice evidence | ours |
|---|---|---|
| **hit-stop** | Sakurai: hit-stop is a short freeze that emphasises impact. It is separate from hitstun. Projectiles get less, electric attacks and blade tips more, and characters *vibrate* during it (grounded: side to side) [S~ Source Gaming translation]. Smash scales hitlag with damage: a 15 % move freezes 10 frames in Smash 4 and 15 frames in Ultimate, capped at 30 [S~ SSBWiki]. Genshin: hitlag "gives the player a sense of weight", depends on the target, and ranged attacks get none [S KQM] | **3 / 4 / 3 / 2 ticks** (hit / counter / taken / parry) [C juice.js]. **Measured: 25 / 50 / 100 ms at 120 / 60 / 30 Hz for the same hit** [M-R2 E1]. No victim vibration [C]. No hit-stop on block or deflect [C] |
| **camera shake** | Eiserloh (GDC 2016): a *trauma* value 0..1 that decays linearly, shake = trauma^exponent, smooth noise (Perlin) for rotation and translation offsets [S~ GDC Vault + S Bevy example citing the talk, exponent 2.0, decay 0.5/s, noise speed 20]. Vlambeer: camera kick + shake that decays quickly [S~ talk coverage] | **translational white noise per frame** (`(rand−0.5)·a` on x, y and z), linear decay, amplitude 0.04 + 0.22·w m [C camera.js:778, juice.js]. The noise frequency equals the frame rate, so it is jittery at 120 Hz and steppy at 30 Hz [J]. No rotation |
| **VFX at contact** | the norm is a burst at the contact point on *every* landed hit, scaled by weight [J; Vlambeer's "bigger explosions / permanence" layers S~] | sparks only on block (7), deflect (10), counter (8) and parry (18) [C combat.js]. **None on a normal landed blow.** Dust on falls and dodges |
| **SFX timing** | the swing sound leads, the impact sound lands on the contact frame; layered whoosh / clash / grunt (EXCITEMENT §4 asks for this) | Dhari's whoosh plays at swing start, 177 ms before impact (good). **The foe's whoosh plays on `combat:strike`, the first active tick, i.e. at contact** [C audio.js:441, raiders.js windup→strike]. The foe's swing and the clash land on the same tick, so the swing sound cannot warn the player [J] |
| **haptics** | used where available | Android only, by design [C juice.js]. iOS Safari has **no Vibration API** [S~ caniuse, MDN, W3C report] |

**Why it matters on touch [J]:** a phone player's eyes jump between the foe and the buttons, and the screen is small. Duplicated, time-locked feedback (freeze + sound + flash at the same instant) is how these games make contact unmistakable. Our feedback is good when *Dhari is hit* (freeze, shake, red vignette, grunt, push). It is thin when *Dhari hits*.

### 3.2 Attack timing: startup, active, recovery, cancels, buffering

Frame data vocabulary: startup = until the hitbox is out, active = while it can hit, recovery = until you can act [S~ Capcom SFV column]. In enemy design, the same phases are anticipation → attack → recovery [S~ Dark Souls 3 anatomy]. Cancel windows let an animation be interrupted inside defined frame ranges [S~ God of War cancels article]. An input buffer accepts a press made slightly early [S~ WPI DGMI wiki].

**Tempo comparison (60 fps frames):**

| | first impact after the tap | between chained impacts | full 3-hit string | defensive i-frames | source |
|---|---|---|---|---|---|
| **Dhari, sword** | **11 ticks = 183 ms** | ≥ 0.335 s ≈ 20 frames (chain opens at impact + 0.15 s, then a 0.185–0.20 s startup) | impact 3 at ≈ 0.86 s, ready at ≈ 1.31 s | dodge: 0 startup, **12 frames (0.2 s)** i-frames in a 0.35 s step | [M-A2] [C TIMING.strike, .dodge] |
| **Keqing (Genshin), sword** | **11 frames** (KQM string time for N1) | N1→N2 22 frames (33 − 11), N2→N3 27 (cumulative string table) | 5-hit string 133 frames ≈ 2.2 s | dash: ≈3 frames startup + **≈20 frames** i-frames | [S KQM keqing.md; evidence/frames.md] |

[J] Our strike tempo matches a fast, well-liked mobile sword character, so it should **not** be slowed down for "weight". Weight should come from hit-stop and reactions (§3.1). Our dodge i-frames are **40 % shorter** than Genshin's dash (0.2 s vs ≈0.33 s) and the dodge has no recovery reward. That is acceptable only if the dodge gets a dedicated button and a reward (R2-03, R2-07).

**Cancels and buffering:**
- Genshin lets dash, skill, burst, jump and swap cancel a normal attack *before* it lands; only the next normal or charged attack can be buffered [S KQM].
- Ours: strike presses buffered 0.3 s, dodge 0.25 s [C]. Dodge or guard out of a strike only after **impact + 0.08 s** [C combat.js `followThrough`, strike case]. During the 0.18 s startup plus the first 0.08 s after impact (≈ 0.26 s) Dhari cannot defend.
- [J] That commitment suits a dignified swordsman and our 0.6–0.8 s telegraphs. A mis-tap grace (cancel in the first 0.08 s of the startup) would remove the one frustration of touch: an accidental tap the player cannot take back.

**Return to ready:**
- Ours: back to ready at impact + 0.5 s after a single blow (A2 measured 733 ms tap→ready including fades) [M-A2].
- Raiders stretch the *raise* of the swing over the whole telegraph, then swing at full speed (≈0.11 s from raised to impact for a slash) [C raiders.js CLIP, beginWindup]. That is textbook anticipation: slow, readable build-up, then a fast committed blow [S~ 12 principles, Cooper].

### 3.3 Defence: guard, parry, dodge, and the rewards

| game | defensive verbs on touch | timing window | reward | source |
|---|---|---|---|---|
| Infinity Blade | block (shield wears out), dodge (L/R buttons), parry (swipe against the blow) | per attack | parry does not wear out and gives a **longer stun** ("break" counted in seconds, vs hits for block/dodge) | [S~ IB wiki, Epic page] |
| Wuthering Waves | dodge button; parry = attack into a yellow-ringed blow | guides say ~0.5 s (low-quality source, unverified) | bullet time, **Dodge Counter**; parries drain Vibration Strength → immobilised | [S~] |
| Zenless Zone Zero | dodge button; Perfect Assist (switch) on a gold flash | guides say ~0.5 s (unverified) | time slows "for a second", Dodge Counter, extra Daze | [S~] |
| PGR | dodge button | "perfectly timed" (EX Dodge) | **Matrix**: time slows around you, ≤ once per 15 s, orbs become 3-pings | [S~ grayravens glossary] |
| Honkai Impact 3rd | Evade button (~1 s cooldown) | perfect evade | Ultimate Evasion / Time Fracture (e.g. 1.5 s, 20 s cooldown) | [S~; R1] |
| Shadow Fight 4 | **passive block** (don't attack = block) | — | — | [S~] |
| Genshin | dash (stamina) | ≈20 i-frames | none beyond safety | [S KQM] |
| **ours** | hold «صدّ» = block (−8 poise); guard pressed ≤ 0.18 s before contact = **parry**; flick = dodge | parry nominal 0.18 s, **≈150 ms vs the visible cue** [M-A2]; dodge i-frames 0.2 s | parry: slow-mo 0.3× for 0.25 s, foe staggers 0.6 s, counter window 0.6 s, counter = 3× damage [C]. **Dodge/evade: none** [C] | |

[J] Two lessons transfer cleanly:
1. **A risk ladder.** Safe and cheap (block) < timed and positional (dodge) < timed and precise (parry), with rewards rising up the ladder. We have the bottom and top rungs; the middle rung gives nothing.
2. **Time-slow is the mobile genre's universal "you read it" reward**, because it buys the touch player the reaction time a pad player does not need. We already use it for the parry, so extending a smaller version to the perfect dodge is coherent.

**How the parry window interacts with human timing on touch [Model]:** assume the player's press error, relative to the true window centre, is normally distributed with σ (human timing plus touch-pipeline jitter). Then:

| window | σ = 40 ms | σ = 60 ms | σ = 80 ms |
|---|---|---|---|
| 0.15 s (our effective vs cue) | 94 % | 79 % | 65 % |
| 0.18 s (our nominal) | 98 % | 87 % | 74 % |
| 0.20 s | 99 % | 90 % | 79 % |
| 0.24 s | 100 % | 95 % | 87 % |

The σ values are assumptions, not measurements. Simple visual reaction time averages ≈ 213–231 ms in a 1 469-person sample [S~ Woods et al. 2015]. Commodity touch pipelines added ~50–120 ms in older measurements [S~ Agawi TouchMarks via press]. With a 0.6 s telegraph there is time to react. The *window width* decides consistency, and fixing the cue offset alone recovers about 8 points at σ = 60 ms.

### 3.4 Enemy behaviour: tokens, telegraphs, poise

- **Tokens.**
  - DOOM 2016: a shared pool of attack permissions; an enemy must take a token to attack and returns it afterwards [S~ secondary write-ups of id's GDC talks].
  - Kingdoms of Amalur's "kung-fu circle": each creature has a grid weight, and attackers' total weight must stay below the target's capacity [S~ T&F chapter page, Packt].
  - Purpose: designed, spiky damage instead of random pile-ons [S~].
  - Ours: a token system plus an engagement ring: `maxAttackers 1`, `maxEngaged 3`, the others hang back at 11 m, the next attacker prefers foes in view, never the same foe twice when others can attack [C combat.js director]. Good. It is *flat* by wave 3 (A2 finding; E2 below).
- **Telegraph language.**
  - ZZZ: gold = parry/assist possible, red = cannot be parried [S~].
  - WuWa: a yellow ring precedes every parryable blow [S~].
  - Sekiro: red 危 + sound = unblockable perilous attack, read together with the pose (thrust vs sweep). Players criticised the kanji for hiding the pose [S~].
  - God of War 2018: off-screen threat indicators moved from screen-edge flashes to directional arrows; enemies keep their last quadrant when off screen [S~ secondary summary of the GDC 2019 talk].
  - Batman Arkham: a counter symbol over the attacker's head [S~].
  - **Ours:** blade glint + red ground crescent filling to impact + grunt for every wind-up; the feinter's "hitch" dims the glint; the edge glint for off-screen attackers (the God of War idea) [C]. The leader's **unblockable charge** shows a crouch, a shout and a crescent like any other blow [C raiders.js beginWindup] → R2-06.
- **Poise / stagger / knockback.**
  - Genshin: hidden poise; at 0 the unit becomes vulnerable and the next hit staggers by force level [S KQM poise.md].
  - WuWa Vibration Strength and ZZZ Daze are *visible* break gauges on strong foes [S~].
  - Ours: foe poise (100 / 130 / 160 / 420) with "armor" while committed (half damage, no flinch), stagger 0.35 s on a free hit with a half-step pushback, no re-stagger inside a stagger (no stun-lock), a guard chance after repeated hits [C raiders.js hurt/stagger]. Sound design. Its weak point is invisibility (R2-09).

### 3.5 Spacing, lock-on, auto-target, magnetism, aim assist

- Diablo Immortal: auto-target nearest; hold or drag to aim manually [S~].
- WuWa added a lock-on priority setting (movement direction / camera direction / distance) [R1, S~].
- Arkham: automatic target switching after a takedown keeps the flow [S~].
- Ours [C]:
  - lock = the token holder, else the nearest foe;
  - blade target = the lock if within reach + 0.35 m and inside a 70° cone, else the nearest in the cone;
  - lunge 0.35 m during the startup when the target is > 1.45 m away;
  - fight movement is lock-relative (up = toward him, sideways = circle).
- [J] Fine for a story game. Two gaps:
  - **no directional choice**: the player cannot pick a foe with the stick at the tap;
  - **small magnetism**: a tap with the foe at 2.8–3.4 m swings at air *silently* (`playerBlow` returns when there is no target; no whiff feedback).
- Rifle: the view eases to within 7° of the target, a 4° tolerance and hold-to-steady 1.2 s [C]. That is already the melee-free equivalent of CoD-style ADS assist plus friction. One warning-shot beat does not justify more.

### 3.6 Hit detection approaches

- Engine-agnostic practice: per-frame overlap volumes can "tunnel" through targets on fast swings. The fix is a swept volume or trace from the previous to the current blade position, which also yields a contact point for VFX and knockback direction [S~ Unity/Unreal developer guides].
- **Ours:** analytic reach + arc tests: Dhari's single impact tick (reach ≈ 2.35 m + 0.35, cone 70°); the foe's 0.12 s active window (slash 2.4 m / 80°, thrust 3.0 m / 36°, charge 1.0 m) [C].
- [J] **Keep it.** For a phone game with ≤ 3 foes it is deterministic, cheap, testable and matches the telegraph crescent. Two small gains are available:
  1. derive the VFX contact point from the blade tip (already exposed as `F.tip()`) instead of only on clashes;
  2. check the geometry against the crescent. At strike distance 1.9 m, a pure sideways 1.5 m dodge lands at ≈ 2.42 m and 38° off the blade, right at the edge of the 2.4 m / 40° half-arc [C arithmetic]. Sidestep is safe only marginally outside the i-frames, so the crescent's ±38° half-width should match the arc.

### 3.7 Enemy hit reactions and state transitions

- Ours [C]: one `hit` clip for every hit reaction (stagger plays it from 0.05 s at 1.0–1.5×), no direction, no additive layer. Armored hits get no reaction. Counter hits on a staggering foe get no fresh reaction.
- Clean state machine: idle → approach → circle → (feint) → windup → strike → (chain) → recover; guard; stagger; down → yielded; flee [C].
- three.js r170 supports additive clips (`AnimationUtils.makeClipAdditive`, `AdditiveAnimationBlendMode`) [S local `node_modules/three/src/animation/AnimationUtils.js:214`].
- `humanoid.js` already applies a procedural *additive* head look after the mixer [C humanoid.js:549], so a procedural spine flinch fits the same place with no new assets [J].

### 3.8 Keeping controls simple

| game | combat buttons on touch | notes |
|---|---|---|
| Genshin | attack, skill, burst, dash, jump (+ party switch) | [J from common layouts; KQM lists these cancels S] |
| ZZZ / PGR / WuWa / HI3 | attack, dodge/evade, 1–3 skills, ultimate, switch | [S~] |
| Diablo Immortal | primary + 4 skills + ultimate (+ potion) | auto-target [S~] |
| Shadow Fight 4 | attack (tap/hold), stick, special; block passive | [S~] |
| Infinity Blade | swipe = attack/parry, 2 dodge buttons, block button | [S~] |
| **ours** | «اضرب» (tap, chains 3), «صدّ» (hold = guard, timed = parry), flick = dodge | [C] |

[J] We sit at the minimum, which is right for a ~25-minute narrative where combat is ≈ 4 of 25 minutes [M-A2]. The one missing piece is a **dodge button**. Adding skills, switching, combo strings or a stamina bar would fight the identity and the touch lesson of Pascal's Wager.

### 3.9 Synthesis: why combat in these games works *with touch* [J, from the evidence above]

1. **Few verbs, one per big button**, and defence on one button with generous windows (≈ 0.33 s Genshin dash i-frames).
2. **Thumbs never aim.** Auto-target or soft-lock, with an optional manual override (Diablo Immortal hold-to-aim, WuWa lock priority, CoD Simple mode).
3. **A colour-coded, audio-doubled telegraph language** readable at phone size (ZZZ gold/red, WuWa yellow ring, Sekiro red kanji + sound).
4. **Generous buffering and cancels**, so commands never "lock up" (the Pascal's Wager failure).
5. **Pace that beats mashing** (Infinity Blade); ours does this with the wolves' WHIFF lock and the leader's catches [C].
6. **Time-slow rewards** that give touch players reaction time (PGR, ZZZ, WuWa, HI3, our parry).
7. **Layered feedback locked to the contact frame** (hit-stop scaled by strength, shake, VFX, SFX, haptics where possible).
8. **Coordinated enemies** (tokens or circles) so threats arrive one readable beat at a time.

---

## 4. Anatomy of our combat (what exists today)

### 4.1 Clips and frames [C GLB samplers + combat.js TIMING]

| actor / move | clip length | used segment | startup → impact | after impact | notes |
|---|---|---|---|---|---|
| Dhari slash | 1.533 s | 0.30 → 0.53 at 1.3× | 0.177 s | chain from +0.15 s, ready at +0.5 s (fade 0.25) | measured impact 11 ticks [M-A2] |
| Dhari slash2 | 3.20 s | 0.56 → 0.80 at 1.3× | 0.185 s | as above | |
| Dhari thrust (3rd) | 3.033 s | 0.62 → 0.86 at 1.2× | 0.20 s | ready at +0.45 s | |
| Dhari dodge | 1.433 s | from 0.12 at 2.4× | — | 0.35 s, i-frames 0–0.2 s, 1.5 m, cooldown 0.15 s | measured 1.57 m [M-A2] |
| raider slash | 1.533 s | raise 0.10 → 0.42 stretched over the telegraph, swing 0.42 → 0.53 at 1× | telegraph 0.6–0.8 s (leader 0.45–0.6) | active 0.12 s, recover 0.7 s (+50 % damage taken) | |
| raider slash2 (double) | 2.233 s | 1.03 → 1.18 | 0.35 s impact-to-impact | | |
| leader thrust | 3.033 s | 0.18 → 0.62 → 0.86 | as telegraph | reach 3.0 m / 36° | |
| leader charge | — | crouch 0.8 s + run 6 m/s | ≥ 0.8 s + run | unblockable, knockdown | |

### 4.2 Feedback matrix (what the player gets per event) [C combat.js, juice.js, audio.js, combat-hud.js]

| event | hit-stop | shake (w → amplitude m / s) | VFX | SFX | screen | victim animation | haptic (Android) |
|---|---|---|---|---|---|---|---|
| Dhari lands a normal blow | 3 ticks | 0.3 → 0.106 / 0.20 | **none** | thump 0.6 + noise burst + foe grunt | — | `hit` clip, stagger 0.35 s, ≈0.22 m pushback; **none if the foe is committed (armor)** | 15 ms |
| Dhari lands a counter (after parry) | 4 ticks | 0.6 → 0.172 / 0.29 | sparks 8 | thump 1.0 + clash 0.5 + grunt | — | **no new reaction** (foe already in its 0.6 s stagger; `hurt` returns 'flinch' without re-stagger) unless it downs him | 30 ms |
| Dhari's blow deflected (foe guarding / catch) | **none** | 0.25 | sparks 10 | scrape + clash | — | Dhari recoil 0.38 s | 12 ms |
| foe blow blocked | **none** | 0.2 → 0.084 / 0.18 | sparks 7 | scrape + clash | ivory edge flash 220 ms | Dhari pushed 1.2 m/s | 14 ms |
| parry | 2 ticks + slow-mo 0.3× × 0.25 s | 0.35 | sparks 18 | clash + 1800 Hz tone | gold edge flash 360 ms | foe `hit` clip, stagger 0.6 s; Dhari `parry` | 12-30-12 |
| Dhari hit | 3 ticks | 0.55 → 0.161 / 0.27 | — | thump + grunt | red vignette 420 ms | `hit` clip, push 2.2 m/s | 40 ms |
| Dhari knocked down | — | 0.8 | dust | thump + grunt + bodyfall | red 900 ms | `down` 1.6 s + get-up 0.7 s | — |
| **perfect evade (i-frames)** | — | — | — | **nothing** (`combat:evade` has no listener) | — | — | — |
| **Dhari whiffs (no target)** | — | — | — | only the swing whoosh | — | — | — |
| **foe whiffs** | — | — | — | **nothing** (`combat:whiff` no listener) | — | — | — |

Observations [J]:
- Feedback is **inverted relative to what the player controls.** The richest package is on *being hit*; the counter, the moment of mastery, has no victim reaction.
- The no-gore identity is respected everywhere: dust, sparks and cloth, no blood. Keep it.

### 4.3 What A2 already measured (not repeated) [M-A2]
- Strike: impact 183 ms after the tap. Single blow back to ready 733 ms.
- Parry boundary 9–11 ticks before contact; contact lands 1–2 ticks after the announced time.
- Dodge 1.57 m in 0.35 s.
- 3 raiders, guard only: telegraph every ~3.1 s, 0 hits in 20 s.
- Duel tuned so that "a masher loses at help 0 15/20" [D STATE].

---

## 5. Experiments I ran [M-R2]

Command (in my copy, after `node tools/build.mjs --dev --harness --tag r2`):
`SECS=45 SEEDS=1,2,3 node tools/r2_cadence.cjs /tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/r2/cadence.json`
Harness `?m=combat&foes=3&loop=0&test=1&q=low&seed=N` with 3 raiders (basic, basic, feinter), help 0. `juice.enabled = true` (hit-stop and slow-mo on). dt = 1/60, drawing off. Raw per-run lines: `study/r2/cadence.log`.

### E1: hit-stop and slow-mo vs frame time (juice.js as shipped)

| call | 120 Hz | 60 Hz | 30 Hz |
|---|---|---|---|
| `hitStop(3)` (hit / taken) frozen | **25.0 ms** | **50.0 ms** | **100.0 ms** |
| `hitStop(4)` (counter) frozen | 33.3 ms | 66.7 ms | 133.3 ms |
| `slowmo(0.3, 0.25)` (parry) slowed | 250 ms | 250 ms | 233 ms (tick quantisation) |

The loop passes the real rAF frame time (clamped 1/240..1/20 s) [C loop.js], so on a phone the tick rate equals the browser's frame rate:
- 60 Hz in iOS Safari by default, even on the owner's ProMotion iPhone [S~ WebKit bugs 272165/272226];
- the display rate on many Android browsers [J, not verified here];
- 30 Hz or less when a mid-range phone is struggling.

The weight of every hit therefore changes ×4 across devices.

### E2: attack cadence vs token rule (3 raiders, 45 s, seeds 1–3)

Bots (models, not humans):
- **guard**: holds «صدّ» all the time.
- **parry**: presses guard 0.10 s before each *announced* impact. It is human-limited: it cannot press again within 0.30 s of its previous press.

Cross-foe impact gap = the time between two consecutive blade contacts from *different* foes (the readability risk).

| config | bot | telegraphs / min (mean of 3) | min gap between telegraph starts | cross-foe impact gaps < 0.30 s | < 0.50 s | min cross-foe gap | max foes winding up / striking at once | outcome (3 seeds) |
|---|---|---|---|---|---|---|---|---|
| **A: 1 token (shipped)** | guard | **18.7** | 2.03 s | 0 / 39 | 0 | 1.71 s | 1 | no defeat; 0 hits; 1 knockdown in 2 seeds (at 23 s and 36 s); 15–21 blocks |
| A | parry | 22.7 | 1.76 s | 0 / 32 | 0 | 1.74 s | 1 | 51 parries, 0 hits, poise stays 100 |
| **B: 2 free tokens** | guard | 36.6 | **0.00 s** | **37 / 62 (60 %)** | 45 | **0.008 s** | 2 | **defeat at 36.6–39.6 s in all 3 seeds** |
| B | parry | 41.8 | 0.016 s | 38 / 77 | 46 | 0.012 s | 2 | 79 parries, 12 blocks, **5 hits**, min poise 40 |
| C: 2 tokens, ≥ 0.9 s between grants | guard | 33.2 | 0.034 s | 11 / 65 (17 %) | 16 | 0.006 s | 2 | defeat in 2 of 3 seeds |
| C | parry | 34.2 | 0.034 s | 9 / 68 | 13 | 0.024 s | 2 | 73 parries, 2 blocks, 3 hits |
| **D: relay tokens** (2nd token only while every attacker recovers) | guard | **28.0** | 0.95 s | **0 / 60** | **0** | **0.84 s** | **1** | 2–3 knockdowns per run (first at 20–22 s), defeat at ≈ 46 s in seed 1 |
| D | parry | 22.7 | 1.76 s | 0 / 32 | 0 | 1.74 s | 1 | identical to A (a parried foe is released, never "recovering", so the relay never opens) |

What the numbers say:
- **[M]** The shipped single token is perfectly readable. A guard-only player takes **no clean hit in 45 s**: turtling is safe, and only slow poise drain punishes it.
- **[M]** Simply allowing two attackers produces simultaneous blows (60 % of cross-foe impacts within 0.3 s), which no touch player can parry (no thumb re-presses within ~0.3 s). It is not a fix.
- **[M]** Spacing the *grants* (C) is not enough: approach time varies, so impacts still collide 17 % of the time.
- **[M]** Relay tokens (D) raise pressure on blockers by +50 % (18.7 → 28 per minute), keep every cross-foe impact ≥ 0.84 s apart, and leave parrying players at the shipped pace.
- **[J]** D's second telegraph starts while the first attacker is in its 0.7 s recovery, when he takes +50 % damage. Each relay therefore poses a *decision*: punish the open man, or ready the guard for the next. That is the decision A2 found missing in waves 2–3.

Limits of E2: the bots never strike back, so foes never fall. Humans hesitate, move and attack; tempo with real players must be playtested. The parry bot uses *announced* impact times (it knows the timing perfectly) and only models re-press speed.

---

## 6. Gap analysis: ours vs best practice

| topic | best practice (source) | ours | gap | severity [J] |
|---|---|---|---|---|
| hit-stop | short freeze of both fighters, scaled by strength, victim vibrates (Sakurai S~; Smash S~; Genshin S) | 3/4/3/2 frames, 25–100 ms by device [M-R2], no vibration, none on block | frame-rate dependence; no victim shake; block weightless | high (cheap to fix) |
| contact VFX | burst on every landed hit (J; Vlambeer S~) | only on clashes | normal hits look like misses | high |
| victim reactions | visible reaction on every landed hit, biggest on the strongest blow (J; ZZZ "heavy hit feel" S~) | none on armored hits; none on counters | the strongest blow shows the least | high |
| parry cue | colour + sound cues (ZZZ, WuWa, Sekiro S~) | visual only; foe whoosh at contact; cue 1–2 ticks early [M-A2] | no audio window; ~150 ms effective | medium-high |
| perfect dodge | time-slow and/or counter (PGR, ZZZ, WuWa, HI3 S~) | none; evade has no feedback at all | missing middle rung | medium-high |
| dodge input | dedicated button (HI3, WuWa, Genshin, ZZZ, Grimvalor; R1) | flick that must start on empty screen | thumb conflict with «صدّ» | medium |
| tokens / pressure | token pools / circles (DOOM, Amalur S~) | 1 token, ~3 s per telegraph | flat by wave 3 [M-A2][M-R2] | medium |
| boss legibility | visible break gauges (WuWa, ZZZ S~); timed breaks (IB S~) | leader 420 poise, 70 % catch, no feedback | ~17 open blows with no progress shown | medium |
| unblockable signal | distinct colour/symbol (ZZZ red, Sekiro 危 S~) | same crescent as any blow | charge reads like a normal blow until it runs | medium |
| camera shake | trauma², smooth noise, rotational (Eiserloh S~/S Bevy) | per-frame white noise, translational | jittery, frame-rate dependent | low-medium |
| target choice | directional/priority selection (WuWa lock priority S~; Diablo hold-to-aim S~) | attacker/nearest only; 0.35 m lunge; silent whiffs | no player choice; air swings | low-medium |
| haptics | native where available | Android web only; iOS Safari impossible [S] | owner's iPhone gets none | platform limit |
| eye in combat | EXCITEMENT §4 spec: holding the eye shows the glint 0.2 s sooner | eye disabled in fights [C combat.js start: `firasa.setAllowed(false)`]; help adds +0.2 s silently | spec item not implemented; help invisible | low (identity opportunity) |

---

## 7. Recommendations (ranked, with numbers; each keeps the 1899 Bedouin identity: sword, matchlock, staff, no gore, dignified duels)

Class: `apply_directly` = clear and safe; `needs_adaptation` = right idea, our numbers need tuning; `needs_experiment` = decide with a measured A/B or playtest; `not_suitable` = do not do (or not now).

| id | what (concrete) | class | impact | effort | why (evidence) | how we measure success |
|---|---|---|---|---|---|---|
| **R2-01** | **Time-based juice.** `hitStop(ms)` counted on unscaled sim time: normal hit **60 ms**, counter **110 ms**, taken **80 ms**, block **35 ms** (new), deflect **35 ms** (new), parry **70 ms** freeze then the existing slow-mo 0.3× × 0.25 s. (close to A2's R4: 60/80/50/40 ms; the counter gets more because it is the reward). Add **victim hit-shake** during the freeze: mesh offset ±1.5 cm sideways at ~30 Hz, foe only | apply_directly | high | S | E1: 25–100 ms for the same hit [M-R2]; Sakurai scales by strength and shakes the victim [S~]; Smash's 15 % move = 10–15 frames [S~] | rerun E1: combat-clock time lost per freeze = target ±2 ms at 30/60/120 Hz (consume the freeze from dt, partial scale on the last tick); the existing accept_combat checks stay green |
| **R2-02** | **Close the five feedback holes.** (a) normal hit: 8–10 grains of the existing dust pool at the blade tip (cloth/sand puff, ivory tint) + **70 ms emissive flash** on the foe (MeshLambert `emissive`, clone the material once like `setTint` does). (b) armored hit: procedural **additive spine flinch** 6–8° away from the blow, critically damped, settles in ≈ 0.25 s, no state change. (c) counter: fresh heavy reaction: restart `hit` from a heavier frame, push 0.6 m, extend the stagger by 0.3 s (the counter window is consumed, so no stun-lock). (d) block: the 35 ms hit-stop of R2-01. (e) `combat:evade`: a sand-hiss + white-gold edge flash; `combat:whiff` (foe) and Dhari's air swing: a dull whoosh + small dust | apply_directly | high | S–M | §4.2 matrix [C]; three.js additive support [S]; no new draw calls (pooled Points), no new shader variant (Lambert already has emissive) [C/J] | a contact-sheet check: every event in §4.2 has ≥ 2 feedback channels; no new draw calls in the fight scene (renderer.info); playtest question "did you feel your blow land?" ≥ 4/5 |
| **R2-03** | **Perfect dodge «التنحّي»** (the middle rung). Trigger: a foe blow resolves while Dhari is inside i-frames (`combat:evade`). Reward: slow-mo **0.4× for 0.3 s**, a **0.5 s counter window**, counter = **2× damage (50 poise)** (parry stays 3×), the sand-hiss of R2-02e; at most once per 2 s. Keep i-frames 0.2 s, but start them at **0.03 s** (one or two ticks of grace) | needs_adaptation | medium-high | M | PGR/ZZZ/WuWa/HI3 all reward the timed dodge with slow time and/or a counter [S~]; our evade gives nothing [C]; Infinity Blade's ladder [S~] | scripted bot dodging 0.05–0.15 s before contact triggers 100 %; human playtest: ≥ 30 % of first-time players trigger it by wave 3; parry still the most used defence in the duel |
| **R2-04** | **Relay attack tokens** in raid waves 2–3 and the ch3 wolves (if wave pressure is wanted): `maxAttackers 2` with **tokenAfterImpact** (a 2nd attacker may start only while every current attacker recovers). Keep 1 token in the tutorial wave, at help ≥ 1, and in the duel | needs_experiment | high | S | E2: blockers 18.7 → 28 telegraphs/min, cross-foe impacts ≥ 0.84 s apart, 0 below 0.5 s; naive 2 tokens: 60 % < 0.3 s and defeat in ~38 s [M-R2] | rerun E2 in the real raid waves; human playtest: win rate per wave ≥ 70 % at help 0, "felt overwhelmed" ≤ 1/5, "felt like waiting" ≤ 1/5 |
| **R2-05** | **An audio parry window + honest cue.** Fire a steel "shing" (new short cue or a high-pitched `sfx_clash` at 0.35 volume) at **impact − 0.18 s**, i.e. the start of the parry window, and move the foe whoosh to impact − 0.10 s. Align the crescent fill and `in` with the real contact tick (A2 R5). Then test the window at **0.20 s** | needs_experiment | medium-high | S | the cue is 1–2 ticks early [M-A2]; window model: 0.15 → 0.20 s = +11 points at σ 60 ms [Model]; colour + sound cues are the genre norm [S~] | parry sweep: boundary within ±1 tick of the crescent's end; playtest: parry success on first fight ≥ 50 %, duel ≥ 60 % |
| **R2-06** | **Two-colour telegraph language.** Amber glint + amber crescent = guard/parry (all normal blows). **Red flare + red crescent + a distinct war cry** = cannot be guarded, step aside (the leader's charge; any future grab). Keep the feinter's dimmed glint | apply_directly | medium | S | ZZZ gold/red [S~]; Sekiro red 危 + sound [S~]; ours: the charge looks like any blow [C] | first-time players dodge the charge on the 1st or 2nd sight ≥ 70 % (today: knockdown if not dodged) |
| **R2-07** | **Dedicated dodge button «تنحَّ»** in fights: 56 px, above-left of «صدّ», direction from the stick (none = backwards); keep the flick as an alternative; a swipe that starts on «صدّ» and leaves it fast also dodges (A2 R7) | needs_adaptation | medium | S | every studied action game has one (R1 §; HI3, WuWa, Genshin, ZZZ, Grimvalor [S~]); flick conflicts with the guard thumb [M-A2] | scripted touch: guard-held → dodge started < 150 ms; layout check: ≥ 44 px, ≥ 8 px gaps (K-12) |
| **R2-08** | **Directional target pick + soft magnetism.** At the tap: if the stick is pushed > 0.4, choose the foe nearest the stick direction within ±60° (else the lock). Lunge up to **0.9 m** (from 0.35) when the target is 2.4–3.4 m away. A swing with no target in 3.4 m plays the whiff of R2-02e | needs_experiment | low-medium | S | Diablo Immortal / WuWa targeting overrides [S~]; Arkham target switching [S~]; silent air swings [C] | air-swing rate in a playtest ≤ 10 % of taps; no "jumped to the wrong foe" complaints |
| **R2-09** | **Make the duel legible.** The leader breaks in **3 stages** (at 66 % and 33 % poise): a guaranteed **1.2 s "broken" state** (kneel-stumble, the litham slips, a breath) = a free counter window. Optionally a thin gold arc under him, no numbers. Retune his poise to keep the duel length (today ≈ 17 open blows) | needs_experiment | medium | M | WuWa Vibration / ZZZ Daze visible break gauges [S~]; Infinity Blade timed breaks [S~]; 420 poise with 70 % catch and no feedback [C] | duel length for a human 60–120 s at help 0; "I could see I was winning" ≥ 4/5; masher still loses (STATE criterion) |
| **R2-10** | **Cancel grace.** Allow dodge/guard from **impact + 0.0 s** (not + 0.08) and during the **first 0.08 s of a strike** (mis-tap grace); keep the commitment in between | needs_experiment | low-medium | S | Genshin dash-cancels before the hitmark [S KQM]; Pascal's Wager "commands lock up" [S~]; ours ≈ 0.26 s undefendable after a tap [C] | scripted: a dodge pressed 0.05 s after a tap starts within 1 tick; parry/duel balance unchanged in the fencer/masher bots |
| **R2-11** | **Camera shake rewrite.** Trauma 0..1 (hit 0.25, counter 0.45, taken 0.5, charge 0.9), shake = trauma², decay 1.6/s, smooth noise ~18 Hz (sum of 3 sines or 1D Perlin), mainly **rotational** (yaw/pitch ≤ 0.6°, roll ≤ 0.4°) + ≤ 2 cm translation; independent of frame rate; respect a "reduce shake" setting (A2 R8) | apply_directly | low-medium | S | Eiserloh's model [S~ talk + S Bevy example]; ours is per-frame white noise [C] | the shake spectrum is identical at 30/60/120 Hz in a dt-sweep test; no shake when the setting is off |
| **R2-12** | **Make help diegetic through the eye.** At help ≥ 1, show the foe's glint **0.2 s earlier** (EXCITEMENT §4 spec) with a faint الفراسة tint, instead of a silent telegraph +0.2 s. The eye button stays off in fights (it shares the spot with «صدّ» [M-A2]) | needs_adaptation | low | S | spec vs code [C]; hidden help is invisible to players [M-A2] | after a defeat, players notice "he reads them better" in a playtest |
| **R2-13** | **Haptics on iOS: do not attempt in the web build.** Keep audio/visual parity (R2-01/02). If the game is later wrapped (Capacitor or similar, see the distribution study), map the same 5 patterns to native haptics | not_suitable (now) | low | S (after a wrapper) | Safari has no Vibration API [S~ caniuse, MDN, W3C]; unofficial iOS 18 tricks are undocumented [S~] | n/a now |
| **R2-14** | **Rifle feel (low priority):** friction (look sensitivity ×0.5 within 3° of the target) and the reticle ring turns gold when within tolerance | needs_adaptation | low | S | aim-assist friction/centering [S~ Insomniac abstract, Halopedia]; CoD Mobile ADS assist [S~] | first-shot success in a playtest 60–80 % (it is a warning shot; it should feel earned, not automatic) |

**Order of work [J]:** R2-01 + R2-02 (one feel pass, ~1–2 days), then R2-05 + R2-06 (cues), then R2-04 (one-line rule plus a playtest), then R2-03 + R2-07 together (the dodge rung needs the button), then R2-09 (the duel). R2-08, R2-10, R2-11, R2-12 and R2-14 are polish.

**Sanity on budgets [J]:** all of the above reuses the pooled Points (64 sparks / 96 dust), existing Lambert materials and existing clips. Expected cost: zero new draw calls, zero new skinned meshes, a few bone rotations per hit and a few KB of JS. The boot JS budget (≈ 333 of 350 KB gzip) has room for that, but the steel cue is a new audio file (~10–20 KB MP3) that belongs in the lazy combat chunk, not boot.

---

## 8. What NOT to copy (and why) [J]

- **Character switching, elemental reactions, gacha-driven skill kits** (Genshin/ZZZ/WuWa/PGR): built for long-term monetised retention, not a 25-minute authored story.
- **Long combo strings and animation-cancel tech** (Keqing's 5-hit string, dash-cancel optimisation): depth for hundreds of hours; for us it is noise. Keep the 3-blow chain.
- **Stamina bars on defence** (Pascal's Wager): one more meter to watch on a small screen, criticised on touch [S~].
- **Auto-attack / auto-fire for melee** (CoD Simple mode is right for a shooter, wrong for a duel of reading and timing).
- **Damage numbers, health bars over every head, blood**: break the dignified tone. Use poise stages, body language and sound instead (R2-09).
- **Two free attack tokens**: measured to create simultaneous blows (E2 B).

---

## 9. Limits

- **No real phone.** E1/E2 are logic measurements in headless Chromium (SwiftShader, drawing off). They do not measure frame rate, touch latency or feel. Human tempo and difficulty need playtests.
- **WebFetch could not reach any page** in this session (DNS refused for gdconf.com, coconote.app, gamedeveloper.com and en.wikipedia.org; the study notes said it worked earlier). Every [S~] claim therefore rests on search-result summaries of the linked pages, not on reading them in full. Network settings would need to allow those hosts to verify.
- I read two sources in full: the KQM theorycrafting library (cloned from GitHub; last commit 2022-10-23, so Genshin figures are pre-2023 community measurements) and the Bevy screen-shake example.
- Several mobile numbers are low-quality or unverified: WuWa/ZZZ parry windows "~0.5 s", PGR's 15 s Matrix cooldown (single source), HI3 cooldowns (per Valkyrie). I used them only as directional evidence, never as targets.
- No primary developer source was found on the *touch* layouts of PGR, ZZZ or WuWa (R1 found the same). God of War, DOOM and Amalur details are secondary summaries of GDC talks.
- The parry-success table is a model with assumed σ, not data.
- E2 bots never attack, so foes never fall. The parry bot knows announced impact times exactly. The relay rule was tested only in the harness arena, not in `raid.js` with its per-wave overrides.
- The two study switches live only in my copy (`/home/user/lw/r2_combat`); the shipped code is unchanged.

---

## Sources

**Project (local; identical to the deployed source per ENV-FACTS)**
- Code: `game/src/systems/combat.js`, `game/src/systems/juice.js`, `game/src/actors/raiders.js`, `game/src/actors/wolves.js`, `game/src/ui/combat-hud.js`, `game/src/audio/audio.js` (lines 15–19, 433–460), `game/src/actors/camera.js` (shake 495, 778), `game/src/actors/humanoid.js` (setTint 483, additive look 549), `game/src/core/loop.js`, `game/src/chapters/raid.js` (WAVES/DUEL 28–39), `app/public/assets/models/{dhari,raider,leader}.glb` (clip lengths)
- Docs: `docs/EXCITEMENT.md` §4, `docs/STATE.md` (duel tuning), `study/A2-current-controls-combat-gameplay.md`, `study/R1-movement-controls-camera.md`
- My measurement: `/home/user/lw/r2_combat/game/tools/r2_cadence.cjs`; results `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/r2/cadence.json`, `.../r2/cadence.log`
- three.js r170 additive animation: local `node_modules/three/src/animation/AnimationUtils.js:214` (`makeClipAdditive`); docs [three.js AnimationUtils](https://threejs.org/docs/#api/en/animation/AnimationUtils)

**Hit-stop, shake, juice**
- [Sakurai, "Thoughts on Hitstop", Famitsu column vol. 490 (Source Gaming translation)](https://sourcegaming.info/2015/11/11/thoughts-on-hitstop-sakurais-famitsu-column-vol-490-1/)
- [Sakurai's YouTube channel launch with the hit-stop episode (AUTOMATON)](https://automaton-media.com/en/news/20220824-15208/) · [GamesRadar on the series](https://gamesradar.com/smash-bros-masahiro-sakurai-has-started-a-fascinating-youtube-game-design-series) · [Nintendo Wire: fine-tuning hit-stop episode](https://nintendowire.com/news/2022/12/12/this-week-in-sakurai-12-5-12-11-fine-tuning-hit-stop-and-cheating-the-system/)
- [SmashWiki: Hitlag](https://ssbwiki.com/Hitlag) · [SmashWiki sandbox: Ultimate formula (provisional)](https://ssbwiki.com/User:CanvasK/Sandbox)
- [Eiserloh, "Math for Game Programmers: Juicing Your Cameras With Math", GDC 2016 (GDC Vault)](https://gdcvault.com/play/1023146/Math-for-Game-Programmers-Juicing) · [Bevy example implementing the talk (trauma, exponent 2, Perlin)](https://github.com/bevyengine/bevy/blob/main/examples/camera/2d_screen_shake.rs)
- [Vlambeer "Art of Screenshake" coverage (Game Developer)](https://gamedeveloper.com/design/vlambeer-co-founder-shares-advice-on-building-better-action-games) · [infovore: Making game "feel"](https://infovore.org/?p=5275)

**Frame data, cancels, buffering, animation**
- [KQM Theorycrafting Library (GitHub: Artesians/TCL)](https://github.com/Artesians/TCL) (files `combat-mechanics/frames.md`, `evidence/combat-mechanics/frames.md` [i-frames], `characters/electro/keqing.md`, `combat-mechanics/poise.md`) · [KQM library: Frames](https://library.keqingmains.com/combat-mechanics/frames)
- [Capcom Fighters Network column: frame data basics (SFV)](https://game.capcom.com/cfn/sfv/column/131432)
- [Anatomy of an Enemy Attack in Dark Souls 3 (Game Developer)](https://www.gamedeveloper.com/game-platforms/anatomy-of-an-enemy-attack-in-dark-souls-3) · [Combat Canceled: God of War & action game design (Game Developer)](https://www.gamedeveloper.com/game-platforms/combat-canceled-i-god-of-war-i-action-game-design) · [Frame data patterns designers should know (critpoints)](https://critpoints.net/2023/02/20/frame-data-patterns-that-game-designers-should-know)
- [J. Cooper, The 12 principles of animation in video games (Game Anim excerpt)](https://www.gamedeveloper.com/production/the-12-principles-of-animation-in-video-games)
- [Input buffer (WPI DGMI wiki)](https://dgmiwiki.wpi.edu/mechanic/input_buffer)

**Games**
- Call of Duty: Mobile: [Activision: Getting a Grip on the CoD Mobile Controls](https://blog.activision.com/call-of-duty/2019-10/Getting-a-Grip-on-the-Call-of-Duty-Mobile-Controls) · [GDC 2025: Activision on launching CoD Mobile (mobilegamer.biz)](https://mobilegamer.biz/gdc-2025-activision-on-launching-call-of-duty-mobile-copy-what-works/) · [Insomniac, "Techniques for Building Aim Assist in Console Shooters", GDC 2013](https://gdcvault.com/play/1017942/Techniques-for-Building-Aim-Assist) · [Halopedia: Aim assist](https://www.halopedia.org/Aim_assist) · [UX deep dive: FPS on mobile, part 1 (Game Developer blog)](https://www.gamedeveloper.com/game-platforms/ux-deep-dive-painful-reality-of-building-fps-experiences-on-mobile-part-1) · [EA: what we've learned about making mobile shooters](https://www.ea.com/en-us/news/what-weve-learned-about-making-mobile-shooters-so-far)
- Genshin Impact: KQM above · [Genshin wiki: Normal Attack](https://genshin-impact.fandom.com/wiki/Normal_Attack)
- Wuthering Waves: [Game8: parry](https://game8.co/games/Wuthering-Waves/archives/455880) · [Twinfinite: how to parry](https://twinfinite.net/guides/how-to-parry-in-wuthering-waves/) · [Twinfinite: Vibration meter](https://twinfinite.net/guides/wuthering-waves-vibration-meter-explained/) · [WuWa wiki: Dodge](https://wutheringwaves.fandom.com/wiki/Dodge) · [Game8: perfect dodge](https://game8.co/games/Wuthering-Waves/archives/456639) · [Siliconera: dodge and counter](https://www.siliconera.com/how-to-dodge-and-counter-attack-in-wuthering-waves/) · [Epic Games Store interview with Kuro Games](https://store.epicgames.com/news/wuthering-waves-interview-kuro-games-launch-struggles-future-plans)
- Diablo Immortal: [Wikipedia](https://www.wikipedia.org/wiki/Diablo_Immortal) · [TechRadar hands-on](https://www.techradar.com/news/ive-played-diablo-immortal-how-blizzards-dark-action-rpg-plays-on-smartphones) · [TechRadar: why mobile first](https://www.techradar.com/news/why-diablo-immortal-had-to-be-a-mobile-game-first) · [Fextralife: Controls](https://diabloimmortal.wiki.fextralife.com/Controls) · [Diablofans interview with Wyatt Cheng and Joe Hsu](https://www.diablofans.com/news/49075-diablo-immortal-interview-with-wyatt-cheng-and-joe)
- Punishing: Gray Raven: [Grayravens wiki glossary (EX Dodge, Matrix, 3-ping)](https://grayravens.com/wiki/Guides/Glossary)
- Zenless Zone Zero: [HoYoLAB: assists and flashes](https://www.hoyolab.com/article/30591942) · [ONE Esports: orange vs red flashes](https://www.oneesports.gg/zenless-zone-zero/orange-flashes-red-flashes/) · [GameSkinny: how to parry](https://gameskinny.com/tips/how-to-parry-in-zenless-zone-zero) · [ONE Esports: perfect dodge](https://www.oneesports.gg/zenless-zone-zero/perfect-dodge-zzz-guide/) · [HoYoLAB developer Q&A](https://www.hoyolab.com/article/27972591) · [SI: Zhenyu Li interview](https://videogames.si.com/features/zenless-zone-zero-zhenyu-li-interview) · [SI: SF6 × ZZZ developer roundtable](https://videogames.si.com/news/street-fighter-6-zenless-zone-zero-dev-roundtable) · [SI review](https://videogames.si.com/reviews/zenless-zone-zero) · [GameSkinny: combat basics and controls](https://www.gameskinny.com/tips/zenless-zone-zero-combat-basics-and-controls/)
- Honkai Impact 3rd: [Houkai 3rd wiki: Combat system](https://houkai3rd.fandom.com/wiki/Combat_system?oldid=8887) · HoYoLAB community guides found by search (could not open; per-Valkyrie numbers unverified): [article 16709259](https://www.hoyolab.com/article/16709259), [article 16300577](https://www.hoyolab.com/article/16300577); see also R1's sources on the Evade button
- Shadow Fight 4: [PocketGamer: fight like a pro](https://www.pocketgamer.com/shadow-fight-arena/how-to-fight-like-pro-and-anticipate-moves-in-shadow-fight-arena/) · [PocketGamer: beginner tips](https://www.pocketgamer.com/shadow-fight-arena/quick-beginner-tips-for-mastering-shadow-fight-arena/) · [PocketGamer.biz interview](https://www.pocketgamer.biz/interview/75333/how-shadow-fight-arena-looks-to-offer-something-on-mobile-that-console-and-pc-is-lacking/)
- Infinity Blade: [IB wiki: Combat](https://infinityblade.fandom.com/wiki/Combat) · [Epic: Infinity Blade III game info](https://www.epicgames.com/infinityblade/en-US/game-info/infinity-blade-iii) · [TouchArcade interview](https://toucharcade.com/2010/11/15/infinity-blade-interview/) · [Shacknews: GDC 2011 post-mortem](https://shacknews.com/article/67674/gdc-infinity-blade-post-mortem) · [PocketGamer: Mustard interview](https://www.pocketgamer.com/infinity-blade/interview-infinity-blade-creative-director-donald-mustard-on-making-a-gamers-gam/)
- Grimvalor: [PocketGamer review](https://www.pocketgamer.com/grimvalor/review/) · [TouchArcade: 120 Hz update](https://toucharcade.com/2023/08/28/grimvalor-updated-with-120-hz-support-on-more-devices-and-the-ability-to-re-map-buttons-on-physical-controllers/) · [App Store](https://apps.apple.com/gb/app/grimvalor/id1369179088)
- Pascal's Wager: [TouchArcade review](https://toucharcade.com/2020/01/22/pascals-wager-review/) · [Pocket Tactics review](https://pockettactics.com/pascals-wager/review) · [Macworld preview](https://www.macworld.com/article/3512827/pascals-wager-preview.html)

**Enemy coordination, telegraphs, readability**
- [God of War GDC 2019, "Evolving Combat in God of War for a New Perspective" (GDC Vault)](https://gdcvault.com/play/1026423/Evolving-Combat-in-God-of) · [PlayStation Blog: what makes GoW combat tick](https://blog.playstation.com/?p=370399) · [secondary video summary](https://videohighlight.com/v/hE5tWF-Ou2k)
- DOOM tokens: [GDC Vault: Bringing Hell to Life (AI and animation in DOOM)](https://gdcvault.com/play/1024186/Bringing-Hell-to-Life-AI) · [80.lv: the combat mechanics of DOOM](https://80.lv/articles/gdc-the-combat-mechanics-of-doom) · [Game Developer: Cyber-demons, the AI of DOOM 2016](https://www.gamedeveloper.com/design/cyber-demons-the-ai-of-doom-2016-) · [attack token systems explained](https://www.strayspark.studio/blog/attack-token-system-ue5-group-combat-that-feels-fair)
- Kung-fu circle: [Taylor & Francis chapter (grid weight / capacity)](https://www.taylorfrancis.com/books/9780429054969/chapters/10.1201/9780429054969-3) · [Packt: building a fighting circle (Amalur)](https://packtpub.com/en-ro/product/unity-2018-artificial-intelligence-cookbook-9781788626170/chapter/coordination-and-tactics-5/section/building-a-fighting-circle-ch05lvl1sec60) · [Tuts+: battle circle AI](https://code.tutsplus.com/battle-circle-ai-let-your-player-feel-like-theyre-fighting-lots-of-enemies--gamedev-13535t)
- Sekiro: [GameWith: all kanji sense symbols](https://gamewith.net/sekiro/article/show/8500) · [Designing for difficulty: readability in ARPGs (Game Developer blog)](https://gamedeveloper.com/blogs/designing-for-difficulty-readability-in-arpgs)
- Batman Arkham: [Arkham combat breakdown (Game Design Skills)](https://gamedesignskills.com/game-design/batman-arkham-combat/)
- Time-slow dodge as a genre convention: [Kotaku: nothing beats a great gaming dodge](https://kotaku.com/nothing-beats-a-great-gaming-dodge-1827288664) · [Bayonetta wiki: Witch Time](https://bayonetta.fandom.com/wiki/Witch_Time)

**Hit detection**
- [Fixing fast melee swings missing hits (sweeps)](https://bugnet.io/blog/how-to-fix-fast-melee-swing-missing-hits-in-unity) · [Unreal forums: trace-based melee hit detection](https://forums.unrealengine.com/t/a-trace-based-approach-to-melee-hit-detection-suggestions/25727)

**Human and platform limits**
- [Woods et al. 2015, simple reaction time in 1 469 subjects (Frontiers / PMC)](https://pmc.ncbi.nlm.nih.gov/articles/PMC4374455)
- Touch latency (older, vendor-measured): [RCR Wireless: Agawi TouchMarks](https://www.rcrwireless.com/20140115/uncategorized/agawi-puts-touch-screens-to-the-test) · [MacRumors: iPhone 5 vs Android touch latency](https://www.macrumors.com/2013/09/21/iphone-5-touch-screen-twice-as-fast-as-android-touch-screen/)
- Safari 60 Hz cap: [WebKit bug 272165](https://bugs.webkit.org/show_bug.cgi?id=272165) · [WebKit bug 272226 (PWAs)](https://bugs.webkit.org/show_bug.cgi?id=272226) · [MacRumors: enable 120 Hz in Safari](https://www.macrumors.com/how-to/enable-smoother-120hz-browsing-in-safari/)
- Vibration API: [caniuse: navigator.vibrate](https://caniuse.com/mdn-api_navigator_vibrate) · [MDN: Navigator.vibrate()](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/vibrate) · [W3C Vibration implementation report](https://w3c.github.io/vibration/reports/implementation.html)
