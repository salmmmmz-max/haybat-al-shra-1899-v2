# Production boot: contract filler audit

Date: 2026-12-05 (Asia/Qatar). Source: the combat-mobile working tree based on `33a3f730775bd7986fa91f85a23c97e977d919a8`.

## Decision and scope

`core/game.js` now calls `fillContractStubs(G)` only under `__DEV__`. Development behavior remains available; production can tree-shake the old contract filler. This preserves the combat implementation and UI in the boot bundle and does not change the 335,000-byte gzip gate.

The source audit counted **143 fallback properties by target path**, including instance handles. **142 already have actual implementations** in the returned factory objects. The only absent property is the obsolete `audio.step`; no production source calls it. The three remaining callers are legacy probes in `game/harness/audio.js`, where the development filler remains enabled.

## Property inventory

Paths below are relative to `game/src`. Every listed property is implemented except the explicitly marked `audio.step`.

| Target | Audited fallback properties | Actual implementation |
| --- | --- | --- |
| terrain | `exactRadius normalAt slopeAt softAt surfaceAt` | `world/terrain.js` |
| sky | `setVisibility sunBearing` | `world/sky.js` |
| weather | `gust setDust storm rain` | `world/weather.js` |
| props | `make cairn bones rockOutcrop deadCamel signalPile flame glow flock scatter clear` | `world/props.js` |
| decals | `print setFirasa blob trail` | `world/decals.js` |
| fire handle | `setBeacon` | `world/props.js` |
| trail handle | `setVisible setReveal remove` | `world/decals.js` |
| player | `limit push knockdown equip item trail swing setScripted moveTo` | `actors/player.js` |
| camera | `frame softLock skyMode setDistance shake cine cut release aimError snap` | `actors/camera.js` |
| NPC registry | `crowd` | `actors/npc.js` |
| humanoid | `overlay lookAt setTint setVisible has socket` | `actors/humanoid.js` |
| NPC handle | `followTrail speak lookAtPlayer ride unride stop follow goTo` | `actors/npc.js` |
| camel handle | `goTo follow flee stop pose lookAt setSpeed gait setTint setScale setVisible face` | `actors/camels.js`, `actors/quadruped.js`; hero body retains these interfaces in `actors/animal.js` |
| caravan | `pace halt kneelAll riseAll follow form clear` | `actors/caravan.js` |
| wolves | `spawnPack wave next threat alphaEnter alphaFeint alphaLunge flee alpha clear` | `actors/wolves.js` |
| interact | `verb held suspend resume` | `systems/interact.js` |
| firasa | `setRange setAllowed` | `systems/firasa.js` |
| steady | `tense brace progress activeRequest walk` | `systems/steady.js` |
| survival | `rate set drink` | `systems/survival.js` |
| objectives | `poke mark done clear` | `systems/objectives.js` |
| tracks | `add` | `systems/tracks.js` |
| stars | `find` | `systems/stars.js` |
| HUD | `ripple glint toast prompt count show` | `ui/hud.js` |
| dialogue | `finishTyping hideChoices typing` | `ui/dialogue.js` |
| cards | `letterbox setFade show hide` | `ui/cards.js` |
| menus | `showTitle showPause showEnding hideAll` | `ui/menus.js` |
| audio | `unlock setVolumes suspend resume music sfx ambience heartbeat duck note ui loop`; **`step` absent** | `audio/audio.js` |

## Wrapper and consumer checks

- The `props.fire` and `decals.trail` wrappers add handle methods already returned by the real factories. These factories use closures and do not need the wrappers' binding. No production consumer reads `fire._wrapped`.
- The NPC wrapper adds methods already returned by `makeNpc` and `createHumanoid`. The camel wrapper adds methods supplied by `brainify` and the body factory. `camels.spawn` uses `this.remove`; all production consumers call it as a registry method, including aliases such as `C.spawn(...)`, so removing the wrapper does not lose a required binding.
- Production `_stub` checks in `ch2.js`, `ch4.js`, `walk-lib.js` and `ch5.js` inspect `followTrail`, `crowd` or `socket`. All three are real implementations; these branch outcomes stay the same.
- Missing-model stand-ins retain the humanoid/quadruped public interfaces. Reading `player.actor` does not initialize an actor, so removing that filler read does not change initialization order.

## Recorded runtime evidence

[api-contract.json](api-contract.json) records the existing development API harness at `2026-12-04T22:07:23.493Z` (2026-12-05 in Qatar), using automated Chromium with SwiftShader:

- **279 contract fields checked; `missing: []`; `pass: true`.** The contract check treats a marked stub as missing, so filler cannot conceal a missing implementation in this result.
- Supplemental instance scans found no stubs on the inspected player humanoid, existing/new NPC and camel, fire handle or trail handle. The global scan found only the obsolete audio `step` function; its `prototype.constructor` entry is an alias of the same function.
- Instance, harness, console, page and HTTP error lists were empty. The existing warning was `[props] model "camelsit" unavailable — stand-in`; it is retained as a warning, not represented as a clean asset load.
- The supplemental tree scan was bounded: depth 24, object cap 150,000; it visited 10,069 objects and 2,476 functions, skipped 139 getters and capped 142 paths. DOM/typed-array payloads and inaccessible function closures were not exhaustively inspected. This is targeted contract evidence, not proof of every runtime path or human play quality; no physical phone test is claimed.

Final production gzip and production entry smoke are **not yet measured in this audit**. Their actual results will be recorded in `REVIEW.md` after execution; the development API result above does not substitute for them.
