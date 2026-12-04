/**
 * The walk under the rifles — shared by ch5 «الهيبة» (c5_walk, the real walk) and the cold open ch0 (its flash-forward).
 * Moved here from ch5.js (p2_opening) so both play the same men, the same rifles and the same shots:
 *   MEN · MEN_TINTS · THAMER_TINT · WALK_SPEED · hAt · nearHero · isStub · rifleMesh · rifleman · muzzleFlash · fireShot
 * The L3 places: the crest (0, 178) above ربع ثامر's camp, the foot (0, 194), the fire (0, 242). No Arabic here.
 */
import { yawTo, cast } from './kit.js';
import { bearingDeg, yawOf } from '../core/math.js';
import { attachHandItem } from '../actors/sword.js';

export const THAMER_TINT = 0x8a7a70;
export const MEN_TINTS = [0x8a7a70, 0x7c6e66, 0x95857a, 0x7a6a60, 0x8f7f72, 0x84756a];
export const WALK_SPEED = 1.5;
/** the six riflemen: x, z (absolute, L3), standing sentries or sitting at the fire, and who fires (shoots: 1 | 2) */
export const MEN = [
  { id: 'rf1', x: 15, z: 222, stand: true, shoots: 1 },
  { id: 'rf2', x: -15, z: 232, stand: true, shoots: 2 },
  { id: 'rf3', x: -9, z: 251, stand: false },
  { id: 'rf4', x: 10, z: 250, stand: false },
  { id: 'rf5', x: -14, z: 243, stand: false },
  { id: 'rf6', x: 14, z: 241, stand: false },
];

export const hAt = (G, x, z) => G.world.terrain.heightAt(x, z);
/** a point `ahead` m in front of the hero and `right` m to his right (C5-05: impacts placed relative to him when they land) */
export const nearHero = (pl, ahead, right) => ({ x: pl.pos.x + Math.sin(pl.yaw) * ahead - Math.cos(pl.yaw) * right, z: pl.pos.z + Math.cos(pl.yaw) * ahead + Math.sin(pl.yaw) * right });
/** a module method auto-filled by the kernel (dev/stubfill.js) */
export const isStub = f => !f || f._stub === true;
/** a rifle prop (props.make('rifle') is a vertical mesh, barrel up) */
export const rifleMesh = G => G.world.props.make('rifle');

/** cast rifleman `i` (MEN[i]) at p facing `face`, playing `clip`, his rifle in the right hand (made once per actor) */
export function rifleman(G, i, p, face, clip) {
  const m = MEN[i];
  const n = cast(G, m.id, 'jaber', p, yawTo(p, face), { tint: MEN_TINTS[i], clip });
  n.lookAtPlayer(false);
  const a = n.actor;
  if (!a.userData) a.userData = {};
  if (!a.userData.rifle && a.socket && !isStub(a.socket)) { const r = rifleMesh(G); r.scale.setScalar(0.9); attachHandItem(a, 'jaber', r, 0, .02); a.userData.rifle = r; }
  return n;
}

export async function muzzleFlash(G, d, p, color = 0xffd070, size = 1.8, s = 0.14) {
  const g = G.world.props.glow(p, { color, size }); g.set(1);
  d.own(g); await d.wait(s); g.set(0); g.remove();
}

/**
 * One sentry shot; `impact` = {x,z} or () => {x,z}; `lead` seconds of readable telegraph (the shooter raises the rifle, the edge
 * glints); `w` = an open steady.walk (told about the shot). o.sound = the report ('sfx_shot' in ch5, 'sfx_musket' in the cold open),
 * o.whiz = the ball's whistle past the hero (sfx_whiz), o.hold = the shooter keeps aiming afterwards (cold open).
 */
export async function fireShot(G, d, L, man, impact, lead, w, o = {}) {
  const pl = G.actors.player, n = G.actors.npcs.get(man.id);
  const mx = man.x, mz = man.z, my = hAt(G, mx, mz) + 1.45;
  const where = () => (typeof impact === 'function' ? impact() : impact);
  { const a = where(); if (n) { n.actor.faceTo(a.x, a.z, 10); n.actor.play('aim'); } }
  G.ui.hud.glint(bearingDeg(yawOf(mx - pl.pos.x, mz - pl.pos.z)));
  const g = G.world.props.glow({ x: mx, y: my, z: mz }, { color: 0xffe1a0, size: 0.5, pulse: true }); g.set(0.8); d.own(g);
  await d.wait(lead);
  g.remove();
  // p1_flow C5-05: the round lands where he is NOW — he walked on 0.9–2.6 m during the telegraph, so «الثانية ما تخطيك» struck behind him
  const hit = where();
  // P7-TIMING: the sand impact and the whiz land with the ball (audio BALL m/s from the muzzle); the report lags by distance (audio.js)
  G.events.emit('shot:impact', { x: hit.x, z: hit.z, shooter: man.id, sx: mx, sz: mz });
  G.audio.sfx(o.sound || 'sfx_shot', { at: { x: mx, z: mz } });
  if (o.whiz) G.audio.sfx('sfx_whiz', { at: hit, volume: 0.9, delay: Math.hypot(hit.x - mx, hit.z - mz) / 320 });
  G.actors.cam.shake(man.shoots === 2 ? 0.5 : 0.22, man.shoots === 2 ? 0.5 : 0.3);
  if (w) w.shot();
  d.spawn(async d2 => { await muzzleFlash(G, d2, { x: mx, y: my, z: mz }, 0xffd070, 2.2, 0.14); });
  d.spawn(async d2 => { await muzzleFlash(G, d2, { x: hit.x, y: hAt(G, hit.x, hit.z) + 0.2, z: hit.z }, 0xc9a877, 1.1, 0.5); });
  await d.wait(0.35);
  if (n && !o.hold) n.actor.play('idle');
}

/**
 * ch5's echo of the cold open: the frozen frame was taken 30 m below the crest (≈ 16 m past the foot of c5_walk). When the real
 * walk passes that spot the colour dips to grey and back for a heartbeat (the still the player saw, reached and walked through).
 * firasa.update writes G.shade.uFirasa every tick, so the dip is applied just before the render.
 */
export const ECHO_ALONG = 16;
export async function walkEcho(G, d, peak = 1.0, seconds = 1.3) {
  const prev = G.scene.onBeforeRender, k = { v: 0 };
  G.scene.onBeforeRender = function (r, s, c, t) { prev.call(this, r, s, c, t); if (G.shade.uFirasa.value < k.v) G.shade.uFirasa.value = k.v; };
  d.onEnd(() => { G.scene.onBeforeRender = prev; });
  G.audio.thump(0.7);
  G.events.emit('pace', { kind: 'surprise', id: 'c5_echo' });
  try { await d.tween(G.state.fastText ? 0.05 : seconds, t => { const s = Math.sin(Math.PI * Math.min(1, t * 1.15)); k.v = peak * s * s; }); }
  finally { G.scene.onBeforeRender = prev; }
}
