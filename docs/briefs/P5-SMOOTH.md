# Brief: smoothness round (before the desert and the new direction)

The owner's first reading on an iPhone 15 Pro Max (Safari 26.6.1, live build `0.0.0-mwzjxrnn`, ch1 up to `c1_trail`, 8,284 drawn
frames, about 2.4 min) is in `docs/PERF-BASELINE.md` §7:

- Frame intervals: p50 17.13 ms, p95 19.13 ms, p99 32.13 ms.
- Frames over 33 ms: 23.9 per minute. Frames over 50 ms: 4.3 per minute.
- Draw calls 63, triangles 154k, canvas 1864×640, CSS viewport 932×320.

So about 4–5 % of frames fall between 19 and 33 ms, and about 0.7 % go over 33 ms. That misses the study target (≥ 97 % of frames at
one interval) on the strongest phone we target. Emulation does not show these long frames: the ch1 max tick is 5.9–6.3 ms.

This round does four things:
1. Lets the next phone reading show where long frames come from.
2. Removes the known main-thread costs.
3. Gives back boot headroom.
4. Wires one small feel hook.

The owner has approved it. The owner's new design document (`docs/GDD-1.1.ar.md`) is NOT in scope.

Base: main `cccc050`. Work in main: `/home/user/haybat-alsahra-1899`. Run tools from `game/`.

## Items

**S1. Long-frame attribution in the `?perf=1` panel** (`src/dev/perfpanel.js`; it is a lazy chunk, so this costs 0 B at boot).

For every drawn interval over 33 ms, record:
- the game's work time for that frame and the frame before it (`G.loop.workMs`);
- the beat;
- whether a resize, an orientation change or a visibility change happened within 500 ms.

Add these to the copied one-line JSON, per chapter:
- long frames split into buckets: `work ≥ 12 ms` (our tick, including garbage collection inside it), `work < 6 ms` (outside our
  tick: garbage collection between frames, the compositor or GPU, or Safari itself), and the band between;
- the 3 beats with the most long frames;
- work time p50/p95/p99;
- the resize count.

Keep the JSON short; the owner pastes it into chat. Extend `tools/check_perfpanel.cjs` to cover the new fields. Once the owner sends
the next reading, it must say whether the remaining long frames are ours (work) or Safari's.

**S2. Cut per-frame garbage (P8: halve garbage per game-second).**

The current numbers are in `PERF-BASELINE.md` (the "garbage MB per game-second" column, 2.2–4.2 MB/s at the 8 `tools/gate_hitch.cjs`
moments). The heap profile from p4_stable shows these sources:
- `camera.js` `lateUpdate`, about 17 %. It stays in Maglev; splitting the spring-arm and collider loops into small monomorphic
  functions with scratch objects would let TurboFan take it.
- three's AnimationMixer, about 15 %.
- three's uniform setters and bone-texture upload keys, about 10 %.
- Blob shadows, about 5 %.
- Humanoid update and footIK, about 5 %.
- Weather ribbons, about 3 %.

Rules:
- Do not patch three.js in `node_modules`. Reduce what our code asks of it instead: disable zero-weight actions, stop actions that
  are not playing, no per-frame `clipAction()` lookups, no new objects assigned to uniforms.
- Safari's JavaScriptCore stores doubles without heap boxes, so V8's boxed-double garbage may not exist there. Remove object, array
  and closure allocations first; they cost on both engines.

Target: halved at every moment. If three's internals block that, report the remaining split by source, measured, and show that
nothing allocates per frame in our own files.

**S3. Forced layouts in the HUD** (p4_stable lead note).

`ui.update` takes 4–10 ms on mode-change ticks. The causes are prompt placement reading `offsetWidth`, the strip reading
`clientWidth`, and the dialogue reading `offsetHeight`. This is the only tick over 8 ms left in ch1 ridge, and Arabic text layout
costs more on Safari.

Fix it this way:
- Measure only when the text or size changes.
- Read before you write, in one batch.
- Never read layout after a DOM write in the same frame.
- Write `textContent` only when the text changes.

Targets:
- `ui.update` ≤ 2 ms on mode-change ticks in emulation.
- No forced layout on a steady play frame (a Chromium trace of 10 s of ch1 trail and of a raid fight).

**S4. Split the story text per chapter.** This gives back boot headroom before the desert work.

`src/content/story.ar.js` is 91 KB raw and about 24.5 KB gzip, and all of it loads at boot. `src/core/game.js` imports it.

What stays and what moves:
- Boot keeps `names`, whatever the title, menus and the cold-open handover need, and the recap card («السالفة») text.
- Each chapter's `talk` and `text` blocks load with that chapter's chunk (`chapters/index.js` `loadChapter`).

Constraints:
- The saved-chapter prefetch (PF-01) must also fetch the chapter's strings.
- The continue path stays: prefetch → loading cover → recap card → first beat, with no black hang.
- `G.t(key)` must never show a raw key.
- Chunk-fetch failure keeps its Retry plus one guarded reload (`accept_chunks.cjs`).
- The harness (`__SPLIT__` false) stays one bundle.

Add a check that, for every chapter, loads it and resolves every story key its beats use: no missing key, no raw key on screen.

Target: boot ≤ 330,000 B gzip-9 (`node tools/gate_budget.cjs --static`).

**S5. Wind at speed.** `player.windRush` (0..1, from p4_move) is not wired. In `src/audio/audio.js`:
- Drive a wind layer from `player.windRush` while trotting or galloping on the camel, smoothed.
- Reuse an existing wind or ambience buffer; no new asset.
- Respect the volume settings. No allocation per frame.

**S6. gate_hitch T26 at `r_wave3`.** Tick 0 of the cold-started wave-3 beat runs behind the black fade and takes 9.2–9.4 ms against a
limit of 8 ms (links 0, uploads 0). Find what runs on that tick and move it behind the cover (prewarm) or spread it over ticks. T26
must pass at all 8 moments when run alone.

## Rules
- Follow LEAN (`docs/LEAN.md`):
  - zero per-frame allocations in new code;
  - budgets: draw calls ≤ 120, triangles ≤ 250k, skinned ≤ 12, textures ≤ 64 MiB;
  - boot ≤ 350,000 B, and this round targets ≤ 330,000.
- Simulation timing must not change: `tools/gate_fps.cjs` at 20/30/60/120 Hz and in real time, with no KNOWN entries.
- Do not touch `docs/STUDY-2026-11.ar.md`, `docs/study/*`, `docs/GDD-1.1.ar.md`, `app/public/assets`, or any Higgsfield project. No
  deploy, no commit, no push: the lead commits.
- The machine has 4 CPUs: run one heavy browser job at a time.
- Before you finish, restore the build outputs: `git checkout -- app/public/index.html app/public/game.js app/public/game.css`.
- Keep notes in `/home/user/lw/p5_smooth_NOTES.md`: what you checked, found, changed and ran, with numbers. If the file already has
  content, you are RESUMING: continue from it.
- Do not report style.

## Regression set (the fix stage runs it once, on the final code)
- `node tools/build.mjs --dev --harness` is clean.
- Scene `api` gives `missing: []`. `kernel` passes.
- `bot.runAll` with both choice sets gives `mode: 'end'` and `errors: []`.
- `bash tools/verify_checks.sh`.
- Acceptance checks: `accept_move`, `accept_combat`, `accept_raid`, `accept_opening`, `accept_pacing`, `accept_p1_camera`,
  `accept_p1_flow`, `accept_p1_anim`, `accept_p1_ui`, `accept_input`, `accept_chunks`.
- Gates: `gate_fps`, `gate_budget` full, `gate_hitch` (T26 + P8 numbers).
- `check_ctxloss` and `check_perfpanel`.
- `node --test tests/unit/*.test.js`.
- Production build: no `new Function` and no `eval(`; report the boot gzip.

Re-run alone only what fails from machine load.

## Report
- Each item with before and after numbers: garbage MB/s per moment, `ui.update` ms, boot gzip, r_wave3 tick 0.
- Defects found or fixed, as file:line, cause and fix.
- Every regression with pass or fail and its numbers.
- Files changed.
- What is still open.
