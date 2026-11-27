/**
 * Thirst & sips (DESIGN §4). thirst 100 = comfortable … 0 = collapse.
 *   survival.thirst · sips · draining · drinkProgress
 *   set({ thirst?, sips?, drain? }) · rate(tag, perSecond | null) · drink() → Promise<boolean>
 * Per-second drain: riding 0.16 (soft sand 0.24, galloping 0.30 — p4_move), walking 0.15, running 0.35, standing 0.05, plus `rate()` extras — on foot by the
 * speed actually reached (player.groundSpeed), so pushing against a camel or a rock drains like standing (C2-04).
 * Events: survival:changed (≤ 4/s) · survival:level {step: 40|30|15} once each going down · survival:drink · survival:collapse (once)
 *   · survival:denied {key} (the قربة was held while locked; at most once per 3 s).
 * Below 15 the hero may not run: survival owns ONE player.limit('thirst', { run: false }) handle (set below 15, released at 20,
 * re-attached if the player cleared its limits at a beat end) — limits never pile up.
 *
 * WATER RULE (DESIGN §4: "the only sips in the game are decisions"). Each sip is spent exactly once, by whoever the player chooses:
 *   - the قربة is LOCKED (lockDrink(true, toastKey)) from the start of a chapter until its decision (ch2 ration, ch4 stranger):
 *     holding the icon does nothing but raise survival:denied, whose toast explains why; drink() answers false;
 *   - the choice moves the sip to its recipient: «اشرب» → the hero drinks it (+35), «أعطِ فهيدًا / جدّك / جابرًا» → sips = 0 at once;
 *     a refusal (ch4) keeps the sip for the hero (c4_search). A later beat of the same chapter never gets a free sip back.
 * Pure helpers (unit tests): baseDrain, crossings, drinkStep, hazeInSight.
 *
 * p2_pacing — thirst bites (docs/EXCITEMENT.md §5, C2-13 / C4-07):
 *   below 30 (back at 33): on foot the hero runs slower (cap 3.8 m/s, ×0.92) — the same ONE limit handle as the no-run rule — and
 *   breathes heavily: 'survival:breath' every 2.6 s in play (audio plays it; `breaths` counts them; `parched` is the state);
 *   below 20 while draining: a heat-haze MIRAGE (a shimmering pool of sky on the ground ahead) appears every 35–50 s; it is a
 *   firasa clue — the eye dispels it — and it recedes / fades when he rides at it. Chapters stage scripted ones with
 *   `mirage(at, { id, life })` → Promise<'dispelled'|'faded'|'gone'>. Events 'survival:mirage' { state: 'show'|'dispelled'|'faded', id, x, z }.
 *   `mirageState` 'idle'|'show'|'fading' · `mirageAt` {x,z} (tests). ONE mesh + material, made here at construction.
 *   p2_fix2 F8: the automatic haze is skipped where it could not be seen nor dispelled (hazeInSight: a storm, a short eye).
 *   A restart after a thirst collapse tops thirst up to at least 45 («سقاك أهلك ممّا بقي لهم», C2-20).
 */
import * as THREE from 'three';
export const RATES = { ride: 0.16, rideSoft: 0.24, rideGallop: 0.30, walk: 0.15, run: 0.35, stand: 0.05 };
/** p4_move M1-06: a camel faster than this gallops — 0.30/s (≈ 0.030 per metre vs 0.023 at the pace), so galloping does not skip the
 *  ch2 / ch4 thirst budgets */
export const GALLOP_SPEED = 8.0;
export const LEVELS = [40, 30, 15];
export const SIP_GAIN = 35;
export const DRINK_SECONDS = 1.2;
const RUN_SPEED = 3.2, MOVE_SPEED = 0.3, NO_RUN = 15, NO_RUN_OFF = 20;      // no running below 15, allowed again from 20 (hysteresis)
const NO_RUN_LIMIT = Object.freeze({ run: false });
export const PARCHED = 30, PARCHED_OFF = 33, HAZE = 20, BREATH_EVERY = 2.6;
const PARCHED_LIMIT = Object.freeze({ speed: 3.8, speedMul: 0.92 }), PARCHED_NO_RUN = Object.freeze({ speed: 3.8, speedMul: 0.92, run: false });
const MIRAGE_COOL = [35, 50], MIRAGE_KEEP = 34;      // a mirage recedes: it keeps this far ahead of him («كل ما قربت منه بعد عنك»)
export const HAZE_SIGHT = 60;                          // p2_fix2 F8: no heat haze when the air shows less than this (m: a sandstorm)
/** Pure (p2_fix2 F8): can a heat-haze mirage (34–40 m ahead, kept ≥ MIRAGE_KEEP away) be seen and reached by the eye? Not in a
 *  storm's murk (weather.visibility < HAZE_SIGHT) nor when the eye's range is shorter than the distance it keeps (ch2 storm: 14 m). */
export const hazeInSight = (visibility, eyeRange) => !(visibility < HAZE_SIGHT) && !(eyeRange < MIRAGE_KEEP);

/** Pure: base drain per second for a hero state. */
export function baseDrain(mounted, speed, soft) {
  if (mounted) return speed > GALLOP_SPEED ? RATES.rideGallop : soft ? RATES.rideSoft : RATES.ride;
  return speed > RUN_SPEED ? RATES.run : speed > MOVE_SPEED ? RATES.walk : RATES.stand;
}

/** Pure: thresholds crossed going down between prev and next that are still armed; disarms them. armed: boolean[3]. Returns the lowest step or 0. */
export function crossings(prev, next, armed, out) {
  let n = 0;
  for (let i = 0; i < LEVELS.length; i++) {
    if (next > LEVELS[i] + 1) armed[i] = true;                       // re-arm after drinking
    else if (armed[i] && prev > LEVELS[i] && next <= LEVELS[i]) { armed[i] = false; if (out) out[n] = LEVELS[i]; n++; }
  }
  return n;
}

/** Pure: advance the drink ring. */
export function drinkStep(p, on, dt, seconds = DRINK_SECONDS) {
  p += (on ? dt : -2 * dt) / seconds;
  return p < 0 ? 0 : p > 1 ? 1 : p;
}

export function createSurvival(G) {
  let thirst = 100, sips = 0, drain = false, collapsed = false;
  let dp = 0, needRelease = false, changedT = 0, dirty = false, limitH = null, noRun = false;
  let locked = false, lockKey = null, deniedHold = false, deniedAt = -99;
  let parched = false, breathT = 0, breaths = 0, hadCollapse = false, limitOpts = null;
  const evBreath = { thirst: 100 }, evMirage = { state: 'show', id: 'mirage', x: 0, z: 0 };
  const MI = makeMirage(G);
  const armed = [true, true, true], out = [0, 0, 0], extras = new Map();
  let extra = 0;
  const evChanged = { thirst: 100, sips: 0 }, evLevel = { step: 0 }, evDenied = { key: null };

  const changed = (force) => { dirty = true; if (force) flush(); };
  function flush() { dirty = false; changedT = 0.25; evChanged.thirst = thirst; evChanged.sips = sips; G.events.emit('survival:changed', evChanged); }
  function setThirst(v) {
    const prev = thirst;
    thirst = v < 0 ? 0 : v > 100 ? 100 : v;
    const n = crossings(prev, thirst, armed, out);
    for (let i = 0; i < n; i++) { evLevel.step = out[i]; G.events.emit('survival:level', evLevel); }
    if (thirst <= 0 && !collapsed) { collapsed = true; hadCollapse = true; flush(); G.events.emit('survival:collapse', {}); }
    else if (thirst > 0 && collapsed && thirst > 5) collapsed = false;
  }
  function doDrink() {
    if (!(sips > 0)) return false;                                    // a sip is spent once (hold path + scripted drink can finish in the same tick)
    if (sips !== Infinity) sips--;
    setThirst(thirst + SIP_GAIN);
    G.events.emit('survival:drink'); flush();
    return true;
  }
  const canDrink = () => sips > 0 && thirst < 95 && !locked;

  const S = {
    get thirst() { return thirst; },
    set thirst(v) { setThirst(v); changed(true); },
    get sips() { return sips; },
    set sips(v) { sips = v; changed(true); },
    get draining() { return drain; },
    get drinkProgress() { return dp; },
    setSips(n) { sips = n; changed(true); },
    /** lock / unlock the قربة until the story decision; `key` = the toast text key that explains why */
    lockDrink(on, key = null) { locked = !!on; lockKey = locked ? key : null; if (locked) { dp = 0; deniedHold = false; } },
    get drinkLocked() { return locked; },
    setDrain(on) { drain = !!on; },
    set(o = {}) {
      if (o.thirst !== undefined) { collapsed = false; for (let i = 0; i < 3; i++) armed[i] = o.thirst > LEVELS[i]; thirst = o.thirst < 0 ? 0 : o.thirst > 100 ? 100 : o.thirst; }
      if (o.sips !== undefined) sips = o.sips;
      if (o.drain !== undefined) drain = !!o.drain;
      flush();
    },
    reset(t = 100) { S.set({ thirst: t }); },
    /** extra drain source in units/second (negative = relief); null removes it */
    rate(tag, v) {
      if (v === null || v === undefined) extras.delete(tag); else extras.set(tag, v);
      extra = 0; for (const x of extras.values()) extra += x;
    },
    /** current total drain per second (debug / harness) */
    get drainRate() {
      const pl = G.actors.player;
      const soft = pl.mode === 'mounted' && G.world.terrain.softAt(pl.pos.x, pl.pos.z) > 0.5;
      // p1_flow C2-04: the speed actually reached (pressed into a collider = standing), never more than the one asked for
      const sp = pl.groundSpeed !== undefined ? Math.min(pl.speed, pl.groundSpeed) : pl.speed;
      const r = baseDrain(pl.mode === 'mounted', sp, soft) + extra;
      return r < 0 ? 0 : r;
    },
    /** hold-to-drink performed by script/bot: fills the ring by itself */
    drink() {
      if (!canDrink()) return Promise.resolve(false);
      const secs = G.state.fastText ? 0.08 : DRINK_SECONDS;
      let p = 0;
      return G.scope.task(dt => {
        p += dt / secs; dp = p < 1 ? p : 1;
        if (p >= 1) { dp = 0; needRelease = true; return doDrink(); }
        return undefined;
      });
    },
    /** p2_pacing: thirst bites — the parched state (< 30, back at 33) and how many heavy breaths it has drawn */
    get parched() { return parched; },
    get breaths() { return breaths; },
    get mirageState() { return MI.state; },
    get mirageAt() { return MI.state === 'idle' ? null : { x: MI.mesh.position.x, z: MI.mesh.position.z }; },
    /** a scripted mirage at `at` ({x,z}); resolves 'dispelled' (the eye saw through it) | 'faded' (rode at it / timed out) | 'gone' */
    mirage(at, o = {}) { return showMirage(at.x, at.z, o.id || 'mirage', o.life || 30, true); },
    onBeatEnd() { dp = 0; hideMirage('gone'); },
    onLevelUnload() { drain = false; extras.clear(); extra = 0; dp = 0; locked = false; lockKey = null; limitH = null; noRun = false; parched = false; hideMirage('gone'); MI.cool = 12; },
    update(dt) {
      const play = G.state.mode === 'play';
      const pl = G.actors.player;
      changedT -= dt; if (dirty && changedT <= 0) flush();
      if (!play) { if (dp > 0) dp = drinkStep(dp, false, dt); return; }
      // hold-to-drink
      const hold = G.input.held('drink');
      if (!hold) { needRelease = false; deniedHold = false; }
      else if (locked && !deniedHold) { deniedHold = true; if (G.time.now - deniedAt > 3) { deniedAt = G.time.now; evDenied.key = lockKey; G.events.emit('survival:denied', evDenied); } }
      const want = hold && !needRelease && canDrink();
      if (want || dp > 0) {
        dp = drinkStep(dp, want, dt, G.state.fastText ? 0.08 : DRINK_SECONDS);
        if (dp >= 1) { dp = 0; needRelease = true; doDrink(); }
      }
      // drain
      if (drain && !collapsed) {
        const r = S.drainRate;
        if (r > 0) { const before = thirst | 0; setThirst(thirst - r * dt); if ((thirst | 0) !== before) changed(false); }
      }
      // no running when parched: ONE limit handle (the player clears its limits at every beat end, so re-attach when it is gone)
      if (thirst < NO_RUN) noRun = true; else if (thirst >= NO_RUN_OFF) noRun = false;
      // p2_pacing: below 30 the run is heavier on foot (the camel carries him: mounted only the no-run rule applies)
      if (thirst < PARCHED) parched = true; else if (thirst >= PARCHED_OFF) parched = false;
      const foot = parched && pl.mode !== 'mounted' && !pl.mounted;
      const lim = foot ? (noRun ? PARCHED_NO_RUN : PARCHED_LIMIT) : noRun ? NO_RUN_LIMIT : null;
      if (pl.limit) {
        if (lim && (lim !== limitOpts || !limitH || (pl.limits && pl.limits.indexOf(limitH) < 0))) { if (limitH) limitH.remove(); limitH = pl.limit('thirst', lim); limitOpts = lim; }
        else if (!lim && limitH) { limitH.remove(); limitH = null; limitOpts = null; }
      }
      // heavy breath (audio + the HUD read it from the event; twin of the vignette)
      if (parched && drain) { breathT -= dt; if (breathT <= 0) { breathT = BREATH_EVERY; breaths++; evBreath.thirst = thirst; G.events.emit('survival:breath', evBreath); } }
      else breathT = 0.6;
      // heat haze: a mirage ahead now and then below 20
      MI.cool -= dt;
      const U = G.world.sky && G.world.sky.uniforms, dark = U && U.uNight && U.uNight.value > 0.3;   // heat haze is a daylight thing
      if (MI.state === 'idle' && drain && !dark && thirst < HAZE && MI.cool <= 0 && G.sys.firasa && G.sys.firasa.allowed !== false &&
        hazeInSight(G.world.weather && G.world.weather.visibility, G.sys.firasa.range)) {
        const yaw = pl.mounted ? pl.mounted.yaw : pl.yaw, dd = 34 + G.vrng.next() * 6, side = (G.vrng.next() - 0.5) * 22;   // inside the eye's range (45 m)
        showMirage(pl.pos.x + Math.sin(yaw) * dd + Math.cos(yaw) * side, pl.pos.z + Math.cos(yaw) * dd - Math.sin(yaw) * side, 'haze', 26, false);
      }
      stepMirage(dt);
    },
  };
  // QA4: only a near-collapse restart is topped up (ch4 starts at 36, not 40); p2_pacing C2-20: after a collapse «سقاك أهلك ممّا بقي
  // لهم» — the retry starts at 45 at least (the checkpoint's own thirst was restored just before this event)
  G.events.on('beat:reset', () => { collapsed = false; if (hadCollapse) { hadCollapse = false; if (thirst < 45) setThirst(45); } else if (thirst < 25) setThirst(40); flush(); });

  // ---- the mirage (p2_pacing)
  function showMirage(x, z, id, life, scripted) {
    hideMirage('gone');
    const T = G.world.terrain;
    MI.mesh.position.set(x, (T ? T.heightAt(x, z) : 0) + 0.05, z);
    MI.mesh.visible = true; MI.state = 'show'; MI.t = 0; MI.life = life; MI.level = 0; MI.id = id; MI.scripted = scripted; MI.chased = 0; MI.wasShown = true;
    if (G.sys.firasa && G.sys.firasa.addClue) MI.clue = G.sys.firasa.addClue({ id: 'mirage:' + id, at: MI.mesh, type: 'sign', radius: 110, ping: false, height: 0.6, onSeen: () => fadeMirage('dispelled') });
    evMirage.state = 'show'; evMirage.id = id; evMirage.x = x; evMirage.z = z; G.events.emit('survival:mirage', evMirage);
    return new Promise(res => { MI.resolve = res; });
  }
  function fadeMirage(why) {
    if (MI.state !== 'show') return;
    MI.state = 'fading'; MI.why = why; MI.fade = 0;
    if (MI.clue) { MI.clue.remove(); MI.clue = null; }
    evMirage.state = why; evMirage.id = MI.id; G.events.emit('survival:mirage', evMirage);
  }
  function hideMirage(why) {
    if (MI.clue) { MI.clue.remove(); MI.clue = null; }
    MI.mesh.visible = false;
    if (MI.state !== 'idle') { MI.state = 'idle'; MI.cool = MIRAGE_COOL[0] + G.vrng.next() * (MIRAGE_COOL[1] - MIRAGE_COOL[0]); }
    if (MI.wasShown && why === 'gone' && !MI.why) { evMirage.state = 'gone'; evMirage.id = MI.id; G.events.emit('survival:mirage', evMirage); }   // cut short (the beat ended)
    MI.wasShown = false;
    const r = MI.resolve; MI.resolve = null; if (r) r(MI.why || why);
    MI.why = null;
  }
  function stepMirage(dt) {
    if (MI.state === 'idle') return;
    MI.t += dt;
    const p = G.actors.player.pos, m = MI.mesh.position;
    let dx = m.x - p.x, dz = m.z - p.z, dist = Math.hypot(dx, dz) || 1;
    if (dist < MIRAGE_KEEP) {                                                   // ride at it and it slides away over the sand
      const k = MIRAGE_KEEP / dist; m.x = p.x + dx * k; m.z = p.z + dz * k; dx *= k; dz *= k; dist = MIRAGE_KEEP;
      const T = G.world.terrain; if (T) m.y = T.heightAt(m.x, m.z) + 0.05;
      MI.chased += dt;
    }
    MI.mesh.rotation.set(0, Math.atan2(dx, dz) + Math.PI, 0);                   // a low shimmering band, always across the view
    if (MI.state === 'show') {
      MI.level = Math.min(1, MI.level + dt / 1.6);
      if (MI.t > MI.life || MI.chased > 12) fadeMirage('faded');              // chased long enough (or ignored): it thins away
    } else { MI.fade += dt / (MI.why === 'dispelled' ? 0.9 : 1.6); if (MI.fade >= 1) { hideMirage(MI.why); return; } }
    const k = MI.level * (MI.state === 'fading' ? 1 - MI.fade : 1);
    const sh = 0.82 + 0.18 * Math.sin(MI.t * 6.3) * Math.sin(MI.t * 2.1 + 1.3);
    MI.mat.opacity = 0.78 * k * sh;
    MI.mesh.scale.set(1 + 0.06 * Math.sin(MI.t * 3.7), 1 + 0.3 * Math.sin(MI.t * 5.1), 1);
    const U = G.world.sky && G.world.sky.uniforms;                               // a pool of sky: the horizon colour, a little brighter
    if (U && U.uHorizonColor) MI.mat.color.copy(U.uHorizonColor.value).lerp(U.uZenithColor.value, 0.45).multiplyScalar(1.12);
  }
  return S;
}

/** the mirage mesh: a flat soft-edged ellipse (radial alpha texture), made once */
function makeMirage(G) {
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n, r = Math.sqrt(u * u * 0.9 + (v * 1.15) * (v * 1.15) * 0.55);   // v = 0 at the sand
    const band = 0.75 + 0.25 * Math.sin(v * 31);                               // faint horizontal ripples
    const a = Math.max(0, 1 - r) * band; const i = (y * n + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 255; data[i + 3] = Math.round(255 * a * a * (3 - 2 * a));
  }
  const tex = new THREE.DataTexture(data, n, n); tex.needsUpdate = true; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.MeshBasicMaterial({ color: 0xdfe8f0, map: tex, transparent: true, opacity: 0, depthWrite: false, fog: true });
  if (G.shade && G.shade.patch) G.shade.patch(mat);
  const geo = new THREE.PlaneGeometry(30, 2.4); geo.translate(0, 1.2, 0);       // a low band standing on the sand (bottom edge on the ground)
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 50; mesh.visible = false; mesh.name = 'mirage';
  if (G.scene) G.scene.add(mesh);
  return { mesh, mat, state: 'idle', t: 0, life: 30, level: 0, fade: 0, why: null, id: 'mirage', clue: null, resolve: null, cool: 12, scripted: false };
}
