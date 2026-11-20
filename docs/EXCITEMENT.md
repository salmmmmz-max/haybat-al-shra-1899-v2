# EXCITEMENT & COMBAT — «هيبة الصحراء ١٨٩٩» (phase 2 design, lead's spec)

Players who tried the game said it is beautiful but **boring: no fighting, no excitement**. The user gave the lead full authority.
This document is the source of truth for the excitement/combat phase. It does NOT replace DESIGN.md; where they differ, this wins
and DESIGN.md is updated when the phase ships.

## 0. Goals (measured, not felt)
1. **First threat within 60 s** of «ابدأ الرحلة» (the cold open).
2. **No dead stretch > 90 s** in any chapter: an "event" = danger, choice, discovery, combat, chase, or a scripted surprise.
   Measured by `tools/deadtime.cjs` (driver logs → longest gap between events per chapter, both human-like styles).
3. **Combat in the first act**: a wolf confrontation in ch1, the wolf fight upgraded in ch3, a full raid chapter (الفزعة) mid-game.
4. **Stakes you feel**: thirst bites, failures cost something visible, choices change the road.
5. Phone budget unchanged (≤ 250k tris, ≤ 120 draw calls, ≤ 12 skinned on medium). Arabic, Najdi speech, no blood, no killing shown.

## 1. New running order (≈ 35–40 min)
| # | chapter | what changes |
|---|---|---|
| 0 | **الافتتاحية** (cold open, 60–90 s) | NEW. Night. Dhari walks down into a strange camp under six aimed rifles. The player holds the stick forward; shots kick sand around him; heartbeat; a voice: «وقّف!» — freeze frame — title «هيبة الصحراء» — card «قبل ثلاث ليالٍ…». Cannot fail (a taste of the ch5 walk). Reuses the ch5 L3 camp, riflemen and the walk code. |
| 1 | «الأثر» → **«الوضحا»** | REWRITTEN as an incident (see §2). Same lessons (move, look, eye, الثبات, riding) inside a chase with a timer and a wolf. |
| 2 | «المسير» | Tightened: the locked 2-min march becomes a ride with **road events** (mirage, a horned viper on the path, a dead caravan's bones, the storm wall rising); real voices in the storm; thirst bites. |
| 3 | «ليلة سهيل» | Confession + stars kept. **Jambiya gift** after the confession («صرت رجّال… هذي لك»). Wolves upgraded: feints, timing that matters, a wolf that breaks through is fought off with the jambiya (close-quarters prompt), darkness that matters. |
| 4 | **«الفزعة»** | NEW chapter at first light after the wolf night (see §3): raiders take camels incl. الوضحا; Dhari leads the فزعة — chase, rifle warning shot, sword melee, duel with the raid leader who yields by custom. |
| 5 | «حقّ الملح» | Kept, tightened (road events, felt thirst, the crest reveal). |
| 6 | «الهيبة» | Kept. The walk now echoes the cold open — the player knows why he walks. The cold open's last frame is reached and passed. |

## 2. Chapter 1 «الوضحا» — the incident (target 6–8 min)
1. **Dawn scream (0:00).** Fade in on فهيد running from the pen: «يا ضاري! الوضحا قطعت قيدها!». Snapped hobble rope in the pen
   (inspect = the first context verb), wolf prints beside it. Control at ~0:08. Objective «الحق الوضحا».
2. **Chase (0:08–1:10).** Her silhouette and bell on the dune crest ahead; sprint (teaches run: knob to the rim); dust, wind
   rising; she drops over the crest and is gone. Music: chase motif.
3. **Track before the wind erases it (1:10–3:30).** Prints fade from the far end as the wind rises (a visible timer: sand
   streaming over them). Eye = brighter **near** prints only (≤ 6 m), no gold on Dhari's own steps. A wolf's track crosses hers
   (choice of trail: the camel's prints are deep and paired, the wolf's are in a line) — a wrong pick costs time, not a fail.
   Grandfather's voice is a memory hint, not a tour guide.
4. **The wolf on the ridge (3:30–4:30).** She is cornered on a rocky ledge, a lone wolf circling. Dhari picks up a stick
   (or uses his staff): **first combat** — the wolf feints (don't swing) and lunges (swing in the window); two good swings and
   a shout drive it off. Then **calm her** (الثبات) while she is still panicking — the hold has real wobble.
5. **Ride home at a gallop (4:30–5:30).** Mount at her side; trot over the dunes (camera low and fast, music lifts);
   crest reveal of the four tents; فهيد runs out.
6. **The mud (5:30–6:30).** The Sheikh pulls the bucket (now staged: hands, rope, bucket): black mud. Council around the
   coffee (family gathered): «شدّوا. نرحل الليلة». End card.

## 3. Chapter «الفزعة» — the raid (target 7–9 min)
Story: at the first light after the wolf night, a raiding party (غزو) from a far tribe drives off part of the herd while the
camp sleeps — الوضحا among them. Bedouin raiding had rules: camels are the prize, women and guests are untouched, a man who
yields «في وجهك» is spared. Mani is old and half-blind; Dhari leads the فزعة with مسفر. The grandfather hands him **his sword**
(«سيفي ما خان يد صاحبه… لا تخونه»). مسفر carries the matchlock.
1. **Alarm (0:00–0:30).** Shouts, camels bellowing, dust in the east; Mani's voice; take the sword (context verb). Mount.
2. **Pursuit (0:30–2:00).** Gallop over dunes after the dust cloud; follow fresh hoof-churned tracks at speed (eye glints);
   a raider fires a warning shot from a ridge (dive/duck prompt).
3. **The rifle (2:00–3:00).** From a ridge, مسفر hands Dhari the matchlock: hold to steady (existing الثبات hold), release to
   fire a warning shot at the rocks above the raiders (a real aim within a cone; the shot scatters their camels' drivers).
   Long reload (6 s) — one shot matters.
4. **Melee at the wadi (3:00–6:00).** Two to three raiders on foot block the gully where the herd is held: **sword combat**
   (§4). Waves: 1 raider (tutorial), then 2, then 3 with one circling. Knocked-down raiders yield and stay down.
5. **The duel (6:00–7:30).** The raid leader (عقيد الغزو) steps out: one-on-one, his attacks faster, feints, a charge. When his
   poise breaks he drops his blade: «أنا في وجهك يا ولد مانع». Choice: spare (hayba +) / take his camel as ransom (custom,
   neutral). No killing.
6. **Return (7:30–8:30).** Drive the herd back, الوضحا first; Mani hears the bells before he sees them. Reaction scene.

## 4. Combat system (mobile-first, one new pattern at a time)
- **Buttons (right thumb):** «اضرب» (tap = strike; up to 3 taps chain a combo), «صدّ» (hold = guard; tapping into the
  enemy's strike window = **parry** → slow-mo 0.25 s + counter window 0.6 s), swipe on the right side = **dodge** (short step,
  0.35 s, invulnerable 0.2 s). Movement stays on the left stick. Lock-on to the nearest threat; the camera frames both.
- **Telegraph:** every enemy strike has a wind-up (0.5–0.8 s): a glint on the blade + a grunt. Holding the eye (الفراسة) shows
  the intent earlier (the glint 0.2 s sooner) — the eye stays useful in combat.
- **Poise ("الثبات" bar):** hits drain it; at zero Dhari is knocked down → fail-soft (help after repeated fails: slower
  enemies, longer telegraphs, as D01). Regenerates when not hit for 3 s.
- **Enemies (raiders):** circle at 2.5–4 m, one attacks at a time, others feint/circle (never all at once on a phone).
  Patterns: single slash, double, thrust, charge (leader). Guard chance rises after being hit twice in a row. 3–4 clean hits
  or a parry-counter knock a raider down (non-lethal: Knock_Down clip, he yields and stays down). Group morale: two raiders
  down → the rest hesitate (slower), a perfect parry streak can make one flee («الهيبة» shown without words).
- **Wolves (ch1/ch3):** same telegraph/parry logic with the stick/brand/jambiya: feint (no swing) vs lunge (swing), the
  whiff costs time; a wolf that reaches Dhari triggers a close-quarters jambiya prompt (tap at the glint).
- **Rifle (الفزعة):** aim cone + hold-to-steady, one shot, 6 s reload; warning shots only (rocks, sand by their feet).
- **Juice:** hit-stop 50 ms, camera shake by hit weight, sparks on blade clash, dust bursts, slow-mo on parry, haptics
  (Android), layered sounds (whoosh, clash, grunt), music intensity follows the fight state.
- **Readability on a phone:** max 3 enemies visible, strong silhouettes (litham, dark cloth vs pale sand), red rim on the
  attacker who is about to strike.

## 5. Pacing rules for every chapter
- Something happens at least every 60–90 s (event list per chapter in each brief).
- Talk while moving (barks during rides and walks); no dialogue block over 4 lines without a camera move or an action.
- Cut locked-speed sections; replace with events. No walk longer than ~40 s without a sight, a sound or a choice.
- Thirst bites: below 30 heavier breath + slower run; below 20 heat-haze mirages (the eye dispels them); costs are visible.
- Every chapter ends on a hook (a line or a sight that pulls into the next).

## 6. Assets (Higgsfield) — art direction: between painterly and realistic
Natural proportions and realistic sun-worn materials with a light hand-painted finish (see the prompts in the job log below).
| asset | how | cost | job / status |
|---|---|---|---|
| matchlock rifle | concept gpt_image 1.5 → tripo_h3_1 9 | 10.5 | img bda9f5e7 ✓ · 3D 802a92a9 |
| jambiya (drawn) | concept 1.5 → tripo 9 | 10.5 | img (batch 2) |
| sword + scabbard | concept 1.5 → tripo 9 | 10.5 | img (batch 2; first prompt flagged) |
| raider A (litham) | concept 1.5 → image_to_3d + rig + walk 38 | 39.5 | img 48185e03 ✓ · 3D 555cde18 |
| raid leader | concept 1.5 → image_to_3d + rig 38 | 39.5 | img (batch 2) |
| Sheikh ثامر (own model, C5-10) | concept 1.5 → image_to_3d + rig 38 | 39.5 | img (batch 2) |
| Dhari combat clips (8 each) | 3d_rigging on dhari: Combat_Stance 89, Right_Hand_Sword_Slash 219, Left_Slash 97, Thrust_Slash 240, Sword_Parry 147, Stand_Dodge 156, Hit_Reaction 178, Knock_Down 187, Side_Shot 104 (rifle), Standing_Reload 170 | 80 | — |
| raider clips (8 each, ×2 raiders) | Combat_Stance 89, Right_Hand_Sword_Slash 219, Charged_Slash 242, Sword_Parry 147, Hit_Reaction 178, Knock_Down 187, Rifle_Aim 585 (A only) | ~104 | — |
| Thamer clips | Talk 310, Stand_Up (sit-to-stand) 53 | 16 | — |
| SFX (0.75 each) | blade whoosh ×2, blade clash ×2, matchlock shot, reload, body fall, effort grunts ×2, camels bellowing, heartbeat, bullet whiz, wolf snarl close, bell on a running camel | ~10.5 | — |
| music (2.5 each) | chase, combat, cold-open tension, victory sting | 10 | — |
Estimated total ≈ 370 credits (balance before: 920.75).

## 7. Implementation groups (after phase 1 is merged and deployed)
- **combat** — `src/systems/combat.js` (new), `src/actors/raiders.js` (new), player combat states + HUD buttons, wolves upgrade,
  the الفزعة chapter (`src/chapters/ch3b.js` or renumbered), story text (Najdi), checks (`accept_combat`).
- **opening** — cold open + chapter 1 «الوضحا» rewrite, chase camera, wind-erasing tracks, the ridge wolf, gallop home, staged
  bucket, council; checks (first threat ≤ 60 s, dead-time ≤ 90 s in ch1).
- **pacing** — road events in ch2/ch4, felt thirst, juice (hit-stop, shake, sparks, haptics, music intensity), `tools/deadtime.cjs`,
  the remaining playtest notes that are about pacing/audio.
Each group: the same method as FIXES-P1 (reproduce/measure → build → automated checks → human-like driver runs → gallery).
