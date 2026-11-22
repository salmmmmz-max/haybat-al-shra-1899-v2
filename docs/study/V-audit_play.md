# V-audit_play — adversarial verification of A2 (controls, camera, combat, gameplay loop)

Reviewer role: try to refute `A2-current-controls-combat-gameplay.md`. Study phase, read-only: nothing in the game was changed, nothing
deployed, no Higgsfield calls. Date 2026-11-21.

**Labels:** **[M]** measured by me in my own copy (command + numbers) · **[C]** read from code (file:line) · **[S]** external source I
opened · **[J]** my engineering judgement · **[NV]** not verifiable from this session.

## 0. Verdict in one paragraph

A2's **measurements are solid and fully reproducible**: every deterministic number I re-ran (stick curve, accel/stop/turns, circle drift,
collision, camel, strike, hit-stop ticks, 3-foe cadence, guard-only run, leader cadence, dodge, parry sweep, button rects, 3 driver
chapters event-for-event) came out **identical**, and the real-time latency emulation reproduced (~32 ms). The weaknesses are in the
**interpretation and in four recommendations**: (1) the parry window is not "effectively ~150 ms" — it is still ~170–180 ms, only shifted
1–2 ticks after the cue, and R5's "align the cue with contact" would *remove* the only latency slack a phone player has; (2) slow-mo is
already time-based (only hit-stop is tick-based); (3) R2 as written (lock the movement basis while the stick is held) would break
steering with the camera thumb, which is how the hero is steered today; (4) R1 omits that raising the run speed or adding a 2–3.5 m/s jog
runs straight into the run-animation cadence cap found by the motion diagnosis (42 % → 52 % foot skate); (5) "running feels slow" has
several causes and the stick step is not shown to be the main one; (6) riding is 28 % of time but 43 % of that riding is pace-capped
(no trot possible), so trot/speed changes touch ~15 % of play, steering 28 %; (7) the first minute is ~45 % interactive, not ~33 %, and
the cold open already hands over control at ~3.5 s to anyone who taps skip. Overall: **reliable as measurement, medium-reliability as
diagnosis; fix R1, R2, R5, R11 before the synthesis adopts them.**

Tally: 25 items checked (13 key findings + 12 recommendations). 10 fully confirmed (F2, F3, F8, F9, F10, F13, R7, R8, R10, R12).
15 have a problem: F1, F4, F5, F6, F7, F11, F12, R1, R2, R3, R4, R5, R6, R9, R11. In most of them the measurement is right and the
reading or the scope is off. No measured number was found to be fabricated.

## 1. What I re-ran (my workspace `/home/user/lw/verify_audit_play`, built with `node tools/build.mjs --dev --harness` and `--tag vap`)

Host load during my runs: 0.04–4.3 (A2's ran at 15–18). SwiftShader headless Chromium, 844×390, `hasTouch/isMobile`, real CDP touch.
**Emulation, not a phone.** Outputs: `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/v_audit_play/`.

| A2 script / run | my output | result |
|---|---|---|
| `tools/study_move.cjs` (copied unchanged) | `v_audit_play/move.json` | **all deterministic fields identical** (stickCurve 20 points, accelRun 1/5/16/32 ticks, decel 10/24 ticks 0.305 m, turn90 10 ticks, flip180 20 ticks / −30.6° cam, diagonalHold −40.1°/s r 7.1 m, collision 0 penetration, camelTrot 56 ticks, camelSteerMoving 39.6°/s @ 2.4 m/s, camelStop 24 ticks). Only the draw-on real-time block differs (host): median frame 346 ms (A2 1305 ms) — meaningless in both cases |
| `tools/study_rt.cjs` | `v_audit_play/rt.json` | touch→first moved tick **31.4–32.4 ms** (A2: 29–41, one 82 ms) — reproduced. Hero screen jitter median **0.001 px, p95 0.16, max 0.51** (A2: 0.046 / 0.69 / 1.22) — same conclusion (sub-pixel), **values depend on host frame pacing** |
| `tools/study_combat.cjs` | `v_audit_play/combat.json` | **every field identical** (buttons, strike 11 ticks, hit-stop 3, combo, 3-foe 6 telegraphs / gaps 3.13–2.53 / 7 blocks 0 hits poise 53, dodge 1.57 m, leader 8 telegraphs) |
| `tools/study_parry.cjs` | `v_audit_play/parry.json` | **identical** (11 offsets) |
| driver `--style player` ch6, ch1, ch7, ch4 | `v_audit_play/drv/*/log.json` | ch6 / ch1 / ch7: **states and all 24 / 105 / 142 events identical** to A2's logs (44.5 / 198.5 / 275 s). ch4: see §1.1 |
| `a2/modes.js` + `tools/deadtime.cjs` on A2's 7 logs | — | total 1503 s; riding 27.7 %, on foot 34.7 %, dialogue 23.9 %, cine 9.1 %, scripted 4.5 % → interactive 62.4 %; deadtime ch4 9 events / 49.5 s, ch5 66.3 s, ch2 45.7 s, ch3 54.6 s, raid 71.6 s — **all reproduced** |
| new: `tools/verify_extra.cjs` (mine) | `v_audit_play/extra.json` | see §3 (look-steer, wobble, overshoot, hit-stop/slow-mo vs frame rate, standing-camel camera) |

### 1.1 ch4 driver re-run
[M] ch4 (story #5 «حقّ الملح», the longest riding chapter): same event sequence as A2, shifted ~0.2–1 s (load), chapter **272.4 s vs
A2's 272.6 s**; deadtime **10 events vs 9** (one extra `firasa:seen mirage:haze` at 204.4 s), longest gaps **49.5 s and 47.8 s — identical**.
Wall time 139 s (A2: 402 s under load). Reproduced.

## 2. Item-by-item

### Key findings

| # | A2 claim | verdict | evidence / correction |
|---|---|---|---|
| F1 | Run is a step 2.0→5.0 at 50.4 px; "whole run range is the outer ~5.6 px (≈0.9 mm)"; "most likely cause of 'running feels slow'" | **numbers confirmed; two overstatements** | [M] curve identical. [M] thumb at **70 px and 100 px still runs (5.0 / 4.99 m/s)** — the run zone is *every* displacement ≥ 50.4 px (≈ 8 mm), inside or outside the ring, not a 0.9 mm band. The real defect is threshold + no hysteresis: [M] thumb 50 ± 5 px at 1.4 Hz → **12 run/walk flips in 4 s, run 51 % of the time, mean 3.34 m/s** (the motion diagnosis measured 6 flips / 3.5 s, mean 3.31). Cause ranking is **not** established: the motion diagnosis (D-motion-diagnosis.json S1) found the run clip capped at 1.17 Hz (humanoid.js:524) so the legs cover 2.85 m/s while the body moves 4.92 m/s (42 % skate), and S4/S7 no speed cues (constant FOV, 0.27 m lag, no dust). A player at full run still sees a slow glide. Correct to: "one of several causes; the stick step makes walking at 2.0 m/s the easy default, the animation cap makes the run itself look slow." |
| F2 | Steady stick → hero runs in a circle (40°/s, 7.1 m); 180° flip bends the run (−31°) | **confirmed** | [M] identical; [C] camera.js:665 `idle > 1.5 && speed > 0.5 → dampAngle(yaw, pl0.yaw, 0.9)` + player.js:451 camera-relative move; analytic 0.9 × 45° = 40.5°/s, r = 5.0 / 0.707 rad/s = 7.1 m. [J] it is the classic auto-follow/camera-relative feedback; real, but a known trade-off rather than an exotic bug. |
| F3 | On-foot responsive (1 tick, 267 ms to 90 %, stop 400 ms / 0.30 m, 90° 167 ms, flip 333 ms), camera smooth (jitter 0.05 / 0.69 px), touch→tick ~33 ms | **confirmed, with scope note** | [M] identical / ~32 ms. Scope: jitter was measured only while running straight with no look input on the camera harness — not in fights (soft-lock, orbit), on the spring arm, or riding. Method note for the synthesis: the motion diagnosis reports run t90 0.65 s because it times the smoothed `groundSpeed` (damp 10/s) from touch-down; A2's 0.267 s is the commanded `speed` (analytic ln10/9 = 0.256 s). Both correct for their definitions. |
| F4 | Riding weakest: tank steer 75°/s, stick-back nothing, no recentre on a standing camel, trot needs y > 0.9 (±26°), "any steering drops her to a walk", trot +10 %; riding 28 % of play; "fixing camel controls touches more than a quarter of the game" | **numbers confirmed; scope overstated** | [M] identical; [M] standing camel, camera put 120° off: **still 120° after 3 s** (no recentre). "Any steering" contradicts A2's own "widest trotting turn 33°/s": up to ±26° keeps the trot. Riding time by beat [M from logs]: c2_march 120 s, c4_search2 86.5, c4_search 50, r_pursuit 47, r_return 34, c1_ride 25, c4_stranger 25, c4_ridge 22. **c2_march and c4_stranger run under `limit({speed: 2.4, run: false})` (ch2.js:155, ch4.js:299) and r_return under `limit({speed: 2.6})` (raid.js:659)** → 179 s of 414 s riding (43 %) cannot trot whatever the controls. Steering changes touch 28 % of play; trot/speed changes touch ≈ 230 s ≈ **15 %**. |
| F5 | Combat coherent, low pressure: impact 183 ms, hit-stop 3 ticks, dodge 1.57 m / 0.35 s / 0.2 s i-frames, 1 attacker, telegraph every ~3.1 s, guard-only 20 s → 0 hits, −47 poise; "wave 3 plays like wave 1" | **numbers confirmed; "wave 3 = wave 1" overstated** | [M] identical. But the 3-foe run used 3 *basic* raiders in the harness. Raid wave 3 (raid.js:32) is basic + **feinter** + basic, poise 130, catch 0.22 / 0.38, riposte 0.6 / 0.75, doubles 60 % — mashing is punished there (STATE: masher loses). Tempo (1 token, `maxAttackers` not set → 1, combat.js:155) does carry over, and guard is omni-directional ([C] combat.js:242 has no direction test), so the guard-only conclusion very likely holds for wave 3 too — but it was not measured. |
| F6 | Parry "effectively ~150 ms against the visible cue"; "players see only ~150 ms of the 180 ms window" | **problem: misread** | [M] identical data: press→contact 9 ticks = parry, 11 ticks = block → the window is still ≈ 10 ticks ≈ 170–180 ms wide, measured from contact. Contact comes 1–2 ticks after the announced time, so relative to the crescent the window is ≈ [−150…−163 ms, +17…+33 ms] — **same width, shifted later**, and a press in the 1–2 ticks after the crescent completes still parries. [J] On a phone the display lag (cue shown late) and touch lag (press arrives late) both push the registered press *later* than the player intended — tens of ms (A2 itself cites ~50–125 ms tap-to-photon). The 1–2 tick late contact is therefore the only slack in the player's favour. |
| F7 | "Hit-stop **and slow-mo** are counted in frames": 3 ticks = 50 / 100 / 25 ms at 60 / 30 / 120 Hz | **hit-stop confirmed; slow-mo wrong** | [M] `juice.hitStop(3)` frozen **150 / 100 / 50 / 25 ms at 20 / 30 / 60 / 120 Hz** (dt clamp 1/20 in loop.js:56 allows the 150 ms case). [M] `juice.slowmo(0.3, 0.25)` lasts **250 / 233 / 250 / 250 ms** at the same rates — [C] juice.js:179 `slowT -= dt`: slow-mo is already time-based. [S] WebKit's `PreferPageRenderingUpdatesNear60FPSEnabled` defaults to **true** (all platforms but visionOS) — [UnifiedWebPreferences.yaml](https://raw.githubusercontent.com/WebKit/WebKit/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml) — so on the owner's iPhone in Safari the hit-stop is 50 ms; the spread hits 90/120 Hz Android Chrome and phones that drop to 20–30 fps. |
| F8 | Right-thumb defence overloaded (flick must start on empty screen; flick on «صدّ» only steers) | **confirmed** | [C] touch.js:70 `e.stopPropagation()` in holdBtn; flick test only in the pad handler (touch.js:47–50); holdBtn steers at 0.6× after 12 px (touch.js:78–79). Judgement is reasonable. |
| F9 | In-game targets meet 44 pt / 48 dp; menus do not (34 px, 10 px labels); no left-hand / size / opacity | **confirmed** | [M] rects identical; buttons are round (styles.css:200 `border-radius: 50%`) so the 31 px edge gap is right; [C] styles.css:255 `.seg button {min-height: 34px}`, :111 `.strip .mk b {font-size: 10px}`. [S] web.dev: "minimum recommended touch target size is around 48 device independent pixels … around 9mm" ([web.dev source on GitHub](https://raw.githubusercontent.com/GoogleChrome/web.dev/main/src/site/content/en/accessible/accessible-tap-targets/index.md)). Apple's 44 pt page [NV] (host blocked) — the value is the well-known HIG minimum. Nuance: 34 px passes WCAG 2.2 AA (24 px) but not the Apple/Google guidance. |
| F10 | ~25 min, per-chapter lengths, 62 % interactive / 24 % dialogue / 9 % cine / 28 % riding; ch5 35 % interactive; ch4 9 events | **confirmed** | [M] recomputed from logs and 3 chapters re-run event-identical. Caveat A2 partly states: "interactive" includes pace-locked walking (c0_walk 1.5 m/s, c5_walk) and pace-locked riding (c2_march, r_return), so agency is lower than 62 %. Bot never gets lost or loses fights → human lengths higher. |
| F11 | First minute: control ~20 s (≈33 %), control at 15 s, cards 35–44 s, first verb ~58 s | **control-start confirmed; share wrong; skip ignored** | [M] logs: play 15.0–35.5 s (cold open) **and 52.3–58.8 s (ch1, walking to the pen)** → ≈ 27 s ≈ **45 %** of the first 60 s, not 33 %. The cold-open cinematic is skippable from 3 s ([C] ch0.js:8, :124); A2's own impatient run ([M] `a2/drv/imp6/log.json`) has **control at 3.3–3.5 s**, with the rifle "danger" pace events at 6.4–7.8 s *during* play. |
| F12 | No progression; 6 flags; one route; help hidden + session-only; saves localStorage at ~41 beats; cloud save stub; Safari 7-day purge; settings gaps | **confirmed except one number** | [C] director.js:28 FLAG_DEFAULTS has 6 flags; combat.js:105 `helpMap = new Map()` (session); menus.js:150–156 settings list; save.js:20 `voice: 1` with no UI. Beats: the driver logs show **38 beat ids (37 playable + c5_end)**, so ~38 checkpoints (one per ~40 s), not ~41. [S] MDN: "If an origin has no user interaction, such as click or tap, in the last seven days of browser use, its data created from script will be deleted" — applies "when cross-site tracking prevention is turned on" (Safari default) ([MDN source on GitHub](https://raw.githubusercontent.com/mdn/content/main/files/en-us/web/api/storage_api/storage_quotas_and_eviction_criteria/index.md)). The home-screen exemption comes from the WebKit blog A2 cites [NV, host blocked]. |
| F13 | Playtest-note status (fixed / partly / open) | **confirmed (spot-checked)** | [C] wolves.js:33–34 WINDOW 0.6 / WHIFF 0.8; steady.js:30 WALK_SLIP, :117 hold limit; survival.js:124 groundSpeed; ch2.js:459 only `speedMul 0.8`, no `run:false` in c2_storm; ch4.js:623 `cam.frame()`; player.js:410–411 camel; styles.css:255. All as A2 states. |

### Recommendations

| # | verdict | problem / correction |
|---|---|---|
| R1 continuous speed curve + hysteresis + run lock, run ~5.5–6 m/s | **direction right, dependency missing** | The motion diagnosis measured the run clip cadence capped at 1.17 Hz (humanoid.js:524): raising RUN to 6 m/s raises foot skate from 42 % to ~52 %; and a 2–3.5 m/s jog sits in the walk↔run clip blend (2.6–3.9 m/s, switch 3.2) where the walk clip already plays 3.3× its natural speed. **Ship R1 together with the locomotion-animation fix (stride-matched cadence), or the new speeds will look worse.** Run lock: define how the player slows down (lock releases when the knob comes back inside ~0.6, not only on lift), and make paced beats (`lmPace`) override it. Effort S → S+M with the animation. |
| R2 lock movement basis while the stick is held + recentre only on a forward stick | **first half would break steering → needs_adaptation** | [M] stick held full forward, right thumb drags 211 px: **camera +45°, hero +45°** — steering by the camera thumb while holding the stick is the current (and genre-standard) way to steer. "Keep the camera yaw from touch-down; re-base only when the stick turns > 45° or the thumb lifts" would leave the hero running the old way while the view turns. Correction: apply manual look deltas to the basis immediately; exclude only the *auto*-recentre (e.g., recentre only when \|x\| < 0.3, y > 0 — A2's second half, which alone fixes the measured 45° circle). Re-test: diagonal hold < 3°/s **and** look-steer hero/camera yaw within 2°. |
| R3 camel parity (camera-relative, trot by magnitude, back = turn round, recentre standing, ≥ 1.4× run) | **good direction; caveats** | (a) turn-in-place / turn-round needs a turn gait: the diagnosis shows a standing camel spinning at 41°/s on frozen legs with hind feet sliding 0.5 m/s — coordinate with the gait rework, not only the speed. (b) Speed changes matter in ≈ 15 % of play (free riding), steering in 28 %. (c) ≤ 6 m radius at ~7.7 m/s is ≈ 1.0 g lateral (v²/r = 9.9 m/s²) — fine for feel, but tune with the "unrealistic gait" complaint in mind. |
| R4 hit-stop/slow-mo in ms | **confirmed for hit-stop only** | Slow-mo is already in seconds (juice.js:179); change hit-stop only. The ±8 ms test at 30 Hz needs sub-frame carry (advance the combat clock by the leftover of the tick where the freeze ends). |
| R5 align telegraph with contact, test 0.20 s | **premise wrong; first half risks hurting phones** | The window is not 150 ms (F6). Removing the 1–2 tick late contact removes slack against display + touch latency. Better experiment: keep the visible cue, accept a guard press up to ~50–80 ms *after* contact as a parry (latency grace), and tune on real phones; widening to 0.20 s is fine to test but justify it by device latency, not by "150 ms". |
| R6 more tempo in waves 2–3 and the duel at help 0 | **needs_experiment is right; partly self-contradictory** | A2's own §6.4.3 says the help-0 duel is already long (420 poise, 70 % catch; STATE: masher loses 15/20) — more duel tempo without shortening his poise makes it harder still. Two tokens on a small screen with an omni-directional guard mainly drains poise faster; the readability risk is the occlusion A2 found (R12) and off-screen attackers shown only by an edge glint — **do R12 before R6** and test on a real phone. |
| R7 dodge from the guard thumb | **confirmed** | Reasonable; the test already guards against conflict with the 0.6× guard-thumb camera drag. |
| R8 touch/accessibility settings, UX-10 | **confirmed** | Small, standard fixes. |
| R9 control within 5 s | **premise weaker than stated** | Skip from 3 s already gives control at ~3.5 s with the rifles rising during the walk (impatient log). The change is mainly making that the default path (or showing the skip chip earlier) — effort S, not M. First-minute share is ≈ 45 %, not 33 %. |
| R10 C2-07 run:false + gusts | **confirmed** | Low impact, as A2 says. |
| R11 auto-advance, recap, add-to-home-screen hint | **needs_adaptation; one risk missed** | [J, NV on device] A home-screen web app on iOS keeps its own website-data store, separate from Safari: a save made in Safari does not appear in the home-screen app, and the player must sign in to Higgsfield again there (the site answers 401 to anonymous requests). The hint protects only saves made after installing; pair it with save export/import or a server save, and verify on a real iPhone. |
| R12 widen fight shoulder 0.35 → 0.6 or orbit | **confirmed (as an experiment)** | [C] combat.js:491 `softLock(..., { shoulder: 0.35 })`; default elsewhere 0.6 (camera.js:507). Evidence is one frame; in that frame the attacker's head and blade glint are visible, so "rests on crescent and glint alone" is a little strong. |

## 3. My extra measurements (`tools/verify_extra.cjs`, ?test=1, 60 Hz ticks, real CDP touch — emulation of game logic only)

| check | result |
|---|---|
| look-steer: stick full forward, look drag 211 px over 20 ticks | camera +45.0°, hero +45.0°, speed 5.0 — the hero follows the camera while the stick is held |
| wobble 50 ± 5 px, 1.4 Hz, 4 s | 12 run-flag flips, run 51 % of ticks, mean 3.34 m/s |
| thumb beyond the ring | 70 px → run 5.00 m/s; 100 px → 4.99 m/s |
| hit-stop(3) frozen time | 20 Hz 150 ms · 30 Hz 100 ms · 60 Hz 50 ms · 120 Hz 25 ms |
| slowmo(0.3, 0.25) duration | 20 Hz 250 ms · 30 Hz 233 ms · 60 Hz 250 ms · 120 Hz 250 ms (time-based) |
| standing camel, camera 120° off, 3 s no look | still 120° (no recentre) |

## 4. Sources I could open

- MDN, Storage quotas and eviction criteria (GitHub source of developer.mozilla.org): https://raw.githubusercontent.com/mdn/content/main/files/en-us/web/api/storage_api/storage_quotas_and_eviction_criteria/index.md — Safari 7-day proactive eviction (confirms A2's risk statement).
- Chrome "Aligned input events" (GitHub source of developer.chrome.com): https://raw.githubusercontent.com/GoogleChrome/developer.chrome.com/main/site/en/blog/aligning-input-events/index.md — "Starting in Chrome 60, the input pipeline will delay dispatching continuous events (… touchmove, pointermove …) and dispatch them right before the requestAnimationFrame() callback"; "Android has already aligned events for a number of years" (confirms A2).
- web.dev "Accessible tap targets" (GitHub source): https://raw.githubusercontent.com/GoogleChrome/web.dev/main/src/site/content/en/accessible/accessible-tap-targets/index.md — 48 px ≈ 9 mm (confirms A2).
- WebKit preferences: https://raw.githubusercontent.com/WebKit/WebKit/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml — `PreferPageRenderingUpdatesNear60FPSEnabled` default true (my addition to F7).
- Motion diagnosis (internal): `/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/study/D-motion-diagnosis.json` (S1, S4–S9, camel spin).

**Not re-opened [NV]:** webkit.org (ITP post), developer.chrome.com and sourcegaming.info failed DNS in this session, and the
per-turn WebSearch budget was used up — so Apple design tips, Sutphin, Sakurai, Wikipedia input lag, Jota et al., Nesky and
Britannica were not re-checked. None of them carries a recommendation by itself (the code and my measurements do), so this lowers
confidence only slightly.

## 5. Limits of this review

No real phone: all real-time numbers are SwiftShader emulation; display/compositor latency unmeasured (so the parry-latency argument in
F6/R5 is reasoning from the code, to be validated on devices). I re-ran 4 of 7 driver chapters (the other 3 are reproduced from A2's
logs via modes.js/deadtime.cjs). I did not measure the raid's wave 3 or duel inside the chapter (neither did A2). I did not test
portrait, gamepad or keyboard.
