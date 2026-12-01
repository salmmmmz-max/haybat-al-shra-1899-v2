# Player-experience corrections — 2026-12-01

Repository: https://github.com/salmmmmz-max/haybat-al-shra-1899-v2  
Branch: `review/player-experience-20261201`  
Base: `51f2812ff54b8a269a06f4a64abce565e38bddca` (S1 world entry).

Four bounded corrections from the game review, implemented and verified on an isolated branch. The complete base `game/` tree matched canonical GitHub (`8fe6052330196025b918aa1d47875bfb31461024`). The [machine-readable validation record](player-experience-20261201-results.json) pins the exact source blob IDs tested. These changes do not implement S2/S3; the approved next slice remains in [GDD-P1](../briefs/GDD-P1.md).

## Changes and reasons

1. **A clear way to stop automatic travel.** Active cruise shows `أوقف السير` and explains how to stop once per loaded session. The button handles pointerdown, including a second finger while the first holds steering; that old pointer cannot re-arm cruise on release. Enter/Space and backward cancellation remain. Static run/cruise styling moved into the existing stylesheet, removing runtime style injection. Source: `game/src/ui/touch.js`, `strings.ui.ar.js`, `styles.css`.
2. **An actual world menu.** Main menu saves before stopping the active beat and opens a paused `العالم` title with `أكمل العالم` and settings. Continue preserves day/phase and camel position; the established mounted-save convention returns the player on foot beside the camel. World pause hides `أعد المشهد`. Visibility saves on the title preserve the pre-teardown capture. Story menus and the story-save key stay separate. Source: `systems/world.js`, `ui/menus.js`, `content/world.ar.js`; regression: `tools/check_world.cjs` W13.
3. **Framing the story action.** The mounted Mani collapse uses his world position, not saddle-local coordinates, and a three-quarter camera angle that keeps the neck away from his torso. The chapter-5 verdict frames Dhari and Thamer at their actual meeting, then releases to the existing speaker camera for testimony/replies. FOV, animation timing and actor staging are unchanged. Source: `chapters/ch4.js`, `chapters/ch5.js`.
4. **An accurate ending recap.** Spare/ransom is acknowledged when the raid flag exists; older saves without it gain no invented choice. The rating is labelled `هيبتك في مجلس البئر`. Numeric haybah, save schema, dialogue choices and outcomes are unchanged. Source: `ui/menus.js`, `content/story/c5.ar.js`.

## Verification

All evidence below is included in the linked JSON record; the owner-facing `haybat-v2-changes.html` comparison is delivered with the review.

| Check | Result |
|---|---|
| Existing unit suite, `npm test` | **57/57 passed**, 0 failures/skips, rerun after final source edits |
| Targeted controls/UI scenarios | **16/16 passed**, no page errors |
| Selected world regression | **12 checks passed** across desktop and emulated portrait phone |
| Chapter 4/5 story text and runtime | **4 checks passed**; chapter 5 reached `c5_end`, no unresolved keys/page errors |
| Production UI at 568×320, text scale 1.3 | **Passed**; ending rating scrolls into view, both footer buttons stay on screen, world title has its two actions; no test API present |
| Production static budget and stamps | **Passed**, existing caps unchanged |
| Production scene budgets | **3/3 passed**, with program-count warnings below |
| Final whitespace check | `git diff --check` passed |

The touch scenarios use Chromium CDP touch input, including two actual concurrent touch points. The first run exposed the missing second-finger activation; after the pointerdown correction, the same scenario passed. Coverage includes first-use explanation, Stop, stale pointer events, Enter/Space, backward cancellation, pause, small/large-text and rotated layouts, paused world title, and absent/spare/ransom recaps.

Updated W13 replaces the inherited immediate-restart expectation with the intended world-menu contract. It tests a mounted player after a real sleep/day increment, title pause, settings/back navigation, hidden-page saves, both world copies, Continue restoration and unchanged planted story-save bytes. The wider world run also verified reload and damaged-primary recovery.

Commands, from `game/` (with the existing global Playwright exposed through `NODE_PATH` when needed):

```sh
npm test
node tools/build.mjs --dev
node tools/check_world.cjs --only W3,W5,W6,W7,W8,W9,W12,W13
node tools/check_story.cjs --nobuild --only 4,5
node tools/build.mjs
node tools/gate_budget.cjs --static
node tools/gate_budget.cjs --scenes --only c4_collapse,c5_signal,w1_free --fresh
```

W6 expects the morning established by W5; keep that selection together. The targeted UI scenario results are recorded individually in the JSON; their one-off capture script is not part of the reusable project suite. No full release or physical-device gate is claimed.

## Production measurements

Build stamp: `0.0.0-mx4wfx73`.

| Measurement | Story | World | Existing limit |
|---|---:|---:|---:|
| Boot JavaScript closure, gzip-9 | 334,956 B | 334,583 B | 335,000 B each |
| Entry CSS, gzip-9 | 6,413 B | 6,413 B | Reported separately by this review |
| Boot JavaScript + entry CSS | 341,369 B | 340,996 B | Not the JS-only gate |

The story closure has **44 B headroom** and is 186 B above the gate's 334,770 B historical baseline, within its growth rule. Moving styles removes JS parsing/injection; it does not make those stylesheet bytes disappear. CSS was 6,268 B in the previous platform build. Re-measure after any later boot changes.

| Scene | Draw calls | Triangles | Skinned meshes | Textures | Programs |
|---|---:|---:|---:|---:|---:|
| `c4_collapse` | 52 | 220,510 | 7 | 25.4 MiB | 34 |
| `c5_signal` | 65 | 156,952 | 9 | 26.7 MiB | 33 |
| `w1_free` | 57 | 185,403 | 7 | 25.4 MiB | 33 |

Hard scene limits pass: ≤120 calls, ≤250,000 triangles, ≤12 skinned meshes, ≤64 MiB textures. All three scenes exceed the study's **32-program target**; the gate reports these as warnings. The 48 MiB texture target is met. These counts do not certify an iPhone frame-time target.

## Packaging and remaining limits

The canonical [README](../../README.md) requires a build before running and excludes generated chapter chunks from git. This review commits source, the existing checker update and documentation only. Platform-generated `app/public` bundles/stamps were used for validation and are not copied into the canonical source branch. Run the documented build on checkout; no dependencies or paid assets were added.

- The collapse fix is camera framing only. Misfer's supporting-hand action described by the text still needs actual staging/animation work.
- The checks use Chromium/SwiftShader, including phone emulation. Physical iPhone/Safari touch feel and performance remain unverified for this round.
- External Codex returned HTTP 401; no cloud task launched. The [handoff](../briefs/CODEX-PLAYER-EXPERIENCE-HANDOFF.md) is ready for a separately started task.
- This is a review branch/draft PR. No main merge or live deployment was performed.
