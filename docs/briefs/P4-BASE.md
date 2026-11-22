# Build brief — phase 4, group `p4_base`: safety nets and baseline (roadmap phase 0)

The owner approved the strategic study (`docs/STUDY-2026-11.ar.md`, decisions ق١–ق٧ all approved, incl. a 60 fps default cap
on 120/144 Hz screens and a combat-only third button «تنحَّ»). Before the player-facing work (movement and camel, stability,
combat) starts, the project needs the safety nets the study's roadmap §9 «المرحلة 0» lists, so every later change can be
measured and cannot silently regress. You build those nets. Other groups start from your merged result.

Workspace: `/home/user/lw/p4_base` (run everything from `<ws>/game`), a copy of main at the lead's merge base (`<ws>/NOTES.md`).
Shared read-only by symlink: `game/node_modules`, `game/.cache/raw`, `app/public/assets`.

## Read (only these)
1. `docs/LEAN.md`; `docs/ARCHITECTURE.md` §11 (budgets).
2. `docs/STUDY-2026-11.ar.md`: §2 (current state), §4.3 (performance), §8 rows of the items below, §9 «المرحلة 0», §10 tests
   T10, T30, T49, T50, T51. Evidence files in `docs/study/` (A1-current-performance.md and its verification V-audit_perf.md hold
   the exact measurements and the probe commands).
3. The probes the study wrote, copied to `game/tools/perf/` (cpu.cjs, heap.cjs, load.cjs, od.cjs, frames.cjs, sizes.cjs, …). They
   were written in another copy: fix their paths (take the workspace root from their own location or an argument) and keep them.

## What to build (ids from the study)
- **OSS-01** licence notices: `app/public/THIRD_PARTY_NOTICES.txt` (three.js MIT, the meshopt decoder, the fonts' OFL-1.1 with
  their copyright lines, and every other third-party code shipped), a short line in the end credits / about screen (Arabic text
  in `strings.ui.ar.js`), and a build check that fails if a shipped third-party file has no notice. Keep `legalComments` choice
  consistent with the boot budget.
- **OSS-02** pin the mesh pipeline to what three r170 decodes (`EXT_meshopt_compression`, codec headers v0); a node test that
  loads every GLB in the manifest with r170 GLTFLoader + MeshoptDecoder and decodes every bufferView (T50).
- **PF-06** an automatic budget gate (`tools/gate_budget.cjs`, exit ≠ 0 on failure): per chapter at its worst moments (the study's
  list: cold open rifles, ch1 ridge wolf, ch2 storm, ch3 wolf night, raid wave 3 and duel, ch4 collapse, ch5 c5_signal) draw calls
  ≤ 120, triangles ≤ 250k, skinned ≤ 12, texture MB within the budget, plus boot JS gzip ≤ 350 KB, and the RELEASE build check (the
  study found a dev `game.js` in the main tree: pack/deploy must refuse a dev bundle). `tools/pack.sh` runs the gate. Prove it
  fails on a deliberately broken case (T30) and passes on today's build.
- **C2-10 + M1-11** a frame-rate gate: run `accept_combat` and the movement checks with the simulation stepped as at 20, 30, 60
  and 120 Hz (and real-time rAF where the harness allows) and assert the same outcomes (timings within tolerance), so later work
  cannot make behaviour depend on the device's refresh rate (T10).
- **OSS-03** on-device measurement in production, lazy: `?perf=1` loads a tiny panel chunk (write it yourself — no new npm
  packages — or vendor a ≤ 3 KB MIT one with its notice) showing frame-interval p50/p95/p99, frames > 33 ms and > 50 ms per minute,
  quality tier, dynamic-resolution scale, canvas size, draw calls, triangles, GPU string when exposed, deviceMemory; a «copy» button
  that copies a one-line JSON summary (clipboard inside the click; fall back to selecting the text). It must cost nothing when the
  flag is absent (not in the boot bundle). This is how the owner (iPhone 15 Pro Max) and a mid-range Android will send real numbers.
- **P5-02 + P5-05** write `docs/BUSINESS-RULES.md`: the story KPIs with minimum and target (study §4.5) and the binding sales
  rules (study §4.5 «قواعد ملزمة»: real-money prices only, no virtual currency, no randomness, no countdowns, no purchase prompt
  inside play, never sell a choice, power or story token, contents declared before payment).
- A short `docs/PERF-BASELINE.md`: today's numbers from the gate and probes (emulation, labelled) as the «before» line, and the exact
  commands to reproduce them.

## Rules
- You own: `tools/gate_budget.cjs`, the frame-rate gate files, `tools/perf/*`, the perf panel files (new `src/dev/perfpanel.js` or
  similar), `app/public/THIRD_PARTY_NOTICES.txt`, the new docs above, test files you add. Surgical, listed: `tools/build.mjs`,
  `tools/pack.sh`, `tools/assets.mjs` (pinning only — do NOT re-run it over the shared assets), `src/main.js` (the `?perf=1` hook),
  `strings.ui.ar.js` (block `// --- p4_base ---`), `ui/menus.js` (the credits line).
- LEAN conventions; no new npm packages unless tiny and justified; no Higgsfield generation; no deploy (the lead deploys).
- Before you finish: `node tools/build.mjs --dev --harness` clean, scene `api` → `missing: []`, `bot.runAll` both choice sets →
  `mode: 'end'`, `errors: []`, `tools/verify_checks.sh`, every `accept_*` check, the new gates; `node tools/build.mjs` production
  without `new Function`/`eval(` and boot gzip reported. The machine has 4 CPUs: one heavy browser check at a time.
- Work may be interrupted: keep `<ws>/NOTES.md` current; if it has more than the lead's header you are RESUMING.
