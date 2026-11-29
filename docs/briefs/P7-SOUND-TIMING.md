# Brief: sound timing round (P7-TIMING) — every sound fires on the frame of its own motion

The owner listened and said the sounds are not professional and have no reference. The study is in `/home/user/lw/p7_sound_study/`
(`PLAN.md`, `REFERENCE-SHEET.md`, `audit.md`, `synth/NOTES.md`): every trigger fires on a timer, a state change or a distance
counter, from −671 ms to +1100 ms off its motion, and the step counts are wrong (0.68 sounds per hero footfall, 0.45 per camel pad,
0.39 per wolf pad). The owner approved: **fix the timing now with today's files (0 credits)**; the new sounds come later from real,
game-licensed recordings (a separate round). This round makes the engine ready for them.

Base: commit `51a0989`. Work in main: `/home/user/haybat-alsahra-1899`. Run tools from `game/`. Read `PLAN.md` §3.1 and the whole
`REFERENCE-SHEET.md` first; row ids below (A1…F2) are the sheet's. Where the sheet and this brief disagree, this brief wins.

## Work
1. **Contact markers from the clips.** A build step (next to `tools/contacts.mjs` / `check_anim.cjs`) reads the built GLBs and writes
   `sound-markers.json`: per clip, the contact times (foot plants, hand-speed peaks, hips impact, jaw closure, kick foot peak, wolf pad
   touchdowns, get-up foot plants). It runs in the asset build, so a clip change re-makes its markers; the build fails if a
   sound-bearing clip has no marker. The camel's pad touchdowns and kneel/rise knee and hoof contacts come from the runtime solver
   (`quadruped.js` gait offsets and the kneel timeline), not from a file.
2. **Marker events.** `humanoid.js` (play, overlay, retime, the ping-pong at :601), `animal.js` (wolf gait phase, lunge, bite, hit) and
   the camel solver emit `anim:contact {actor, kind, foot}` when the action's clock crosses a marker. Only an action at weight ≥ 0.5
   fires (no doubles at crossfades). The combat clock already carries hit-stop and slow motion (combat.js:447): markers follow it.
3. **Steps from contacts, not distance.** Replace player.js:597-599, player.js:548-549, audio.js:403-413 and the camel/wolf step
   counters: one step sound per real foot plant (hero, NPCs, raiders), per camel pad, per wolf pad, with the real left/right foot
   (not the counter at player.js:197). Distance-panned as today.
4. **Whoosh pre-roll.** Store each file's decoded peak delay in the manifest (measured from the file as the browser decodes it,
   encoder delay included). Schedule whooshes on the AudioContext clock so the peak lands on the predicted contact (Dhari's tap→impact
   lead is 177–200 ms; raider whooshes from the telegraph clock). Impacts (hit, clash, block, parry, fall, kick, stab, bite) fire on
   their contact marker, aligned by their own peak delay.
5. **Layers.** An event plays a list of layers `{pool, gain, offset, pitch/gain jitter}`. Use today's files only; map layers so that
   no event reuses a clearly wrong sample: the shove gets thump + cloth (no blade), the jambiya stab gets its own stab layering (no
   sword cut), the staff gets a staff whoosh (not the torch), the kick gets an impact (not bodyfall alone). Where today's files cannot
   make a fitting layer, leave the event wired with a TODO row in `sound-map.json` (the next round fills it with real recordings).
6. **Variation.** No immediate repeat, ±1 semitone, ±1.5 dB; separate step sets per surface where files exist.
7. **Distance.** Gunshot report lags the flash by d / 343 s; whiz and sand impact at ball arrival.
8. **Remove doubles and wrong samples:** torch twice on a miss (wolves.js:171 + audio.js:541); torch on the kick win; the in-fight
   knockdown's bodyfall at t = 0 (audio.js:594); wolf bite = ONE snap on the jaw closure (cut the shipped file's extra snaps or pick
   the cleanest single snap); mount / dismount sounds at the real moments (E1, E4).
9. **Sounds with no motion (owner's engineer decides):** drop the sword draw and sheathe (B19, B20) and the jambiya draw (B25) until
   a motion exists; yield (B21): the raider's blade falls as a prop (≈0.35 s, simple tween to the sand) and the drop sounds on
   landing; wolf snarl (D4): play it only while the snarl clip plays and open the jaw procedurally while it sounds (hero wolf); camel
   bellow (E6): hero camels raise the head and open the jaw procedurally for the bellow's length; crowd camels bellow only beyond 25 m
   from the camera; thirst collapse (F2): play Dhari's existing fall clip and sound at the hips impact (as B12).
10. **Motions with no sound:** get-ups (B16), camel kneel and rise (E2, E3), saddle creak per stride (E5): emit the markers and map
    today's closest fitting files where they fit; otherwise a TODO row.
11. **Sync test.** New `tools/check_sync.cjs`: plays scripted fights (player and raider strikes, parry, block, dodge, counter, kick
    win, jambiya), a walk and a run, a ride with mount and dismount and a camel kneel/rise, the c1_ridge wolf and the raid duel, all
    headless. It logs every contact against each sound's start + peak delay. Pass: |offset| ≤ 20 ms for every contact-bound sound;
    step counts = foot plants ±0; no sound without its event; no double within 80 ms of the same kind on the same actor.

## Owner check before release (the fix stage prepares it)
- An A/B page for about 12 key actions (sword hit, parry, block, dodge, fall, kick win, jambiya, rifle shot, hero walk, camel walk
  and kneel, mount, wolf lunge and bite). Each card: two short MP4s at 844×390, **A = today's timing, B = new timing**, built from
  game frames (stepped simulation, one screenshot per 1/30 s) with the audio muxed from the game's own logged sound schedule
  (file, start time, gain). Sync inside the video within one frame. Files under `/home/user/lw/p7_timing/ab/`; the lead publishes.
- Nothing is committed, pushed or deployed until the owner approves.

## What "done" means
- check_sync passes; every row of the sheet's sections A–F is either synced, dropped as above, or a TODO row for the next round.
- No per-frame allocations in the new code; simulation timing unchanged (`gate_fps`); LEAN holds: boot ≤ 350,000 B gzip-9 and not
  above 332,076 B (P6-ANIMALS) by more than 2 KB; draw calls, triangles, textures unchanged.
- Voice count under a dense fight (r_wave3) stays within the 24-voice pool with 0 dropped impacts.

## Rules
- Follow `docs/LEAN.md`. No new audio files, no paid generation, no credits. Do not touch music, dialogue, `docs/STUDY-*.md`,
  `docs/study/*`, `docs/GDD-1.1.ar.md`, or any Higgsfield website or project. No deploy, no commit, no push: the lead commits.
- The machine has 4 CPUs: one heavy browser job at a time.
- Before you finish, restore the build outputs: `git checkout -- app/public/index.html app/public/game.js app/public/game.css`.
- Keep notes in `/home/user/lw/p7_timing_NOTES.md`. If the file already has content, you are RESUMING: continue from it.
- Do not report style. Never invent results; mark anything unverified.

## Regression set (the fix stage runs it once, on the final code)
The same set as `docs/briefs/P6-ANIMALS.md` (P6-MOTION set + check_quad + check_anim), plus check_audio and check_sync.

## Report
- Per sheet row: before offset → after offset (ms), or dropped / TODO with the reason.
- Step counts before → after per actor. Doubles removed. Layers per event.
- Files changed. Every regression with pass or fail. What is still open. The A/B files for the owner.
