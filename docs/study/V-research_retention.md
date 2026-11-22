# V-research_retention: adversarial check of R4 (experience, retention, monetization)

Reviewer role: try to refute `study/R4-experience-retention-monetization.md`. This is the study phase, so I only read and measured. I did not change the game, deploy anything, call any Higgsfield tool or generate assets. Date: 2026-11-21.

- **My workspace:** `/home/user/lw/verify_research_retention` (made with `mkws.sh verify_research_retention`). I made no edits in it. I only read code and ran small scripts outside it.
- **Raw files I fetched:** `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/repos/vrr/`
  - `bcd/`: MDN browser-compat-data `main` (package 8.1.10): `Navigator.json`, `PushManager.json`, `Notification.json`, `CanvasRenderingContext2D.json`.
  - `webkit/`: WebKit `main`: `ResourceLoadStatisticsStore.{cpp,h}`.
- **R4 cites no code repositories**, so there was no LICENSE or last-activity check to repeat.

**Labels**

| label | meaning |
|---|---|
| **[C]** | read by me in our code, in my copy (file:line) |
| **[M-V]** | measured by me: a command and its output |
| **[S-git]** | a primary source I read myself through raw.githubusercontent.com (MDN BCD, WebKit source) |
| **[K]** | my prior knowledge, **not re-fetched in this session**. It is a pointer, not evidence |
| **[U]** | could not be re-verified here |
| **[J]** | my judgement |

**Limits of this check (read first)**
- **WebFetch failed DNS** for `dl.ifip.org`, `business.columbia.edu` and `investgame.net`. Following the session rule, I stopped trying more web hosts after those three.
- **WebSearch** returned "budget used up" on my first query. The limit of 200 per turn is shared by all agents.
- So **none of R4's web-sourced facts could be re-opened**. That covers benchmarks, the Columbia study, legal items, backlash cases, MENA surveys, Monument Valley, Wordle and Celeste: all are status [U].
  - Where I know something relevant, I mark it [K] and do not count it as verification.
  - Re-opening them needs those hosts allowed in the session network settings, or a new search budget.
- Everything in our code, the live 401 behaviour, the MDN compat data and the WebKit source I checked myself.

---

## 0. Verdict

**R4's direction holds. Its code facts reproduce, its anti-monetization stance (R13) is robust, and R1 (analytics first) and R8 (fix minute 0) are the right top priorities. But several of its numbers say more than the evidence supports.**

1. **Overstated replay surface.** "432 flag combinations" collapses to **120 distinct ending recaps** and **6 distinct verdict scenes** [M-V].
2. **Overstated reuse.** "Checkpoints already exist at every beat" is really **one rolling checkpoint slot** [C].
3. **A broken inference.** The "~4 sessions → D1 caps completion" argument treats sessions as if they were days.
4. **Ambitious targets on a mismatched baseline.** The KPI targets (≥ 40 % finish, ≥ 25 % next-day return) are set against a Steam baseline with a different denominator. They sit above the web-portal bar R4 itself quotes.
5. **A legal claim to correct.** The analytics design says "no personal data", but a persistent install ID is pseudonymous personal data under EU law [K].

**What changes in the plan:**
- **R3:** impact high → medium; effort S → M.
- **R4 (share card):** should follow R8, not run alongside it.
- **R14:** needs a WebKit storage caveat.
- **R2:** targets should start as floor/goal pairs.
- **R1:** needs a privacy design.

Nothing R4 recommends would hurt frame time on phones, except possibly R12 (ads; see §3).

---

## 1. Item-by-item results

### 1a. Measured / code claims (re-checked in my copy)

| # | R4 claim | result | evidence |
|---|---|---|---|
| 1 | `net.js` is a stub: status `'offline'`, every method empty, 12 lines | **confirmed** | [C] `game/src/core/net.js` 1–12 (`checkpoint() {}, flag() {}, complete() {}`) |
| 2 | Saves exist only in localStorage | **confirmed** | [C] `core/save.js:11` key `hs1899.save.v1`, `commit()` uses `localStorage.setItem` |
| 3 | 5 choices (3, 2, 2, 3, 3 options) + 2 optional acts → 432 combinations | **arithmetic confirmed; as a replay surface, overstated** | [C] `ch2.js:258`, `raid.js:619`, `ch4.js:333`, `ch5.js:434,444`; `sawWolfPrint` `ch1.js:435`; `leftRifle` `ch5.js:273,317`. See §2.1 |
| 4 | End screen discards play time and retries (`void stats;`); strings `ui.recap.time/retries` exist unused; stats recorded at `director.js:407,452` | **confirmed** | [C] `ui/menus.js:214`; `strings.ui.ar.js:25–27` (also an unused positive `retries0`); `director.js:407` (`retries += 1`), `:452` (`playSeconds += dt`, not counted while paused: `loop.js:41`) |
| 5 | Recap leaves out the raid choice | **partly correct** | [C] There is no raid line (`story.ar.js:1109–1123`: ration / water / wolf / rifle / haybah only). But `raid === 'spare'` adds +1 to the haybah score (`ch5.js:429`), so the raid **is** reflected in the haybah line, just not named |
| 6 | Per-defeat help: telegraph +0.2 s, foe poise −20 %, one attacker, +0.4 s gaps; help is session-only | **confirmed** | [C] `combat.js:97` (`helpTele 0.2, helpPoise 0.2, helpGap 0.4`), `:105` `helpMap` "(session)", `:152–155` (help>0 → one attacker), `:503` (defeat → +1); header comment `:17–18` "remembered per id for the session, shown nowhere" |
| 7 | Hint ladders 25/50 s and 45/90 s | **confirmed**, one detail | [C] `objectives.js:15` `chapter >= 3 ? [45,90] : [25,50]`. Chapter **numbers** are used, so the raid (no. 7) also gets 45/90 s, not only ch3–5 |
| 8 | Driver chapter times sum to 24.1 min; story chapters average 3.9 min | **arithmetic confirmed**, caveat | [C] `docs/DESIGN.md` headings 93–140: 0.7+3.3+4.2+3.8+4.6+3.6+3.9 = 24.1; 23.4/6 = 3.9. This is a **bot** ("human-like driver") and so a lower bound. DESIGN.md:16 itself says "~27 min" and ENV-FACTS says 25–30 min |
| 9 | First rifle ≈ 7 s; longest dead time per chapter ≤ 66 s | **confirmed** | [C] `DESIGN.md:94`; `STATE.md:372` (rifle at 7 s), `:404` (46/54/50/66 s) |
| 10 | "Checkpoints already exist at every beat" (the basis for «جرّب طريقًا آخر», effort S) | **overstated** | [C] `save.js:33` `cp: { beat, thirst, sips, flags }` is **one slot**, overwritten at every beat start (`director.js:228`). Past beats' snapshots are not kept. See §2.2 |
| 11 | Anonymous visitors get 401 | **confirmed and wider than stated** | [M-V] `curl` anonymous GET at 18:44 UTC: `/` 401, `/index.html` 401, `/favicon.png` 401, **`/cover.jpg` 401** (JSON body, Cloudflare). The page's `og:image` is that cover (`app/public/index.html`). So WhatsApp, X and iMessage link previews get no title and no image either; see §2.6 |
| 12 | A random install ID already exists | **confirmed** | [C] `save.js:30` (`id`), kept across `reset()` (`save.js:77`) |

### 1b. Web-platform claims (re-checked against primary data)

| # | R4 claim | result | evidence |
|---|---|---|---|
| 13 | iOS: Web Push and badges only for Home Screen web apps | **confirmed** | [S-git] BCD `PushManager` safari_ios 16.4: "Notifications are supported in web apps saved to the home screen"; `Navigator.setAppBadge` safari_ios 16.4: "Badging is supported for web apps saved to the home screen"; `Notification`: "undefined, unless the page is a web app saved to the home screen. **The app's manifest must have a non-default `display` value**" |
| 14 | (R4: "Android browser push was not verified") | **now checked** | [S-git] BCD `PushManager` chrome_android = Chrome 42 (mirror). Push works in Android Chrome **without** installing. `setAppBadge` is **not** supported on Chrome Android |
| 15 | (implied by R4's PWA reminder in §8) | **gap** | [C] `app/public/` has **no web app manifest and no service worker** (`index.html` only has `apple-mobile-web-app-capable`). An iOS reminder therefore needs a manifest with `display: standalone`, a service worker and a push sender (VAPID keys plus a server endpoint). That is effort M, not a line item |
| 16 | R4 (share card): Web Share API + canvas, RTL | **feasible, with fallbacks** | [S-git] BCD `navigator.share` with **files**: Safari 14 / iOS 14, Chrome Android 76; **Firefox Android: no files** (text and URL only). Canvas `direction` works in Safari 9+. A "save image" fallback is needed. Inside an iframe, `allow="web-share"` would be needed (Higgsfield embedding unknown) |

### 1c. Sourced claims (R4's web sources): none could be re-opened here

| # | claim | status | reviewer notes |
|---|---|---|---|
| 17 | Bailey & Miyata: 412 games, completion 0–56 %, mean 14 %, median 10 % | [U] | Plausible [K]. **Denominator caveat:** Steam achievement percentages are relative to Steam owners/players of mostly long, paid games. They are not "starters" of a free web game, so "40 % ≈ 4× the Steam median" compares different populations (§2.4) |
| 18 | Xbox 2009: ~30 % did not finish | [U] | Not decision-relevant |
| 19 | GameAnalytics: median D1 ≈ 22 %, D7 < 4 %, session 5–6 min | [U] | R4 itself took these from search summaries (its limits section). The session-length figure is a **cross-genre** median dominated by casual games. See §2.3 for why the inference built on it fails |
| 20 | Ascarza, Netzer & Runge: 300k+ players, 12 weeks, easier → more engagement and retention, fewer purchases | [U] | Even if exact, it is a freemium game whose difficulty gates spending. Transfer to a 24-min action story that **already** has automatic help is directional only. R5 is cheap, so it is still worth doing, but "has only upside" is judgement |
| 21 | FTC $20M (HoYoverse); Diablo Immortal not in BE/NL; Brazil March 2026; Australia M / R18+; PEGI 16 from June 2026; EU CPC real-money prices | [U] | Matches my prior knowledge in outline [K]. **R13 does not depend on the details**: "no gacha, no paid randomness, no virtual currency" stands even if one item is off. One nuance [K]: Brazil's law (ECA Digital) targets loot boxes in games aimed at, or likely to be accessed by, minors, which is broader than "sales to under-18s" |
| 22 | Backlash cases (Diablo Immortal $110k–600k, Battlefront II 600k+ downvotes, Dungeon Keeper ASA, Resin, Choices) | [U] | Anecdotes; consistent with my prior knowledge [K]; not decision-critical |
| 23 | MENA: > 75 % say Arab portrayal matters; 57 % would consider quitting; 94 % mobile; ≈ $2B in 2024; Saudi > half | [U] + **inconsistency** | The summary says "Saudi Arabia more than half **of it** (2024)". R4's body (§3.7) says Saudi had over half of MENA-3 revenue **in 2023**. The summary also hardens "would consider whether to stop playing" into "would consider quitting" |
| 24 | Monument Valley: $5.86M / 2.44M sales; $10.4M / ~3.5M; MV3 on Netflix | arithmetic **confirmed**; source [U] | 5.86 / 2.44 = 2.40; 10.4 / 3.5 = 2.97. §5.1 calls $2.40 "net revenue per paid sale", but whether the $5.86M is net and includes Forgotten Shores IAP was not checked. Use it as a range, not a precise "net" figure |
| 25 | Wordle 300k → 2M+ after the share grid | [U] + **transfer overstated** | See §2.5 |
| 26 | Celeste Assist Mode (renamed, marker removed) | [U] | Not decision-critical. The principle (opt-in, non-shaming) is sound [J] |

### 1d. Recommendations: fit to a web game on phones

| rec | verdict | note |
|---|---|---|
| R1 analytics | **confirmed as priority #1; fix the privacy claim** | §2.7. Batch events and send them with `navigator.sendBeacon` / `fetch(keepalive)` at beat boundaries and on `visibilitychange`. That costs nothing per frame [J] |
| R2 KPIs | **overstated targets** | §2.4 |
| R3 paths screen | **impact high → medium, effort S → M** | §2.1, §2.2, §2.8 |
| R4 share card | **keep, but schedule after R8** | §2.5, §2.6 |
| R5 dignified difficulty | **confirmed fit** | Two additions: (a) reset the persisted help on a new journey and in «تحدٍّ», or a skilled replay inherits help; (b) a difficulty setting must reach every assist system, not only `combat.js`: الثبات ladder, rifle tolerance, wolf QTE, thirst. S → S–M |
| R6 knowledge collections | **confirmed fit** | Content-heavy (M is fair). Depends on long-lived local state (§2.9) |
| R7 «السالفة» resume card | **confirmed** | Cheap; already proposed in `docs/PLAYTEST-NOTES.ar.md:1025`. Valid even if §2.3's arithmetic is wrong |
| R8 minute 0 | **confirmed, and more urgent** | §2.6 |
| R9 monetization ladder | **direction confirmed** | Revenue arithmetic omits VAT and fees (§2.10). Payment methods (mada, Apple Pay, STC Pay) are unresearched; R4 admits this |
| R10 «ليلة سهيل» | **needs-experiment is right** | No push channel reaches non-installed iOS players (item 13), so reach depends on outside channels. Local saves may be gone after months (§2.9) |
| R11 choice stats | **confirmed** (depends on R1) | — |
| R12 portal ads | **add a phone-memory test** | [J] A video ad over a live WebGL context with ~15 MB of assets is an iOS tab-reload risk on mid-range phones. Show ads only on the chapter-load screen, with the renderer idle. The test must include "tab reloads during or after an ad" |
| R13 no gacha etc. | **confirmed, robust** | Holds on identity and audience grounds even with every legal detail [U] |
| R14 no cloud saves now | **confirmed with a caveat** | §2.9 |

---

## 2. Details of the problems

### 2.1 "432 combinations" overstates the replay surface [M-V, C]
- How the inputs collapse:
  - The two ch5 word choices (3×3) and the raid (2) feed one clamped score: `haybah = clamp((raid==='spare'?1:0) + {a:2,b:1,c:-1}[r1] + {a:-1,b:2,c:0}[r2], 0, 4)` (`ch5.js:429–447`).
  - Over the 18 raid × r1 × r2 combinations, haybah takes only 5 values. Their counts are 0:5, 1:4, 2:4, 3:2, 4:3 (my script).
- **Distinct ending recaps:** ration 3 × water 2 × wolf 2 × rifle 2 × haybah 5 = **120**.
- **Distinct verdict scenes:** the words level (low ≤ 1 / mid 2 / high ≥ 3) × whether جابر rides in (gaveWater) = **6** (`ch5.js:519–522`).
- Other differences are line-level: the stare length `max(5, 8 − 0.6·hb)` s, an inch of blade when hb ≤ 1, the r1/r2 replies, and consequence shots.
- **Why it matters for R3:** a flowchart that lights "untaken branches" will show, honestly, that most branches merge within a scene. Telltale-style "illusion of choice" criticism is the risk [J]. The paths screen is still worth building, but as a **6-ending / 5-crossroads** view, not a "432 paths" promise.
- Correction: say "5 crossroads, 120 ending recaps, 6 verdict scenes".

### 2.2 «جرّب طريقًا آخر» is not "S effort on existing checkpoints" [C]
- `save.data.cp` is a single snapshot of the last beat start. Replaying from "the beat where the choice was made" needs three things:
  - (a) storing a flag/thirst/sips snapshot **per choice beat**, or rebuilding one from the final flags;
  - (b) rules for flags that must not double-count: the code already guards one case. `ch5.js:429–430` reads `raid`, not `haybah`, "a ch5 replay would count it twice";
  - (c) a decision on what the ending shows after a partial replay.
- The director's `startChapter(n, beatId)` path does exist (`director.js:375`, `main.js:48`), so entry at a beat is not the hard part.
- Also, replaying ch2's ration choice shows its consequence in ch2, but the new ending recap only after ~20 more minutes (ch3 → raid → ch4 → ch5).
- Effort: **M**, not S.

### 2.3 The "~4 sessions → D1 caps completion" inference does not hold [J on R4's sources]
- R4's summary: "a typical mobile player needs about 4 sessions". R4's §3.1: "if only ~22 % come back the next day … a story that needs four visits will lose most players before ch5".
- Three flaws:
  1. **Sessions are not days.** Mobile players often play several sessions a day. A 4-session story can be finished on day 0, so next-day retention (D1) does not cap it.
  2. **The 5–6 min session figure is a cross-genre median** (casual-heavy), taken from a summary of a summary. Story and action players self-select longer sessions; R4 concedes this in the body but not in the summary.
  3. **24.1 min is a bot's time.** Humans take ~27–30 min (DESIGN.md:16, ENV-FACTS).
- The **conclusion still holds**: re-entry (R7) and chapter-end hooks are cheap and correct whatever the numbers. The quantitative argument should go.

### 2.4 KPI targets are ambitious, and the "4× Steam" framing compares different populations [J]
- "≥ 40 % of starters finish (≈ 4× the Steam median)":
  - Steam percentages are relative to owners of mostly long, paid games.
  - Our starters are free web players behind a login. Free players have no sunk cost, which pushes completion **down**; our 27-minute length pushes it **up**. The net effect is unknown.
- R4's own portal benchmark (CrazyGames, "successful titles see 10+ min average play time") implies a 40 % finish rate is above "successful".
  - 40 % finishing a ~27-min story already adds ≈ 11 min to the average play time from finishers alone.
- "Next-day return of non-finishers ≥ 25 %" is above both the cross-genre mobile median D1 (22 %) and the "strong" portal D1 (10–15 %) that R4 quotes.
- Correction: write each target as **floor / goal** (e.g. finish 20 % / 40 %; non-finisher next-day return 10 % / 25 %) and re-base after 2 weeks of R1 data, as R4 already proposes.

### 2.5 Wordle: the causal claim and its transfer are overstated [U + J]
- The share grid coincided with mass-media coverage. Growth in January 2022 had several drivers [K: the NYT feature that reported the 300k figure itself drove traffic].
- More importantly, the mechanism differs. Wordle's card works because **everyone solves the same puzzle that day**, results are comparable, and the loop repeats **daily**.
- A one-time ending card from a 27-min story is shared once, by finishers only. R4's own R2 target is 5 % of finishers.
- "Sharing is the social loop that works for a single-player game" is a generalisation from one viral outlier.
- R4 (share card) is still a cheap, on-identity feature. Impact medium → **low–medium**, and only after §2.6.

### 2.6 The sign-in wall also kills link previews: R8 must come before R4 [M-V]
- `/cover.jpg` (the page's `og:image`) and `/favicon.png` return **401** to anonymous requests.
- Link-preview crawlers are anonymous, so a shared link today shows no title and no image, then a login.
- The share card (R4), the `?ref=share` attribution and any social posting have **near-zero value until R8** provides a public landing page, even a static one with the cover, a trailer and a "play" button.
- Re-order: **R1 → R8 → R2/R3/R5/R7 → R4**.

### 2.7 R1 "no personal data, one random install id" is not accurate under EU rules [K, needs legal check]
- A persistent random identifier is an "online identifier", i.e. pseudonymous personal data under GDPR [K].
- Reading or writing it on the device for analytics falls under ePrivacy Art. 5(3), which covers localStorage as well as cookies. That generally needs consent, unless the setup fits a strict audience-measurement exemption (CNIL-style) [K].
- Saudi PDPL obligations were not researched [U].
- Fixes that keep R1's value:
  - per-session random IDs (not persistent) for funnels;
  - aggregate counters for choices (R11);
  - a short Arabic privacy notice;
  - no third-party SDK by default.
- R1 stays "needs_adaptation", with a privacy design as part of the work.

### 2.8 R3's "time and retries" line can contradict R4's own dignity rule [J]
- R4 invokes Celeste removing its "assisted" marker as exclusionary. Showing «عدتَ إلى المشهد ١٧ مرة» on the ending is that same kind of marker.
- Prefer showing only the time, or the positive `ui.recap.retries0` line when it applies («مضيتَ دون أن تُعيد مشهدًا.»), and nothing otherwise.

### 2.9 R14 (local-only saves): WebKit can delete localStorage of sites the user stops visiting [S-git + K]
- WebKit `main` (`ResourceLoadStatisticsStore.cpp:2898–2917`, `:2955–2980`, windows at `:74–75`) schedules **all script-written storage** of a domain for removal when the user has had no interaction with it within a window of **7 or 30 "operating days"** (days the browser was used).
  - The 7-day window applies when the domain was reached through link decoration from a classified tracker domain (`:1407–1408`, `:2112–2115`).
  - **Exempt** (`:810–818`, `:2960–2966`): home-screen web apps ("standalone application domain") and domains with recent Web Push interaction.
  - Whether Safari turns the general removal mode on is decided by the browser, not this file. [K] WebKit announced a 7-day cap as the Safari default in 2020.
- Consequences:
  - The 24-min story itself is safe: sessions fall within days.
  - **Long-lived** state can vanish for non-installed Safari players: the «تحدٍّ» unlock, R6 collections, R5 persisted help, an R10 player returning a year later, and the R1 install ID (they come back counted as new).
  - Private browsing also discards everything.
- R14 stays "not now". But the R1 test "players switching devices or losing saves" should explicitly count **save loss on return**, and Add-to-Home-Screen becomes a save-safety feature as well as a reminder channel.

### 2.10 Revenue arithmetic omits deductions [J/K]
- $5 × conversion is gross. Saudi VAT (15 % [K]), payment fees (roughly 3–9 % on a $5 card payment [K]) or store fees (15–30 % in a wrapped build [K]) cut net revenue by roughly 20–40 %.
- Scenario A becomes ≈ $120–160/month, not $200. R4's conclusion ("near zero without audience") only gets stronger.

---

## 3. Smoothness on phones (the brief's explicit check)

- None of R1–R11 runs per frame [J].
  - Analytics should batch and send on beat boundaries or `visibilitychange`.
  - The share card is drawn once, on the ending screen.
  - Collections and paths screens are DOM UI outside play.
  - Persisting help is a few bytes in the existing save.
- R12 (portal ads) is the only memory and stability risk (§1d). It should not be tested on the owner's iPhone 15 Pro Max alone: that flagship does not represent mid-range phones (ENV-FACTS).

## 4. What R4 got right (and should not be lost in revision)
- Every code fact except the two nuances in items 5 and 10.
- The honest framing that funnel numbers are targets, not observations.
- Vendor bias was flagged (Tapjoy). The absence of a Saudi loot-box rule was stated as an absence of evidence.
- R13's refusal list fits the identity and the audience, whatever the legal details.
- Prioritising measurement (R1) and minute 0 (R8) over monetization is the right call.
