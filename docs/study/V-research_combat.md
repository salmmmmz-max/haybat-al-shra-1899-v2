# V-research_combat: adversarial check of R2 (combat on touch)

Reviewer role: try to refute `study/R2-combat.md`. This is the study phase, so I only read and measured. I did not change the game, deploy anything, call Higgsfield or generate assets. Date: 2026-11-21.

- **My workspace:** `/home/user/lw/verify_research_combat` (made with `mkws.sh verify_research_combat`). The only edit there is R2's two study switches for E2, added to my copy's `combat.js`. Their defaults equal shipped behaviour.
- **My scripts:**
  - `game/tools/vrc_cadence.cjs`: R2's `r2_cadence.cjs`, pointed at my harness build.
  - `game/tools/vrc_extra.cjs`: new; experiments E3, E4 and E5.
- **Raw output:** `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/vrc/` (`cadence_rerun.json/.log`, `extra.json/.log`).
- **Clones and raw files:** `.../study/repos/vrc/`: TCL, a blobless bevy clone, `bevy_shake.rs`, `UnifiedWebPreferences.yaml`, `x_AnimationFrameRate.{h,cpp}`, `Page.cpp`, `Navigator.json` (MDN BCD).

**Labels**

| label | meaning |
|---|---|
| **[M-V]** | measured by me: headless Chromium + SwiftShader, drawing off, dt 1/60. This is game logic, not phone timing |
| **[C]** | read by me in our code |
| **[S-git]** | a primary source I read through git or raw.githubusercontent.com |
| **[Model]** | arithmetic on stated assumptions |
| **[U]** | could not be re-verified here |
| **[J]** | my judgement |

**Limits of this check**
- No real phone and no commercial game.
- WebFetch failed DNS for grayravens.com, www.oneesports.gg and infinityblade.fandom.com. Following the session rule, I stopped trying more web hosts after those.
- The shared WebSearch budget for this turn was used up on my first search.
- Therefore **none of R2's [S~] game facts could be re-checked**: PGR, ZZZ, WuWa, HI3, Infinity Blade, Diablo Immortal, CoD Mobile, Pascal's Wager, Sakurai, SSBWiki and Woods et al. are all status [U].
  - R2 labelled them [S~] honestly and used them only as direction.
  - Opening them needs those hosts allowed in the session network settings, or a new search budget.
- Everything on GitHub, in WebKit and MDN source, and in our code I re-checked myself.

---

## 0. Verdict

**R2's diagnosis holds: the code facts, E1 and the direction of E2 are right. But three recommendations would ship with defects if built as written, and one premise is inherited from A2's misreading.** Applying R2-01 (time-based hit-stop), R2-02 (the feedback holes) and R2-11 (shake) is safe. R2-03 (perfect dodge) and R2-05 (audio parry cue) must be corrected first. R2-04 (relay tokens) holds, with a caveat about how it interacts with the dodge reward.

1. **Measurements reproduce.**
   - E1 is **identical** [M-V]: hit-stop(3) = 25/50/100 ms at 120/60/30 Hz; the counter = 33/67/133 ms; slow-mo = 250/250/233 ms. I added the 20 Hz case allowed by the loop clamp: **150 ms**.
   - E2 configs A and B are **identical, field for field**.
   - C and D came out with different numbers. The cause: my copy runs the token check after the RNG-consuming candidate loop, while R2's runs it before. So C and D are an **independent random replication**.
   - Relay (D): **26.3 telegraphs/min** against the guard bot (R2: 28.0), minimum cross-foe impact gap **0.885 s** (R2: 0.838), **0/56 gaps < 0.5 s**, never two foes busy at once.
   - Naive 2 tokens: 37/62 gaps < 0.3 s, as R2 reported. The conclusion stands.
2. **Stronger than R2 said: frame-counted hit-stop varies even on the owner's iPhone.**
   - WebKit drops rAF to **30 fps** under any of these throttling reasons: `LowPowerMode`, `NonInteractedCrossOriginFrame`, `VisuallyIdle`, `AggressiveThermalMitigation` [S-git `AnimationFrameRate.cpp:33,54-55`].
   - So in Low Power Mode, or under thermal pressure, the owner's 15 Pro Max gets 100 ms freezes instead of 50 ms.
   - The 60 Hz default is confirmed: `PreferPageRenderingUpdatesNear60FPSEnabled` defaults to `true` except on visionOS [S-git UnifiedWebPreferences.yaml:5142-5150].
   - R2-01 is more urgent than R2 argued.
3. **R2-03 is broken for the default dodge direction** [M-V E3]. The proposed trigger is `combat:evade`, but a backward dodge moves Dhari out of the foe's 2.4 m reach before contact. The blow then resolves as a **whiff**, not an evade (`foeStrike` checks reach before i-frames [C combat.js:236-238]).
   - Back (R2-07's "none = back"): evade 10/10 at 0.02 s before the announced impact, 8/10 at 0.04 s, **0/54 from 0.06 to 0.18 s**.
   - Side: evade **80/80** at 0.02–0.18 s.
   - R2's own acceptance test ("a bot dodging 0.05–0.15 s before contact triggers it 100 %") would fail for back dodges.
   - Separately, "start i-frames at 0.03 s (grace)" **removes** protection from the latest dodges. It is the opposite of grace.
4. **R2-05 rests on a wrong premise, and its cue cannot be reacted to.**
   - My parry sweep relative to the crescent end [M-V E4]: presses from **−0.17 s to +0.011 s** parry; −0.18 s is a block (7 of 8); presses at contact (+0.027 s) are hits.
   - So the window is about **0.18 s wide and shifted later. It has not shrunk to 150 ms.** The A2 verifier found the same (V-audit_play F6).
   - "Align the crescent end with contact" therefore removes the only slack. If players aim at the visible end of the crescent, it lowers success to **50 %** at any σ [Model].
   - A "shing" at impact − 0.18 s is unreachable by reaction. With R2's own numbers (visual RT ≈ 213 ms + touch latency ≥ 50 ms), the press lands at least 80 ms after contact.
5. **Overstatements in the summary:**
   - "Leading mobile games use a two-colour language": only ZZZ is cited for two colours. WuWa is one colour, and Sekiro is a console game.
   - "Top mobile action games reward a timed dodge": true of the PGR/ZZZ/WuWa/HI3 sub-genre, but **not of Genshin**, R2's own benchmark (R2 §3.3: "none beyond safety"), nor of Diablo Immortal.
   - "Overloaded touch soulslikes fail": n = 1 (Pascal's Wager).
   - "A blow on a committed foe shows no reaction": it gets hit-stop, shake, thump and grunt. Only the victim *animation* is missing.
   - The B guard-bot defeats come from block chip damage with **0 clean hits**, not from unreadable blows.
6. **Smoothness on phones.** No recommendation costs frame rate: all of it is scalar maths on existing pools and materials [J]. Two implementation cautions:
   - Clone the flash material at spawn, not at the first hit, so no shader compile can land mid-fight.
   - Make R2-01's victim vibration alternate per rendered frame. A fixed "~30 Hz" sine aliases to a static offset at 30 fps.

---

## 1. Item-by-item

| # | R2 claim (where) | status | evidence and correction |
|---|---|---|---|
| 1 | Hit-stop is counted in frames: 25/50/100 ms at 120/60/30 Hz; counter 33/67/133 ms (E1) | **confirmed, strengthened** | [M-V] identical. [C] `juice.js:124,178`: `stopTicks` decrements once per loop tick. 20 Hz (clamp `loop.js:56`) = 150 ms. WebKit halves to 30 fps in Low Power Mode, aggressive thermal mitigation and non-interacted cross-origin iframes [S-git]. Nuance: "×4 between phones" is the 120 Hz Android vs 30 Hz extreme. In iOS Safari the realistic spread is 50 vs 100 ms (×2), plus 150 ms at 20 fps |
| 2 | Slow-mo is already time-based (250 ms) | **confirmed** | [M-V] 250/250/233. [C] `juice.js:179` `slowT -= dt` |
| 3 | `loop.js` passes the real rAF dt | **confirmed** | [C] `loop.js:53-56`, clamp 1/240–1/20 s |
| 4 | Safari caps rAF at 60 Hz by default | **confirmed** | [S-git] [UnifiedWebPreferences.yaml](https://raw.githubusercontent.com/WebKit/WebKit/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml) `PreferPageRenderingUpdatesNear60FPSEnabled` default `true` (visionOS `false`). WebKit bugs 272165/272226 not opened [U], not needed |
| 5 | No Vibration API on iOS Safari; haptics Android-only | **confirmed, with a nuance** | [S-git] [MDN BCD Navigator.json](https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/Navigator.json): safari `version_added: false`, safari_ios mirrors it. Missing nuance: Chrome Android does **not** vibrate in cross-origin iframes (55+) and needs a user gesture (60+). **Firefox Android: "Vibration is disabled"**. So "Android" means Chrome-family, top-level or same-origin only. If Higgsfield ever embeds the game cross-origin, Android loses haptics too |
| 6 | E2 A (1 token): 18.7/min vs guard bot, 0 hits in 45 s | **confirmed, summary overstated** | [M-V] identical. But the guard bot takes **1 knockdown (block chip) in 2 of 3 seeds** (23.3 s, 35.9 s). R2's table says so; the summary ("0 hits", "turtling is free") omits it. Turtling is already punished, slowly |
| 7 | E2 B (2 free tokens): 36.6/min, 37/62 cross gaps < 0.3 s, guard bot defeated 36.6–39.6 s, parry bot 5 hits | **confirmed; mechanism mis-stated** | [M-V] identical. The guard bot's 3 knockdowns per run come from **block chip with 0 clean hits**. The guard is omnidirectional [C combat.js:242], so simultaneous blows are all blocked. B shows *more pressure*; the *unreadability* argument rests on the parry bot only (5 hits over 3 × 45 s, min poise 40) |
| 8 | E2 C (grant spacing 0.9 s): 11/65 still < 0.3 s | **confirmed (replicated)** | [M-V] independent RNG stream: 10/62 < 0.3 s, defeat in 2/3 seeds |
| 9 | E2 D (relay): 28.0/min, 0/60 < 0.5 s, min 0.84 s, never two busy; parry bot identical to A (22.7) | **confirmed in substance** | [M-V] independent stream: 26.3/min, 0/56 < 0.5 s, min 0.885 s, max busy 1. Parry bot 21.8/min. The "identical" result is an artefact of R2's RNG ordering; the behaviour holds. My seed 1 guard bot **was defeated at 44.5 s** (R2's seed 1 reached its 3rd knockdown at 44.97 s): over a full wave the relay is nearly as lethal to a pure blocker as B, just readable |
| 10 | Relay "stays readable for good players" / "parrying is rewarded with a calmer fight" | **overstated** | [C] the relay opens whenever every attacker is in `recover`. That happens after a **block, an evade or a whiff**, not after a parry (the parried foe is staggered and released). So skilled **dodgers** get the 2nd telegraph during their reward window. That directly undercuts R2-03's 0.5 s dodge-counter window. Fix: also hold the relay while `counterUntil` is open, or count a dodge-counter like a parry |
| 11 | A normal landed blow has no VFX | **confirmed** | [C] `combat.js:332-333`: sparks only `if (counter)`. Block 7, deflect 10, parry 18 sparks |
| 12 | A blow on a committed foe "shows no reaction at all" | **overstated** | [C] `raiders.js:184` returns `'armor'`, so no animation. But `combat.js:332` still fires hit-stop 3 ticks, shake 0.3 and the haptic, and `audio.js` plays the thump, noise burst and foe grunt. Correct wording: no *victim animation* |
| 13 | The counter plays no new victim reaction | **confirmed, with a nuance** | [C] `raiders.js:185`: `'flinch'` without re-stagger inside the 0.6 s parry stagger, which is already playing `hit`. The counter often *downs* a basic raider (75 of 100 poise after any earlier blow), and that plays `down`. So the gap is real mainly against wave-3 raiders (130 poise) and the leader (420) |
| 14 | Block and deflect have no hit-stop | **confirmed** | [C] `combat.js:262,322`: sparks, shake and haptic, no `hitStop` |
| 15 | `combat:evade` / `combat:whiff` have no listener | **confirmed** | [C] grep across `src` outside `combat.js`: empty. `combat:dodge` itself has a whoosh and sand step (`audio.js`), so only the *perfect* evade is silent |
| 16 | The foe whoosh plays at contact | **confirmed** | [C] `raiders.js:352` emits `combat:strike` when the wind-up ends; resolution comes next tick (`raiders.js:367`). [M-V E4] contact = announced impact + 0.017–0.033 s |
| 17 | Parry window ≈ 150 ms "vs the visible cue" (inherited from A2) | **problem: number wrong** | [M-V E4] guard pressed relative to the crescent end: −0.22 to −0.19 s → block 24/24; −0.18 s → block 7, parry 1; **−0.17 to +0.011 s → parry 49/50**; +0.027 s and later → hit 18/18. The window is ≈ 0.18 s wide and lies at about [−0.17, +0.02] around the cue. Same finding as V-audit_play F6 |
| 18 | Parry model table (79/87/90/95 % at σ 60 ms) and "fixing the cue offset recovers ~8 points" | **arithmetic confirmed, conclusion inconsistent** | [Model] I recomputed every cell, and all match. But the table assumes the player aims at the window *centre*. Under that assumption the cue offset changes nothing, so "+8 points" cannot follow. If players aim at the crescent end (the visible "impact"), success = Φ(d/σ) − Φ((d−0.18)/σ), where d is the contact lag after the cue: **66 % today (d = 25 ms, σ 60), 50 % after alignment (d = 0) at any σ and any window width**, 87 % if the cue ends at the window centre (d = 90 ms). The lever is *where the window sits relative to the cue*, not its width |
| 19 | R2-05: steel "shing" at impact − 0.18 s makes the window audible | **problem: unreachable by reaction** | [Model with R2's own sources] 0.18 − (0.213 RT + ≥ 0.05 touch latency) = −0.083 s, so a reacting press lands ≥ 83 ms **after** contact, and E4 shows a press at contact is already a hit. The cue only helps players who anticipate it, which the random 0.6–0.8 s wind-up makes hard. Correction: a reaction cue must lead by RT + latency ≈ 0.3–0.4 s (tune on a real phone), and/or accept a guard press up to ~60–90 ms after the visual impact by delaying damage resolution |
| 20 | Keqing N1 = 11 frames, N2 at 33 (KQM) | **confirmed** | [S-git] TCL `characters/electro/keqing.md` table: 11 / 33 / 60 / 87-97 / 133. R2's caveat (cumulative string time, not a hitbox frame) is correct and needed |
| 21 | Genshin dash ≈ 3 startup + ≈ 20 i-frames; our dodge 40 % shorter | **confirmed, incomplete** | [S-git] TCL `evidence/combat-mechanics/frames.md`: "3 startup frames, 20 active frames give or take 1" (one tester, 2020). 0.2/0.333 = 60 %, so the arithmetic holds. Incomplete: our backward dodge is safe mostly by **distance** (E3: every back dodge 0.02–0.18 s before impact was evade or whiff, 0 hits). "40 % shorter i-frames" understates its real safety; the side dodge relies on i-frames |
| 22 | KQM TCL repo: last commit 2022-10-23 | **confirmed** | [S-git] `3f7c2ae…`, 2022-10-23. **No LICENSE file** (all rights reserved by default). Fine to cite numbers; do not copy text |
| 23 | Bevy shake example: trauma, exponent 2, decay 0.5/s, noise speed 20, cites Eiserloh | **confirmed** | [S-git] `2d_screen_shake.rs` lines 2, 29, 34, 47. Bevy is MIT + Apache-2.0, last commit 2026-11-19 (active). The GDC talk itself [U] |
| 24 | Our shake is per-frame white-noise translation | **confirmed** | [C] `camera.js:778-781`; amplitude from `juice.js:134` |
| 25 | three.js r170 additive clips; humanoid already applies an additive head look after the mixer | **confirmed** | [C] `node_modules/three` 0.170.0, `AnimationUtils.js:214` `makeClipAdditive`; `humanoid.js:543-549` |
| 26 | Emissive flash at zero extra draw calls (Lambert) | **confirmed, with a caution** | [C] `assets.js:57` converts GLB materials to `MeshLambertMaterial` (has `emissive`); `humanoid.js:483-487` already clones per actor in `setTint`. [J] Clone at spawn, not at first hit; changing only the emissive *value* never recompiles |
| 27 | Duel leader 420 poise, catches 70 %, ≈ 17 open blows or 6 counters | **confirmed** | [C] `raid.js:36`; 420/25 = 16.8, 420/75 = 5.6 |
| 28 | EXCITEMENT §4 "glint 0.2 s sooner with the eye" is not implemented; the eye is off in fights; help adds +0.2 s silently | **confirmed** | [C] `docs/EXCITEMENT.md:65-66`; `combat.js:488` `setAllowed(false)`; `combat.js:97,169` |
| 29 | Raid waves use 1 token | **confirmed** | [C] `raid.js:534,581` pass no `maxAttackers`, so `combat.js:155` uses 1 |
| 30 | R2-03 trigger `combat:evade` + test "dodging 0.05–0.15 s before contact triggers 100 %" | **problem: measured defect** | [M-V E3] one basic raider, slash only. **Back: 0/54 evades from 0.06 to 0.18 s** (all whiffs; Dhari ends at 2.9–3.4 m), 8/10 at 0.04 s, 10/10 at 0.02 s. **Side: 80/80 evades.** Displacement check: v0 = 8.57 m/s linear decay, so 0.47 m by 0.06 s, which crosses 2.4 m reach from 1.94 m. Fix: trigger on "the blow would have connected against Dhari's position at dodge start" (or evade *or* whiff while in i-frames and within reach + 1.5 m) |
| 31 | R2-03 "start i-frames at 0.03 s (one or two ticks of grace)" | **problem** | [C] i-frames start at 0 today (`combat.js:382`). Starting at +0.03 s makes Dhari vulnerable for the first 2 ticks: the latest dodges, where touch latency already pushes presses. It is not grace. Keep 0 (or extend the *end*) |
| 32 | R2-01 victim shake "±1.5 cm at ~30 Hz during the freeze" | **implementation problem** | [J, sampling] at 30 fps a 30 Hz sine is sampled at the same phase every frame, so the offset is static. At 60 fps it is a 2-frame alternation. Specify per-rendered-frame alternation with decaying amplitude (what a 60 fps fighting game does). Drive it with *unscaled* dt: the fighters' actor update runs on the combat clock, which is 0 during the freeze (`combat.js:348-351`) |
| 33 | "Leading mobile games use a two-colour telegraph language plus audio cues" | **overstated** | Of R2's own examples, ZZZ (gold/red) is the only mobile two-colour case; WuWa is a single yellow ring; Sekiro is console. All [U]. The recommendation (R2-06) is still sound [J]. Add shape/sound redundancy, not colour alone (amber vs red rests on hue for colour-blind players; R2's war cry helps) |
| 34 | "Top mobile action games reward a well-timed dodge" | **overstated** | True of PGR/ZZZ/WuWa/HI3 (one character-action sub-genre, all [U]). R2's own table says Genshin gives "none beyond safety", and Diablo Immortal has none. It is a design choice, not a universal norm. R2-03 is still a good choice for us [J] |
| 35 | "Overloaded touch soulslikes fail" | **overstated (n = 1)** | One title's reviews (Pascal's Wager, [U]). Keep as a caution, not a law |
| 36 | Smash "10–15 frames for a mid hit" supports R2-01's 60/110 ms | **source does not support the numbers** | 10–15 frames at 60 fps = 167–250 ms, 2–4× R2's values. The SSBWiki figures are [U] anyway. R2-01's ms values are judgement (close to A2 R4), which is fine. Say so instead of citing Smash |
| 37 | All [S~] game and talk facts (PGR 15 s Matrix, ZZZ colours/dodge counter, WuWa Extreme Evasion and lock-on, IB block < dodge < parry, Diablo Immortal hold-to-aim, CoD Mobile modes, Pascal's Wager reviews, Sakurai, Woods RT 213–231 ms, Agawi latency) | **not re-verifiable here [U]** | DNS refused and the search budget was spent. Not refuted. R2 labelled them honestly and used them as direction only |
| 38 | Relay "fixes the flat waves 2–3 that A2 found" | **partly overstated** | V-audit_play F5: raid wave 3 already differs (feinter, catch 0.22/0.38, riposte, 60 % doubles, 130 poise [C raid.js:32]). What is flat is the *tempo* (1 token), and that part holds |
| 39 | ZZZ producer quotes ("how heavy each hit feels", "easy to learn, hard to master") | **marketing-style quotes** | Promotional interview language; it shows intent, not evidence. Low weight; R2 used them only as colour |
| 40 | R2-08: lunge up to 0.9 m for targets 2.4–3.4 m away | **judgement risk** | [J] 0.9 m inside the 0.177 s startup is ≈ 5 m/s (= run speed) with no root motion, so it may read as sliding or snapping. Keep `needs_experiment`; cap by a screen-space check |
| 41 | Budgets: zero new draw calls, few KB of JS, steel cue in the lazy combat chunk | **confirmed [J]** | Pools are 64 sparks / 96 dust (`juice.js:23`); no new skinned meshes. Nothing here moves fps on a mid-range phone |
| 42 | R2's diff of the study switches; defaults equal shipped | **confirmed** | [C] diff of `/home/user/lw/r2_combat/game/src/systems/combat.js` against main = exactly the three lines shown in R2 §1. The main tree is untouched |

---

## 2. Reproduction tables [M-V]

**E1/E5: hit-stop and slow-mo against frame time** (juice.js as shipped)

| | 20 Hz | 30 Hz | 60 Hz | 120 Hz |
|---|---|---|---|---|
| hitStop(3) frozen | 150 ms | 100.0 | 50.0 | 25.0 |
| hitStop(4) frozen | — | 133.3 | 66.7 | 33.3 |
| slowmo(0.3, 0.25) | — | 233.3 | 250 | 250 |

**E2: 3 raiders, 45 s × seeds 1–3, R2's bots** (means; sums of gaps)

| config | bot | R2 /min | mine /min | R2 cross gaps < 0.3 s | mine | R2 min gap | mine | outcome (mine) |
|---|---|---|---|---|---|---|---|---|
| A 1 token | guard | 18.7 | 18.7 | 0/39 | 0/39 | 1.714 | 1.714 | 0 hits; knockdowns 1/0/1 (chip) |
| A | parry | 22.7 | 22.7 | 0/32 | 0/32 | 1.744 | 1.744 | 51 parries |
| B 2 tokens | guard | 36.6 | 36.6 | 37/62 | 37/62 | 0.008 | 0.008 | defeat 36.6–39.6 s, **0 hits** (chip) |
| B | parry | 41.8 | 41.8 | 38/77 | 38/77 | 0.012 | 0.012 | 5 hits total, min poise 40 |
| C spacing 0.9 | guard | 33.2 | 33.4 | 11/65 | 10/62 | 0.006 | 0.001 | defeat 2/3 |
| C | parry | 34.2 | 34.7 | 9/68 | 7/68 | 0.024 | 0.016 | 6 hits total |
| D relay | guard | 28.0 | 26.3 | 0/60 | 0/56 | 0.838 | 0.885 | defeat 44.5 s in seed 1; 2–3 knockdowns |
| D | parry | 22.7 | 21.8 | 0/32 | 0/36 | 1.744 | 1.755 | 0 hits |

A and B are identical. C and D differ only because my copy consumes the director's RNG before the study check, which gives an independent replication.

**E3: dodge `off` s before the announced impact → how the blow resolves** (1 basic raider, slash only, 2 seeds)

| off (s) | 0.02 | 0.04 | 0.06 | 0.08 | 0.10 | 0.12 | 0.15 | 0.18 |
|---|---|---|---|---|---|---|---|---|
| back (stick none) | evade 10/10 | evade 8/10, whiff 2 | whiff 10/10 | whiff 10 | whiff 9 | whiff 9 | whiff 8 | whiff 8 |
| side (stick right) | evade 11/11 | evade 10/10 | evade 10 | evade 10 | evade 10 | evade 10 | evade 10 | evade 9 |

Dhari's distance at resolution: back whiffs 2.9–3.4 m (reach 2.4); side evades 1.96–2.31 m. There were no clean hits in any row.

**E4: guard pressed `off` s before the announced impact** (press time is measured; negative = after the crescent end)

| press relative to the crescent end | −0.21 | −0.20 | −0.19 | −0.18 | −0.17 | −0.15 … 0.00 | +0.011 | +0.027 (contact tick) | +0.04 / +0.06 |
|---|---|---|---|---|---|---|---|---|---|
| result | block 8 | block 8 | block 8 | block 7, parry 1 | parry 7, block 1 | parry 36/36 | parry | hit 6/6 | hit 12/12 |

---

## 3. Corrections to R2's recommendations

| id | R2 class | verdict | what to change before building |
|---|---|---|---|
| R2-01 time-based juice | apply_directly | **keep, more urgent** | Add WebKit's 30 fps throttle (Low Power Mode, thermal, cross-origin iframe) to the rationale. Victim vibration: per-rendered-frame alternation driven by unscaled dt, not a 30 Hz sine. Do not cite Smash frames for the ms values (they are 2–4× longer) |
| R2-02 feedback holes | apply_directly | **keep** | Wording: armored hits lack a victim *animation*, not all feedback. Clone the flash material at spawn |
| R2-03 perfect dodge | needs_adaptation | **fix the trigger before building** | Trigger on "the blow would have hit Dhari's dodge-start position" (covers whiffs during i-frames); otherwise the default back dodge never earns it (E3). Keep i-frames from 0 s (drop "start at 0.03 s"). Stop the relay (R2-04) from granting a 2nd token during the dodge-counter window. Also add a test that dodges backwards |
| R2-04 relay tokens | needs_experiment | **keep, with conditions** | Replicated. Note that it raises pressure on blockers **and dodgers**, not only turtles. Pair it with R2-03's guard. A simpler alternative worth one A/B: 1 token released at recovery start (same cadence class, also no overlap). Test inside `raid.js` waves |
| R2-05 audio parry cue | needs_experiment | **rewrite** | Do **not** align the crescent end with contact (that lowers success if players aim at the crescent). Make the cue end at the window *centre*, or delay damage so a press up to ~60–90 ms after the visual impact still parries. A reaction cue must lead by ≈ RT + latency (0.3–0.4 s, to be tuned on a real phone), not by 0.18 s |
| R2-06 two colours | apply_directly | **keep** | Pair colour with shape and sound (colour-blind players) |
| R2-07 dodge button | needs_adaptation | **keep** | With R2-03 fixed, "none = back" is fine. Thumb-budget conflict: see V-research_move |
| R2-08 target pick / magnetism | needs_experiment | **keep as experiment** | A 0.9 m lunge in 0.18 s is about 5 m/s; check it for visual sliding |
| R2-09 duel legibility | needs_experiment | **keep** | Numbers confirmed |
| R2-10 cancel grace | needs_experiment | **keep** | Code confirmed (`combat.js:376`) |
| R2-11 camera shake | apply_directly | **keep** | Bevy reference confirmed |
| R2-12 diegetic help | needs_adaptation | **keep** | Spec gap confirmed |
| R2-13 no iOS haptics | not_suitable | **keep** | Also note Chrome Android needs top-level/same-origin, and Firefox Android does not vibrate |
| R2-14 rifle polish | needs_adaptation | **keep** (low) | — |

**Confidence:**
- High for the measured and code-read parts.
- Medium for R2's design direction.
- The game-reference evidence (all [S~]) remains unverified in this session.
