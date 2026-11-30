# Brief: slice round S1 — the world entry, the region, the world save, the per-entry budget, the tester line

First code round of the GDD 1.1 world build (docs/briefs/GDD-P1.md, row S1; plan approved by the owner 2026-11-29/30). The
story game stays exactly as it is on its URL; the world is a **second entry in the same repo**, sharing the engine.

Base: HEAD `d87f2bb` (clean). Work in main: `/home/user/haybat-alsahra-1899`. Run tools from `game/`. Read first:
`docs/briefs/GDD-P1.md` (S1 row, the gate, the method), `docs/STUDY-GDD-1.1.ar.md` §3.1 (region), §5.1 (regions and loading),
§5.2 (save), §5.5 items 1–2 (world mode: exactly two core changes), `docs/briefs/GDD-P0.md` item 18 (export encoder),
`docs/LEAN.md`, `docs/STATE.md` (latest sections), `game/src/systems/director.js`, `game/src/main.js`, `game/src/systems/save.js`,
`game/src/chapters/levels.js`, `game/src/world/terrain.js`, `game/tools/build.mjs`, `game/tools/gate_budget.cjs`.

## Work
1. **Second entry.** A world entry beside the story entry (e.g. `app/public/world.html` + its own bundle entry in build.mjs),
   same engine modules, its own boot closure. The story URL, its boot and its behaviour do not change. The world page is
   `noindex` like the rest and is not linked from the story menus.
2. **World mode** (study §5.5 (أ)+(ب), the only two core changes allowed):
   - (أ) a new module `systems/world.js` that may open the UI (progress panel, tasks, notices) — add it to LEAN's list of UI callers
     in docs/LEAN.md;
   - (ب) a director API to run **one** story beat on request and hand control back (`director.runBeat(id, opts) → Promise`), used
     by world mode; the existing chapter chain stays the default path and is untouched for the story entry.
3. **Region L1 free play.** Load chapter 1's land; play circle radius **330 m** around today's centre (45, 95), no centre move
   (study §3.1). Five landmarks from existing models (camp with tents, well, pen and fire; the ridge; the high dune lookout; a dry
   wadi with acacia; the shooting rocks) — placement only, no new assets. Free roaming on foot and on camel with today's controls;
   the edge of the circle turns the player back gently (no wall pop).
4. **Day and sleep.** A world clock in "days" (arrival night, then three days and nights later in S2/S3). Sleeping at the fire
   advances to the next morning (a short fade); the sky and lighting follow the existing day/night code. No real-time clock.
5. **World save `hs1899.world.v1`** (separate from the story save `hs1899.save.v1`, which must stay untouched): profile,
   character stub (name + preset id), progress (day, skills placeholder, standing placeholder, tasks placeholder), world state
   (player position, camel position). Two backup copies + a checksum; a damaged copy falls back to the other; autosave on sleep,
   after an activity (hook only now), and on `visibilitychange` hidden. Export type 2 reserved in the shared encoder.
6. **Shared encoder + tester line.** A small lazy module `systems/codec.js` (versioned, checksummed, compressed where Safari ≥ 16.4
   supports it, plain fallback) shared by the future save-export code (GDD-P0) and the **tester line**: beat times, hints shown, help
   steps, p95 frame time, entry and build, no identifier. The tester line is built only when the player opens it (a small panel
   behind `?tester=1` or a long-press on the version label) with a one-line Arabic explanation before copying (see
   docs/PRIVACY-REVIEW.ar.md §15). Unit test: encode → paste → decode round trip, incl. a damaged code.
7. **Per-entry budget.** `game/tools/gate_budget.cjs` measures today only the `game.js` closure. Make it check every entry's boot
   closure with its own cap: story entry ≤ 335,000 B gzip-9 and ≤ base (334,770 B) + 1,024; the world entry's cap set by the lead
   from measurement (report the number; propose ≤ the story line). Add a broken case it must fail (`--selftest`). Add a world
   scene to the scene gate (L1 free play with the camp, the wolves' ridge and the camel loaded): draw calls ≤ 120, tris ≤ 250k,
   skinned ≤ 12, textures ≤ 64 MiB, and report against the study targets (shader programs ≤ 32, textures ≤ 48 MB).

## What "done" means
- The world entry loads L1 free play in the 330 m circle on desktop Chromium and in an iPhone-sized viewport (WebKit if the
  harness has it); sleeping advances the day; save → reload → restore works, incl. a damaged-copy case; no story save key touched.
- The story entry is byte-for-byte unchanged in behaviour: every story regression passes; its boot within its line.
- gate_budget checks both entries and fails its broken case; the world scene passes the hard limits.
- Codec round trip unit tests pass; the tester line contains no identifier (test it).
- No per-frame allocations in new code; simulation timing unchanged (gate_fps).

## Owner page (the fix stage prepares it; the lead publishes)
Six screenshots at 844×390 from the world entry (arrival at the camp, the circle edge turning the player back, the high dune
lookout, the wadi, sleep fade → morning, the tester panel) with one-line Gulf-friendly Arabic captions, plus a 20 s MP4 of free
roaming on the camel. Files under `/home/user/lw/s1_world/owner/`.

## Rules
- Follow docs/LEAN.md. 0 credits, no paid or new assets. No commit, push or deploy: the lead commits after the owner sees the page.
- Do not touch docs/STUDY-*.md, docs/GDD-1.1.ar.md, docs/BUSINESS-RULES.md, docs/PRIVACY-REVIEW.ar.md; you may add to docs/LEAN.md
  (the UI caller) and write this round's notes.
- One heavy browser job at a time (4 CPUs). Do not end a turn while a job you started is running.
- Before you finish, restore the build outputs: `git checkout -- app/public/index.html app/public/game.js app/public/game.css`
  (and any new world build output that should not be committed — say which outputs are tracked).
- Notes in `/home/user/lw/s1_world_NOTES.md`. If the file has content, you are RESUMING.
- Never invent results; mark anything unverified. Never write an AI model name into a file.

## Regression set (the fix stage runs it once, on the final code)
The P8-WOLF set (P6-MOTION set + check_quad + check_anim + check_audio + check_sync) + gate_budget (both entries) + the new world
checks.

## Report
Files changed; the two core changes exactly; per "done" item pass/fail with numbers; both entries' boot sizes; the world scene
budget; every regression with pass/fail; what is open; the owner files with captions.
