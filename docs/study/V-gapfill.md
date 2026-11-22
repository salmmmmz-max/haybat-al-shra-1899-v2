# V-gapfill: adversarial review of G-gapfill.md (CoD Mobile, Wuthering Waves, Diablo Immortal, weak-claim re-check)

Reviewer role: try to refute `G-gapfill.md`. Date: 2026-11-21.
Study phase: I changed nothing. I did not edit the game, deploy, call Higgsfield or generate anything. My only local actions were
read-only `grep`/`sed`/`python3 -I` reads of study files, of the source copy (`/home/user/haybat-alsahra-1899/game`) and of the
P3 brief in `/home/user/lw/p3_desert` (read only, nothing written there).

## Labels

| label | meaning |
|---|---|
| **[X~]** | a web search result excerpt I saw myself in this review. Same evidence class as G's [P~]/[S~]: I did not open the page |
| **[L]** | a project file I read myself (path given). Reading code is not a device measurement |
| **[K]** | my prior knowledge, not re-fetched. A pointer, not evidence |
| **[J]** | my engineering judgement |

**Limits.** WebFetch failed DNS for `developer.samsung.com`, `blog.activision.com` and `androidauthority.com`. Under the session rule
I then stopped fetching pages, so every web check below is an independent WebSearch excerpt (about 35 queries). No device was used.
To open the primary pages, the session network settings must allow at least: `developer.samsung.com`, `blog.activision.com`,
`androidauthority.com`, plus G's list (`support.activision.com`, `callofduty.com`, `gamespress.com`, `gdcvault.com`,
`support.blizzard.com`, `unrealengine.com`, `ftc.gov`, `classification.gov.au`).

---

## 0. Verdict

**G is usable after corrections. Its CoD Mobile performance row must be fixed before anyone builds the comparison table on it.**
I checked 48 items: 38 hold (10 of them need a wording fix) and 10 fail, are misattributed, or are mislabelled.
G is careful with labels and limits. Most of its §4 corrections to earlier files hold up (Smash, Minecraft, Ascarza, PEGI, Brazil,
Woods, FTC). It goes wrong in three places:

1. **A number credited to the wrong game (major).** The "Exynos 2600 fell from 113 to 80 fps (−29 %) within 10 minutes" result is
   **from Asphalt Legends, not CoD Mobile**, and it reached us only through a secondary site [X~]. In CoD Mobile, Android Authority's
   3-minute test gave the Galaxy S26+ a 59.9 fps mean against 118.6 fps on the Snapdragon phone. A secondary report says the Galaxy
   is **locked at 60 fps** in CoD [X~]. That is a per-device frame-rate cap, not throttling. The finding appears in G §0.5, §1.3 and
   the §1.6 table, and in the summary's CoD "performance" cell.
2. **A tipster leak labelled as a measured review (major).** The Wuthering Waves figure "8.4 W on a Snapdragon 8 Gen 3 vs 5.3 W on
   an 8 Elite" came from **pre-launch tests by the tipster Digital Chat Station**, relayed by GSMArena in October 2024 [X~]. It is
   not a GSMArena test, yet G labels it [R~] and the summary calls it "Measured". It also says nothing about sustained versus peak
   frame rate, the point §0.5 uses it for.
3. **Wrong facts about our own project (medium).**
   - "P3 desert merge: 42 assets, alpha-blended foliage" is wrong twice. **42 is the credits spent** (15 images + 3 models). The game
     uses 14 of the generated assets, and the brief specifies **alpha-tested** cards [L].
   - "Our K-12 check (≥ 44 px buttons, ≥ 8 px gaps)" does not describe the real check. **K-12 requires strike and guard to be at
     least 56 px, inside the safe area with an 8 px inset, with no overlap.** It has no 44 px rule for all targets and no gap rule
     between buttons [L], and UX-10 (44 px) is still open (A2 R8).

**The soak-test recommendation survives** as engineering judgement: a run of at least 10 minutes on a real mid-range phone, reporting
minute 1 against minute 10. It now rests on Notebookcheck's community reports for WuWa 3.4 and the secondary Asphalt Legends figure,
not on CoD Mobile or the tipster's power numbers.

---

## 1. Findings that would drive the comparison table

| # | G claim (where) | result | evidence I saw | corrected wording for the synthesis |
|---|---|---|---|---|
| 1 | CoD Mobile: "Exynos 2600 phone fell from 113 to 80 fps (−29 %) within 10 minutes" (§0.5, §1.3, §1.6, summary) | **misattributed** | Search over Android Authority's coverage: CoD row = 3-min test, S26+ start 32.0 °C, max 36.8 °C, mean 59.9 fps; Xiaomi 17 Ultra 118.6 fps [X~ androidauthority.com/samsung-exynos-2600-overheating-3677429]. "The frame rate of the Galaxy S26 Plus is locked at 60fps" in CoD (secondary) [X~]. The 113 → ~80 fps / ~10 min figure is **Asphalt Legends**, via kocpc.com.tw citing AA; AA's own long run is described as a 13-minute Asphalt session [X~ en.kocpc.com.tw/?p=843; androidauthority.com/snapdragon-vs-exynos-gaming-test-2026-3677839] | "CoD Mobile caps frame rate per device: the Exynos S26+ is held at 60 while a Snapdragon flagship gets 120 [secondary]. A sustained drop of about 30 % in 10–13 min was reported for **Asphalt Legends** on the same phone (secondary)." Drop "−29 % in CoD" everywhere. The cap actually *supports* G's rule "never offer a rate the device was not measured to hold" |
| 2 | WuWa: "Measured: 8.4 W on 8 Gen 3 vs 5.3 W on 8 Elite" [R~ GSMArena] (§0.5, §2.1, summary) | **mislabelled** | GSMArena news 65075 (Oct 2024): "In Wuthering Waves, 8 Elite consumes 5.3W, whereas 8 Gen 3 consumes 8.4W". The tests were **run by the tipster Digital Chat Station**, pre-launch, as chip-level figures [X~ gsmarena.com/xiaomi_15_series_ace_gaming_tests_ahead_of_launch_-news-65075.php] | "[S~ tipster, pre-launch, settings unknown] 8.4 W vs 5.3 W." Not usable as "measured". Keep the [K] point that phones sustain only a few watts, and keep Wccftech's OnePlus 15 figure as the only [R~] power number |
| 3 | "CoD Mobile has **no** drag-past-the-rim sprint lock" → R1 claim "refuted" (§0.1, §4 #1, summary) | **overclaimed: absence of evidence, not refutation** | Two of my own searches also found no CoD Mobile sprint lock. Guides list "Joystick Auto-Sprint" and "Always Sprint"; Warzone Mobile has "Auto Sprint Lock" [X~]. The only primary support for hold-forward sprint is Activision's **2019** post [X~ blog.activision.com/…/Getting-a-Grip-on-the-Call-of-Duty-Mobile-Controls] | "No source describes a CoD Mobile sprint lock. Activision (2019) describes hold-forward Joystick Sprint." The **re-attribution of R1-04 to PUBG Mobile and Rainbow Six Mobile is right** (R6M official help page confirmed [X~ ubisoft-mobile.helpshift.com/…/2266]). Change the verdict from "refuted" to "unsupported" |
| 4 | Samsung × TiMi: "lower target fps on a fast temperature rise; bands 0–7; main lever foliage LOD; 3 BR matches" (§0.2, §1.3) | **confirmed, magnitudes missing** | Samsung blog (search excerpt): target **60 → 57 fps**; foliage LOD **1 → 0.8**; frame rate changed first, then temperature trend checked, then CPU/GPU levels reduced; **≈ 7 % higher average fps over 3 BR matches**; temperature **2 °C lower on average, 3 °C at peak**. "Each temperature lies in the range 0~7" (a later GameSDK raised the maximum to 10). Adaptive Performance runs **only on Samsung Galaxy devices** with GameSDK [X~ developer.samsung.com/galaxy-gamedev/gamedev-blog/cod.html; docs.unity3d.com AP Samsung changelog] | Add the magnitudes and label it a **vendor case study on a Samsung-only native API**. The levers were gentle (−3 fps, −20 % foliage LOD) and the gains small (≈ 7 % fps, 2–3 °C). **Web transfer [J]:** rAF on a 60 Hz panel only gives 60 or 30 (120 Hz: 120/60/40/30), so a 60 → 57 step does not exist for us. What transfers is "cut foliage/scatter detail first, on a frame-time trend" plus the 60 cap on 120 Hz Android. That is what G §1.6 already recommends, so the recommendation stands; only the "step the target down" headline needs changing |
| 5 | WuWa: "PC 120 fps removed at launch, back in 1.2 for named GPUs (RTX 30/40, RX 6000/7000)" → lesson "ship conservative defaults" (§0.3, §2.1, §2.2-1) | **reason misread; GPU list unverified** | Kuro (via Discord, relayed): "the game occasionally **glitches in 120 fps mode** on PC"; one excerpt says the option was missing on PC *and* mobile. The 1.2 list Beebom shows is CPU-based (i5-1240P, 12500H…); "RTX 30/40" not seen [X~ twinfinite.net/news/wuthering-waves-removes-120-fps-option; beebom.com/wuthering-waves-120-fps-1-2-version-devs] | The removal is evidence of **frame-rate-dependent bugs**, not heat or performance. The lesson that fits it is "test gameplay logic at every frame rate the game can reach" [J]. That applies to us: until the 60 cap ships, our loop runs at the display rate, up to 90–120 Hz on Android (A1 §7.2) [L]. **Add a 120 Hz run to the combat/movement acceptance checks.** Keep "conservative defaults" as judgement, supported by the 3.4 regression and the launch issues, not by the 120 fps removal |
| 6 | "Pending P3 desert integration (**42 assets**)", "42 assets, **alpha-blended** foliage" (§0.3, §2.2-2) | **wrong (project facts)** | `docs/assets-p3-jobs.json` `_note`: "Spent: 15 images + 3 models = **42 cr**". Entries used in game: 5 ground textures (incl. rockface), 5 vegetation sprites + 1 horizon strip, 3 models = **14**. The brief: "sprites as **instanced alpha-tested cards** … one atlas, one material" [L /home/user/lw/p3_desert/docs/assets-p3-jobs.json; …/docs/briefs/P3-DESERT.md §"What to build" 2]. The owner's "42 رصيدًا" means 42 credits | "P3: 14 new assets (5 ground textures, 6 sprites incl. horizon, 3 decimated models), 42 credits." Foliage = alpha-tested cutout cards. The budget-gate idea stands. Note the cost profile [J]: alpha test (`discard`) defeats hidden-surface removal on tile-based GPUs, so measure fragment cost at 844×390. This is not blending overdraw |
| 7 | "Our K-12 check (≥ 44 px buttons, ≥ 8 px gaps) is the right guard [against ghost touches]" (§2.2-5) | **wrong (project facts)** | `tools/accept_combat.cjs` header + lines 124–161: K-12 = 844×390, 667×375, 568×320, 390×844, ± notch insets; «اضرب»/«صدّ» **≥ 56 px**, **inside the safe area with an 8 px inset** (`b.x0 >= ins.l + 8` …), **no overlap** with each other, the stick zone, pause, poise bar, objective, prompt pill [L]. A2 R8: UX-10 (≥ 44 px for all targets) is **open** [L] | Kuro's fix widened **dead zones between buttons**. K-12 checks overlap only, so it does not guard that. Proposal [J]: extend K-12 with a minimum gap (for example ≥ 8 px) between adjacent touch targets and the 44 px floor for every interactive element (closes UX-10) |
| 8 | DI: "Finger fatigue after 3–4 h beta sessions was one reason for adding PC" [S~ 4Gamer] (§3, summary) | **unsupported** | Not found. Blizzard's own developer blog gives the **deciding factor as players running the mobile game in emulators anyway** [X~ news.blizzard.com/en-us/article/23797159/making-diablo-immortal-for-pc]. One reviewer with repetitive-strain injuries welcomed PC [X~] | Use Blizzard's stated reason. Keep "finger fatigue" only as an unverified [S~] note, or drop it |
| 9 | CoD revenue: "> $3 B (Activision, 2023); AppMagic ≈ 390 M downloads, $2.4 B gross" (§1.5, summary) | **$ confirmed; 390 M not found and conflicting** | $3 B = lifetime to **30 June 2023**, Activision Q2-2023 report (some outlets say "consumer spending") [X~ pocketgamer.biz; tweaktown]. AppMagic $2.4 B gross / $1.7 B net, excluding third-party Android stores and web shops [X~ pocketgamer.biz]. Activision announced **1 billion downloads** at the 5th anniversary (Nov 2024) [X~ engadget; pocketgamer.biz]. 390 M not seen | Give "≈ 1 B downloads (Activision, Nov 2024)" next to any AppMagic estimate, or drop 390 M. The scope gap (stores AppMagic does not track) explains part of the difference [J] |
| 10 | WuWa 3.4: "made high-end phones throttle in the new map" (summary) | **overstated in the summary** | Notebookcheck (10 Jun 2026): "**community reports** point to significant mobile performance drops and thermal throttling"; no device tests in the excerpt [X~ notebookcheck.net/…3-4-places-heavy-strain…1319209.0.html] | "Community reports relayed by Notebookcheck say…". G's body text already says "community reports"; the summary dropped the caveat |
| 11 | WuWa: "Kuro's CEO said they chose deferred shading on mobile to avoid the shader-variant growth of forward rendering" (§2, summary) | **partly** | Solon Li (CEO and producer) is confirmed. The interview's first stated reason is **top-tier visual quality on mobile (SSR, GTAO)**. Shader-variant growth is given as a **maintenance-cost** argument for continuous content [X~ unrealengine.com/developer-interviews/…wuthering-waves] | "Deferred was chosen for visual quality (SSR/GTAO) and to contain shader-variant maintenance cost." G's WebGL "first-use hitch" point is G's own [J] (correct for three.js, backed by A1's program-link measurements), not Kuro's |
| 12 | R3 "Diablo Immortal talk says lights and shadows are always restricted on mobile" → **refuted** (§4 #46, summary) | **verdict wrong** | The GDC 2023 abstract **literally says** "There is always a restriction on the use of lights and shadows in mobile games, due to limited computing ability" [X~ gdcvault.com/play/1029299]. R3 line 113 quotes it verbatim **and** says the talk is about getting multiple dynamic lights within limits [L R3-performance.md:113] | The quote is accurate. The unsupported part is the separate inference "top mobile games avoid dynamic shadows" (V-research_perf #33). Reclassify row 46 from "refuted" to "quote correct, inference wrong" (split). With #3 also applied (row 1 becomes unsupported), the tally is 27 supported / 8 still unsupported / 4 refuted or corrected (rows 8, 14, 26, 31) / 8 split = 47 |

### Items in these rows that hold

| claim | status | evidence [X~] |
|---|---|---|
| CoD: Joystick Sprint = hold the stick forward (2019) | confirmed (old source) | Activision blog excerpt via search |
| CoD: Season 10 experimental vibration on damage dealt or taken, linear-motor devices | confirmed. It was the **2024** 5th-anniversary Season 10; whether it is in the 2026 Season 10 is unknown | devtrackers.gg/cod-mobile/p/1a05b029 |
| CoD: v35.0 (2025-12-08) Android ≈ 1.6 GB, iOS ≈ 3.3 GB | confirmed as **"app size reduced"**, not "first download". Optional HD resources are in App Store text that is not tied to v35 | support.activision.com/…/call-of-duty-mobile-updates; apps.apple.com |
| CoD: 120 fps first on the Xperia 5 II, Multiplayer only | confirmed. "Graphics limited to low/medium" not seen; Activision told Pocket-lint it was not an exclusive | dotesports 317819; pocket-lint |
| CoD: bots for about the first 10 levels | confirmed (secondary). Activision said bots give newcomers "a place to grow, learn, and thrive". The level-10 cut-off comes from player observation | gamesradar; charlieintel; dotesports |
| CoD: Matt Lewis, "if 80 % of your roadmap is original ideas … you're doing it wrong" | confirmed. Also: "core loop 80 % familiar, 20 % mobile-optimised" | mobilegamer.biz; gamingonphone.com |
| CoD: LC10 on the free track in Season 1 2026 | confirmed | callofduty.com/blog/2026/01/… |
| CoD: Mythic Fennec draws start at 30 CP and get dearer each try | confirmed; first-draw odds reportedly 0.08 % | charlieintel; ginx |
| WuWa: day-one issue list, emergency patch, compensation, repeated apologies | confirmed (secondary ×4). Kuro also told players to check "device load" and lower settings | gamesradar; pcgamer; siliconera |
| WuWa 1.1: anti-ghost-touch area around buttons widened | confirmed (secondary; official note not seen) | sportskeeda; siliconera |
| WuWa 3.3: proprietary mobile frame generation "for mid-range devices" | confirmed **as Kuro's press-release claim**; no measured benefit seen | gamespress (30 Apr 2026) |
| WuWa 3.6: development language switched "to enhance performance across all supported platforms" | confirmed **as a claim**. One livestream recap says **JavaScript → C#** (unverified) | gematsu; thephrasemaker recap |
| WuWa defaulted to 30 fps / medium on an iPhone 15 Pro | one forum anecdote (May 2024). G labels it correctly | toucharcade thread 432352 |
| DI: launch min spec SD660 / Exynos 9611, 2 GB, iPhone 6s; alpha SD710 / iPhone 8 | confirmed. GPU named "Mali-G62 MP3" in some outlets and "Mali-G72 MP3" in others; the Exynos 9611 ships a Mali-G72 MP3 [K] | dotesports; windowscentral; androidcentral |
| DI: "Device Load" bar in settings | confirmed **from community guides only** (G says so) | sportskeeda; gamepressure |
| DI: auto-aim at the nearest enemy, hold the button to aim manually, some skills charge | confirmed | Wikipedia gameplay section |
| DI: hardware RT on Android (Vulkan ray query, visibility buffer) | confirmed (TLAS detail not seen) | developer.android.com/stories/games/diablo-raytracing |
| PUBG Mobile: > 22,000 device models, > 55 % low-end (GDC 2023) | confirmed (trade-press report of the talk) | pocketgamer.biz interview |

---

## 2. §4 re-check rows: my spot checks

| G row | G result | my check [X~] | verdict |
|---|---|---|---|
| 26 Smash 4 = 9 frames for 15 % | refuted R2's 10 | Kuroganehammer formula `INT((d/2.6+5)…)−1` → 15 % = 10.77 → 10 − 1 = **9**; SmashWiki sandbox: 9 (Brawl/Smash 4), 15 (Ultimate) | **G holds.** The 9-vs-10 difference is an off-by-one counting convention (150 vs 167 ms) and does not matter for R2-01 [J] |
| 7/8 Minecraft horse 4.74–14.23 b/s; mounts not always ≥ 1.5× | supported / refuted | 0.1125–0.3375 internal = 4.74–14.23 b/s; 14.57 = theoretical max; an in-game test measured 7.81 for a nominal 8.0 | **G holds** |
| 31 Ascarza et al.: spending rose | corrected | "lowering the game difficulty … also increases customer spending … both in the short- and long-run"; 12 weeks, 300 k players. I did not see the per-round decrease in my excerpt; G quotes it from the working paper | **G holds** (main correction) |
| 27 Woods 2015: 231 / 213 ms, n = 1,469 | supported | abstract: "231, 213 ms when corrected for hardware delays", 1,469 New Zealand adults aged 18–65 | **holds** |
| 36 PEGI 16 for paid random items | supported | announced 12 Mar 2026, for games submitted from June 2026; reports conflict on re-rating existing titles (VGC: no; GuruGamer: from Oct 2026) | **holds**. Add the scope caveat |
| 34 Brazil Lei 15.211 | supported, scope corrected | in force 17 Mar 2026; art. 20 bans loot boxes in games aimed at or likely accessed by minors; art. 35 fines up to 10 % of Brazilian revenue, **capped at R$ 50 M per infraction** (a general cap, not a loot-box figure) | **holds** |
| 40 Niko × SEF 75 % | 75 % supported | 1,225 GCC players, Dec 2023. Arab News scopes the > 75 % figure to **Saudi Arabia, UAE and Qatar** | holds. Nit: say "KSA/UAE/Qatar" |
| 41 Monument Valley | "period unclear" | Engadget: $5,858,625 from 2,440,076 sales "as of this past Monday" (12 Jan 2015). The game launched April 2014, so the period is **≈ 9 months from launch** [K launch date] | nit: the period is known. Gross vs net is still open |
| 44 PUBG Mobile 22,000 / 55 % | supported | see §1 | holds |
| tally 27 / 7 / 6 / 7 = 47 | — | recounted from the row lists: correct | holds. With my #3 and #12: 27 / 8 / 4 / 8 (see §1 #12) |

**Internal inconsistencies between G's summary and its file** (nits): the summary says Sky/HI3 HUD is "still_unsupported", but file row
13 says "Sky partly supported" (split). The summary says the Genshin cascades claim is "still_unsupported", but file row 47 says
"partly supported" (split).

---

## 3. Applicability to a WebGL2 game on phones (things G under-flags)

1. **Samsung thermal policy**: native, Samsung-only API; the 60 → 57 fps granularity is impossible under rAF (see #4). Only the
   "foliage first" ordering transfers [J].
2. **The "Device Load" meter** (G §3-1, class needs_adaptation) is fine as UI. But the verifiers established that phones expose **no
   GPU timer queries**, so the meter can only show the D1 micro-benchmark's CPU-side estimate and the chosen cap. It must be labelled
   an estimate, or it gives false precision [J]. DI's bar is probably a per-setting table, not a measurement [J, unverified].
3. **WuWa's language switch** (G §2.2-7): if the recap is right (JS → C#), it concerns a JavaScript layer *embedded in a native app*.
   On iOS such a layer runs without JIT, because third-party apps may not JIT [K]. A browser game runs on Safari's or Chrome's JIT,
   so the lesson does not transfer directly. G's "low priority" conclusion stands for that reason too, not only A1's emulated main-thread
   numbers (A1 §3.2 is CDP-throttling **emulation**, ×4/×6) [L].
4. **"Copy what works"** (G §1.4) is a product-strategy quote, not a player-experience finding. It also conflicts with the owner's
   rule "لا تجعل هدفك تقليد لعبة ناجحة". Use it only to justify **familiar control conventions** (a floating stick, hold-to-run),
   never as a design goal [J].
5. **"R1-02 is exactly CoD Mobile's model"** (G §1.6) is overstated. CoD's Joystick Sprint is first-person and forward-only. Our run
   gate is a magnitude gate in any direction for a third-person character. "The same idea (deflection selects the faster gait)" is
   accurate; "exactly" is not [J].
6. **"Aim assist works only while ADS"** (summary): the 2019 text says "when aiming down sights" and does not say "only". Nit.
7. **"Our ~15 MB of assets and WebGL2 are not the risk on 2 GB phones"** (G §3-3) is untested judgement. Browser-process overhead
   on 2 GB Android is not measured anywhere in the study. Keep KTX2 (X1) as the floor-lowering item and mark the rest as unverified [J].
8. Correctly classed **not_suitable** by G and confirmed: frame generation, Vulkan selection, DLSS, hardware RT/visibility buffer,
   35-day seasons, bot matchmaking.

---

## 4. Corrections to hand to the synthesis (G-specific, in addition to G §5)

1. **CoD Mobile performance cell:** remove "−29 % in 10 min". Write: "per-device frame-rate cap (S26+ held at 60, Snapdragon
   flagship 120, secondary report); TiMi × Samsung thermal case study (vendor, Samsung-only): 60 → 57 fps target and foliage LOD
   1 → 0.8 on a fast temperature rise, ≈ 7 % higher mean fps, −2/−3 °C".
2. **WuWa performance cell:** remove "Measured 8.4 W vs 5.3 W", or label it a tipster leak. The 3.4 throttling is "community reports
   (Notebookcheck)". Frame generation (3.3) and the language switch (3.6) are developer claims with no published measurement.
3. **WuWa 120 fps lesson:** "frame-rate-dependent glitches". Add a test: run combat and movement acceptance at 120 Hz until the cap ships.
4. **P3 facts:** 14 in-game assets (42 credits); alpha-tested cards.
5. **K-12 facts:** ≥ 56 px strike/guard, 8 px safe-area inset, no overlap. Proposed extension: minimum gap between targets and a
   44 px floor for all targets (closes UX-10).
6. **R1 sprint-lock verdict:** "unsupported for CoD Mobile". Re-attribute to PUBG Mobile + Rainbow Six Mobile (unchanged).
7. **DI PC reason:** emulators (Blizzard). "Finger fatigue" is unverified.
8. **CoD downloads:** ≈ 1 B (Activision, Nov 2024); AppMagic covers fewer stores.
9. **R3 Diablo Immortal row (G #46):** "quote correct, inference wrong".
10. **New test, rebased:** the ≥ 10-minute soak stays. Its evidence is judgement plus the WuWa 3.4 community reports and the
    secondary Asphalt Legends figure, not CoD Mobile.

None of these adds a per-frame cost. Items 3 and 5 are test and tooling changes.

---

## 5. Sources opened via search excerpts in this review

- Android Authority (CoD 3-min table; Asphalt): https://www.androidauthority.com/samsung-exynos-2600-overheating-3677429/ · https://androidauthority.com/snapdragon-vs-exynos-gaming-test-2026-3677839 · secondary (Asphalt 113 → 80): https://en.kocpc.com.tw/?p=843
- GSMArena tipster report (WuWa watts): https://www.gsmarena.com/xiaomi_15_series_ace_gaming_tests_ahead_of_launch_-news-65075.php
- Samsung × TiMi: https://developer.samsung.com/galaxy-gamedev/gamedev-blog/cod.html · AP Samsung changelog: https://docs.unity3d.com/Packages/com.unity.adaptiveperformance.samsung.android@2.2/changelog/CHANGELOG.html
- CoD controls: https://blog.activision.com/call-of-duty/2019-10/Getting-a-Grip-on-the-Call-of-Duty-Mobile-Controls · R6M sprint lock: https://ubisoft-mobile.helpshift.com/hc/en/45-rainbow-six-mobile/faq/2266-how-do-i-automatically-run-sprint-lock · WZM settings: https://www.gamespot.com/articles/call-of-duty-warzone-mobile-best-settings-for-controller-and-touchscreen/1100-6522056/
- CoD haptics (S10 2024): https://devtrackers.gg/cod-mobile/p/1a05b029-call-of-duty-mobile-season-10-patch-notes-live-now · v35.0: https://support.activision.com/cod-mobile/articles/call-of-duty-mobile-updates · 120 fps: https://dotesports.com/?p=317819
- CoD business: https://www.pocketgamer.biz/call-of-duty-mobile-passes-3bn-in-lifetime-revenue-half-of-all-engagement-for-the-franchise-is-on-mobile · https://www.pocketgamer.biz/call-of-duty-mobile-hits-one-billion-downloads · https://mobilegamer.biz/gdc-2025-activision-on-launching-call-of-duty-mobile-copy-what-works/ · https://www.callofduty.com/blog/2026/01/call-of-duty-mobile-season-1-2026-frozen-abyss-battle-pass-events · https://www.charlieintel.com/call-of-duty-mobile/cod-mobile-fans-furious-by-overpriced-mythic-fennec-gun-64096/ · https://www.gamesradar.com/why-is-cod-mobile-so-easy
- WuWa: https://twinfinite.net/news/wuthering-waves-removes-120-fps-option/ · https://beebom.com/wuthering-waves-120-fps-1-2-version-devs · https://www.sportskeeda.com/esports/wuthering-waves-addresses-ghost-touch-issues-mobile-controller-issues-custom-keybinding-features · https://www.gamespress.com/Wuthering-Waves-Version-33-Available-Now-as-Second-Anniversary-Celebra · https://www.notebookcheck.net/Wuthering-Waves-version-3-4-places-heavy-strain-on-mobile-players.1319209.0.html · https://www.gematsu.com/2026/08/wuthering-waves-version-3-6-update-lamplight-in-mirage-swords-resolve-in-heart-launches-august-20 · https://thephrasemaker.com/2026/08/07/wuthering-waves-3-6-livestream-summary-new-banners-redeem-codes-more/ · https://www.unrealengine.com/developer-interviews/exploring-the-post-apocalyptic-charm-of-asg-open-worlds-in-wuthering-waves · https://toucharcade.com/community/threads/wuthering-waves-by-kuro-games.432352/
- Diablo Immortal: https://gdcvault.com/play/1029299/Rendering-Lights-and-Shadows-on · https://developer.android.com/stories/games/diablo-raytracing · https://news.blizzard.com/en-us/article/23797159/making-diablo-immortal-for-pc · https://www.wikipedia.org/wiki/Diablo_Immortal · https://dotesports.com/?p=605431 · https://www.windowscentral.com/gaming/pc-gaming/diablo-immortal-pc-android-and-ios-system-specifications · https://sportskeeda.com/esports/what-best-settings-get-high-fps-diablo-immortal-pc-mobile
- Re-check rows: https://kuroganehammer.com/Smash4/Formulas · https://ssbwiki.com/User:CanvasK/Sandbox · https://wiki.sportskeeda.com/minecraft/horse · https://business.columbia.edu/research-brief/digital-future/easier-games-more-revenue · https://pmc.ncbi.nlm.nih.gov/articles/PMC4374455 · https://www.videogameschronicle.com/news/all-games-with-loot-boxes-in-them-will-be-rated-minimum-pegi-16-starting-this-summer · https://www.gov.br/mj/pt-br/assuntos/noticias-1/mjsp-pede-a-anpd-que-monitore-jogos-eletronicos-com-caixas-de-recompensa-que-nao-implementaram-verificacao-de-idade/NotaTcnican55.pdf · https://www.pocketgamer.biz/pubg-mobile-co-developer-discusses-optimising-unreal-for-thousands-of-phone-types · https://arabnews.com/node/2567682 · https://www.engadget.com/2015/01/15/monument-valley-made-5-8-million-over-80-percent-on-ios/
- Local files read [L]: `/home/user/haybat-alsahra-1899/game/tools/accept_combat.cjs` (K-12) · `/home/user/lw/p3_desert/docs/assets-p3-jobs.json` · `/home/user/lw/p3_desert/docs/briefs/P3-DESERT.md` · study files `A1-current-performance.md` (lines 36, 169, 186, 216), `R3-performance.md:113`, `V-research_perf.md` (#16, #33), `A2-current-controls-combat-gameplay.md:429`, `R1-movement-controls-camera.md` (37, 206, 229)
