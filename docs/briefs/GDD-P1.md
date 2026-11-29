# Plan: Phase 1 «مضرب البداية» — round list, slice first (GDD-P1)

Goal: the first world slice from the alignment study (`docs/STUDY-GDD-1.1.ar.md` §3 and §8, Phase 1): one region, the guest's
three nights, three skills, standing, four activities + one optional, the light creator, the world save, the progress panel and
the desert merge, then a tester test. Order (the plan the owner approved on 2026-11-29; its path and eight rules are in STATE):
**a small complete slice is played on real phones before any credit is spent and before the rest of the phase**, then the phase
grows. The GDD's own rule (§14–§15): a small prototype that proves movement, combat, firasa and progression; no move to a new phase
just because the code is finished.

Base: the committed P7 sound-timing round (after the owner's A/B approval); every round starts from a committed version. Phase 0
(`docs/briefs/GDD-P0.md`) runs alongside, in the gaps between rounds, and blocks no round. Each round is one build → review → fix
workflow; rounds run one after another, at the owner's pace. Round ids S1–S3 (slice) and P1–P8 (after the gate) are local to this
plan; they are not the older project round names (P2-…, P7-…).

Decisions used (STATE 2026-11-29): د1 adopted by the lead (§5.5 (أ) the world-mode module may call the UI, (ب) the director can run
one story beat on request); د2 adopted except the DESIGN §4 water change (two decision sips), which waits for the owner; د3 adopted
with the slice on path B and the paid body only after the gate (the timing of the female-character decision stays with the owner);
د6 adopted. د4 and د5 wait for the owner's explicit confirmation. World telemetry keys (GDD-P0 item 4) are added by the round that
builds the matching feature, and only once د4 is confirmed and the Phase 0 client is in; otherwise that round leaves them out and
does not wait.

Credits: balance 182.64 (Higgsfield balance tool, read-only, 2026-11-29). Unit prices: study §6.1 [measured from past jobs]; path A:
study §6.2 [estimate], +25 % margin for retries. Every job is priced with the Higgsfield estimate tool and approved by the owner
before it runs. Job names here are generic (concept image, image-to-3D rigged body, extra motion, static model, sound effect).

## Slice (before the gate, 0 credits)

| # | Round | Goal | Owner approvals | Credits (source) | Paid top-up? | Done |
|---|---|---|---|---|---|---|
| S1 | World entry, region, save, tester line | world entry on a separate URL (a second entry in the same repo; the story URL unchanged); world-mode module; director single-beat API; region: 330 m circle around today's ch1 centre (study §3.1), landmarks from existing models; world save `hs1899.world.v1` (two backups + checksum, export type 2); a per-entry budget check: `game/tools/gate_budget.cjs` today measures only the `game.js` closure, so the world entry gets its own closure check and its own cap (the lead sets it from measurement); the local "tester line" (study §3.10 «أداة صغيرة مجانية»): beat times, hints shown, help steps, p95 frame time, one line the tester pastes, built on the export-code encoder (GDD-P0 item 18; whichever round comes first builds the shared encoder). Privacy: the line stays on the device, carries no identifier, and leaves it only when the tester copies and sends it; the tester sees a one-line Arabic explanation of its contents before copying; a short section on it is added to `docs/PRIVACY-REVIEW.ar.md` before the gate (open item from the 2026-11-29 check) | none (§5.5 (أ)+(ب) adopted with د1; the owner may veto by number) | 0 | no | world entry loads L1 free play in the circle; save/restore works (incl. a damaged-copy case); gate_budget checks both entries and fails a broken world-entry case; story-entry boot within its line (≤ 335,000 B, ≤ base + 1,024 B); tester line round trip (encode → paste → decode) in a unit test; all story regressions pass |
| S2 | The first 10 minutes + progress-lite | study §3.3 up to the «ثلاث ليالٍ» line: arrival «ضيف الليل»; Mani's bowl (only if the owner approves the DESIGN §4 water change, else the scene runs without the sip decision); name list + 3 preset looks on Jaber's recoloured body (study §6.2 path B, 0 credits); الوضحا retold from the stranger's view (37 lines, 20 of them Dhari's; 13 of 66 UI texts, study §2.4); the well-return scene; the «ثلاث ليالٍ» line. Progress-lite: skill-up notices, the first standing line («ربع مانع: ضيف»), the progress panel (skills, standing, far goal خويّ, 2–3 tasks for the day) | DESIGN §4 water change (د2); Arabic lines, shown with speaker and context; name list; the 3 looks; glossary («لا قهوة»، «ثلاث ليالٍ») | 0 | no | by bot: «ثلاث ليالٍ» ≤ 10:00 (plan ≈ 7:30), first danger ≤ 60 s, no gap > 90 s, ≤ 2 explicit hints (§3.10); check_story passes; texts written gender-ready (study د3) and fit 844×390 and portrait; skill-up pure functions unit-tested (a replay grants nothing) |
| S3 | «الشارد», days, sound subset | one repeatable activity «الشارد» (seeded trail generator, decoy forks, score by time and mistakes, study §3.7); sleep at the fire advances the day; the daily board; the L1 sound subset from real game-licensed recordings (night, fire, warning shot, wolf, camel, steps) | A/B sound page; licences. Depends on the separate sound-sourcing round: if it is still blocked, the gate waits or the owner accepts the current sounds for the gate (his choice) | 0 | no | «الشارد» 3–5 min by bot, a replay gives a new trail; sleep → next day, the board refreshes, saved; gate_budget passes on the slice scene; check_audio and check_sync pass; one licence line per sound file; the owner approves the A/B page |

## Slice gate

Who plays: the owner on his iPhone, plus 3 fresh players on their own phones, at least one on Android. With 3 players the results
are directional, not a verdict. Must prove:
- All 3 reach «ثلاث ليالٍ» before 10:00; median ≤ 8:30.
- First danger ≤ 60 s, no gap > 90 s, ≤ 2 explicit hints (read from the tester line).
- ≥ 2 of 3 name a near goal and the far goal (خويّ).
- ≥ 2 of 3 replay «الشارد» unasked.
- Median "want to keep playing" ≥ 4/5.
- The owner approves look, sound and Arabic.
- Technical: gate_budget passes on the slice scene; mid Android p95 ≤ 18 ms at 60 fps (≤ 36 ms at 30 on a weak phone); world
  entry under its cap; all story regressions pass.

If 2 of 3 miss any line: one slice fix round, no credits spent. No paid job starts before the gate passes.

## After the gate

| # | Round | Goal | Owner approvals | Credits (source) | Paid top-up? | Done |
|---|---|---|---|---|---|---|
| P1 | Motion-lending test → player body (د3, path A) | free test first: all Dhari clips on Jaber's body, measured from bones (foot slide, hand-to-weapon distance). STATE 2026-11-28 shows clips already retargeted for free between bodies on the shared 24-bone skeleton. If it works: one new bareheaded body with a colour mask + one headgear trial | concept image approved before the paid 3D job; a quote per job; go/no-go after the lending test | test 0; body ≈ 40 + headgear ≈ 10.5 = ≈ 50.5 (≈ 63 with margin) (§6.2) | only if the free test fails and path A is still wanted: +≈ 96–120 (≈ 12 motions × 8, §6.2) → top-up decision then | body walks, runs and fights on Dhari's clips with no visible artefact at 844×390, measured from bones; skinned ≤ 12; owner OK on iPhone. Free fallback: path B stays (Jaber recoloured, 0 credits) |
| P2 | Texture atlas + packs | plant atlas and terrain map packs (strategic study §8.1(أ) item 3), before the activities, the night wolves, the rifle and the desert grow L1 load; KTX2 if L1 > 48 MB | none (ق5 still governs the desert merge) | 0 | no | L1 + desert sim ≤ 48 MB target; 8 story scenes not worse; shader programs ≤ 32 target; > 48 MB ⇒ KTX2 sub-item |
| P3 | The other activities | حراسة المراح, رمية مسفر, سباق ضاري, نجم الدليل (optional); 4–6 sound effects | sound references and quote; follow the sound-source decision | ≈ 3–4.5 (≈ 4–6 with margin) (§6.2) | only after a lending failure in P1 (balance may be ≈ 0) | each activity 3–5 min by bot; gate_budget on L1 with every activity loaded |
| P4 | Full skills and standing | 3 skills × 5 ranks from existing events; standing ضيف → خويّ with its 4 effects + the ending line (study §3.6); journey log in the panel | rank names (glossary); Arabic lines; panel on iPhone | 0 (icons by code) | no | pure-function unit tests (a replay grants nothing); panel fits 844×390 and portrait |
| P5 | Three nights, ending, replay | days 1–3 with the daily board; well death and council moved to the ending (study §3.2); ending + «الرحيل» card; «أيام الضيافة» replay; the bucket-share sip only if the owner approved the DESIGN §4 change | Arabic lines; glossary; texts gender-ready | 0 | no | the three nights play through by bot; ending card and replay menu work; check_story passes; all story regressions pass |
| P6 | Light creator + headgear + share card (optional) | ≤ 30 s at the fire; 3 colour zones × 10–12 dyes; 2 more headgear (3 in all); name list; character save block | headgear quotes (only after the P1 trial succeeds); look | ≈ 21 (≈ 26 with margin) (§6.2) | yes if lending failed in P1 and path A was bought: top up before P6 (maybe P3) | default path ≤ 30 s; 0 extra draw calls; save round trip |
| P7 | Desert integration (#58) behind a switch | merge the desert with the P2 atlas behind a switch that is **off** by default (tier flag + `?desert=1`) | look | 0 | no | 8 story scenes + L1 pass gate_budget with the switch on and off; default off; the switch-on decision moves to P8 |
| P8 | Tester test (§3.10) + one fix round | 5–8 new Arab players (not the gate's 3), ≥ 3 on Android (1 mid, 2 weak if possible); silent observer; 20-min session + a voluntary second within 72 h; questionnaire; tester line + `?perf=1` line; each Android tester plays with the desert switch on and off | owner recruits testers; whether incentives are paid is the owner's call (not in the study) [unknown]; owner plays (رضاك); desert switch-on (ق5, T36); the owner's Phase 2 decision | 0 | no | §3.10 table + gate_budget on L1 + owner approval ⇒ the owner decides on Phase 2; desert switch on only if the mid and 2 weak Android phones meet their targets (T36), else it stays off; n ≤ 8 is directional (≈ 17 points per player at n = 6) |

## Testers

3 for the gate and 5–8 for P8, not repeated: 8–11 people. Android: ≥ 1 in the gate group and ≥ 3 in the P8 group, so ≥ 4 in all
(the approved plan's summary line says "≥ 3"; the two groups as defined need 4). Recruiting starts now (R0 owner page).

## Credit summary (re-checked with study §6.2)

- Slice (S1–S3 + gate): 0.
- Whole phase, path A: ≈ 75–80, ≈ 95–100 with margin (P1 ≈ 63, P3 ≈ 4–6, P6 ≈ 26). Fits 182.64; ≈ 83–88 left if all goes well.
- The lending test is free and comes before the paid body, so a failure is known before any credit is spent. If it fails and path A
  continues: +≈ 96–120 ⇒ P1 alone ≈ 159–183 with margin ⇒ ≈ 0 to ≈ 24 left (≈ 36 without margin; −0.4 at worst). Then P3 (≈ 4–6)
  and P6 (≈ 26) do not fit: **top-up decision at P1, and at the latest before P6 (maybe P3).** Path B stays the free fallback.
- S1–S3, P2, P4, P5, P7 and P8 cost 0 credits.
- Phase 2 ≈ 510–820 with margin ⇒ a paid top-up is almost certain (§6.3, §6.5).
- Unknown: whether the separate sound-sourcing round (real recordings) spends credits.

Calendar ≈ 4–8 weeks at agent pace (§3.11) [estimate]; the slice gate adds one tester session that this estimate does not include.

## Working method per round (from the approved plan)

1. A written brief: what we build, what "done" means, the limits.
2. Build → independent review from a clean checkout, measuring from ground truth (bones, pixels, audio peaks), not from the game's
   own numbers → fix → full regressions.
3. One iPhone page for the owner per round: at most 3 questions, each with a default.
4. Release only after the owner approves; recorded in STATE and the tracker.
5. Every new checker ships with a broken case it must fail.
6. Every asset: reference → concept → quote → owner approval → small sample → the rest.
7. Boot: story-entry line 335,000 B gzip-9, at most 1,024 B per round over its base unless the lead approves, hard cap 350,000 B;
   the world entry has its own cap and check.
