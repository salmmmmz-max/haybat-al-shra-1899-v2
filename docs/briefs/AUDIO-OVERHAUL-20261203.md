# Audio replacement — 3 December 2026

Baseline: 48fb1b54dc79d0a11960530f4a182dd0a446e69b. Palette: recorded-20261203.

## Scope and judgment

The replacement covers every legacy SFX, ambience, music and UI entry. All 136 baseline audio IDs remain integrated with the game; 11 new IDs provide staff impacts, soft/gravel running variants and separate reload contacts. The resulting palette has **147 recipes: 129 SFX, 11 ambience loops, six music loops and one music sting**, backed by 78 admitted recording sources.

The aim is a consistent physical sound world: dry sand friction, brief cloth and leather movement, readable wood/metal contacts, restrained voices and ambience that leaves room for nearby actions. Material choice comes before loudness. A staff contact uses wood/body Foley; a blade clash uses metal; movement cadence comes from game contacts. UI cues use quiet wood/cloth contacts. The score uses sparse arrangements of recorded plucked strings and frame drums, with space between phrases.

This is an audio revision. Existing world, story, combat rules, actor movement and input remain the gameplay baseline. Existing event IDs preserve their integration; sound routing, contact scheduling and mix behavior are audio concerns. Output verification is recorded separately below.

## What the recordings represent

| Family | Source and treatment |
| --- | --- |
| Movement | Fantozzi sand/stone takes, TinyWorlds gravel and recorded clothing; small filtering/rate differences create material perspectives. |
| Camel | Pól/craigsmith camel vocals. Foot pads are Foley derived from softened sand footsteps. Nostril cues are selected camel vocal-air fragments; these are not isolated field recordings of pads or nostrils. |
| Wolf | Paresh's actual wolf howls. Close growls, barks, mouth/breath and yelps use recorded domestic dogs as canine Foley. Paw contacts use short sand recordings. |
| Flock | The retained qata ID plays cloth wing-flap Foley. It does not assert a recorded Arabian sandgrouse call. |
| Combat and weather | Recorded rod swishes, wood/metal/body contacts, male effort, archival flintlock/musket reports and thunder; recorded wind, fire, water and rain supply ambience. |
| Score and cues | VCSL frame drums and a **Strumstick** D3 sample, arranged and transposed. The retained oud-pluck ID is a compatibility name; the source instrument is not an oud. |

These are disclosed design choices, not a claim that every cue was captured from its depicted object. Recording locations also do not establish the game's exact geographic soundscape.

## Provenance and rebuild

[Audio recipes](../../game/assets.sources.json) specify every source, crop, filter, rate, layer weight and placement. [The source catalogue](../../game/assets-src/audio-recordings.json) records creator, source/license URLs and SHA-256 values. Selected archive members are kept in [recordings](../../game/assets-src/recordings/README.md); remote recordings are downloaded into the build cache and hash-checked. The source policy is [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Source credits ship in [audio-credits.txt](../../app/public/assets/audio-credits.txt).

The renderer mixes and interpolates recorded samples at build time. Freesound inputs are publicly available HQ MP3 preview renditions; their provenance does not claim original lossless WAV quality. VCSL and the selected archive members retain their recorded-source provenance. No paid assets or copied commercial-game soundtrack were acquired for this palette.

From the repository root, with the project dependencies, FFmpeg and curl available, rebuild audio only:

    node -e 'const fs=require("fs"), cp=require("child_process"); const ids=Object.keys(JSON.parse(fs.readFileSync("game/assets.sources.json","utf8")).audio); cp.execFileSync(process.execPath,["game/tools/assets.mjs","--force",...ids],{stdio:"inherit"});'

This renders MP3 files, updates the asset manifest and regenerates sound markers. See the recordings README for catalogue maintenance.

## Validation and listening review

Final validation on the complete palette:

- 147 rendered files pass onset/peak, tail, loudness, DC, loop-seam and source/static checks. All 136 baseline files have different hashes; 11 files are added.
- 166 unit tests pass. Production boot is 329,423 bytes gzip for story and 328,910 for world, within the 335,000-byte gate.
- 122 event-mixer cases pass, including intentional silence, material-specific staff contacts, new soft/gravel running and separated reload contacts.
- Five actual controlled game captures pass: walking across three surfaces, mounting/riding/dismounting, sword combat, staff/wolf, torch/wolf. Before/after files retain the mix level; they are not loudness-matched in post.
- Real HTMLAudio music streaming passes march, night and victory progression/output checks. Trusted first-touch tests pass in both story and world, as do routing, pan, mute and fire behavior.
- A 30-second combat run plays 238 voices, peaks at eight concurrent voices, drops none, reaches −1.75 dBFS and at most 0.16 dB limiter reduction. This is a bounded harness measurement, not a device-performance claim.

The [compact report](../reviews/audio-overhaul-20261203.json) records source hashes, coverage and the untriggered variants. The [listening page](../../app/public/reviews/audio-overhaul.html) serves five pairs of actual game captures. Full transient logs and lossless intermediate captures remain reproducible through `game/tools/audio-overhaul-check.cjs`.

The compound-contact editor aligns each recorded material's contact before mixing; heel/toe drags no longer create two strong contacts for one foot plant. The new grapple window uses matched upward zero crossings (0.318685–1.098934 s), replacing the old take's offsets.

Human in-game audition remains pending. Waveform, loudness and routing measurements establish technical behavior; they do not establish naturalness or artistic fit. Listen to repeated walking/running and riding, staff versus blade contacts, close animal encounters, quiet-to-combat transitions, UI repetition and long ambience/score loops. Judge source identity, repetition fatigue, room/background contamination and whether important contacts remain clear. Approve the final mix by listening in the game.
