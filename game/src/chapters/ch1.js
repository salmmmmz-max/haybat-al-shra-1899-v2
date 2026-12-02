/**
 * Chapter 1 «الوضحا» — L1 «المراح», dawn → morning (brief P2-OPENING Part B · docs/EXCITEMENT.md §2). Target 6–8 min.
 * The incident: at dawn الوضحا breaks her hobble (a wolf prowled the pen); Dhari chases her over the ridge, follows her trail before
 * the wind erases it, drives a lone wolf off her on a rocky ledge with his staff, calms her, gallops home; the Sheikh pulls black mud
 * from the well and the family decides to leave tonight. The lessons of the old chapter, each taught INSIDE the action, one at a time:
 *   c1_scream  move · the context button (inspect the snapped hobble; wolf prints beside it) · look (فهيد points: she is on the crest)
 *   c1_chase   run (she bolts along the crest and drops over it; the wind rises)
 *   c1_trail   الفراسة on tracks against the wind: the trail erodes from the far end (tracks.erode) — a race he can win (on her line
 *              at a run he reaches the sheltered prints first); the eye brightens the NEAR prints; the fork — her deep paired prints
 *              vs a wolf's single line (it dies on the gravel: the time lost lets the wind win; the grandfather's line); if the wind
 *              wins, a fresh dropping and a broken twig give the line back (slower, never a fail)
 *   c1_ridge   the first fight: the staff against a lone wolf (wolves.duel: it turns on him from where it circled her; swing at the leap)
 *   c1_calm    الثبات with real wobble: she pulls, the view is yanked off her and the ring slips back; she kneels; mount
 *   c1_ride    galloping home (speed camera); the crest reveals the four tents; into the camp at a walk; فهيد runs out
 *   c1_mud     the Sheikh pulls the bucket (his hands, the rope and the bucket in one frame): black mud; the green on her muzzle;
 *              the council at the fire «شدّوا. نرحل الليلة»; card c1_end
 * Seeds kept: the القطا line (ch4), sawWolfPrint (inspecting the wolf's print at the fork, by the gravel — ch3: «اللي شفتها عند الحصا»).
 * Text: story.ar.js keys c1_* (never Arabic here). Places: levels.js L1 pois. Pace marks: G.events 'pace' (tools/deadtime.cjs).
 */
import STRINGS from '../content/story/c1.ar.js';   // p5_smooth S4: this chapter's lines and text ride in its chunk
import * as THREE from 'three';
import { LEVELS } from './levels.js';
import { at, yawTo, toast, prompt as showPrompt, hud, goal, use, music, pause } from './kit.js';
import { pointOf, yawOf, clamp, lerp, wrapPi } from '../core/math.js';
import { createQuadruped, animalModule } from '../actors/quadruped.js';
import { SPEEDS } from '../actors/player.js';
import { createQte } from '../systems/qte.js';   // p6_motion: installed in setup (the close-quarters QTE left the boot)

const ORDER = ['c1_scream', 'c1_chase', 'c1_trail', 'c1_ridge', 'c1_calm', 'c1_ride', 'c1_mud'];

// The skinned wolf can backstep with a shoulder toward Wadha. Flipping its heading at the end
// of the arc rotates its body about a planted paw while its ground speed is zero.
export function ridgeWolfHeading(arc, phase, skinned) {
  return -arc + (skinned ? -1.4 : Math.sign(Math.cos(phase)) * 0.9);
}
const RIDGE_START_ARC = 0.75, RIDGE_RADIUS = 3.1;
export function stageRidgeWolf(body, ledge) {
  const start = { x: ledge.x + Math.sin(RIDGE_START_ARC) * RIDGE_RADIUS, z: ledge.z - Math.cos(RIDGE_START_ARC) * RIDGE_RADIUS };
  if (body) {
    body.setVisible(true); // showing a pooled wolf resets its previous owner's pose
    body.place(start.x, start.z, body.hero ? ridgeWolfHeading(RIDGE_START_ARC, 0, true) : 0);
    if (body.pose) free(body.pose('crouch', { duration: 0.4 }));
  }
  return start;
}
const WADHA_TINT = 0xf2ead8;
// the wind on her trail (tracks.erode): the front starts SHELTER m short of the ledge (her last stretch lies in the lee of the dune
// shoulder) after ERODE_DELAY s and eats back toward him at ERODE_RATE m/s. A race he can win: when the front meets him within LOST_GAP
// m of the sheltered prints he crosses the gap to them (c1_beatwind); further back the trail is lost (a dropping and a twig give it
// back). Tuned on the playtest driver (her line at a run, ~4.6 m/s with the fork): he reaches the shelter's edge ~8 s before the
// front; the wolf's line (~14 s) or a dawdle loses the race. Gusts every GUST_EVERY s make the rising wind felt (HUD, sound).
const ERODE_RATE = 0.48, ERODE_DELAY = 3, SHELTER = 40, LOST_GAP = 18, NEAR = 6, GUST_FIRST = 7, GUST_EVERY = 11;
const PULLS = [0.22, 0.5, 0.78];           // c1_calm: she pulls when the ring reaches these (her head — the target — yanked aside PULL_S)
const PULL_S = 0.45;

// ------------------------------------------------------------------------------------------------ small helpers
const free = p => { if (p && p.catch) p.catch(() => {}); return p; };
const player = G => G.actors.player;
// Optional instruction copy is supplied by each entry. The guest learns through the actions and two delayed hints.
function prompt(G, key) { if (!key || !G.sys.world || key === 'c1_scream.label.skip') showPrompt(G, key); }
const pdist = (G, p) => { const q = player(G).pos, t = pointOf(p); return Math.hypot(q.x - t.x, q.z - t.z); };
const hAt = (G, x, z) => G.world.terrain.heightAt(x, z);
const P3 = (G, x, z, h) => [x, hAt(G, x, z) + h, z];
/** Catmull-Rom through points, ~`step` m between samples (authored, hand-weighted tracks) */
function spline(pts, step = 3) {
  const out = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    const k = Math.max(2, Math.round(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step));
    for (let j = 0; j < k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ x: pts[n - 1].x, z: pts[n - 1].z });
  return out;
}

/** every authored place of the chapter (all derived from levels.js pois) */
function places(L) {
  const P = k => L.poi(k);
  const fork = P('fork'), ledge = P('ledge'), dead = P('deadEnd'), drop = P('drop'), trail = P('trail');
  // her trail: from where she went over the crest, down the far slope, across the flat to the fork, up the dune shoulder to the ledge
  const spin = P('spin');
  // her panic run: down the ridge into the eastern basin, round the gravel flat's east and south side (the gravel round (72, 98)
  // holds no print — the wolf's line dies there), west along its south edge and up the dune shoulder to the ledge (~210 m)
  const T = spline([{ x: drop.x, z: drop.z + 1.5 }, trail, { x: 96, z: 70 }, { x: spin.x - 1, z: spin.z - 2 }, { x: 108, z: 104 }, { x: 104, z: 122 }, fork,
    { x: 80, z: 142 }, { x: 64, z: 148 }, { x: 48, z: 150 }, { x: 32, z: 150 }, { x: 18, z: 148 }, { x: 8.6, z: 148.4 }, { x: ledge.x + 2.5, z: ledge.z - 3.5 }], 2.5);
  // where she spun round (the wolf came close): a tight loop of her prints beside the line, the wolf's few steps toward it
  const SPIN = spline([{ x: spin.x - 1, z: spin.z - 2 }, { x: spin.x + 1.5, z: spin.z - 1.2 }, { x: spin.x + 2, z: spin.z + 1.2 }, { x: spin.x, z: spin.z + 2.2 }, { x: spin.x - 2, z: spin.z + 0.6 }, { x: spin.x - 1.2, z: spin.z - 1.6 }], 1);
  const SPINW = spline([{ x: spin.x + 9, z: spin.z + 4 }, { x: spin.x + 6, z: spin.z + 2.5 }, { x: spin.x + 3.6, z: spin.z + 1.4 }], 1);
  // the wolf's line: from the south-east across her trail at the fork, north-west onto the gravel where it dies
  const WL = spline([{ x: 108, z: 146 }, { x: 101, z: 140 }, fork, { x: 88, z: 126 }, dead], 2);
  // the wolf stalking her up to the ledge: its line comes in from the north and runs over hers
  const STALK = spline([{ x: 12, z: 128 }, { x: 14, z: 138 }, { x: 13, z: 147.6 }, { x: 6, z: 148.8 }, { x: 1.2, z: 149.8 }], 1.5);
  // the wolf that circled the pen in the night: a loop of prints round the hobble
  const rope = P('rope');
  const PEN = spline([{ x: rope.x - 7, z: rope.z + 6 }, { x: rope.x - 2.5, z: rope.z + 3 }, { x: rope.x + 1.2, z: rope.z + 1.6 }, { x: rope.x + 4, z: rope.z + 4.5 }, { x: rope.x + 9, z: rope.z + 6 }], 1);
  return {
    spawn: P('spawn'), well: P('well'), pen: P('pen'), gate: P('gate'), rope, sight: P('sight'), drop, trail, fork, dead, ledge,
    crestHome: P('crestHome'), home: P('home'), fire: P('fire'), green: P('green'), spin, T, WL, PEN, SPIN, SPINW, STALK,
    // her run along the crest (c1_chase): she keeps ahead of him and goes over at `drop`
    CH: [P('sight'), { x: 33, z: 60 }, { x: 42, z: 56.5 }, { x: 51, z: 53 }, { x: 60, z: 49.5 }, { x: 68, z: 46.5 }, drop],
    // the rocks that corner her (two outcrops: behind her and on her right)
    rockA: { x: ledge.x - 7.5, z: ledge.z + 3.5 }, rockB: { x: ledge.x + 4.5, z: ledge.z + 8.5 },
    sheikhWell: { x: 8.0, z: 4.0 },                 // the Sheikh at the well's north side, under the pulley (the rope over it to his hands)
    moudi: { x: -14.5, z: -3 }, misfer: { x: -3, z: 14.5 }, fuhaid0: { x: 3.5, z: 17 }, hwar: { x: 1.5, z: 22 },
    fuhaidOut: { x: 9, z: 36 },                     // where فهيد runs out to meet her (c1_ride)
    // the council at the fire (c1_mud): seated in a ring on the far side, Dhari's place on the near side
    ring: { mani: { x: -1.8, z: -8.2 }, misfer: { x: 1.9, z: -8.0 }, moudi: { x: -2.6, z: -4.6 }, fuhaid: { x: 2.7, z: -4.4 }, dhari: { x: 0.4, z: -2.7 } },
  };
}

// ------------------------------------------------------------------------------------------------ actor helpers
/** get-or-spawn a character and place him (never re-spawns) */
function put(G, id, model, p, yaw = 0, clip = 'idle', opts = {}) {
  const N = G.actors.npcs;
  const n = N.get(id) || N.spawn(id, model, { x: p.x, z: p.z, yaw, ...opts });
  n.stop(); n.lookAtPlayer(false); n.place(p.x, p.z, yaw); n.play(clip);
  return n;
}
function putCamel(G, id, p, yaw, opts = {}) {
  const C = G.actors.camels;
  const c = C.get(id) || C.spawn(id, { x: p.x, z: p.z, yaw, ...opts });
  if (!c.ridden) { c.stop(); c.place(p.x, p.z, yaw); }
  return c;
}
/** fire-and-forget walk: the promise rejects with BeatAbort when the beat ends, which nobody awaits */
const go = (who, x, z, o) => free(who.goTo(x, z, o));
const wadhaOf = G => G.actors.camels.get('wadha');
/** walk an npc (or camel) somewhere with a timeout; teleport the rest of the way if it dawdles */
async function walk(G, d, who, p, { speed = 2, max = 14, stop = 0.5 } = {}) {
  const t = who.goTo(p.x, p.z, { speed, stop });
  await d.first({ arrived: t, late: d.wait(G.state.fastText ? 0.25 : max) });
  if (Math.hypot(who.pos.x - p.x, who.pos.z - p.z) > stop + 1.5) { who.stop(); who.place(p.x, p.z, who.yaw); }
}
/** F02: the riding beats count only once Dhari really sits on her — a cancelled mount is redone, never a lesson on foot */
async function seated(G, d, w) {
  const pl = player(G), ok = () => pl.mounted === w && pl.mode === 'mounted';
  while (!ok()) {
    if (!pl.mounted) free(pl.mount(w));                      // no-op while a mount is already running
    await d.until(ok, { timeout: 8 });
  }
  if (!w.ridden) w.ridden = true;
}
/** ease the camera onto a target (no-op until camera.js provides frame) */
function frame(G, target, duration = 1) { const c = G.actors.cam; if (c.frame && target) free(c.frame(target, { duration })); }
/** Dhari kneels to read the ground (scripted for a moment) */
async function kneel(G, d, s = 1.2) {
  const pl = player(G);
  pl.setScripted(true);
  try { pl.actor.play('kneel', { fade: 0.2 }); await pause(G, d, s); pl.actor.play('idle', { fade: 0.25 }); }
  finally { pl.setScripted(false); }
}
/** let go of the camera at the end of a cinematic and tell the camera where the hero is */
function giveBackCamera(G, dur = 1) { const c = G.actors.cam; if (c.snap) c.snap(); c.release({ duration: dur }); }
const pace = (G, kind, id) => G.events.emit('pace', { kind, id });
/** one reused point for the live look targets of cinematics (the camera reads them every frame) */
const _v3 = [0, 0, 0], v3 = (x, y, z) => { _v3[0] = x; _v3[1] = y; _v3[2] = z; return _v3; };
const aheadPt = { x: 0, z: 0 };
/** the calf calls for its mother now and then */
function calfCalls(G, d) {
  d.spawn(async d2 => { for (;;) { await d2.wait(7 + G.vrng.next() * 5); const c = G.actors.camels.get('hwar'); if (c && c.root.visible) G.audio.sfx('sfx_calf', { at: c.pos, volume: 0.7 }); } });
}

// ------------------------------------------------------------------------------------------------ level-lifetime staging objects
// made once at level setup (LEAN: nothing lazily on first use): the ridge wolf's body, the well's rope and bucket, the sand drift
let wolfBody = null, rig = null, drift = null, calmProxy = null;

/** the rope over the well's crossbar to the Sheikh's hands and down into the shaft, the bucket on its end (c1_mud) */
function makeRig(G, L) {
  const ropeMat = G.shade.patch(new THREE.MeshLambertMaterial({ color: 0xc4a679 }));   // pale hemp: it reads against the dark posts
  const unit = new THREE.CylinderGeometry(0.028, 0.028, 1, 5); unit.translate(0, 0.5, 0);
  const seg = () => { const m = new THREE.Mesh(unit, ropeMat); m.visible = false; m.frustumCulled = false; G.scene.add(m); return m; };
  const toHands = seg(), down = seg();
  const bucket = G.world.props.make('bucket'); bucket.visible = false; G.scene.add(bucket);
  const mud = new THREE.Mesh(new THREE.CircleGeometry(0.105, 10).rotateX(-Math.PI / 2), G.shade.patch(new THREE.MeshLambertMaterial({ color: 0x1d140d })));
  mud.position.y = -0.095; mud.visible = false; bucket.add(mud);
  const w = L.poi('well'), top = new THREE.Vector3(w.x, hAt(G, w.x, w.z) + 2.25, w.z);   // the crossbar's middle (well model 2.6 m)
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3();
  const span = (m, a, b) => { _dir.subVectors(b, a); const l = _dir.length(); m.position.copy(a); m.scale.set(1, Math.max(0.01, l), 1); m.quaternion.setFromUnitVectors(_up, _dir.normalize()); };
  const R = {
    top, bucket, mud, mouthY: hAt(G, w.x, w.z) + 0.95,
    /** k = 0 bucket deep in the shaft · 1 bucket at the lip (hands = the Sheikh's grip point, world) */
    set(k, hands) {
      toHands.visible = down.visible = bucket.visible = true;
      const by = lerp(R.mouthY - 0.75, R.mouthY + 0.32, k);         // (it comes up into view at once: the shaft is filmed from above)
      bucket.position.set(w.x + 0.05, by, w.z); bucket.rotation.y = 0.4;
      _a.copy(top); _b.set(w.x + 0.05, by + 0.03, w.z); span(down, _a, _b);
      span(toHands, top, hands);
    },
    hide() { toHands.visible = down.visible = bucket.visible = false; mud.visible = false; },
    remove() { for (const m of [toHands, down, bucket]) G.scene.remove(m); unit.dispose(); ropeMat.dispose(); mud.geometry.dispose(); mud.material.dispose(); },
  };
  return R;
}

/** sand streaming over her trail at the erosion front: one small Points cloud blown downwind across the prints */
function makeDrift(G) {
  const N = 64, pos = new Float32Array(N * 3), life = new Float32Array(N), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  const mat = G.shade.patch(new THREE.PointsMaterial({ color: 0xf2dcae, size: 0.16, sizeAttenuation: true, transparent: true, opacity: 0.7, depthWrite: false }));
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 50; pts.visible = false; G.scene.add(pts);
  for (let i = 0; i < N; i++) { life[i] = G.vrng.next(); pos[i * 3 + 1] = -100; }
  const at = { x: 0, z: 0 }; let on = false;
  return {
    set(p, b) { on = !!b; pts.visible = on; if (p) { at.x = p.x; at.z = p.z; } },
    update(dt) {
      if (!on) return;
      const wd = G.world.weather.wind, wx = wd.x || 0.9, wz = wd.z || 0.3, sp = 2.2 + 3 * (wd.strength || 0.4);
      for (let i = 0; i < N; i++) {
        life[i] += dt * (0.7 + (i % 5) * 0.12);
        if (life[i] >= 1) {                                    // respawn upwind of the front, across the trail
          life[i] = 0; const a = (G.vrng.next() - 0.5) * 5, b = G.vrng.next() * 3, tall = i % 3 === 0;
          pos[i * 3] = at.x - wx * b - wz * a; pos[i * 3 + 2] = at.z - wz * b + wx * a; pos[i * 3 + 1] = hAt(G, pos[i * 3], pos[i * 3 + 2]) + 0.05 + G.vrng.next() * (tall ? 1.6 : 0.4);
        } else { pos[i * 3] += wx * sp * dt; pos[i * 3 + 2] += wz * sp * dt; pos[i * 3 + 1] += (Math.sin(life[i] * 9 + i) * 0.5 + (i % 3 === 0 ? 0.35 : -0.1)) * dt; }
      }
      geo.attributes.position.needsUpdate = true;
    },
    remove() { G.scene.remove(pts); geo.dispose(); mat.dispose(); },
  };
}

// ------------------------------------------------------------------------------------------------ staging (one table, every beat)
function stage(G, L, id, resumed, resumeRideOnFoot = false) {
  const i = ORDER.indexOf(id), p = places(L), pl = player(G), A = G.actors, W = G.world;
  // sky, weather, HUD, senses, sound
  W.sky.setPreset(i <= 1 ? 'dawn' : 'morning', { duration: resumed ? 0 : id === 'c1_trail' ? 40 : 0 });
  if (resumed || i >= 3) { W.weather.setWind(250, i >= 2 && i <= 3 ? 0.62 : 0.28); W.weather.setDust(i >= 2 && i <= 3 ? 0.5 : 0.22, { duration: 0 }); }
  W.weather.storm(0, { duration: 0 });
  prompt(G, null);
  hud(G, { eye: i >= 2 });                         // the eye appears with her trail (c1_trail)
  G.sys.firasa.setAllowed(i >= 2); G.sys.firasa.setRange(45);
  if (L.fires && L.fires.camp) L.fires.camp.setLit(true);
  if (i <= 0) music(G, null, 1); else if (i <= 3) music(G, 'music_chase', i === 1 ? 1.2 : 2.5); else if (i === 4) music(G, null, 2); else music(G, 'music_march', 2.5);
  if (pl.equip) pl.equip(i >= 1 && i <= 4 ? 'staff' : null);   // he snatches his herding stick as he runs (c1_chase) — the ridge fight is with it
  if (drift) drift.set(null, false);
  rigState.on = false; if (rig) rig.hide();
  if (wolfBody) wolfBody.setVisible(false);

  // tracks the beat needs (owned by the beat)
  if (i <= 1) G.sys.tracks.add({ id: 'penwolf', points: p.PEN, kind: 'wolf', fresh: 0.8, spacing: 0.9, gold: false });

  // الوضحا: gone before the crest (c1_scream: she appears only when فهيد points), at the ledge from the end of the trail, ridden home
  const wp = i <= 1 ? p.sight : i <= 4 ? p.ledge : i === 5 ? { x: p.ledge.x + 2, z: p.ledge.z - 3 } : p.home;
  const wy = i <= 1 ? yawTo(p.sight, p.drop) : i <= 4 ? yawTo(p.ledge, { x: p.ledge.x + 6, z: p.ledge.z - 6 }) : i === 5 ? yawTo(wp, p.crestHome) : yawTo(p.home, p.sheikhWell);
  const wadha = putCamel(G, 'wadha', wp, wy, { tint: WADHA_TINT });
  if (wadha.setVisible) wadha.setVisible(i === 1 || i >= 3);
  if (i <= 4 && wadha.kneeling && pl.mounted !== wadha) free(wadha.pose('rise', { duration: 0.01 }));
  putCamel(G, 'hwar', p.hwar, 0.6, { scale: 0.55, tint: 0xd8bf98 });

  if (!resumed) return;

  // ---- cold start: place everybody and the hero
  const council = i === 6;
  put(G, 'mani', 'mani', p.sheikhWell, i <= 1 ? yawTo(p.sheikhWell, p.pen) : yawTo(p.sheikhWell, p.well));
  put(G, 'misfer', 'misfer', p.misfer, yawTo(p.misfer, p.pen));
  put(G, 'moudi', 'moudi', p.moudi, Math.PI / 2, council ? 'idle' : 'sit');
  put(G, 'fuhaid', 'fuhaid', i === 6 ? { x: 9.5, z: 9 } : p.fuhaid0, 0);
  if (council) { G.actors.npcs.get('misfer').place(4.6, 9.5, yawTo({ x: 4.6, z: 9.5 }, p.well)); G.actors.npcs.get('moudi').place(3.4, 7.6, yawTo({ x: 3.4, z: 7.6 }, p.well)); }

  const start = {
    c1_scream: { x: p.spawn.x + 1.5, z: p.spawn.z, yaw: yawTo(p.spawn, p.pen) },
    c1_chase: { x: p.rope.x - 1.5, z: p.rope.z - 1.2, yaw: yawTo(p.rope, p.sight) },
    c1_trail: { x: p.drop.x - 0.5, z: p.drop.z - 1.5, yaw: yawTo(p.drop, p.trail) },
    c1_ridge: { x: p.ledge.x + 11, z: p.ledge.z - 9, yaw: yawTo({ x: p.ledge.x + 11, z: p.ledge.z - 9 }, p.ledge) },
    c1_calm: { x: p.ledge.x + 5.5, z: p.ledge.z - 4.5, yaw: yawTo({ x: p.ledge.x + 5.5, z: p.ledge.z - 4.5 }, p.ledge) },
    c1_ride: { x: p.ledge.x + 2, z: p.ledge.z - 3, yaw: yawTo({ x: p.ledge.x + 2, z: p.ledge.z - 3 }, p.crestHome) },   // facing home (the ride frames the crest)
    c1_mud: { x: p.home.x + 6, z: p.home.z + 12, yaw: yawTo({ x: p.home.x + 6, z: p.home.z + 12 }, p.sheikhWell) },
  }[id];
  if (resumeRideOnFoot) return;   // the guest's world checkpoint restores both Wadha and her rider, on foot, before remount
  const wantMount = id === 'c1_ride' || id === 'c1_mud';
  const place = () => {
    if (wantMount) wadha.place(start.x, start.z, start.yaw);
    pl.teleport(start.x, start.z, start.yaw); if (A.cam.snap) A.cam.snap();
  };
  const mounted = pl.mounted;
  if (mounted && !(wantMount && mounted === wadha)) { pl.dismount().then(place, () => {}); }      // a cold restart while riding
  else { if (!mounted) place(); }
  if (wantMount && !pl.mounted) { place(); free(pl.mount(wadha)); }
}

// ------------------------------------------------------------------------------------------------ test bots (one per beat)
/** the current target the bots walk to (beats keep it updated; the objectives carry the same point for the driver) */
const botAim = { x: 0, z: 0, on: false };
let botWarpAt = -9;
/** warp next to botAim (fast tests), then let the default hold-interact / eye cycle run */
function warpBot(G) {
  if (!botAim.on || G.time.now - botWarpAt < 0.5 || G.state.mode !== 'play') return false;
  const pl = player(G), dx = botAim.x - pl.pos.x, dz = botAim.z - pl.pos.z, dist = Math.hypot(dx, dz);
  if (dist > 2.2) { const k = (dist - 1.6) / dist; pl.teleport(pl.pos.x + dx * k, pl.pos.z + dz * k, yawOf(dx, dz)); if (G.actors.cam.snap) G.actors.cam.snap(); botWarpAt = G.time.now; }
  return false;
}
const aimAt = (d, key, p, opts = {}) => { botAim.x = p.x; botAim.z = p.z; botAim.on = true; goal(d, key, { at: botAim, ...opts }); };
/** c1_trail's live state (the bot takes her line at the fork; tests read it: O-04 — won: he beat the wind, lost: the wind won) */
const trailState = { stage: '', tr: null, wolf: null, aFork: 0, won: false, lost: false };
const aimDone = d => { botAim.on = false; d.objectiveDone(); };

// ------------------------------------------------------------------------------------------------ the beats
const BEATS = {
  // ---------------------------------------------------------------------------------------------- 1 the scream
  async c1_scream(G, L, d) {
    const p = places(L), pl = player(G), N = G.actors.npcs, cam = G.actors.cam, fast = !!G.state.fastText;
    const fuhaid = N.get('fuhaid'), moudi = N.get('moudi'), mani = N.get('mani'), w = wadhaOf(G);
    if (w.setVisible) w.setVisible(false);
    calfCalls(G, d);
    // black: the chapter card, then fade in on فهيد running from the pen, shouting
    await d.fade(true, 0);
    if (!G.sys.world) await d.card('c1', { seconds: 2.6 });
    d.fade(false, 1.0);
    fuhaid.place(p.fuhaid0.x, p.fuhaid0.z, yawTo(p.fuhaid0, pl.pos));
    const run = fuhaid.goTo(pl.pos.x + 2.2, pl.pos.z + 1.0, { speed: 4.2, stop: 0.6 }); free(run);
    pace(G, 'surprise', 'c1_scream');
    prompt(G, 'c1_scream.label.skip');                              // the cinematic's «تجاوز» chip (a tap fast-forwards it) …
    d.spawn(async d2 => { await d2.wait(fast ? 0.01 : 3.0); prompt(G, null); });   // … gone before the last shot (never into play)
    const fz = () => v3(fuhaid.pos.x, fuhaid.pos.y + 1.0, fuhaid.pos.z);
    d.spawn(async d2 => { await d2.wait(fast ? 0.01 : 0.7); d2.bark('c1_scream.bark.1', 3.4); G.audio.sfx('sfx_calf', { at: p.hwar, volume: 0.8 }); });
    await d.cine([
      { pos: P3(G, pl.pos.x + 2.2, pl.pos.z - 2.6, 1.15), look: fz, dur: 0.02, cut: true, fov: 46 },
      { pos: P3(G, pl.pos.x + 1.6, pl.pos.z - 2.9, 1.25), look: fz, dur: 3.2 },                    // the boy running at us from the pen
      { pos: P3(G, pl.pos.x - 1.4, pl.pos.z - 2.2, 1.85), look: () => [p.pen.x, hAt(G, p.pen.x, p.pen.z) + 1.0, p.pen.z], dur: 1.6 },   // past Dhari's shoulder to the pen
    ]);
    giveBackCamera(G, 0.6); prompt(G, null);
    free(fuhaid.goTo(p.rope.x - 2.5, p.rope.z - 2.5, { speed: 3.6, stop: 0.8 }));   // he runs back to the pen ahead of Dhari
    // control: the objective at the pen, the move prompt
    aimAt(d, 'c1_scream.obj', p.rope, { hintAfter: [12, 28] });
    frame(G, p.rope);
    const p0 = { x: pl.pos.x, z: pl.pos.z };
    prompt(G, 'c1_scream.prompt.move');
    d.spawn(async d2 => {
      await d2.until(() => Math.hypot(pl.pos.x - p0.x, pl.pos.z - p0.z) > 1.2); prompt(G, null);
      moudi.play('idle'); moudi.lookAtPlayer(true);
      d2.bark('c1_scream.bark.2');                                  // موضي stands up at her tent: «الحقها يا ضاري…»
    });
    mani.lookAtPlayer(false); mani.actor.faceTo(p.pen.x, p.pen.z, 3);
    // the snapped hobble: the first context verb
    d.spawn(async d2 => { await d2.near(p.rope, 4.5); prompt(G, 'c1_scream.prompt.hold'); });
    await use(G, d, { id: 'rope', at: p.rope, label: 'c1_scream.label.rope', hold: 1.0, radius: 2.6 });
    prompt(G, null); aimDone(d);
    pace(G, 'discovery', 'c1_rope');
    await kneel(G, d, 1.1);
    await d.talk('c1_scream.rope');
    // فهيد points: she is on the crest — look
    if (w.setVisible) w.setVisible(true);
    w.place(p.sight.x, p.sight.z, yawTo(p.sight, p.drop)); if (w.lookAt) w.lookAt(pl.pos);
    fuhaid.actor.faceTo(p.sight.x, p.sight.z, 6); fuhaid.play('wave');
    d.bark('c1_scream.bark.3');
    G.audio.sfx('sfx_bell_1', { at: w.pos, ref: 29, volume: 0.78 });   // one call from the crest as she looks up
    pace(G, 'chase', 'c1_sight');
    prompt(G, 'c1_scream.prompt.look');
    const hp = { x: 0, y: 0, z: 0 }, head = () => { hp.x = w.pos.x; hp.y = w.pos.y + 2.0; hp.z = w.pos.z; return hp; };   // (aimError reads {x,y,z})
    const how = await d.first({ looked: d.until(() => cam.aimError(head()) < 0.42), late: d.wait(fast ? 0.1 : 7) });
    prompt(G, null);
    if (how === 'late') frame(G, w.root, 0.8);
    await pause(G, d, 0.6);
  },

  // ---------------------------------------------------------------------------------------------- 2 the chase
  async c1_chase(G, L, d) {
    const p = places(L), pl = player(G), w = wadhaOf(G), fast = !!G.state.fastText, W = G.world, cam = G.actors.cam;
    if (w.setVisible) w.setVisible(true);
    // the goal is HER (a live point): the driver and the hints follow her along the crest
    const her = { x: w.pos.x, z: w.pos.z };
    botAim.on = true; goal(d, 'c1_chase.obj', { at: her, hintAfter: [14, 30] });
    let chasing = true;
    d.task(() => { if (!chasing) return true; her.x = w.pos.x; her.z = w.pos.z; botAim.x = her.x; botAim.z = her.z; return undefined; });
    W.weather.setWind(250, 0.45); W.weather.setDust(0.35, { duration: 6 });
    prompt(G, 'c1_chase.prompt.run');
    d.spawn(async d2 => { await d2.until(() => pl.speed > 3.3, { timeout: 9 }); await d2.wait(1); prompt(G, null); });
    if (w.pose) free(w.pose('raiseHead', { duration: 0.5 }));
    G.audio.sfx('sfx_camel', { at: w.pos, volume: 0.9, rate: 1.15 });
    // the pursuit: she keeps ahead of him along the crest — waits, looking back, while he is far; bolts on when he closes in
    d.spawn(async d2 => { await d2.until(() => pdist(G, w.pos) < 30, { timeout: fast ? 0.1 : 6 }); d2.bark('c1_chase.bark.1'); });
    for (let i = 1; i < p.CH.length; i++) {
      await d.first({ near: d.until(() => pdist(G, w.pos) < (i === 1 ? 32 : 24)), t: d.wait(fast ? 0.05 : i === 1 ? 3.5 : 9) });
      pace(G, 'chase', 'c1_bolt' + i);
      G.audio.sfx('sfx_camel', { at: w.pos, volume: 0.8, rate: 1.2 });
      await walk(G, d, w, p.CH[i], { speed: SPEEDS.RUN * 1.1, max: 9, stop: 0.6 });   // p4_move M1-06: she keeps ahead of his run (6.6 at RUN 6.0; was 5.4)
      if (i < p.CH.length - 1) { if (w.face) w.face(yawTo(w.pos, pl.pos), 4); if (w.pose) free(w.pose('raiseHead', { duration: 0.5 })); }
    }
    // over the crest she goes, into the rising wind
    pace(G, 'chase', 'c1_drop');
    const over = { x: p.trail.x + 1, z: p.trail.z + 12 };
    free(w.goTo(over.x, over.z, { speed: SPEEDS.RUN * 1.13, stop: 0.6 }));
    d.spawn(async d2 => { await d2.until(() => Math.hypot(w.pos.x - p.drop.x, w.pos.z - p.drop.z) > 9, { timeout: 4 }); if (w.setVisible) w.setVisible(false); w.stop(); });
    chasing = false; botAim.x = p.drop.x; botAim.z = p.drop.z;    // (the goal is the crest now)
    goal(d, 'c1_chase.obj', { at: botAim, hintAfter: [14, 30] });
    await d.near(p.drop, 7);
    aimDone(d);
    if (w.setVisible) w.setVisible(false);
    W.weather.setWind(250, 0.62); W.weather.setDust(0.6, { duration: 2 });
    free(W.weather.gust({ warn: 1.0, strength: 0.9, duration: 1.6 }));
    pace(G, 'surprise', 'c1_wind');
    d.bark('c1_chase.bark.2');
    // from the crest: her prints running down the far slope into the blowing sand
    const t0 = p.T, a = t0[Math.min(t0.length - 1, 7)], b = t0[Math.min(t0.length - 1, 24)];
    await d.cine([
      { pos: P3(G, pl.pos.x - 1.2, pl.pos.z - 1.6, 2.6), look: P3(G, a.x, a.z, 0.2), dur: 0.02, cut: true, fov: 50 },
      { pos: P3(G, pl.pos.x - 0.6, pl.pos.z - 0.6, 2.4), look: P3(G, b.x, b.z, 0.4), dur: 2.6 },
    ]);
    giveBackCamera(G, 0.6);
    void cam;
  },

  // ---------------------------------------------------------------------------------------------- 3 her trail and the wind
  async c1_trail(G, L, d) {
    const p = places(L), pl = player(G), fast = !!G.state.fastText, F = G.sys.firasa;
    const tr = G.sys.tracks.add({ id: 'wadha', points: p.T, kind: 'camel', fresh: 0.9, chunk: 4.4, near: NEAR, gold: false });
    const wolf = G.sys.tracks.add({ id: 'wolfline', points: p.WL, kind: 'wolf', fresh: 0.75, spacing: 0.95, near: NEAR, gold: false });
    G.sys.tracks.add({ id: 'spin', points: p.SPIN, kind: 'camel', fresh: 0.62, gold: false });
    G.sys.tracks.add({ id: 'spinwolf', points: p.SPINW, kind: 'wolf', fresh: 0.75, spacing: 0.95, gold: false });
    G.sys.tracks.add({ id: 'stalk', points: p.STALK, kind: 'wolf', fresh: 0.75, spacing: 0.95, gold: false });
    const L0 = tr.length, aFork = tr.arcOf(p.fork), aEnd = L0 - 22;
    // what the prints tell on the way: she spun round here (the wolf came close) · the wolf's line over hers, up to the rocks
    d.spawn(async d2 => { await d2.until(() => pdist(G, p.spin) < 6.5); pace(G, 'discovery', 'c1_spin'); toast(G, 'c1_trail.toast.spin', 4.2); });
    d.spawn(async d2 => { const q = p.STALK[Math.floor(p.STALK.length * 0.55)]; await d2.until(() => pdist(G, q) < 6.5); pace(G, 'discovery', 'c1_stalk'); if (!G.sys.world) toast(G, 'c1_trail.toast.stalk', 4.2); });
    tr.erode({ rate: ERODE_RATE, from: L0 - SHELTER, delay: fast ? 0 : ERODE_DELAY });
    if (drift) d.onEnd(() => drift.set(null, false));
    // the objective rides along her trail 14 m ahead of him (never past the front, never past the fork before he chooses)
    let stage2 = 'follow', forkSeen = false, forkRead = false, wrong = false, lost = false, won = false;
    Object.assign(trailState, { tr, wolf, aFork, stage: 'follow', won: false, lost: false });
    d.task(() => { trailState.stage = stage2; return undefined; });
    // (inside the eaten stretch: when the sheltered prints are in sight he crosses the gap to them; otherwise the trail is lost)
    const ahead = () => {
      const s = tr.arcOf(pl.pos);
      let tgt = Math.min(s + 14, L0);
      if (!forkSeen || (G.sys.world && !forkRead && !lost)) tgt = Math.min(tgt, aFork);
      if (tr.front < tr.shelter && tgt > tr.front && tgt < tr.shelter) tgt = tr.shelter - s <= LOST_GAP + 0.5 ? Math.min(L0, tr.shelter + 4) : Math.max(s, tr.front - 0.5);
      return tr.pointAt(tgt, aheadPt);
    };
    aimAt(d, 'c1_trail.obj', ahead(), { hintAfter: [25, 50] });
    d.task(() => { if (stage2 === 'follow' && botAim.on) { const q = ahead(); botAim.x = q.x; botAim.z = q.z; } if (drift) drift.set(tr.frontPoint(), tr.eroding && tr.front < tr.shelter - 0.5); return undefined; });
    d.bark('c1_trail.bark.1');
    pace(G, 'danger', 'c1_erode');
    // the wind rising over her trail: a gust now and then (HUD streaks, sound) until the race is decided
    d.spawn(async d2 => {
      await d2.wait(fast ? 0.2 : GUST_FIRST);
      while (!won && !lost) { free(G.world.weather.gust({ warn: 1.1, strength: 0.75, duration: 1.4 })); await d2.wait(fast ? 3 : GUST_EVERY); }
    });
    prompt(G, 'c1_trail.prompt.eye');
    d.spawn(async d2 => { await d2.first({ eye: d2.until(() => F.active), t: d2.wait(9) }); await d2.wait(F.active ? 3 : 0); prompt(G, null); });
    // optional: the wolf's print at the fork (sets sawWolfPrint — ch3 «اللي شفتها عند الحصا»); reading it holds the wind
    const wp = tr.pointAt(aFork);
    const wolfAt = { x: wp.x + 2.2, z: wp.z + 1.0 };
    G.sys.firasa.addClue({ id: 'wolfprint', at: wolfAt, type: 'creature', radius: 30 });
    d.spawn(async d2 => {
      await use(G, d2, { id: 'wolfprint', at: wolfAt, label: 'c1_trail.label.wolf', hold: 0.8, radius: 2.8 });
      tr.pauseErode(true);
      await kneel(G, d2, 1.0);
      d2.flag('sawWolfPrint', true);
      pace(G, 'discovery', 'c1_wolfprint');
      await d2.talk('c1_trail.wolf');
      tr.pauseErode(false);
    });
    // the fork: two lines in the sand (a branch the wind can cut short: when the trail is lost the signs lead on along HER line)
    const forkBranch = d.spawn(async d2 => {
      await d2.until(() => tr.arcOf(pl.pos) > aFork - 5 && pdist(G, p.fork) < 9);
      if (lost) return;
      forkSeen = true; pace(G, 'choice', 'c1_fork');
      toast(G, 'c1_trail.toast.fork', 4.2);
      stage2 = 'fork'; aimAt(d2, 'c1_trail.fork.obj', p.fork, { hintAfter: [20, 40] });
      // standing at the crossing, the goal moves on along her line (the mark on the strip only shows with the last hint)
      d2.spawn(async d3 => { await d3.near(p.fork, 3.2); if (stage2 === 'fork') { const q = tr.pointAt(aFork + 13); botAim.x = q.x; botAim.z = q.z; } });
      // which way does he go? 9 m past the crossing on one of the two lines decides
      const onHers = () => tr.arcOf(pl.pos) > aFork + 9 && tr.distanceTo(pl.pos) < 4;
      const pick = await d2.first({ hers: d2.until(onHers), wolf: d2.until(() => wolf.arcOf(pl.pos) > wolf.arcOf(p.fork) + 9 && wolf.distanceTo(pl.pos) < 3.5) });
      if (pick === 'wolf') {
        wrong = true; pace(G, 'choice', 'c1_wrong');
        stage2 = 'wolf'; aimAt(d2, 'c1_trail.fork.obj', p.dead, { hintAfter: [20, 40] });
        await d2.first({ end: d2.near(p.dead, 5), back: d2.until(onHers) });
        if (pdist(G, p.dead) < 6) {
          pace(G, 'surprise', 'c1_dead');
          toast(G, 'c1_trail.toast.dead', 3.8);
          await d2.wait(fast ? 0.05 : 3.0);
          if (!G.sys.world) toast(G, 'c1_trail.toast.grand', 4.4);
          stage2 = 'back'; aimAt(d2, 'c1_trail.fork.obj', tr.pointAt(aFork + 13), { hintAfter: [15, 30] });
          await d2.until(onHers);
        }
      }
      if (lost) return;
      forkRead = true;
      stage2 = 'follow'; aimAt(d2, 'c1_trail.obj', ahead(), { hintAfter: [25, 50] });
    });
    // he beats the wind: the sheltered prints in sight (within LOST_GAP of them) before the front reaches him → over the gap to them
    d.spawn(async d2 => {
      await d2.until(() => !lost && tr.front < tr.shelter && tr.shelter - tr.arcOf(pl.pos) <= LOST_GAP + 0.5 && tr.distanceTo(pl.pos) < 12);
      won = true; trailState.won = true; forkSeen = true;
      pace(G, 'surprise', 'c1_beatwind');
      toast(G, 'c1_trail.toast.beat', 4.2);
      await d2.until(() => tr.arcOf(pl.pos) > tr.shelter + 1, { timeout: 30 });
      tr.stopErode();
    });
    // the wind wins: the front has reached him and the next print is out of sight → the signs give the line back
    d.spawn(async d2 => {
      await d2.until(() => { const s = tr.arcOf(pl.pos); return !won && tr.front - s < 1.5 && tr.shelter - s > LOST_GAP && tr.distanceTo(pl.pos) < 12; });
      lost = true; trailState.lost = true; forkBranch.cancel(); tr.stopErode(); stage2 = 'lost'; forkSeen = true;
      pace(G, 'danger', 'c1_lost');
      toast(G, 'c1_trail.toast.lost', 3.6);
      const s = tr.arcOf(pl.pos), a1 = Math.min(tr.shelter - 6, s + 8), a2 = Math.min(tr.shelter - 1.5, s + 16);
      const q1 = tr.pointAt(a1), q2 = tr.pointAt(a2), dung = { x: q1.x + 0.7, z: q1.z + 0.3 }, twig = { x: q2.x - 0.6, z: q2.z + 0.4 };
      const found = { dung: false, twig: false };
      const next = () => (found.dung ? twig : dung);
      aimAt(d2, 'c1_trail.signs.obj', next(), { hintAfter: [20, 40] });
      for (const [k, q] of [['dung', dung], ['twig', twig]]) {
        G.sys.firasa.addClue({ id: 'sign_' + k, at: q, type: 'sign', radius: 30 });
        d2.spawn(async d3 => {
          await use(G, d3, { id: 'sign_' + k, at: q, label: 'c1_trail.label.' + k, hold: 0.9, radius: 2.6 });
          await kneel(G, d3, 0.9);
          found[k] = true; pace(G, 'discovery', 'c1_' + k);
          if (!(found.dung && found.twig)) aimAt(d3, 'c1_trail.signs.obj', next(), { hintAfter: [20, 40] });
          await d3.talk('c1_trail.' + k);
        });
      }
      await d2.until(() => found.dung && found.twig);
      await d2.until(() => G.state.mode === 'play');
      tr.restore(a2 - 1);
      pace(G, 'discovery', 'c1_found');
      toast(G, 'c1_trail.toast.found', 4.2);
      stage2 = 'follow'; aimAt(d2, 'c1_trail.obj', ahead(), { hintAfter: [25, 50] });
    });
    // World progress rewards reading the right trail or recovering its signs. A shortcut directly to the ledge cannot earn it.
    const guestTrackRead = () => !G.sys.world || forkRead || (lost && stage2 === 'follow');
    // near the ledge: her bell, and a wolf's snarl
    await d.until(() => stage2 === 'follow' && guestTrackRead() && tr.arcOf(pl.pos) > aEnd && pdist(G, p.ledge) < 26);
    aimDone(d); prompt(G, null);
    pace(G, 'danger', 'c1_bell');
    G.audio.sfx('sfx_bell', { at: p.ledge, volume: 1 });
    G.audio.sfx('sfx_wolf_close', { at: p.ledge, volume: 0.9 });
    d.bark('c1_trail.bark.2');
    void wrong;
    await pause(G, d, 0.8);
  },

  // ---------------------------------------------------------------------------------------------- 4 the wolf on the ledge
  async c1_ridge(G, L, d) {
    const p = places(L), pl = player(G), w = wadhaOf(G), Wv = G.actors.wolves, fast = !!G.state.fastText, cam = G.actors.cam;
    ridgeState.res = null;
    if (w.setVisible) w.setVisible(true);
    w.place(p.ledge.x, p.ledge.z, yawTo(p.ledge, pl.pos)); if (w.pose) free(w.pose('raiseHead', { duration: 0.4 }));
    if (w.lookAt) w.lookAt(null);
    // the lone wolf circles her, crouched, snarling — then turns on him
    const body = wolfBody;
    const wc = stageRidgeWolf(body, p.ledge);
    let circ = 0, circlingOn = !!body, cx = wc.x, cz = wc.z;
    if (body) d.task(dt => {
      if (!circlingOn) return true;
      circ += dt * 0.7;
      // it paces a half-circle in front of her at 3 m, head low toward her; she backs against the rock — stepping at the speed it
      // really moves (the measured displacement: slows to a stop at each turn, ≈ 1.95 m/s at the middle)
      const a = RIDGE_START_ARC + Math.sin(circ) * 0.9, x = p.ledge.x + Math.sin(a) * RIDGE_RADIUS, z = p.ledge.z - Math.cos(a) * RIDGE_RADIUS;
      const v = dt > 0 ? Math.hypot(x - cx, z - cz) / dt : 0; cx = x; cz = z;
      body.place(x, z); body.face(ridgeWolfHeading(a, circ, body.hero), 5);
      body.setSpeed(v); body.update(dt);
      if (body.lookAt) body.lookAt(w.pos);
      return undefined;
    });
    d.spawn(async d2 => { for (let k = 0; k < 4; k++) { await d2.wait(1.1 + G.vrng.next() * 0.6); if (!circlingOn) return; if (body && body.pose) free(body.pose('snarl', { duration: 0.4 })); G.audio.sfx('sfx_snarl', { at: body ? body.pos : wc, volume: 0.8 }); if (w.pose) free(w.pose('raiseHead', { duration: 0.3 })); } });
    pace(G, 'danger', 'c1_wolf');
    G.audio.sfx('sfx_wolf_close', { at: wc, volume: 1 });
    G.audio.sfx('sfx_camel', { at: w.pos, volume: 1, rate: 1.25 });
    const WH = [0, 0, 0], MID = [0, 0, 0];                          // (reused: the cinematic reads them every frame)
    const wolfHead = () => { if (body) { WH[0] = body.pos.x; WH[1] = body.pos.y + 0.6; WH[2] = body.pos.z; } else { WH[0] = wc.x; WH[1] = hAt(G, wc.x, wc.z) + 0.6; WH[2] = wc.z; } return WH; };
    const mid = k => () => { const h = wolfHead(); MID[0] = lerp(p.ledge.x, h[0], 0.55); MID[1] = hAt(G, p.ledge.x, p.ledge.z) + k; MID[2] = lerp(p.ledge.z, h[2], 0.55); return MID; };
    await d.cine([
      { pos: P3(G, lerp(pl.pos.x, p.ledge.x, 0.35) + 1.2, lerp(pl.pos.z, p.ledge.z, 0.35) - 0.8, 1.2), look: mid(1.1), dur: 0.02, cut: true, fov: 40 },
      { pos: P3(G, lerp(pl.pos.x, p.ledge.x, 0.45) + 1.0, lerp(pl.pos.z, p.ledge.z, 0.45) - 0.6, 1.1), look: mid(1.0), dur: 2.6 },
      { pos: () => { const h = wolfHead(); return [h[0] + (pl.pos.x - h[0]) * 0.35 + 1.1, h[1] + 0.2, h[2] + (pl.pos.z - h[2]) * 0.35 + 0.4]; }, look: wolfHead, dur: 0.02, cut: true, fov: 38 },
      { pos: () => { const h = wolfHead(); return [h[0] + (pl.pos.x - h[0]) * 0.3 + 1.0, h[1] + 0.15, h[2] + (pl.pos.z - h[2]) * 0.3 + 0.35]; }, look: wolfHead, dur: 1.6 },
    ]);
    circlingOn = false;
    giveBackCamera(G, 0.5);
    d.bark('c1_ridge.bark.1');
    if (pl.equip && pl.item !== 'staff') pl.equip('staff');
    botAim.on = false;                                              // (the bots stand their ground: the wolf comes to him)
    const stand = { x: pl.pos.x + Math.sin(pl.yaw) * 0.8, z: pl.pos.z + Math.cos(pl.yaw) * 0.8 };   // he stands his ground: the wolf comes
    goal(d, 'c1_ridge.obj', { at: stand, hintAfter: [20, 40] });
    prompt(G, 'c1_ridge.prompt.swing');
    d.spawn(async d2 => { await d2.until(() => pl.swinging, { timeout: 12 }); await d2.wait(2); prompt(G, null); });
    pace(G, 'combat', 'c1_fight');
    // the combat core (wolves.duel): the wolf turns on him from where it circled her and closes in; a swing in its leap's last
    // 0.6 s counts (two drive it off); a swing in its crouch or a feint is a whiff that locks the staff; a leap that lands pins
    // him (tap the glint). The view stays on the threat: the swing auto-aims only within ±60° of it.
    if (body) { cam.softLock(body.head || body.root); d.onEnd(() => cam.softLock(null)); }
    const offs = [G.events.on('wolf:whiff', e => { if (e && e.feint) toast(G, 'c1_ridge.toast.feint', 3.0); }),   // he swung at a feint
      G.events.on('wolf:bite', () => toast(G, 'c1_ridge.toast.bite', 3.0))];
    d.onEnd(() => offs.forEach(f => f()));
    const res = await d.wrap(Wv.duel({ wolf: body || { x: wc.x, z: wc.z }, swings: 2, feints: 0.4 }));
    cam.softLock(null);
    ridgeState.res = res;
    prompt(G, null); aimDone(d);
    pace(G, 'combat', 'c1_driven');
    G.audio.sfx('sfx_howl', { at: { x: p.ledge.x + 30, z: p.ledge.z - 20 }, volume: 0.5 });
    d.bark('c1_ridge.bark.2');
    void fast;
    await pause(G, d, 1.2);
  },

  // ---------------------------------------------------------------------------------------------- 5 calm her
  async c1_calm(G, L, d) {
    const p = places(L), pl = player(G), w = wadhaOf(G), S = G.sys.steady, cam = G.actors.cam, fast = !!G.state.fastText;
    if (w.setVisible) w.setVisible(true);
    // she is still panicking against the rocks: head high, stepping, snorting
    if (w.pose) free(w.pose('raiseHead', { duration: 0.5 }));
    // the الثبات target is a proxy riding her head: when she pulls it is yanked aside with her (the ring drawn round it shakes)
    const head = w.head || w.root, px = { side: 0, k: 0 };
    d.task(dt => {
      if (!calmProxy) return true;
      head.getWorldPosition(calmProxy.position);
      const cy = cam.yaw, rx = -Math.cos(cy), rz = Math.sin(cy);    // across the view: the yank always reads on screen
      calmProxy.position.x += rx * px.side * px.k; calmProxy.position.z += rz * px.side * px.k; calmProxy.position.y += 0.9 * px.k;
      void dt; return undefined;
    });
    const target = calmProxy || head;
    let calm = 0;
    d.spawn(async d2 => {
      for (;;) {
        if (calm >= 2) return;
        const k = calm ? 0.45 : 1;
        G.audio.sfx(G.assets.audioData('sfx_camels_panic') ? 'sfx_camels_panic' : 'sfx_camel', { at: w.pos, volume: 0.55 * k + 0.25, rate: 1.1 });
        if (w.pose) free(w.pose(G.vrng.next() < 0.5 ? 'raiseHead' : 'shake', { duration: 0.6 }));
        if (w.face && !S.activeRequest) w.face(yawTo(w.pos, pl.pos) + (G.vrng.next() - 0.5) * 0.9, 3);
        await d2.wait(2.2 + G.vrng.next() * 1.6);
      }
    });
    aimAt(d, 'c1_calm.obj', w.pos, { hintAfter: [20, 40] });
    d.bark('c1_calm.bark.1');                                        // the green under the rock (the question c1_mud answers)
    await d.until(() => pdist(G, w.pos) < 4.6);
    aimDone(d);
    if (w.face) w.face(yawTo(w.pos, pl.pos), 4);
    prompt(G, 'c1_calm.prompt.steady');
    d.onEnd(() => cam.setFov(null, 0.5));
    // الثبات with real wobble: at PULLS she yanks her head away — the view is pulled off her for PULL_S (the ring drains), the camera
    // breathes; a steady player just keeps holding and the lock brings the view back
    let pulls = 0, pulling = false;
    const wobble = d.spawn(async d2 => {
      for (const at2 of PULLS) {
        await d2.until(() => S.activeRequest && S.progress >= at2);
        if (fast) continue;
        pulling = true; pulls++;
        G.events.emit('pace', { kind: 'danger', id: 'c1_pull' + pulls });
        G.audio.sfx('sfx_camel', { at: w.pos, volume: 1, rate: 1.3 });
        if (w.pose) free(w.pose('raiseHead', { duration: 0.25 }));
        if (pulls === 1) toast(G, 'c1_calm.toast.pull', 3.2);
        px.side = (pulls % 2 ? 2.4 : -2.4);
        cam.shake(0.32, 0.45);                                     // (the lens stays on her real head: only the target is yanked)
        await d2.tween(0.12, k => { px.k = k; });
        await d2.wait(PULL_S - 0.12);
        await d2.tween(0.35, k => { px.k = 1 - k; });
        pulling = false;
        await d2.wait(0.3);
      }
    });
    const holding = S.hold({
      target, seconds: 4.5, labelKey: 'c1_calm.label.steady', tolerance: 14,
      // the camera breathes with her: each stage eases the lens in a little (an exhale), the pulls jolt it
      stages: [
        () => { calm = 1; if (w.pose) free(w.pose('lowerHead', { duration: 1.1 })); toast(G, 'c1_calm.toast.soothe', 3.6); cam.setFov(49, 1.2); },
        () => { calm = 2; if (w.lookAt) w.lookAt(pl.pos); cam.setFov(45, 1.2); },
      ],
    });
    cam.softLock(head);                                            // the view follows her real head (it keeps it clear of his: P1-16)
    const ok = await d.wrap(holding);
    cam.setFov(null, 0.8);
    wobble.cancel(); void ok; void pulling;
    prompt(G, null);
    calm = 2;
    pace(G, 'surprise', 'c1_calmed');
    toast(G, 'c1_calm.toast.kneel', 3.6);
    // she steps in beside him (ahead-left, broadside to the camera) and kneels facing his side
    const k = Math.hypot(w.pos.x - pl.pos.x, w.pos.z - pl.pos.z) || 1, fx = (w.pos.x - pl.pos.x) / k, fz = (w.pos.z - pl.pos.z) / k;
    const spot = { x: pl.pos.x + fx * 1.0 + fz * 2.2, z: pl.pos.z + fz * 1.0 - fx * 2.2 };
    await walk(G, d, w, spot, { speed: 1.3, max: 7, stop: 0.4 });
    if (w.face) w.face(Math.atan2(-fx, -fz), 5);
    await d.wait(0.3);
    await w.pose('kneel', { duration: 1.2 });
    if (w.lookAt) w.lookAt(null);
    aimAt(d, 'c1_calm.mount.obj', w.pos);
    await use(G, d, { id: 'mount', at: w.root, label: 'c1_calm.label.mount', radius: 3.4 });
    aimDone(d);
    await pl.mount(w);
    if (!w.ridden) w.ridden = true;
    toast(G, 'c1_calm.toast.mount', 3.6);
  },

  // ---------------------------------------------------------------------------------------------- 6 the gallop home
  async c1_ride(G, L, d) {
    const p = places(L), pl = player(G), w = wadhaOf(G), cam = G.actors.cam, N = G.actors.npcs, fast = !!G.state.fastText;
    await seated(G, d, w);
    aimAt(d, 'c1_ride.obj', p.crestHome, { hintAfter: [25, 50] });
    frame(G, p.crestHome, 1.0);
    prompt(G, 'c1_ride.prompt.ride');
    if (!G.sys.world) d.bark('c1_ride.bark.3');
    d.onEnd(() => { cam.setDistance(null); cam.setFov(null, 0.6); });
    // camera low and fast while she trots (closer arm, wider lens)
    // (p4_move M1-07: the speed camera does this for every ride now — this chapter shot only stands in when it is off, A/B)
    d.task(() => { if (cam.speedCam) return undefined; const fastNow = w.speed > 4; cam.setDistance(fastNow ? 5.6 : null); cam.setFov(fastNow ? 62 : null, 0.8); return undefined; });
    d.spawn(async d2 => { await d2.wait(fast ? 0.05 : 4); prompt(G, 'c1_ride.prompt.trot'); await d2.until(() => w.speed > 4, { timeout: 10 }); await d2.wait(1.5); prompt(G, null); });
    // the family has been watching for her: they gather by the well
    const gather = () => {
      const m = N.get('mani'), mi = N.get('misfer'), mo = N.get('moudi');
      if (m) { m.place(p.sheikhWell.x, p.sheikhWell.z, yawTo(p.sheikhWell, p.crestHome)); m.play('idle'); }
      if (mi) go(mi, 4.6, 9.5, { speed: 2.2, stop: 0.4 });
      if (mo) { mo.play('idle'); go(mo, 3.4, 7.6, { speed: 2.0, stop: 0.4 }); }
    };
    const pastCrest = G.sys.world && G.sys.world.progress.rideCrest;
    if (!pastCrest) await d.near(p.crestHome, 10);
    prompt(G, null);
    gather();
    if (!pastCrest) {
      if (G.sys.world) {
        G.sys.world.progress.rideCrest = true;
        G.sys.world.save('wadha:crest');
      }
      pace(G, 'surprise', 'c1_reveal');
      d.bark('c1_ride.bark.1');                                       // the four tents in the morning light
      // the crest reveal: a beat of camera over his left shoulder onto the camp below — he on the right edge of the frame, all four
      // tents in its middle (the camera sits behind him on the line to the camp and steps to his left, so he never hides a tent)
      const hx = pl.pos.x, hz = pl.pos.z, cl = Math.hypot(hx, hz + 8) || 1, dx = -hx / cl, dz = (-8 - hz) / cl;
      await d.cine([
        { pos: P3(G, hx - 3.1 * dx + 1.9 * dz, hz - 3.1 * dz - 1.9 * dx, 3.4), look: P3(G, 1, -8, 2.0), dur: 0.02, cut: true, fov: 38 },
        { pos: P3(G, hx - 2.6 * dx + 1.7 * dz, hz - 2.6 * dz - 1.7 * dx, 3.3), look: P3(G, 1, -7, 1.8), dur: 2.6, fov: 36 },
      ]);
      giveBackCamera(G, 0.8);
    }
    // p4_move M1-06 (study speed dependency 19): the gallop home ends at the crest — he rides into the camp at her walk, among
    // the people, the calf and فهيد running out (this also keeps ch1 inside O-08's 3–9 min at the new gaits: 2.97 min without it)
    d.own(pl.limit('c1_camp', { run: false }));
    // فهيد runs out to meet her, the calf behind him
    const fuhaid = N.get('fuhaid'), calf = G.actors.camels.get('hwar');
    if (fuhaid) { fuhaid.place(p.fuhaid0.x, p.fuhaid0.z, yawTo(p.fuhaid0, pl.pos)); fuhaid.play('idle'); go(fuhaid, p.fuhaidOut.x, p.fuhaidOut.z, { speed: 4.2, stop: 0.8 }); }
    if (calf) { calf.place(p.hwar.x, p.hwar.z, 0); go(calf, p.fuhaidOut.x + 2, p.fuhaidOut.z - 1, { speed: 4.4, stop: 1.2 }); }
    d.spawn(async d2 => { await d2.until(() => fuhaid && pdist(G, fuhaid.pos) < 22, { timeout: 12 }); d2.bark('c1_ride.bark.2'); if (calf) G.audio.sfx('sfx_calf', { at: calf.pos }); if (fuhaid) fuhaid.play('wave'); });
    aimAt(d, 'c1_ride.obj', p.home, { hintAfter: [25, 50] });
    if (G.sys.world) await d.near(p.home, 10);  // the welcome and standing require returning the camel
    else await d.first({ near: d.near(p.home, 10), t: d.wait(75) });     // (a fast rider who misses the camp: the scene comes to him)
    aimDone(d);
  },

  // ---------------------------------------------------------------------------------------------- 7 the mud and the council
  async c1_mud(G, L, d) {
    const p = places(L), pl = player(G), w = wadhaOf(G), N = G.actors.npcs, cam = G.actors.cam, fast = !!G.state.fastText;
    const mani = N.get('mani'), misfer = N.get('misfer'), moudi = N.get('moudi'), fuhaid = N.get('fuhaid'), calf = G.actors.camels.get('hwar');
    await seated(G, d, w);
    aimAt(d, 'c1_mud.obj', p.sheikhWell, { hintAfter: [20, 40] });
    mani.actor.faceTo(pl.pos.x, pl.pos.z, 2); mani.lookAtPlayer(true);
    if (calf) calf.follow(w, { dist: 2.4, speed: 3.6 });
    if (fuhaid) go(fuhaid, 9.5, 9, { speed: 2.6, stop: 0.5 });
    // (a rider who circles: after 25 s a short cut brings her to the Sheikh — the scene is always played at the well)
    await d.first({ near: d.near(p.sheikhWell, 6.5), t: d.wait(25) });
    aimDone(d);
    if (pdist(G, p.sheikhWell) > 7) {
      await d.fade(true, 0.3);
      const q = { x: p.sheikhWell.x + 3.6, z: p.sheikhWell.z + 3.0 }; pl.teleport(q.x, q.z, yawTo(q, p.sheikhWell)); if (cam.snap) cam.snap();
      await d.fade(false, 0.4);
    }
    if (calf) calf.stop();
    await pl.dismount();
    w.ridden = false;
    if (misfer) { misfer.lookAtPlayer(true); }
    if (moudi) { moudi.lookAtPlayer(true); }
    await d.talk('c1_mud.greet');
    // ---- the pull: the Sheikh at the crossbar, the rope over it to his hands, the bucket coming up the shaft — one frame
    const well = p.well, mp = p.sheikhWell;
    mani.lookAtPlayer(false); mani.stop(); mani.place(mp.x, mp.z, yawTo(mp, well));
    pl.setScripted(true);
    const hands = new THREE.Vector3(), hL = new THREE.Vector3();
    const grip = () => {
      const a = mani.actor, sr = a.socket && a.socket('handR'), sl = a.socket && a.socket('handL');
      if (sr && sl) { sr.getWorldPosition(hands); sl.getWorldPosition(hL); hands.lerp(hL, 0.5); }
      else hands.set(mp.x + (well.x - mp.x) * 0.25, hAt(G, mp.x, mp.z) + 1.15, mp.z + (well.z - mp.z) * 0.25);
      return hands;
    };
    rigState.on = true; rigState.k = 0;
    d.onEnd(() => { rigState.on = false; if (rig) rig.hide(); });   // an abort mid-pull (restart / quit) must not leave the rope up
    try {
      mani.play('pull', { fade: 0.25 });
      G.audio.sfx('sfx_pulley', { at: well });
      pace(G, 'surprise', 'c1_pull');
      // from the north-east diagonal (clear of the frame's posts): the Sheikh's face and hands, the rope off the pulley, the lip
      const ux = well.x - mp.x, uz = well.z - mp.z, ul = Math.hypot(ux, uz) || 1, fx2 = ux / ul, fz2 = uz / ul;
      const cx = mp.x - fx2 * 0.9 - fz2 * 2.6, cz = mp.z - fz2 * 0.9 + fx2 * 2.6;
      const LP = [0, 0, 0], lookPull = () => { const g = grip(); LP[0] = lerp(g.x, well.x, 0.42); LP[1] = lerp(g.y, rig ? rig.mouthY + 0.2 : g.y, 0.55); LP[2] = lerp(g.z, well.z, 0.42); return LP; };
      const shot = free(d.cine([                                    // (free: an abort during the tween below must not leave it unhandled)
        { pos: [cx, hAt(G, cx, cz) + 2.4, cz], look: lookPull, dur: 0.02, cut: true, fov: 48 },
        { pos: [cx + fx2 * 0.25, hAt(G, cx, cz) + 2.3, cz + fz2 * 0.25], look: lookPull, dur: fast ? 0.05 : 3.6 },
      ]));
      pullShot.on = true; d.onEnd(() => { pullShot.on = false; });
      await d.tween(fast ? 0.05 : 3.4, k => { rigState.k = k; });
      await shot; pullShot.on = false;
      if (rig) rig.mud.visible = true;
      mani.play('idle', { fade: 0.3 });
      await pause(G, d, 1.0);                                       // a beat on the black mud in the bucket
      cam.release({ duration: 0.6 });                               // (the dialogue camera films the two lines)
      await d.talk('c1_mud.mud');
    } finally { pl.setScripted(false); }
    // the sandgrouse cross the well and do not land; the Sheikh hears them (القطا: the seed of ch2 and the ch4 exam)
    const f = G.world.props.flock({ from: at(L, 'well', -22, -14), to: at(L, 'well', 95, 60), count: 15, height: 17, speed: 13 });
    d.own(f); free(f.pass(position => {
      G.audio.sfx('sfx_qata', { at: position });
      d.bark('c1_mud.bark.1');
    }));
    mani.actor.faceTo(well.x + 4, well.z - 30, 3);
    pace(G, 'surprise', 'c1_qata');
    await pause(G, d, 3.6);
    rigState.on = false; if (rig) rig.hide();
    // the green on her muzzle: she kneels at the Sheikh's hand
    mani.actor.faceTo(w.pos.x, w.pos.z, 4); mani.lookAtPlayer(true);
    if (!w.kneeling) await w.pose('kneel', { duration: 1.0 });
    await d.talk('c1_mud.green');
    // ---- the council at the fire: fade, the family seated round it
    await d.fade(true, fast ? 0.05 : 0.7);
    const R = p.ring;
    mani.lookAtPlayer(false); mani.place(R.mani.x, R.mani.z, yawTo(R.mani, p.fire)); mani.play('sit');
    if (misfer) { misfer.stop(); misfer.place(R.misfer.x, R.misfer.z, yawTo(R.misfer, p.fire)); misfer.play('sit'); misfer.lookAtPlayer(false); }
    if (moudi) { moudi.stop(); moudi.place(R.moudi.x, R.moudi.z, yawTo(R.moudi, p.fire)); moudi.play('sit'); moudi.lookAtPlayer(false); }
    if (fuhaid) { fuhaid.stop(); fuhaid.place(R.fuhaid.x, R.fuhaid.z, yawTo(R.fuhaid, p.fire)); fuhaid.play('sit'); }
    pl.teleport(R.dhari.x, R.dhari.z, yawTo(R.dhari, p.fire)); pl.setScripted(true); if (pl.pose) pl.pose('sit');
    if (cam.snap) cam.snap();
    const fp = p.fire;
    const ring = free(d.cine([                                      // (free: an abort during the fade must not leave it unhandled)
      { pos: P3(G, fp.x + 5.2, fp.z + 4.6, 2.3), look: P3(G, fp.x, fp.z - 1.2, 0.9), dur: 0.02, cut: true, fov: 46 },
      { pos: P3(G, fp.x + 4.4, fp.z + 4.0, 2.1), look: P3(G, fp.x - 0.3, fp.z - 1.4, 0.9), dur: fast ? 0.05 : 3.0 },
    ]));
    await d.fade(false, fast ? 0.05 : 0.8);
    await ring;
    cam.release({ duration: 0.4 });
    pace(G, 'choice', 'c1_council');
    await d.talk('c1_mud.rahil');
    await d.talk('c1_mud.eyes');
    pl.setScripted(false);
    await d.card('c1_end');
  },
};

/** c1_mud: the rope and bucket follow the Sheikh's hands while the pull runs (rigState.k: 0 → 1) */
const rigState = { on: false, k: 0 };
/** what the acceptance checks read (beatDef.state): the ridge fight's result, the pull's rope / bucket */
const ridgeState = { res: null };
const mudState = { get pulling() { return pullShot.on; }, get bucket() { return rig ? rig.bucket : null; }, get top() { return rig ? rig.top : null; } };
/** O-07 reads this: true while the pull is filmed (the Sheikh's hands, the rope and the bucket must share the frame) */
export const pullShot = { on: false };
const _g = new THREE.Vector3(), _t2 = new THREE.Vector3();

// ------------------------------------------------------------------------------------------------ beat bots
const BOTS = {
  c1_scream: warpBot,
  c1_chase: warpBot,
  /** walk along her trail (no warps past the front: steer at a run like a player), take her line at the fork */
  c1_trail(G, bot) {
    if (G.state.mode !== 'play' || !botAim.on) return false;
    const pl = player(G), T = trailState.tr;
    // tests: choices { c1_wolfprint: true } → the bot reads the wolf's print at the fork (the optional sawWolfPrint branch)
    const cur = G.sys.interact.current;
    if (cur && cur.id === 'wolfprint' && G.state.autoChoice && G.state.autoChoice.c1_wolfprint) { G.input.feed({ move: { x: 0, y: 0 }, hold: ['interact'] }); return true; }
    if ((trailState.stage === 'fork' || trailState.stage === 'wolf') && T) {   // read the two lines: hers goes on, paired
      const q = T.pointAt(trailState.aFork + 13);
      if (Math.hypot(q.x - pl.pos.x, q.z - pl.pos.z) > 1.5) { bot.steer(q, 1); return true; }
    }
    if (cur && G.sys.interact.verb.kind === 'use' && cur.id !== 'wolfprint') return false;     // a sign in reach: the default hold reads it
    const dx = botAim.x - pl.pos.x, dz = botAim.z - pl.pos.z, dist = Math.hypot(dx, dz);
    if (dist > 2.0) { if (G.state.fastText && dist > 6) { warpBot(G); return true; } bot.steer(botAim, dist > 5 ? 1 : 0.55); return true; }
    return false;
  },
  /** stand his ground and swing at the leap, a reaction after it starts (0.18 s in real time; never at the crouch or a feint: a
   *  whiff locks the staff), the view on the wolf as a thumb would put it; pinned (a leap landed): tap the glint */
  c1_ridge(G) {
    if (G.state.mode !== 'play') return false;
    const W = G.actors.wolves, q = G.sys.combat.ui.qte, w = W.next, pl = player(G);
    let press = [];
    if (q) { if (q.phase === 'glint') press = ['strike']; }
    else if (W.debug.lunging > 0) {
      if (ridgeBot.leap < 0) ridgeBot.leap = W.clock;
      if (!ridgeBot.swung && W.clock - ridgeBot.leap >= (G.state.fastText ? 0 : 0.18)) {
        ridgeBot.swung = true; press = ['interact'];
        if (w && w.pos) G.actors.cam.yaw = yawOf(w.pos.x - pl.pos.x, w.pos.z - pl.pos.z);
      }
    } else { ridgeBot.leap = -1; ridgeBot.swung = false; }
    G.input.feed({ move: { x: 0, y: 0 }, hold: [], press });
    return true;
  },
  c1_calm: warpBot,
  c1_ride: warpBot,
  c1_mud: warpBot,
};
const ridgeBot = { leap: -1, swung: false };

export default {
  strings: STRINGS,                          // p5_smooth S4: merged into STORY by chapters/index.js loadChapter
  id: 'ch1', index: 1, assets: 'ch1', level: LEVELS.camp, sky: 'dawn', lst: undefined,
  heroes: { camels: ['wadha'] },             // P6-ANIMALS: the level's skinned animals (director, at load) — and the ridge wolf (setup)
  survival: { thirst: 100, sips: 0, drain: false },
  setup(G, L) {
    G.sys.combat.installQte(createQte);                           // p6_motion: the grapple's QTE rides in this chunk (systems/qte.js)
    // (the Sheikh's call at the edge of the playable area, c1.bounds, is the director's)
    const p = places(L);
    // the rocky ledge that corners her, a bitten bush on her trail
    G.world.props.rockOutcrop(p.rockA.x, p.rockA.z, { r: 4.6, h: 4.2, seed: 7 });
    G.world.props.rockOutcrop(p.rockB.x, p.rockB.z, { r: 3.6, h: 3.2, seed: 11 });
    G.world.props.scatter('shrub', { count: 4, x: 20, z: 124, r: 2.5, seed: 17 });
    // level-lifetime staging objects (LEAN: made at level load, never lazily)
    const A = animalModule();                                       // P6: a hero body (the director loaded animal.js for wadha)
    wolfBody = (A ? A.createAnimal : createQuadruped)(G, 'wolf', { name: 'ridgeWolf', scale: 1.22, tint: 0x6e6258 }); wolfBody.setVisible(false);
    rig = G.sys.world ? null : makeRig(G, L); drift = makeDrift(G);
    calmProxy = new THREE.Object3D(); calmProxy.name = 'calmTarget'; G.scene.add(calmProxy);
    L.own(() => { if (wolfBody) wolfBody.dispose(); wolfBody = null; if (rig) rig.remove(); rig = null; if (drift) drift.remove(); drift = null; if (calmProxy) G.scene.remove(calmProxy); calmProxy = null; });
    // the Sheikh has no pull of his own: lend him Dhari's (same 24-bone rig) before any Mani is made — see the report
    const mm = G.assets.model && G.assets.model('mani'), dm = G.assets.model && G.assets.model('dhari');
    if (mm && dm && mm.animations && !mm.animations.some(c => c.name === 'pull')) { const c = (dm.animations || []).find(a => a.name === 'pull'); if (c) mm.animations.push(c); }
    // sounds this chapter uses that its manifest group does not list yet (assets.sources.json ch1 now lists them)
    if (G.assets.loadAudio) for (const id of ['sfx_camels_panic']) free(G.assets.loadAudio(id));
    // per-tick: the sand drift, the well rig following the Sheikh's hands
    const loopObj = {
      update(dt) {
        if (drift) drift.update(dt);
        if (rig && rigState.on) {
          const m = G.actors.npcs.get('mani'), g = _g;
          if (m) { const a = m.actor, sr = a.socket && a.socket('handR'), sl = a.socket && a.socket('handL'); if (sr && sl) { sr.getWorldPosition(g); sl.getWorldPosition(_t2); g.lerp(_t2, 0.5); } else g.set(m.pos.x, m.pos.y + 1.15, m.pos.z); }
          rig.set(rigState.k, g);
        }
      },
    };
    if (!G.loop.systems.some(s => s.sys && s.sys.__c1)) { loopObj.__c1 = true; G.loop.add(loopObj, 53); }
    else { const s = G.loop.systems.find(q => q.sys && q.sys.__c1); s.sys.update = loopObj.update; }
  },
  beats: ORDER.map(id => ({
    id, startBlack: id === 'c1_scream',
    state: id === 'c1_trail' ? trailState : id === 'c1_ridge' ? ridgeState : id === 'c1_mud' ? mudState : null,
    enter(G, L, ctx) { stage(G, L, id, ctx.resumed, ctx.resumeRideOnFoot); },
    run: BEATS[id],
    bot: BOTS[id],
  })),
};
