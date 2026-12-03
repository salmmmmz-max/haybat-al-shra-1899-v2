# Player-experience review: engineering handoff

Status: implemented and validated on an isolated review branch; ready for review. This is a handoff document, **not a running external task**. The external Codex cloud request returned HTTP 401; no task was launched.

## Repository and boundaries

- Repository: https://github.com/salmmmmz-max/haybat-al-shra-1899-v2
- Review branch: `review/player-experience-20261201`. Authorized follow-on coding may use an isolated branch, commit/push that branch and open a draft PR for review. Main-branch merge and live deployment/publication remain with the owner; this handoff does not authorize them.
- Canonical starting source: GitHub `51f2812ff54b8a269a06f4a64abce565e38bddca` (S1 world entry). The review checkout starts from platform packaging commit `26f3404` (`S1 world entry (51f2812)`). Use the review branch and the commit containing the final validation record. Its exact tested source blob IDs are recorded there.
- Final validation: [review and measurements](../reviews/PLAYER-EXPERIENCE-20261201.md), [exact source IDs and results](../reviews/player-experience-20261201-results.json). Owner comparison: `haybat-v2-changes.html`, delivered with the review. The canonical README builds generated bundles on checkout; this branch contains source, checker and docs, not platform packaging outputs. See the current [review note](../reviews/PLAYER-EXPERIENCE-20261201.md).
- Preserve the separate story and world entries. Do not add a story-menu link to `world.html`; do not expose story chapter selection inside the world. Keep `hs1899.save.v1` separate from the two checksummed world-save copies.
- This document supplements, and does not replace, the approved [GDD-P1 plan](GDD-P1.md), [S1 brief](S1-WORLD-ENTRY.md), [alignment study](../STUDY-GDD-1.1.ar.md), [LEAN contract](../LEAN.md) and latest [STATE](../STATE.md). Historical brief paths and instructions to work on main are not this branch's instructions.

## Current review branch scope

These are bounded corrections to the existing player experience, verified as recorded in the final review:

1. **Touch cruise clarity:** a visible `أوقف السير` action and first-use explanation. Stop handles `pointerdown` so a second finger works while the steering pointer is held; the old pointer cannot re-arm cruise. Keyboard and backward cancellation remain. Existing cruise styling and the stop-button styling now live in `ui/styles.css`, removing injected CSS from the boot JavaScript. Review `ui/touch.js`, `ui/strings.ui.ar.js` and `ui/styles.css`.
2. **World navigation:** the pause menu's main-menu action saves before teardown and opens a paused `العالم` title with `أكمل العالم` and settings. Continue restores the world save; the unsupported world `أعد المشهد` action is hidden. Story title/pause behavior remains intact. Review `systems/world.js`, `ui/menus.js`, `content/world.ar.js`.
3. **Story framing:** chapter 4's mounted Mani collapse uses a world-space three-quarter shot, keeping the camel's neck away from the swaying torso; chapter 5's verdict frames the meeting and releases to the existing speaker camera for testimony/replies. This fixes framing only: the text's Misfer-supporting-Mani action still has no corresponding support animation. Review `chapters/ch4.js` and `chapters/ch5.js`.
4. **Accurate ending recognition:** recap includes spare/ransom only when the raid flag exists; the rating says `هيبتك في مجلس البئر`. Existing haybah values, save schema, outcome logic and story branches are unchanged. Review `ui/menus.js`, `content/story/c5.ar.js`.

Do not expand this correction round into new combat systems, a rewritten story, additional endings, paid character production or a larger world. The next world work is the approved S2/S3 slice below.

## Integration acceptance

- Touch: arm cruise, lift the thumb, steer, stop with the button and with the existing backward gesture. A held steering pointer must not re-arm cruise after Stop. Check foot/camel, landscape 844×390 and rotated portrait; controls and Arabic must remain visible at large text size.
- World menu: travel/mount, pause, open main menu, wait, open settings, return and Continue. Game time stays paused on the title; no automatic restart or story buttons. Preserve day/phase, camel position and player position using the established save convention (a saved mounted player returns on foot beside the camel).
- Save: change settings from the world menu; hide/reload; corrupt only one world copy and recover from the other. A visibility save while on the menu must not replace the capture made before teardown. Plant a story save and prove its bytes remain unchanged.
- Recap: absent raid flag produces no raid line; spare/ransom each produces the correct respectful line once. Check long rating text with large text and small viewports.
- Camera: inspect current-run screenshots of both chapter-4 water branches and chapter-5 high/mid/low verdicts, with/without Jaber's testimony. Faces must be readable above the dialogue panel. Inspect the mounted collapse during motion, not only a static frame.
- Story: normal chapter order and ending remain reachable; check input locks, pause/resume and the existing story menu. A fast bot is flow evidence, not human playtime or touch-feel evidence.
- `check_world.cjs` W13 has been updated to the world-title/Continue contract and passed: mounted capture, paused menu, settings/back/hidden handling, restored positions/day and unchanged story save. Retain that coverage in follow-on work. The existing GDD-P1 broken-case rule applies to any new checker.
- Keep both boot closures within their existing **335,000 B gzip-9** entry caps and the story round-growth rule. Do not raise budgets. Scene limits: ≤120 draw calls, ≤250k triangles, ≤12 skinned meshes, ≤64 MiB textures; also report the ≤32 program / ≤48 MiB texture targets.

## Existing verification commands

Run from `game/`, with the project's existing dependencies and Chromium available. If Playwright is provisioned globally, expose that existing installation through `NODE_PATH` for tools that use `require('playwright')`; do not add dependencies as an unrequested workaround. Run one heavy browser job at a time. The build rewrites tracked `app/public` outputs: keep source work isolated and let the integration lead decide the final release-output disposition; never discard another worker's files.

```sh
npm test
node tools/build.mjs --dev --harness
node tools/check_story.cjs --nobuild
node tools/check_world.cjs
node tools/check_world.cjs --selftest
node tools/gate_fps.cjs
node tools/check_quad.cjs
node tools/check_anim.cjs
node tools/check_audio.cjs
node tools/check_sync.cjs --label player-experience
```

Use the existing acceptance harness for relevant flow, camera, movement and combat checks, for example:

```sh
node tools/shot.cjs "/harness/harness.html?m=accept_p1_flow&test=1" --quiet --until "window.__harness && (window.__harness.ready || window.__harness.error)" --print "window.__harness.error || await window.__harness.api.run()"
```

Other existing modes include `accept_p1_camera`, `accept_move`, `accept_combat`, `accept_raid`, `accept_opening` and `accept_pacing`. Follow [QA](../QA.md) and the approved S1 regression set for the final release candidate. Reconfirm documented baseline failures against the chosen base; never describe an unrun check or a known failure as passing. The targeted chapter-5 verdict framing issue requires fresh verification after this change.

Budget checks require the production build, not a development bundle:

```sh
node tools/build.mjs
node tools/gate_budget.cjs --static
node tools/gate_budget.cjs --scenes
node tools/gate_budget.cjs --selftest --static
```

The direct production phone-smoke tool is `node tools/smoke.cjs <existing-output-directory>/phone --seconds 14`, with `--portrait` for the portrait variant. Use the actual `.cjs` tool; the inherited package smoke alias names a missing `.mjs` file. Do not confuse Chromium phone emulation with Safari on the owner's iPhone.

## Approved follow-on: S2, then S3

**S2 starts with the script for owner review, then its build.** It delivers the approved first ten minutes: arrival `ضيف الليل`, Mani's bowl and sip decision, approved name list and three preset looks on the existing recoloured Jaber body (path B), the Wadha episode from the guest's viewpoint, the well-return scene, and `ثلاث ليالٍ`. Add progress-lite: first skill notices, `ربع مانع: ضيف`, a panel showing skills/standing, the far goal `خويّ` and 2–3 daily tasks. Use the approved study's script rewrite scope; do not invent another opening or progression model.

S2 acceptance from GDD-P1: bot reaches `ثلاث ليالٍ` within 10:00 (planned ≈7:30), first danger ≤60 s, no gap >90 s, ≤2 explicit hints; chapter text resolves, Arabic fits 844×390 and portrait, and reward functions prevent replay grants. At the slice gate, every bot run is under 10:00 with median ≤8:30, and the owner's run is also under 10:00.

**S3** adds the single repeatable `الشارد` activity: seeded tracks and decoy forks, score by time/mistakes, a new trail on replay, target 3–5 minutes by bot. Connect the daily board, sleep/day refresh and persistence to S1's existing sleep/save implementation. Use the existing L1 sound subset for the gate unless the separately approved recording path becomes available. Add world telemetry only when the Phase-0 client exists, as the approved plan says; do not block S2/S3 waiting for it or introduce identifiers.

No later-phase scope moves ahead of the slice gate. The owner tests on his iPhone; no outside testers are recruited under this handoff. Owner appearance/sound/Arabic approval, technical budgets, story regressions and the approved iPhone p95 ≤18 ms at 60 fps target are required. Desktop/software-renderer timing does not certify that device target.

## Assets, credits and owner review

- **0 credits for this correction round and S1–S3.** Reuse current models, animation and sound; no paid jobs, purchases, provider generation, new npm packages or unapproved asset imports. The historical credit balance in the plan is not a fresh balance or spending authorization.
- S2 uses the approved free path B: recoloured Jaber, three looks. Paid body/headgear work stays after the slice gate and requires the approved reference → concept → per-job quote → owner approval → small sample sequence.
- Owner reviews new Arabic with speaker and scene context, the name list, the three looks, and glossary decisions including `لا قهوة` and `ثلاث ليالٍ`. Write text so it is ready for gender variation; do not make the later female-character decision on the owner's behalf.
- Prepare one iPhone review page per round with at most three questions and a default for each. If new licensed real recordings are approved before the gate, provide the A/B sound page and a licence entry per file. Otherwise keep the current sounds.
- Isolated implementation, branch commits/pushes and draft PRs are permitted for the authorized follow-on work. Leave main merge and live deployment/publication to the owner. Record real revision/results and remaining limits before transfer. Do not claim an external task is running until a service returns a successful task identifier.
