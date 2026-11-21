# Build brief — phase 3a, group `p3_desert`: a prettier desert and the painterly-realistic look («هيبة الصحراء ١٨٩٩»)

The owner wants the desert to look better and the whole game to sit **«بين المرسوم وبين الواقعي»** — between painted and
real: matte, hand-painted shapes and colour, with enough real material detail (grain, pebbles, cracks, twigs) that the ground
and plants read as real places, not flat colour. Today the terrain is flat procedural colour (no textures), plants are
procedural primitives, the sky has no clouds and no horizon, and the well has a pail hanging from its pulley that fights the
staged bucket. New art was generated for you (list below, all approved by the lead). You integrate it, keep the phone fast,
and prove both with screenshots and numbers.

Workspace: `/home/user/lw/p3_desert` (run everything from `<ws>/game`), a copy of main at the lead's merge base (in
`<ws>/NOTES.md`). Shared read-only by symlink: `game/node_modules`; `game/.cache/raw` is shared too (downloads are fine, never
delete or rewrite files there). `app/public/assets` is YOUR OWN copy here (`--real-assets`): you run `tools/assets.mjs`.

## Read (only these, in order)
1. `docs/LEAN.md` (rendering rules, art direction, budgets — binding); `docs/DESIGN.md` §7 and §9; `docs/ASSETS.md` (STYLE FORMULA).
2. This brief; `docs/assets-p3-jobs.json` (the new art: ids, CDN files, what each is for).
3. Code: `src/world/terrain.js`, `sky.js`, `props.js`, `weather.js`, `src/core/shade.js`, `src/core/quality.js`, `src/core/game.js`
   (renderer), `src/chapters/levels.js` (L1–L3 props, scatter, pois), `tools/assets.mjs` + `assets.sources.json` (pipeline),
   and wherever the well is staged: `grep -rn "well" src/chapters/ch1.js ch5.js sandbox.js` (the bucket/rope staging in `c1_mud`
   and ch5's drinking and final bucket pull) and `harness/accept_opening.js` O-07 (hands + rope + bucket on screen together).

## The new art (approved; in `docs/assets-p3-jobs.json`)
- Tileable ground textures, 1024², top-down, seams checked by the lead: `sand_fine` (wind ripples), `sand_soft` (smooth dune
  slope), `gravel` (desert pavement), `clay` (cracked wadi/well flat). `rockface` (layered sandstone, 1024²): its edges may show
  a faint seam — fix it in the pipeline (offset + blend) if you see one.
- Vegetation sprites with real alpha, 1024², side view, base at the bottom centre: `spr_grass` (thumam tuft), `spr_arta` (arta
  shrub), `spr_thorn` (dry thorn bush), `spr_rimth` (low saltbush), `spr_talh` (lone acacia for the mid/far distance).
- `horizon`: a 1344×576 panoramic strip (transparent sky) of hazy far mesas and dune ridges, tiles horizontally.
- 3D (Tripo, unit-normalised GLBs): `well2` (an authentic Najd well: stone ring, two tamarisk posts, crossbeam, a pulley with the
  rope going down — **no bucket**, a stone trough on one side), `rock_boulder` (big wind-carved boulder), `rock_slabs` (low
  layered outcrop with fallen slabs).
- Not used: the generated cloud image (it reads as brush strokes/birds) — make clouds procedurally in the sky shader instead.

## What to build
1. **Ground** (`terrain.js`): real material detail on the existing procedural zones, not a replacement of them.
   - Pack the four ground maps into what the phone samples cheaply (e.g. one RGBA texture of their luminance-detail, or a
     small atlas) and blend them by the zones the shader already computes (sand / soft / gravel, + clay where the level says:
     well surrounds, wadi beds, the pen). Colour stays from the palette and the sky's light (time of day, night, storm, الفراسة
     all keep working); the textures add grain, ripples, pebbles and cracks with a little chroma.
   - No visible tiling at any camera height you can reach (on foot, riding, cine wide shots): two scales, per-scale rotation,
     a noise-driven blend/UV warp, and a fade to the plain palette in the distance. Ripple direction follows the wind
     (`weather.wind`) where it makes sense.
   - Footprints/decals, tracks (`tracks.js`), the erode/near effects and the firasa highlights must stay readable on top.
2. **Plants** (`props.js` scatter): replace the procedural shrub/grass primitives with the sprites as instanced alpha-tested cards
   (crossed quads or camera-facing — whichever reads better at 844×390 and costs fewer calls), one atlas, one material, wind
   sway in the vertex shader from `weather.wind` (stronger in gusts and the storm), per-instance size/hue/flip variation, a soft
   contact darkening at the base, fog and الفراسة correct. Densities per level and tier like today (keep or lower the caps
   so the counts and draw calls stay within budget). A few `spr_talh` acacias in the mid/far distance per level where it fits
   the story places (never blocking a path, a beat's framing or a collider-free route).
3. **Rocks**: the procedural rock outcrops/pebbles get the `rockface` texture (triplanar or box-projected, cheap); use
   `rock_boulder` / `rock_slabs` as instanced hero rocks where the levels already have rocks (the raid wadi ridges, ch1's ridge
   ledge, L3 outcrops) — decimated LODs, colliders where the old rocks had them, nothing moved that a chapter stages against
   (prove: the phase-1/2 checks touching those places pass).
4. **Sky**: procedural cirrus/streak clouds in `sky.js` (fbm, slow drift with the wind, lit by `uSunColor`, thin at noon, warm at
   dawn/dusk, faint silver at night, gone or dust-veiled in the storm); the `horizon` strip on a far cylinder behind the
   terrain edge, tinted by fog/horizon colour per time of day (dark silhouettes at night), never clipping through near dunes.
5. **The look** (`shade.js` — every material already goes through `G.shade`): a subtle painterly grade inside the shared chunk
   (no post-processing chain — LEAN): gentle tone curve, warm shadows / cooler distance, a touch of saturation control, so the
   characters, the new ground and the plants sit in one painted world. Subtle: compare before/after and keep what reads better
   on a phone in daylight; the night, the storm and الفراسة must still read as designed.
6. **The well**: swap `well` for `well2` (same id `well` in the manifest if that is simplest; fit ≈ 3 m like today). Re-stage
   the bucket: the rope comes from the new pulley, the staged bucket rises up the shaft and swings to Mani's/Dhari's hands —
   no floating bucket, no pail baked into the model. `CAM_BLOCK`, colliders, the camera-collision fade and O-07 must still pass;
   ch5's drinking and final bucket pull read correctly with the new geometry.

## Budgets and rules (binding)
- Medium tier, worst moments (c5_signal, raid wave 3, ch2 storm, ch1 ridge, the L1 camp): ≤ 120 draw calls, ≤ 250k
  triangles, ≤ 12 skinned. Frame time on medium not worse than before by more than 10 % (same measurement before/after).
  Texture memory ≤ 64 MB total. Low tier: half-size textures and fewer cards, or plain palette if needed — it must still look
  intentional.
- Download: the ground + plant textures load with the first playable chapter (group `common` or `boot` — pick by the boot
  rule: boot ≤ 1 MB); WebP; added bytes total ≤ ~2.5 MB. Boot JS stays ≤ 350 KB gzip (now ≈ 333 KB — shader text counts).
- LEAN: four lights only, no shadow maps, materials/buffers created at load (nothing lazy on first use), zero allocations per
  frame, `fog:true` + three's fog chunks in custom shaders, الفراسة uniform in every custom shader. No new npm packages.
- **No Higgsfield generation, no credits** (if a missing asset would matter a lot, write it in the report).
- You own: `terrain.js`, `sky.js`, `props.js` (scatter + rock/plant code), `shade.js` (the grade), `assets.sources.json` (new
  entries), `tools/assets.mjs` (packing/atlas/seam helpers, additive), new `src/world/*` files you add, `harness/accept_desert.js`,
  `tools/accept_desert.cjs`. Surgical, listed: `levels.js` (clay zones, hero rocks, acacias), `ch1.js`/`ch5.js` (well/bucket
  staging only), `quality.js` (tier knobs), check files whose measurement legitimately moved.

## Checks (deliverable) — `harness/accept_desert.js` and/or `tools/accept_desert.cjs` printing `{ items: {…} }`, exit 0 only if all pass
- `D-01` the ground textures are loaded and sampled in L1, L2, L3 (day, night, storm) and the low tier falls back as designed.
- `D-02` no visible tiling: an automatic metric on screenshots (e.g. autocorrelation peak of the ground region at 3 camera heights
  stays under a threshold you justify) plus your own look.
- `D-03` plants: instance counts, one/two draw calls for all cards, wind sway moves with `weather.wind`, fog/firasa correct.
- `D-04` sky: clouds visible by day and dusk, gone/veiled in the storm; the horizon strip visible at the far edge and never in
  front of near terrain (depth test), dark at night.
- `D-05` budgets at the five worst moments above + frame-time before/after on medium.
- `D-06` the well: no pail in the model, O-07 passes, the bucket rises from the shaft on the rope, ch5 drink/pull reads.
- `D-07` nothing staged moved: positions of staged actors/paths in ch1–ch5 and the raid unchanged; colliders where rocks were.
- `D-08` boot JS gzip and added download bytes reported and within the rules.

## Show the owner
Make a before/after set at 844×390 (same seeds, same camera, same time of day; take the "before" shots FIRST from the untouched
copy): L1 camp at dawn, the L1 trail on foot, ch2 riding at noon, the storm wall, the raid wadi, the L3 crest at dusk, the
well in ch5 at night, and one low-camera close-up of the ground and plants. Put them side by side (left before, right after) in
`<ws>/shots/p3a/` as JPGs plus one combined contact sheet `<ws>/shots/p3a/sheet.jpg`. Look at them yourself (≤ 14 image
views total for the whole task) and iterate on what reads badly.

## Before you finish
- `node tools/build.mjs --dev --harness` clean; scene `api` → `missing: []`; scene `kernel` runs.
- `bot.runAll` for both choice sets → `mode: 'end'`, `errors: []`; `tools/verify_checks.sh`, every `accept_p1_*`,
  `accept_combat`, `accept_opening`, `accept_raid`, `accept_pacing`, `accept_chunks` pass (the machine has 4 CPUs: one heavy
  browser check at a time, generous timeouts; known load-flaky items: accept_input F13, K-12_layout, R-07 — re-run alone).
- `node tools/build.mjs` (production): no `new Function`, no `eval(`; report boot gzip.
- Work may be interrupted: keep `<ws>/NOTES.md` current; if it has more than the lead's header you are RESUMING.
