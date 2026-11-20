# Build brief — phase 2, group `p2_combat`: the combat core («هيبة الصحراء ١٨٩٩»)

Players who tried the game said: beautiful, but **boring — no fighting, no excitement**. The user gave the lead full authority to
fix that. The lead's design is `docs/EXCITEMENT.md` (read §0, §4, §6 fully; §1–§3 for context). You build the COMBAT CORE that the
new chapters will use: melee against raiders (sword), the matchlock warning shot, the upgraded wolf fights (staff / brand /
jambiya), the juice, the HUD and the touch controls — all playable and testable in a new harness arena **before** any chapter uses
them. Other engineers will write the chapters (the raid chapter «الفزعة», the new chapter 1 «الوضحا», the cold open) on top of your
API, so the API and its JSDoc are a deliverable as important as the feel.

You work in a private workspace `/home/user/lw/p2_combat` (run everything from `<ws>/game`). It is a copy of the main tree at the
lead's merge base (named in `<ws>/NOTES.md` when you start). The lead merges your work with a 3-way merge — keep hunks small in
files you do not own. Shared read-only by symlink: `game/node_modules`, `game/.cache/raw`, `app/public/assets` — never write there
(all assets you need are already built and in the manifest; see "Assets").

## Read (only these, in order)
1. `docs/LEAN.md` — conventions, kernel, glue, dev loop, `__hs` test API.
2. `docs/EXCITEMENT.md` (the design) and this brief.
3. `docs/ARCHITECTURE.md` §1 (binding conventions + rendering rules + touch), §5 (actors: humanoid, player, camera, wolves), §6
   (systems, events). `docs/DESIGN.md` §1–§3 (pillars, cast, thumb budget).
4. The code you touch: `src/actors/player.js`, `humanoid.js`, `wolves.js`, `camera.js` (public API only), `src/systems/interact.js`,
   `steady.js`, `src/ui/touch.js`, `hud.js`, `src/audio/audio.js`, `src/core/input.js`, `harness/people.js` (example scene).

## The feel you are building (non-negotiable)
- **Weighty and readable on a phone.** Every enemy strike has a wind-up of 0.5–0.8 s (leader 0.45–0.6 s) shown three ways at once:
  a glint at the blade tip (additive sprite), a short grunt, and a ground crescent under the attacker pointing at Dhari. One
  attacker at a time (an attack token); the others circle at 2.5–4 m and sometimes feint. Never more than 3 foes visible.
- **The parry is the skill move.** Guard pressed within the last 0.18 s before the hit lands (window shown only by the telegraph,
  never a QTE icon) → clash sparks + `sfx_clash` + slow-motion 0.25 s at 0.3× + the foe staggers + a 0.6 s counter window in which
  one strike does triple poise damage. Guard held earlier = a block (chip damage, `sfx_scrape`). Swipe = dodge (short step, 0.35 s,
  invulnerable 0.2 s). Tap strike up to 3 times for a combo (`slash` → `slash2` → `thrust`).
- **Juice:** hit-stop on contact (3–4 frames, counted in loop ticks so tests stay deterministic), camera shake scaled by hit weight,
  sparks on blade clash, dust bursts on dodges and falls, `navigator.vibrate` on Android only (when it exists), layered sounds
  (whoosh / clash / grunt / bodyfall), music follows the fight (`music_battle` while fighting, `music_victory` sting when it ends,
  `sfx_heartbeat` loop when Dhari's poise < 30).
- **Bedouin ethos, no blood, no killing.** A foe whose poise breaks is knocked down (`down` clip, held on its last frame), then sits
  up and yields (kneel, hands down, looks at Dhari) and never fights again. Wolves are driven off (yelp, flee), never killed. The
  rifle is for warning shots only (rocks, sand by the feet).
- **Fail-soft:** Dhari has poise (shown as «الثبات»): a hit −30, a block −8, regenerates 12/s after 3 s without being hit. At 0 he is
  knocked down (`player.knockdown`, gets up after 1.6 s). After 3 knockdowns in one fight the fight resolves as `defeat` (the chapter
  restarts the beat) and the next attempt gets **help** (telegraph +0.2 s, foe poise −20 %, max one attacker at a time even for the
  leader's combos); the help level is remembered per fight id for the session and shown nowhere.

## Controls (mobile first)
- Touch, melee: the right-thumb context button becomes «اضرب» (strike; tap), and a second button «صدّ» (guard; hold) appears where
  the eye button sits (the eye is hidden during melee — it is not a combat verb). A quick flick on the right half of the screen
  (≥ 40 px within 180 ms, not starting on a button) = dodge in the flick direction (screen → world through the camera yaw); a slow
  drag still looks. Buttons ≥ 56 px, inside the safe area, never over the stick zone, readable icons + short Arabic labels.
- Keyboard: J or left mouse = strike, K or right mouse = guard, Space = dodge (direction from WASD; backwards if none). Gamepad:
  X strike, B guard, A dodge. New actions go into `core/input.js` `ACTIONS` (`strike`, `guard`, `dodge` + a dodge direction).
  Outside combat these actions do nothing and the old bindings (Space = interact/skip) keep working.
- Lock-on: during a fight the camera frames Dhari and the current attacker (the one holding the token, else the nearest foe) —
  a soft framing through the camera's public API (`softLock`, `frame`, `setDistance`); if you must add a method to `camera.js`,
  keep it additive (one method) and document it. Movement in melee is relative to the lock (stick up = toward the foe, sideways =
  circle him) at 1.6 m/s (guarding 1.0 m/s); no running.
- First-time teaching: the first fight of the game shows one prompt per move, one move at a time (strike first; guard when the
  first telegraph comes; dodge after the first parry), through the existing `prompt`/`toast` path, text keys in your string block.

## Systems and API (deliverable — JSDoc headers are the contract chapter authors will read)
```js
// src/systems/combat.js  (new)  — G.sys.combat
const fight = G.sys.combat.start({ id, foes: [foe, …], weapon: 'sword'|'staff'|'brand'|'jambiya', arena: { cx, cz, r },
                                   tutorial?: true, onDown?(foe), maxAttackers?: 1 })
await fight.done            // → { result: 'won'|'defeat', downs, knockdowns, parries, blocks, hits, seconds }
fight.add(foe) · fight.end() · fight.state · fight.help (0, 1, 2 …)
G.sys.combat.rifle({ target /* Object3D|{x,y,z} */, tolerance = 4° /* aim error */, steady = 1.2 /* s held */ }) → Promise<'hit'|'miss'>
      // hold to steady (reuse steady.hold — the الثبات verb the player knows), release = fire: muzzle flash, smoke puff,
      // sfx_musket, recoil shake, the 'aim' clip; then 'reload' clip + sfx_reload, 6 s before the next shot is possible
G.sys.combat.active · G.sys.combat.player { poise, state }
// src/actors/raiders.js (new) — G.actors.raiders
const foe = G.actors.raiders.spawn(id, { model: 'raider'|'leader', x, z, yaw, tint?, weapon: 'sword'|'rifle'|null,
                                         style: 'basic'|'feinter'|'leader', poise?: 100|160 })
foe.actor (humanoid) · foe.pos · foe.state ('idle'|'approach'|'circle'|'windup'|'strike'|'recover'|'guard'|'stagger'|'down'|'yielded'|'flee')
foe.poise · foe.goTo(x, z) → Promise · foe.aimAt(target) (rifle pose) · foe.yield() · foe.flee(from) · G.actors.raiders.clear()
// wolves.js (upgrade, keep the old API working)
wolves.wave({ target, lunges, gap, feints = 0 })   // feints: chance a telegraph ends in a hop back; a swing during a feint is a whiff
                                                   // (0.8 s before the next swing is possible); the real lunge is repelled only by a
                                                   // swing in its last 0.6 s (was 1.1 s)
wolves.duel({ wolf, swings = 2, feints = 0.4 }) → Promise<{ result }>   // ch1: a lone wolf on a ledge, Dhari with the staff
// a lunge that lands → close quarters: the wolf pins Dhari (knockdown pose), slow-motion, a glint QTE: tap strike within 0.5 s
// (two tries; with the jambiya the hit makes the wolf yelp and flee; without it a kick shoves it off) — fail = the old knockdown
// player.js additions
player.equip('sword'|'jambiya'|'rifle'|'staff'|'torch'|null)    // real models now: 'sword', 'jambiya', 'rifle' (see Assets)
player.combat (state machine owned by combat.js through a small documented hook — keep player.js changes surgical)
// src/systems/juice.js (new) — G.sys.juice: hitStop(frames) · slowmo(scale, seconds) · shake(weight) · sparks(at, dir) ·
//   dust(at, strength) · haptic(pattern)  (all no-ops in a test unless enabled; sim-time safe; pooled particles created at load)
```
Events (add to the JSDoc of combat.js and to `docs/ARCHITECTURE.md` §6 Events): `combat:start {id}` · `combat:telegraph {foe, in}` ·
`combat:strike {foe}` · `combat:hit {on: 'player'|foeId, kind: 'hit'|'block'|'counter'}` · `combat:parry {foe}` · `combat:dodge` ·
`combat:down {foe}` · `combat:yield {foe}` · `combat:knockdown` · `combat:end {id, result}` · `rifle:fire {hit}` ·
`wolf:feint` · `wolf:grapple` · `wolf:driven`.

Enemy behaviour (raiders.js): approach to 4 m, circle at 2.5–4 m facing Dhari; the token holder winds up (telegraph), strikes (an
active window of 0.12 s: it hits if Dhari is within 2.4 m and inside 80° of the blade, and is not dodging), then recovers 0.7 s
(vulnerable: +50 % poise damage). Patterns: single slash, double slash (slash → slash2 0.35 s apart), thrust (straight, dodge
sideways), leader only: charge from 6 m (crouch 0.8 s + shout, runs at 6 m/s; not dodged = knockdown). Guard chance rises after
being hit twice in a row (a guarded strike plays `parry` on the foe and costs Dhari's combo). Poise 100 (leader 160): strike 25,
recovery strike 37, counter 75. Knockdown travel from the manifest (`travel.down` ≈ 0.85 m back): slide the actor's root while the
clip plays. Morale: when two foes are down the others wind up 0.2 s slower; after 3 perfect parries in a row one of the remaining
basic raiders may flee (`run`). Telegraph times and windows live in ONE table at the top of combat.js (the chapter authors and the
help levels tune from there).

Clips available (merged into each model, play by name): Dhari `stance slash slash2 thrust parry dodge hit down aim reload` (+ the old
ones); raider `idle stance slash slash2 parry hit down aim run walk`; leader `idle stance slash slash2 thrust parry hit down run walk`.
`down` must be added to humanoid.js `HOLD` (plays once, holds its last frame). The `stance` clip is the base pose in melee; strikes
are one-shots over it. If a clip reads badly in motion, fix it in code (blend, speed, layer) and say so — do not generate assets.

## Assets (already built — do not run tools/assets.mjs, do not generate)
Manifest ids (`app/public/assets/manifest.json`, group `combat` and `coldopen`): models `raider` (litham, dark thobe, 1.76 m),
`leader` (red shemagh, dark cloak, 1.80 m), `thamer` (the rival sheikh's own model — not yours to use), weapons `sword` (0.95 m),
`jambiya` (0.33 m), `rifle` (matchlock 1.55 m). Weapons are normalised **tip up**: the grip end rests on y = 0, the blade/muzzle
points +Y, the curve/barrel side is +Z — a held weapon needs only its grip height and a turn (sword grip ≈ 0.06–0.16 m from the
bottom, jambiya ≈ 0–0.09 m, rifle wrist ≈ 0.40 m with the left hand on the stock ≈ 0.75 m). Sounds: `sfx_whoosh sfx_whoosh2 sfx_clash
sfx_scrape sfx_grunt sfx_bodyfall sfx_musket sfx_reload sfx_whiz sfx_camels_panic sfx_bell sfx_staff sfx_wolf_close sfx_heartbeat`;
music `music_battle music_victory music_chase music_coldopen`. Load what your harness needs in its `assets` list. Raider variety:
one model, two looks via `tint` (e.g. dark brown / indigo) — measure that the tint keeps the litham readable.

## Playtest findings your wolf upgrade must resolve (ids in `docs/PLAYTEST-NOTES.ar.md`, English evidence in
`/tmp/claude-0/-home-user/57ae3424-39f9-5fff-9054-38bf826628b2/scratchpad/notes/ch3.json` — reproduce each first, as phase 1 did)
`C3-03` random tapping repels all three waves (12/12) · `C3-04` the fight is 12 identical taps with long empty gaps, the eye adds
nothing · `C3-05` failing loops with only slower waves as help · `C3-09` wolves read as rigid statues (sliding, 180° snaps, a brown
wolf swap) — at least no sliding and no snaps in the fight · `C3-16` the fight hint nags a winning player · `C3-18` after the startle
a cancelled feint keeps moving the alpha · `C3-19` the third failure of the standoff never shows its line and help · `C3-20` 3 s of
nothing after beating the alpha · `C3-25` no musical escalation for the attack · `C3-26` the first wolf winds up off-screen (the
telegraph must start on screen or the camera must bring it in). Report each as fixed/partial with before/after numbers.

## Harness and checks (deliverable)
- `harness/combat.js` — `?m=combat&foes=1..3&leader=1&weapon=sword|staff|brand|jambiya&wolves=1&rifle=1&help=0..2`: a flat arena at
  dawn, Dhari + foes, playable by hand in a browser (keyboard and touch) — the lead and the playtest driver will play it.
- `harness/accept_combat.js` (in-page, deterministic, a few minutes) + `tools/accept_combat.cjs` (Playwright, real touch input on a
  phone context) printing `{ items: { … } }`, exit 0 only if all pass. Items (encode what you SAW, not just that code ran):
  `K-01` combo: 3 taps → `slash`,`slash2`,`thrust` play in order; 4 strikes knock a non-guarding raider down; he holds `down`, then yields.
  `K-02` every foe strike is preceded by ≥ 0.5 s (leader ≥ 0.45 s) of telegraph with the glint visible and the event emitted.
  `K-03` parry: guard 0.1 s before impact → parry, time scale < 1 for ≈ 0.25 s, foe staggered, counter window; guard 0.5 s early → block.
  `K-04` dodge: flick → i-frames; a strike during them misses; a slow drag never dodges.
  `K-05` one attacker at a time: 3 raiders, 90 s of a bot fight, no two strike windows overlap.
  `K-06` poise → knockdown → 3 knockdowns = defeat; next attempt help = 1 (telegraph +0.2 s measured).
  `K-07` rifle: steady + release on target → `hit`; off target → `miss`; a second shot before 6 s is impossible.
  `K-08` wolves: feints happen at the given rate (seeded); a swing in a feint = whiff + 0.8 s lockout; real window 0.6 s; a landed
         lunge opens the grapple QTE; success → the wolf flees; `wolves.duel` resolves with 2 good swings.
  `K-09` bots: a "fencer" bot (reacts to telegraphs after 0.25 s: parries, strikes in recovery) beats 3 raiders + the leader in real
         time; a "masher" bot (spams strike, never guards) beats ONE raider (the tutorial fight is winnable by anyone) but is knocked
         down at least once by three — difficulty sanity, report the numbers.
  `K-10` budget, medium tier, arena with Dhari + 3 raiders + leader + camera framing: draw calls ≤ 120, triangles ≤ 250k, skinned ≤ 12;
         report frame time vs. the same scene without combat.
  `K-11` juice: hit-stop ticks on a hit, sparks alive after a clash, `navigator.vibrate` called on an Android UA (stub) and never on iOS.
  `K-12` touch layout at 844×390, 667×375, 568×320 and the rotated stage: strike/guard ≥ 56 px, inside safe areas, no overlap with
         each other, the stick zone, the pause button or the HUD; a flick dodges, a slow drag looks, a tap on strike never moves the camera.
- Look at your own screenshots (≤ 12 image views; prefer probes): a raider mid-telegraph must read as "he is about to strike" at
  844×390; Dhari holding the sword must look like holding a sword (grip in the palm, blade along the forearm line when guarding).

## Before you finish
- `node tools/build.mjs --dev --harness` clean; scene `api` → `window.__harness.api.missing` is `[]`; scene `kernel` runs.
- The existing story still works: `await __hs.bot.runAll({ choices: { c2_ration: 'child', c4_stranger: true } })` → `mode: 'end'`,
  `errors: []`; real-time run of ch3 (you changed the wolves): `bot.run(3, null, { until: 'end', realtime: true, maxSteps: 150000 })`;
  `tools/verify_checks.sh` and the phase-1 checks (`harness/accept_p1_anim.js`, `accept_p1_flow.js`, `tools/accept_p1_anim.cjs`, and
  any `accept_p1_*` present) still pass. The ch3 wolf fight must remain finishable by the generic bot (update its `bot()` if needed).
- `node tools/build.mjs` (production): no `new Function`, no `eval(` in the bundle.

## Rules
- You own: `src/systems/combat.js`, `src/systems/juice.js`, `src/actors/raiders.js`, `src/ui/combat-hud.js` (new; mount it from the
  UI root with one line), `harness/combat.js`, `harness/accept_combat.js`, `tools/accept_combat.cjs`, `src/actors/wolves.js`. You may
  change, surgically, `player.js`, `humanoid.js` (HOLD, weapon sockets), `interact.js` (combat owns the context button while a
  fight is active), `core/input.js` (actions), `ui/touch.js` (the two buttons + flick), `audio/audio.js` (sound mapping), `ch3.js`
  (only what the wolf upgrade needs: options passed to `wolves.wave`, its `bot()`), `strings.ui.ar.js` (block `// --- p2_combat ---`),
  `story.ar.js` (prompts only, Najdi register). List every change outside your owned files exactly in NOTES.md and the report.
- LEAN.md conventions apply (sim time, scope-owned promises, pooled/no per-frame allocation, four lights only — the glint and sparks
  are sprites/points, no new lights; Arabic text only in string files; phone budget). No new npm packages. **No Higgsfield
  generation, no credits.** No voice dialogue.
- Work may be interrupted: keep `<ws>/NOTES.md` current (decisions, API, items: done? check? numbers); if it exists you are RESUMING.
