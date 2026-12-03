# Recorded audio sources

This directory contains 57 selected source files from CC0 sound packs. Together with 21 remote sources, they form the 78-entry catalogue in [audio-recordings.json](../audio-recordings.json). The 147 output recipes live in [assets.sources.json](../../assets.sources.json). This directory stores selected recordings, not whole downloaded packs or generated delivery MP3s.

## Source of truth

Every source record names its creator, original page, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) license and verified SHA-256. Vendored members also record the archive URL/hash, member name, original member hash and any conversion. Unmodified FLAC/OGG members retain their file identity; WAV-to-FLAC conversions are documented. The member field may include the acquisition directory prefix, so use the original title and archive metadata when locating it in a fresh extraction.

Remote inputs are cached under game/.cache/raw/recordings. The renderer verifies downloaded/vendored bytes against the catalogue before decoding; a hash mismatch fails the build. Freesound HQ previews are lossy MP3 renditions. Do not describe them as original WAV downloads.

## Editing and rebuilding

Change crops, filters, playback rates, gain and placement in the recipes. Admit a new source only after recording its primary provenance and license; the current renderer accepts CC0-1.0 entries with hashes. Preserve originals or document conversion, then update the catalogue hash. Do not silently change a hash to accept an unexplained replacement download.

Run the audio-only rebuild command in [the revision brief](../../../docs/briefs/AUDIO-OVERHAUL-20261203.md). Outputs go to app/public/assets/audio with manifest/marker updates. [Shipped credits](../../../app/public/assets/audio-credits.txt) must stay consistent with the catalogue.

## Honest labels

Camel pads and wolf paws are sand-contact Foley; flock wings use cloth. Close canine vocals come from dogs, while the howl source is actual wolves. The musical string is a VCSL Strumstick; the legacy oud-pluck ID does not identify an oud recording. Full choices and pending in-game listening review are in the brief. Technical checks alone do not establish sonic quality.
