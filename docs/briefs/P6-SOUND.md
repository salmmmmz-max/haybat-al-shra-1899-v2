# Brief: sound round (P6-SOUND) — every non-dialogue sound from Higgsfield, one consistent mix

The owner hears an unnatural inconsistency in the game's sound. The owner wants every sound except voiced dialogue to be a Higgsfield
generation, done to a professional standard. The owner approved spending credits for this ("شغل احترافي حتى لو كلف رصيد").
The audit that this brief builds on is `docs/study/MOTION-SOUND-AUDIT.md` (sound part): read it first. It measured every file and event.

Base: main `6d3f729`. Work in main: `/home/user/haybat-alsahra-1899`. Run tools from `game/`. The game has no voiced dialogue; a
dialogue line only plays a UI blip, which counts as a UI sound here.

## What "done" means
1. Every sound the player can hear is a Higgsfield-generated sample. Code may only shape samples (gain, filter, pan, pitch, reverb
   send, loop crossfade). No oscillator or noise source makes an audible sound any more. The one exception is a reverb impulse
   response, if you build it in code: it shapes sound and is not heard on its own.
2. Every event in the audit's §2 has a sound, including the silent ones listed in §2 and §3 item 10: the ch5 rain, NPC, raider and wolf
   footsteps, wolf lunge, counter window, close-quarters prompt, enemy down / yield / flee, rifle aim, sword and jambiya draw, menu taps.
3. The ten causes in the audit's §3 are fixed, each with a number that shows it.
4. The mix holds the targets below, measured in the game's own audio graph (the audit's OfflineAudioContext render method).

## Generation (paid — keep it tight)
- Read Higgsfield's game-audio guidance first: `get_preset_instructions` with `/website-builder-flow`, then its game-audio reference.
- Sound effects, foley, efforts and ambience: `mirelo_text_to_audio` (0.25 credits per second, prompt only). You may test
  `seed_audio` (0.8 credits per request) for human efforts and pick the better one by measurement. Do not use any other paid tool.
- Music: `elevenlabs_music_v2`, instrumental, one model and one instrument palette for every track (oud, rababa, frame drum, ney,
  low strings — your call, written down once). Six loopable tracks of 60–90 s (march, night, haya, chase, coldopen, battle) with no
  fade-out ending, plus a 6–10 s victory sting. Keep each track's role and mood from the audit's list.
- Do NOT use the Epidemic Sound library (`search_sound_effects` / `download_sound_effect`): its terms are per video, not for games.
- **Budget cap: 160 credits for the whole round.** Read `balance` before you start and after each batch. Use the batch tools and
  `jobs_wait`. A retry is a new job: never call a generate tool twice for the same request by accident.
- Log every job in `docs/assets-p6-jobs.json`: id, model, prompt, duration, credits, result URL, chosen/rejected and why.
- One prompt template for the whole family, written once in the brief's notes and kept byte-identical: the place (open Arabian
  desert, 1899), the recording (close, dry, natural outdoor, no music, no voice unless asked, no reverb tail, single event, starts
  immediately), then the sound itself. Generate several takes or variants where variety matters (footsteps, impacts, swings, efforts,
  camel and wolf calls) and pick by measurement.

## Sound list
Start from the audit's §4 (A replace the synthesized sounds, B give silent events a sound, C regenerate the flawed files, D music).
You own the final list. Expect roughly 100–120 one-shot files including variants, 8–10 seamless loops (calm wind, strong wind,
sandstorm, storm whistle, campfire, desert night, riding wind rush, rain, low-poise heartbeat if kept as a loop), 6 music loops and
1 sting. Oud plucks for the Hijaz notes: one or two clean plucks, pitched in code (keep each shift ≤ 7 semitones; generate a
second pluck an octave up if you need more range).

## Processing (tools/assets.mjs)
- Trim each one-shot so its first transient lands within 10 ms of the start (detect the onset, or give an explicit `trim`). Keep a
  real decay, then a short fade-out (10–60 ms) so nothing stops abruptly.
- Loudness: one-pass loudnorm misses on clips under 5 s. Measure (ebur128), then apply gain and a true-peak limiter. Use per-category
  targets that you write down, so files in one category land within ±1 LU of each other. True peak ≤ −1 dBTP.
- Loops: make them seamless (crossfade the tail into the head, check the loop point has no level jump or click).
- Formats: one-shot SFX mono 44.1 kHz 96 kbps. Loops and music as needed (stereo where width matters). Keep each source's prompt in
  `game/assets.sources.json` next to its `src`.
- Size: total audio ≤ 8 MB. The audio a chapter needs before its first play ≤ 3 MB. Keep the group loading per chapter.

## Engine (game/src/audio/audio.js and its callers)
- Replace every synthesized source with samples: footsteps, camel pads, body hits, knockdown thump, heartbeat (one beat sample fired
  at the wanted bpm, so the tempo can still change), breaths, wind and storm beds, fire, night insects, riding wind rush, firasa pad
  and ping, steady tones, plucked notes, UI ticks and the dialogue blip.
- Variety: variant pools with no immediate repeat, picked with `G.vrng`; pitch jitter ≤ ±1.5 semitones (≤ ±2 for footsteps), volume
  jitter ≤ ±1.5 dB. Remove the extreme rate tricks from the audit (§3 item 5): give each of those a real sample.
- One shared outdoor reverb send for SFX and ambience, with a send level per category. The current mix has no reverb at all.
- The master limiter must not pump in normal play: gain reduction ≤ 1 dB during a fight, measured.
- The victory sting goes through the music bus and obeys the music slider.
- Voices: when the limit is hit, steal the oldest or quietest voice instead of dropping the new sound. Show it does not drop sounds
  in the busiest moment (the raid's wave 3).
- Distance: NPC, raider and wolf footsteps are panned and attenuated by distance, and stay within the voice budget.
- Keep everything the audit lists as working: event mapping, group loading, music streaming (PF-04), unlock on iOS, ducking.
- Nothing allocates per frame (LEAN).

## Mix targets (momentary max in the game graph, LUFS; write the final table in your notes)
Gunshot −14 ±2 · impacts / clash −17 ±2 · swings and efforts −20 ±2 · player footsteps −30 ±3 · camel pads −30 ±3 · ambience beds
−34 ±3 at normal strength · music −30 ±2 integrated in play · UI −28 ±3. You may move a target by up to 3 LU if you write the reason.

## Checks
- New `tools/check_audio.cjs`:
  - Per file: onset ≤ 10 ms (one-shots), one event where one is meant, last 20 ms ≤ −45 dB below peak, loudness within ±1 LU of its
    category, true peak ≤ −1 dBTP, no DC offset, one-shot noise floor ≤ −55 dBFS.
  - Loops: no click and no level jump at the loop point.
  - Engine: no audible oscillator or noise source left in src (static scan plus a render), every event in the audit's §2 makes sound,
    the mix targets above hold, limiter gain reduction ≤ 1 dB in a fight render, no dropped voice in r_wave3.
- For the owner to listen: export a listening set to `game/.cache/sound-review/` — for each event a short mp3 rendered through the
  game graph, OLD (base 6d3f729) and NEW, plus `index.json` with event name, Arabic label, and file names. Keep the set ≤ 12 MB.

## Rules
- Follow LEAN (`docs/LEAN.md`). Boot ≤ 350,000 B gzip-9 is the hard limit; this round targets ≤ 336,000
  (`node tools/gate_budget.cjs --static`). The sound code is part of boot: keep it small.
- Simulation timing must not change (`tools/gate_fps.cjs`).
- Do not touch `docs/STUDY-*.md`, `docs/study/*`, `docs/GDD-1.1.ar.md`, models, textures, or any Higgsfield project other than the
  generation tools named above. No deploy, no commit, no push: the lead commits.
- The machine has 4 CPUs: one heavy browser job at a time.
- Before you finish, restore the build outputs: `git checkout -- app/public/index.html app/public/game.js app/public/game.css`.
- Keep notes in `/home/user/lw/p6_sound_NOTES.md` (what you checked, found, changed, generated and ran, with numbers). If the file
  already has content, you are RESUMING: continue from it, and read `docs/assets-p6-jobs.json` before generating anything.
- Do not report style.

## Regression set (the fix stage runs it once, on the final code)
- `node tools/build.mjs --dev --harness` is clean. Scene `api` gives `missing: []`. `kernel` passes.
- `bot.runAll` with both choice sets gives `mode: 'end'` and `errors: []`.
- `bash tools/verify_checks.sh`.
- Acceptance checks: `accept_move`, `accept_combat`, `accept_raid`, `accept_opening`, `accept_pacing`, `accept_p1_camera`,
  `accept_p1_flow`, `accept_p1_anim`, `accept_p1_ui`, `accept_input`, `accept_chunks`.
- Gates: `gate_fps`, `gate_budget` full, `gate_hitch` (T26).
- `check_ctxloss`, `check_perfpanel`, `check_story`, `check_audio`.
- `node --test tests/unit/*.test.js`.
- Production build: no `new Function` and no `eval(`; report the boot gzip and the audio megabytes.

## Report
- Credits: balance before and after, per batch, and the jobs file.
- Each audit cause with before and after numbers. The mix table, measured.
- Defects found or fixed, as file:line, cause and fix.
- Every regression with pass or fail and its numbers.
- Files changed, audio size per chapter group, boot gzip.
- What is still open.
