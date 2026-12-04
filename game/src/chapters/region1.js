/**
 * Region L1 «مضرب البداية» — world mode's first region (S1-WORLD item 3, study §3.1): chapter 1's land (LEVELS.camp: same seed,
 * terrain, camp and props), its play circle widened to 330 m around today's centre (45, 95) — no centre move. Five landmarks, all
 * from existing models and procedural props (placement only, no new assets):
 *   camp     the four tents, the well, the pen with its kneeling camels, the fire (LEVELS.camp as it is)
 *   ridge    the ridge the wolf came over in ch1 (its terrain ridge) + a stone on its crest
 *   lookout  the highest dune in the circle (−189, 95; 12.3 m, ≈ 11 m over the camp, measured) with a cairn: the place to look out
 *            and read the stars
 *   wadi     a dry watercourse in the low interdune trough ≈ 220 m east (x ≈ 218, z 5…105; −4.4…−6 m, measured): a gravel floor,
 *            acacias (طلح), shrubs, stones
 *   rocks    the shooting rocks: three outcrops on the gravel flat's east edge (72, 98), a shot of ≈ 35 m from its west side
 * makeRegion(LEVELS.camp) → a chapter-like def run one beat at a time by director.runBeat (world mode, systems/world.js):
 *   w_free   free play on foot and on the camel (today's controls, the context button mounts / dismounts), sleep at the fire
 *   w_sleep  under black: the night passes (world.advanceDay), the morning is staged; w_free fades in on it
 * The edge of the circle is the level's soft boundary (player.js: eased back inside, no wall) + the director's turn-back line
 * (`w_free.bounds`). Places: every position is a poi below; the beats read state from G.sys.world (progress, the saved places).
 */
import STRINGS from '../content/world.ar.js';
import OPENING from '../content/guest-opening.ar.js';
import WADHA from '../content/guest-wadha.ar.js';
import STRAY from '../content/stray.ar.js';
import { guestOpeningBeats } from './guest-opening.js';
import { guestWadhaBeats, setupGuestWadha, hideGuestWadha } from './guest-wadha.js';
import { strayBeat, showReturnedStray } from './stray.js';
import { CAMP_STRINGS, campActivityBeats, setupCampActivities } from './camp-activities.js';
import { RANGE_STRINGS, rangeActivityBeats, setupRangeActivities } from './camp-range.js';
import { RACE_STRINGS, raceActivityBeats, setupRaceActivities } from './camp-race.js';
import { GUEST_NIGHT_STRINGS, guestNightBeats, setupGuestNights, runGuestNight } from './guest-nights.js';
import { applyCampRewards, offerCouncilSeat, setupCampRewards } from './camp-rewards.js';

export const CENTRE = { x: 45, z: 95 }, RADIUS = 330;   // study §3.1: 330 m without moving the centre (land blends at 432 m)
export const CAMEL = 'rahila';                           // the guest's riding camel (a hero body, its own colour)
const LST = 18.0;                                        // the night sky's star time (ch3's)
// the wadi floor: gravel discs down the trough (surface only — the land itself is chapter 1's)
const WADI = [5, 17, 29, 41, 53, 65, 77, 89, 101].map((z, i) => ({ x: 218 + (i % 3 - 1) * 2.5 + (z > 60 ? 4 : 0), z, r: 11 }));

const OWN = { arrive: { x: -17, z: 10 }, camelSpot: { x: -21, z: 13.5 }, sleep: { x: 0.6, z: -2.4 }, sandLine: { x: -7, z: 7 },
  lookout: { x: -189, z: 95 }, wadi: { x: 222, z: 55 }, rocks: { x: 92, z: 101 }, ridgeStone: { x: 60, z: 52 } };
export const LANDMARKS = { camp: { x: 0, z: 0 }, ridge: { x: 34, z: 56 }, lookout: OWN.lookout, wadi: OWN.wadi, rocks: OWN.rocks };

/** where the family is: around the fire at night, at their work in the morning — [id, model, poi | {x,z}, clip, face] */
const CAST = {
  night: [['mani', 'mani', { x: -1.8, z: -8.2 }, 'sit', 'fire'], ['misfer', 'misfer', { x: 1.9, z: -8.0 }, 'sit', 'fire'],
    ['fuhaid', 'fuhaid', { x: 2.9, z: -4.6 }, 'sit', 'fire'], ['moudi', 'moudi', { x: -14.5, z: -3 }, 'sit', 'camp']],
  morning: [['mani', 'mani', { x: 8.0, z: 3.6 }, 'idle', 'well'], ['misfer', 'misfer', { x: -3, z: 14.5 }, 'idle', 'pen'],
    ['fuhaid', 'fuhaid', { x: 3.5, z: 17 }, 'idle', 'pen'], ['moudi', 'moudi', { x: -14.5, z: -3 }, 'idle', 'fire']],
};
const free = p => { if (p && p.catch) p.catch(() => {}); return p; };
const yawTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
/** a saved place to restore: inside the circle (2 m margin) as saved; just past the edge — the soft edge lets him ≈ 3.5 m out and
 *  she may be left there — drawn back along the radius to 2 m inside; farther out (not a place of this region) → null */
function within(p) {
  if (!p) return null;
  const dx = p.x - CENTRE.x, dz = p.z - CENTRE.z, d = Math.hypot(dx, dz);
  if (d <= RADIUS - 2) return p;
  if (d > RADIUS + 8) return null;
  const k = (RADIUS - 2) / d; return { x: CENTRE.x + dx * k, z: CENTRE.z + dz * k, yaw: p.yaw };
}

/** sky, weather, HUD, the family, the camel and (cold) the guest — from world mode's progress and saved places */
function stage(G, L, cold) {
  const W = G.sys.world, night = W.progress.phase === 'night', S = G.world.sky, pl = G.actors.player;
  S.setPreset(night ? 'night' : 'morning', { duration: 0 });
  if (night && S.stars) S.stars.setLST(LST, { duration: 0 });
  G.world.weather.setWind(250, night ? 0.12 : 0.25); G.world.weather.setDust(night ? 0.08 : 0.2, { duration: 0 });
  G.world.weather.storm(0, { duration: 0 }); G.world.weather.rain(0, { duration: 0 });
  G.ui.hud.show({ eye: false, water: false, strip: false });
  G.sys.firasa.setAllowed(false);
  if (L.fires && L.fires.camp) L.fires.camp.setLit(true);
  G.audio.music(null, { fade: 1 });
  const N = G.actors.npcs;
  for (const [id, model, p, clip, face] of CAST[night ? 'night' : 'morning']) {
    const n = N.get(id) || N.spawn(id, model, { x: p.x, z: p.z });
    n.stop(); n.lookAtPlayer(false); n.place(p.x, p.z, yawTo(p, L.poi(face))); n.play(clip);
  }
  // the camel: where it was left (saved), else beside the camp's west edge; kneeling for the night
  const cp = within(W.data.world.camel) || { ...L.poi('camelSpot'), yaw: 1.2 };
  const C = G.actors.camels, camel = C.get(CAMEL) || C.spawn(CAMEL, { x: cp.x, z: cp.z, yaw: cp.yaw });
  if (!camel.ridden) { camel.stop(); camel.place(cp.x, cp.z, cp.yaw); }
  applyCampRewards(G);
  if (!cold) return;
  const at = within(W.data.world.player) || { ...L.poi('arrive'), yaw: yawTo(L.poi('arrive'), L.poi('fire')) };
  const place = () => {
    if (!camel.ridden) camel.place(cp.x, cp.z, cp.yaw);
    free(camel.pose(night ? 'kneel' : 'rise', { duration: 0.01 }));
    pl.teleport(at.x, at.z, at.yaw); if (G.actors.cam.snap) G.actors.cam.snap();
  };
  if (pl.mounted) free(pl.dismount().then(place));   // a restart while riding: down first (a restored ride starts on foot)
  else place();
}

const BEATS = {
  /** free play: roam on foot or on the camel; the context button mounts, dismounts, and (held at the fire) sleeps */
  async w_free(G, L, d) {
    const W = G.sys.world, pl = G.actors.player, camel = G.actors.camels.get(CAMEL), fire = L.poi('fire'), I = G.sys.interact;
    W.enteredFree();
    const lookout = L.poi('lookout');
    let lastGuide, atLookout = false;
    if (W.notice) {
      G.ui.hud.toast(G.t(W.notice.key, W.notice.vars), 4.2);
      if (W.notice.key === 'w.stray.result') d.bark('w.stray.returned');
      W.notice = null;
    }
    const mount = I.add({ id: 'w_mount', at: camel.root, label: W.progress.camp?.rewards.camel ? 'w.camp.mountOwn' : 'label.mount', radius: 3, onUse: () => free(pl.mount(camel)) });
    const down = I.add({ id: 'w_dismount', at: pl.pos, label: 'label.dismount', radius: 3, mountedOk: true, onUse: () => free(pl.dismount()) });
    const guest = W.guestStatus();
    const sleepAllowed = W.progress.stage !== 'free' || guest.canSleep;
    const sleep = I.add({ id: 'w_sleep', at: fire, label: 'w.label.sleep', radius: 3.6, hold: 0.9,
      enabled: sleepAllowed, onUse: () => { if (sleepAllowed) W.want = 'sleep'; } });
    if (W.progress.stage === 'free') I.add({ id: 'w_fuhaid', at: G.actors.npcs.get('fuhaid').pos,
      label: W.progress.stray.last && !W.progress.stray.active ? 'w.stray.anotherTrail' : 'w.stray.askFuhaid',
      radius: 3, onUse: () => W.openProgress(true) });
    if (W.progress.stage === 'free') I.add({ id: 'w_misfer', at: G.actors.npcs.get('misfer').pos,
      label: 'w.camp.askMisfer', radius: 3, onUse: () => W.openProgress('shoot') });
    if (W.progress.stage === 'free' && !W.progress.camp.active && !W.progress.stray.active) {
      I.add({ id: 'w_sand_line', at: L.poi('sandLine'), label: 'w.sandLine.play', radius: 3.2,
        onUse: () => W.startSandLine() });
    }
    if (W.progress.stage === 'free' && (guest.endingReady || guest.ended)) I.add({ id: 'w_guest_council',
      at: G.actors.npcs.get('mani').pos, label: guest.ended ? 'w.guest.revisitEnding' : 'w.guest.openCouncil',
      radius: 3, onUse: () => W.requestGuestEnding() });
    const council = guest.endingReady ? null : offerCouncilSeat(G, d);
    d.spawn(d2 => d2.task(() => {
      const near = Math.hypot(pl.pos.x - lookout.x, pl.pos.z - lookout.z) <= 6;
      if (near && !atLookout) W.visitLookout();
      atLookout = near;
      const guide = W.progress.guide;
      if (guide !== lastGuide) {
        lastGuide = guide;
        if (guide) d.objective('w.guide.' + guide, { at: guide === 'lookout' ? lookout : fire, mark: 'always', hints: [] });
        else d.objectiveDone();
        G.ui.hud.show({ strip: !!guide });
      }
      const mounted = !!pl.mounted;
      mount.setEnabled(!mounted); down.setEnabled(mounted); sleep.setEnabled(sleepAllowed && !mounted && !council?.seated);
    }));
    await d.until(() => W.want !== null);
    // he sits down by the fire and the night goes: a short fade to black (the sleep beat runs under it)
    if (W.want !== 'sleep') return;
    if (pl.pose) pl.pose('sit');
    await d.fade(true, G.state.fastText ? 0.05 : 1.2);
  },
  async w_sand_line(G, L, d) {
    const { runSandLine } = await d.wrap(import('./sand-line.js'));
    let again;
    do {
      const result = await runSandLine(G, d, L.poi('sandLine'));
      if (result.winner === 'exit') return;
      const title = { player: 'w.sandLine.win', opponent: 'w.sandLine.loss', draw: 'w.sandLine.draw' }[result.winner];
      again = await d.choice(title, [{ key: 'w.sandLine.again', value: true }, { key: 'w.sandLine.return', value: false }], result);
    } while (again);
  },
  /** under black: the day advances (world.advanceDay saves), the morning is staged; w_free fades in on it */
  async w_sleep(G, L, d) {
    if (G.sys.world.progress.stage === 'free' && !await runGuestNight(G, L, d)) return;
    let saved = G.sys.world.advanceDay();
    if (!saved) {
      await d.fade(false, G.state.fastText ? 0.05 : 0.25);
      const previousMode = G.state.mode;
      const scripted = G.actors.player.mode === 'scripted';
      const stay = G.actors.player.limit('guest-sleep-save', { speed: 0, run: false });
      d.own(stay);
      G.actors.player.setScripted(false); G.actors.player.pose('sit');
      G.setMode('play');
      d.objective('w.guest.sleepSave', { at: G.actors.player.pos, mark: 'never', hints: [] });
      const retry = G.sys.interact.add({ id: 'w_guest_sleep_save', at: G.actors.player.pos, radius: 5,
        label: 'w.guest.saveButton', onUse: () => {
          saved = G.sys.world.advanceDay();
          if (!saved) G.ui.hud.toast(G.t('w.saveFailed'), 3);
        } });
      d.own(retry);
      await d.until(() => saved);
      retry.remove(); d.objectiveDone();
      stay.remove(); G.actors.player.setScripted(scripted); G.actors.player.pose('sit'); G.setMode(previousMode);
      await d.fade(true, G.state.fastText ? 0.05 : 0.25);
    }
    stage(G, L, true);
    await d.wait(G.state.fastText ? 0.05 : 0.9);
  },
};

/** the region's def from chapter 1's LevelDef (LEVELS.camp — passed in: world mode imports nothing the boot bundle has) */
export function makeRegion(L1) {
  const pois = { ...L1.pois, ...OWN };
  return {
    strings: {
      names: { guest: 'الضيف', ...OPENING.names, ...WADHA.names },
      cards: { ...OPENING.cards, ...WADHA.cards, ...GUEST_NIGHT_STRINGS.cards },
      talk: { ...OPENING.talk, ...WADHA.talk, ...STRAY.talk, ...CAMP_STRINGS.talk, ...RANGE_STRINGS.talk, ...RACE_STRINGS.talk, ...GUEST_NIGHT_STRINGS.talk },
      text: { ...STRINGS.text, ...OPENING.text, ...WADHA.text, ...STRAY.text, ...CAMP_STRINGS.text, ...RANGE_STRINGS.text, ...RACE_STRINGS.text, ...GUEST_NIGHT_STRINGS.text },
    },
    id: 'w1', index: 'w1', assets: 'ch1',
    level: {
      ...L1, id: 'W1', sky: 'night', lst: LST,
      terrain: { ...L1.terrain, gravel: [...L1.terrain.gravel, ...WADI] },
      pois,
      props: [
        ...L1.props,
        { model: 'acacia', at: 'wadi', dx: 4, dz: -25 }, { model: 'acacia', at: 'wadi', dx: -3, dz: 3, scale: 1.1 },
        { model: 'acacia', at: 'wadi', dx: 9, dz: 29, scale: 0.9 }, { model: 'acacia', at: 'wadi', dx: -1, dz: 46, scale: 0.8 },
      ],
      scatter: [
        ...L1.scatter,
        // the band the story never needed (230–330 m from its centre) gets the same sparse cover
        { kind: 'shrub', count: 50, x: 45, z: 95, r: 330, avoid: [{ x: 50, z: 100, r: 228 }] }, { kind: 'grass', count: 60, x: 45, z: 95, r: 330, avoid: [{ x: 50, z: 100, r: 220 }] },
        { kind: 'shrub', count: 22, at: 'wadi', r: 44 }, { kind: 'rock', count: 16, at: 'wadi', r: 40 }, { kind: 'pebble', count: 140, at: 'wadi', r: 42 },
        // the bed: stones down the channel, on its gravel (seen from the banks it reads as a watercourse, not a sandy dip)
        ...WADI.map(g => ({ kind: 'rock', count: 7, x: g.x, z: g.z, r: 6 })),
        { kind: 'rock', count: 10, at: 'lookout', r: 7 },
      ],
      spawn: { at: 'arrive', yaw: 0 },
      bounds: { x: CENTRE.x, z: CENTRE.z, r: RADIUS },
    },
    heroes: { camels: [CAMEL, 'wadha', 'raceCamel'], wolves: {} },
    survival: { thirst: 100, sips: 0, drain: false },
    setup(G, L) {
      setupGuestWadha(G, L);
      setupCampActivities(G, L);
      setupRangeActivities(G, L);
      setupRaceActivities(G, L);
      setupGuestNights(G, L);
      setupCampRewards(G, L);
      const P = G.world.props, p = n => L.poi(n);
      P.cairn(p('lookout').x, p('lookout').z, { h: 1.7 });
      P.rockOutcrop(p('ridgeStone').x, p('ridgeStone').z, { r: 2.2, h: 1.8, seed: 23 });
      P.rockOutcrop(90, 92, { r: 1.6, h: 1.4, seed: 31 }); P.rockOutcrop(95, 101, { r: 1.3, h: 1.1, seed: 37 }); P.rockOutcrop(91, 110, { r: 1.8, h: 1.6, seed: 41 });
    },
    beats: [
      ...guestOpeningBeats, ...guestWadhaBeats,
      { ...strayBeat, enter(G, L) {
        stage(G, L, false);  // Restore the camp cast and the guest's camel even when resuming directly onto a trail.
        strayBeat.enter(G, L);
      } },
      ...[...campActivityBeats, ...rangeActivityBeats, ...raceActivityBeats, ...guestNightBeats].map(beat => ({ ...beat, enter(G, L) {
        hideGuestWadha(G); stage(G, L, false);
        if (beat.enter) beat.enter(G, L);
      } })),
      { id: 'w_free', enter(G, L, ctx) {
        G.sys.world.want = null; hideGuestWadha(G); stage(G, L, ctx.cold);
        showReturnedStray(G, L);
      }, run: BEATS.w_free },
      { id: 'w_sleep', startBlack: true, run: BEATS.w_sleep },
      { id: 'w_sand_line', run: BEATS.w_sand_line },
    ],
  };
}
