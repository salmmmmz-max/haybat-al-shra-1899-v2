# Reviewer findings touching `audio` (advisory — ARCHITECTURE.md is binding; apply what is consistent with it)

## [medium] ARCHITECTURE §4 props.fire / props.signalPile, §8 ui.hud.ripple, §9 audio ids (storm and night guidance cues)

**Problem.** Three beats need a light that is visible through fog or from far away: c2_return ('a fire glow marks the camp' at 12 m visibility), §8 ('lost > 150 s → the Sheikh's call becomes a visible guiding glow') and c5_signal ('the fire seen from afar'). `props.fire` is particles + a PointLight, both gone beyond fog distance. `props.signalPile(x, z)` returns nothing, so it cannot be lit. With campfire + torch + signal pile the 'max 2 lit lights' rule has no tie-break. `ui.hud.ripple(bearingFn)` has no stop or pulse semantics, and the two calls that steer c2_storm / c2_return (فهيد's call, the Sheikh's rhythmic call) have no audio ids → silent no-ops.

**Proposed change.** props.fire(x, z, { size=1, lit=true, beacon=0 }) → { setLit(b), lit, light, position, setBeacon(range /* m; 0 = off */) }
props.signalPile(x, z, { size=2.5 }) → the same handle as props.fire, created unlit
props.glow(at: Object3D | {x,z}, { color=0xffc46a, size=6, range=300, pulse=0 }) → { remove() }
// beacon / glow = one additive camera-facing sprite, fog: false, depth-tested, alpha = smoothstep(range, 0.6 · range, dist): visible THROUGH storm fog and far away in cinematics.
// Light budget: PointLights go to the 2 lit fires / flames nearest the camera (re-evaluated every 0.5 s, 0.3 s cross-fade); the others keep flame + glow only.
ui.hud.ripple(bearing: number | fn, { pulses=1 })      // one-shot rings toward a bearing; chapters call it each time a call sfx plays; no persistent state
Audio manifest ids to add: 'sfx_call_boy', 'sfx_call_elder' (played with audio.sfx(id, { at })).
§8 lost-in-storm: d.spawn(async d => { await d.wait(150); d.own(props.glow(L.poi('camp'), { pulse: 1 })); }).

---

## [medium] §2 Update order ('… weather, sky, props, decals, terrain → cam (lateUpdate) → audio → ui') and §1 Module shape lifecycle

**Problem.** The kernel loop (/home/user/haybat-alsahra-1899/game/src/core/loop.js) runs every update() and then every lateUpdate() in the same ascending order, so terrain (68), sky (62), weather (60) and decals (66) can never see this frame's camera: terrain ring origins, sky/star dome position, particle-volume origin, billboard axes, LOD switches and any culling are one frame behind. Harmless while following, but every cam.cut() or cine shot change (hundreds of metres) renders one frame with coarse terrain rings around the camera, no particles and the sky dome elsewhere — a visible flash on each cut of c1_intro and the ch5 cinematics.

**Proposed change.** §2 Update order becomes: '… → cam.lateUpdate → kernel: G.camera.updateMatrixWorld(); G.view.update() → preRender(dt) on every system that defines it (same order) → exactly one renderer.render'. §1 optional lifecycle gains preRender(dt). New: 'G.view { pos: Vector3, forward: Vector3, frustum: THREE.Frustum, viewProj: Matrix4 } — read-only, valid from preRender to the end of the frame. All camera-dependent render state (terrain ring origins and visualOffsetAt, sky/star dome position, weather volume origin, G.lod assignment, uViewport) is written in preRender (or in mesh.onBeforeRender), never in update(). The same phases run in ?test=1.'

---

## [medium] §6 Events / kernel — WebGL context loss (iOS Safari) is not part of the contract

**Problem.** The contract has no context-loss story, yet the kernel (/home/user/haybat-alsahra-1899/game/src/core/game.js) already stops the loop on webglcontextlost and emits gl:lost / gl:restored, which are missing from the §6 event list. On iOS Safari the context is routinely lost when the tab is backgrounded or memory is tight. three re-creates programs, buffers and textures only from CPU-side data that is still alive, and if webglcontextrestored never arrives the game is a frozen black canvas with no message, because the UI system lives in the stopped loop.

**Proposed change.** Add events gl:lost and gl:restored to §6 and the rule: 'Context loss (kernel-owned): on webglcontextlost → preventDefault, G.save.commit(), loop stops, audio.suspend(), a DOM overlay that is not loop-driven shows a restoring message. On webglcontextrestored → emit gl:restored, run the level.load warm-up steps (compileAsync + initTexture), restart the loop paused. If no restore arrives within 4 s of the page being visible, or a second loss occurs within 60 s → location.reload() (the game resumes at the last beat checkpoint). Module rules: keep the CPU source of every GPU resource (never ImageBitmap.close(), never null a typed array after upload); no state may live only on the GPU (no render targets); a module that caches GL-derived values (max anisotropy, extensions) re-reads them on gl:restored.'

---

