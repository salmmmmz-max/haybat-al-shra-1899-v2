# Build brief — phase 4, group `p4_stable`: stability and loading (roadmap phase 1, track B)

The study measured (emulation): freezes of 23–83 ms on the most visible beats (raid wave 3, duel start, ch5 caravan cut) from
synchronous spawning; shader links and 2.7–10.7 MB texture uploads after the loading screen; the title screen prefetching the
wrong chapter (≈ 16 s lost on Slow 4G); 108 MB of decoded music never released (the main iOS memory risk); no frame cap (120 Hz
phones render 120 fps for nothing) and a dynamic-resolution controller that drops resolution when the bottleneck is not the GPU.
The owner approved decision ق٢, including a 60 fps default cap on 120/144 Hz screens.

Workspace: `/home/user/lw/p4_stable` (run from `<ws>/game`) with its OWN copy of app/public/assets (`--real-assets`: PF-09أ
re-encodes textures), from main after phase 0 (`p4_base`: budget gate, frame-rate gate, `?perf=1` panel — use them).

## Read
1. `docs/LEAN.md`; `docs/STUDY-2026-11.ar.md` §2, §4.3 (all of it), the §8 rows of the ids below, §10 tests T25–T33, T52;
   `docs/study/A1-current-performance.md` + `V-audit_perf.md` (exact measurements and probe commands), `R3-performance.md` +
   `V-research_perf.md`; `docs/PERF-BASELINE.md` (phase 0).
2. Code: `src/main.js`, `src/core/loop.js`, `quality.js`, `game.js` (renderer), `src/audio/audio.js`, `src/systems/director.js`,
   `src/chapters/index.js`, `raid.js`, `ch5.js`, `ch0.js` (what beats spawn), `src/actors/raiders.js` (spawn path only),
   `tools/assets.mjs`, `assets.sources.json`.

## Build (ids from the study)
- **PF-01** prefetch the chapter that will actually be played (cold open for a new game, the saved chapter on continue, then ch1).
- **PF-02** pre-spawn and pool everything beats show (raid wave foes, the duel leader, the ch5 caravan, the rifle, the beacon
  effect), render once hidden inside the frustum behind the loading cover, `renderer.initTexture` for every texture, cache clips
  per model. Freeze spikes at those beats: max tick < 8 ms on the Xeon in the study's probe (T26), 0 program links and 0 texture
  uploads after the loading cover at those beats.
- **PF-03** frame cap with the study's tolerant rule (60 on 120/144 Hz; on 90 Hz no cap if p95 ≤ 11.1 ms else 45; a 30 fps
  «battery» mode in settings), and fix the dynamic-resolution controller so it only lowers resolution when GPU-bound (it must not
  sink to 0.6 when CPU-bound or in iOS low-power 30 Hz). Keep simulation timing independent of the cap (the frame-rate gate).
- **PF-04** music memory: decode on demand, keep only current + next track, delete encoded copies after decode, stop `decodeAll`
  every 128 frames; or stream long tracks through a media element into the existing bus. Peak decoded audio ≤ 30 MB (T28).
- **PF-05** music out of the chapter-start condition; split the cold-open asset group (first scene's actors first, the rest
  streams during the first 46 s).
- **PF-09أ** downsize camel, camelsit, tent, well textures to 512² (visual comparison shots for the owner) and release decoded
  image sources after upload where three allows; texture MB per chapter within the gate.
- **PF-17** context loss: «جارٍ استعادة الرسوم…» notice, pause, audio resumes after the first restored frame; a check.
- **PF-18** hygiene: debounce `setSize` (0 calls while the iOS bar moves at constant size), `DynamicDrawUsage` for updated
  instance buffers, iPad detection fix, `MeshoptDecoder.useWorkers`, `renderer.debug.checkShaderErrors = __DEV__`.
- **P8** (study A1): remove the top per-frame allocation sites (camera lateUpdate, humanoid update/footIK, terrain heightAt/normalAt,
  weather ribbons, decals) and add an allocation check to the gates: MB/s of garbage at the worst moments at least halved.
  (camera.js and humanoid.js are p4_move's files: only change the allocation lines there, minimal and listed.)
- Before/after numbers in `docs/PERF-BASELINE.md` (same probes as phase 0).

## Rules
- You own: main.js (prefetch), loop.js, quality.js, game.js (renderer setup), audio.js, director.js loading paths, the pools/
  pre-spawn module you add, assets.mjs texture steps + assets.sources.json texture sizes, your checks. Surgical, listed: raid.js /
  ch5.js / ch0.js (spawn from the pools only), raiders.js (spawn path only), camera.js / humanoid.js (allocation lines only),
  strings.ui.ar.js (block `// --- p4_stable ---`), settings UI (the 30 fps row).
- Do NOT touch movement/camel logic (p4_move) or combat feel files combat.js/juice.js/combat-hud.js (p4_combat).
- LEAN conventions; no new npm packages; no Higgsfield generation; no deploy.
- Before you finish: phase-0 gates pass; harness build clean; `api` missing []; `bot.runAll` both sets end with no errors;
  `verify_checks.sh` and every `accept_*`; production build, boot gzip reported. One heavy browser check at a time.
- Keep `<ws>/NOTES.md` current; RESUME if it has more than the lead's header.
