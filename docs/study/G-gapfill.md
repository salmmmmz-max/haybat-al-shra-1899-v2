# G — gap-fill: Call of Duty: Mobile (5 axes), Wuthering Waves on phones, Diablo Immortal scalability, re-check of weak game claims

Role: mobile game researcher closing coverage gaps before the final report. Date: 2026-11-21.
Study phase: I did **not** touch the game, any workspace, Higgsfield, or any deploy. I made no assets and ran no game code. My only
local action was one failed `git clone` of an unofficial blog repo, which was private.

## Labels (read first)

| label | meaning |
|---|---|
| **[P~]** | a **primary** page (developer talk listing, official notes or support page, official blog, press release, regulator, peer-reviewed paper) whose content I saw **only as a search-engine excerpt**. I did not open the page itself (see Limits) |
| **[R~]** | a **measured review or test** (a reviewer or outlet ran the game on a device and reported numbers or direct observations), seen as a search excerpt |
| **[S~]** | a secondary page (guide, news write-up, fan wiki, forum), seen as a search excerpt |
| **[S-git]** | read by me via `git clone` (none new in this task; I reuse a teammate clone once and say so) |
| **[A]** | my own arithmetic on sourced numbers (shown inline) |
| **[K]** | my prior knowledge, not re-fetched. A pointer, not evidence |
| **[J]** | my engineering or design judgement |

**I measured nothing on a device.** No row here is a phone measurement by the team. Every number with a device name comes from the source cited.

**Limits that shape this file**
- WebFetch failed DNS for `blog.activision.com` and `mobilegamer.biz`. Following the session rule, I then stopped trying other web hosts.
- So **every web fact below was seen through WebSearch result excerpts, never by opening the page.** About 75 searches were run. Where the excerpt quoted the page verbatim I say so.
- To open the primary pages fully, the session network settings must allow these hosts: `blog.activision.com`, `support.activision.com`, `developer.samsung.com`, `callofduty.com`, `gamespress.com`, `gdcvault.com`, `support.blizzard.com`, `unrealengine.com`, `ftc.gov`, `classification.gov.au`.
- The owner's iPhone 15 Pro Max (A17 Pro, 8 GB) is a flagship. Nothing here, and nothing the owner reports, validates mid-range phones. They remain the performance target.

---

## 0. Verdict: what this gap-fill changes

1. **Call of Duty: Mobile has no drag-to-lock sprint.**
   - Activision's own controls post describes **"Joystick Sprint": hold the on-screen stick forward to sprint** [P~]. That is the same idea as our `mag > 0.9` run.
   - The drag-past-the-rim lock that R1-04 cites belongs to **PUBG Mobile** (guides [S~]) and **Rainbow Six Mobile** (Ubisoft's official help page [P~]), not CoD Mobile.
   - **R1 key finding 3 must be re-attributed.** The ride-lock recommendation itself still has evidence, just thinner.
2. **CoD Mobile shows how a top touch shooter manages heat: step the frame-rate target down early, and cut foliage detail first.**
   - In Samsung's developer write-up of its work with TiMi J3, the game lowers its **target frame rate when temperature climbs quickly**. It sorts temperature into **bands 0–7**, and its **main lever is foliage LOD** [P~].
   - This is industry precedent for R3 F1/D1 and A1 §6 ("no lever below the floor").
   - Our analogue of foliage is the procedural scatter. A1 measured that tier `low` lowers neither triangles nor CPU in the raid.
3. **Wuthering Waves is the cautionary case, and its lesson is about process, not one technique.** Three things happened:
   - It launched (2024-05-23) with Kuro's own day-one list of "lags, freezes, frame rate drops, device overheating, blurry graphics, crashes", followed by an emergency patch, apology letters and compensation [S~ ×4].
   - It removed its PC 120 fps option at launch and restored it only in 1.2, three months later, for named GPUs [S~].
   - **Two years later, a content update (3.4, June 2026) again made high-end phones throttle** in the new map [S~ Notebookcheck].
   - Kuro then shipped **mobile frame generation for mid-range phones (3.3)** and **a change of development language "to enhance performance across all supported platforms" (3.6)** [P~ press releases].
   - Lesson for us [J]: performance is a **launch gate and a per-content-drop gate**. The pending P3 desert integration (42 assets) is exactly such a content drop.
4. **Diablo Immortal has a settings pattern we can copy at zero runtime cost: a "Device Load" bar** that shows how much of the phone the chosen settings will use [S~ ×2].
   - Its mobile frame rate is **30 or 60**, and 60 is **refused per device** ("High FPS is not available for this device", on a Pixel 9 Pro) [S~ Blizzard forum].
   - Its minimum spec was **lowered between alpha and launch**: Snapdragon 710 / iPhone 8 → Snapdragon 660 / iPhone 6s, both with 2 GB RAM [P~ Blizzard support; S~].
5. **Measured reviews show that sustained frame rate matters more than peak.**
   - In CoD Mobile, a Galaxy S26+ (Exynos 2600) **fell from 113 to 80 fps within 10 minutes**, −29 % [A] [R~ Android Authority].
   - In Wuthering Waves, a Snapdragon 8 Gen 3 draws **8.4 W** against **5.3 W** on an 8 Elite [R~ GSMArena].
   - Our test plan needs a **≥ 10-minute soak on a real mid-range phone**, with minute-1 vs minute-10 frame time reported. Short runs mislead.
6. **Re-check of the verifiers' weak game claims (47 rows, §4): 27 now supported, 7 still unsupported, 6 refuted or corrected, 7 split.** Corrections that change wording in the synthesis:
   - CoD Mobile has no sprint lock.
   - Smash 4 gives 9 frames of hitlag for a 15 % move, not 10.
   - PGR's "15 s Matrix" appears only in an old fan-wiki revision.
   - Ascarza et al.: easier play cut purchases in the round played but **raised** total spending.
   - "Every reference puts mounts at ≥ 1.5× run" is refuted by Minecraft's own horse range (0.84–2.5× sprint) [A].

---

## 1. Call of Duty: Mobile on the five axes

Facts first; transfer to «هيبة الصحراء» in §1.6.
- Developer: TiMi J3 (Tencent). Publisher: Activision outside China.
- Engine: **Unity**. Wikipedia's infobox says so, and so does Activision's 2019 launch release ("Unity real-time 3D development platform") [P~].
- Released 2019-10-01 [P~ Activision IR].

### 1.1 Touch controls

| feature | what it does | source |
|---|---|---|
| **Simple vs Advanced fire mode** | Simple: fires automatically when the crosshair is on an enemy, with a setting that **limits the auto hip-fire range**. Advanced: dedicated fire and ADS buttons, with **1-tap ADS or hip fire chosen per weapon** | Activision, "Getting a Grip on the CoD Mobile Controls" (2019) [P~, excerpt quoted] |
| **Aim assist** | a Basic-settings toggle; "aids aiming a weapon at an enemy **when aiming down sights**" | same [P~]. No published mechanics for Mobile. Treyarch's 2025 console notes describe *rotational* assist with a minimum-strength floor, but that is not CoD Mobile [P~ callofduty.com BO7 notes] |
| **Joystick Sprint** (guides: "Joystick Auto-Sprint") | "sprint forward by keeping the on-screen Joystick in the forward position" | Activision 2019 [P~]; guides [S~] |
| **Fixed Joystick** | locks the stick to one spot instead of where the thumb lands (floating is the default) | guides [S~] |
| **3D Touch aim** | press-depth to fire or aim on 3D-Touch iPhones | Activision 2019 [P~] |
| **Sensitivity** | separate **camera** (looking, not firing) and **firing** sensitivity per mode and per scope; separate **gyroscope** sensitivity (most players reportedly keep the gyro off) | guides [S~ Sportskeeda ×3] |
| **Custom layout** | full layout customisation ("deep layout customization") | reviews [R~ Destructoid] |
| **Haptics** | "experimental vibration feature for devices with compatible hardware such as **linear motors**; vibrates on **damage dealt or received**" | Season 10 (anniversary) patch notes posted by the official COD Mobile account [P~ devtrackers] |
| Sprint lock (drag past rim) | **not found for CoD Mobile.** Exists in PUBG Mobile (sprint icon above the stick: drag, release, keep sprinting) and Rainbow Six Mobile ("move the joystick upwards past the circle and release your thumb on the sprint icon"). Warzone Mobile lists an "Auto sprint lock" option without detail | PUBG [S~ Prima, PocketGamer]; R6M [P~ Ubisoft helpshift]; WZM [S~] |

Reception [R~]: reviewers called the controls "buttery smooth" and said the default sensitivity is "so fine-tuned that you won't even consider changing it" [R~ Destructoid; Game Rant; Android Central].

### 1.2 Combat and gunplay feel

- **What is published:** reviewers praise the gunplay as "tight". The design choice that carries it on touch is automation of target tracking, offered as a **player-chosen mode** (Simple) and not hidden [R~ ×3; P~ Activision].
- **Background:** a 2016 practitioner series on mobile FPS UX (Om Tandon, Game Developer) credits aim assist plus auto-fire with "reducing the burden of tracking and acquiring targets". It argues the "kitchen sink" control approach raises barriers for newer players [S~].
- **Feedback channels:**
  - haptics on damage dealt or received (hardware-gated, experimental) [P~];
  - otherwise standard CoD hit markers and audio [K].
- **Not found:** time-to-kill figures, recoil or hit-reaction design notes, any TiMi combat-feel talk. **No claim made.**

### 1.3 Performance

| item | fact | source |
|---|---|---|
| Minimum spec (current) | **Android 6.0+ with ≥ 2 GB RAM; iOS 15.0+ with ≥ 2 GB RAM** | Activision support [P~] (older: Android 5.1 / iOS 9 [S~]) |
| Initial download | **Version 35.0 (2025-12-08)**: initial app cut to **≈ 1.6 GB (Android) / 3.3 GB (iOS)**. Players choose what else to download: **HD resources, maps, weapons**. A full install is reported at ≈ 12.7–19.3 GB | Activision update notes [P~]; App Store text [P~]; guides [S~] |
| Graphics vs frame rate | **two separate settings**: Graphics Quality (Low … Very High) and Frame Rate (Medium … Max / Ultra). Top graphics tiers add depth of field, ragdoll, bloom, AA and **real-time shadows** | guides [S~ Sportskeeda, BlueStacks] |
| High frame rate | 120 fps ("Ultra") was first offered on **one device (Sony Xperia 5 II)**, **Multiplayer only**, with graphics limited to **low/medium**. It was later widened to a device list that sources disagree on | [S~ Dot Esports, esports.net, Sportskeeda] |
| Thermal policy | Samsung × TiMi J3: goal "minimal power consumption with a highly stable frame rate". Started from Android's default throttling. **Lowered the target frame rate when temperature rose quickly**, which limited peak temperature and kept CPU/GPU clocks steadier. **Temperature bands 0–7**; if the game misses its target, reduce demand. **Main adjustment: foliage rendering LOD.** Tool: Samsung Adaptive Performance. Checked with fps comparisons over **3 Battle Royale matches** | Samsung developer blog [P~, excerpts] |
| Sustained frame rate, measured | 3-minute BR test: **Exynos 2600 (Galaxy S26+) mean 59.9 fps vs 118.6 fps** on a Snapdragon Xiaomi 17 Ultra. The Exynos phone **fell from ~113 to 80 fps in 10 minutes** (−29 % [A]) | Android Authority [R~] |
| Engine talks | **no public TiMi or Activision talk on CoD Mobile performance was found.** TiMi's GDC 2026 Delta Force session lists a speaker whose portfolio includes CoD Mobile (R3 S23 already cites it) | [P~ GDC schedule] |

### 1.4 Player experience

- **Protected early success:**
  - new players fight **bots for their first ~10 levels** before meeting real players;
  - Activision framed this as a low-pressure space for newcomers;
  - critics found bot matches less interesting [S~ Android Central, Dot Esports, GamesRadar "Why is COD Mobile so easy?"].
- **"Copy what works"**: Activision's VP of Product for mobile, Matt Lewis, at GDC 2025:
  - Activision's own earlier mobile attempts (a premium game, CoD Heroes) failed;
  - the team took many ideas from PUBG Mobile and Free Fire;
  - quote: "if 80 % of your roadmap consists of original ideas, you're doing something wrong" [S~ ×3 reports of the talk].
- **Ranked mode:**
  - unlocks at level 7 (2020) [P~ Activision blog]; level 10 by 2025 [S~];
  - a ranked series spans about two battle-pass seasons;
  - rewards are cosmetic, by final rank [S~].

### 1.5 Retention and monetization

| item | fact | source |
|---|---|---|
| Battle pass | free track for everyone + premium track for COD Points. Historically **50 tiers**: Season 11 (2020) premium 220 CP, 12-tier bundle 520 CP, 50-tier bundle 1,850 CP | Activision support [P~]; [S~ GINX] |
| Season cadence (2026) | S1 Jan 14 → S2 Feb 11 → S3 Mar 18 → S4 Apr 22 → S5 May 27 → … → S9 Oct 14. **28 days, then a steady 35 days per season** (May 27 → Oct 14 = 140 days / 4 seasons [A]) | callofduty.com season posts [P~] |
| Gameplay items on the free track | each 2026 season puts its **new weapon on the free track**: LC10 (S1), MX Guardian (S3), DP27 (S4, tier 21 per a guide) | callofduty.com [P~]; [S~] |
| "Not pay-to-win" vs criticism | the anger is mostly about **price and chance**, not power. The first Mythic (Fennec, 2020) was sold through a **Lucky Draw whose price rises with each try** (from 30 CP), plus paid upgrades to full Mythic. **Power complaints are narrower but real**: a paid barrel attachment (Branson), a paywalled vehicle (Tachikoma ATV), the Mythic AS-VAL ("pay-to-win by a margin") | [S~ Charlie Intel, Game Rant, mobilematters, EssentiallySports] |
| Revenue | Activision: **> $3 billion** global revenue (June 2023). AppMagic at the 5th anniversary: **≈ 390 M downloads**, **$2.4 B gross / $1.7 B net** (no third-party Android stores or web shops), 3–4.5 M downloads a month, spending flat since late 2021. Sensor Tower: > $1.5 B by early 2022 | [S~ mobilegamer.biz data digest, Sensor Tower] |

### 1.6 What CoD Mobile teaches «هيبة الصحراء» (mapped to existing recommendations; nothing repeated)

| lesson | effect on the plan | class |
|---|---|---|
| Sprint = hold the stick forward (Activision). The drag-lock is a PUBG / R6 Mobile pattern | **Fix R1's attribution.** R1-02 (run gate 0.80 / exit 0.62) is exactly CoD Mobile's model. R1-04's lock for riding rests on PUBG + R6 Mobile only, and V-research_move's collision with the gallop trigger still has to be resolved | correction |
| Assist is a **visible, player-chosen mode with a scope limit** (Simple fire, limited auto range) | supports R4-R5 (dignified difficulty) and R2-12 (make help visible) over silent help. It does **not** justify auto-attack for melee (R2 already rejects it) [J] | supports existing |
| Thermal policy: step the target fps down on a fast temperature rise; first lever = foliage LOD | for the web, with no thermal API: use the frame-time trend as the thermal proxy (R3), and add **scatter density + LOD distance** to tier `low`, our "foliage" lever (A1 §6 measured that `low` cuts neither triangles nor CPU). Implement it **after** fixing the dynamic-resolution bug V-research_perf found (steady 30/45 fps read as overload) | needs_adaptation (supports R3 F1 / A1) |
| Frame-rate cap separate from graphics; high fps gated per device and mode | supports R3 F1 (cap + 30 fps battery mode). Add the rule "never offer a rate the device was not measured to hold" [J] | supports existing |
| Modular download (1.6 GB first install, rest optional) | our lazy chapter chunks are the web form of this. Nothing new to do beyond R3 C1 / X1 | confirms existing |
| Measured: −29 % fps in 10 min on a 2026 flagship | add a **10–15 min soak** to the test list, reporting **minute-1 vs minute-10 p50/p95 frame time** on a real mid-range Android (and an older iPhone) | new test |
| Haptics: experimental, hardware-gated, on hit dealt/taken | consistent with R1-14 / R2-13 (Android Chrome only; nothing on iOS web) | confirms existing |
| Bots for the first ~10 levels | the general principle "engineer early success" supports R4-R8 (minute 0) and the existing help ladder. Bots as such do not apply to a single-player story | supports existing |
| Seasonal cadence + free-track weapon | not suitable: a 35-day content treadmill is the live-service model R4 rejects. If cosmetics are ever sold, the clean rule is: **gameplay items free, cosmetics paid, no chance** [J] | not_suitable |
| Lucky Draws (escalating price) + paid attachments | even "cosmetic" chance items now draw a **PEGI 16 default (June 2026)** and **Australian M**; attachments erode the "cosmetic-only" line. **R4-R13 stands** | confirms R13 |

---

## 2. Wuthering Waves on phones: the performance case

Engine and studio:
- Kuro Games; a **heavily customised Unreal Engine 4** (outside observers say 4.26) [S~ AUTOMATON column].
- In Epic's developer interview, Kuro's CEO and producer **Solon Li** explains why they chose **deferred shading even on mobile**: "traditional Forward Rendering can lead to a rapid increase in shader variants", which raises maintenance cost [P~ unrealengine.com].

### 2.1 Timeline

| date / version | event | source |
|---|---|---|
| min spec (guides) | iOS: iPhone 11+ (iOS 13), 12 GB storage; recommended iPhone 13+. Android: Snapdragon 835 / MediaTek G71-72, Android 7.0; recommended Snapdragon 8 Gen 1 / Gen 2 / Gen 3 | [S~ Beebom, MeinMMO; official sheet not seen] |
| 2024-05-23 launch | Kuro's day-one list: "lags, freezes, frame rate drops, device overheating, blurry graphics, crashes, or force quits". Emergency patch; advice to lower graphics; compensation; an apology letter PC Gamer counted as "apologises 5 times" | [S~ GamesRadar, PC Gamer ×2, Siliconera] |
| launch week | PC **120 fps option removed**; Kuro (via Discord, relayed) cited glitches in 120 fps mode on PC. Mobile not addressed | [S~ Twinfinite, Gamepressure, MeinMMO] |
| June 2024 (1.1) | **anti-ghost-touch area around buttons widened**; "further optimization for mobile users will be done in future versions"; mobile controller support | [S~ Sportskeeda, quoting the developer note] |
| 2024-08-15 (1.2) | 120 fps back, **PC only**, for named GPUs (RTX 30/40, RX 6000/7000); Lock-on Priority setting (Movement / Camera / Distance); device-specific model fixes | [S~ Beebom, Progameguides, GuildJen] |
| 2025-07-28 | Vulkan option for some Android devices | [S~ community tech-help site] |
| 3.0 (2025) | frame generation on high-end mobile chipsets | [S~] |
| **2026-04-30 (3.3)** | "proprietary **frame generation** for smoother play on **mid-range devices**", plus expanded resource clean-up and download options. Kuro's pre-launch overview also claimed lower power use | [P~ gamespress press release; Gematsu] |
| **June 2026 (3.4, Cyberpunk crossover)** | community reports of **significant mobile performance drops and thermal throttling**; "high-end Android and iOS processors exhibit steep thermal curves and localized frame-rate drops" in the new map; no official optimisation patch at the time | [S~ Notebookcheck ×2] |
| **2026-08-20 (3.6)** | "underlying development improvements designed to enhance performance across all supported platforms by **switching the programming language used for development**". Language not named. One guide claims ≈ 10 fps gains in targeted scenes | [P~ press release]; [S~] |
| measured power | GSMArena: **8 Gen 3 draws 8.4 W in WuWa, 8 Elite 5.3 W** (−37 % [A]), and the 8 Elite runs cooler. Wccftech: 8 Elite Gen 5 (OnePlus 15) **5.13 W, 42.3 °C peak** | [R~ GSMArena, Wccftech] |
| defaults | a player reports WuWa **defaulted to 30 fps / medium on an iPhone 15 Pro**. Guides recommend Medium/Medium/30 fps on phones for heat and battery | [S~] |

### 2.2 What it teaches (for a three.js / WebGL2 game) [J unless marked]

1. **Ship conservative defaults; earn the higher tier with measurement.**
   - Kuro had to cut a frame-rate option after launch and spend goodwill on compensation.
   - For us: unknown devices start at `low`/`medium` with a 30/60 cap, and are promoted only after a measured micro-benchmark (R3 D1).
   - The owner's iPhone 15 Pro Max proves nothing for this rule.
2. **A content drop is a performance event.**
   - 3.4 regressed high-end phones two years after launch.
   - For us: give each chapter a scripted budget gate covering draw calls, triangles, skinned count, texture MB and **WebGL program count**, run on every content merge.
   - The **P3 desert merge is the first such event** (42 assets, alpha-blended foliage).
   - A1 already measured ch4 at **222k of 250k triangles**, so headroom is small.
   - Emulated runs give relative numbers only; label them so.
3. **Shader-variant growth is a known mobile cost.**
   - Kuro chose its renderer partly to contain it.
   - In WebGL2, every material permutation is a separate program compile and a first-use hitch.
   - Add "count of compiled programs per chapter" to the gate above. Pre-warm the programs (A1 P3).
4. **Expect thermal decay within minutes, even on flagships.**
   - 8.4 W (WuWa on 8 Gen 3) is above what phones sustain [K: typically ~3–5 W].
   - Test with a soak (§1.6), not a 60-second capture.
5. **Touch hygiene matters at scale.** Kuro patched "ghost touches" by widening dead areas around buttons. Our K-12 check (≥ 44 px buttons, ≥ 8 px gaps) is the right guard. Keep it in the regression set.
6. **Not transferable:**
   - **frame generation** (native, needs platform support and motion vectors, adds latency);
   - **Vulkan selection**;
   - **DLSS**.
   - All three are NATIVE-ONLY or engine-level. Class: not_suitable.
7. **Script-layer CPU cost:**
   - 3.6 changed the development language for performance.
   - For us, A1 measured that the main thread is **not** the bottleneck at ×4 throttling, so this is low priority.
   - Revisit only if real-device telemetry shows long main-thread tasks.

---

## 3. Diablo Immortal: performance and scalability on phones

| item | fact | source |
|---|---|---|
| Engine | NetEase's in-house **Messiah** engine (PBR, normal mapping, GPU particles; NetEase × Qualcomm optimisation partnership) | [S~ MeinMMO, GamerBraves] |
| Minimum spec, alpha → launch | technical alpha: Snapdragon 710 / Adreno 616, 2 GB, iPhone 8 / iOS 12. **Launch: Snapdragon 660 / Exynos 9611, Adreno 512 / Mali-G62 MP3, 2 GB RAM; iPhone 6s+** (Blizzard support now lists iOS 13+) | [S~ Windows Central]; [P~ Blizzard support] |
| Frame rate on phones | **30 / 60**; **60 refused per device** ("High FPS is not available for this device" on a Pixel 9 Pro); **no 120 on mobile**. PC: uncapped / 30 / 60 / 120 | [S~ Blizzard forum, GosuNoob]; PC [P~ Wccftech Q&A, PCGH] |
| **"Device Load" bar** | the settings screen shows a bar for "how much of the device's capacity the current settings will use". Guides: 60 fps or image sharpening push it to medium/high, and the phone heats up and drains the battery faster | [S~ Sportskeeda, Gamepressure, Dot Esports] |
| Overheating | player forum reports (overheating "even with every setting at its lowest"); Blizzard support covers stutter and crashes, not heat | [S~ forum]; [P~ Blizzard support] |
| Lights and shadows | GDC 2023 (Hao Wu, NetEase): **dynamic multiple lights and shadows within memory and performance limits, for broad device compatibility**. This confirms V-research_perf's correction of R3 | [P~ GDC Vault listing] |
| High end | Android: **hardware ray tracing via Vulkan ray query**, a visibility buffer, and a dynamic TLAS that holds only models within the character's active radius | [P~ developer.android.com story] |
| Touch combat | skills **auto-aim (usually at the nearest enemy); hold a skill button to aim it manually**; some skills charge while held (Wyatt Cheng: "charge-up skills"). Reviewers: "some of the best feeling virtual analog sticks and buttons" (Game Informer); TechRadar noted there is no way to target individual enemies. **Finger fatigue after 3–4 h beta sessions** was one reason for adding PC | [S~ Wikipedia]; [S~ TechRadar quoting Cheng]; [R~ Game Informer, Digital Trends]; [S~ 4Gamer interview] |

**What it teaches us** [J]:
1. **Show a load meter in the quality menu.**
   - Show it next to the existing low/medium/high, driven by the tier's measured cost from the R3 D1 micro-benchmark, plus the frame cap.
   - Zero frame cost: settings UI only. Effort S once D1 exists. Class: needs_adaptation.
   - It also gives players an honest reason to accept 30 fps on hot phones.
2. **Refuse 60 fps where the phone cannot hold it,** instead of offering it and dropping frames. On the web we cannot keep a device allowlist, so gate it on the measured benchmark and the long-term frame-time trend.
3. **Lowering the floor before launch is engineering work, not luck.** Both DI and CoD Mobile reach 2 GB-RAM phones.
   - Our ~15 MB of assets and WebGL2 are not the risk.
   - **GPU texture memory (50.7 MB RGBA8, measured by R3) and tab kills on iOS** are the risk. That makes R3 X1 (KTX2) the floor-lowering item.
4. **Auto-target + hold-to-override** matches our soft-lock direction (R1-09, R2-08). No new item.
5. **Hardware RT / visibility buffer:** NATIVE-ONLY, not suitable.

---

## 4. Re-check of the weak game claims flagged by the verifiers

Result key:
- **now_supported**: a primary source, or ≥ 2 independent reputable outlets reporting direct observation, agrees.
- **still_unsupported**: only fan or single-secondary sources, or nothing found.
- **refuted / corrected**: the evidence contradicts the claim.

All evidence was seen as search excerpts (Limits).

| # | claim (where) | result | evidence | effect |
|---|---|---|---|---|
| 1 | CoD Mobile has a drag-onto-marker sprint lock (R1 key finding 3, R1-04) | **refuted** for CoD Mobile | Activision's controls post: "Joystick Sprint: sprint forward by keeping the on-screen Joystick in the forward position" [P~]. No CoD Mobile drag-lock found | re-attribute |
| 2 | PUBG Mobile sprint lock | **now_supported** | push the stick further out to a sprint icon, release, keep sprinting until the next movement input [S~ Prima, PocketGamer]. The same pattern is on Ubisoft's official R6 Mobile help page [P~] | R1-04 keeps 2 sources |
| 3 | WuWa: Moving / Combat Camera Correction toggles; Lock-on Priority (1.2) | **now_supported (secondary)** | toggles named in ≥ 2 settings guides; 1.2 adds Lock-on Priority = Movement Direction / Camera Direction / Distance [S~ Progameguides] | R1-05 / R1-09 rationale OK |
| 4 | WuWa: combat camera correction **off by default on PC** | **still_unsupported** | guides disagree on recommended values; none states the shipped default | drop "default off" |
| 5 | HI3: Evade ≈ 1 s cooldown; Ultimate Evasion 1.5 s Time Fracture / 20 s cooldown | **still_unsupported** (fan level only) | Houkai 3rd wiki "Cooldown is around 1s"; HoYoLAB community guides give 20 s / 1.5 s for one Valkyrie; per-character | direction only |
| 6 | Genshin run ~5.32 / sprint ~6.8 m/s | **still_unsupported** | no m/s measurement found. The KQM library measures distance per frame; I also searched the teammate clone of the KQM TCL (`repos/vrc/TCL`, 2022-10-23) myself and found no m/s values [S-git] | remove the numbers or keep them as [S~, unverified] |
| 7 | Minecraft walk 4.317, sprint 5.612, horse 4.86–14.57 | **now_supported, corrected** | walk/sprint consistent across sources; horse range usually **4.74–14.23 b/s** (14.57 = one calculator's theoretical max) [S~] | mount ÷ sprint = **0.84–2.54×** [A: 4.74/5.612; 14.23/5.612] |
| 8 | "Every reference puts mounts at ≥ 1.5× top on-foot speed" | **refuted** | #7: Minecraft's slowest horses are slower than sprinting | keep D's 1.67× as judgement |
| 9 | Oceanhorn 2: lock-on only while holding the shield; attacking breaks it | **now_supported** | ≥ 4 reviews (GamingTrend, Nintendo World Report, PSU, Gaming Nexus) [R~]. Caveat: those reviews cover Switch/PS5; the PS5 version added an explicit lock-on | pattern OK |
| 10 | AC Origins "follow road" on mounts | **now_supported** | PC Gamer describes auto-follow on the road; Steam threads (hold A); Mirage and Shadows (1.2.0 update) have the same feature [S~/R~] | pattern OK |
| 11 | BOTW spur / RDR2 spur | **BOTW now_supported (fan wikis, consistent); RDR2 still_unsupported** | spurs = horse stamina stars; A to spur up to full gallop [S~ Zelda Dungeon / Zelda Wiki]. RDR2 not found | — |
| 12 | Fortnite HUD Layout Tool: per-button size/position (+ opacity) | **size/position now_supported; opacity still_unsupported** | guides ×2 + Epic creator docs on touch-control layouts [P~/S~]; opacity only in one blog | R1-10 OK |
| 13 | Sky / HI3 HUD customisation | **Sky partly supported; HI3 still_unsupported** | Sky's official help: one- or two-handed mode, flip sides, camera invert, vibration [P~ thatgamecompany helpshift]. **No button-layout editor found** | soften "Sky HUD options" |
| 14 | "Every studied mobile action game puts dodge on a dedicated button" (R1/R2) | **corrected** (the verifier was right) | DI uses dash skills (§3). WuWa: PC binds a single Dash/Dodge input; mobile layout fully customisable [S~ Phandroid]; no explicit mobile dodge-button source | keep for the 3 melee games only |
| 15 | WuWa "dash button" | **still_unsupported** (no explicit mobile source) | see #14 | — |
| 16 | PGR: Matrix at most once per 15 s | **still_unsupported** | appears only in an **older revision** of the grayravens.com glossary; the current glossary does not state it [S~] | drop the number |
| 17 | ZZZ: gold = parry/assist possible, red = cannot be parried | **now_supported, nuanced** | ≥ 4 guides + a HoYoLAB post [S~]. Nuances: red also shows when **Assist Points run out**; red attacks can still be **perfect-dodged** | R2-06 mapping "red = step aside" still fits |
| 18 | WuWa: yellow ring marks parryable attacks | **still_unsupported** | one guide family ("glowing rings / yellow circles") [S~] | direction only |
| 19 | WuWa: Extreme Evasion → bullet time + Dodge Counter; Vibration Strength break gauge | **now_supported (secondary)** | Siliconera, Sportskeeda, Game8, Twinfinite guides agree [S~] | R2-03 / R2-09 rationale OK |
| 20 | Sekiro: red 危 + sound for perilous attacks; players said the kanji hides the pose | **now_supported** | PC Gamer guide + wikis; Steam threads and mods that recolour or remove the kanji [S~] | R2-06 OK |
| 21 | Infinity Blade: block (wears out) < dodge < parry (longest stun) until the foe "breaks" | **now_supported** | reviews: "parrying makes this last longer than the other choices"; shield has limited uses; Epic's IB3 page: "until you break them, forcing them into a stunned state" [R~ / P~ epicgames.com] | R2-09 OK |
| 22 | Diablo Immortal hold-to-aim | **now_supported** | Wikipedia (auto-aim at the nearest enemy, hold to aim manually) + Cheng on charge-up skills + Apple listing "skill aiming sensitivity" [S~/P~] | — |
| 23 | CoD Mobile Simple/Advanced modes | **now_supported** | Activision 2019 [P~] (§1.1) | — |
| 24 | Pascal's Wager: touch commands "lock up"; parry + dodge too much for touch | **now_supported** (still **n = 1 game**) | TouchArcade, Pocket Tactics; Digital Trends and Polygon said a controller was effectively required [R~] | keep as one cautionary example |
| 25 | Sakurai: hit-stop freezes both fighters; the victim vibrates | **now_supported, extended** | Source Gaming translation of Famitsu vol. 490: grounded = side to side, aerial = up and down; **amplitude starts large and shrinks over the freeze frames**; hurtbox stays static [S~ fan translation of a primary column] | backs V-research_combat's "decaying per-frame alternation" |
| 26 | Smash: a 15 % move = 10 frames in Smash 4, 15 in Ultimate (R2 §4) | **refuted (Smash 4)** | SmashWiki: 15 % → 10 f (Smash 64), 8 (Melee), **9 (Brawl / Smash 4)**, **15 (Ultimate)**; Ultimate formula ⌊(d·0.65+6)·…⌋ [S~] | 15 f = 250 ms at 60 fps [A]; it still does not support R2-01's ms values |
| 27 | Woods et al. 2015: simple RT 213–231 ms, n = 1,469 | **now_supported** | Frontiers in Human Neuroscience 9:131 (PMC4374455): mean 231 ms, **213 ms corrected for hardware delay**; ages 18–65 [P~] | R2's reaction-cue arithmetic stands |
| 28 | Agawi touch latency ~50–120 ms | **now_supported, dated** | TouchMarks (Sept 2013): iPhone 5 **55 ms**, iPhone 4S 85 ms, Galaxy S4 114 ms, others 114–123 ms [R~ MacRumors, iMore] | 2013 hardware; modern phones likely lower [J] |
| 29 | Bailey & Miyata: 412 games, 0–56 %, mean 14 %, median 10 % | **now_supported** | Springer chapter abstract: 412 of 825 entries; mean 14 % (95 % CI 13–16 %), median 10 %, SD 13 % [P~] | — |
| 30 | GameAnalytics: median D1 ≈ 22 %, D7 < 4 %, D30 < 1 % | **now_supported (secondary summaries of the PDF)** | median D1 ≈ 22 %; D7 3.4–3.9 %; D30 0.68–0.79 %; top 10 %: ≈ 40 / 12 / 4 % [S~ gamedevreports, investgame listing] | — |
| 31 | Ascarza, Netzer & Runge: easier → more engagement and retention, **fewer purchases** (R4) | **corrected** | 300,000+ players, 12 weeks. Easier play "significantly **decreases purchases in the specific round played**" but "lower difficulty levels result in a significant **increase in customer spending both in the short and long run**" [P~ Columbia WP Dec 2023; IJRM 2025] | R4-R5 even stronger |
| 32 | FTC vs HoYoverse $20 M | **now_supported** | FTC, 2025-01-17: proposed settlement; no loot-box sales to under-16s without parental consent; disclose odds and exchange rates; COPPA [P~ ftc.gov] | — |
| 33 | Diablo Immortal not released in Belgium / Netherlands because of loot-box law | **now_supported, nuanced** | an Activision Blizzard statement to Eurogamer cited the "current operating environment for games in those countries"; the explicit loot-box link came from an unofficial support-agent post [S~ ×5] | — |
| 34 | Brazil under-18 loot-box ban, March 2026 | **now_supported, scope corrected** | Law 15.211 (ECA Digital) signed 2025-09-17, in force **2026-03-17**. Bars paid loot boxes in **games accessible to minors** (broader than "sales to under-18s"); ANPD fines up to R$ 50 M; Decree 12,880/2026 [P~ gov.br; S~ PC Gamer, academic paper] | — |
| 35 | Australia: M minimum for paid chance items, R18+ for simulated gambling | **now_supported** | from 2024-09-22. **M is advisory** (no legal sale restriction); R18+ is legally restricted [P~ classification.gov.au, minister releases] | — |
| 36 | PEGI 16 default for paid random items from June 2026 | **now_supported** | announced 2026-03-12; applies to newly submitted games from June 2026; may be PEGI 18; NFT / blockchain → PEGI 18 [S~ Osborne Clarke, Reed Smith, Lewis Silkin; P~ EU BIK PDF] | — |
| 37 | Diablo Immortal $110 k → $300–600 k to max a character | **now_supported (as community estimates)** | Bellular $110 k (£87,568); ShiftYourCarcass / BullHorn7 $300–600 k; Shroud "$500 k". Not official figures [S~ VGC, GamesRadar, TweakTown] | — |
| 38 | Battlefront II: most-downvoted Reddit comment (600 k+); paid currency pulled hours before launch | **now_supported** | Guinness ≈ 668 k (other counts 678–683 k); DICE GM Oskar Gabrielson switched off all in-game purchases on 2017-11-16, hours before launch [S~ ×6] | — |
| 39 | Dungeon Keeper: UK ASA ruled the "free" ad misleading | **now_supported** | ASA adjudication (July 2014): the email omitted significant information about timers and IAP; no fine; F2P ads not banned outright [P~ asa.org.uk] | — |
| 40 | MENA: > 75 % say Arab portrayal matters; 57 % would consider quitting | **75 % now_supported; 57 % still_unsupported** | Niko Partners × Saudi Esports Federation, **1,225 GCC players, Dec 2023** [P~ Niko; S~ Arab News]. The 57 % figure was not found | cite 75 % only |
| 41 | Monument Valley: $5.86 M / 2.44 M sales in **year 1**, "net per sale" | **figures supported; "year 1" and "net" unsupported** | ustwo's Jan 2015 infographic: $5,858,625 from 2,440,076 sales, period unclear; MV2 ≈ $10.4 M from ≈ 3.5 M sales in year 1 [S~ MacRumors, MCV, ustwo] | write "≈ $2.40 gross per sale over the infographic period" |
| 42 | Wordle 300 k → 2 M+ after the share grid | **now_supported, with R4's causality caveat** | NYT (Jan 3, 2022): 90 players (Nov 1) → 300 k+ (Jan 2); "over 2 M a week later" is secondary; the share button came mid-December after players typed emoji grids by hand [S~ Wikipedia, NPR] | V-retention's transfer caveat stands |
| 43 | Celeste: renamed from "Cheat Mode"; assisted save marker removed | **rename now_supported; marker removal still_unsupported** | Vice quoting Thorson ("judgmental"); a Steam user says the marker shows only while Assist is on. No source says it was removed [S~] | drop "marker removed" |
| 44 | PUBG Mobile: > 22,000 device models, > 55 % low-end | **now_supported (single trade-press interview)** | PocketGamer.biz interview with engine lead Fan Zhang + GDC 2023 listing ("multi-level optimization strategy") [P~/S~] | — |
| 45 | Sky "auto-scales resolution and detail" | **still_unsupported (promotional only)** | Apple editorial only; a GDC 2026 talk on Sky's dynamic environment lighting exists, no details seen | colour, not evidence |
| 46 | Diablo Immortal: "lights and shadows are always restricted on mobile" (R3) | **refuted as read** | the talk is about **shipping** multiple dynamic lights and shadows within limits [P~ GDC listing] | confirms V-research_perf #33 |
| 47 | Genshin: cascades cached and staggered (near 4 every frame, far 4 every ≤ 8 frames) | **partly supported** | Unite Seoul 2020 slides (reuploaded): "did not use the usual 4 cascades, instead we used **up to 8 cascades**", with more overhead. The caching and update cadence is not seen in excerpts [S~ docswell / SlideShare reupload] | keep as [S~] |

**Tally of the 47 rows:**

| result | rows | count |
|---|---|---|
| now supported | 2, 3, 7, 9, 10, 17, 19–25, 27–30, 32–39, 42, 44 | 27 |
| still unsupported | 4, 5, 6, 15, 16, 18, 45 | 7 |
| refuted or corrected in substance | 1, 8, 14, 26, 31, 46 | 6 |
| split (one part supported, one not) | 11, 12, 13, 40, 41, 43, 47 | 7 |

---

## 5. Corrections to hand to the synthesis (wording only, unless noted)

1. **R1 key finding 3 / R1-04 / R1 tables:** "PUBG Mobile and CoD Mobile add a sprint lock" → "**PUBG Mobile and Rainbow Six Mobile** add a drag-to-lock sprint. **CoD Mobile uses hold-forward auto-sprint** (Joystick Sprint), the same model as our run gate."
2. **R1 Genshin speeds (5.32 / 6.8 m/s):** no measurement found. Mark [unverified] or remove from the target table.
3. **R1 mount ratio:** Minecraft horses span 0.84–2.54× sprint. "≥ 1.5× everywhere" is false; D's 1.67× stays as judgement.
4. **R1 "Sky / HI3 HUD options":** Sky offers one- or two-handed and flip modes, not a layout editor. HI3 is unverified.
5. **R2 §4 Smash:** Smash 4 = 9 frames for a 15 % move (Ultimate 15). Do not cite Smash for R2-01's millisecond values.
6. **R2 Sakurai:** add "the vibration amplitude decays over the freeze". This specifies V-research_combat's per-frame alternation fix.
7. **R2 PGR:** drop "≤ once per 15 s".
8. **R2 ZZZ:** add "red also means no Assist Points left; red blows can still be perfect-dodged".
9. **R3 Diablo Immortal shadows:** as V-research_perf #33 says. The **Genshin** cascade caching cadence stays [S~].
10. **R4 Ascarza et al.:** spending rose overall; only per-round purchases fell.
11. **R4 Monument Valley:** "gross per sale over the Jan-2015 infographic period", not "year 1 net".
12. **R4 MENA:** keep 75 % (Niko × SEF, 1,225 GCC players, Dec 2023); drop or flag 57 %.
13. **R4 Celeste:** keep the rename; drop "marker removed".
14. **R4 Brazil:** "games accessible to minors", in force 2026-03-17. **Australia:** M is advisory, R18+ is legal.
15. **New test (from §1.3, §2.2):** a ≥ 10-minute soak on a real mid-range Android and an older iPhone, reporting minute-1 vs minute-10 p50/p95 frame time and the chosen tier. The verifiers' finding that GPU timer queries are unavailable on phones means CPU-side frame time only.
16. **New gate (from §2.2):** a per-chapter budget gate on every content merge, including the **WebGL program count**, run first on the P3 desert merge.
17. **New UX item (from §3):** a "device load" meter in the quality menu, driven by the D1 micro-benchmark. Zero frame cost.

None of 15–17 adds a per-frame cost. 15 and 16 are tooling and process; 17 is settings UI.

---

## 6. Limits

- **No page was opened.** All web evidence comes from search-engine excerpts, because `blog.activision.com` and `mobilegamer.biz` failed DNS and the session rule says to stop trying further hosts. An excerpt can omit context. Where the excerpt quoted the page, I relied on the quote.
- **No device measurements by me.** The device numbers (Android Authority, GSMArena, Wccftech) are the outlets' own tests.
- Not found, and therefore not claimed:
  - a TiMi or Activision talk on CoD Mobile performance or combat feel;
  - CoD Mobile TTK or aim-assist mechanics;
  - Kuro's official 1.1–2.x mobile patch notes in full;
  - the language WuWa 3.6 switched to;
  - WuWa's official mobile spec sheet;
  - Diablo Immortal's official frame-rate device list;
  - any public retention data for CoD Mobile.
- Fan wikis and guides are used only where no primary source surfaced, and are labelled [S~].
- Prices, season structures and device lists change by season. Each fact here carries its date where the source gave one.

---

## 7. Sources

**Call of Duty: Mobile**
- Activision, Getting a Grip on the CoD Mobile Controls (2019): https://blog.activision.com/call-of-duty/2019-10/Getting-a-Grip-on-the-Call-of-Duty-Mobile-Controls
- Activision support, requirements: https://support.activision.com/cod-mobile/articles/call-of-duty-mobile · updates (v35.0 download size): https://support.activision.com/fi/cod-mobile/articles/call-of-duty-mobile-updates · COD Points and loot: https://support.activision.com/cod-mobile/articles/cod-points-and-loot-in-call-of-duty-mobile
- Activision IR launch release (Unity): https://investor.activision.com/node/32841 · Wikipedia: https://en.wikipedia.org/wiki/Call_of_Duty:_Mobile
- Samsung developer blog, CoD Mobile × TiMi power/thermal: https://developer.samsung.com/galaxy-gamedev/gamedev-blog/cod.html
- Season 10 patch notes (official account; vibration): https://devtrackers.gg/cod-mobile/p/1a05b029-call-of-duty-mobile-season-10-patch-notes-live-now
- 120 fps: https://dotesports.com/?p=317819 · https://www.esports.net/news/mobile-games/cod-mobile-120-fps · graphics tiers: https://www.sportskeeda.com/esports/codm-guide-best-graphics-settings-for-call-of-duty-mobile-to-avoid-lag-and-stuttering · sensitivity/gyro: https://www.sportskeeda.com/esports/cod-mobile-best-gyroscope-sensitivity-settings
- Measured: Android Authority, Exynos 2600 overheating (CoD Mobile BR test): https://androidauthority.com/samsung-exynos-2600-overheating-3677429/
- Reviews: https://www.destructoid.com/reviews/review-call-of-duty-mobile/ · https://gamerant.com/call-of-duty-mobile-review/ · https://www.androidcentral.com/call-duty-mobile-first-mobile-game-ive-fallen-love
- Bots for newcomers: https://www.gamesradar.com/why-is-cod-mobile-so-easy · https://dotesports.com/call-of-duty/news/activision-addresses-bots-and-hackers-in-call-of-duty-mobile · https://www.androidcentral.com/does-call-duty-mobile-have-bots
- GDC 2025 (Matt Lewis): https://mobilegamer.biz/gdc-2025-activision-on-launching-call-of-duty-mobile-copy-what-works/ · https://gamingonphone.com/news/activision-mobile-vp-of-product-shares-copy-what-works-approach-behind-cod-mobile-success · https://wnhub.io/news/other/item-47377
- 2026 seasons: https://www.callofduty.com/blog/2026/01/call-of-duty-mobile-season-1-2026-frozen-abyss-battle-pass-events · https://www.callofduty.com/blog/2026/02/call-of-duty-mobile-season-2-lunar-charge · https://callofduty.com/blog/2026/03/call-of-duty-mobile-season-3-2026-paranoia · https://www.callofduty.com/blog/2026/04/call-of-duty-mobile-season-4-2026-eternal-prison · https://www.callofduty.com/blog/2026/05/call-of-duty-mobile-season-5-2026-revenge-the-boys · https://www.callofduty.com/blog/2026/10/call-of-duty-mobile-season-9-vampires-werewolves
- Battle pass S11 (2020) prices: https://www.ginx.tv/en/?p=8819 · Ranked: https://blog.activision.com/call-of-duty/2020-01/Introducing-Ranked-Mode-to-Call-of-Duty-Mobile · https://www.fragster.com/call-of-duty-mobile-ranked-mode-guide-ranks-points-and-reset-system-2025/
- Mythic / P2W criticism: https://www.charlieintel.com/call-of-duty-mobile/cod-mobile-fans-furious-by-overpriced-mythic-fennec-gun-64096/ · https://gamerant.com/call-duty-mobile-fennec-lootbox-upset/ · https://mobilematters.gg/cod-mobile/cod-mobile-players-fume-branson-attachment-pay2win · https://www.essentiallysports.com/esports-news-call-of-duty-mobile-as-val-has-a-new-mythic-variant-with-custom-optics
- Revenue: https://mobilegamer.biz/data-digest-call-of-duty-mobile-squad-busters-zenless-zone-zero-numbers-sea-market-update-more/ · https://sensortower.com/blog/call-of-duty-mobile-shoots-past-usd1-5-billion-in-lifetime-player-spending/
- Sprint lock elsewhere: https://primagames.com/tips/pubg-mobile-how-sprint · https://www.pocketgamer.com/playerunknowns-battlegrounds/pubg-for-mobile-cheats-and-tips-essential-tips-to-master-touch-screen-controls · https://ubisoft-mobile.helpshift.com/hc/en/45-rainbow-six-mobile/faq/2266-how-do-i-automatically-run-sprint-lock
- Mobile FPS UX (2016): https://www.gamedeveloper.com/game-platforms/ux-deep-dive-painful-reality-of-building-fps-experiences-on-mobile-part-1 · console aim assist (BO7 notes): https://www.callofduty.com/patchnotes/2025/11/call-of-duty-black-ops-7-preseason-patch-notes

**Wuthering Waves**
- Launch: https://gamesradar.com/games/action-rpg/new-open-world-genshin-competitor-wuthering-waves-offers-players-compensation-as-it-reiterates-commitment-to-take-performance-concerns-seriously · https://pcgamer.com/games/rpg/developer-of-the-latest-anime-gacha-hit-apologises-5-times-for-launch-issues-in-a-single-letter-and-doles-out-in-game-treats-like-candy · https://pcgamer.com/games/rpg/new-gacha-hotness-wuthering-waves-is-suffering-from-some-catastrophic-launch-issues-despite-making-a-big-splash-on-twitch · https://www.siliconera.com/kuro-game-working-on-fixes-for-wuthering-waves/ · https://www.siliconera.com/kuro-games-will-greatly-optimize-wuthering-waves/
- 120 fps removed and restored: https://twinfinite.net/news/wuthering-waves-removes-120-fps-option/ · https://www.gamepressure.com/newsroom/wuthering-waves-wuwa-without-120-fps-on-pc-there-is-a-good-reason/zd6e0b · https://beebom.com/wuthering-waves-120-fps-1-2-version-devs · https://progameguides.com/wuthering-waves/custom-lock-on-and-120fps-are-coming-to-wuthering-waves-1-2/
- 1.1 ghost touch: https://sportskeeda.com/esports/wuthering-waves-1-1-early-patch-notes-new-features-changes-optimizations · https://www.sportskeeda.com/esports/wuthering-waves-addresses-ghost-touch-issues-mobile-controller-issues-custom-keybinding-features · 1.2 notes: https://guildjen.com/wuwa-version-1-2-in-the-turquoise-moonglow-patch-notes
- Requirements and settings: https://beebom.com/wuthering-waves-system-requirements · https://mein-mmo.de/en/wuthering-waves-system-requirements-for-ios-android-and-pc-in-detail,1129530 · https://progameguides.com/wuthering-waves/best-settings-for-wuthering-waves/ · https://videogames.si.com/guides/wuthering-waves-best-iphone-ipad-settings-120-fps
- Engine: https://www.unrealengine.com/developer-interviews/exploring-the-post-apocalyptic-charm-of-asg-open-worlds-in-wuthering-waves · https://automaton-media.com/en/column/even-from-a-developers-perspective-wuthering-waves-use-of-unreal-engine-is-borderline-perverse-a-ue4-game-decked-out-in-custom-technology/ · Epic interview: https://store.epicgames.com/news/wuthering-waves-interview-kuro-games-launch-struggles-future-plans
- Later versions: https://sites.google.com/view/wuwa-tech-help/news (Vulkan, community) · 3.3: https://www.gamespress.com/Wuthering-Waves-Version-33-Available-Now-as-Second-Anniversary-Celebra · https://www.gematsu.com/2026/04/wuthering-waves-version-3-3-update-reverbs-from-the-end-of-galaxies-launches-april-30 · 3.4: https://notebookcheck.net/wuthering-waves-version-3-4-places-heavy-strain-on-mobile-players.1319209.0.html · 3.6: https://www.gamespress.com/Wuthering-Waves-Version-36-Preview-Introduces-New-Story-Chapters-Reson · https://notebookcheck.net/Wuthering-Waves-version-3-6-release-date-new-Resonators-and-DLSS-4-5-support.1366477.0.html
- Measured power: https://www.gsmarena.com/xiaomi_15_series_ace_gaming_tests_ahead_of_launch_-news-65075.php · https://wccftech.com/oneplus-15-gaming-performance-analysis-with-snapdragon-8-elite-gen-5

**Diablo Immortal**
- Requirements: https://support.blizzard.com/en/article/191842 · https://www.androidcentral.com/can-my-phone-play-diablo-immortal · https://www.windowscentral.com/gaming/pc-gaming/diablo-immortal-pc-android-and-ios-system-specifications
- Engine: https://mein-mmo.de/en/diablo-immortal-netease-details,286226 · https://www.gamerbraves.com/diablo-immortal-netease-reveals-details-on-upcoming-mobile-mmo-to-chinese-media/
- GDC 2023 lights and shadows: https://gdcvault.com/play/1029299/Rendering-Lights-and-Shadows-on · Android ray tracing: https://developer.android.com/stories/games/diablo-raytracing
- Frame rate and Device Load: https://us.forums.blizzard.com/en/diablo-immortal/t/google-pixel-9-pro-performance/5197 · https://www.gosunoob.com/diablo-immortal/60-fps-not-supported-ultra-graphics-not-available/ · https://sportskeeda.com/esports/what-best-settings-get-high-fps-diablo-immortal-pc-mobile · https://gamepressure.com/diablo-immortal/best-settings-mobile/z0feb3 · PC: https://wccftech.com/diablo-immortal-pre-launch-qa-uncapped-frames-on-pc-monetization-tweaks-after-beta-and-more/amp/ · https://www.pcgameshardware.de/Diablo-Immortal-Spiel-62024/Specials/Diablo-Immortal-PC-Download-Test-Tipps-Benchmarks-1396368/
- Heat and support: https://us.forums.blizzard.com/en/diablo-immortal/t/overheating-device/12107 · https://eu.support.blizzard.com/en/article/276850
- Controls: https://en.wikipedia.org/wiki/Diablo_Immortal · https://www.techradar.com/news/why-diablo-immortal-had-to-be-a-mobile-game-first · https://www.gameinformer.com/review/diablo-immortal/the-price-of-playing-with-the-devil · https://digitaltrends.com/gaming/diablo-immortal-mobile-review-impressions · https://www.4gamer.net/games/439/G043978/20220531093/

**Weak-claim re-checks (§4)**
- WuWa settings/combat: https://progameguides.com/wuthering-waves/best-settings-for-wuthering-waves/ · https://www.siliconera.com/how-to-dodge-and-counter-attack-in-wuthering-waves/ · https://sportskeeda.com/esports/how-counterattack-wuthering-waves · https://phandroid.com/2026/07/23/wuthering-waves-on-android-is-this-the-new-king-of-mobile-arpgs/
- HI3: https://houkai3rd.fandom.com/wiki/Combat_system?oldid=8887 · https://www.hoyolab.com/article/16709259 · https://www.hoyolab.com/article/16402915
- Minecraft: https://tynker.com/minecraft/mobs/view/horse · https://cyberpost.co/how-fast-is-a-minecraft-player/ · Genshin: https://library.keqingmains.com/evidence/general-mechanics/movement-and-physics
- Oceanhorn 2: https://gamingtrend.com/reviews/driftwood-oceanhorn-2-knights-of-the-lost-realm-review/ · https://www.nintendoworldreport.com/review/55343/oceanhorn-2-knights-of-the-lost-realm-switch-review · https://psu.com/reviews/oceanhorn-2-knights-of-the-lost-realm-ps5-review · AC Origins: https://www.pcgamer.com/uk/stealth-fails-horse-flops-and-fun-with-fire-my-favorite-moments-in-assassins-creed-origins · BOTW: https://www.zeldadungeon.net/wiki/Horse_(Breath_of_the_Wild)
- Fortnite: https://dev.epicgames.com/documentation/en-us/fortnite/developer-customizable-touchscreen-controls-in-fortnite · https://www.sportskeeda.com/fortnite/how-change-controls-fortnite-mobile · Sky: https://thatgamecompany.helpshift.com/hc/en/13-sky-beta/faq/401-how-do-i-access-the-utility-settings-menu-how-do-i-change-my-game-settings/
- PGR: https://grayravens.com/wiki/Guides/Glossary · ZZZ: https://www.hoyolab.com/article/30591942 · https://www.oneesports.gg/zenless-zone-zero/orange-flashes-red-flashes/ · https://www.sportskeeda.com/esports/zenless-zone-zero-zzz-assist-counter-guide · Sekiro: https://www.pcgamer.com/sekiro-guide/ · Infinity Blade: https://www.epicgames.com/infinityblade/en-US/game-info/infinity-blade-iii · https://www.theregister.co.uk/2010/12/10/review_game_infinity_blade/?page=3
- Pascal's Wager: https://toucharcade.com/2020/01/22/pascals-wager-review/ · https://pockettactics.com/pascals-wager/review · Sakurai: https://sourcegaming.info/2015/11/11/thoughts-on-hitstop-sakurais-famitsu-column-vol-490-1/ · Smash: https://ssbwiki.com/Hitlag
- Woods et al.: https://pmc.ncbi.nlm.nih.gov/articles/PMC4374455 · Agawi: https://www.macrumors.com/2013/09/21/iphone-5-touch-screen-twice-as-fast-as-android-touch-screen/ · https://www.imore.com/iphone-5-touchscreen-latency-measured-found-be-25-times-faster-closest-android-device
- Bailey & Miyata: https://link.springer.com/chapter/10.1007/978-3-319-66715-7_65 · GameAnalytics: https://gamedevreports.substack.com/p/gameanalytics-mobile-and-pc-game · Ascarza et al.: https://business.columbia.edu/sites/default/files-efs/citation_file_upload/ascarza_netzer_runge_2023-12-04.pdf · https://business.columbia.edu/research-brief/digital-future/easier-games-more-revenue
- FTC: https://ftc.gov/business-guidance/blog/2025/01/level-tips-businesses-ftcs-settlement-genshin-impact-developer-hoyoverse · BE/NL: https://www.engadget.com/diablo-immortal-loot-box-laws-belgium-netherlands-141234104.html · https://www.pcgamer.com/uk/diablo-immortal-wont-be-released-in-belgium-or-the-netherlands-because-of-loot-boxes/
- Brazil: https://www.gov.br/mj/pt-br/assuntos/noticias-1/mjsp-pede-a-anpd-que-monitore-jogos-eletronicos-com-caixas-de-recompensa-que-nao-implementaram-verificacao-de-idade/NotaTcnican55.pdf · https://www.pcgamer.com/gaming-industry/brazils-president-has-signed-a-ban-on-selling-loot-boxes-to-minors-as-part-of-a-larger-online-child-safety-law · Australia: https://www.classification.gov.au/about-us/media-and-news/news/new-classifications-for-gambling-content-video-games · https://minister.infrastructure.gov.au/rowland/media-release/new-mandatory-minimum-classifications-gambling-games-content · PEGI: https://www.osborneclarke.com/insights/games-loot-boxes-get-16-plus-age-rating-europe-under-pegi-overhaul · https://www.reedsmith.com/articles/pegi-launches-interactive-risk-categories-overhauls-age-ratings-for-loot-boxes-in-game-spending-and-communication-features/
- Diablo Immortal costs: https://www.videogameschronicle.com/news/maxing-out-a-diablo-immortal-character-could-reportedly-cost-up-to-110000 · https://www.gamesradar.com/diablo-immortal-fans-estimate-fully-levelling-a-class-could-cost-six-times-more-than-previously-thought · https://www.tweaktown.com/news/86654/diablo-immortal-demands-500-000-to-fully-upgrade-character/
- Battlefront II: https://gamespot.com/articles/star-wars-battlefront-2-reddit-post-receives-over-/1100-6454919/ · https://techcrunch.com/2017/11/16/hours-before-launch-ea-strips-micro-transactions-from-star-wars-battlefront-ii/ · Dungeon Keeper ASA: https://www.asa.org.uk/rulings/electronic-arts-ltd-a14-258907.html
- MENA: https://arabnews.com/node/2567682 · https://substack.nikopartners.com/p/the-future-of-gaming-in-mena-3-understanding · Monument Valley: https://www.macrumors.com/2015/01/15/monument-valley-ios-sales/ · https://mcvuk.com/business-news/monument-valley-2-sells-3-5m-and-brings-in-10m-revenue-over-first-year/ · Wordle: https://en.wikipedia.org/wiki/Wordle · https://npr.org/2022/01/12/1071840091/wordle-word-game-tips · Celeste: https://www.vice.com/en/article/celeste-assist-mode-change-and-accessibility
- PUBG Mobile scale: https://www.pocketgamer.biz/pubg-mobile-co-developer-discusses-optimising-unreal-for-thousands-of-phone-types · https://gdcvault.com/play/1028709/LIGHTSPEED-STUDIOS-Developer-Summit-PUBG · Sky: https://apps.apple.com/us/story/id1465180456 · https://gamedev.net/news/994-dynamic-environment-lighting-in-sky-children-of-the-light-gdcrewind-gdc2026/ · Genshin Unite 2020: https://www.docswell.com/s/UnityJapan/KWRPQ5-210617-unity-dojo20211mihoyozhenzhongyi
