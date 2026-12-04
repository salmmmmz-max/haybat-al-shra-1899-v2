/**
 * Chapter 7 (story position 4, between «ليلة سهيل» and «حقّ الملح») — «الفزعة», the raid (docs/EXCITEMENT.md §3, brief P2-RAID).
 * L2 at first light after the wolf night: raiders drive off part of the herd — الوضحا among them — and Dhari leads the فزعة.
 * Beats: r_alarm (Mani's sword) · r_pursuit (gallop, the warning shot) · r_rifle (the matchlock from the east ridge) · r_wadi (three
 * waves on the wadi floor) · r_duel (the raid leader yields «في وجهك», the choice) · r_return (الوضحا's bell; Mani hears it first).
 * Flag set: `raid` = 'spare' | 'ransom' (spare counts +1 in ch5's verdict), read in r_return. Bedouin custom: nobody is killed, no blood — a
 * knocked-down raider yields and sits, the leader yields by custom, the rifle fires warning shots only. Mani never fights.
 * Places: levels.js L2 pois (raidEdge, chase1-4, ridgeShooter, wadiMouth, spur, rifleSpot, rockFace, wadiFoot, wadi, herdHold,
 * homeEdge); the camp is ch3's (the fire, the ring). Rocks / pebbles of the wadi are placed in setup (only this chapter has them).
 * Difficulty: WAVES / DUEL below (TIMING overrides scoped to one fight — the combat core's own help adds telegraph +0.2 s and foe
 * poise −20 % per lost try on top). Test hooks: G.state.raidBot = 'fencer' | 'masher' | 'idle' (the fights' bot), G.state.raidWave
 * = 2|3 (r_wadi starts at that wave), G.state.raidBotMiss = n (the rifle bot misses n shots).
 */
import STRINGS from '../content/story/raid.ar.js';   // p5_smooth S4: this chapter's lines and text ride in its chunk
import * as THREE from 'three';
import { LEVELS } from './levels.js';
import { cast, camel, toast, prompt, hud, goal as kitGoal, use, music, pause } from './kit.js';
import { yawOf, DEG, smoothstep, damp, right, fwd } from '../core/math.js';
import { buildPolyline, projectOnPolyline } from '../systems/tracks.js';
import { SHADE_PARS_FRAGMENT, SHADE_FRAGMENT } from '../core/shade.js';
import { createRifle } from '../systems/rifle.js';   // p6_motion: the matchlock's code rides in this chapter's chunk (installed before the first shot)
import { runDuelPractice } from './duel-practice.js';
import { runCombatTrial } from './combat-trial.js';
import { wadhaPassage } from './wadha-passage.js';

const ORDER = ['r_alarm', 'r_pursuit', 'r_rifle', 'r_wadi', 'r_duel', 'r_return'];
const SKY = { r_alarm: 'dawn', r_pursuit: 'dawn', r_rifle: 'morning', r_wadi: 'morning', r_duel: 'morning', r_return: 'morning' };
const TINT = { camelA: 0xc9a877, camelB: 0xb08a5a };
const HERD = [['wadha', null, -1.5, 1.2, 2.6], ['camelC', 0x9c7748, 2.6, -1.4, 3.4], ['herd1', 0xc9a877, -4.2, -2.6, 0.4], ['herd2', 0xb08a5a, 4.6, 1.8, 2.2],
  ['herd3', 0xd2b48a, 0.4, -4.6, -0.3]];                // [id, tint, dx, dz from herdHold, yaw]
const LCAMEL = 0x76604c;                                 // the leader's dark camel (the ransom)
const RT = [null, 0xb4c0ff, 0xf0d0b0];                   // raider looks — hue-only tints keep the litham readable (combat harness)
/** the waves: styles per raider; wave 3 (help 0 only) is the hard one: tougher, catching, double-strikers — mashing loses there */
const WAVES = [
  { styles: ['basic'] },
  { styles: ['basic', 'basic'] },
  { styles: ['basic', 'feinter', 'basic'], poise: 130, T: { catch: { basic: 0.22, feinter: 0.38 }, riposte: { chance: { basic: 0.6, feinter: 0.75 } }, patterns: { basic: { slash: 0.4, double: 0.6 } } } },
];
/** the duel per help level: a swordsman who catches open blows, feints and charges; each lost try he catches and charges less */
const DUEL = [
  { poise: 420, T: { catch: { leader: 0.7 }, gap: [1.0, 1.8], patterns: { leader: { slash: 0.2, double: 0.25, thrust: 0.25, hitch: 0.1, charge: 0.2 } } } },
  { poise: 340, T: { catch: { leader: 0.6 }, gap: [1.4, 2.3], patterns: { leader: { slash: 0.25, double: 0.25, thrust: 0.25, hitch: 0.1, charge: 0.15 } } } },
  { poise: 320, T: { catch: { leader: 0.45 }, gap: [1.5, 2.4], patterns: { leader: { slash: 0.35, double: 0.2, thrust: 0.25, hitch: 0.1, charge: 0.1 } } } },
  { poise: 300, T: { catch: { leader: 0.3 }, gap: [1.6, 2.5], patterns: { leader: { slash: 0.45, double: 0.15, thrust: 0.3, hitch: 0.1, charge: 0 } } } },
];
/** after his first charge: faster wind-ups and more charges — the charge (crouch + shout) is the most readable blow; per help 0 / 1 */
const PHASE2 = [{ tele: { leader: [0.45, 0.52] }, patterns: { leader: { slash: 0.1, double: 0.25, thrust: 0.2, hitch: 0.1, charge: 0.35 } } },
  { tele: { leader: [0.5, 0.58] }, patterns: { leader: { slash: 0.2, double: 0.25, thrust: 0.25, hitch: 0.1, charge: 0.2 } } }];

/** per-run state shared by enter / run / bot (the chapter module is a singleton) */
const S = { beat: null, resumed: false, wave: 0, retry: null, duelSeen: false, mountP: null, plume: null, drivers: [], tele: [], counterUntil: -9, lastTap: -9,
  aimRifle: null, chargeWarned: false };
let Wg = null;

// ------------------------------------------------------------------------------------------------ helpers
const bg = p => { if (p && p.catch) p.catch(() => {}); return p; };
const gy = (G, x, z) => G.world.terrain.heightAt(x, z);
const p3 = (G, x, dy, z) => [x, gy(G, x, z) + dy, z];
const yawTo = (a, b) => yawOf(b.x - a.x, b.z - a.z);
/** objective + two derived hints; `at` also on objectives.current (the bots read it there) */
function goal(G, d, key, opts = {}) { kitGoal(d, key, opts); const c = G.sys.objectives.current; if (c && opts.at && !c.at) c.at = opts.at; }
/** TIMING overrides for one fight: returns a log that untune() restores exactly (keys that did not exist are deleted again) */
function tune(obj, over, log = []) {
  for (const k of Object.keys(over)) {
    const v = over[k], o = obj[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && o && typeof o === 'object' && !Array.isArray(o)) tune(o, v, log);
    else { log.push([obj, k, k in obj, o]); obj[k] = v; }
  }
  return log;
}
function untune(log) { for (let i = log.length - 1; i >= 0; i--) { const [o, k, had, v] = log[i]; if (had) o[k] = v; else delete o[k]; } log.length = 0; }

/** every authored place of the chapter (levels.js pois; the camp spots relative to ch3's fire) */
function geo(L) {
  if (Wg && Wg.L === L) return Wg;
  const F = L.poi('fire'), P = (dx, dz) => ({ x: F.x + dx, z: F.z + dz }), W = L.poi('wadi'), H = L.poi('herdHold'), R = L.poi('rifleSpot');
  const route = [L.poi('raidEdge'), L.poi('chase1'), L.poi('chase2'), L.poi('chase3'), L.poi('chase4'), L.poi('wadiMouth'), L.poi('spur'), R];
  const ring = [-80, -40, 0, 40, 80].map(a => P(Math.sin(a * DEG) * 9, Math.cos(a * DEG) * 9));   // ch3's ring of kneeling camels
  Wg = {
    L, F, ring, W, H, R,
    mani: P(-2.2, 1.0), moudi: P(-5.4, 3.8), fuhaid: P(5.0, 2.6), calf: P(6.2, 4.2), misferIn: P(16, -9), misferStop: P(1.2, -1.6),
    hero: P(3.6, 5.6), mountA: P(6.4, 3.2), mountB: P(9.2, 0.6),
    route, path: buildPolyline(route), shooter: L.poi('ridgeShooter'), mouth: L.poi('wadiMouth'), foot: L.poi('wadiFoot'),
    rock: L.poi('rockFace'), home: L.poi('homeEdge'),
    arena: { cx: W.x, cz: W.z, r: 7.5 },
    misferRidge: (() => { const r = L.poi('rockFace'), dx = r.x - R.x, dz = r.z - R.z, l = Math.hypot(dx, dz); return { x: R.x + dx / l * 0.7 + dz / l * 1.9, z: R.z + dz / l * 0.7 - dx / l * 1.9 }; })(), kneelA: { x: R.x + 6.5, z: R.z + 2.5 }, kneelB: { x: R.x + 6.8, z: R.z - 2.8 },
    duelD: { x: W.x, z: W.z + 3.2 }, duelL: { x: W.x, z: W.z - 4.5 },
    sits: [[-9.6, 3], [9.6, -2.6], [-9.7, -3.2], [9.4, 3.6], [-8.6, 7.4], [8.8, 7.6]].map(([dx, dz]) => ({ x: W.x + dx, z: W.z + dz })),
  };
  return Wg;
}
/** a point `s` metres along a polyline (buildPolyline) → out */
function along(P, s, out) {
  const { xs, zs, cum, n } = P; if (s <= 0) { out.x = xs[0]; out.z = zs[0]; return out; }
  for (let i = 1; i < n; i++) if (cum[i] >= s) { const k = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); out.x = xs[i - 1] + (xs[i] - xs[i - 1]) * k; out.z = zs[i - 1] + (zs[i] - zs[i - 1]) * k; return out; }
  out.x = xs[n - 1]; out.z = zs[n - 1]; return out;
}

// ------------------------------------------------------------------------------------------------ the raid's dust (one Points draw)
const PLUME_VS = `
attribute vec4 aSeed;
uniform vec3 uC, uSpan; uniform float uYaw, uT, uA, uScale, uSize;
varying float vA, vK;
#include <fog_pars_vertex>
void main() {
  float ph = fract(aSeed.w + uT * (0.03 + 0.03 * aSeed.y));
  vec2 o = vec2(aSeed.x, aSeed.z) * uSpan.xz; o.x -= ph * uSpan.x * 0.4;          // the cloud trails behind the drive (local -x)
  float c = cos(uYaw), s = sin(uYaw);
  vec3 p = uC + vec3(o.x * s + o.y * c, (0.12 + ph * 0.9) * uSpan.y * (0.45 + aSeed.y), o.x * c - o.y * s);
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  vA = uA * smoothstep(0.0, 0.18, ph) * (1.0 - smoothstep(0.55, 1.0, ph)) * (0.6 + 0.4 * aSeed.y); vK = aSeed.y;
  gl_PointSize = vA > 0.002 ? uSize * (0.5 + aSeed.y) * (0.65 + ph * 0.7) * uScale / max(1.0, -mvPosition.z) : 0.0;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const PLUME_FS = `
uniform vec3 uCol, uHor; varying float vA, vK;
${SHADE_PARS_FRAGMENT}
#include <fog_pars_fragment>
void main() {
  vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0;
  float a = smoothstep(1.0, 0.15, r); a *= a * vA;
  if (a < 0.003) discard;
  gl_FragColor = vec4(min(mix(uCol, uHor, 0.22) * (0.88 + 0.24 * vK), vec3(1.0)), a);
  #include <fog_fragment>
  ${SHADE_FRAGMENT}
}`;
function makePlume(G) {
  const N = 56, seed = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) { seed[i * 4] = G.vrng.next() * 2 - 1; seed[i * 4 + 1] = G.vrng.next(); seed[i * 4 + 2] = G.vrng.next() * 2 - 1; seed[i * 4 + 3] = G.vrng.next(); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const sky = G.world.sky.uniforms;
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uC: { value: new THREE.Vector3() }, uSpan: { value: new THREE.Vector3(46, 20, 20) },
    uYaw: { value: 0 }, uT: { value: 0 }, uA: { value: 0 }, uScale: { value: 300 }, uSize: { value: 44 }, uCol: { value: new THREE.Color(0.95, 0.85, 0.69) } }]);
  uniforms.uHor = sky.uHorizonColor; uniforms.uFirasa = G.shade.uFirasa;
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: PLUME_VS, fragmentShader: PLUME_FS, transparent: true, depthWrite: false, fog: true });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 50; pts.name = 'raidDust'; pts.visible = false;
  G.scene.add(pts);
  const U = mat.uniforms;
  return {
    pts, x: 0, z: 0, yaw: 0, a: 0, want: { x: 0, z: 0, a: 0, yaw: 0 },
    /** place at once (beat staging) */
    set(x, z, a, yaw) { this.x = this.want.x = x; this.z = this.want.z = z; this.a = this.want.a = a; if (yaw !== undefined) this.yaw = this.want.yaw = yaw; this.apply(G, 0); },
    to(x, z, a, yaw) { this.want.x = x; this.want.z = z; this.want.a = a; if (yaw !== undefined) this.want.yaw = yaw; },
    apply(G, dt) {
      const w = this.want; this.x = damp(this.x, w.x, 0.6, dt); this.z = damp(this.z, w.z, 0.6, dt); this.a = damp(this.a, w.a, 0.8, dt); this.yaw = damp(this.yaw, w.yaw, 0.8, dt);
      U.uC.value.set(this.x, gy(G, this.x, this.z), this.z); U.uYaw.value = this.yaw; U.uA.value = this.a; U.uT.value += dt;
      U.uScale.value = (G.renderer && G.renderer.domElement ? G.renderer.domElement.height : 600) * 0.5;
      pts.visible = this.a > 0.01;
    },
    remove() { G.scene.remove(pts); geo.dispose(); mat.dispose(); },
  };
}
/** the plume follows `fn() → {x, z, a, yaw}` for the beat (one task) */
function plumeTask(G, d, fn) {
  const P = S.plume; if (!P) return;
  d.spawn(d2 => d2.task(dt => { const t = fn && fn(); if (t) P.to(t.x, t.z, t.a, t.yaw); P.apply(G, dt); return undefined; }));
}

// ------------------------------------------------------------------------------------------------ staging
function herdAt(G, g, spots) {
  HERD.forEach(([id, tint, dx, dz, yaw], i) => {
    const s = spots ? spots[i] : { x: g.H.x + dx, z: g.H.z + dz, yaw };
    camel(G, id, s, s.yaw, tint ? { tint } : {});
  });
}
const removeCamp = G => { for (const id of ['mani', 'moudi', 'fuhaid']) if (G.actors.npcs.get(id)) G.actors.npcs.remove(id); if (G.actors.camels.get('hwar')) G.actors.camels.remove('hwar'); };
function kneelNow(c) { if (c && !c.kneeling) bg(c.pose('kneel', { duration: 0.01 })); }
/** a raider who yielded in an earlier try: sitting at the rim, blade down, watching */
function sitter(G, g, id, p, k) {
  const yaw = yawOf(g.W.x - p.x, g.W.z - p.z);
  const F = G.actors.raiders.spawn(id, { model: 'raider', weapon: 'sword', style: 'basic', tint: RT[k % 3], x: p.x, z: p.z, yaw });
  F.yield(); F.place(p.x, p.z, yaw);
  return F;
}
/** Misfer with the matchlock slung (a prop on his back socket, once) */
function slingRifle(G, npc) {
  if (!npc || !npc.actor || npc.actor.root.userData.raidRifle) return;
  const r = G.assets.instance('rifle'); if (!r) return;
  npc.actor.socket('back').add(r); r.position.set(-0.18, -0.43, -0.17); r.rotation.set(0.06, 0, -0.4); npc.actor.root.userData.raidRifle = r;
}
/** Dhari mounted on `id` at p (cold starts): at her left side, kneeling, the mount runs (≈ 3 s; the beat awaits S.mountP) */
function rideFrom(G, id, p, yaw) {
  const pl = G.actors.player;
  pl.spawn(p.x + Math.cos(yaw) * 1.45, p.z - Math.sin(yaw) * 1.45, yaw);
  const c = camel(G, id, p, yaw, TINT[id] ? { tint: TINT[id] } : {});
  kneelNow(c);
  S.mountP = bg(pl.mount(c));
  return c;
}
/** an npc rider on a camel (re-created camel → ride it again) */
function riderOn(G, npc, c) { if (npc.riding) npc.unride(); npc.ride(c); }

/** complete, idempotent, absolute staging of a beat start */
function stage(G, L, id, resumed) {
  const g = geo(L), W = G.world, A = G.actors, pl = A.player, R = A.raiders, N = A.npcs, C = A.camels;
  if (id !== S.beat || !resumed || S.retry !== id) { if (id === 'r_wadi') S.wave = 0; if (id === 'r_duel') S.duelSeen = false; }
  const savedStep = id === 'r_wadi' && resumed && G.save.data.cp?.step;
  if (savedStep === 'pair') S.wave = 2;
  else if (savedStep === 'three' || savedStep === 'rescued') S.wave = 3;
  if (id === 'r_wadi' && G.opts.sessionSave === 'combat' && G.state.practiceDrill === 'wadi') G.state.raidWave = 2;
  if (id === 'r_wadi' && G.state.raidWave) { S.wave = G.state.raidWave; G.state.raidWave = 0; }      // test hook
  S.retry = null; S.beat = id; S.resumed = resumed; S.tele.length = 0; S.mountP = null; S.aimRifle = null; S.chargeWarned = false;
  W.sky.setPreset(SKY[id], { duration: resumed ? 0 : id === 'r_rifle' ? 3 : 0 });
  if (W.sky.stars && W.sky.stars.setLST) W.sky.stars.setLST(4.2, { duration: 0 });
  W.weather.setWind(95, 0.3); W.weather.setDust(0.18, { duration: 0 }); W.weather.storm(0, { duration: 0 });
  if (L.fires.camp) L.fires.camp.setLit(true);
  const pursuit = id === 'r_pursuit';
  hud(G, { eye: pursuit, strip: pursuit || id === 'r_return' });
  G.sys.firasa.setAllowed(pursuit);
  music(G, id === 'r_alarm' || id === 'r_return' ? null : id === 'r_wadi' || id === 'r_duel' ? 'music_battle' : 'music_chase');
  if (S.plume) S.plume.set(0, 0, 0);

  // --- the camp (alarm, return) or the field
  const camp = id === 'r_alarm' || id === 'r_return';
  if (camp) {
    const mani = cast(G, 'mani', 'mani', g.mani, yawTo(g.mani, g.F)); mani.lookAtPlayer(id === 'r_alarm');
    cast(G, 'moudi', 'moudi', g.moudi, yawTo(g.moudi, g.F) + 0.4);
    cast(G, 'fuhaid', 'fuhaid', g.fuhaid, yawTo(g.fuhaid, g.calf));
    const calf = camel(G, 'hwar', g.calf, yawTo(g.calf, g.F) + 1.2, { scale: 0.55 }); kneelNow(calf);
  } else removeCamp(G);
  const mis = N.get('misfer') || cast(G, 'misfer', 'misfer', g.misferIn, 0);
  slingRifle(G, mis); mis.lookAtPlayer(false);

  // --- raiders: none at the camp; the field beats place their own (resumed); a flowing beat keeps who is there
  if (id === 'r_alarm' || resumed) R.clear();
  else if (R.get('shooter')) R.remove('shooter');
  if (id === 'r_alarm' || pursuit) for (const h of HERD) if (C.get(h[0]) && !(pl.mounted && pl.mounted === C.get(h[0]))) C.remove(h[0]);
  if (id !== 'r_duel' && id !== 'r_return' && C.get('lcamel') && resumed) C.remove('lcamel');

  if (id === 'r_alarm') {
    if (resumed) {
      pl.spawn(g.hero.x, g.hero.z, yawTo(g.hero, g.mani));
      if (mis.riding) mis.unride();
      cast(G, 'misfer', 'misfer', g.misferIn, yawTo(g.misferIn, g.F));
      const a = camel(G, 'camelA', g.mountA, 2.1, { tint: TINT.camelA }), b = camel(G, 'camelB', g.mountB, 2.4, { tint: TINT.camelB });
      void a; void b;
      if (C.get('wadha')) C.remove('wadha');
      pl.actor && pl.actor.play('idle', { fade: 0 }); A.cam.snap();
    }
  } else if (id === 'r_pursuit') {
    if (resumed) {
      const y = yawTo(g.route[0], g.route[1]);
      rideFrom(G, 'camelA', g.route[0], y);
      const p = { x: g.route[0].x - Math.cos(y) * 3.4 - Math.sin(y) * 2, z: g.route[0].z + Math.sin(y) * 3.4 - Math.cos(y) * 2 };
      riderOn(G, cast(G, 'misfer', 'misfer', p, y), camel(G, 'camelB', p, y, { tint: TINT.camelB }));
      A.cam.snap();
    }
  } else if (id === 'r_rifle') {
    if (resumed) {
      pl.spawn(g.R.x, g.R.z, yawTo(g.R, g.rock)); pl.equip('sword');
      kneelNow(camel(G, 'camelA', g.kneelA, 4.4, { tint: TINT.camelA })); kneelNow(camel(G, 'camelB', g.kneelB, 4.1, { tint: TINT.camelB }));
      A.cam.snap();
    }
    const m = N.get('misfer'); if (m.riding) m.unride();
    m.stop(); m.place(g.misferRidge.x, g.misferRidge.z, yawTo(g.misferRidge, g.rock)); m.play('idle');
    // the herd walks north along the floor with two drivers behind it (the rifle beat moves them)
    herdAt(G, g, HERD.map(([, , dx, dz]) => ({ x: g.H.x + dx * 0.8, z: g.H.z + 12 + dz * 0.8, yaw: Math.PI })));
    S.drivers = [R.spawn('driverA', { model: 'raider', weapon: null, x: g.H.x - 3.4, z: g.H.z + 19, yaw: Math.PI, tint: RT[2] }),
      R.spawn('driverB', { model: 'raider', weapon: null, x: g.H.x + 2.8, z: g.H.z + 20, yaw: Math.PI, tint: RT[1] })];
    S.drivers.forEach(D => { D.setVisible(true); D.actor.play('walk'); });
  } else if (id === 'r_wadi' || id === 'r_duel') {
    const duel = id === 'r_duel';
    if (resumed) {
      const p = duel ? g.duelD : (S.wave > 0 ? { x: g.W.x, z: g.W.z + 5 } : g.foot);
      pl.spawn(p.x, p.z, Math.PI); pl.equip('sword');
      kneelNow(camel(G, 'camelA', g.kneelA, 4.4, { tint: TINT.camelA })); kneelNow(camel(G, 'camelB', g.kneelB, 4.1, { tint: TINT.camelB }));
      herdAt(G, g);
      // the raiders who already yielded in an earlier try (or in the waves, for the duel) sit at the rim
      const done = duel ? 6 : [0, 0, 1, 3][Math.max(0, S.wave)];
      for (let k = 0; k < done; k++) {
        if (savedStep !== 'rescued' || k !== 1 && k !== 2) sitter(G, g, 'w' + k, g.sits[k], k);
      }
      if (savedStep === 'rescued') wadhaPassage(G, g).restore();
      if (!duel && S.wave === 2) wadhaPassage(G, g).stage(true);
      A.cam.snap();
    }
    if (pl.item !== 'sword') pl.equip('sword');
    if (!C.get('lcamel')) camel(G, 'lcamel', { x: g.H.x - 2.6, z: g.H.z + 4.2 }, 2.8, { tint: LCAMEL });
    const m = N.get('misfer'); if (m.riding) m.unride();
    m.stop(); m.place(g.misferRidge.x, g.misferRidge.z, yawTo(g.misferRidge, g.W)); m.play('idle');
    // the raid leader is not in the waves at all (never more than 3 foes in view): the duel brings him out of the herd
    if (!duel && R.get('leader')) R.remove('leader');
  } else if (id === 'r_return') {
    if (resumed) {
      herdAt(G, g); pl.spawn(g.W.x - 1, g.W.z - 6, Math.PI); pl.equip('sword');
      kneelNow(camel(G, 'camelA', g.kneelA, 4.4, { tint: TINT.camelA })); kneelNow(camel(G, 'camelB', g.kneelB, 4.1, { tint: TINT.camelB }));
      if (G.state.flags.raid === 'ransom') camel(G, 'lcamel', { x: g.H.x - 2.6, z: g.H.z + 4.2 }, 2.8, { tint: LCAMEL });
      A.cam.snap();
    }
    const m = N.get('misfer'); if (m.riding) m.unride();
    m.stop(); m.place(g.W.x + 3, g.W.z - 4, Math.PI); m.play('idle'); m.lookAtPlayer(true);
  }
}

// ------------------------------------------------------------------------------------------------ the fights
/** the test bot for the fights (also the playtest driver's hands there): 'fencer' reads the telegraphs (parries 0.1 s before the
 *  blow, counters, strikes the open foe, dodges the charge) · 'masher' strikes every 0.15 s and walks in · 'idle' does nothing */
function fightBot(G) {
  const C = G.sys.combat, f = C.active; if (!f) return false;
  const mode = G.state.raidBot || 'fencer', now = C.clock, P = G.actors.player.pos;
  let near = null, nd = 1e9;
  for (const F of f.foes) { if (F.out) continue; const d = Math.hypot(F.pos.x - P.x, F.pos.z - P.z); if (d < nd) { nd = d; near = F; } }
  const press = []; let move = { x: 0, y: 0 }, guard = false, dodge;
  if (mode === 'masher') { if (now - S.lastTap >= 0.15) { press.push('strike'); S.lastTap = now; } if (near && nd > 1.8) move = { x: 0, y: 0.8 }; }
  else if (mode === 'fencer') {
    for (let i = S.tele.length - 1; i >= 0; i--) {
      const p = S.tele[i];
      if (p.dodge) { if (now >= p.t) { dodge = { x: 1, y: 0 }; S.tele.splice(i, 1); } continue; }
      if (now >= p.t && now < p.until) guard = true;
      if (now >= p.until || (p.foe && p.foe.state === 'stagger' && now > p.t + 0.05)) S.tele.splice(i, 1);
    }
    if (!guard && near) {
      const soon = S.tele.some(p => p.dodge || p.t - now < 0.45), open = near.state === 'recover' || near.state === 'stagger' || C.player.counter;
      if (!S.tele.some(p => p.dodge) && now - S.lastTap > 0.24 && nd < 2.3 && (open || now < S.counterUntil || (!soon && near.state !== 'guard'))) { press.push('strike'); S.lastTap = now; }
      if (nd > 2.1 && !soon) move = { x: 0, y: 0.8 };
    }
  }
  G.input.feed({ move, hold: guard ? ['guard'] : [], press, dodge });
  return true;
}
/** the fight bot's ears (beat-owned) */
function listenFight(G, d) {
  const C = G.sys.combat;
  const offs = [G.events.on('combat:telegraph', e => {
    const now = C.clock, impact = now + e.in;
    if (e.kind === 'charge') S.tele.push({ t: impact - 0.16, dodge: true, foe: e.foe });
    else S.tele.push({ t: Math.max(now + 0.25, impact - 0.1), until: impact + (e.kind === 'double' ? 0.55 : 0.22), foe: e.foe });
  }), G.events.on('combat:parry', () => { S.counterUntil = C.clock + C.TIMING.counter; }),
  G.events.on('combat:start', () => { S.lastTap = -9; S.counterUntil = -9; S.tele.length = 0; })];   // the combat clock restarts at 0 every fight
  d.onEnd(() => { offs.forEach(o => o && o()); S.tele.length = 0; });
}
/** wave w (1..3): the raiders step out from the herd to the north edge of the arena */
function spawnWave(G, g, w) {
  const R = G.actors.raiders, spec = WAVES[w - 1], help = G.sys.combat.helpOf('r_wadi.' + w), n = spec.styles.length;
  return spec.styles.map((style, i) => {
    const k = [0, 1, 3][w - 1] + i;                          // ids w0 · w1 w2 · w3 w4 w5 (the rim spots follow them)
    const x = g.H.x + (i - (n - 1) / 2) * 3.4, z = g.H.z + 6;
    const F = R.spawn('w' + k, { model: 'raider', weapon: 'sword', style, tint: RT[k % 3], x, z, yaw: 0, poise: help === 0 && spec.poise ? spec.poise : undefined });
    F.setVisible(true);
    return F;
  });
}
async function stepOut(G, d, g, foes, waiting = false) {
  const n = foes.length;
  const steps = foes.map((foe, i) => {
    const offset = i - (n - 1) / 2;
    const x = g.W.x + offset * 2.6, z = g.W.z - 5.2 + Math.abs(offset) * 0.8;
    if (waiting) { foe.place(x, z, 0); return; }
    return foe.goTo(x, z, { speed: 2.2 });
  });
  if (!waiting) await d.first({ walk: Promise.all(steps), t: d.wait(6) });
}
/** the yielded raiders move to the rim of the arena (their blades down) — during the breath, while the camera watches the next ones */
function clearFloor(G, g) {
  let k = 0;
  for (const F of G.actors.raiders.all) if (F.state === 'yielded' && F.id[0] === 'w') { const p = g.sits[Math.min(+F.id.slice(1), 5)]; F.place(p.x, p.z, yawOf(g.W.x - p.x, g.W.z - p.z)); k++; }
  return k;
}

// ------------------------------------------------------------------------------------------------ the chapter
export default {
  strings: STRINGS,                          // p5_smooth S4: merged into STORY by chapters/index.js loadChapter
  id: 'raid', index: 7, assets: 'combat', level: LEVELS.jal, sky: 'dawn', lst: undefined,
  heroes: { camels: ['camelA', 'wadha'] },   // P6-ANIMALS: his mount in the chase, الوضحا on the way home (director, at load)
  survival: { thirst: 100, sips: 0, drain: false },
  setup(G, L) {
    const P = G.world.props, g = geo(L);
    // the wadi's rock ridges (only this chapter: ch2 / ch3 never see these colliders)
    [[g.rock.x - 0.5, g.rock.z, 3.4, 4.2, 21], [180, -112, 4, 3.5, 22], [178, -152, 5, 5, 23], [176.5, -97, 3, 2.6, 24], [209.5, -140, 3.5, 3.5, 25],
      [215.5, -108, 3, 2.4, 26], [214, -151, 4.5, 4, 27], [196, -161, 6, 4, 28], [186.5, -127.5, 1.6, 1.3, 29], [204, -114, 1.4, 1.1, 30]]
      .forEach(([x, z, r, h, seed]) => P.rockOutcrop(x, z, { r, h, seed }));
    P.scatter('rock', { count: 44, x: g.W.x, z: g.W.z - 6, r: 34, seed: 77, avoid: [{ x: g.W.x, z: g.W.z, r: 9.5 }, { x: g.foot.x, z: g.foot.z, r: 4 }] });
    P.scatter('pebble', { count: 140, x: g.W.x, z: g.W.z - 4, r: 26, seed: 78, avoid: [] });
    S.plume = makePlume(G); L.own(S.plume);
  },
  beats: [
    // ---------------------------------------------------------------------------------------------- 1. the alarm
    {
      id: 'r_alarm',
      enter(G, L, ctx) { stage(G, L, 'r_alarm', ctx.resumed); },
      async run(G, L, d) {
        const g = geo(L), A = G.actors, pl = A.player, cam = A.cam, F = g.F, mani = A.npcs.get('mani'), mis = A.npcs.get('misfer');
        plumeTask(G, d, null); S.plume.set(g.route[2].x - 3, g.route[2].z + 4, 0.85, yawTo(g.route[2], g.route[4]));
        if (S.resumed) await d.card('raid');
        G.audio.sfx('sfx_camels_panic', { at: { x: F.x + 24, z: F.z - 8 }, volume: 1 });
        // first light: the dust rises in the east over the dunes; مسفر comes running from it
        bg(mis.goTo(g.misferStop.x, g.misferStop.z, { speed: 4.2, stop: 0.4 }));
        await d.cine([{ pos: p3(G, F.x - 7, 2.3, F.z + 9), look: p3(G, F.x + 70, 5, F.z - 24), dur: 3.2, cut: true },
          { pos: p3(G, F.x - 3, 2.0, F.z + 7), look: p3(G, F.x + 60, 4, F.z - 20), dur: 2.4 }]);
        cam.release({ duration: 0.8 });
        await d.talk('r_alarm.cry');
        G.audio.sfx('sfx_camels_panic', { at: { x: F.x + 40, z: F.z - 14 }, volume: 0.7 });
        await d.talk('r_alarm.call');
        // Mani's sword: the context verb (he never fights: he gives it)
        goal(G, d, 'r_alarm.obj', { at: mani.actor.root });
        await use(G, d, { id: 'sword', at: mani.actor.root, label: 'r_alarm.label.take', radius: 2.6 });
        d.objectiveDone();
        pl.equip('sword');
        await d.talk('r_alarm.given');
        // the mounts: Dhari climbs on (scripted), مسفر is already up
        const ca = A.camels.get('camelA'), cb = A.camels.get('camelB');
        music(G, 'music_chase', 1.5);
        const up = d.spawn(async d2 => { await d2.wrap(mis.goTo(cb.pos.x - Math.cos(cb.yaw) * 1.4, cb.pos.z + Math.sin(cb.yaw) * 1.4, { speed: 2.4, stop: 0.3 })); riderOn(G, mis, cb); });
        await pl.mount(ca);
        await d.first({ up: up.done, t: d.wait(2) }); if (!mis.riding) riderOn(G, mis, cb);
        if (pl.item !== 'sword') pl.equip('sword');
      },
    },

    // ---------------------------------------------------------------------------------------------- 2. the pursuit
    {
      id: 'r_pursuit',
      enter(G, L, ctx) { stage(G, L, 'r_pursuit', ctx.resumed); },
      async run(G, L, d) {
        const g = geo(L), A = G.actors, pl = A.player, mis = A.npcs.get('misfer');
        if (S.mountP) { await d.wrap(S.mountP); S.mountP = null; }
        if (pl.item !== 'sword') pl.equip('sword');
        bg(G.world.sky.setPreset('morning', { duration: G.state.fastText ? 0 : 80 }));       // the sun climbs over the chase
        // مسفر rides abreast on Dhari's left (a point ahead of his saddle, so the follow lag puts him level)
        const cb = A.camels.get('camelB'), side = { x: 0, z: 0 }, _r = { x: 0, z: 0 }, _f = { x: 0, z: 0 };
        if (mis && cb && !mis.riding) riderOn(G, mis, cb);
        if (cb) cb.follow(side, { dist: 0.6, speed: 11 });                  // p4_move M1-06: up to the gallop (follow slows by distance itself)
        d.spawn(d2 => d2.task(() => { const c = pl.mounted || pl; right(c.yaw, _r); fwd(c.yaw, _f); const k = 1.2 + pl.speed * 0.9; side.x = c.pos.x - _r.x * 3.6 + _f.x * k; side.z = c.pos.z - _r.z * 3.6 + _f.z * k; return undefined; }));
        d.onEnd(() => { if (cb) cb.stop(); });
        // the fresh, churned tracks of the drive (two strings of prints, the eye lights them) and the dust ahead
        const pts = [], q = { x: 0, z: 0 };
        for (let s = 4; s < g.path.length - 30; s += 2.5) { along(g.path, s, q); const w = Math.sin(s / 9) * 1.3; pts.push({ x: q.x + w * 0.5, z: q.z + w }); }
        G.sys.tracks.add({ id: 'raidTrail', points: pts, kind: 'camel', fresh: 1, spacing: 1.7 });
        const twin = G.world.decals.trail(pts.map(p => ({ x: p.x + 1.5, z: p.z - 0.9 })), 'camel', { fresh: 1, spacing: 1.9 }); if (twin) d.own(twin);
        const pr = { t: 0, d: 0 }, ahead = { x: 0, z: 0, a: 0.55, yaw: 0 };
        plumeTask(G, d, () => {
          projectOnPolyline(g.path, pl.pos.x, pl.pos.z, pr);
          const s = Math.min(g.path.length, pr.t * g.path.length + 85); along(g.path, s, ahead);
          const k = smoothstep(g.path.length - 60, g.path.length, s);                       // into the gully, settling
          ahead.x += (g.H.x - ahead.x) * k; ahead.z += (g.H.z + 6 - ahead.z) * k; ahead.a = 0.92 - 0.6 * k; ahead.yaw = yawTo(pl.pos, ahead);
          return ahead;
        });
        S.plume.set(g.route[2].x, g.route[2].z, 0.92, yawTo(g.route[0], g.route[3]));
        { const q0 = along(g.path, 85, { x: 0, z: 0 }); bg(A.cam.frame({ x: q0.x, y: gy(G, q0.x, q0.z) + 9, z: q0.z }, { duration: 1.6 })); }
        S.ridePrompt = d.spawn(async d2 => { await d2.wait(1.0); prompt(G, 'r_pursuit.prompt.ride'); await d2.wait(6); prompt(G, null); });
        d.spawn(async d2 => { await d2.wait(G.state.fastText ? 0.05 : 9); d.bark('r_pursuit.bark.1'); });
        // leg 1: to the ground under the west ridge's tip — a raider up there fires a warning shot over Dhari
        goal(G, d, 'r_pursuit.obj', { at: g.route[4] });
        await d.first({ near: d.until(() => Math.hypot(pl.pos.x - g.shooter.x, pl.pos.z - g.shooter.z) < 36), past: d.near(g.route[4], 12) });
        await warningShot(G, L, d);
        // leg 2: into the wadi's mouth, then up the east ridge to see them from above
        goal(G, d, 'r_pursuit.obj', { at: g.mouth });
        await d.near(g.mouth, 14);
        d.objectiveDone();
        toast(G, 'r_pursuit.toast.wadi', 4);
        goal(G, d, 'r_pursuit.ridge.obj', { at: g.R });
        await d.near(g.R, 5);
        d.objectiveDone();
        if (cb) { cb.stop(); bg(cb.goTo(g.kneelB.x, g.kneelB.z, { speed: 2, stop: 0.8 })); }
        await pl.dismount();
        const ca = A.camels.get('camelA'); if (ca) kneelNow(ca);
        if (mis) { mis.unride(); mis.place(g.misferRidge.x, g.misferRidge.z, yawTo(g.misferRidge, g.rock)); }
        if (cb) kneelNow(cb);
      },
    },

    // ---------------------------------------------------------------------------------------------- 3. the matchlock
    {
      id: 'r_rifle',
      enter(G, L, ctx) { stage(G, L, 'r_rifle', ctx.resumed); },
      bot(G) {                                             // aim at the rock (or 10° off while G.state.raidBotMiss > 0), hold until steady, release
        const C = G.sys.combat;
        if (!C.ui || C.ui.mode !== 'rifle' || !S.aimRifle) { G.input.feed({ move: { x: 0, y: 0 }, hold: [] }); return true; }
        const cam = G.actors.cam, c = G.camera.position, t = S.aimRifle, off = G.state.raidBotMiss > 0 ? 10 * DEG : 0;
        const dx = t.x - c.x, dz = t.z - c.z, dy = t.y - c.y;
        cam.yaw = Math.atan2(dx, dz) + off; cam.pitch = -Math.atan2(dy, Math.hypot(dx, dz));
        const st = G.sys.steady, steady = C.ui.hold === 'combat.rifle.fire';
        G.input.feed({ move: { x: 0, y: 0 }, hold: st.activeRequest || !steady ? ['interact'] : [] });
        return true;
      },
      async run(G, L, d) {
        const g = geo(L), A = G.actors, pl = A.player, C = G.sys.combat, cam = A.cam, R = A.raiders;
        const target = S.aimRifle = { x: g.rock.x, y: gy(G, g.rock.x, g.rock.z) + 2.1, z: g.rock.z };
        // the herd plods north along the floor, two drivers behind it; thin dust over them
        const herd = HERD.map(h => A.camels.get(h[0])).filter(Boolean);
        herd.forEach((c, i) => bg(c.goTo(g.H.x + HERD[i][2], g.H.z + HERD[i][3], { speed: 0.9, stop: 0.5 })));
        S.drivers.forEach((D, i) => bg(D.goTo(g.H.x + (i ? 2.6 : -3.2), g.H.z + 8, { speed: 0.95, stop: 0.3 })));
        plumeTask(G, d, () => ({ x: g.H.x, z: g.H.z + 8, a: 0.2, yaw: Math.PI / 2 }));
        S.plume.set(g.H.x, g.H.z + 10, 0.2, Math.PI / 2);
        // the look over the edge: Dhari and مسفر on the crest, the herd below
        await d.cine([{ pos: p3(G, g.R.x + 3.2, 2.4, g.R.z + 2.6), look: p3(G, g.H.x - 2, 1.0, g.H.z + 9), dur: 3.0, cut: true }]);
        cam.release({ duration: 0.6 });
        await d.talk('r_rifle.look');
        // the shot: hold to steady (الثبات), release to fire — one ball, 6 s to reload; warning shots only (the rock above them)
        goal(G, d, 'r_rifle.obj', { at: () => target });
        prompt(G, 'combat.teach.rifle'); d.onEnd(() => prompt(G, null));
        C.installRifle(createRifle);
        let res = await C.rifle({ target, tolerance: 4, steady: 1.2 });                         // (aimed over his right shoulder)
        prompt(G, null);
        if (G.state.raidBotMiss > 0 && res === 'miss') G.state.raidBotMiss--;
        if (res !== 'hit') {
          toast(G, 'r_rifle.toast.miss1', 4);
          res = await C.rifle({ target, tolerance: 4, steady: 1.2 });                        // (waits out the reload itself)
          if (G.state.raidBotMiss > 0 && res === 'miss') G.state.raidBotMiss--;
        }
        d.objectiveDone();
        S.rifle = res;
        if (res === 'hit') {
          toast(G, 'r_rifle.toast.hit', 4);
          for (const D of S.drivers) bg(D.flee({ x: D.pos.x, z: D.pos.z + 12 }, 36));          // they run north up the gully, the herd halts
          herd.forEach(c => c.stop());
          G.audio.sfx('sfx_camels_panic', { at: { x: g.H.x, z: g.H.z }, volume: 0.6 });
        } else {
          toast(G, 'r_rifle.toast.miss2', 4);
          S.drivers.forEach((D, i) => bg(D.goTo(g.H.x + (i ? 6 : -6), g.H.z - 26, { speed: 2.0, stop: 0.5 })));   // the powder scared them anyway: slower
          await pause(G, d, 2.2); herd.forEach(c => c.stop());
        }
        await pause(G, d, 2.0);
        S.drivers.forEach(D => D.setVisible(false));
        await d.talk('r_rifle.down');
      },
    },

    // ---------------------------------------------------------------------------------------------- 4. the waves on the wadi floor
    {
      id: 'r_wadi',
      enter(G, L, ctx) { stage(G, L, 'r_wadi', ctx.resumed); },
      bot(G) { return fightBot(G); },
      async run(G, L, d) {
        const g = geo(L), A = G.actors, pl = A.player, C = G.sys.combat, cam = A.cam;
        const trial = G.opts.sessionSave === 'combat';
        if (trial && G.state.practiceDrill !== 'wadi') return;
        listenFight(G, d);
        // down the sand face to the floor (a flowing start: from the crest), مسفر stays above with the matchlock
        if (!S.resumed && Math.hypot(pl.pos.x - g.foot.x, pl.pos.z - g.foot.z) > 3) {
          pl.setScripted(true);
          const shot = bg(d.cine([{ pos: p3(G, g.W.x - 9, 3.4, g.W.z + 6), look: p3(G, g.R.x - 6, 1.5, g.R.z + 6), dur: 4.5, cut: true }]));   // awaited after the walk: handled now (a beat abort mid-walk must not leave an unhandled rejection)
          const puffs = d.spawn(async d2 => { for (;;) { await d2.wait(0.35); G.sys.juice.dust({ x: pl.pos.x, z: pl.pos.z }, 0.35); } });
          await d.first({ walk: pl.moveTo(g.foot.x, g.foot.z, { speed: 3.4, stop: 0.4 }), t: d.wait(9) });
          puffs.cancel(); await shot; cam.release({ duration: 0.8 }); pl.setScripted(false);
        }
        if (S.wave === 0) {                                // walk up the floor toward the herd
          goal(G, d, 'r_wadi.obj', { at: { x: g.W.x, z: g.W.z + 2 } });
          await d.near({ x: g.W.x, z: g.W.z + 2 }, 4.5);
          d.objectiveDone();
          S.wave = 1;
        }
        for (let w = S.wave; w <= 3; w++) {
          S.wave = w;
          const foes = spawnWave(G, g, w), help = C.helpOf('r_wadi.' + w);
          const passage = w === 2 ? wadhaPassage(G, g) : null;
          if (passage) passage.stage(false);
          if (w === 3) d.bark('r_wadi.bark.2');
          await stepOut(G, d, g, foes, trial);
          if (w === 1 && help === 0) {                     // the first blade of the game: a word each, framed on both
            await d.cine([{ pos: p3(G, g.W.x + 4.2, 1.7, g.W.z + 4.6), look: p3(G, g.W.x - 0.4, 1.3, g.W.z - 1.8), dur: 1.2, cut: true }]);
            await d.talk('r_wadi.block');
            cam.release({ duration: 0.6 });
          } else if (passage) {
            toast(G, 'r_wadi.toast.two', 5);
            await d.cine([{ pos: p3(G, g.W.x + 2.6, 2.3, g.W.z + 2.8), look: p3(G, g.W.x - 0.8, 1.4, g.W.z - 5.6), dur: 1.35, cut: true }]);
            cam.release({ duration: 0.6 });
          } else if (w === 3) toast(G, 'r_wadi.toast.three', 3);
          const spec = WAVES[w - 1], log = help === 0 && spec.T ? tune(C.TIMING, spec.T) : null;
          if (log) d.onEnd(() => untune(log));
          if (!passage) goal(G, d, 'r_wadi.fight.obj', { at: () => { for (const F of foes) if (!F.out) return F.actor.root; return { x: g.W.x, z: g.W.z }; }, mark: 'never' });
          const f = C.start({ id: 'r_wadi.' + w, foes, weapon: 'sword', arena: g.arena, tutorial: w === 1 });
          const offY = G.events.on('combat:yield', () => toast(G, 'r_wadi.toast.yield', 2.6)); d.onEnd(offY);
          const { result: res, rescued } = passage ? await passage.play(d, f) : { result: await f.done };
          offY(); if (log) untune(log);
          d.objectiveDone();
          if (res.result === 'defeat') { S.retry = 'r_wadi'; await d.failAndRestart('r_wadi.fail'); }
          if (!trial && w < 3) {
            G.save.data.cp.step = w === 1 ? 'pair' : rescued ? 'rescued' : 'three';
            G.save.commit();
          }
          // the breath (5–8 s): a word, the yielded move to the rim, the herd shifts, the next ones come out
          if (w === 1) d.bark('r_wadi.bark.1');
          else if (w === 3) toast(G, 'r_wadi.toast.done', 3);
          await pause(G, d, 1.8);
          if (trial) {
            G.state.practiceDrill = await d.choice(rescued ? 'r_wadi.trial.rescued' : 'r_wadi.trial.won', [
              { key: 'practice.again', value: 'wadi' }, { key: 'ui.changeDrill', value: null }, { key: 'practice.exit', value: 'exit' },
            ]);
            return;
          }
          clearFloor(G, g);
          G.audio.sfx('sfx_camel', { at: { x: g.H.x, z: g.H.z }, volume: 0.6 });
          await pause(G, d, w === 3 ? 1.0 : 1.6);
        }
        S.wave = 4;
      },
    },

    // ---------------------------------------------------------------------------------------------- 5. the duel
    {
      id: 'r_duel',
      enter(G, L, ctx) { stage(G, L, 'r_duel', ctx.resumed); },
      bot(G) { return fightBot(G); },
      async run(G, L, d) {
        const g = geo(L), A = G.actors, pl = A.player, C = G.sys.combat, R = A.raiders, cam = A.cam;
        if (G.opts.sessionSave === 'practice') return runDuelPractice(G, g, d);
        if (G.opts.sessionSave === 'combat') return runCombatTrial(G, g, d);
        listenFight(G, d);
        const help = C.helpOf('r_duel'), spec = DUEL[Math.min(help, DUEL.length - 1)];
        // his poise is set per try (each lost try: fewer catches and charges, on top of the core's own help)
        R.remove('leader');
        const lead = R.spawn('leader', { model: 'leader', weapon: 'sword', style: 'leader', x: g.H.x + 1, z: g.H.z + 4, yaw: 0, poise: spec.poise });
        lead.lookAt(pl.actor);
        // P7 fix: when he yields, his own blade falls where the two-shot lays it — in the sand between them (one blade, its drop heard)
        lead.bladeAt = F => {
          const L0 = F.pos, D0 = pl.pos, dd = Math.hypot(L0.x - D0.x, L0.z - D0.z) || 1, ux = (L0.x - D0.x) / dd, uz = (L0.z - D0.z) / dd;
          return { x: L0.x - ux * 0.95, z: L0.z - uz * 0.95, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yawOf(ux, uz) + 1.2, Math.PI / 2 - 0.05)) };
        };
        if (!S.duelSeen) {                                 // he steps out of the herd; the others sit and watch
          S.duelSeen = true;
          bg(lead.goTo(g.duelL.x, g.duelL.z, { speed: 1.3, stop: 0.2 }));
          await d.cine([{ pos: p3(G, g.W.x - 3.6, 1.65, g.W.z + 6.5), look: p3(G, g.H.x + 0.5, 1.6, g.H.z + 8), dur: 3.2, cut: true },
            { pos: p3(G, g.W.x - 3.0, 1.6, g.W.z + 4.6), look: p3(G, g.duelL.x, 1.5, g.duelL.z), dur: 2.0 }]);
          await d.until(() => !lead.job, { timeout: 4 });
          lead.place(g.duelL.x, g.duelL.z, Math.PI * 0); lead.face(yawTo(g.duelL, pl.pos));
          await d.talk('r_duel.step');
          cam.release({ duration: 0.6 });
        } else { lead.place(g.duelL.x, g.duelL.z, yawTo(g.duelL, pl.pos)); await pause(G, d, 0.8); }
        // the duel's shape: he opens with a feint (the held breath in his wind-up — read the blade, not the glint), then fights by
        // the table; under half his poise he steps back, shouts and CHARGES — then faster wind-ups, more charges (not after two lost tries)
        const T = C.TIMING, only = k => ({ patterns: { leader: { slash: 0, double: 0, thrust: 0, hitch: 0, charge: 0, [k]: 1 } } });
        const log = tune(T, spec.T); d.onEnd(() => untune(log));
        tune(T, only('hitch'), log); S.duelStep = 'open';
        goal(G, d, 'r_duel.obj', { at: () => lead.actor.root, mark: 'never' });
        const f = C.start({ id: 'r_duel', foes: [lead], weapon: 'sword', arena: g.arena });
        const rc = T.riposte.chance.leader;
        const offC = G.events.on('combat:telegraph', e => {
          if (e.foe !== lead) return;
          if (S.duelStep === 'open') { S.duelStep = 'fight'; tune(T, spec.T, log); }
          else if (S.duelStep === 'charge' && e.kind === 'charge') { S.duelStep = 'phase2'; tune(T, spec.T, log); tune(T, PHASE2[help], log); tune(T, { riposte: { chance: { leader: rc } } }, log); }
          if (e.kind === 'charge' && !S.chargeWarned) { S.chargeWarned = true; toast(G, 'r_duel.toast.charge', 2.4); }
        });
        d.onEnd(offC);
        // the turn of the duel (not after two lost tries): under 60 % poise he steps back behind his blade and shouts — his next attack
        // is the charge (no catches, no ripostes until it comes, so it always comes); after it: faster wind-ups, more charges
        d.spawn(async d2 => {
          await d2.until(() => lead.out || lead.poise <= lead.maxPoise * 0.6);
          if (lead.out || help >= 2) return;
          if (S.duelStep === 'open') tune(T, spec.T, log);
          S.duelStep = 'charge'; tune(T, { ...only('charge'), catch: { leader: 0 }, riposte: { chance: { leader: 0 } } }, log);
          d.bark('r_duel.bark.1'); lead.guard(1.2); A.cam.shake(0.2, 0.3);
        });
        const res = await f.done;
        untune(log); offC();
        d.objectiveDone();
        if (res.result === 'defeat') { S.retry = 'r_duel'; await d.failAndRestart('r_duel.fail'); }
        // he yields by custom: the blade in the sand, «أنا في وجهك يا ولد مانع»
        await d.until(() => lead.state === 'yielded', { timeout: 3 });
        // his sword laid in the sand between them
        const L0 = lead.pos, D0 = pl.pos, ux = (L0.x - D0.x) / (Math.hypot(L0.x - D0.x, L0.z - D0.z) || 1), uz = (L0.z - D0.z) / (Math.hypot(L0.x - D0.x, L0.z - D0.z) || 1);
        const dropped = lead.wObj && lead.wObj.parent === G.scene, blade = dropped ? null : G.assets.instance('sword');   // (his own, dropped there)
        if (dropped) d.onEnd(() => { if (lead.wObj && lead.wObj.parent === G.scene) lead.wObj.visible = false; });
        if (blade) { blade.rotation.set(0, yawOf(ux, uz) + 1.2, Math.PI / 2 - 0.05); const bx = L0.x - ux * 0.95, bz = L0.z - uz * 0.95; blade.position.set(bx, gy(G, bx, bz) + 0.025, bz); G.scene.add(blade); d.onEnd(() => G.scene.remove(blade)); }
        await pause(G, d, 0.5);
        // a side two-shot first (both in profile: Dhari standing over him, the leader on his knees, the blade in the sand between
        // them) on the side the camera already is (no flip), then his face for the words
        const mx = (L0.x + D0.x) / 2, mz = (L0.z + D0.z) / 2, cs = (G.camera.position.x - mx) * -uz + (G.camera.position.z - mz) * ux >= 0 ? 1 : -1;
        const tx = mx - uz * cs * 4.4 - ux * 0.6, tz = mz + ux * cs * 4.4 - uz * 0.6;
        const ots = { pos: [tx, Math.max(gy(G, tx, tz), gy(G, mx, mz)) + 1.4, tz], look: [mx + ux * 0.35, gy(G, mx, mz) + 0.9, mz + uz * 0.35], dur: 2.4, cut: true };
        const face = cam.faceShot ? cam.faceShot(lead.actor, { px: 40, ny: 0.15 }) : null;
        const shots = d.spawn(async d2 => { await d2.cine(face ? [ots, { pos: face.pos, look: face.look, fov: face.fov, dur: 0.02, cut: true }] : [ots]); });
        await d.talk('r_duel.yield');
        shots.cancel();
        const v = await d.choice('r_duel.ask', [{ key: 'r_duel.choice.spare', value: 'spare', confirm: true }, { key: 'r_duel.choice.ransom', value: 'ransom', confirm: true }]);
        d.flag('raid', v);
        // review: no haybah write here — ch5's c5_words derives the verdict from `raid` (a replay must not add +1 again)
        await d.talk(v === 'spare' ? 'r_duel.spare' : 'r_duel.ransom');
        cam.release({ duration: 0.8 });
        // they go up the gully on foot, empty-handed (spared: he rides his own camel; ransom: it stays with the herd)
        const out = { x: g.H.x + 8, z: g.H.z - 30 };
        for (const F of R.all) { if (F === lead || F.id[0] !== 'w') continue; F.state = 'idle'; F.actor.play('idle', { fade: 0.4 }); bg(F.goTo(out.x + (G.vrng.next() - 0.5) * 6, out.z, { speed: 1.6 })); }
        lead.state = 'idle'; lead.actor.play('idle', { fade: 0.4 });
        const lc = A.camels.get('lcamel');
        if (v === 'spare' && lc) { lead.actor.sitOn(lc.saddle); lead.actor.root.position.set(0, 0, 0); lead.actor.play('ride', { fade: 0.3 }); bg(lc.goTo(out.x, out.z - 6, { speed: 1.8, stop: 1 })); }
        else bg(lead.goTo(out.x, out.z - 4, { speed: 1.5 }));
        await pause(G, d, 2.5);
      },
    },

    // ---------------------------------------------------------------------------------------------- 6. the return
    {
      id: 'r_return',
      enter(G, L, ctx) { stage(G, L, 'r_return', ctx.resumed); },
      async run(G, L, d) {
        const g = geo(L), A = G.actors, pl = A.player, cam = A.cam, R = A.raiders, N = A.npcs, Cm = A.camels, CV = A.caravan, mis = N.get('misfer');
        // الوضحا knows his voice: she comes, he mounts her
        const wad = Cm.get('wadha');
        toast(G, 'r_return.toast.wadha', 3.6);
        bg(wad.goTo(pl.pos.x + 2.2, pl.pos.z - 2.2, { speed: 1.4, stop: 1.2 }));
        goal(G, d, 'r_return.obj', { at: wad.root });
        await use(G, d, { id: 'wadha', at: wad.root, label: 'r_return.label.mount', radius: 3.2 });
        d.objectiveDone();
        await pl.mount(wad);
        // the herd strings out behind her (a cut), مسفر rides at the back
        await d.fade(true, 0.5);
        const tints = [TINT.camelA, ...HERD.slice(1).map(h => h[1])]; if (d.flags.raid === 'ransom') tints.push(LCAMEL);
        for (const h of HERD.slice(1)) if (Cm.get(h[0])) Cm.remove(h[0]);
        for (const id of ['camelA', 'lcamel']) if (Cm.get(id)) Cm.remove(id);
        R.clear();
        pl.teleport(g.W.x, g.W.z + 2, yawTo(g.W, g.mouth));
        CV.form({ lead: wad, camels: tints.length, tints, walkers: [] }); CV.follow(true);
        d.onEnd(() => CV.clear());
        const pace = pl.limit('herd', { speed: 2.6 }); d.onEnd(() => pace.remove());       // the herd's pace: a gallop would leave the string behind
        const cb = Cm.get('camelB'); if (cb && mis) { cb.place(g.W.x + 3, g.W.z - 6, Math.PI); riderOn(G, mis, cb); cb.follow(wad, { dist: 7, speed: 3.2 }); }
        await d.fade(false, 0.6);
        goal(G, d, 'r_return.home.obj', { at: g.mouth });
        d.spawn(async d2 => { await d2.wait(G.state.fastText ? 0.05 : 6); d.bark('r_return.bark.1'); });
        await d.near(g.mouth, 12);
        // a cut to the camp: Mani hears the bells before anyone sees them
        await d.fade(true, 0.6);
        const H0 = g.home, fy = yawTo(H0, g.F), ex = H0.x + 26, ez = H0.z - 9;
        pl.teleport(ex, ez, yawTo({ x: ex, z: ez }, g.F)); CV.form({ lead: wad, camels: tints.length, tints, walkers: [] }); CV.follow(true);
        if (cb) { cb.place(ex + 6, ez - 4, fy); cb.follow(wad, { dist: 7, speed: 3.2 }); }
        const mani = N.get('mani'), fuh = N.get('fuhaid');
        if (mani) { mani.lookAtPlayer(false); mani.place(g.mani.x, g.mani.z, yawTo(g.mani, g.F) + Math.PI); }
        await d.fade(false, 0.6);
        const sx = ex - g.mani.x, sz = ez - g.mani.z, sl = Math.hypot(sx, sz) || 1, ax = sx / sl, az = sz / sl;
        await d.cine([{ pos: p3(G, g.mani.x + ax * 2.4 - az * 1.5, 1.55, g.mani.z + az * 2.4 + ax * 1.5), look: p3(G, g.mani.x, 1.5, g.mani.z), dur: 1.2, cut: true }]);
        if (mani) { mani.actor.lookAt({ x: ex, y: gy(G, ex, ez) + 2, z: ez }); mani.actor.face(yawTo(g.mani, { x: ex, z: ez }), 1.4); }
        G.audio.sfx('sfx_bell_1', { at: wad.pos, ref: 29, volume: 0.6 });   // Mani recognises her distant bell on the cut
        await d.talk('r_return.bells');
        if (fuh) { fuh.lookAtPlayer(true); bg(fuh.goTo(g.F.x + 12, g.F.z - 2, { speed: 3.6 })); }
        cam.release({ duration: 1.0 });
        // the last stretch: الوضحا first, her bell, the herd behind
        goal(G, d, 'r_return.home.obj', { at: g.F });
        await d.near(g.F, 13);
        d.objectiveDone();
        CV.halt(); if (cb) cb.stop();
        G.audio.sfx('music_victory', { volume: 0.85 });
        // the arrival: الوضحا first with her bell, the herd strung out behind her (a wide shot from the camp side)
        const wp = wad.pos, ux = Math.sin(yawTo(g.F, wp)), uz = Math.cos(yawTo(g.F, wp));
        await d.cine([{ pos: p3(G, wp.x - ux * 6.5 + uz * 4.2, 1.9, wp.z - uz * 6.5 - ux * 4.2), look: p3(G, wp.x + ux * 5, 1.5, wp.z + uz * 5), dur: 2.8, cut: true }]);
        cam.release({ duration: 0.8 });
        await pl.dismount();
        if (mani) { mani.lookAtPlayer(true); mani.actor.lookAt(null); }
        await d.talk('r_return.home');
        await d.talk(d.flags.raid === 'ransom' ? 'r_return.ransom' : 'r_return.spare');
        await pause(G, d, 1.0);
        await d.card('r_end', { seconds: 5 });
      },
    },
  ],
};

// the warning shot of r_pursuit (danger you feel, never a fail): a raider on the ridge, the duck prompt (steady.brace), the ball
async function warningShot(G, L, d) {
  const g = geo(L), pl = G.actors.player, R = G.actors.raiders, cam = G.actors.cam;
  const sh = R.spawn('shooter', { model: 'raider', weapon: 'rifle', x: g.shooter.x, z: g.shooter.z, yaw: yawTo(g.shooter, pl.pos), tint: RT[1] });
  sh.setVisible(true); sh.aimAt(pl.actor);
  if (S.ridePrompt) { S.ridePrompt.cancel(); S.ridePrompt = null; }
  d.bark('r_pursuit.bark.2');
  // a cut to him first (danger you see before you duck): low on the slope below the crest, he stands against the sky, matchlock up
  const S0 = sh.pos, toP = yawTo(S0, pl.pos), cx = S0.x + Math.sin(toP) * 6.5 + Math.cos(toP) * 2.6, cz = S0.z + Math.cos(toP) * 6.5 - Math.sin(toP) * 2.6;
  await d.cine([{ pos: [cx, Math.min(gy(G, cx, cz) + 1.1, S0.y + 0.4), cz], look: [S0.x, S0.y + 1.35, S0.z], dur: 1.3, cut: true, fov: 42 }]);
  cam.release({ duration: 0.25 });
  const head = new THREE.Vector3(); cam.softLock(() => head.copy(sh.pos).setY(sh.pos.y + 1.5), { shoulder: 0.9 }); d.onEnd(() => cam.softLock(null));
  cam.setFov(44, 0.3); d.onEnd(() => cam.setFov(null, 0.6));
  prompt(G, 'r_pursuit.prompt.duck');
  const impactAt = G.state.fastText ? 0.05 : 1.7, brace = G.sys.steady.brace({ impactAt });
  d.spawn(async d2 => {
    await d2.wait(impactAt);
    sh.fire({ x: pl.pos.x + Math.sin(pl.yaw) * 3.5, z: pl.pos.z + Math.cos(pl.yaw) * 3.5 });
    cam.shake(0.35, 0.45);
  });
  const ok = await brace;
  prompt(G, null); cam.softLock(null); cam.setFov(null, 0.6);
  if (ok) toast(G, 'r_pursuit.toast.ducked', 3);
  else { toast(G, 'r_pursuit.toast.close', 3); const lim = pl.limit('startle', { speedMul: 0.35 }); d.onEnd(() => lim.remove()); await pause(G, d, 1.4); lim.remove(); }
  await pause(G, d, 0.6);
  sh.aimAt(null); bg(sh.flee(pl.pos, 40));
  toast(G, 'r_pursuit.toast.warn', 3.5);
}
