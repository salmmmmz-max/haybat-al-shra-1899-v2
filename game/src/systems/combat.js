/**
 * Combat (p2_combat) — `G.sys.combat`: sword melee against raiders, the matchlock warning shot, the close-quarters QTE.
 * The CONTRACT chapter authors code against (EXCITEMENT §4, brief P2-COMBAT). All numbers live in TIMING below.
 *
 *   const fight = G.sys.combat.start({ id, foes: [foe, …], weapon = 'sword'|'staff'|'brand'|'jambiya', arena: { cx, cz, r },
 *                                       tutorial?: true, onDown?(foe), maxAttackers?: 1 })
 *     foes      raiders from G.actors.raiders.spawn(); more can join later with fight.add(foe)
 *     weapon    what Dhari holds (equipped for the fight: 'brand' = the torch); reach/damage from TIMING.weapons
 *     arena     soft circle both sides keep to (Dhari is eased back inside; foes never leave r + 1.5 m)
 *     tutorial  the first fight of the game: one prompt per move — strike first (no attack until he has struck or 8 s), guard
 *               on the first telegraph (that one is 0.35 s longer), dodge after the first parry (combat.teach → the HUD prompt)
 *     onDown    called when a foe's poise breaks (he falls; he yields ≈ 1.6 s later)
 *     maxAttackers  simultaneous attack tokens (default 1; forced to 1 while help ≥ 1)
 *   await fight.done → { result: 'won'|'defeat'|'ended', downs, knockdowns, parries, blocks, hits, strikes, seconds }
 *     hits = blows that landed on Dhari · strikes = Dhari's blows that landed · downs = foes knocked down · knockdowns = Dhari's falls
 *     'won' when every foe is down / yielded / fled · 'defeat' after TIMING.knockdowns falls (the chapter restarts the beat; the next
 *     start() with the same id gets help + 1: telegraph +0.2 s, foe poise −20 %, one attacker at a time — saved per id with the
 *     journey (save.data.help), shown as the early glint in the الفراسة tint) · 'ended' by fight.end()
 *   fight.add(foe) · fight.end() · fight.state ('fighting'|'won'|'defeat'|'ended') · fight.help · fight.foes · fight.stats (live)
 *   The fight belongs to the scope that started it: a beat end tears it down (fight.done then rejects with BeatAbort).
 *
 *   G.sys.combat.rifle({ target, tolerance = 4°, steady = 1.2 }) → Promise<'hit'|'miss'>
 *     the matchlock in both hands ('aim' held), a narrow view over his right shoulder (TIMING.rifle.shoulder: the reticle sits beside
 *     his head, never on it) eased NEAR the target (the last degrees are the player's); hold the
 *     context button to steady (steady.hold, «اثبُت» — the الثبات verb), release to fire once steady: muzzle flash, smoke, recoil
 *     shake, 'rifle:fire' {hit, x, z}; then the 'reload' clip + 'rifle:reload' — the next rifle() waits until 6 s after the shot.
 *     hit = the view within `tolerance` of the target at the release. Warning shots only: the ball strikes rock / sand there.
 *   G.sys.combat.qte({ at, window = 0.5, tries = 2, label = 'combat.qte.stab', delay = [0.35, 0.8] }) → Promise<boolean>
 *     close quarters (wolves.js grapple): after a short delay a glint shows at `at`; a strike / context press within `window`
 *     wins; a press before the glint spends that try. Real-time timer (a slow-mo of the scene does not slow it).
 *   G.sys.combat.active (the fight | null) · G.sys.combat.player { poise, maxPoise, state, knockdowns, combo, counter }
 *   G.sys.combat.ui  { mode: null|'melee'|'rifle'|'qte', strike: labelKey|null, guard: bool, counter: bool, flick: bool, qte }
 *     (touch.js / combat-hud.js read it) · ownsButton (interact.js yields the context button) · teach (tutorial key | null)
 *   G.sys.combat.helpOf(id) · G.sys.combat.TIMING
 *
 * The fight only runs in mode 'play' with Dhari not scripted (a dialogue, a cinematic or player.setScripted(true) freezes both sides). Dhari in a fight (player.combat hook — player.js
 * just calls hook.update): stick relative to the lock (up = toward the foe,
 * sideways = circle him) at 1.6 m/s, 1.0 guarding, no running. Strike (tap) chains slash → slash2 → thrust; guard (hold) =
 * block (−8 poise, scrape) — pressed within TIMING.parry before the impact = PARRY (clash, sparks, slow-mo 0.25 s at 0.3×, the
 * foe staggers, 0.6 s counter window: one strike does triple poise damage); dodge (flick / Space) = a 0.35 s step, the first
 * 0.2 s invulnerable. Poise «الثبات»: hit −30, block −8, +12/s after 3 s untouched; at 0 he is knocked down for 1.6 s.
 * Foes: one attack token (combat owns it); the holder closes to 1.9 m, winds up (telegraph), strikes (active 0.12 s: connects
 * within 2.4 m and the blade's 80°, not while dodging), recovers 0.7 s (+50 % poise damage). A foe hit while circling may come up
 * guarding (the leader also catches open blows on his blade, TIMING.catch); a blow on his guard is deflected (Dhari's combo breaks) and answered by a RIPOSTE when the token is free (TIMING.riposte:
 * a telegraphed attack 0.25 s later — the parry answers it). Two foes down → the rest wind up 0.2 s slower; three perfect parries in
 * a row → one basic raider may run.
 *
 * Events: combat:start {id} · combat:telegraph {foe, in, kind} · combat:strike {foe, kind} · combat:hit {on: 'player'|foeId,
 *   kind: 'hit'|'block'|'counter'} · combat:parry {foe} · combat:dodge · combat:down {foe} · combat:yield {foe} ·
 *   combat:knockdown · combat:end {id, result} · rifle:fire {hit, x, z} · rifle:reload
 *   extras: combat:swing {combo} (Dhari's blade leaves) · combat:feint {foe} · combat:riposte {foe} · combat:shout {foe} (the leader's charge) ·
 *   combat:flee {foe} · combat:bodyfall {foe} · raider:fire {foe} — (wolf:feint · wolf:grapple · wolf:driven: wolves.js)
 * p4_combat (phase 1 track C): hit-stop in ms of unscaled time (TIMING.hitStop, juice.js C2-01) with the victim's shake; the five
 *   feedback holes closed (C2-02: flash + dust on a landed blow, the committed foe's spine flinch, the counter's heavy reaction,
 *   block / deflect hit-stop, the perfect dodge and the whiff heard and seen); camera trauma (TIMING.trauma → systems/shake.js);
 *   «التنحّي» (C2-05, TIMING.perfect): a dodge the blow would have caught at the dodge's start, inside the i-frames → combat:evade
 *   {foe, perfect} + slow-mo + a 2× counter window; combat:whiff {foe | null, by?: 'player'} (a blow at the air);
 *   difficulty (E4-02 + C2-14): C.difficulty / C.assist (TIMING.assist: help floor, steady.hold eased via a decorator, rifle
 *   tolerance, wolf window / crouch, thirst relief), help saved per fight in save.data.help (helpOf / setHelp), the third defeat
 *   (balanced) → ui.offer at the retry (the fight holds) → C.answerOffer(accept) → combat:offer {accept}.
 */
import * as THREE from 'three';
import { yawOf, wrapPi, clamp, damp, dampAngle, DEG, fwd, right, smoothstep, pointOf } from '../core/math.js';

/** ONE table: chapter authors and the help levels tune from here (seconds, metres, poise points). */
export const TIMING = {
  // ---- foe strikes
  tele: { basic: [0.6, 0.8], feinter: [0.6, 0.8], leader: [0.45, 0.6] },   // wind-up = the telegraph (glint + crescent + grunt)
  hitch: 0.22,            // feinter: a held breath inside the wind-up (the glint dims) — the guard pressed early becomes a block
  active: 0.12,           // a strike's active window
  recover: 0.7,           // after a strike: open (+50 % poise damage)
  double: 0.35,           // slash → slash2, impact to impact
  reach: 2.4, arc: 80,    // a slash connects within 2.4 m and 80° of the blade
  thrustReach: 3.0, thrustArc: 36,   // the leader's thrust: longer, narrow — step sideways
  charge: { crouch: 0.8, speed: 6, from: 6, hit: 1.0 },   // leader: crouch + shout, run at 6 m/s; not dodged = knockdown
  strikeAt: 1.9,          // the attacker closes to this before winding up
  ring: [2.5, 4.0],       // the others circle at this distance
  maxEngaged: 3,          // never more than 3 foes in the fight at once: extra foes hang back at the rim until one is out
  hangBack: 11,           // … at this distance
  gap: [0.9, 1.6],        // between two attacks (token hand-over); + 0.4 per help level
  yieldAfter: 1.7,        // a fallen foe sits up and yields this long after the fall
  catch: { basic: 0, feinter: 0.15, leader: 0.5 },   // a foe circling ready (not winding up, recovering or staggered) catches an open blow
                          // on his blade this often (→ deflect + riposte): the leader is a swordsman — find his openings, parry him
  riposte: { delay: 0.25, chance: { basic: 0.6, feinter: 0.7, leader: 1 } },   // a blow on his guard is answered: after the deflect beat he
                          // takes the token (when free) and attacks — telegraphed as usual (hammering a guard is punished, a parry answers it)
  patterns: {             // weights per style
    basic: { slash: 0.6, double: 0.4 },
    feinter: { slash: 0.35, double: 0.35, hitch: 0.3 },
    leader: { slash: 0.3, double: 0.25, thrust: 0.3, charge: 0.15 },
  },
  // ---- Dhari
  parry: 0.18,            // guard pressed within this before the impact = parry (earlier = block)
  slowmo: [0.3, 0.25],    // parry: scale, seconds
  counter: 0.6,           // counter window after a parry
  stagger: 0.6,           // a parried foe staggers this long
  dodge: { time: 0.35, iframes: 0.2, dist: 1.5, cool: 0.15 },
  move: 1.6, moveGuard: 1.0,
  strike: {               // the combo: clip, start frame, speed (impact ≈ 0.18–0.2 s after the tap), chain window
    steps: [{ clip: 'slash', from: 0.3, hit: 0.53, speed: 1.3 }, { clip: 'slash2', from: 0.56, hit: 0.8, speed: 1.3 }, { clip: 'thrust', from: 0.62, hit: 0.86, speed: 1.2 }],
    active: 0.1, chain: 0.5, after3: 0.45, buffer: 0.3, lunge: 0.35, cone: 70,
  },
  weapons: { sword: { reach: 2.35, dmg: 1 }, staff: { reach: 2.6, dmg: 0.8 }, brand: { reach: 2.1, dmg: 0.7 }, jambiya: { reach: 1.7, dmg: 0.9 } },
  poise: { player: 100, hit: 30, block: 8, regen: 12, regenAfter: 3, down: 1.6, getUp: 0.7, afterUp: 60 },
  foe: { strike: 25, recover: 37, counter: 75, armor: 0.5 },   // armor: a committed attacker (closing in / winding up / striking) takes half
  helpTele: 0.2, helpPoise: 0.2, helpGap: 0.4,
  moraleTele: 0.2,        // two foes down → the rest wind up this much slower
  knockdowns: 3,          // Dhari's falls in one fight → defeat
  hitStop: { hit: 60, counter: 110, taken: 80, block: 35, deflect: 35, parry: 70 },   // p4_combat C2-01: ms of unscaled time (juice.hitStop)
  trauma: { hit: 0.25, counter: 0.45, taken: 0.5, charge: 0.9, parry: 0.35, block: 0.2, deflect: 0.25, down: 0.6, whiff: 0 },   // C2-12 camera trauma
  flash: 0.07,            // C2-02: a landed blow flashes the foe (emissive) this long
  perfect: { slowmo: [0.4, 0.3], counter: 0.5, dmg: 50, every: 2, chargeNear: 1.6 },   // C2-05 «التنحّي»: a dodge the blow would have
                          // caught at the dodge's start (inside the i-frames): slow-mo 0.4× 0.3 s, a 0.5 s counter window at 2× (50), ≤ 1 per 2 s
  assist: {               // p4_combat E4-02 + C2-14: «قصة / متوازن / تحدٍّ» (save.settings.difficulty) — every help system reads this
    story: { help: 2, steady: 0.75, steadyTol: 1.3, rifleTol: 1.6, wolfWindow: 0.25, wolfTele: 0.3, thirst: 0.6 },
    balanced: { help: 0, steady: 1, steadyTol: 1, rifleTol: 1, wolfWindow: 0, wolfTele: 0, thirst: 1 },
    challenge: { help: 0, steady: 1, steadyTol: 1, rifleTol: 1, wolfWindow: 0, wolfTele: 0, thirst: 1 },
  },
  offerAfter: 3,          // E4-02: the third defeat in one fight (balanced) offers «قصة» with the grandfather's line
  rifle: { reload: 6, fov: 34, offset: 7, shoulder: 0.55 },   // reload s · aim FOV · the view is eased this many degrees off the target ·
                          // the aim is taken over his right shoulder: the view follows a point this many metres to his right
};

const sessionHelp = {};                        // fight id → defeats (only when there is no save: harness pages)
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = { x: 0, y: 0, z: 0 }, _r = { x: 0, y: 0, z: 0 };
const LOCK = new THREE.Vector3();
const swallow = p => { if (p && p.catch) p.catch(() => {}); return p; };

export function createCombat(G) {
  const ev = (n, p) => G.events.emit(n, p);
  const juice = () => G.sys.juice;
  const P = { poise: 100, maxPoise: 100, state: 'idle', knockdowns: 0, combo: 0, counter: false };
  const ui = { mode: null, strike: null, guard: false, counter: false, flick: false, qte: null, hold: null, offer: null };
  let fight = null, rifleState = null, qteState = null, rifleReadyT = -99, teach = null, offerFor = null, thirstX = 0;
  // ---- p4_combat E4-02 + C2-14: difficulty (save.settings.difficulty) and the help saved per fight (save.data.help: id → defeats;
  // a new journey starts a fresh save.data, «تحدٍّ» clears it and never adds to it)
  const mode = () => { const d = G.save && G.save.settings && G.save.settings.difficulty; return TIMING.assist[d] ? d : 'balanced'; };
  const assistOf = () => TIMING.assist[mode()];
  const saved = () => { const sd = G.save && G.save.data; if (!sd) return sessionHelp; if (!sd.help || typeof sd.help !== 'object') sd.help = {}; return sd.help; };
  const helpOf = id => (mode() === 'challenge' ? 0 : Math.max(saved()[id] || 0, assistOf().help));
  const helpPoiseK = h => Math.max(0.5, 1 - TIMING.helpPoise * h);
  G.events.on('settings:changed', () => {
    if (mode() === 'challenge' && Object.keys(saved()).length) { const h = saved(); for (const k in h) delete h[k]; if (G.save && G.save.commit) G.save.commit(); }
  });
  // الثبات holds (steady.hold) are eased in «قصة»: shorter, a wider aim (steady.js itself is not touched: the call is decorated here)
  { const S = G.sys.steady; if (S && S.hold && !S.assisted) { const raw = S.hold.bind(S); S.assisted = true;
    S.hold = (o = {}) => { const A = assistOf(); if (A.steady === 1 && A.steadyTol === 1) return raw(o);
      const tol = o.tolerance ? (o.tolerance > 1.6 ? o.tolerance * DEG : o.tolerance) : 35 * DEG;
      return raw({ ...o, seconds: (o.seconds || 3) * A.steady, tolerance: tol * A.steadyTol }); }; } }

  // ---- Dhari's fight state (combat clock ct = Σ juice-scaled dt)
  const D = { st: 'ready', t: 0, combo: 0, step: null, hitDone: false, queued: -99, guardPress: -99, guardHeld: false, counterUntil: -99,
    iframeUntil: -99, dodgeX: 0, dodgeZ: 0, dodgeV: 0, nextDodge: -99, lastHit: -99, vx: 0, vz: 0, downT: 0, slideX: 0, slideZ: 0, slid: 0,
    parryStreak: 0, struckOnce: false, strikes: 0, dodged: false, stopUntil: -99, dodgeAt: -99, fromX: 0, fromZ: 0, nextPerfect: -99, counterDmg: 0 };
  let ct = 0;

  // ------------------------------------------------------------------------------------------------ helpers
  const pl = () => G.actors.player;
  const active = F => !F.out && F.engaged && F.visible;
  function lockFoe() {
    if (!fight) return null;
    for (const a of fight.attackers) if (active(a)) return a;
    let best = null, bd = 1e9; const p = pl().pos;
    for (const F of fight.foes) { if (!active(F)) continue; const d = Math.hypot(F.pos.x - p.x, F.pos.z - p.z); if (d < bd) { bd = d; best = F; } }
    return best;
  }
  function weapon() { return (fight && TIMING.weapons[fight.weapon]) || TIMING.weapons.sword; }
  /** the foe Dhari's blade meets now: the locked one if in reach & cone, else the nearest in the cone */
  function bladeTarget() {
    const p = pl().pos, yaw = pl().yaw, reach = weapon().reach, cone = TIMING.strike.cone * DEG / 2;
    let best = null, bd = 1e9; const L = lockFoe();
    for (const F of fight.foes) {
      if (!active(F)) continue;
      const dx = F.pos.x - p.x, dz = F.pos.z - p.z, d = Math.hypot(dx, dz);
      if (d > reach + 0.35) continue;
      if (Math.abs(wrapPi(yawOf(dx, dz) - yaw)) > cone) continue;
      const score = d - (F === L ? 0.6 : 0);
      if (score < bd) { bd = score; best = F; }
    }
    return best;
  }
  function setTeach(k) { if (teach !== k) { teach = k; ev('combat:teach', { key: k }); } }

  // ------------------------------------------------------------------------------------------------ the fight
  function makeFight(o) {
    const id = o.id || 'fight', help = helpOf(id);
    const f = {
      id, help, weapon: o.weapon || 'sword', arena: o.arena || null, tutorial: !!o.tutorial, onDown: o.onDown || null,
      maxAttackers: help > 0 ? 1 : Math.max(1, o.maxAttackers || 1),
      foes: [], attackers: [], state: 'fighting', result: null, t0: G.time.now, nextAttack: 0, lastAttacker: null,
      stats: { downs: 0, knockdowns: 0, parries: 0, blocks: 0, hits: 0, strikes: 0 },
      firstTele: true, teachT: 0, fled: false, endT: -1, endResult: null, done: null, prevItem: null, cleanup: [],
      add(F) {
        if (!F || f.foes.includes(F)) return;
        f.foes.push(F); F.riposteAt = 0; F.engage(ctx);
      },
      end() { finish('ended', true); },
    };
    const ctx = {
      target: () => pl().pos,
      get arena() { return f.arena; },
      poiseOf: F => Math.round(F.maxPoise * helpPoiseK(f.help)),
      teleAdd: F => TIMING.helpTele * f.help + (f.stats.downs >= 2 ? TIMING.moraleTele : 0) + (f.tutorial && f.firstTele ? 0.35 : 0) + (F.style === 'leader' ? 0 : 0),
      helpLead: () => TIMING.helpTele * f.help,          // E4-02: the help part of a wind-up shows as an early glint in the الفراسة tint
      isAttacker: F => f.attackers.includes(F),
      mayFeint: F => !(f.tutorial && !D.struckOnce) && f.foes.every(o => o === F || o.state !== 'feint'),
      onActive: (F, kind) => foeStrike(F, kind),
      release: F => release(F),
    };
    f.ctx = ctx;
    return f;
  }
  function release(F) {
    const f = fight; if (!f) return;
    const i = f.attackers.indexOf(F); if (i < 0) return;
    f.attackers.splice(i, 1);
    let n = 0; for (const o of f.foes) if (active(o)) n++;
    const press = 1 - 0.2 * Math.min(2, Math.max(0, n - 1));             // more foes press harder: shorter gaps between attacks
    f.nextAttack = ct + (TIMING.gap[0] + G.rng.next() * (TIMING.gap[1] - TIMING.gap[0])) * press + TIMING.helpGap * f.help;
  }
  function pickPattern(F, riposte = false) {
    const w = TIMING.patterns[F.style] || TIMING.patterns.basic;
    let n = 0; for (const o of fight.foes) if (active(o)) n++;
    const ok = k => !(k === 'thrust' && !F.actor.has('thrust')) && !(k === 'charge' && (n > 1 || riposte));   // the charge: only one on one, never as a riposte
    let sum = 0; for (const k in w) if (ok(k)) sum += w[k];
    let r = G.rng.next() * sum;
    for (const k in w) { if (!ok(k)) continue; r -= w[k]; if (r <= 0) return k; }
    return 'slash';
  }
  function director(dt) {
    const f = fight;
    // at most TIMING.maxEngaged foes press the fight; the rest hang back at the rim (in the order they joined) until one is out
    let eng = 0;
    for (const F of f.foes) { if (F.out) continue; const inn = eng < TIMING.maxEngaged; F.hangBack = inn ? 0 : TIMING.hangBack; if (inn) eng++; }
    for (let i = f.attackers.length - 1; i >= 0; i--) { const a = f.attackers[i]; if (a.out || (!a.busy && a.state !== 'approach' && a.state !== 'stagger')) release(a); }
    // the tutorial: nobody attacks until he has struck (or 8 s)
    if (f.tutorial && !D.struckOnce && G.time.now - f.t0 < 8) { setTeach('combat.teach.strike'); return; }
    if (ui.offer) { f.nextAttack = Math.max(f.nextAttack, ct + 1.2); return; }   // E4-02: the grandfather's offer is open
    const canHit = !(D.st === 'down' || D.st === 'getup' || ct < D.stopUntil);
    for (const F of f.foes) if (F.riposteAt && ct >= F.riposteAt) {        // the riposte (TIMING.riposte): only with a free token, no gap
      F.riposteAt = 0;
      if (canHit && active(F) && !F.hangBack && F.state === 'guard' && f.attackers.length < f.maxAttackers && F.attack(pickPattern(F, true))) {
        f.attackers.push(F); f.lastAttacker = F; ev('combat:riposte', { foe: F });
      }
    }
    if (!canHit) return;
    if (f.attackers.length >= f.maxAttackers || ct < f.nextAttack) return;
    // the next attacker: in view first (so the telegraph starts on screen), then the nearest; not the same twice when others can
    const cam = G.actors.cam, cy = cam ? cam.yaw : pl().yaw, p = pl().pos;
    let best = null, bs = -1e9;
    for (const F of f.foes) {
      if (!active(F) || F.hangBack || f.attackers.includes(F) || F.state === 'stagger' || F.state === 'guard' || F.state === 'feint' || F.busy) continue;
      const dx = F.pos.x - p.x, dz = F.pos.z - p.z, d = Math.hypot(dx, dz), view = Math.cos(wrapPi(yawOf(dx, dz) - cy));
      const s = view * 1.4 - d * 0.3 - (F === f.lastAttacker ? 3 : 0) + G.rng.next() * 0.8;   // the camera turns to whoever takes the token
      if (s > bs) { bs = s; best = F; }
    }
    if (!best) return;
    const pat = pickPattern(best);
    if (best.attack(pat)) { f.attackers.push(best); f.lastAttacker = best; }
  }
  /** would this blow (kind) of F reach a point? (the reach / arc test of a strike) */
  function reaches(F, kind, x, z) {
    const dx = x - F.pos.x, dz = z - F.pos.z, d = Math.hypot(dx, dz);
    const reach = kind === 'thrust' ? TIMING.thrustReach : TIMING.reach, half = (kind === 'thrust' ? TIMING.thrustArc : TIMING.arc) * DEG / 2;
    return d <= reach && Math.abs(wrapPi(yawOf(dx, dz) - F.yaw)) <= half;
  }
  /** C2-05 «التنحّي»: the blow would have caught Dhari where his dodge began, inside the i-frames (a back dodge earns it too) */
  function evade(F, perfect) {
    D.dodged = true;
    const ok = perfect && ct >= D.nextPerfect, J = juice();
    if (ok) {
      const Pf = TIMING.perfect;
      D.nextPerfect = ct + Pf.every; D.counterUntil = ct + Pf.counter; D.counterDmg = Pf.dmg;
      J.slowmo(Pf.slowmo[0], Pf.slowmo[1]); J.haptic([8, 20, 8]);
      const p = pl().pos; J.dust({ x: p.x, z: p.z }, 0.6);
      if (fight) fight.stats.perfect = (fight.stats.perfect || 0) + 1;
    }
    ev('combat:evade', { foe: F, perfect: ok });
  }
  /** a foe's blade in its active window → resolve against Dhari (once per strike) */
  function foeStrike(F, kind) {
    const f = fight; if (!f || f.state !== 'fighting') return;
    const sid = F.state === 'strike' ? (F.struck * 1000 + Math.round(F.impactAt * 100)) : -1;
    if (F._resolved === sid) return;
    const p = pl().pos, dx = p.x - F.pos.x, dz = p.z - F.pos.z, d = Math.hypot(dx, dz);
    const last = kind === 'charge' || F.tAct >= TIMING.active - 1e-6;
    if (D.st === 'down' || D.st === 'getup') { if (last) F._resolved = sid; return; }
    if (kind === 'pass') {                                                 // the charge ran past without touching him (raiders.js)
      if (ct - D.dodgeAt < TIMING.dodge.time + 0.2 && Math.hypot(F.pos.x - D.fromX, F.pos.z - D.fromZ) < TIMING.perfect.chargeNear + TIMING.charge.hit) evade(F, true);
      else ev('combat:whiff', { foe: F });
      return;
    }
    // C2-05: while the i-frames last, a blow aimed where the dodge began is evaded — even if the dodge already carried him out of reach
    if (ct < D.iframeUntil) {
      const atStart = kind === 'charge' || reaches(F, kind, D.fromX, D.fromZ);
      if (atStart || reaches(F, kind, p.x, p.z)) { F._resolved = sid; evade(F, atStart); return; }
    }
    if (kind !== 'charge' && !reaches(F, kind, p.x, p.z)) { if (last) { F._resolved = sid; ev('combat:whiff', { foe: F }); } return; }
    F._resolved = sid;
    const J = juice(), H = TIMING.hitStop, Tr = TIMING.trauma;
    if (kind === 'charge') { takeHit(F, TIMING.poise.player, true); return; }
    if (D.st === 'guard' || D.st === 'parry') {
      if (ct - D.guardPress <= TIMING.parry + 1e-3) {                       // PARRY
        f.stats.parries++; D.parryStreak++;
        F.tip(_v); J.sparks(_v, null, 18); J.hitStop(H.parry, F); J.slowmo(TIMING.slowmo[0], TIMING.slowmo[1]); J.shake(Tr.parry); J.haptic([12, 30, 12]);
        F.stagger(TIMING.stagger); release(F);
        D.counterUntil = ct + TIMING.counter; D.counterDmg = TIMING.foe.counter; D.st = 'parry'; D.t = 0;
        pl().actor.play('parry', { fade: 0.04, loop: false, from: 0 });
        ev('combat:parry', { foe: F });
        if (f.tutorial && teach === 'combat.teach.guard') { setTeach('combat.teach.dodge'); f.teachT = 5; }
        else if (f.tutorial && f.stats.parries === 1 && !teach) { setTeach('combat.teach.dodge'); f.teachT = 5; }
        // morale: three perfect parries in a row → one basic raider may run
        if (D.parryStreak >= 3 && !f.fled) {
          const r = f.foes.find(o => active(o) && o.style === 'basic' && o !== F && !f.attackers.includes(o));
          if (r && G.rng.next() < 0.6) { f.fled = true; release(r); swallow(r.flee(pl().pos, 30)); }
        }
        return;
      }
      // BLOCK
      f.stats.blocks++; D.parryStreak = 0;
      hurt(TIMING.poise.block);
      F.tip(_v); J.sparks(_v, null, 7); J.hitStop(H.block); J.shake(Tr.block); J.haptic(14);
      pl().push(-dx / (d || 1) * 1.2, -dz / (d || 1) * 1.2);
      ev('combat:hit', { on: 'player', kind: 'block', foe: F });
      if (f.tutorial && teach === 'combat.teach.guard') setTeach(null);
      if (P.poise <= 0) knockdown(F);
      return;
    }
    takeHit(F, TIMING.poise.hit, false);
  }
  function hurt(n) { P.poise = Math.max(0, P.poise - n); D.lastHit = ct; }
  function takeHit(F, dmg, isCharge) {
    const f = fight, J = juice(), p = pl().pos, dx = p.x - F.pos.x, dz = p.z - F.pos.z, d = Math.hypot(dx, dz) || 1;
    f.stats.hits++; D.parryStreak = 0;
    hurt(dmg);
    J.hitStop(TIMING.hitStop.taken); J.shake(isCharge ? TIMING.trauma.charge : TIMING.trauma.taken); J.haptic(isCharge ? 70 : 40);
    ev('combat:hit', { on: 'player', kind: 'hit', foe: F });
    if (P.poise <= 0 || isCharge) { P.poise = 0; knockdown(F); return; }
    D.st = 'hit'; D.t = 0; D.step = null;
    pl().actor.play('hit', { fade: 0.06, loop: false, from: 0.05, speed: 1.5 });
    pl().push(dx / d * 2.2, dz / d * 2.2);
  }
  function knockdown(F) {
    const f = fight, a = pl().actor, p = pl().pos;
    f.stats.knockdowns++; P.knockdowns = f.stats.knockdowns;
    D.st = 'down'; D.t = 0; D.downT = 0; D.step = null; D.slid = 0;
    let dx = F ? p.x - F.pos.x : -Math.sin(pl().yaw), dz = F ? p.z - F.pos.z : -Math.cos(pl().yaw); const l = Math.hypot(dx, dz) || 1; D.slideX = dx / l; D.slideZ = dz / l;
    a.overlay(null); a.play('down', { fade: 0.08 });
    juice().dust({ x: p.x, z: p.z }, 0.8); juice().shake(TIMING.trauma.down);
    for (const o of f.foes) if (f.attackers.includes(o) && o.state !== 'strike') { o.stagger(0.2); }
    f.attackers.length = 0; f.nextAttack = ct + TIMING.poise.down + TIMING.poise.getUp + 1.0;
    ev('combat:knockdown', { knockdowns: f.stats.knockdowns });
    if (f.stats.knockdowns >= TIMING.knockdowns) { f.endT = G.time.now + 1.4; f.endResult = 'defeat'; }
  }
  function foeDown(F) {
    const f = fight, p = pl().pos;
    f.stats.downs++; release(F);
    F.knockDown(F.pos.x - p.x, F.pos.z - p.z);
    ev('combat:down', { foe: F });
    if (f.onDown) { try { f.onDown(F); } catch (e) { console.error('[combat] onDown', e); } }
    if (f.foes.every(o => o.out)) { f.endT = G.time.now + 1.2; f.endResult = 'won'; }
  }

  // ------------------------------------------------------------------------------------------------ Dhari's blows
  function startStrike(k) {
    const S = TIMING.strike.steps[k - 1], a = pl().actor;
    D.st = 'strike'; D.t = 0; D.combo = k; D.step = S; D.hitDone = false; D.queued = -99; D.tStart = ct; P.combo = k;
    a.overlay(null);
    a.play(S.clip, { fade: 0.06, loop: false, from: S.from, speed: S.speed });
    D.impact = (S.hit - S.from) / S.speed;
    D.struckOnce = true; D.strikes++;
    if (fight.tutorial && teach === 'combat.teach.strike' && D.strikes >= 1) setTeach(null);
    ev('combat:swing', { combo: k });
  }
  function playerBlow() {
    const f = fight, F = bladeTarget(), J = juice();
    if (!F) {                                                              // C2-02(e): a blow at the air — a dull whoosh and a little sand
      const p = pl().pos, y = pl().yaw; J.dust({ x: p.x + Math.sin(y) * 1.4, z: p.z + Math.cos(y) * 1.4 }, 0.15);
      ev('combat:whiff', { foe: null, by: 'player' });
      return;
    }
    const counter = ct < D.counterUntil, rec = F.state === 'recover';
    const committed = F.state === 'windup' || F.state === 'strike' || F.state === 'chain' || (F.state === 'approach' && F.pattern);
    const open = counter || rec || committed || F.state === 'stagger', cc = TIMING.catch[F.style] || 0;
    if (F.state === 'guard' || (!open && cc > 0 && G.rng.next() < cc && F.guard(0.5))) {   // deflected: the combo breaks
      F.deflect(); F.tip(_v); J.sparks(_v, null, 10); J.hitStop(TIMING.hitStop.deflect); J.shake(TIMING.trauma.deflect); J.haptic(12);
      ev('combat:hit', { on: F.id, kind: 'block', foe: F });
      if (!F.riposteAt && G.rng.next() < (TIMING.riposte.chance[F.style] ?? 0.6)) F.riposteAt = ct + TIMING.riposte.delay;
      D.st = 'recoil'; D.t = 0; D.step = null; D.combo = 0; P.combo = 0;
      pl().actor.play('hit', { fade: 0.08, loop: false, from: 0.1, speed: 1.6 });
      return;
    }
    const base = counter ? (D.counterDmg || TIMING.foe.counter) : rec ? TIMING.foe.recover : TIMING.foe.strike, dmg = Math.round(base * weapon().dmg * (committed && !counter ? TIMING.foe.armor : 1));
    f.stats.strikes++;
    const r = F.hurt(dmg);
    J.hitStop(counter ? TIMING.hitStop.counter : TIMING.hitStop.hit, F); J.shake(counter ? TIMING.trauma.counter : TIMING.trauma.hit); J.haptic(counter ? 30 : 15);
    // C2-02: every landed blow reads on the victim — an emissive flash (material cloned at spawn) and a puff of dust / cloth at his chest
    const p = pl().pos, bx = F.pos.x - p.x, bz = F.pos.z - p.z;
    if (F.flash) F.flash(TIMING.flash);
    J.dust({ x: F.pos.x - bx * 0.15, y: F.pos.y + 1.15, z: F.pos.z - bz * 0.15 }, 0.25);
    if (counter) { D.counterUntil = -99; F.tip(_v); J.sparks(_v, null, 8); if (r !== 'down' && F.heavy) F.heavy(bx, bz); }   // (c) a heavy reaction
    else if (r === 'armor' && F.flinch) F.flinch(bx, bz);                // (b) the committed foe: an additive spine flinch away from the blow
    ev('combat:hit', { on: F.id, kind: counter ? 'counter' : 'hit', foe: F });
    if (r === 'down') foeDown(F);
    else if (!counter && r === 'flinch') {
      // he may raise his guard against the next blow — likelier after two in a row (a guarded blow costs Dhari his combo)
      const p = F.streak >= 2 ? (F.style === 'leader' ? 0.8 : 0.6) : (F.style === 'leader' ? 0.4 : 0.25);
      if (G.rng.next() < p) { F.pendingGuard = 0.18; F.streak = 0; }
    }
  }

  // ------------------------------------------------------------------------------------------------ the hook (player.update)
  const hook = {
    update(dt) {
      const a = pl().actor;
      if (!fight) return false;
      const cdt = G.state.mode !== 'play' ? 0 : juice() ? juice().dt(dt) : dt;   // a dialogue / cinematic freezes the fight
      ct += cdt;
      stepPlayer(dt, cdt);
      a.update(cdt);
      return true;
    },
  };

  function stepPlayer(dt, cdt) {
    const f = fight, I = G.input, Pl = pl(), a = Pl.actor, p = Pl.pos;
    const play = G.state.mode === 'play';
    const L = lockFoe();
    const lockYaw = L ? yawOf(L.pos.x - p.x, L.pos.z - p.z) : Pl.yaw;
    // inputs (presses are buffered through a hit-stop)
    const strikeP = play && I.pressed('strike'), guardH = play && I.held('guard'), guardP = play && I.pressed('guard'), dodgeP = play && I.pressed('dodge');
    if (strikeP) D.queued = ct;
    if (guardP) D.guardPress = ct;
    if (dodgeP) D.dodgeReq = ct;
    D.t += cdt;
    if (f.endResult === 'won' && D.st !== 'down' && D.st !== 'getup') {   // the last foe is falling: stand easy
      Pl.drive(0, 0, dampAngle(Pl.yaw, lockYaw, 4, cdt), cdt); if (D.st !== 'idle') { a.overlay(null); a.play('stance', { fade: 0.4 }); D.st = 'idle'; }
      return;
    }
    // poise regen
    if (ct - D.lastHit >= TIMING.poise.regenAfter && P.poise < P.maxPoise && D.st !== 'down') P.poise = Math.min(P.maxPoise, P.poise + TIMING.poise.regen * cdt);
    const canAct = D.st === 'ready' || D.st === 'guard';
    let vx = 0, vz = 0, faceYaw = lockYaw, faceRate = 12;
    // dodge (from ready / guard / a strike's follow-through / recoil)
    const followThrough = D.st === 'strike' && D.hitDone && D.t > D.impact + 0.08;
    if (D.dodgeReq > ct - 0.25 && ct >= D.nextDodge && (canAct || followThrough || D.st === 'recoil' || D.st === 'parry')) {
      D.dodgeReq = -99;
      const cam = G.actors.cam, cy = cam ? cam.yaw : Pl.yaw, dd = I.dodgeDir;
      fwd(cy, _f); right(cy, _r);
      let wx = _f.x * dd.y + _r.x * dd.x, wz = _f.z * dd.y + _r.z * dd.x; const wl = Math.hypot(wx, wz) || 1; wx /= wl; wz /= wl;
      D.st = 'dodge'; D.t = 0; D.dodgeX = wx; D.dodgeZ = wz; D.iframeUntil = ct + TIMING.dodge.iframes; D.step = null;
      D.dodgeAt = ct; D.fromX = p.x; D.fromZ = p.z;                       // C2-05: where the dodge began (the «التنحّي» test)
      a.overlay(null); a.play('dodge', { fade: 0.05, loop: false, from: 0.12, speed: 2.4 });
      juice().dust({ x: p.x, z: p.z }, 0.45);
      ev('combat:dodge', { x: wx, z: wz });
      if (f.tutorial && teach === 'combat.teach.dodge') setTeach(null);
    }
    switch (D.st) {
      case 'ready': case 'guard': {
        const guarding = guardH;
        if (guarding && D.st !== 'guard') { D.st = 'guard'; D.t = 0; }
        else if (!guarding && D.st === 'guard') { D.st = 'ready'; D.t = 0; }
        if (D.queued > ct - TIMING.strike.buffer) { startStrike(1); break; }   // (a strike from the guard drops it)
        // move relative to the lock: up = toward him, sideways = circle him
        const mx = play ? I.move.x : 0, my = play ? I.move.y : 0, mag = Math.min(1, Math.hypot(mx, my));
        const sp = (D.st === 'guard' ? TIMING.moveGuard : TIMING.move) * smoothstep(0.08, 0.5, mag);
        if (sp > 0.01) {
          fwd(lockYaw, _f); right(lockYaw, _r);
          vx = (_f.x * my + _r.x * mx) / (mag || 1) * sp; vz = (_f.z * my + _r.z * mx) / (mag || 1) * sp;
        }
        D.vx = damp(D.vx, vx, 10, cdt); D.vz = damp(D.vz, vz, 10, cdt);
        const v = Math.hypot(D.vx, D.vz);
        if (L && Math.hypot(L.pos.x - p.x, L.pos.z - p.z) < 1.1 && (D.vx * (L.pos.x - p.x) + D.vz * (L.pos.z - p.z)) > 0) { D.vx *= 0.2; D.vz *= 0.2; }   // never into him
        // facing: the foe; up to 60° toward a sideways walk; a retreat walks the cycle backwards
        let back = false;
        if (v > 0.15) {
          const rel = wrapPi(yawOf(D.vx, D.vz) - lockYaw);
          if (Math.abs(rel) > 1.95) { back = true; faceYaw = lockYaw + clamp(wrapPi(rel - Math.PI), -0.6, 0.6); }
          else faceYaw = lockYaw + clamp(rel, -1.05, 1.05);
        }
        const up = D.st === 'guard' ? 'parry' : 'stance';
        if (v > 0.15) { a.locomotion(back ? -v : v); if (a.overlayClip !== up) a.overlay(up, { fade: 0.2 }); }
        else if (a.clip !== up || a.overlayClip) { a.overlay(null, { fade: 0.15 }); a.play(up, { fade: D.st === 'guard' ? 0.08 : 0.2 }); }
        vx = D.vx; vz = D.vz;
        break;
      }
      case 'strike': {
        const S = D.step; faceRate = D.t < D.impact ? 22 : 4;
        // a short lunge into reach while the blade comes round
        if (L && D.t < D.impact) { const ld = Math.hypot(L.pos.x - p.x, L.pos.z - p.z); if (ld > 1.45) { const k = TIMING.strike.lunge / D.impact; vx = Math.sin(lockYaw) * k; vz = Math.cos(lockYaw) * k; } }
        if (!D.hitDone && D.t >= D.impact) { D.hitDone = true; playerBlow(); if (D.st !== 'strike') break; }
        const chainAt = D.impact + 0.15, endAt = D.impact + (D.combo === 3 ? TIMING.strike.after3 : TIMING.strike.chain);
        if (D.hitDone && D.combo < 3 && D.queued > D.tStart && D.t >= chainAt) { startStrike(D.combo + 1); break; }
        if (D.hitDone && guardH && D.t > D.impact + 0.08) { D.st = 'guard'; D.t = 0; a.play('parry', { fade: 0.08 }); break; }
        if (D.t >= endAt) { D.st = 'ready'; D.t = 0; D.combo = 0; P.combo = 0; a.play('stance', { fade: 0.25 }); }
        void S;
        break;
      }
      case 'parry': {                                                   // the counter can be tapped at once (buffered through the slow-mo)
        faceRate = 10;
        if (D.queued > ct - TIMING.strike.buffer && D.t > 0.06) { startStrike(1); break; }
        if (D.t >= 0.28) { D.st = guardH ? 'guard' : 'ready'; D.t = 0; if (!guardH) a.play('stance', { fade: 0.2 }); }
        break;
      }
      case 'recoil': { faceRate = 4; if (D.t >= 0.38) { D.st = 'ready'; D.t = 0; a.play('stance', { fade: 0.2 }); } break; }
      case 'hit': { faceRate = 3; if (D.t >= 0.45) { D.st = 'ready'; D.t = 0; a.play('stance', { fade: 0.2 }); } break; }
      case 'dodge': {
        faceRate = 8;
        const T = TIMING.dodge.time, v0 = 2 * TIMING.dodge.dist / T, k = Math.max(0, 1 - D.t / T);
        vx = D.dodgeX * v0 * k; vz = D.dodgeZ * v0 * k;
        if (D.t >= T) { D.st = guardH ? 'guard' : 'ready'; D.t = 0; D.nextDodge = ct + TIMING.dodge.cool; a.play(guardH ? 'parry' : 'stance', { fade: 0.18 }); }
        break;
      }
      case 'down': {
        faceRate = 0; D.downT += cdt;
        const k = smoothstep(0.1, 0.8, D.downT), d = k * 0.85 - D.slid; D.slid += d;
        vx = cdt > 0 ? D.slideX * d / cdt : 0; vz = cdt > 0 ? D.slideZ * d / cdt : 0;
        if (D.downT > 0.8 && D.downT - cdt <= 0.8) { juice().dust({ x: p.x, z: p.z }, 0.9); ev('combat:bodyfall', { x: p.x, z: p.z }); }
        if (f.endResult === 'defeat') break;                                 // he stays down: the chapter restarts the beat
        if (D.downT >= TIMING.poise.down) { D.st = 'getup'; D.t = 0; a.play('kneel', { fade: 0.35 }); }
        break;
      }
      case 'getup': {
        faceRate = 3;
        if (D.t >= TIMING.poise.getUp * 0.5 && D.t - cdt < TIMING.poise.getUp * 0.5) a.play('stance', { fade: 0.35 });
        if (D.t >= TIMING.poise.getUp) { D.st = 'ready'; D.t = 0; P.poise = Math.max(P.poise, TIMING.poise.afterUp); D.lastHit = ct; D.stopUntil = ct + 1.0; }
        break;
      }
      case 'idle': default: D.st = 'ready'; break;
    }
    P.state = D.st; P.counter = ct < D.counterUntil;
    // tutorial: guard on the first telegraph is set from the event; dodge prompt times out
    if (f.tutorial && (teach === 'combat.teach.dodge' || teach === 'combat.teach.guard') && f.teachT > 0) { f.teachT -= dt; if (f.teachT <= 0) setTeach(null); }
    // keep inside the arena (soft)
    const A = f.arena;
    if (A) { const ex = p.x - A.cx, ez = p.z - A.cz, ed = Math.hypot(ex, ez); if (ed > A.r) { const k = Math.min(1, (ed - A.r) * 2); vx -= ex / ed * k * 2.5; vz -= ez / ed * k * 2.5; } }
    const yaw = faceRate > 0 ? dampAngle(Pl.yaw, faceYaw, faceRate, cdt) : Pl.yaw;
    Pl.drive(vx, vz, yaw, cdt);
  }

  // ------------------------------------------------------------------------------------------------ start / finish
  function equipFor(w) { const pl0 = pl(), want = w === 'brand' ? 'torch' : w; if (pl0.item !== want) pl0.equip(want, { lit: true }); }
  function start(o = {}) {
    if (fight) finish('ended', true);
    const f = fight = makeFight(o);
    P.maxPoise = TIMING.poise.player; P.poise = P.maxPoise; P.knockdowns = 0; P.combo = 0; P.state = 'ready';
    Object.assign(D, { st: 'ready', t: 0, combo: 0, step: null, queued: -99, guardPress: -99, counterUntil: -99, iframeUntil: -99, nextDodge: -99,
      lastHit: -99, vx: 0, vz: 0, parryStreak: 0, struckOnce: false, strikes: 0, stopUntil: -99, dodgeReq: -99, tStart: 0, dodgeAt: -99, nextPerfect: -99, counterDmg: 0 });
    ct = 0;
    const Pl = pl(); f.prevItem = Pl.item;
    equipFor(f.weapon);
    Pl.setScripted(false);
    Pl.combat = hook;
    Pl.actor.overlay(null); Pl.actor.play('stance', { fade: 0.3 });
    for (const F of o.foes || []) f.add(F);
    f.nextAttack = 1.2;
    // the world around a fight: the eye is not a combat verb; the context button belongs to the fight; the camera frames the foe
    f.prevFirasa = G.sys.firasa.allowed !== false; G.sys.firasa.setAllowed(false); G.sys.interact.suspend('combat');
    const cam = G.actors.cam; const L = lockFoe();
    if (L) { LOCK.set(L.pos.x, L.pos.y + 1.15, L.pos.z); } else LOCK.set(Pl.pos.x + Math.sin(Pl.yaw) * 3, Pl.pos.y + 1.15, Pl.pos.z + Math.cos(Pl.yaw) * 3);
    if (cam && cam.softLock) cam.softLock(() => LOCK, { shoulder: 0.35 });
    ui.mode = 'melee'; ui.strike = 'combat.btn.strike'; ui.guard = true; ui.flick = true;
    teach = null; if (f.tutorial) setTeach('combat.teach.strike');
    // E4-02: the third defeat in this fight (balanced, once a journey) — the retry opens with the grandfather's offer of «قصة»;
    // nobody attacks until it is answered (combat-hud.js shows it; tests with fastText never see it)
    ui.offer = null;
    if (offerFor === f.id) {                                              // consumed either way (tests with fastText skip it)
      offerFor = null; const sd = G.save && G.save.data;
      if (!G.state.fastText && mode() === 'balanced' && (saved()[f.id] || 0) >= TIMING.offerAfter && sd && !sd.storyOffered) ui.offer = { line: 'p4.offer.line', who: 'mani' };
    }
    const sc = G.scope;
    f.done = sc.task(() => (f.result ? f.result : undefined));
    sc.onEnd(() => { if (fight === f) finish('ended', true); });
    ev('combat:start', { id: f.id, help: f.help, weapon: f.weapon });
    return f;
  }
  function finish(result, now) {
    const f = fight; if (!f) return;
    f.state = result === 'won' ? 'won' : result === 'defeat' ? 'defeat' : 'ended';
    if (result === 'defeat' && mode() !== 'challenge') {                 // E4-02: the help is saved per fight (save.data.help)
      const h = saved(); h[f.id] = (h[f.id] || 0) + 1;
      const sd = G.save && G.save.data;
      if (mode() === 'balanced' && h[f.id] >= TIMING.offerAfter && sd && !sd.storyOffered) offerFor = f.id;
      if (G.save && G.save.commit) G.save.commit();
    }
    const Pl = pl();
    const out = { result, ...f.stats, seconds: +(G.time.now - f.t0).toFixed(2) };
    for (const F of f.foes) if (!F.out) F.disengage(); else F.engaged = null;
    f.attackers.length = 0;
    fight = null;
    if (Pl.combat === hook) Pl.combat = null;
    if (Pl.actor) {
      Pl.actor.overlay(null);
      if (result === 'defeat' && !now) { Pl.setScripted(true); Pl.pose('down', { fade: 0.05 }); }   // he stays down until the chapter restarts the beat
      else Pl.actor.play('idle', { fade: 0.5 });
    }
    const cam = G.actors.cam; if (cam && cam.softLock) cam.softLock(null);
    G.sys.firasa.setAllowed(f.prevFirasa !== false); G.sys.interact.resume('combat');
    ui.mode = null; ui.strike = null; ui.guard = false; ui.flick = false; ui.counter = false; ui.offer = null;
    setTeach(null); if (juice()) juice().reset();
    P.state = 'idle';
    ev('combat:end', { id: f.id, result, weapon: f.weapon });
    f.result = out;
  }

  // ------------------------------------------------------------------------------------------------ the matchlock
  const rifleHook = {
    update(dt) {
      const R = rifleState, Pl = pl(), a = Pl.actor; if (!R) return false;
      const cam = G.actors.cam;
      R.t += dt;
      // sway while not steady (decays with the الثبات ring)
      const st = G.sys.steady, prog = st && st.activeRequest ? st.progress : (R.steady ? 1 : 0);
      if (!R.fired && cam) { const amp = 0.0045 * (1 - prog); cam.yaw += Math.sin(R.t * 1.9) * amp * dt * 8; cam.pitch += Math.sin(R.t * 2.7 + 1) * amp * dt * 5; }
      Pl.drive(0, 0, R.fired ? Pl.yaw : dampAngle(Pl.yaw, cam ? cam.yaw : Pl.yaw, 10, dt), dt);
      atShoulder(Pl, cam);
      a.update(dt);
      fitRifle(Pl);
      return true;
    },
  };
  function fitRifle(Pl) {
    const obj = Pl.itemObject, a = Pl.actor; if (!obj || Pl.item !== 'rifle' || !rifleState || rifleState.lowered) return;
    const grip = a.socket('gripR'), lh = a.socket('handL');
    grip.updateWorldMatrix(true, false); grip.getWorldPosition(_v); lh.getWorldPosition(_w);
    _w.sub(_v); if (_w.lengthSq() < 1e-6) return; _w.normalize();
    const up = _f; up.x = -_w.x * _w.y; up.y = 1 - _w.y * _w.y; up.z = -_w.z * _w.y; const ul = Math.hypot(up.x, up.y, up.z) || 1;
    RZ.set(up.x / ul, up.y / ul, up.z / ul); RX.crossVectors(_w, RZ);
    RM.makeBasis(RX, _w, RZ); RQ.setFromRotationMatrix(RM);
    grip.getWorldQuaternion(RQI).invert(); RQ.premultiply(RQI);
    if (rifleState.kick > 0) { rifleState.kick = Math.max(0, rifleState.kick - G.time.dt * 6); RQK.setFromAxisAngle(RXA, -0.35 * rifleState.kick); RQ.multiply(RQK); }
    obj.quaternion.copy(RQ); _v.set(0, -0.40, 0).applyQuaternion(RQ); obj.position.copy(_v);
  }
  const RZ = new THREE.Vector3(), RX = new THREE.Vector3(), RM = new THREE.Matrix4(), RQ = new THREE.Quaternion(), RQI = new THREE.Quaternion(), RQK = new THREE.Quaternion(), RXA = new THREE.Vector3(1, 0, 0);
  // over his right shoulder: the follow camera centres its target, so while aiming it follows a point TIMING.rifle.shoulder m to his
  // right — the reticle (the screen centre) sits beside his head and the target is seen, never hidden behind him
  const SHOULDER = { pos: new THREE.Vector3() }, _sr = { x: 0, y: 0, z: 0 };
  function atShoulder(Pl, cam) { right(cam ? cam.yaw : Pl.yaw, _sr); const k = TIMING.rifle.shoulder; SHOULDER.pos.set(Pl.pos.x + _sr.x * k, Pl.pos.y, Pl.pos.z + _sr.z * k); }
  async function rifle({ target, tolerance = 4, steady = 1.2 } = {}) {
    const sc = G.scope, Pl = pl(), cam = G.actors.cam;
    await sc.until(() => !rifleState && G.time.now >= rifleReadyT);        // the reload: no second shot before 6 s
    const tol = (tolerance > 1.6 ? tolerance * DEG : tolerance) * assistOf().rifleTol;   // C2-14: «قصة» widens the aim
    const prevItem = Pl.item;
    const R = rifleState = { t: 0, fired: false, steady: false, kick: 0, lowered: false, target };
    Pl.equip('rifle', { hand: true }); Pl.setScripted(false);
    Pl.combat = rifleHook;
    Pl.actor.overlay(null); Pl.actor.play('aim', { fade: 0.25, loop: false });
    ui.mode = 'rifle'; ui.hold = 'combat.rifle.steady';
    const restore = () => {
      if (rifleState === R) rifleState = null;
      if (Pl.combat === rifleHook) Pl.combat = null;
      if (cam) { if (cam.setFov) cam.setFov(null, 0.5); if (cam.setDistance) cam.setDistance(null); if (cam.follow) cam.follow(); }
      if (ui.mode === 'rifle') { ui.mode = null; ui.hold = null; }
    };
    sc.onEnd(restore);
    try {
      // ease the view NEAR the target (TIMING.rifle.offset° to one side): the last degrees are the player's aim
      if (cam) {
        if (cam.setFov) cam.setFov(TIMING.rifle.fov, 0.5); if (cam.setDistance) cam.setDistance(2.3);
        if (cam.follow) { atShoulder(Pl, cam); cam.follow(SHOULDER); }
        const tp = pointOf(target), px = tp.x, py = tp.y, pz = tp.z, dx = px - Pl.pos.x, dz = pz - Pl.pos.z, side = G.rng.next() < 0.5 ? -1 : 1;
        const off = TIMING.rifle.offset * DEG * side, yy = yawOf(dx, dz) + off, dist = Math.hypot(dx, dz);
        if (cam.frame) swallow(cam.frame({ x: Pl.pos.x + Math.sin(yy) * dist, y: py, z: Pl.pos.z + Math.cos(yy) * dist }, { duration: 0.6 }));
      }
      ev('rifle:aim', { target });
      const ok = await G.sys.steady.hold({ target: null, seconds: steady, labelKey: 'combat.rifle.steady' });
      if (!ok) return 'miss';
      R.steady = true; ui.hold = 'combat.rifle.fire';
      await sc.until(() => !G.sys.interact.held || G.state.fastText);
      // fire
      const err = cam ? cam.aimError(target) : 0, hit = err <= tol;
      R.fired = true; R.kick = 1;
      const obj = Pl.itemObject; if (obj) { obj.updateWorldMatrix(true, false); _v.set(0, 1.5, 0).applyMatrix4(obj.matrixWorld); juice().flash(_v); juice().smoke(_v); }
      juice().shake(0.7); juice().haptic(50);
      // where the ball strikes: the target (hit) or the sand along the line of sight
      let ix, iz;
      if (hit) { const tp = pointOf(target); ix = tp.x; iz = tp.z; juice().dust({ x: ix, y: tp.y, z: iz }, 0.9); _w.set(tp.x, tp.y, tp.z); juice().sparks(_w, null, 8); }
      else { G.camera.getWorldDirection(_w); const T = G.world.terrain; let s = 4; for (; s < 160; s += 2) { const x = G.camera.position.x + _w.x * s, y = G.camera.position.y + _w.y * s, z = G.camera.position.z + _w.z * s; if (y < T.heightAt(x, z)) break; } ix = G.camera.position.x + _w.x * s; iz = G.camera.position.z + _w.z * s; juice().dust({ x: ix, z: iz }, 0.8); }
      rifleReadyT = G.time.now + TIMING.rifle.reload;
      ev('rifle:fire', { hit, x: ix, z: iz, err: +(err / DEG).toFixed(2) });
      ui.hold = null;
      // the reload: lower the gun, ramrod (the clip), then back to what he held
      await (G.state.fastText ? sc.sleep(0.05) : sc.sleep(0.45));
      R.lowered = true;
      Pl.actor.play('reload', { fade: 0.3, loop: false });
      ev('rifle:reload', {});
      swallow((async () => {
        try { await sc.sleep(G.state.fastText ? 0.05 : 3.2); }
        finally { if (rifleState === R) { restore(); Pl.actor.play('idle', { fade: 0.5 }); Pl.equip(prevItem === 'rifle' ? 'rifle' : prevItem); } }
      })());
      if (cam) { if (cam.setFov) cam.setFov(null, 0.6); if (cam.setDistance) cam.setDistance(null); if (cam.follow) cam.follow(); }
      ui.mode = null;
      return hit ? 'hit' : 'miss';
    } finally {
      if (!R.fired) restore();
    }
  }

  // ------------------------------------------------------------------------------------------------ close quarters QTE
  function qte({ at = null, window = 0.5, tries = 2, label = 'combat.qte.stab', delay = [0.35, 0.8] } = {}) {
    const Q = qteState = { at, window, tries, left: tries, label, phase: 'wait', t: 0, wait: delay[0] + G.rng.next() * (delay[1] - delay[0]), ok: false, result: null, fails: 0 };
    const prevMode = ui.mode;
    ui.qte = Q; ui.mode = ui.mode || 'qte'; ui.strike = label;
    const done = G.scope.task(dt => {
      if (Q.result !== null) return Q.result;
      const pressed = G.state.mode === 'play' && (G.input.pressed('strike') || G.sys.interact.pressed);
      Q.t += dt;
      if (Q.phase === 'wait') {
        if (pressed) { Q.fails++; Q.left--; ev('combat:qte', { ok: false, early: true }); Q.t = 0; Q.wait = 0.45 + G.rng.next() * 0.4; if (Q.left <= 0) Q.result = false; return undefined; }
        if (Q.t >= Q.wait) { Q.phase = 'glint'; Q.t = 0; ev('combat:qte', { glint: true }); }
      } else if (Q.phase === 'glint') {
        if (pressed) { Q.ok = true; Q.result = true; ev('combat:qte', { ok: true }); return undefined; }
        if (Q.t >= Q.window) { Q.fails++; Q.left--; ev('combat:qte', { ok: false }); Q.phase = 'wait'; Q.t = 0; Q.wait = 0.45 + G.rng.next() * 0.35; if (Q.left <= 0) Q.result = false; }
      }
      return undefined;
    });
    // the button goes back to what owns it NOW (a fight's «اضرب» or nothing), whatever ui.mode says: an abort's teardown may have
    // nulled ui.mode before this runs (a microtask), and a stale verb would keep touch.js sending 'strike' instead of 'interact'
    const clear = () => { if (qteState === Q) { qteState = null; ui.qte = null; if (ui.mode === 'qte') ui.mode = null; ui.strike = fight ? 'combat.btn.strike' : null; } };
    done.then(clear, clear);
    return done;
  }

  // ------------------------------------------------------------------------------------------------ the module
  const C = {
    TIMING,
    get active() { return fight; },
    get player() { return P; },
    get ui() { return ui; },
    get teach() { return teach; },
    get ownsButton() { return !!fight || !!qteState; },
    get clock() { return ct; },
    get rifleReady() { return G.time.now >= rifleReadyT; },
    helpOf,
    /** tests / chapter retries: the saved defeats of a fight (E4-02) */
    setHelp(id, n) { const h = saved(); if (n) h[id] = n; else delete h[id]; },
    /** E4-02 + C2-14: the difficulty now ('story'|'balanced'|'challenge') and its help values (TIMING.assist) */
    get difficulty() { return mode(); },
    get assist() { return assistOf(); },
    /** the grandfather's offer (combat-hud.js): accept = «قصة» from now on; either answer closes it for this journey */
    answerOffer(accept) {
      const sd = G.save && G.save.data; if (sd) sd.storyOffered = true;
      if (accept && G.save) {
        G.save.settings.difficulty = 'story';
        const f = fight;
        if (f) {
          const old = f.help, nh = helpOf(f.id), k = helpPoiseK(nh) / helpPoiseK(old);
          f.help = nh; f.maxAttackers = 1;
          for (const F of f.foes) if (!F.out) { F.maxPoise = Math.round(F.maxPoise * k); F.poise = Math.min(F.maxPoise, Math.round(F.poise * k)); }
        }
        G.events.emit('settings:changed', G.save.settings);
      }
      if (G.save && G.save.commit) G.save.commit();
      ui.offer = null;
      ev('combat:offer', { accept: !!accept });
    },
    start, rifle, qte,
    onBeatEnd() {
      if (fight) finish('ended', true);
      if (qteState) { qteState.result = false; qteState = null; ui.qte = null; }      // a restart / quit mid-QTE: the button is free at once
      if (!fight) ui.strike = null;
      rifleState = null; ui.mode = null; ui.hold = null;
    },
    onLevelUnload() { C.onBeatEnd(); rifleReadyT = -99; thirstX = 0; },
    update(dt) {
      // C2-14: thirst eased in «قصة» — a relief rate (survival.rate, "negative = relief") proportional to the drain of the moment
      const sv = G.sys.survival, k = assistOf().thirst;
      if (sv && sv.rate) {
        const want = k === 1 ? 0 : -(1 - k) * Math.max(0, (sv.drainRate || 0) - thirstX);
        if (Math.abs(want - thirstX) > 1e-4) { thirstX = want; sv.rate('assist', want === 0 ? null : want); }
      }
      const f = fight;
      if (!f) return;
      if (f.state === 'fighting' && G.state.mode === 'play' && pl().mode !== 'scripted') {
        director(dt);
        // the lock point the camera aims at: the attacker / the nearest foe, smoothed (token hand-overs never snap the view)
        const L = lockFoe(), p = pl().pos;
        if (L) { const k = 1 - Math.exp(-7 * dt); LOCK.x += (L.pos.x - LOCK.x) * k; LOCK.y += (L.pos.y + 1.15 - LOCK.y) * k; LOCK.z += (L.pos.z - LOCK.z) * k; }
        void p;
        if (f.endT >= 0 && G.time.now >= f.endT) finish(f.endResult, false);
      }
      ui.counter = P.counter;
    },
  };
  // the tutorial's second prompt: the first telegraph of the first fight
  G.events.on('combat:telegraph', e => {
    const f = fight; if (!f) return;
    if (f.tutorial && f.firstTele) { f.firstTele = false; setTeach('combat.teach.guard'); f.teachT = 9; }
    else f.firstTele = false;
  });
  return C;
}
