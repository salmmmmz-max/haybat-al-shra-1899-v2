# A/B switches — movement, run and the camel (group p4_move, roadmap phase 1 track A)

The owner approved decision ق١ with the A/B items shipping **both variants switchable**. Each switch is one URL flag; the default is
the study's recommendation (docs/STUDY-2026-11.ar.md §4.1, §8). Several flags combine with commas:

```
https://haybat-alsahra-1899.higgsfield.app/?ab=steer:cam,speedcam:off
```

The flags are read once when the page opens (`src/actors/ab.js`); reload with another `?ab=` to switch. Tests can also set
`G.state.ab = { steer: 'cam' }`. Nothing is saved: a page opened without `?ab=` is always the default.

| Flag | Default (study) | Alternative | Item | Code |
|---|---|---|---|---|
| `steer` | `tank` — the stick's x turns her (75 / 60 / 45°/s at walk / pace / gallop), its length picks the gait, pulled back = brake | `cam` — she turns toward where the stick points on screen (the phase-0 feel, with the new rates and gaits) | M1-05 | player.js (riding) |
| `speedcam` | `on` — riding arm 7.5 m (walk) → 5.0 m (pace) → 5.5 m / FOV 60° (gallop), on foot FOV 55 → 59° above 3.5 m/s, focus lag λ 9 while speeding up, dust from the feet | `off` — the fixed camera of phase 0 (4.2 m / 7.5 m, FOV 55°, no dust; ch1 «الوضحا» ride keeps its own close shot) | M1-07 | camera.js, player.js |
| `runacc` | `9` — the hero's walk → run speed-up (1/s), as today | `6` — the diagnosis' softer surge (45 % of the change in the first 100 ms instead of 59 %) | OSS-05 (study M1-06) | player.js |
| `pace` | `7.0` — the camel's pace (m/s): 1.17 × the 6.0 run | `6.5` — less strained, 1.08 × the run | M1-06 | player.js |

Settings that are not A/B but belong to the same work (Settings screen, saved): «الكاميرا تتبع الحركة» (on by default — off = the
camera never turns by itself, on foot or riding) and «تقليل الحركة» (off by default — on = the field of view stays at 55° at speed).

## What to compare on the phone (owner's iPhone, then the mid-range Android)

Play the same stretch twice, once per variant, ideally on two different days or with someone who has not seen the other variant.

1. **`steer` (tank vs cam)** — chapter 1, «الوضحا» gallop home (c1_ride) and «الفزعة» pursuit (r_pursuit).
   - Hold the thumb at the rim and steer around a dune: does she keep her gait (tank) or drop it? Does the camera stay behind?
   - Turn her round on the spot (stick fully sideways, standing): she should step round, 35°/s, and the camera return behind her.
   - Score: «أيهما أسهل في التوجيه؟» and «هل شعرت أنها تدور في دائرة؟». The study expects tank to win with one thumb on the rim.
2. **`speedcam` (on vs off)** — same rides plus a stretch on foot (chapter 1 chase c1_chase).
   - Pace and gallop should look clearly faster than the hero's run (measured ground flow: pace 1.27 ×, gallop 1.43 × the run;
     off: pace 0.63 ×). Ask «كم بدت سريعة من 1 إلى 7؟» for run / pace / gallop, and **any dizziness** (then try «تقليل الحركة»).
   - Watch for the road ahead being hidden at the gallop (the closer arm shows less of it).
3. **`runacc` (9 vs 6)** — chapter 1 chase: start running from a walk ten times. Which start feels like a surge, which like lag?
4. **`pace` (7.0 vs 6.5)** — riding at the pace (hold the thumb just inside the rim, or lock it): does the camel look strained
   (legs flailing) at 7.0? Is 6.5 still clearly faster than running on foot?

Record: device, variant, the 1–7 scores, comments. With 5–8 players the result is directional (one player moves it 12–20 points).

## Measured in simulation (tools/accept_move.cjs, 844 × 390 phone page)

| | phase 0 | default |
|---|---|---|
| run on foot | 5.0 m/s, 198 px/s | 6.0 m/s, 210 px/s (FOV 59°) |
| camel pace / gallop on screen vs the run | 0.63 × / — (trot 5.5) | 1.27 × / 1.43 × |
| run gate wobble (±5 px at 50 / 44.8 px) | 11–24 flips, 2.0–3.3 m/s | 0 flips, 6.0 m/s |
| stick at 45° then 15°, no look | −40 °/s (circles) | 0 °/s |
