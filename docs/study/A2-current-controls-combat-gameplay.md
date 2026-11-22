# A2 — Audit of the CURRENT controls, camera, combat and gameplay loop of «هيبة الصحراء ١٨٩٩»

Role: combat & movement designer + touch-UX designer + player-experience lens. Study phase: read-only. Nothing in the game was changed;
all measurement scripts live in my own copy `/home/user/lw/study_play/game/tools/study_*.cjs` (built with
`node tools/build.mjs --dev --harness`, and `--tag study` for the playtest driver). Date: 2026-11-21. Source = the local tree, which
ENV-FACTS states is byte-identical to the deployed Higgsfield source (HEAD 0ceecd1 "Phase 2b").

**Labels used everywhere:** **[M]** measured by me (script + numbers) · **[C]** read from the code (exact constant, file:line) ·
**[D]** reported in the project docs (not re-measured) · **[S]** external source (link in §12) · **[J]** my engineering judgement.

**Environment caveat (binding):** no real phone. Headless Chromium + SwiftShader, 844×390 CSS px, `hasTouch/isMobile`, DPR 2, real CDP
touch events (`Input.dispatchTouchEvent` → pointer events → `ui/touch.js`). Deterministic numbers are in **game ticks of 1/60 s**
(`?test=1`, the loop stepped by hand); real-time numbers are an **emulation on a shared, overloaded host** (load average 15–18 during
the runs) and are labelled as such. Display/compositor latency of a real phone could not be measured.

---

## 0. Executive summary (the 12 things that matter most)

1. **Running is a cliff, not a curve.** [M] The stick gives 0→2.0 m/s over 10.7→36 px of knob travel, then a 14 px dead plateau at
   2.0 m/s, then a *step* to 5.0 m/s at 50.4 px (of a 56 px radius). The whole "run" range is the outer 5.6 px ≈ 0.9 mm of thumb travel.
   This is the main reason "running feels slow / awkward": the player either walks at 2.0 or must pin the thumb at the rim. There is no
   sprint button, no auto-run lock, and no speed between 2.0 and 5.0.
2. **Holding the stick steady makes the hero run in circles.** [M] With the stick held at 45° and no look input, the hero turns
   **40°/s on a 7.1 m circle**, forever: the camera auto-recenters behind the hero (λ = 0.9/s after 1.5 s idle, [C] camera.js:665) and
   movement is camera-relative, so each recenter rotates the stick's meaning. Same mechanism after a 180° flip (camera swung −31° in
   1.5 s). This is a classic third-person feedback loop and it is invisible to the player as a cause — it feels like "drift".
3. **The core on-foot feel is otherwise good.** [M] Touch → first moved tick = 1 tick; 0→90 % run speed 267 ms, stop from run 400 ms /
   0.30 m; 90° turn 167 ms, 180° flip 333 ms with 0.34 m carry-on and no yaw overshoot; collision slides round a prop at 4.4 m/s with
   zero penetration; camera follow smooth (hero's frame-to-frame screen jitter median 0.05 px, p95 0.7 px under real variable frame
   times). Real-time touch→first moved tick (drawing off) median 33 ms [M, emulation].
4. **Riding has a different, weaker control scheme.** [M/C] Tank steering (stick-x turns at 75°/s × x), stick-back does nothing, and
   **trot needs stick-y > 0.9**, i.e. within ±26° of straight up: any real steering drops her to a 2.4 m/s walk (measured stick
   (0.54, 0.84) → 2.4 m/s). Max turn while trotting ≈ 33°/s → 9.6 m turn radius. Trot 5.5 m/s is only **+10 %** over the hero's run
   (5.0) — confirms the owner's complaint numerically. 0→90 % trot takes 0.93 s. Playtest notes P1-06 / C4-20 are still open — and riding is ≈ 28 % of all play time (§8.1).
5. **Combat timings are coherent and fair, but low-pressure.** [M] Strike impact 183 ms after the tap, 3-tick hit-stop, parry boundary
   measured at 9–11 ticks before blade contact (nominal 0.18 s), dodge 1.57 m in 0.35 s with 0.2 s i-frames. But with 3 raiders only
   **one** attacks at a time and a telegraph arrives every **~3.1 s** (2.5–3.5 s); holding «صدّ» alone survived 20 s vs 3 foes with 0
   hits and poise 100→53. Turtling is safe for ~40 s.
6. **Hit-stop is counted in frames, not time.** [C] juice.js `hitStop(frames)`: 3 ticks = 50 ms at 60 Hz, 100 ms at 30 Hz, 25 ms on a
   120 Hz Android. The weight of every hit changes with the phone's frame rate.
7. **The parry cue is ~1–2 ticks early.** [M] The blade actually connects 1–2 ticks (17–33 ms) after the "lands in" time the telegraph
   announces (the crescent fill), so a player timing to the crescent effectively gets ~150 ms of parry window, not 180 ms.
8. **The right thumb is overloaded for defence.** [C/J] Dodge = a flick (≥ 40 px in ≤ 180 ms) that must *start on empty screen*; a flick
   starting on «صدّ» only steers the camera (holdBtn stops propagation). Guard → dodge = lift + re-touch + flick.
9. **Touch targets are mostly fine, menus are not.** [M] اضرب 76 px ≈ 12 mm, صدّ 66 px ≈ 10.6 mm, eye 64 ≈ 10.2 mm, قربة 56 ≈ 9 mm, pause
   48 ≈ 7.7 mm (all ≥ Apple 44 pt / Android 48 dp [S]). But settings segment buttons are 34 px and horizon-strip distance labels 10 px —
   playtest note UX-10 is **still open** [C styles.css:255, :111].
10. **First minute: 15 s before the first input, ~33 % interactive.** [M] Cold open: card + cinematic 0–15 s, walk 15–35 s (one verb,
    pace locked 1.5 m/s), freeze/title/cards 35–44 s, ch1 card + cine to ~52 s, first context hold at ~58 s.
11. **The loop is ~25 min, linear, single-ending, no progression system.** [M] Driver lengths 0.7 / 3.3 / 4.1 / 3.8 / 4.6 / 4.5 / 3.9 min
    (25.0 min; ≈ 62 % interactive; **28 % of all time is riding**, 24 % is dialogue);
    6 story flags change lines, stare length and the verdict, never the route; no skills, upgrades, collectibles or difficulty choice;
    hidden help rises after each defeat (session only). Saves = localStorage only at ~41 beat checkpoints; cloud save is a stub.
12. **Accessibility/settings are thin for a touch action game.** [C] Settings: quality, master/music/sfx, look sensitivity, invert Y,
    eye hold/toggle, text size, haptics. Missing: left-handed mirror, button size/opacity, camera-shake off, hold→toggle for all holds
    (only the eye has it), dialogue auto-advance, a voice volume slider (the key exists in `DEFAULT_SETTINGS` but has no UI).

---

## 1. Method and evidence files

| what | how | output |
|---|---|---|
| stick, accel/decel, turns, recenter drift, look, collision, camel | `tools/study_move.cjs` — camera harness `?m=camera&mode=foot|ride&test=1&q=medium`, real CDP touch, per-tick state recorded in-page (no draw) | `scratchpad/study/a2/move.json` |
| real-time latency + camera noise | `tools/study_rt.cjs` — `G.loop.start()` (rAF) with drawing off, 6 touch trials | `a2/rt.json` |
| combat (strike, combo, hit-stop, buttons, 3-foe cadence, leader, dodge) | `tools/study_combat.cjs` — combat harness `?m=combat&foes=1|3&leader=1`, `juice.enabled = true`, real touch on «اضرب»/«صدّ» and a real flick | `a2/combat.json`, `a2/a2_fight3.png` |
| parry window | `tools/study_parry.cjs` — guard pressed 0.22…0.02 s before the announced impact, contact tick recorded | `a2/parry.json` |
| chapter length, mode split, dead time | the project's human-like driver `.cache/playtest/driver.cjs --style player|impatient --noshots` (copied into my workspace) + `tools/deadtime.cjs` + `a2/modes.js` | `a2/drv/*/log.json` |
| HUD in play | `tools/study_shots.cjs` — real chapters (ch1 c1_trail, raid r_pursuit, ch5 c5_walk) with the stick held | `a2/a2_trail.png`, `a2/a2_ride.png`, `a2/shots.json` |

All paths above are under `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/`.
Image views used: 3 of 10.

---

## 2. Touch layout and the virtual stick

### 2.1 What is on screen (844×390, no insets) — [M] `getBoundingClientRect`, mm at ≈ 0.16 mm per CSS px

The conversion: an Android dp is 1/160 in = 0.159 mm and an iOS point ≈ 0.156–0.166 mm depending on model, so 1 CSS px ≈ 0.16 mm on
phones [S Android/Apple]. The 844×390 viewport is ≈ 135 × 62 mm.

| element | size CSS px | ≈ mm | centre (x, y) | when | vs. guideline |
|---|---|---|---|---|---|
| context «اضرب»/verb | 76 × 76 | 12.2 | (778, 324) — 66 px from right and bottom | always when a verb exists | OK (≥ 44 pt / 48 dp) |
| «صدّ» guard (hold) | 66 × 66 | 10.6 | (683, 287) | fights | OK |
| eye الفراسة (hold) | 64 × 64 | 10.2 | (682, 286) — same spot as صدّ | from c1_trail | OK |
| قربة waterskin (hold 0.6 s) | 56 × 56 | 9.0 | (780, 234) | ch2, ch4 | OK |
| pause | 48 × 48 | 7.7 | (48, 36) top-left | play/dialogue/cine | OK (minimum) |
| stick ring / knob | 112 / 50 | 17.9 / 8.0 | floating: spawns where the left thumb lands in the left 45 % (0–380 px); rests at (118, 280) with opacity .3 | play | — |
| poise bar «الثبات» | 170 × 26 | 27 × 4 | top-left (171, 31) | fights | readable |
| objective box | ≈ 230–240 × 34 | — | top-right | play | 15.2 px text |
| prompt pill | 300–447 × 46–64 | — | next to the thumb it teaches (stick: left-middle; others top-centre) | tutorials | 16 px text (inherits the base) |

Gaps: صدّ↔اضرب centre distance 102 px ≈ 16 mm, edge gap ≈ 31 px ≈ 5 mm [M] (Android asks ≥ 8 dp spacing [S] — met).
Text: base 16 px; objective 15.2 px; hint line 13.6 px; dialogue 20 px; toast 16 px; key hints 11 px (desktop only) [C styles.css].

**Thumb reach [J]:** the primary verb sits 10.6 mm from both edges of the bottom-right corner — the easiest spot on a landscape phone.
صدّ/eye at ~26 mm from the right edge and ~16 mm up is still in the natural arc. The pause button in the top-left corner is a stretch
for the left thumb — acceptable for an infrequent action. The layout is fixed (no repositioning, no scale, no left-handed mirror).

### 2.2 Stick transfer curve — [M] knob offset → `input.move` magnitude → steady ground speed (flat-ish dunes)

| knob offset px (mm) | effective magnitude | hero speed m/s |
|---|---|---|
| 0–6 (≤ 1.0) | 0 (dead zone 0.12 × 56 = 6.7 px) | 0 |
| 7–10 | 0.006–0.067 | 0 (below `MOVE_STICK` 0.08 → starts at 10.7 px ≈ 1.7 mm) |
| 15 (2.4) | 0.168 | 0.56 |
| 20 / 25 / 30 | 0.27 / 0.37 / 0.47 | 0.90 / 1.24 / 1.57 |
| 36 (5.8) | 0.594 | 1.98 |
| 40 → 50 (6.4 → 8.0) | 0.68 → 0.88 | **2.00 (plateau)** |
| **51** (8.2) | 0.899 (+ the touch layer's run flag at raw > 0.9) | **5.00 (step)** |
| 56 / 80 | 1.0 | 5.0 (4.84 on a slope: target × (1 − 0.35·slope)(1 − 0.15·soft)) |

[C] `ui/touch.js:9` `R = 56, DEAD = 0.12, RUN = 0.9` (scaled radial dead zone — the method recommended by Sutphin [S]);
`actors/player.js:456–457` run when `mag > 0.9 || held('run')`, walk = `2.0 × min(1, mag/0.6)`.

**Findings [J]:** the dead zone and analog walk range are textbook. The problem is the run mapping: (a) 14 px of travel (36→50 px) do
nothing; (b) the run is a binary jump of ×2.5 within ~1 px, so a thumb that wobbles across 50 px toggles 2↔5 m/s (the knob turns gold
and back); (c) there is no hysteresis (enter and exit at the same 0.9); (d) for long rides and runs the thumb must stay pinned at the rim
with nothing to "lock" the run. DESIGN §4 says this is by design ("run 5.0 m/s when the stick passes 0.90") — the design, not the code,
is what should change.

### 2.3 Look (camera drag) — [M]

- 422 px horizontal drag = **90.0°** (0.2133°/px; full width 844 px = 180°), linear, no acceleration [M] — exactly DESIGN §4.
- Look touches start on the right 55 % of the screen (the left 45 % spawns the stick) [C touch.js:33]; the pointer is captured, so a drag
  may continue across the screen, but a comfortable right-thumb swipe of 200–300 px turns only 43–64° and a 180° look-back needs a
  full-width drag or two swipes [M/J]. Sensitivity setting 0.5–2.0× [C menus.js].
- A touch that starts on a hold button steers at 0.6× after 12 px (so the eye/guard thumb can look) [C touch.js:66–80].

---

## 3. Movement feel on foot — [M] 60 Hz ticks

| metric | value | how it comes about [C] |
|---|---|---|
| touch → first moved tick | 1 tick (stepped); real-time median **33 ms** (29–41, one 82 ms outlier) with drawing off [M, emulation] | pointermove is delivered just before the next rAF (Chromium/Android align continuous input to rAF [S]; observed: a move dispatched between stepped ticks reached touch.js only after an animation frame), then sampled by the next tick. A phone adds its render + compositor + scan-out time on top (not measurable here) |
| 0 → 50 / 90 / 99 % run speed | 5 / 16 / 32 ticks = 83 / 267 / 533 ms | `damp(speed, target, 9)` |
| 0 → 90 % walk | 18 ticks = 300 ms | same |
| run → < 10 % / → 0 | 10 / 24 ticks = 167 / 400 ms; slide 0.30 m | `damp(…, 14)` + snap below 0.02 |
| 90° turn while running | 10 ticks = 167 ms, speed stays ≥ 4.55 m/s, keeps running | `turnToward 540°/s` |
| 180° flip while running | 20 ticks = 333 ms, carries on 0.34 m, speed dips to 2.93 m/s, **no yaw overshoot** | speed × (1 − 0.5·smoothstep(1.0, 2.6, Δyaw)) |
| collision with a 1.0 m prop at 10° off-centre | 0 penetration (min centre distance = 1.35 m = r + 0.35), slides past at 4.42 m/s | radial push-out, `collide()` |
| slope / soft sand | run target −0…35 % uphill, −0…15 % on soft sand (measured 4.84 instead of 5.0 on dunes) | player.js:465 |

**Judgement:** responsive and predictable — on a par with the snappy end of mobile action games: no input smoothing on the stick,
instant facing (540°/s) and short stops. Two caveats: (1) instant 180° pivots with a 333 ms turn and no turn/skid animation can read as
"robotic" for a humanoid (no lean, no plant step); (2) the speed cut in a hard turn (to 2.9 m/s) is invisible to the player.

### 3.1 The circle-drift loop — [M] the most important feel bug

| test | result |
|---|---|
| stick held at 45° right-forward, no look input, 12 s | hero yaw turns **−40.1°/s**, path = **7.1 m circle**; the camera stays 44° behind the hero's heading for ever |
| stick flipped to straight back while running (no look input) | the camera rotated **−30.6°** in 1.5 s, bending the run |

Cause [C]: camera.js:665 `else if (idle > 1.5 && pl0.speed > 0.5) yaw = dampAngle(yaw, pl0.yaw, 0.9, dt)` + player.js:451 movement is
relative to `cam.yaw`. Each recenter step re-maps the held stick, the hero turns, the camera follows. Rate = λ × offset ≈ 0.9 × 45° ≈ 40°/s,
exactly as measured. This also explains part of P1-06's "the camera does not come back behind her" complaint in reverse: on foot it
comes back too eagerly; on the camel too lazily.

---

## 4. Camera

| item | value | label |
|---|---|---|
| follow arm on foot / riding | 4.2 m (measured horizontal 4.11 m at rest, pitch 12°) / 7.5 m (measured 7.6 m) | [C]/[M] |
| focus lag while running at 5 m/s | +0.23 m (4.34 vs 4.11 m) — exponential follow λ = 18/s horizontally, 10/s vertically (theory v/λ = 0.28 m) | [M]/[C camera.js:683] |
| FOV | 55° landscape, 72° portrait (stage rotated); ride beats set 62°; rifle 34° | [C] |
| pitch range | −15°…+65° (sky mode −85°…+10°) | [C camera.js:659] |
| auto-recenter on foot | after 1.5 s with no look input and speed > 0.5 m/s; λ = 0.9/s → 63 % in 1.1 s, 90 % in 2.6 s | [C] |
| auto-recenter riding | after 1.0 s idle and speed > 0.3 m/s; rate min(90°/s, 4 × error) | [C camera.js:664] |
| recenter when the camel stands still | **none** | [C] |
| frame-to-frame jitter (hero's screen position, running straight, real variable frames p95 46.8 ms) | median 0.046 px, p95 0.69 px, max 1.22 px; vertical drift range 5 px over 4.3 s (terrain bob) | [M rt.json, emulation] |
| spring arm | shortens at the first terrain/prop sample (λ 16 in, 2.5 out); boxes fade; canopies fade | [C camera.js:697–723] |
| fights | soft-lock on the attacker/nearest foe (LOCK smoothed λ 7), shoulder 0.35 m, `pickOrbit` keeps a target ≤ 9 m off the hero's head | [C] |

**Findings [J]:** the follow itself is clean (no measurable jitter, damped focus, arm collisions handled). The weaknesses are policy:
(1) the recenter feeds back into camera-relative steering (§3.1); (2) the riding camera never re-centres while the camel stands, so
after turning in place the player looks at her face (P1-06); (3) in the 3-raider screenshot (a2_fight3.png) Dhari's body overlaps the
winding-up raider: at 0.35 m shoulder offset the hero covers a large part of the attacker at ~2 m — readability of the telegraph depends
on the ground crescent and blade glint more than on the enemy's body.

---

## 5. Riding (camel) — [M] camera harness `mode=ride`, [C] player.js:403–440

| metric | value |
|---|---|
| speeds | walk 2.4 m/s, trot 5.5 m/s (hero: walk 2.0, run 5.0) — trot is **+10 %** over running |
| trot condition | stick **y > 0.9** (not magnitude): within ±25.8° of straight up; y in (0.2, 0.9] = walk; y ≤ 0.2 = stop |
| steering | tank style: yaw += −x · 75°/s (× 0.55 below 0.3 m/s); measured 48°/s from full right while slowing to a stop, 39.6°/s at walk with stick (0.54, 0.84) → turn radius 3.5 m |
| turning while trotting | max x ≈ 0.436 before y drops under 0.9 → ≈ 33°/s → **turn radius ≈ 9.6 m**, any sharper turn falls to 2.4 m/s |
| 0 → 90 % trot | 56 ticks = 0.93 s (`damp λ 2.5`) |
| stop from walk | < 0.5 m/s after 24 ticks (0.4 s), 0.58 m |
| stick back | nothing (no stop-turn, no reverse) |
| camera | 7.5 m arm; follows heading only while moving (above) |

Real-world reference [S]: a dromedary sustains ≈ 40 km/h (11 m/s) and bursts to ≈ 65 km/h. The game's trot (19.8 km/h) is a jog; in
a pursuit chapter (r_pursuit, prompt «اسحب إبهامك إلى أقصى الدائرة… والذلول تشدّ خلف العجاج») this undersells the chase. The separate
camel diagnosis (p3_diag_speed) owns the gait; my point is the **control mapping**: trotting and steering are mutually exclusive above 26°.

---

## 6. Combat — the TIMING table, measured and read

### 6.1 Dhari (sword) — [C] combat.js:58–103 `TIMING`, [M] combat.json

| action | numbers |
|---|---|
| move in a fight | 1.6 m/s (1.0 guarding), relative to the lock (up = toward him), no running; measured closing 7 m took 2.17 s |
| strike (tap «اضرب») | swing starts the tick the tap is sampled; **impact at 11 ticks = 183 ms** [M] (slash 0.30→0.53 at 1.3×); lunge 0.35 m into reach |
| hit-stop on Dhari's hit / counter / taken / parry | 3 / 4 / 3 / 2 **ticks** [C]; measured 3 ticks frozen on a hit [M] |
| combo | slash → slash2 → thrust; next blow allowed from impact + 0.15 s to impact + 0.5 s (0.45 s after the 3rd); a press is buffered 0.3 s [C]; measured 2nd swing 23 ticks after the 1st with taps every 12 ticks [M] |
| back to ready after a single blow | 44 ticks = 733 ms [M] |
| guard (hold «صدّ») | block = −8 poise, push 1.2 m/s |
| parry | guard pressed ≤ 0.18 s before contact [C]; measured: press 9 ticks before contact → parry, 11 ticks → block [M]; contact lands 1–2 ticks after the telegraph's announced time → **~150 ms effective window relative to the visible cue** [M] |
| parry reward | slow-mo 0.3× for 0.25 s, foe staggers 0.6 s, counter window 0.6 s (one blow = 75 poise = 3× a normal blow) |
| dodge (flick on the right side, ≥ 40 px in ≤ 180 ms, or Space) | 0.35 s, i-frames 0.2 s, 1.5 m (measured 1.57 m, 20 ticks), cooldown 0.15 s; allowed from ready/guard/after-impact/recoil/parry |
| Dhari's poise «الثبات» | 100; hit −30, block −8; +12/s after 3 s untouched; 0 → down 1.6 s + get-up 0.7 s, then 1 s with no attacks; **3 knockdowns = defeat** → beat restart with help + 1 |

### 6.2 Raiders — [C] TIMING + raiders.js, [M] guard-only runs

| item | numbers |
|---|---|
| wind-up (telegraph: blade glint + red ground crescent + grunt) | basic/feinter 0.6–0.8 s (measured 0.61–0.80), leader 0.45–0.6 s (measured 0.47–0.59; after his first charge 0.45–0.52); +0.35 s on the very first telegraph of the tutorial; +0.2 s per help level; +0.2 s after two foes are down |
| active window | 0.12 s, reach 2.4 m / 80° (thrust 3.0 m / 36°); charge: 0.8 s crouch then 6 m/s, unblockable (knockdown if not dodged) |
| recovery | 0.7 s (blows land +50 % = 37 poise) |
| attack tokens | **1 attacker at a time** (default `maxAttackers 1`, forced 1 at help ≥ 1); ≤ 3 engaged, the rest hang back at 11 m |
| gap between attacks | 0.9–1.6 s × (1 − 0.2 × min(2, n − 1)) + 0.4 s per help [C] |
| measured cadence, 3 basic raiders, player only holding «صدّ» | **6 telegraphs in 20 s**, gaps 2.53–3.50 s (mean 3.06 s), max simultaneous attackers 1, all 3 within 4 m, 7 blocks / 0 hits / 0 ripostes, poise 100 → 53 [M] |
| measured cadence, the raid leader (harness tuning), guard only, 24 s | 8 telegraphs, gaps 1.82–3.47 s (mean 2.69 s), kinds slash/double/thrust, 10 blocks, 0 hits [M] |
| foe poise / damage | basic 100 (raid wave 3: 130), leader 160 in the core, **420 in the raid duel at help 0** (340/320/300 with help). Normal blow 25 (×0.5 against a committed attacker), recovery 37, counter 75 → the duel needs ≈ 17 open blows or 6 counters |
| defensive AI | after being hit a foe may raise guard (25 %, 60 % after two in a row); leader catches open blows 50 % (raid duel 70 %) → deflect + riposte 0.25 s later |
| morale | 3 perfect parries in a row → one basic raider may flee (60 %) |

### 6.3 Wolves, QTE, rifle — [C]

| encounter | numbers |
|---|---|
| ch1 ridge wolf `duel` | telegraph (crouch) 1.0 s, leap 0.6 s; a swing counts only in the leap's last **0.6 s** (`WINDOW`), a swing during a crouch/feint locks the staff **0.8 s** (`WHIFF`) or until that leap lands; feint chance 0.4, two good swings drive it off; measured fight with the driver: 6.8 s (two lunges) [M] |
| ch3 wolf waves | 3 / 4 / 5 lunges, gaps 3 / 2.5 / 2 s, feints 0 / 0.3 / 0.35, one double in wave 3, telegraph 1.2 s (+0.4 s per retry, +0.8 s quiet); measured beat 96 s with 21 telegraphs, 14 lunges, 12 repelled, 7 feints [M driver] |
| close quarters QTE | glint after 0.35–0.8 s, tap within **0.5 s**, 2 tries, real-time clock |
| matchlock (raid) | hold 1.2 s to steady, tolerance 4°, FOV 34°, view eased 7° off the target, reload 6 s; measured driver run: 2 shots [M] |

### 6.4 Combat findings [J unless marked]

1. **Pressure is low for "three enemies".** A telegraph every ~3 s with one attacker means the player is never asked to read two
   threats; most of the fight is waiting. Attack tokens keep it readable on a phone (a good choice), but with one token and ~3 s between
   telegraphs the attacks never overlap or chain between foes, so wave 3 feels like wave 1 with more bodies. Good for a first fight,
   flat by wave 3.
2. **Defence is cheap.** Block costs 8 poise and blocks everything except the charge; holding guard for 20 s vs 3 raiders cost 47 poise
   and 0 hits [M]. Poise does not regenerate while being hit within 3 s, so turtling eventually fails (~40 s), but the incentive to parry
   is reward-only.
3. **Offence is long against the duel leader**: 420 poise with 70 % catch at help 0 (≈ 17 open blows or 6 counters). The flawless bot
   needed 17.4 s; a human will mostly fight a long parry-counter loop. [D STATE: "masher loses at help 0 15/20, always wins with help"].
4. **Hit-stop and slow-mo are tick-based** → frame-rate dependent feel (§0.6). Sakurai describes hit-stop as a short simultaneous
   freeze scaled by hit strength [S]; the absolute time is what the eye reads.
5. **Telegraph/contact offset of 1–2 ticks** shrinks the visible parry window to ~150 ms (§6.1). On touch, where tap-to-photon is
   typically ~50–125 ms on commodity devices [S Jota et al.], a few tens of ms matter.
6. **Dodge input conflicts** with the right thumb on «صدّ» (§0.8). There is no target switching (lock = attacker or nearest).
7. **Variety:** one weapon set per fight (sword/staff/brand/jambiya change reach/damage only), three raider styles + leader. No heavy
   attack, no charge-up, no environmental verbs. For a story game this is acceptable in scope; the issue is tempo, not move count.
8. **Combat share of the game:** with the flawless bot, beats that contain fighting total ≈ 4 min of ~25 min (ch1 ridge 19 s, ch3 wolves
   96 s, raid rifle 23 s + wadi 62 s + duel 43 s) [M driver]; pure sword combat in the raid was 45 s (waves 5.3 / 8.7 / 13.6 s, duel 17.4 s).
   A human with retries will be higher, but combat is a seasoning, not the main loop.

---

## 7. HUD — what the player sees

**Exploration** [M shots.json, a2_trail.png]: objective box (top-right, 15.2 px, pulses when new), a prompt pill next to the thumb it
teaches (447 px wide over the top-centre in c1_trail), a bark/toast at the bottom centre between the thumbs, the eye button, the stick,
pause. From ch3 the horizon strip (sun bearing, الجدي, سهيل) top-centre; ch2/ch4 the قربة with a fill level and low-water pulse. In the
c1_trail frame three text elements were visible at once (objective + 2-line prompt + bark). No minimap, no compass before ch3, no
health outside fights (thirst is shown by the قربة and a heat vignette).

**Fights** [M a2_fight3.png]: pause, poise bar «الثبات» (turns red and pulses < 30 %), «صدّ», «اضرب» (gold ring = counter window; pulsing
= QTE glint; greyed = whiff lock), the attacker's blade glint and red ground crescent, an edge glint when the attacker winds up off
screen, screen-edge flashes for hit (red), block (ivory), parry (gold). No foe poise bars, no count of remaining foes.

**Riding** [a2_ride.png]: objective, horizon strip, a 2-line prompt pill over the left-middle of the view (it covers the companion
rider), eye, stick.

[J] The HUD is restrained and diegetic in spirit — good for a narrative game. Weak points: prompt pills are long sentences (up to
~55 characters) placed over the play view; nothing tells the player how many foes remain or which one is next beyond the glint.

---

## 8. Gameplay loop

### 8.1 Length per chapter — human-like driver, style `player` (walks with the stick, reads at ~1.3 s per tap) [M] vs docs [D]

| story # | chapter | measured now | docs (DESIGN §5) | longest event-free gap [M deadtime] | interactive (play, not scripted) [M] |
|---|---|---|---|---|---|
| 0 | الافتتاحية (6) | 43.7 s | 0.7 min | 9.6 s | 47 % |
| 1 | الوضحا (1) | 198 s (3.3 min) | 3.3 | 24.6 s (c1_calm→ride) | 72 % (58 % on foot, 14 % riding) |
| 2 | المسير (2) | 245.9 s (4.1 min) | 4.2 | 45.7 s (c2_march start) | 77 % (49 % riding at a locked 2.4 m/s) |
| 3 | ليلة سهيل (3) | 230.8 s (3.8 min) | 3.8 | 54.6 s (c3_polaris start) | 54 % (39 % dialogue) |
| 4 | الفزعة (7) | 274.3 s (4.6 min) | 4.6 | 71.6 s (r_return), 62.5 s (r_pursuit start) | 66 % |
| 5 | حقّ الملح (4) | 272.6 s (4.5 min) | 3.6 | 49.5 s (c4_collapse→cairn 1), 47.8 s (cairn 2→3); only 9 events | 70 % (68 % riding, 3 % on foot) |
| 6 | الهيبة (5) | 236.4 s (3.9 min) | 3.9 | 66.3 s (c5_signal) | 35 % (42 % dialogue, 15 % cinematic) |
| | **total** | **1 502 s ≈ 25.0 min** | 24.1 min | all < 90 s (EXCITEMENT goal met) | **≈ 62 %** (time-weighted) |

Impatient style (taps dialogue every 0.2 s, pushes the stick through cinematics): cold open 28 s [M]; the other impatient runs were
stopped to free the shared host — docs give ch1 2.8 / ch3 3.5 / raid 4.0 min [D].

**Where the 25 minutes go [M, time-weighted over the 7 player-style runs]:** riding ≈ 416 s (**28 %**; ch2 49 %, raid 30 %, ch4 68 %,
much of ch2 at a locked 2.4 m/s lead pace), on foot ≈ 34 %, dialogue ≈ 359 s (**24 %**; ch3 39 %, ch5 42 %), cinematics ≈ 137 s (9 %),
scripted moves ≈ 4 %. The bot reads at 1.3 s per line; a real reader is slower, so the dialogue share for humans is higher [J].
**The camel — the weakest control scheme (§5) — carries more than a quarter of the play time** [M/J].

Beat breakdown [M]: ch1 scream 25 s · chase 21 · trail 40 · ridge 19 · calm 23 · ride 28 · mud 43; ch2 march **130 s** (53 % of the
chapter at a fixed pace) · ration 17 · wall 32 · storm 31 · return 24 · dusk 13; ch3 fire 53 · polaris 21 · wolves 96 · alpha 30 · suhail
31; raid alarm 31 · pursuit 51 · rifle 23 · wadi 62 · duel 43 · return 65; ch4 stranger 66 · collapse 35 · search 54 · search2 87 · ridge 31;
ch5 scout 14 · walk 34 · words 34 · stare 10 · verdict 14 · signal 65 · staff 64. No anomalies, no errors in any run.

Note: the bot is flawless in fights and never gets lost; a first-time human will be slower (EXCITEMENT/STATE estimate the raid at
6.5–8 min for a human [D]). The driver ran the 80 m storm out in 31 s — running is allowed there (§9, C2-07).

### 8.2 The first minute (onboarding) — [M] ch6 + ch1 driver events

| t (s) | what |
|---|---|
| 0–15 | card «الربع الخالي — صيف ١٨٩٩م», cinematic: six rifles rise (7.4–9.9 s) — **no control** (skippable from 3 s) |
| 15 | control: one prompt — walk (pace locked at 1.5 m/s toward the fire, stopping only waits) |
| 19.5 / 25.5 | two shots kick sand |
| 34.9 | «وقّف!» → freeze, title, «قبل ثلاث ليالٍ…» (cards to 44.3) |
| 44–52 | ch1 card + cinematic (فهيد runs in) |
| ~52 | control: walk to the pen; ~58 s first context verb (hold 1 s on the snapped hobble) |
| ~62 | a look prompt; ~70 s the chase (run) |

≈ 20 s of the first 60 s are interactive (33 %) and they use one verb with no failure state. EXCITEMENT's goal "first threat within
60 s" is met (rifles at 7 s) — but as a cinematic, not as play [J]. Teaching is one-pattern-at-a-time with prompt pills next to the
thumb (good) [C hud.js:193].

### 8.3 Choices, flags, replay value — [C director.js:28, D DESIGN §6]

Flags: `ration` (self/child/elder) · `gaveWater` · `sawWolfPrint` (optional discovery) · `leftRifle` · `raid` (spare/ransom) · ch5 answers
(3 × 3) → `haybah` 0–4. Effects are lines, who drinks, the thirst state of ch4's search, the stare length (8 − 0.6 × haybah s, min 5) and
the verdict wording. **One route, one ending, no bad ending** by design. Replay value: chapter select (unlocked chapters, saved flags or
defaults) and the ending recap ("ما حملتَه من الرحلة": time, retries, ration). [J] Replay is low by design: ~25 min, linear, choices
visible mostly as text.

### 8.4 Progression — [C]

No skills, upgrades, inventory, currency, collectibles or achievements exist in the code. Equipment is scripted per chapter (staff ch1,
brand ch3, jambiya gift ch3 → close-quarters QTE uses it, sword + matchlock in the raid, the staff handover in ch5). The only
"progression" is hidden and session-scoped: each lost fight/wave adds help (telegraph +0.2 s, foe poise −20 %, one attacker; wolves
telegraph 1.2 → 1.6 → 2.0 s and fewer lunges) — remembered per fight id for the session, shown nowhere [C combat.js:16–18, ch3.js:466].

### 8.5 Save / continue — [C save.js, director.js]

Checkpoint at every beat start (~41 beats → one every ~36 s of play), flags committed on each choice, retries counted. Storage =
`localStorage` key `hs1899.save.v1` (v2 format); `net.js` is a stub, so there is **no cloud save** [ENV-FACTS]. Continue resumes the
last beat with its thirst/flags snapshot. Interruption: `visibilitychange` pauses and opens the pause menu; a resume inside a test
window restarts that beat (UX-05) [C main.js:33, steady.js:14]. Risk [S WebKit]: Safari's ITP deletes all script-writable storage of a
site after 7 days of Safari use without interaction with it — a player who comes back after a week can lose the save (home-screen web
apps are exempt).

### 8.6 Settings / accessibility — [C menus.js:150–156, save.js]

Present: quality (auto/low/medium/high), master/music/sfx volume, look sensitivity 0.5–2.0×, invert Y, eye hold/toggle, text size
1 / 1.15 / 1.3, haptics (Android only; the row is shown on iOS too — UX-11). Every audio cue has a visual twin (DESIGN §4). Landscape-only
with a rotated stage for portrait.
Missing (for a touch action game): left-handed mirror, button size/opacity/position, camera-shake/flash reduction, hold → toggle for
guard/«اثبُت»/drink, auto-advance and text speed for dialogue, a voice volume slider (default exists, no UI), difficulty/assist choice
(help exists but is automatic and invisible), fullscreen / add-to-home-screen prompt.

### 8.7 Dead time — [M deadtime.cjs, player style]

Every chapter is under EXCITEMENT's 90 s ceiling. The longest event-free stretches are at chapter/beat *starts* and on rides: ch2 march
opening 45.7 s and 40.5 s, ch3 opening 54.6 s (the fire dialogue), raid pursuit opening 62.5 s and the return ride 71.6 s, ch4 49.5 s
and 47.8 s between cairns (9 events in 4.5 min), ch5 c5_signal 66.3 s. These are rides and
dialogues — low-agency time rather than empty time [J].

---

## 9. Playtest notes — fixed vs still open (honest, code-checked where it matters for my area)

Scope of the file: 127 playtest notes (P1/C2/C3/C4/C5/UX), 5 owner notes (أ), 3+1 review (ب), 4 gallery (ج), 14 external (و), 59
proposed additions. By the briefs: phase 1 (FIXES-P1.md) targeted ≈ 51 P/C/UX ids + أ١–٥, ب١–٢, ج, و٣/و٧; phase 2 briefs ≈ 20 more
(C2-13/14/16/20/21, C3-03/04/05/08/09/16/18/19/20/25/26, C4-07/21, C5-10, P1-12) [D]. So **≈ 71 of 127 were in a fix brief**; of the
≈ 56 not in any brief, many old-ch1 «الأثر» notes are superseded by the ch1 rewrite. STATE.md lists the rest as phase 3 (task #18).

### 9.1 Notes in my area, checked against the code

| id | topic | status | evidence |
|---|---|---|---|
| C3-03 | random taps repel all wolves | **fixed** | wolves.js:33–34 `WINDOW = 0.6`, `WHIFF = 0.8` lockout; feints from wave 2 |
| C3-04 | wolf fight = 12 identical taps, eye useless | **partly** | feints, grapple QTE, music, eye shows feint wavering; still one wolf at a time, gaps 2–3 s |
| C3-05 | endless retries | **fixed** | ch3.js:466–480 graded help; مسفر steps in after the 3rd failed try (:473) |
| C3-09 | rim wolves slide / snap 180° | **partly** | `TURN_MAX 10 rad/s`, vertex-shader trot; STATE lists "C3-09 wolves line-up" as remaining |
| C3-11 | walking during «اثبُت» | **fixed** | steady.js:117 `limit('hold', HOLD_LIMIT)` |
| C3-25 / C3-26 | no attack music / first wolf off-screen | **fixed** | ch3 `music_battle`; wolves.js "first lunger starts inside the view" |
| C5-06 / C5-07 | walk fails on a thumb slip / looking turns him | **fixed** | steady.js:30 `WALK_SLIP 0.15` + failure `why`, ch5.js:17/363 retry point and guided third try; steady.js:179 `limit({toward})` |
| P1-16 / C5-04 | target behind Dhari's head in holds/stare | **fixed** | camera.js `pickOrbit` (C5-04/P1-16 comment) |
| UX-05 | pause/call inside a test fails you | **fixed** | steady.js:14/78 + main.js:33 |
| C2-04 | pushing a standing camel drains thirst like running | **fixed** | survival.js:124 drains by `player.groundSpeed` |
| **P1-06 / C4-20** | camel: stick back does nothing, side turns in place, camera not behind a standing camel | **open** | player.js:410–411 (`my > 0.2`, tank turn ×0.55), camera.js:664 (`speed > 0.3`) |
| **C2-07** | you can run through the whole storm | **open** | ch2.js has no `run:false` in c2_storm / c2_return (only `speedMul 0.8` headwind at :459); the driver crossed the storm in 31 s |
| **UX-10** | small targets/text | **open** | styles.css:255 `.seg button {min-height: 34px}`, :111 strip labels 10 px |
| UX-11 | menus silent; haptics row on iOS | not verified (haptics: Android-only in juice.js; row still shown) |
| C4-08 | cairn orb + auto camera turn make the search trivial | **partly open** | ch4.js still calls `cam.frame()` on cairns (:623) — not re-measured |
| P1-20 | 0.4 s pop onto the saddle | not verified |
| P1-07/08/14/18 | old «الأثر» pacing | **superseded** by the ch1 rewrite |

### 9.2 Proposed additions relevant to controls — none implemented [C grep]
"حزمة إحساس الركوب" (camera-relative camel steering, back = turn, camera return), "تحكم معكوس للأعسر، وحجم الأزرار وشفافيتها",
"تقدّم تلقائي للحوار وسرعة النص", "بطاقة السالفة عند الاستكمال", "زر ملء الشاشة / أضف للشاشة الرئيسية", "سجل الرحلة": no code for any of
them (no `requestFullscreen`, no left-hand/size settings, no auto-advance, recap only at the ending).

---

## 10. Recommendations (ranked; each fits a web game on phones with this architecture)

| # | what | class | impact | effort | why (evidence) | test |
|---|---|---|---|---|---|---|
| R1 | **Continuous speed curve + run lock.** Walk 0–2.0 over 11–36 px, jog ramp 36→50 px to ~3.5, run ≥ 50 px; hysteresis (enter 0.92 / exit 0.85); push past the rim ≥ 0.4 s = auto-run until the thumb lifts (knob locks gold). Re-tune run to ~5.5–6 m/s with the camel diagnosis | needs_adaptation | high | S | §2.2 cliff: 14 px dead plateau + ×2.5 step in ~1 px | stick sweep: speed monotonic, no step > 0.6 m/s per 2 px; playtest "run feels slow" rating |
| R2 | **Kill the circle drift**: lock the movement basis while the stick is held (store cam.yaw at touch-down; re-base only when the stick direction changes > 45° or the thumb lifts), and recenter only when the stick is roughly forward (|x| < 0.3, y > 0) | apply_directly | high | S | §3.1: 40°/s, 7.1 m circle | `study_move` diagonal hold: hero yaw rate < 3°/s over 10 s; 180° flip: camera yaw change < 5° in 1.5 s |
| R3 | **Camel control parity**: camera-relative steering (turn toward the stick direction at 75–90°/s), trot by magnitude not y, stick back = turn around, camera recenters behind a standing camel after 1 s; coordinate the trot/gallop speed (≥ 7–8 m/s for chases) with p3_diag_speed | needs_adaptation | high | M | §5 (trot only within ±26°, +10 % over running), P1-06/C4-20 open, and riding is **28 % of all play time** (§8.1) | turn radius at full speed ≤ 6 m; trot kept while steering 60°; camel ≥ 1.4× run speed |
| R4 | **Time-based hit-stop and slow-mo** (e.g. 60 / 80 / 50 / 40 ms instead of 3 / 4 / 3 / 2 ticks), also counted on the combat clock | apply_directly | medium | S | §6.4.4 frame-rate dependence (25–100 ms for the same hit) | freeze duration within ±8 ms at 30/60/120 Hz in a dt-sweep test |
| R5 | **Align the telegraph with contact** (announce `in` = the real contact tick) and consider a 0.20 s parry window on touch | needs_experiment | medium | S | §6.1: contact 1–2 ticks after the cue → ~150 ms visible window | parry sweep: boundary within ±1 tick of the nominal window measured from the crescent |
| R6 | **Raise fight tempo in waves 2–3 / duel at help 0**: allow 2 attack tokens with ≥ 0.4 s telegraph offset, shorten the token gap, make block cost scale (e.g. 12–15) so parry/dodge matter | needs_experiment | high | M | §6.2: one telegraph per ~3.1 s vs 3 foes; 20 s of pure guarding = 0 hits | telegraphs/min 30–40 at wave 3; guard-only bot falls within 20–25 s; human win rate per wave ≥ 70 % at help 0 |
| R7 | **Dodge from the guard thumb**: a swipe that starts on «صدّ» and leaves it ≥ 30 px fast = dodge in that direction (or a small dodge button above «صدّ») | needs_adaptation | medium | S | §0.8 guard→dodge needs lift + re-touch | time guard-held → dodge started < 150 ms in a scripted touch test |
| R8 | **Touch settings**: left-handed mirror, button scale 85–130 %, opacity, hold→toggle for all holds, shake reduction; fix UX-10 (≥ 44 px) | apply_directly | medium | M | §8.6, UX-10 open | settings present; all interactive targets ≥ 44 CSS px in the existing K-12 layout check |
| R9 | **Hand over control within 5 s of «ابدأ الرحلة»**: start the cold-open walk under the rising rifles instead of after a 15 s cinematic | needs_adaptation | medium | M | §8.2: 15 s to first input, 33 % interactive in the first minute | first input ≤ 5 s; ≥ 60 % interactive in the first 60 s (driver) |
| R10 | **C2-07**: `run: false` + time-based gusts in c2_storm/c2_return | apply_directly | low | S | §9.1, driver crossed the storm in 31 s | storm + return ≥ 60 s for the driver; all 5 return gusts hit |
| R11 | **Session QoL for short mobile sessions**: dialogue auto-advance + text speed; a 2-line "السالفة" recap card on Continue; one-tap "add to home screen" hint (also protects saves from Safari's 7-day storage cap) | needs_adaptation | medium | M | §8.5 localStorage only, ITP cap [S]; proposed additions not implemented | resume-after-7-days survives as a home-screen app; recap shown on every Continue |
| R12 | **Combat framing**: raise the fight shoulder offset (0.35 → ~0.6 m) or orbit so the attacker's upper body is never covered by Dhari during a wind-up | needs_experiment | medium | S | a2_fight3.png: the attacker overlaps the hero | in-page check: attacker head + blade tip visible (not behind Dhari's capsule) for ≥ 95 % of telegraph frames |

Not recommended [J]: a full action-RPG progression (skills/loot) — it does not fit a ~25-min authored narrative and would cost more than
it returns; a gyro-aim mode — one rifle beat does not justify it.

---

## 11. Limits

- No real phone: all frame-time/latency numbers beyond game ticks are SwiftShader emulation on an overloaded shared host (load average
  15–18); the first real-time attempt with drawing ON produced 1.3 s frames and was discarded. Display/compositor latency (typically the
  largest part of tap-to-photon on phones) was not measurable.
- The playtest driver is a bot: flawless in fights, never lost; human lengths will be longer and fight retries are not represented.
- Fight measurements used the combat harness tuning (core TIMING); the raid's per-wave overrides (wave 3 poise 130, catch rates, duel
  poise 420) were read from code, not measured in the chapter.
- Playtest-note status was code-checked only for the controls/camera/combat items listed in §9.1; the rest is from the briefs/STATE.
- I did not test portrait (rotated stage), gamepad or keyboard, nor the quality tiers' effect on frame rate.
- mm values assume ≈ 0.16 mm per CSS px (true within ±5 % on current iPhones/Androids).

---

## 12. Sources

Project (local, identical to the deployed source):
- Code: `game/src/ui/touch.js`, `game/src/core/input.js`, `game/src/actors/player.js`, `game/src/actors/camera.js`, `game/src/systems/combat.js`,
  `game/src/systems/juice.js`, `game/src/actors/raiders.js`, `game/src/actors/wolves.js`, `game/src/ui/combat-hud.js`, `game/src/ui/hud.js`,
  `game/src/ui/menus.js`, `game/src/ui/styles.css`, `game/src/core/save.js`, `game/src/systems/director.js`, `game/src/systems/steady.js`,
  `game/src/chapters/{index,ch1,ch2,ch3,ch4,raid}.js`
- Docs: `docs/DESIGN.md` §3–§8, `docs/EXCITEMENT.md`, `docs/STATE.md`, `docs/PLAYTEST-NOTES.ar.md`, `docs/FIXES-P1.md`, `docs/briefs/P2-*.md`
- Measurement scripts (mine): `/home/user/lw/study_play/game/tools/study_move.cjs`, `study_rt.cjs`, `study_combat.cjs`, `study_parry.cjs`, `study_shots.cjs`

External:
- Apple — touch targets ≥ 44 × 44 pt: [Apple design tips](https://developer.apple.com/design/tips)
- Google — touch targets ≥ 48 × 48 dp ≈ 9 mm, 8 dp spacing: [Android accessibility help: Touch target size](https://support.google.com/accessibility/android/answer/7101858); [web.dev: Accessible tap targets](https://web.dev/accessible-tap-targets/)
- W3C — target size discussion (1 Apple pt ≈ 1 CSS px): [W3C mobile a11y list](https://lists.w3.org/Archives/Public/public-mobile-a11y-tf/2015Dec/0035.html)
- Chromium aligns touchmove/pointermove to requestAnimationFrame (Android for years, desktop since Chrome 60): [Chrome for Developers: Aligned input events](https://developer.chrome.com/blog/aligning-input-events)
- Scaled radial dead zone: [Josh Sutphin, "Doing Thumbstick Dead Zones Right" (Game Developer)](https://www.gamedeveloper.com/disciplines/doing-thumbstick-dead-zones-right)
- Input latency in games (≈ 133 ms average, 67 ms for the most sensitive genres, ~200 ms distracting): [Wikipedia: Input lag](https://en.wikipedia.org/wiki/Input_lag); [Mick West, "Measuring Responsiveness in Video Games"](https://www.gamedeveloper.com/design/measuring-responsiveness-in-video-games)
- Touch latency perception (commodity devices up to ~125 ms; users notice far less): [Jota, Ng, Dietz, Wigdor, "How fast is fast enough?", CHI 2013 (dblp)](https://dblp.uni-trier.de/rec/conf/chi/JotaNDW13.html); [Microsoft Research: High-Performance Touch](https://www.microsoft.com/en-us/research/?p=187424)
- Camera design pitfalls: [John Nesky, "50 Camera Mistakes", GDC 2014](https://gdcvault.com/play/1020460/50-Camera); [Game Developer summary](https://gamedeveloper.com/design/video-50-common-game-camera-mistakes----and-how-to-fix-them)
- Hit-stop: [Sakurai's Famitsu column on hitstop (Source Gaming translation)](https://sourcegaming.info/2015/11/11/thoughts-on-hitstop-sakurais-famitsu-column-vol-490-1/); [SSB Wiki: Hitlag](https://www.ssbwiki.com/Hitlag)
- Safari storage cap (7 days of Safari use without interaction; home-screen web apps exempt): [WebKit: Full Third-Party Cookie Blocking and More](https://webkit.org/?p=10218); [WebKit bug 237350](https://bugs.webkit.org/show_bug.cgi?id=237350)
- Camel speed (≈ 40 km/h sustained, ≈ 65 km/h bursts): [Britannica: Arabian camel](https://www.britannica.com/animal/Arabian-camel); [Wikipedia: Dromedary](https://en.wikipedia.org/wiki/Dromedary)
